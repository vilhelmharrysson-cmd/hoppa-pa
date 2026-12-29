"use strict";
  // ---- Ljudmixning: i app-skalet sänks musik från andra appar (Spotify m.fl.) medan guiden pratar och höjs sedan igen
  // (native/…/AudioMixPlugin). Allt ljud går via <audio> eller talsyntes, så de kopplas in här en gång. I webbläsaren händer inget.
  (()=>{
    let M=null; try{ const C=window.Capacitor; M=C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.AudioMix || null; }catch(e){}
    if(!M) return;
    const on=new Set(); let tm=0, held=false;
    const sync=()=>{
      clearTimeout(tm);
      if(on.size){ if(!held){ held=true; M.duck().catch(()=>{}); } }
      else if(held) tm=setTimeout(()=>{ if(!on.size && held){ held=false; M.release().catch(()=>{}); } },900); // kort paus mellan klipp: musiken hoppar inte upp och ner
    };
    const seen=new WeakSet(), MP=HTMLMediaElement.prototype, play0=MP.play;
    MP.play=function(){
      const el=this;
      if(!seen.has(el)){ seen.add(el); ["pause","ended","emptied","error"].forEach(ev=>el.addEventListener(ev,()=>{ on.delete(el); sync(); })); }
      const src=el.currentSrc||el.src||"";
      if(!el.muted && el.volume>0 && !src.startsWith("data:")){ on.add(el); sync(); } // tysta upplåsningsljud räknas inte
      const r=play0.apply(el,arguments);
      if(r && r.catch) r.catch(()=>{ if(el.paused){ on.delete(el); sync(); } }); // blockerad uppspelning släpper sänkningen
      return r;
    };
    const ss=window.speechSynthesis;
    if(ss && ss.speak){
      const speak0=ss.speak.bind(ss), tok={};
      ss.speak=u=>{ on.add(tok); sync(); const off=()=>{ if(!ss.speaking && !ss.pending){ on.delete(tok); sync(); } }; try{ u.addEventListener("end",()=>setTimeout(off,50)); u.addEventListener("error",()=>setTimeout(off,50)); }catch(e){} return speak0(u); };
      const cancel0=ss.cancel.bind(ss); ss.cancel=()=>{ cancel0(); on.delete(tok); sync(); };
    }
  })();
  // ---- GPS: i app-skalet (Capacitor, se native/) används bakgrunds-GPS, så att guiden fortsätter med skärmen släckt.
  // I webbläsaren är det vanliga navigator.geolocation. Samma anrop i båda fallen: geoWatch(ok, fel, val) och geoClear(id).
  const GEO_BG=(()=>{ try{ const C=window.Capacitor; return C && C.isNativePlatform && C.isNativePlatform() && C.Plugins && C.Plugins.BackgroundGeolocation || null; }catch(e){ return null; } })();
  const GEO_IDS=new Map(); let geoSeq=0;
  function geoWatch(ok,err,opts){
    if(!GEO_BG) return navigator.geolocation.watchPosition(ok,err,opts);
    const id=--geoSeq;
    GEO_BG.addWatcher({ backgroundTitle:"Hoppa på guidar dig", backgroundMessage:"Guiden följer var du är och berättar när du kommer fram.", requestPermissions:true, stale:false, distanceFilter:3 },
      (loc,e)=>{
        if(e){ if(err) err({ code:e.code==="NOT_AUTHORIZED"?1:2, message:e.message||"" }); return; }
        if(loc && ok) ok({ timestamp:loc.time||Date.now(), coords:{ latitude:loc.latitude, longitude:loc.longitude, accuracy:loc.accuracy, altitude:loc.altitude, heading:loc.bearing, speed:loc.speed } });
      }).then(wid=>{ if(GEO_IDS.has(id)) GEO_IDS.set(id,wid); else GEO_BG.removeWatcher({ id:wid }); });
    GEO_IDS.set(id,null);
    return id;
  }
  function geoClear(id){
    if(id==null) return;
    if(!GEO_BG || id>=0){ try{ navigator.geolocation.clearWatch(id); }catch(e){} return; }
    const wid=GEO_IDS.get(id); GEO_IDS.delete(id); if(wid) GEO_BG.removeWatcher({ id:wid });
  }

  // ---- Moduler: delar av appen som laddas först när de behövs (eller när telefonen har tid över) ----
  // make_index.py lägger in filnamnen (med versionsnummer) i window.HP_MODS. Källorna ligger i tools/js/.
  // Funktionerna i modulerna anropas från resten av appen via små ersättare (nedan): första anropet laddar
  // modulen och skickar sedan vidare. Ersättare för "stäng/lämna" gör ingenting om modulen aldrig laddats.
  const MOD_SRC=window.HP_MODS||{}, MOD_P={};
  function modLoad(m){
    return MOD_P[m] || (MOD_P[m]=new Promise((res,rej)=>{
      const s=document.createElement("script"); s.src=MOD_SRC[m]; s.async=true;
      s.onload=()=>res(); s.onerror=()=>{ delete MOD_P[m]; s.remove(); rej(new Error("kunde inte ladda modulen "+m)); };
      document.head.appendChild(s);
    }));
  }
  function modCall(m,name,self,args){
    return modLoad(m).then(()=>{ const f=window[name]; if(typeof f!=="function" || f.stub) throw new Error(name+" saknas i modulen "+m); return f.apply(self,args); });
  }
  // alla moduler hämtas strax efter start, så att de finns när de behövs (och offline)
  window.addEventListener("load",()=>setTimeout(()=>Object.keys(MOD_SRC).forEach(m=>modLoad(m).catch(()=>{})),400));
  // ---- Ersättare för funktionerna i modulerna ----
  // pl
  function openPlace(){ return modCall("pl","openPlace",this,arguments); } openPlace.stub=1;
  function plApi(){ return modCall("pl","plApi",this,arguments); } plApi.stub=1;
  function plBack(){ if(!MOD_P["pl"]) return; return modCall("pl","plBack",this,arguments); } plBack.stub=1;
  function plClose(){ if(!MOD_P["pl"]) return; return modCall("pl","plClose",this,arguments); } plClose.stub=1;
  function plFindTitle(){ return modCall("pl","plFindTitle",this,arguments); } plFindTitle.stub=1;
  function plHeroStep(){ return modCall("pl","plHeroStep",this,arguments); } plHeroStep.stub=1;
  function plLbHide(){ if(!MOD_P["pl"]) return; return modCall("pl","plLbHide",this,arguments); } plLbHide.stub=1;
  function plLbOpen(){ return modCall("pl","plLbOpen",this,arguments); } plLbOpen.stub=1;
  function plLbStep(){ return modCall("pl","plLbStep",this,arguments); } plLbStep.stub=1;
  // exp
  function expAutoBtn(){ return modCall("exp","expAutoBtn",this,arguments); } expAutoBtn.stub=1;
  function expBridge(){ return modCall("exp","expBridge",this,arguments); } expBridge.stub=1;
  function expDeepBtn(){ return modCall("exp","expDeepBtn",this,arguments); } expDeepBtn.stub=1;
  function expLeave(){ if(!MOD_P["exp"]) return; return modCall("exp","expLeave",this,arguments); } expLeave.stub=1;
  function expMedia(){ return modCall("exp","expMedia",this,arguments); } expMedia.stub=1;
  function expNear(){ return modCall("exp","expNear",this,arguments); } expNear.stub=1;
  function expOpen(){ return modCall("exp","expOpen",this,arguments); } expOpen.stub=1;
  function expPlay(){ return modCall("exp","expPlay",this,arguments); } expPlay.stub=1;
  function expPocket(){ return modCall("exp","expPocket",this,arguments); } expPocket.stub=1;
  function expRender(){ return modCall("exp","expRender",this,arguments); } expRender.stub=1;
  function expRoundEnd(){ return modCall("exp","expRoundEnd",this,arguments); } expRoundEnd.stub=1;
  function expRoundStart(){ return modCall("exp","expRoundStart",this,arguments); } expRoundStart.stub=1;
  function expSetMode(){ return modCall("exp","expSetMode",this,arguments); } expSetMode.stub=1;
  function expStory(){ return modCall("exp","expStory",this,arguments); } expStory.stub=1;
  function expSyncBtns(){ return modCall("exp","expSyncBtns",this,arguments); } expSyncBtns.stub=1;
  function expVote(){ return modCall("exp","expVote",this,arguments); } expVote.stub=1;
  function expWake(){ if(!MOD_P["exp"]) return; return modCall("exp","expWake",this,arguments); } expWake.stub=1;
  // ps
  function psAddExtra(){ return modCall("ps","psAddExtra",this,arguments); } psAddExtra.stub=1;
  function psAudioToggle(){ return modCall("ps","psAudioToggle",this,arguments); } psAudioToggle.stub=1;
  function psCamClose(){ if(!MOD_P["ps"]) return; return modCall("ps","psCamClose",this,arguments); } psCamClose.stub=1;
  function psCamOpen(){ return modCall("ps","psCamOpen",this,arguments); } psCamOpen.stub=1;
  function psCamRec(){ return modCall("ps","psCamRec",this,arguments); } psCamRec.stub=1;
  function psClose(){ if(!MOD_P["ps"]) return; return modCall("ps","psClose",this,arguments); } psClose.stub=1;
  function psFind(){ return modCall("ps","psFind",this,arguments); } psFind.stub=1;
  function psKind(){ return modCall("ps","psKind",this,arguments); } psKind.stub=1;
  function psListened(){ return modCall("ps","psListened",this,arguments); } psListened.stub=1;
  function psLoad(){ return modCall("ps","psLoad",this,arguments); } psLoad.stub=1;
  function psLocate(){ return modCall("ps","psLocate",this,arguments); } psLocate.stub=1;
  function psMapAdd(){ return modCall("ps","psMapAdd",this,arguments); } psMapAdd.stub=1;
  function psMineCheck(){ return modCall("ps","psMineCheck",this,arguments); } psMineCheck.stub=1;
  function psNearSync(){ return modCall("ps","psNearSync",this,arguments); } psNearSync.stub=1;
  function psOpen(){ return modCall("ps","psOpen",this,arguments); } psOpen.stub=1;
  function psPhotoFile(){ return modCall("ps","psPhotoFile",this,arguments); } psPhotoFile.stub=1;
  function psQ(){ return modCall("ps","psQ",this,arguments); } psQ.stub=1;
  function psReactSend(){ return modCall("ps","psReactSend",this,arguments); } psReactSend.stub=1;
  function psReactSync(){ return modCall("ps","psReactSync",this,arguments); } psReactSync.stub=1;
  function psResume(){ if(!MOD_P["ps"]) return; return modCall("ps","psResume",this,arguments); } psResume.stub=1;
  function psSend(){ return modCall("ps","psSend",this,arguments); } psSend.stub=1;
  function psShowClose(){ if(!MOD_P["ps"]) return; return modCall("ps","psShowClose",this,arguments); } psShowClose.stub=1;
  function psShowItem(){ return modCall("ps","psShowItem",this,arguments); } psShowItem.stub=1;
  function psVideoFile(){ return modCall("ps","psVideoFile",this,arguments); } psVideoFile.stub=1;
  // hl
  function hlBack(){ if(!MOD_P["hl"]) return; return modCall("hl","hlBack",this,arguments); } hlBack.stub=1;
  function hlClose(){ if(!MOD_P["hl"]) return; return modCall("hl","hlClose",this,arguments); } hlClose.stub=1;
  function hlStart(){ return modCall("hl","hlStart",this,arguments); } hlStart.stub=1;
  function openHeadlines(){ return modCall("hl","openHeadlines",this,arguments); } openHeadlines.stub=1;
  // bb
  function bbBack(){ if(!MOD_P["bb"]) return; return modCall("bb","bbBack",this,arguments); } bbBack.stub=1;
  function bbHide(){ if(!MOD_P["bb"]) return; return modCall("bb","bbHide",this,arguments); } bbHide.stub=1;
  function bbOpen(){ return modCall("bb","bbOpen",this,arguments); } bbOpen.stub=1;

  // ---- Språk: svenska eller engelska (väljs automatiskt efter telefonens språk, kan ändras) ----
  const LANG=(()=>{ try{ const s=localStorage.getItem("hp_lang"); if(s==="sv"||s==="en") return s; }catch(e){} return /^(sv|nb|nn|no|da)/i.test(navigator.language||"sv")?"sv":"en"; })();
  const EN_UI={"Skriver du för en förening eller är du guide?": "Writing for a local society, or a guide?", "Skicka en längre berättelse med namn och länk till er": "Send a longer story with your name and a link to you", "Det finns mycket att se och upptäcka i ": "There is so much to see and discover in ", "Gå en av våra färdiga promenader eller ge dig ut på en alldeles egen upptäcktsfärd och utforska fritt.": "Take one of our guided walks, or set off on a voyage of discovery of your own and explore freely.", "Ge dig ut på en alldeles egen upptäcktsfärd och utforska fritt.": "Set off on a voyage of discovery of your own and explore freely.", "Dela med andra": "Share with others", "Det du skickar blir offentligt": "What you send will be public", "När berättelsen har granskats kan alla som använder Hoppa på se, läsa och lyssna på den vid platsen, tillsammans med rubrik, år och den signatur du skriver. Skriv inte ut adresser, fullständiga namn eller annat som pekar ut privatpersoner.": "Once your story has been reviewed, everyone using Hoppa på can see, read and listen to it at the place, together with the title, year and signature you enter. Don’t include addresses, full names or anything else that identifies private individuals.", "Du kan själv ta bort berättelsen när du vill, från den här telefonen, under Mina berättelser längst ner på den här sidan.": "You can delete your story yourself at any time, from this phone, under My stories at the bottom of this page.", "Jag förstår att berättelsen blir synlig för alla. Jag har rätt att dela den, och de som syns eller hörs har sagt ja.": "I understand the story will be visible to everyone. I have the right to share it, and anyone seen or heard in it has agreed.", "Visa mer": "Show more", "Fler val": "More options", "Om ": "In ", "Om ca ": "In about ", "Du är här": "You are here", "Vid hållplatsen": "At the stop", "Hållplats ": "Stop ", "Plats ": "Place ", "Platser på promenaden": "Places on the walk", "Visa vägen": "Directions", "Dela turen": "Share the tour", "Berätta något om platsen": "Tell us something about this place", "Ett minne, ett foto eller en rättelse": "A memory, a photo or a correction", "Rapportera fel": "Report a mistake", "Fel fakta, fel plats eller konstig text": "Wrong facts, wrong place or odd text", "Inget särskilt": "Nothing in particular", "Utforska": "Explore", "Fickläge": "Pocket mode", "Lyssna med telefonen i fickan": "Listen with the phone in your pocket", "Berätta om en plats": "Tell us about a place", "Röst, film, foto eller text": "Voice, video, photo or text", "Lyssna på fördjupningen": "Listen to the in-depth story", "Dela platsen": "Share this place", "Minnen från besökare": "Memories from visitors", "Har du varit här förr, bott i närheten eller vet något som inte står här? Dela det med nästa besökare.": "Have you been here before, lived nearby or know something that isn’t mentioned? Share it with the next visitor.", "Källor": "Sources", "Berättelserna skrivs utifrån källorna ovan. Ser du något som är fel? Tryck på ⋯ och Rapportera fel, så rättar vi.": "The stories are written from the sources above. Spotted a mistake? Tap ⋯ and Report a mistake and we will fix it.", "Bilder: fotograf och licens står vid varje bild (Wikimedia Commons och museernas samlingar).": "Photos: photographer and licence are shown with each photo (Wikimedia Commons and museum collections).", "Berätta mer": "Tell me more", "Vad var fel?": "What was wrong?", "Bra berättelse": "Good story", "Berättelsen var inte bra": "The story wasn’t good", "Fler bilder på platsen": "More pictures of the place", " min i rörelse": " min on the move", "Tunnelbanan finns inte med, eftersom den mest går under jord där det inte finns något att titta på. Spårvagnar, lokalbanor, bussar och båtar finns med.": "The metro isn't included, since it mostly runs underground where there is nothing to look at. Trams, local railways, buses and boats are.", "Kort promenad": "Short walk", "Vill du lämna rundan? Du kan starta den igen under Färdiga rundor.": "Leave this route? You can start it again under Ready-made routes.", "Vanlig berättelse – barnversion saknas här": "Regular story – no kids version here", "Guiden börjar berätta så fort telefonen vet var du är. Gå gärna ut i det fria om det dröjer.": "The guide starts as soon as your phone knows where you are. If it takes a while, try stepping outside.", "Väntar på din position": "Waiting for your location", " m från vägen": " m from the route", " m från linjen": " m from the line", "Tack! Vi tittar på det.": "Thanks! We will look into it.", "Inga fler hållplatser på den här turen.": "No more stops on this tour.", " från start": " from the start", "Lyssna": "Listen", "Hoppa på är en ljudguide. Välj en linje eller en promenad, så berättar guiden om det du åker eller går förbi. Den följer din position, så du kan titta ut i stället för på skärmen.": "Hoppa på is an audio guide. Pick a line or a walk and the guide tells you about what you ride or walk past. It follows your location, so you can look out instead of at the screen.", "Vill du lämna? Det du har gjort i berättelsen sparas inte.": "Leave now? What you have done in your story will not be saved.", "Du är utan nät, och den här turen är inte sparad offline. Anslut till nätet, eller välj en tur du har sparat.": "You are offline and this tour is not saved for offline use. Connect to the internet, or pick a tour you have saved.", "Kunde inte ladda turen. Kontrollera nätet och försök igen.": "Couldn't load the tour. Check your connection and try again.", "Sparad offline – ": "Saved offline – ", " bilder kunde inte hämtas": " images couldn't be downloaded", "Appen får inte använda din position. ": "The app isn't allowed to use your location. ", "Slå på den i Inställningar → Integritet och säkerhet → Platstjänster → Safari-webbplatser (eller appen Hoppa på), och ladda om sidan.": "Turn it on in Settings → Privacy & Security → Location Services → Safari Websites (or the Hoppa på app), then reload the page.", "Tryck på ikonen till vänster om adressen, välj Behörigheter → Plats → Tillåt, och ladda om sidan.": "Tap the icon to the left of the address, choose Permissions → Location → Allow, then reload the page.", "Tillåt plats för den här sidan i webbläsarens inställningar och ladda om sidan.": "Allow location for this page in your browser settings, then reload the page.", "Du kan också trycka på Starta och prova turen som simulering.": "You can also tap Start and try the tour as a simulation.", "Simulering ": "Simulation ", "Följer din position": "Following your location", "Söker position…": "Finding position…", "Barnläge": "Kids mode", "Byta färdriktning till ": "Switch direction to ", "Nästa: ": "Next: ", "ca ": "approx. ", "Ungefär ": "About ", " min kvar till ": " min to ", "Snart framme.": "Almost there.", "Härnäst: ": "Coming up: ", "något att titta på": "something to look at", " om ca ": " in about ", "På väg mot ": "On the way to ", "Snart framme": "Almost there", "På väg": "On the way", "Det guiden berättat": "What the guide has told you", "Lyssna igen": "Listen again", "flygbussen": "the airport coach", "flygbuss": "airport coach", "linje ": "line ", "Fordonet bredvid dig enligt SL:s realtid": "The vehicle next to you, according to SL real-time data", "Flygbuss": "Airport coach", "Nästa flygbussar från ": "Next airport coaches from ", "Alla rundor": "All routes", " om ": " in ", " nu": " now", "Sitter du på någon av de här?": "Are you on one of these?", "Det ser ut som någon av de här. Välj rätt: ": "It looks like one of these. Pick the right one: ", " möjliga": " possible", " – åk vidare så blir de färre.": " – keep riding and the list gets shorter.", "Ingen linje går precis här. Väntar på att du ska åka…": "No line runs right here. Waiting for you to start moving…", "Snart till höger": "Coming up on your right", "Snart till vänster": "Coming up on your left", "Snett framåt till höger": "Ahead to the right", "Snett framåt till vänster": "Ahead to the left", "Snett bakåt till höger": "Behind you to the right", "Snett bakåt till vänster": "Behind you to the left", "Titta rakt fram": "Look straight ahead", "Titta bakåt": "Look behind you", "Titta åt höger": "Look right", "Titta åt vänster": "Look left", "Du sitter baklänges": "You're facing backwards", "Du sitter i sidled": "You're sitting sideways", "Tryck om du åker med det här tåget": "Tap if you are on this train", "Tryck på ditt tåg så följer guiden det och visar förseningar.": "Tap your train and the guide follows it and shows delays.", "Inställt vid ": "Cancelled at ", "Ankomst ": "Arriving ", " (i tid)": " (on time)", "Från ": "From ", ", ny tid ": ", now ", "Om tåget": "About the train", "Om ditt tåg": "About your train", "Du verkar åka åt andra hållet, så jag bytte till turen mot ": "You seem to be travelling the other way, so I switched to the tour towards ", "Nästa tåg från ": "Next trains from ", "Inga avgångar de närmaste timmarna.": "No departures in the next few hours.", " · spår ": " · track ", "ny tid ": "now ", "Tåg": "Train", "Dagstur": "Day trip", "Pilen visar åt vilket håll du ska titta, räknat från färdriktningen. Höger och vänster gäller när du sitter framlänges.": "The arrow shows which way to look, based on the direction of travel. Left and right assume you sit facing forwards.", "Pilen visar åt vilket håll du ska titta. Appen räknar ut det med telefonens kompass och åt vilket håll du åker.": "The arrow shows which way to look. The app works it out from the phone's compass and the direction you are travelling.", "Jag sitter framlänges": "I'm facing forwards", "Jag sitter baklänges": "I'm sitting backwards", "Använd kompassen": "Use the compass", "Utan kompassen utgår pilen från att du sitter framlänges och tittar åt färdriktningen.": "Without the compass the arrow assumes you sit facing forwards, looking in the direction of travel.", "Med kompassen märker appen själv hur du sitter, men pilen kan hoppa om telefonen ligger snett eller vrids.": "With the compass the app notices how you sit, but the arrow can jump if the phone lies at an angle or is turned.", "Uppfattat: du sitter baklänges. Höger och vänster byts.": "Got it: you're sitting backwards. Left and right are swapped.", "Uppfattat: du sitter framlänges.": "Got it: you're facing forwards.", "Pilen har bytt håll flera gånger. Det beror oftast på hur telefonen hålls.": "The arrow has switched direction several times. That is usually down to how the phone is held.", "Det ser ut som att du sitter i sidled mot färdriktningen. Stämmer inte det, läs här.": "It looks like you are sitting sideways to the direction of travel. If that's not right, read this.", "Det ser ut som att du sitter baklänges. Stämmer inte det, läs här.": "It looks like you are sitting backwards. If that's not right, read this.", "Slå på kompassen": "Turn on the compass", "Stäng av kompassen": "Turn off the compass", "Kompassen är avstängd. Pilen utgår från färdriktningen.": "Compass off. The arrow now follows the direction of travel.", "Kompassen är på.": "Compass on.", "Vad är fel?": "What is wrong?", "Tack för rapporten! Vi kollar felet.": "Thanks for the report! We will look into it.", "Tipsa eller rapportera": "Send a tip or report", "Det ser ut som att du sitter på tåget:": "It looks like you are on the train:", "Sitter du på tåget mellan Stockholm och Göteborg?": "Are you on the train between Stockholm and Gothenburg?", "Börja här": "Start here", "Första gången i ": "First time in ", "Det viktigaste i staden på en dag, med kultur och historia längs vägen.": "The city's highlights in one day, with culture and history along the way.", " guidade platser": " guided places", "Tema": "Theme", "Temarunda": "Themed route", " · linje ": " · line ", "Starta ›": "Start ›", "Kliv på vid ": "Board at ", ". Jag säger till före ": ". I'll alert you before ", ", där du ska kliva av.": ", where you get off.", " till ": " to ", "Guiden": "Guide", "Bara text": "Text only", "Sparad offline": "Saved offline", "titta ut": "look out", "mot ": "to ", " mot ": " to ", "Kunde inte läsa positionen just nu.": "Couldn't read your position right now.", "Kopierad": "Copied", "Hoppa på finns i Göteborg och Stockholm. Du är ": "Hoppa på is available in Gothenburg and Stockholm. You are ", "Guiden ": "Guide ", "Den här enheten saknar platstjänster.": "This device has no location services.", " km från närmaste stad.": " km from the nearest city.", "Säger till före ": "Alerting before ", "Säg till före": "Alert me before", "Jag säger till när vi närmar oss ": "I'll alert you when we approach ", "Medan vi åker: läs mer om ": "While we ride: read more about ", "Spara offline": "Save offline", "Paus": "Pause", "Sparad offline – fungerar utan nät": "Saved offline – works without internet", "Sparad (": "Saved (", "Starta": "Start", "Starta GPS": "Start GPS", "Fortsätt": "Continue", "Stoppa": "Stop", "Igen": "Again", "Åk en bit så känner jag av linjen… ": "Ride a little and I'll detect the line… ", "startar guiden med GPS": "starts the guide with GPS", "okänd": "unknown", "Väntas vid ": "Expected at ", "Väntar på bättre GPS-signal (±": "Waiting for a better GPS signal (±", "Väntar på GPS": "Waiting for GPS", "Vid ": "At ", "Tryck på Starta med GPS när du är vid en hållplats längs linjen.": "Tap Start GPS when you're at a stop along the line.", "Trafikstörningar på linje ": "Service disruptions on line ", "Titta ut: ": "Look out: ", "Titta ut": "Look out", "Se dig om": "Look around", "Tips från en resenär": "Tip from a traveller", "Tillåt platsåtkomst för att se linjer nära dig.": "Allow location access to see lines near you.", "Tillåt platsåtkomst för att känna av linjen.": "Allow location access to detect the line.", "Tack! Vi läser allt som kommer in.": "Thank you! We read everything that comes in.", "Söker resa till ": "Searching for a trip to ", "Söker din position…": "Finding your position…", "Söker din position… Ha telefonen framme, så hålls skärmen tänd.": "Finding your position… Keep the phone out and the screen stays on.", "Säg till före ": "Alert me before ", "Sparar… ": "Saving… ", "Skriv lite mer först.": "Please write a little more first.", "Skickar…": "Sending…", "Reseplaneraren finns i webbappen.": "The journey planner is available in the web app.", "Redo att åka": "Ready to ride", "Platsåtkomst nekades. Den här förhandsvisningen får inte läsa din position, men webbappen kan det. Där tillåter du platsåtkomst när webbläsaren frågar.": "Location access was denied. Allow location access when your browser asks.", "Om du kliver av vid ": "If you get off at ", "Nästa hållplats: ": "Next stop: ", "Närmast: ": "Nearest: ", "Mot ": "Towards ", "Läs mer om ": "Read more about ", "Linjedragning och hållplatser: © OpenStreetMaps bidragsgivare (ODbL), ": "Routes and stops: © OpenStreetMap contributors (ODbL), ", "Letar efter linjer som stämmer… ": "Looking for matching lines… ", "Laddar linjerna i ": "Loading the lines in ", "Kunde inte söka resa just nu.": "Couldn't search for a trip right now.", "Kunde inte spara – försök igen": "Couldn't save – try again", "Kunde inte skicka just nu (": "Couldn't send right now (", "Kunde inte läsa din position just nu.": "Couldn't read your position right now.", "Kunde inte ladda turerna. Ladda om sidan.": "Couldn't load the tours. Reload the page.", "Kunde inte ladda turen. Försök igen.": "Couldn't load the tour. Try again.", "Kunde inte ladda linjerna. Försök igen.": "Couldn't load the lines. Try again.", "Kunde inte hämta avgångar just nu.": "Couldn't fetch departures right now.", "Kunde inte hämta avgångar just nu. Funktionen fungerar i webbappen, inte i förhandsvisningen.": "Couldn't fetch departures right now.", "Kopiera länk": "Copy link", "Karta över ": "Map of ", "Inställd": "Cancelled", "Ingen röst än": "No voice yet", "Ingen position ännu. Gå gärna utomhus eller närmare ett fönster.": "No position yet. Try going outside or closer to a window.", "Ingen linje matchar.": "No line matches.", "Inga turer avgår från hållplatserna nära dig den närmaste halvtimmen.": "No tours leave from stops near you in the next half hour.", "Inga avgångar den närmaste timmen.": "No departures in the next hour.", "Hämtar avgångar nära dig…": "Fetching departures near you…", "Hämtar avgångar från ": "Fetching departures from ", "Hoppa på: ": "Hoppa på: ", "Hoppa på igen": "Hop back on", "Hoppa av här": "Hop off here", "Hittar ingen linje som stämmer med sträckan. Fortsätter att lyssna…": "No line matches the route yet. Still listening…", "Hittade ingen resa just nu.": "No trip found right now.", "Guidad hållplats ": "Guided stop ", " av ": " of ", "GPS aktiv · noggrannhet ±": "GPS active · accuracy ±", "Förr": "Then", "Foto: ": "Photo: ", "Framme ": "Arrive ", "Framme": "Arrived", "Avstigen": "Hopped off", "Du är ": "You are ", "Du har klivit av vid ": "You got off at ", "Det ser ut som någon av de här. Välj rätt:": "It looks like one of these. Pick the right one:", "Det ser ut som att du åker med:": "It looks like you're riding:", "Datorröst (": "Computer voice (", "Dags att kliva av": "Time to get off", "Avgångar i realtid finns i webbappen.": "Real-time departures are available in the web app.", ". Tryck på en linje för att starta turen.": ". Tap a line to start the tour.", ". Telefonen vibrerar och guiden säger till.": ". The phone vibrates and the guide tells you.", ". Ta dig till en hållplats längs linjen och kliv på mot ": ". Go to a stop on the line and board towards ", ". Nästa ": ". The next ", ". Kontrollera mot ": ". Check with ", ". Kliv på linje ": ". Board line ", ". Dags att kliva av.": ". Time to get off.", " – en guidad tur med ": " – a guided tour with ", " · läge ": " · stand ", " tips": " tips", " på linje ": " on line ", " m hittills.": " m so far.", " kommer om några minuter. Tryck på Hoppa på igen när du vill fortsätta.": " comes in a few minutes. Tap Hop back on when you want to continue.", " före lansering.": " before launch.", " från linje ": " from line ", " filer saknas)": " files missing)", " enligt realtid": " according to real-time data", " där.": " there.", " berättelser.": " stories.", " berättelser · ": " stories · ", " berättelser": " stories", " (tidtabell)": " (timetable)", "Nästa avgångar med ": "Next departures with ", " från ": " from ", "Så kommer du till ": "How to get to ", " och turen": " and the tour", "Inget fordon på väg in enligt ": "No vehicle approaching according to ", "Du har klivit av – passa på": "You've hopped off – make the most of it", "Källa: Wikipedia – ": "Source: Wikipedia (Swedish) – ", "Visa vägen ↗": "Directions ↗", " promenad. Öppna vägbeskrivning i kartan": " walk. Open directions in maps", "Säg till före avstigning": "Alert before getting off", "Läs mer": "Read more", "Hämtar…": "Loading…", "Fel": "Error", "Spårvagn": "Tram", "Buss": "Bus", "Båt": "Boat", "Söker…": "Searching…", "Avbryt": "Cancel", "Kunde inte hämta linjerna just nu.": "Couldn't fetch the lines right now.", "Ingen linje i närheten än.": "No line nearby yet."};
  Object.assign(EN_UI,{"Vad är fel? Skriv, prata in eller välj ovan":"What is wrong? Type, record or pick above","Prata in i stället":"Record instead","Spela in igen":"Record again",
    "Klar – sluta spela in":"Done – stop recording","Tillåt mikrofonen för att kunna prata in.":"Allow the microphone to record a message.","Inspelningen kunde inte starta.":"Recording could not start.",
    "Avsluta inspelningen först.":"Finish the recording first.","(Röstmeddelande)":"(Voice message)","Skickar ljudet…":"Sending the audio…",
    "Rapporten kom fram, men inte ljudet. Skriv gärna några ord nästa gång.":"The report arrived, but not the audio. Please add a few words next time.",
    "Fel fakta i texten":"Wrong facts in the text","Platsen syns inte härifrån":"The place can't be seen from here","Fel sida, vänster och höger är omkastade":"Wrong side, left and right are swapped",
    "Berättelsen kom för tidigt eller för sent":"The story came too early or too late","Rösten läser fel eller konstigt":"The voice reads it wrong or oddly","Något i appen fungerar inte":"Something in the app isn't working","Startsidan":"Home","Utforska fritt":"Explore freely"});
  Object.assign(EN_UI,{"Steg ":"Step ","Visa var jag är":"Show where I am","Följ fordonet":"Follow the vehicle","runda":"round","rundor":"rounds","Rundor":"Rounds","steg":"steps","Guldstämpel! Du har gjort hela rundan ":"Gold stamp! You completed the whole round ","Samla stämplar för linjer, promenader och rundor":"Collect stamps for lines, walks and rounds","sedan ":"then ","sista steget":"last step","Nästa steg ›":"Next step ›","steg ":"step ","åkning":"ride","åkningar":"rides","promenad":"walk","promenader":"walks"," till fots":" on foot","tillbaka till ":"back to ","till ":"to ","Guidad promenad, ":"Guided walk, ","punkt":"point","punkter":"points","Mer tid? Promenaden ":"More time? The walk "," börjar här":" starts here","Sparläge på. Skärmen blir svart när du inte rör telefonen.":"Battery saver on. The screen goes black when you're not touching the phone.","Batteriet är på ":"Battery at ","Ny stämpel: ":"New stamp: ","Guldstämpel! Du har åkt hela ":"Gold stamp! You've ridden the whole of ","Västra stambanan":"Western Main Line","stämpel":"stamp","stämplar":"stamps","guld":"gold","Samla en stämpel för varje linje du åker":"Collect a stamp for every line you ride","linjer":"lines","linje":"line","runda från ":"loop from ","Runda":"Loop","Start och mål: ":"Start and finish: ","Runda från och till ":"Loop from and back to ","Hit kommer du med ":"Getting there: ","Gå om ":"Leave in ",", går om ":", departs in ","Till ":"To ","Punkter på promenaden":"Points on the walk","Alla guidade hållplatser":"All guided stops","Gå nu":"Go now"," min promenad":" min walk","läge ":"stand ","sen ":"then ","Linje ":"Line ","Starta turen":"Start the tour","Fler hållplatser i närheten":"More stops nearby","Gångtid längs gator och gångvägar. Tryck på en riktning för att starta turen.":"Walking time along streets and paths. Tap a direction to start the tour.","Punkt ":"Stop ","Redo att gå":"Ready to walk","Tack för betyget!":"Thanks for rating!","Kunde inte skicka just nu.":"Couldn't send right now.","så här långt":"so far","Promenad":"Walk","Promenader":"Walks","Spökvandring":"Ghost walk","Promenad härifrån: ":"Walk from here: ","Spökvandring härifrån: ":"Ghost walk from here: ","Start: ":"Start: ","Mål: ":"Finish: ","Nära ":"Near ","promenaden":"the walk"," från promenaden. Den börjar vid ":" from the walk. It starts at ","från ":"from ","Tryck för att byta riktning":"Tap to switch direction","Byt riktning":"Switch direction","Byt riktning, till ":"Switch direction, to ","Sök på linjenummer, hållplats eller en plats du vill till. Prova:":"Search for a line number, a stop or a place you want to go. Try:","Hållplats":"Stop","Sevärdhet":"Sight","åk med:":"take:","Inga träffar för ”":"No results for “","”. Prova ett linjenummer eller en plats, till exempel ":"”. Try a line number or a place, for example ","Sparläge":"Battery saver","på":"on","är på. Öppna inställningar":"is on. Open settings","Den här turen har ingen inläst röst än, så texten visas.":"This tour has no recorded voice yet, so the text is shown.","Texten kommer i god tid före varje hållplats.":"The text appears well before each stop.","Med hörlurar kan du titta ut medan guiden berättar.":"With headphones you can look out while the guide talks.","tåget":"the train","Berättelsen":"Your story","Ditt meddelande":"Your message","Berättelsen behöver vara minst 80 tecken.":"The story needs at least 80 characters.","Fyll i rubrik och vem som berättar.":"Add a headline and who is telling it.","Kryssa i rutan om att texten får visas.":"Tick the box to agree that the text may be shown.","Lokal berättare":"Local storyteller","Berättat av ":"Told by ","Läs mer hos ":"Read more at ","I dag":"Today","Pågår till ":"On until ","Källa: ":"Source: ","hållplatser":"stops","Spårvagnar":"Trams","Båtar":"Boats","Flygbussarna":"Flygbussarna airport coaches","Tåg":"Train","Bussar":"Buses","i":"in","hela sträckan":"the whole way","en bit":"part of the way"});
  Object.assign(EN_UI,{"Du verkar ha gått av vägen":"You seem to have left the route","Pilen visar vägen tillbaka":"The arrow points back to the route","Vägen ligger åt ":"The route is to the ","norr":"north","nordost":"northeast","öster":"east","sydost":"southeast","söder":"south","sydväst":"southwest","väster":"west","nordväst":"northwest","Fortsätt rakt fram":"Continue straight ahead","Sedan: ":"Then: ","Nu":"Now"});
  Object.assign(EN_UI,{"Kuriosa":"Local lore","Dagens förslag":"Today's pick","öppnar vägbeskrivning i kartan":"opens directions in the map","Turen":"The tour"});
  const tr=s=>LANG==="en" && EN_UI[s]!==undefined ? EN_UI[s] : s;
  const VEH={"spårvagn":"tram","buss":"bus","båt":"boat","vagn":"tram","tåg":"train","flygbuss":"airport coach"};
  const vL=s=>LANG==="en" ? (VEH[s]||s) : s;
  const TAB={"Flygbussarna":"Flygbussarna airport coaches","Stockholm–Göteborg":"Stockholm–Gothenburg","Pendelbåt":"Commuter boat","Djurgårdsfärjan":"Djurgården ferry","Över Västerbron":"Across Västerbron bridge","Spårvagn mot havet":"Tram to the sea","Tvärs över Söder":"Across Södermalm"};
  const tabL=s=>LANG==="en" ? (TAB[s]||s) : s;
  const cap=s=>s.charAt(0).toUpperCase()+s.slice(1);
  // flygbussarna visas med flygplats/destination i stället för linjenummer
  const badgeOf=e=>e.badge||e.line;
  const nameOf=e=>e.mode==="walk" ? (LANG==="en"&&e.title_en?e.title_en:(e.title||e.label)) : e.mode==="flyg" ? "Flygbussarna" : e.mode==="train" ? cap(vL(e.vehicleLong)) : cap(vL(e.vehicleLong))+" "+e.line;
  // skyltens text (som på fordonet) om vi har den, annars ändhållplatsen
  const dest=e=>(e && (e.sign||e.to))||"";
  const destMatch=(e,txt)=>{ const t=normName(txt||""); if(!t) return false; return [e.sign,e.to].filter(Boolean).some(x=>{ const a=normName(x); return a && (a.includes(t)||t.includes(a)); }); };
  const lineRef=e=>e.mode==="walk" ? tr("promenaden") : e.mode==="flyg" ? tr("flygbussen") : e.mode==="train" ? tr("tåget") : tr("linje ")+e.line;
  const varL=s=>LANG==="en" ? (s||"").replace(/^Mot /,"To ") : s;
  document.documentElement.lang=LANG;
  let KIDS=false; try{ KIDS=localStorage.getItem("hp_kids")==="1"; }catch(e){}
  // barnversion (svenska, eller engelska där den finns)
  // bara "spana"-uppdrag visas; gissa-frågor upprepade oftast bara texten
  const spana=q=>q && !/^\s*(gissa|guess)\b/i.test(q) ? q : "";
  const kidsOf=x=>{ const k=KIDS && x && x.kids; if(!k) return null;
    if(LANG==="en") return k.t_en ? {text:k.t_en+(spana(k.q_en)?" "+k.q_en:""), audio:null} : null;
    return {text:k.t+(spana(k.q)?" "+k.q:""), audio:k.audio}; };
  // vilken text och vilket ljud som gäller för en hållplats/sevärdhet (språk och barnläge)
  function storyOf(st){
    const kd=kidsOf(st); if(kd) return {text:kd.text, audio:kd.audio, dur:null, kids:true};
    if(LANG==="en" && st.story_en) return {text:st.story_en, audio:st.audio_en, dur:st.dur_en};
    return {text:st.story||"", audio:LANG==="en"?null:st.audio, dur:st.dur};
  }
  const lookText=x=>{ const kd=kidsOf(x); return kd ? kd.text : (LANG==="en" && x.text_en ? x.text_en : x.text); };
  const lookAudio=x=>{ const kd=kidsOf(x); return kd ? kd.audio : (LANG==="en" ? x.audio_en : x.audio); };
  const $=id=>document.getElementById(id);
  const NS="http://www.w3.org/2000/svg";
  const svg=$("map");
  // ikoner ur spriten överst i dokumentet (#i-namn)
  function icoEl(n){ const s=document.createElementNS(NS,"svg"); s.setAttribute("class","ic"); s.setAttribute("aria-hidden","true");
    const u=document.createElementNS(NS,"use"); u.setAttribute("href","#i-"+n); s.appendChild(u); return s; }
  function label(e,n,text){ e.textContent=""; if(n) e.appendChild(icoEl(n)); e.appendChild(document.createTextNode(text)); return e; }
  const BADGE_ICO={"✈":"plane","🚆":"train","🚶":"walk","👻":"ghost","🎄":"tree"};
  function putBadge(e,txt){ const n=BADGE_ICO[txt]; e.textContent=""; if(n){ e.appendChild(icoEl(n)); e.setAttribute("aria-label",{plane:"Flyg",train:"Tåg",walk:"Promenad",ghost:"Spökvandring",tree:"Julvandring"}[n]||""); } else e.textContent=txt; return e; }
  function el(tag,attrs,parent){ const e=document.createElementNS(NS,tag); for(const k in attrs) e.setAttribute(k,attrs[k]); (parent||svg).appendChild(e); return e; }
  const playBtn=$("play"), hopBtn=$("hop"), listenBtn=$("listen"), stopAudioBtn=$("stopAudio"), list=$("stopList");

  // ---- Geometri ------------------------------------------------------------
  const K=111320;
  function toXY(lat,lon,lat0){ return [lon*K*Math.cos(lat0*Math.PI/180), lat*K]; }
  function projectOn(R, x, y, sMin, sMax){
    let best={s:0,d:1e18};
    for(let i=0;i<R.P.length-1;i++){
      if(R.cum[i+1]<sMin || R.cum[i]>sMax) continue;
      const [x1,y1]=R.P[i],[x2,y2]=R.P[i+1];
      const dx=x2-x1, dy=y2-y1, L2=dx*dx+dy*dy||1e-9;
      const t=Math.max(0,Math.min(1,((x-x1)*dx+(y-y1)*dy)/L2));
      const d=Math.hypot(x-(x1+t*dx), y-(y1+t*dy));
      if(d<best.d) best={s:R.cum[i]+t*Math.sqrt(L2), d};
    }
    return best;
  }
  function pointAt(R,s){
    s=Math.max(0,Math.min(R.len,s));
    let i=0; while(i<R.cum.length-2 && R.cum[i+1]<s) i++;
    const f=(s-R.cum[i])/((R.cum[i+1]-R.cum[i])||1);
    return { lat:R.route[i][0]+(R.route[i+1][0]-R.route[i][0])*f, lon:R.route[i][1]+(R.route[i+1][1]-R.route[i][1])*f };
  }
  function distM(a,b,lat0){ const p=toXY(a.lat,a.lon,lat0), q=toXY(b.lat,b.lon,lat0); return Math.hypot(p[0]-q[0],p[1]-q[1]); }

  // ---- Tillstånd -------------------------------------------------------------
  let DATA=null, T=null, R=null, guided=[];
  const S={ mode:"sim", s:0, playing:false, hopped:false, started:false, speed:10, voice:"guide",
            dwellUntil:0, simTime:0, last:0, played:new Set(), looked:new Set(), topic:-1,
            narr:null, pendingLook:null, gps:null, gpsWatch:null, gpsOn:false, gpsPoll:null, lastFix:0, gpsSeen:false, alight:-1, alightDone:false, curD:-1 };

  function prepTour(key){
    T=loaded[key];
    if(!T.sign && byId[key] && byId[key].sign) T.sign=byId[key].sign;
    const lat0=T.route[0][0];
    const P=T.route.map(p=>toXY(p[0],p[1],lat0));
    const cum=[0]; for(let i=1;i<P.length;i++) cum.push(cum[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));
    R={route:T.route,P,cum,len:cum[cum.length-1],lat0};
    let sPrev=0;
    T.stops.forEach(st=>{ const [x,y]=toXY(st.lat,st.lon,lat0); const pr=projectOn(R,x,y,sPrev-5,Infinity); st.s=pr.s; sPrev=pr.s; });
    T.looks.forEach(L=>{ const [x,y]=toXY(L.lat,L.lon,lat0); L.s=projectOn(R,x,y,0,Infinity).s; });
    guided=T.stops.map((st,i)=>st.story?i:-1).filter(i=>i>=0);
    T.v=T.speedKmh/3.6;
    // tidtabell: körtid + uppehåll vid varje hållplats
    T.stops.forEach((st,i)=>{ st.min=(st.s-T.stops[0].s)/T.v/60 + i*T.dwellSec/60; });
    T.total=T.mode==="walk" && T.minutes ? T.minutes : Math.round(T.stops[T.stops.length-1].min);
    $("stopsSum").textContent = T.mode==="walk" ? tr("Platser på promenaden") : tr("Alla guidade hållplatser");
    // två riktningar sköts av knappen i skylten – listan behövs bara när det finns fler (grenar)
    $("dirsPanel").hidden = T.mode==="walk" || (groups[T.group]||[]).length<=2;
    if(T.mode==="walk"){
      $("waPitch").textContent=(LANG==="en"?T.pitch_en:T.pitch)||"";
      const ul=$("waHl"); ul.textContent=""; ((LANG==="en"?T.highlights_en:T.highlights)||[]).forEach(h=>{ const li=document.createElement("li"); label(li,"star",h); ul.appendChild(li); });
      const bt=LANG==="en"?T.best_time_en:T.best_time;
      // "Spårvagn 1, 3. Buss 61" → "spårvagn 1, 3 eller buss 61"
      const lc=s=>{ let x=(s||"").replace(/\.\s*$/,"").replace(/\.\s+/g,LANG==="en"?" or ":" eller ").replace(/\b(Spårvagn|Buss|Båt)\b/g,m=>m.toLowerCase());
        return LANG==="en" ? x.replace(/spårvagn/g,"tram").replace(/buss/g,"bus").replace(/båt/g,"boat").replace(/ och /g," and ") : x; };
      $("waMeta").textContent=walkMeta(T)+" · "+(isLoop(T) ? tr("Runda från och till ")+T.from : tr("Start: ")+T.from+" · "+tr("Mål: ")+T.to)+(bt?" · "+bt:"")
        +(T.startNote?". "+tr("Hit kommer du med ")+lc(T.startNote)+".":"");
      buildPractical();
    }
  }

  // ---- Turväljare --------------------------------------------------------
  const tabs=$("tours");
  // ---- Linjeväljare -----------------------------------------------------------
  // index.json listar alla turer; varje tur laddas först när den väljs.
  const groups={}, byId={}, loaded={};
  const MODE_LABEL={tram:tr("Spårvagn"),bus:tr("Buss"),boat:tr("Båt"),train:tr("Tåg"),flyg:tr("Flygbuss"),walk:tr("Promenad")};
  const pick={city:null,mode:null,q:""};
  function buildIndex(){
    DATA.tours.forEach(e=>{ byId[e.id]=e; (groups[e.group]=groups[e.group]||[]).push(e.id); });
    // inlästa guideturer saknar egen skylttext: ta den från linjens vanliga tur åt samma håll
    DATA.tours.forEach(e=>{ if(e.sign) return;
      const sib=(groups[e.group]||[]).map(k=>byId[k]).find(x=>x.sign && normName(x.to)===normName(e.to));
      if(sib) e.sign=sib.sign; });
  }
  // linjefärg med läsbar text: byt till mörk/vit text eller mörka bakgrunden lite om kontrasten är under 4,5:1 (WCAG AA)
  function numLum(h){ const m=/^#?([0-9a-f]{6})$/i.exec(h||""); if(!m) return null; return [0,2,4].map(i=>parseInt(m[1].substr(i,2),16)/255).map(x=>x<=.03928?x/12.92:Math.pow((x+.055)/1.055,2.4)).reduce((s,x,i)=>s+x*[.2126,.7152,.0722][i],0); }
  function numCR(a,b){ const x=numLum(a), y=numLum(b); if(x===null||y===null) return 21; return (Math.max(x,y)+.05)/(Math.min(x,y)+.05); }
  function numInk(bg,fg){
    if(numCR(bg,fg)>=4.5) return [bg,fg];
    const dark="#111b1f", alt=numCR(bg,dark)>=numCR(bg,"#ffffff")?dark:"#ffffff";
    if(numCR(bg,alt)>=4.5) return [bg,alt];
    const m=/^#?([0-9a-f]{6})$/i.exec(bg); if(!m) return [bg,fg];
    let rgb=[0,2,4].map(i=>parseInt(m[1].substr(i,2),16)), out=bg;
    for(let k=0;k<12 && numCR(out,"#ffffff")<4.5;k++){ rgb=rgb.map(v=>Math.round(v*.92)); out="#"+rgb.map(v=>v.toString(16).padStart(2,"0")).join(""); }
    return [out,"#ffffff"];
  }
  function paintNum(elm,color){
    if(!color) return;
    const [bg,fg]=numInk(color[0],color[1]);
    elm.style.background=bg; elm.style.color=fg;
    elm.style.boxShadow = color[0].toLowerCase()==="#ffffff" ? "inset 0 0 0 2px "+color[1] : "none";
  }
  function segButtons(box,items,current,onPick){
    box.textContent="";
    items.forEach(([val,label])=>{ const b=document.createElement("button"); b.type="button"; b.textContent=label;
      b.setAttribute("aria-pressed", val===current ? "true":"false"); b.addEventListener("click",()=>onPick(val)); box.appendChild(b); });
  }
  function buildTabs(){
    const cities=[...new Set(DATA.tours.map(e=>e.city))];
    { const mn=$("metroNote"); if(mn){ mn.hidden=pick.city!=="Stockholm"; mn.textContent=tr("Tunnelbanan finns inte med, eftersom den mest går under jord där det inte finns något att titta på. Spårvagnar, lokalbanor, bussar och båtar finns med."); } }
    segButtons($("cityPick"),cities.map(c=>[c,LANG==="en"&&c==="Göteborg"?"Gothenburg":c]),pick.city,c=>{ pick.city=c; pick.mode=null; saveCity(c); buildTabs(); });
    const inCity=DATA.tours.filter(e=>e.city===pick.city || (e.cities||[]).includes(pick.city));
    $("cityName").textContent=LANG==="en"&&pick.city==="Göteborg"?"Gothenburg":pick.city; buildSuggest(); buildFeatured(); buildWalks(); buildRounds(); drawFirst(); buildStamps(); try{ hlEntryMeta(); }catch(e){} try{ bbEntrySync(); }catch(e){}
    const modes=["tram","bus","boat","train","flyg"].filter(m=>inCity.some(e=>e.mode===m));
    if(!modes.includes(pick.mode)) pick.mode=modes[0];
    segButtons($("modePick"),modes.map(m=>[m,MODE_LABEL[m]+" ("+new Set(inCity.filter(e=>e.mode===m).map(e=>e.group)).size+")"]),pick.mode,m=>{ pick.mode=m; buildTabs(); });
    const q=pick.q.trim().toLowerCase();
    // söker man på en linje som finns som ett annat färdmedel (eller i den andra staden) byts valet automatiskt
    const hit=e=>e.line.toLowerCase().startsWith(q);
    if(q && !inCity.some(e=>e.mode===pick.mode && hit(e))){
      const exact=e=>e.line.toLowerCase()===q;
      const alt=inCity.find(exact) || DATA.tours.find(exact) || inCity.find(hit) || DATA.tours.find(hit);
      if(alt){ pick.city=alt.city; pick.mode=alt.mode; return buildTabs(); }
    }
    tabs.textContent="";
    const seen=new Set();
    inCity.filter(e=>e.mode===pick.mode && (!q || e.line.toLowerCase().startsWith(q))).forEach(e=>{
      if(seen.has(e.group)) return; seen.add(e.group);
      const first=byId[groups[e.group].find(id=>!byId[id].guide)||groups[e.group][0]];
      const btn=document.createElement("button");
      btn.type="button"; btn.className="tour chip-only"; btn.dataset.group=e.group;
      btn.title=first.from+" – "+first.to+(first.tab?" · "+tabL(first.tab):"");
      btn.setAttribute("aria-label",nameOf(first)+", "+btn.title);
      const n=document.createElement("span"); n.className="num"+(e.label?" lbl":""); if(e.label){ n.textContent=""; n.append(icoEl("plane"),document.createTextNode(e.label)); } else putBadge(n,e.line); paintNum(n,first.color);
      btn.append(n);
      if(groups[e.group].some(id=>byId[id].guide)){ const v=document.createElement("small"); v.className="has-voice"; v.appendChild(icoEl("volume")); btn.append(v); }
      btn.setAttribute("aria-current", T && T.group===e.group ? "true":"false");
      // linjer med inläst röst öppnar röstturen först
      btn.addEventListener("click",()=>{ const k=groups[e.group].find(id=>byId[id].guide)||groups[e.group].find(id=>byId[id].city===pick.city)||groups[e.group][0]; if(location.hash!=="#"+k) location.hash=k; else route(); });
      tabs.appendChild(btn);
    });
    if(!tabs.children.length){ const p=document.createElement("span"); p.className="muted"; p.textContent=tr("Ingen linje matchar."); tabs.appendChild(p); }
  }
  // utvalda turer med inläst röst (kort med bild) på startsidan
  async function buildFeatured(){
    const box=$("featured"), list=DATA.tours.filter(e=>e.guide && e.city===pick.city);
    $("featSec").hidden=!list.length;
    if(box.dataset.city===pick.city) return; box.dataset.city=pick.city; box.textContent="";
    for(const e of list){
      const b=document.createElement("button"); b.type="button"; b.className="fcard";
      const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
      const t=document.createElement("b"); t.textContent=tr("Mot ")+dest(e);
      const m=document.createElement("small"); m.textContent=(LANG==="en"?"Swedish guide "+e.guide+" · English computer voice":"Guiden "+e.guide)+(e.guided?" · "+e.guided+tr(" berättelser"):"");
      b.append(n,t,m); b.addEventListener("click",()=>{ location.hash=e.id; });
      box.appendChild(b);
      fetchTour(e.id).then(t=>{ const st=t.stops.find(s=>s.images&&s.images.length); if(st) b.style.backgroundImage="url(\""+st.images[0].src.replace(/"/g,"%22")+"\")"; }).catch(()=>{});
    }
  }
  // ---- Upptäck till fots: guidade promenader (tools/walk_build.py) ----
  // säsongsturer: julvandringar syns 15 nov–6 jan (?jul visar dem ändå, för test)
  const JUL_FORCE=(()=>{ try{ const q=new URLSearchParams(location.search); if(q.has("jul")) sessionStorage.setItem("hp_jul",q.get("jul")==="0"?"0":"1"); return sessionStorage.getItem("hp_jul"); }catch(e){ return null; } })();
  function julTime(d){ d=d||new Date(); const m=d.getMonth(), dd=d.getDate(); return (m===10 && dd>=15) || m===11 || (m===0 && dd<=6); }
  const JUL_ON = JUL_FORCE==="1" ? true : JUL_FORCE==="0" ? false : julTime();
  const inSeason=e=>!e.season || (e.season==="jul" && JUL_ON);
  const walksIn=c=>DATA.tours.filter(e=>e.mode==="walk" && e.city===c && !e.round && inSeason(e));
  const isLoop=e=>e.mode==="walk" && normName(e.from)===normName(e.to);
  const kmTxt=km=>(LANG==="en"?String(km):String(km).replace(".",","))+" km";
  function walkMeta(e){ return kmTxt(e.km)+" · "+tr("ca ")+e.minutes+" min"; }
  function buildWalks(){
    const box=$("walkFeat"), list=walksIn(pick.city).sort((a,b)=>(a.season?-1:a.ghost?1:0)-(b.season?-1:b.ghost?1:0));
    $("walkSec").hidden=false; $("walkFeat").hidden=!list.length; $("walkSub").hidden=false;   // kortet "Spela in din promenad" visas alltid
    $("walkSub").textContent=tr("Det finns mycket att se och upptäcka i ")+pick.city+". "+(list.length?tr("Gå en av våra färdiga promenader eller ge dig ut på en alldeles egen upptäcktsfärd och utforska fritt."):tr("Ge dig ut på en alldeles egen upptäcktsfärd och utforska fritt."));
    if(box.dataset.city===pick.city+LANG) return; box.dataset.city=pick.city+LANG; box.textContent="";
    list.forEach(e=>{
      const b=document.createElement("button"); b.type="button"; b.className="fcard rfeat wcard"+(e.ghost?" ghost":"")+(e.season==="jul"?" jul":"");
      const k=document.createElement("span"); k.className="rkind";
      if(e.season==="jul") label(k,"tree",tr("Julvandring")); else if(e.ghost) label(k,"ghost",tr("Spökvandring")); else label(k,"walk",tr("Promenad"));
      const t=document.createElement("b"); t.textContent=nameOf(e);
      const m=document.createElement("small"); m.textContent=walkMeta(e)+" · "+(isLoop(e)?tr("runda från "):tr("från "))+e.from;
      const pt=(LANG==="en"?e.pitch_en:e.pitch)||""; if(pt){ const pp=document.createElement("span"); pp.className="pitch"; pp.textContent=pt; b.append(pp); }
      const pp=b.querySelector(".pitch"); b.textContent="";
      const r=ratingTxt(e.group); b.append(k,t); if(pp) b.append(pp); b.append(m);
      if(r){ const rs=document.createElement("small"); rs.className="rate"; label(rs,"star",r); b.append(rs); }
      b.addEventListener("click",()=>{ hit("walk",e.id); location.hash=e.id; });
      if(e.img) b.style.backgroundImage="url(\""+e.img.replace(/"/g,"%22")+"\")";
      box.appendChild(b);
    });
  }
  // vid en hållplats där en promenad börjar: erbjud den
  function walksFrom(st){
    if(!T || T.mode==="walk" || !st) return [];
    return walksIn(T.city).filter(w=>normName(w.from)===normName(st.name));
  }
  function buildDirs(){
    const box=$("dirs"); box.textContent="";
    const nm=document.createElement("span"); nm.className="route-name";
    nm.textContent=nameOf(T)+(T.label?" · "+T.label:(T.tab?" · "+tabL(T.tab):""));
    box.appendChild(nm);
    [...groups[T.group]].sort((a,b)=>(byId[b].guide?1:0)-(byId[a].guide?1:0)).forEach(k=>{
      const t=byId[k];
      const b=document.createElement("button"); b.type="button"; b.className="dir";
      b.setAttribute("aria-pressed", k===T.id ? "true":"false");
      label(b,t.guide?"volume":null,tr("Mot ")+dest(t));
      b.addEventListener("click",()=>{ if(location.hash!=="#"+k) location.hash=k; else route(); });
      box.appendChild(b);
    });
  }
  async function fetchTour(id){
    if(!loaded[id]){ const r=await fetch("data/tours/"+encodeURIComponent(id)+".json"); if(!r.ok) throw new Error(r.status); loaded[id]=await r.json(); }
    return loaded[id];
  }

  // ---- Karta ---------------------------------------------------------------
  let vehicle=null, gpsDot=null, donePath=null, majorDots=[], minorDots=[], radii=[], proj=null;
  function drawMap(){
    svg.textContent="";
    const W=640,H=520,pad=64;
    const xs=R.P.map(p=>p[0]), ys=R.P.map(p=>p[1]);
    const minX=Math.min(...xs),maxX=Math.max(...xs),minY=Math.min(...ys),maxY=Math.max(...ys);
    const sc=Math.min((W-2*pad)/((maxX-minX)||1),(H-2*pad)/((maxY-minY)||1));
    const ox=(W-(maxX-minX)*sc)/2, oy=(H-(maxY-minY)*sc)/2;
    proj=(lat,lon)=>{ const [x,y]=toXY(lat,lon,R.lat0); return [ox+(x-minX)*sc, oy+(maxY-y)*sc]; };
    proj.scale=sc;
    el("rect",{x:0,y:0,width:W,height:H,class:"map-land"});
    // skalstock
    const m500=500*sc, barLen = m500>40 ? m500 : 1000*sc, barLbl = m500>40 ? "500 m" : "1 km";
    el("line",{x1:20,y1:H-22,x2:20+barLen,y2:H-22,stroke:"currentColor",class:"compass","stroke-width":2});
    el("text",{x:20,y:H-30,class:"compass"}).textContent=barLbl;
    el("text",{x:W-38,y:28,class:"compass"}).textContent="N ↑";
    const pts=T.route.map(p=>proj(p[0],p[1]));
    const d="M"+pts.map(p=>p[0].toFixed(1)+","+p[1].toFixed(1)).join(" L");
    el("path",{d,class:"map-route-bg"});
    // radier för "titta ut"
    radii=T.looks.map(L=>{ const [x,y]=proj(L.lat,L.lon); const c=el("circle",{cx:x,cy:y,r:Math.max(6,L.r*sc),class:"map-radius"}); el("title",{},c).textContent=lookLbl(L)+": "+lookText(L); return c; });
    el("path",{d,class:"map-route"});
    donePath=el("path",{d:"",class:"map-done"});
    minorDots=[]; majorDots=[];
    const boxes=[];
    function free(b){ return b.x>2 && b.x+b.w<W-2 && b.y>2 && b.y+b.h<H-2 && !boxes.some(o=>b.x<o.x+o.w && b.x+b.w>o.x && b.y<o.y+o.h && b.y+b.h>o.y); }
    T.stops.forEach((st,i)=>{
      const [x,y]=proj(st.lat,st.lon);
      if(!st.story){ const c=el("circle",{cx:x,cy:y,r:3.5,class:"map-minor"}); el("title",{},c).textContent=st.name; minorDots.push([i,c]); return; }
      boxes.push({x:x-9,y:y-9,w:18,h:18});
    });
    T.stops.forEach((st,i)=>{
      if(!st.story) return;
      const [x,y]=proj(st.lat,st.lon);
      const c=el("circle",{cx:x,cy:y,r:7,class:"map-stop"});
      el("title",{},c).textContent=st.name;
      c.addEventListener("click",()=>jumpTo(i));
      majorDots.push([i,c]);
      const w=st.name.length*7.4+6, h=16;
      const cands=[[x+12,y-8,"start"],[x-12-w,y-8,"end"],[x-w/2,y-28,"middle"],[x-w/2,y+12,"middle"],[x+10,y-26,"start"],[x-10-w,y+8,"end"],[x+10,y+8,"start"],[x-10-w,y-26,"end"]];
      const inside=([bx,by])=>bx>2 && bx+w<W-2 && by>2 && by+h<H-2;
      const endpoint = i===guided[0] || i===guided[guided.length-1];
      let pick=cands.find(([bx,by])=>free({x:bx,y:by,w,h}));
      if(!pick){ if(!endpoint) return; pick=cands.find(inside)||cands[0]; }  // trångt: namnet syns vid hovring
      boxes.push({x:pick[0],y:pick[1],w,h});
      const tx = pick[2]==="start"?pick[0]+3 : pick[2]==="end"?pick[0]+w-3 : pick[0]+w/2;
      const t=el("text",{x:tx,y:pick[1]+12,"text-anchor":pick[2],class:"map-label"});
      t.textContent=st.name; t.addEventListener("click",()=>jumpTo(i));
    });
    gpsDot=el("circle",{cx:-50,cy:-50,r:7,class:"gps-dot"}); gpsDot.style.display="none";
    vehicle=el("g",{});
    const vb=el("rect",{x:-16,y:-10,width:32,height:20,rx:6,class:"tram-body"},vehicle);
    const vi=BADGE_ICO[badgeOf(T)];
    const vt= vi ? el("use",{href:"#i-"+vi,x:-8,y:-8,width:16,height:16},vehicle) : el("text",{x:0,y:4,"text-anchor":"middle",class:"tram-num"},vehicle);
    if(vi) vt.style.color=T.color?T.color[1]:"#fff"; else vt.textContent=badgeOf(T);
    if(T.color){ vb.style.fill=T.color[0]; vb.style.stroke=T.color[1]; vt.style.fill=T.color[1];
      if(T.color[0].toLowerCase()!=="#ffffff") donePath.style.stroke=T.color[0]; }
    if(GL.ready) glDrawTour();
  }
  function drawPosition(){
    if(SAVE.dark) return;
    const p=pointAt(R,S.s); const [x,y]=proj(p.lat,p.lon);
    vehicle.setAttribute("transform","translate("+x.toFixed(1)+","+y.toFixed(1)+")");
    vehicle.style.display = (S.mode==="gps" && !S.gpsSeen) ? "none" : "";
    const pts=[]; for(let i=0;i<R.cum.length && R.cum[i]<S.s;i++) pts.push(proj(T.route[i][0],T.route[i][1]));
    pts.push([x,y]);
    donePath.setAttribute("d","M"+pts.map(q=>q[0].toFixed(1)+","+q[1].toFixed(1)).join(" L"));
    majorDots.forEach(([i,c])=>c.classList.toggle("done",T.stops[i].s<=S.s+5));
    minorDots.forEach(([i,c])=>c.classList.toggle("done",T.stops[i].s<=S.s+5));
    radii.forEach((c,k)=>c.classList.toggle("done",S.looked.has(k)));
    if(S.mode==="gps" && S.gps){ const [gx,gy]=proj(S.gps.lat,S.gps.lon); gpsDot.setAttribute("cx",gx); gpsDot.setAttribute("cy",gy); gpsDot.style.display=""; }
    else gpsDot.style.display="none";
    if(GL.ready) glPosition();
  }

  // ---- Riktig karta: MapLibre med OpenFreeMap (gratis, ingen nyckel) ------------
  // Laddas om webbläsaren får hämta den. Annars (t.ex. i förhandsvisningen) visas SVG-kartan ovan.
  const GL={map:null,ready:false,follow:true,cam:"follow",hs:null,lastHead:0,vehicle:null,vehEl:null,gps:null,lastDone:0,lastPan:0,doneKey:""};
  const GL_VER="4.7.1";
  function loadGL(){
    return new Promise((res,rej)=>{
      if(window.maplibregl) return res();
      const t=setTimeout(()=>rej(new Error("timeout")),8000);
      const css=document.createElement("link"); css.rel="stylesheet"; css.href="https://unpkg.com/maplibre-gl@"+GL_VER+"/dist/maplibre-gl.css"; document.head.appendChild(css);
      const sc=document.createElement("script"); sc.src="https://unpkg.com/maplibre-gl@"+GL_VER+"/dist/maplibre-gl.js";
      sc.onload=()=>{ clearTimeout(t); res(); }; sc.onerror=()=>{ clearTimeout(t); rej(new Error("load")); };
      document.head.appendChild(sc);
    });
  }
  function glStart(){ if(GL.started || !GL.canStart) return; GL.started=true; loadGL().then(initGL).catch(()=>{ GL.started=false; }); }
  function isDark(){
    const a=document.documentElement.getAttribute("data-theme");
    return a ? a==="dark" : window.matchMedia("(prefers-color-scheme: dark)").matches;
  }
  function initGL(){
    const style="https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"); GL.style=style;
    let map;
    try{ map=new maplibregl.Map({container:"mapgl",style,center:[11.97,57.70],zoom:11,attributionControl:{compact:true},cooperativeGestures:false}); }
    catch(e){ return; }
    GL.map=map;
    const fail=setTimeout(()=>{ if(!GL.ready){ try{map.remove();}catch(e){} GL.map=null; } },9000);
    map.addControl(new maplibregl.NavigationControl({showCompass:false}),"top-right");
    map.on("load",()=>{
      clearTimeout(fail);
      // svenska ortnamn i kartan där de finns
      try{ map.getStyle().layers.forEach(l=>{ if(l.type==="symbol" && l.layout && l.layout["text-field"]) map.setLayoutProperty(l.id,"text-field",["coalesce",["get","name:sv"],["get","name"]]); }); }catch(e){}
      GL.ready=true;
      svg.hidden=true; $("mapglWrap").hidden=false; map.resize();
      if(T) { glDrawTour(); glPosition(true); }
    });
    map.on("dragstart",()=>{ GL.follow=false; GL.cam="free"; locBtnUpdate(); label($("followBtn"),"locate", T && T.mode==="walk" ? tr("Visa var jag är") : tr("Följ fordonet")); $("followBtn").hidden=gpsLive(); });
    map.on("rotate",compassUpdate); map.on("pitch",compassUpdate);
    map.on("zoomend",e=>{ if(GL.nav3d && e.originalEvent) GL.navZoom=map.getZoom(); });
    $("followBtn").addEventListener("click",()=>{ GL.follow=true; GL.cam="follow"; $("followBtn").hidden=true; GL.lastPan=0; locBtnUpdate(); glPosition(true); });
    map.on("click","gl-major",e=>{ const f=e.features&&e.features[0]; if(f) jumpTo(f.properties.i); });
    map.on("mouseenter","gl-major",()=>map.getCanvas().style.cursor="pointer");
    map.on("mouseleave","gl-major",()=>map.getCanvas().style.cursor="");
  }
  const lineColor=()=> !T.color || T.color[0].toLowerCase()==="#ffffff" ? (T.color?T.color[1]:"#0d2a33") : T.color[0];
  function circle(lat,lon,r){ const pts=[]; for(let k=0;k<=32;k++){ const a=k/32*2*Math.PI; pts.push([lon+r*Math.cos(a)/(111320*Math.cos(lat*Math.PI/180)), lat+r*Math.sin(a)/111320]); } return pts; }
  function stopFeatures(){
    return {type:"FeatureCollection",features:T.stops.map((st,i)=>({type:"Feature",geometry:{type:"Point",coordinates:[st.lon,st.lat]},
      properties:{i,name:st.name,major:!!st.story,done:st.s<=S.s+5}}))};
  }
  function doneLine(){
    const c=[]; for(let i=0;i<R.cum.length && R.cum[i]<S.s;i++) c.push([T.route[i][1],T.route[i][0]]);
    const p=pointAt(R,S.s); c.push([p.lon,p.lat]); if(c.length<2) c.push(c[0]);
    return {type:"Feature",geometry:{type:"LineString",coordinates:c},properties:{}};
  }
  function glDrawTour(){
    const map=GL.map; if(!map) return;
    ["gl-3d","gl-rest","gl-man-case","gl-man-hcase","gl-man","gl-man-head","gl-route-casing","gl-route","gl-done","gl-radius-fill","gl-radius-line","gl-minor","gl-major","gl-labels"].forEach(id=>{ if(map.getLayer(id)) map.removeLayer(id); });
    ["gl-route","gl-done","gl-radii","gl-stops","gl-rest","gl-man"].forEach(id=>{ if(map.getSource(id)) map.removeSource(id); });
    const col=lineColor();
    map.addSource("gl-route",{type:"geojson",data:{type:"Feature",geometry:{type:"LineString",coordinates:T.route.map(p=>[p[1],p[0]])},properties:{}}});
    map.addSource("gl-done",{type:"geojson",data:doneLine()});
    map.addSource("gl-radii",{type:"geojson",data:{type:"FeatureCollection",features:T.looks.map((L,k)=>({type:"Feature",geometry:{type:"Polygon",coordinates:[circle(L.lat,L.lon,L.r)]},properties:{k,text:lookText(L)}}))}});
    map.addSource("gl-stops",{type:"geojson",data:stopFeatures()});
    map.addLayer({id:"gl-radius-fill",type:"fill",source:"gl-radii",paint:{"fill-color":"#f2b705","fill-opacity":0.15}});
    map.addLayer({id:"gl-radius-line",type:"line",source:"gl-radii",paint:{"line-color":"#c99700","line-width":1.2,"line-dasharray":[2,2]}});
    map.addLayer({id:"gl-route-casing",type:"line",source:"gl-route",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":isDark()?"#0b1a1f":"#ffffff","line-width":9}});
    map.addLayer({id:"gl-route",type:"line",source:"gl-route",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":col,"line-width":5,"line-opacity":0.45}});
    map.addLayer({id:"gl-done",type:"line",source:"gl-done",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":col,"line-width":5}});
    map.addLayer({id:"gl-minor",type:"circle",source:"gl-stops",filter:["!",["get","major"]],paint:{"circle-radius":3.5,"circle-color":"#ffffff","circle-stroke-color":"#557079","circle-stroke-width":1.5}});
    map.addLayer({id:"gl-major",type:"circle",source:"gl-stops",filter:["get","major"],paint:{"circle-radius":7,"circle-color":["case",["get","done"],col,"#ffffff"],"circle-stroke-color":col,"circle-stroke-width":3}});
    map.addLayer({id:"gl-labels",type:"symbol",source:"gl-stops",filter:["get","major"],
      layout:{"text-field":["get","name"],"text-font":["Noto Sans Bold"],"text-size":12,"text-offset":[0,1.2],"text-anchor":"top","text-optional":true},
      paint:{"text-color":isDark()?"#e6f0f1":"#0d2a33","text-halo-color":isDark()?"#0b1a1f":"#ffffff","text-halo-width":1.6}});
    if(!navTurns()) GL.nav3d=false;
    glNavAdd(); glNavLayers();
    if(GL.vehicle) GL.vehicle.remove();
    const v=document.createElement("div"); v.className="gl-vehicle"; putBadge(v,badgeOf(T));
    if(T.color){ v.style.background=T.color[0]; v.style.color=T.color[1]; v.style.borderColor=T.color[1]; }
    GL.vehEl=v; GL.vehicle=new maplibregl.Marker({element:v}).setLngLat([T.route[0][1],T.route[0][0]]).addTo(map);
    if(!GL.gps){ const g=document.createElement("div"); g.className="gl-gps-wrap"; g.innerHTML='<div class="gl-cone"></div><div class="gl-gps"></div>'; GL.gpsEl=g;
      GL.gps=new maplibregl.Marker({element:g,rotationAlignment:"map"}).setLngLat([0,0]); }
    const b=new maplibregl.LngLatBounds(); T.route.forEach(p=>b.extend([p[1],p[0]]));
    if(!GL.nav3d) map.fitBounds(b,{padding:40,duration:0});
    GL.follow=true; GL.cam="follow"; $("followBtn").hidden=true; GL.doneKey=""; GL.brg=null; locBtnUpdate(); compassUpdate();
  }
  function glPosition(force){
    const map=GL.map; if(!map || !GL.vehicle) return;
    const p=pointAt(R,S.s);
    GL.vehicle.setLngLat([p.lon,p.lat]);
    GL.vehEl.style.display = (S.mode==="gps" && !S.gpsSeen) ? "none" : "";
    if(S.mode==="gps" && S.gps){ GL.gps.setLngLat([S.gps.lon,S.gps.lat]).addTo(map); } else GL.gps.remove();
    locBtnUpdate();
    const now=performance.now();
    if(force || now-GL.lastDone>300){
      GL.lastDone=now;
      const src=map.getSource("gl-done"); if(src) src.setData(doneLine());
      const key=T.stops.filter(st=>st.s<=S.s+5).length;
      if(key!==GL.doneKey){ GL.doneKey=key; const ss=map.getSource("gl-stops"); if(ss) ss.setData(stopFeatures()); }
    }
    const moving = (S.mode==="sim" && S.started) || (S.mode==="gps" && S.gpsSeen);
    if(GL.nav3d){
      glNavUpdate(force);
      if(GL.follow && (force || now-GL.lastPan>400)){ GL.lastPan=now; glNavCamera(S.mode==="gps" && S.gps && S.gpsSeen ? [S.gps.lon,S.gps.lat] : [p.lon,p.lat]); }
      return;
    }
    if(GL.cam==="heading" && gpsLive()) return;   // kompassläget sköts av glHeadTick
    if(GL.follow && moving && (force || now-GL.lastPan>1000)){
      GL.lastPan=now;
      const c=S.mode==="gps" && S.gps ? [S.gps.lon,S.gps.lat] : [p.lon,p.lat];
      map.easeTo({center:c,zoom:Math.max(map.getZoom(),15),duration:900});
    }
  }

  // ---- Navigeringsvy i 3D (promenader): kartan följer gångriktningen, lutad, med husen i 3D,
  // pilar vid de närmaste svängarna och den gångna delen av vägen nedtonad ----------------------
  function nav3d(on){
    GL.nav3d=!!on && !!navTurns();
    const b=$("nav3dBtn"); b.setAttribute("aria-pressed",GL.nav3d?"true":"false"); b.classList.toggle("on",GL.nav3d);
    const map=GL.map; if(!map || !GL.ready) return;
    glNavLayers();
    if(GL.nav3d){ GL.follow=true; if(GL.cam==="free") GL.cam="follow"; $("followBtn").hidden=true; GL.brg=null; GL.navZoom=null; GL.lastNav=0; glNavUpdate(true); glPosition(true); }
    else { const p=pointAt(R,S.s); if(GL.cam==="heading") GL.cam="follow"; locBtnUpdate(); map.easeTo({center:[p.lon,p.lat],pitch:0,bearing:0,zoom:Math.min(map.getZoom(),16),padding:{top:0,bottom:0,left:0,right:0},duration:900}); GL.lastPan=performance.now(); }
  }
  // ---- Som i Google Maps: blå prick med ljuskägla åt det håll telefonen pekar, platsknapp (fri → följ → kompass)
  // och kompassnål som visas när kartan är vriden (tryck = norr uppåt) ----
  const gpsLive=()=>!!(T && S.mode==="gps" && S.gps);
  const headFresh=()=>HEAD.deg!=null && Date.now()-HEAD.at<3000;
  function locBtnUpdate(){
    const b=$("locBtn"); if(!b) return;
    const on=gpsLive() && GL.ready; b.hidden=!on; if(!on) return;
    if(!$("followBtn").hidden) $("followBtn").hidden=true;
    b.classList.toggle("follow",GL.cam!=="free"); b.classList.toggle("heading",GL.cam==="heading");
    b.querySelector("use").setAttribute("href",GL.cam==="heading"?"#i-nav":"#i-locate");
    b.setAttribute("aria-label",tr(GL.cam==="free"?"Visa var jag är":GL.cam==="follow"?"Vrid kartan efter telefonen":"Norr uppåt"));
  }
  function compassUpdate(){
    const map=GL.map, b=$("compassBtn"); if(!map || !b) return;
    const br=map.getBearing(), show=Math.abs(br)>0.5 || map.getPitch()>1;
    b.hidden=!show; if(show) b.querySelector("svg").style.transform="rotate("+(-br)+"deg)";
  }
  function northUp(){
    const map=GL.map; if(!map) return;
    if(GL.nav3d) nav3d(false);
    if(GL.cam==="heading") GL.cam="follow";
    map.easeTo({bearing:0,pitch:0,duration:500}); locBtnUpdate();
  }
  $("compassBtn").addEventListener("click",northUp);
  $("locBtn").addEventListener("click",()=>{
    enableCompass();
    if(GL.cam==="free"){ GL.cam="follow"; GL.follow=true; GL.lastPan=0; glPosition(true); }
    else if(GL.cam==="follow"){ GL.cam="heading"; GL.follow=true; GL.hs=headFresh()?HEAD.deg:(GL.map?GL.map.getBearing():0); GL.lastHead=0;
      if(!GL.nav3d && GL.map) GL.map.easeTo({center:[S.gps.lon,S.gps.lat],zoom:Math.max(GL.map.getZoom(),17),duration:500}); }
    else { GL.cam="follow"; if(!GL.nav3d) northUp(); }
    locBtnUpdate();
  });
  // jämnar ut kompassen, ritar käglan och vrider kartan i kompassläget (~8 gånger i sekunden)
  setInterval(()=>{
    const map=GL.map; if(!map || !GL.ready || !GL.gpsEl || document.hidden) return;
    const fresh=headFresh();
    if(fresh){ if(GL.hs==null) GL.hs=HEAD.deg; else { const d=angDiff(HEAD.deg,GL.hs); GL.hs=(GL.hs+d*(Math.abs(d)>40?0.5:0.25)+360)%360; } }
    GL.gpsEl.classList.toggle("nohead",!fresh);
    if(fresh) GL.gps.setRotation(GL.hs);
    if(GL.cam!=="heading" || !gpsLive() || GL.nav3d) return;
    const now=performance.now(), br=map.getBearing(), d=fresh?Math.abs(angDiff(GL.hs,br)):0;
    if(now-GL.lastHead>1000 || d>3){ GL.lastHead=now; map.easeTo({center:[S.gps.lon,S.gps.lat],bearing:fresh?GL.hs:br,duration:180,easing:x=>x}); }
  },125);
  Object.assign(EN_UI,{"Visa var jag är":"Show my location","Vrid kartan efter telefonen":"Rotate the map with your phone","Norr uppåt":"North up"});
  $("compassBtn").setAttribute("aria-label",tr("Norr uppåt"));
  $("nav3dBtn").addEventListener("click",()=>{ nav3d(!GL.nav3d); hit("nav3d",T?T.id:""); });
  function restLine(){
    const c=[]; const p=pointAt(R,S.s); c.push([p.lon,p.lat]);
    for(let i=0;i<R.cum.length;i++) if(R.cum[i]>S.s) c.push([T.route[i][1],T.route[i][0]]);
    if(c.length<2) c.push(c[0]);
    return {type:"Feature",geometry:{type:"LineString",coordinates:c},properties:{}};
  }
  // en pil längs vägen från 15 m före till ca 20 m efter svängen, med spets
  function manFeatures(){
    const tl=navTurns(), fs=[]; if(!tl) return {type:"FeatureCollection",features:fs};
    const cosL=Math.cos(R.lat0*Math.PI/180), ll=(x,y)=>[x/(K*cosL), y/K];
    let n=0;
    for(let k=NAV.i;k<tl.length && n<3;k++){
      const t=tl[k]; if(t.type==="arrive" || t.s<S.s-12) continue;
      const a=Math.max(0,t.s-15), b=Math.min(R.len,t.s+12);
      if(b-a<6) continue;
      const c=[]; const pa=pointAt(R,a); c.push([pa.lon,pa.lat]);
      for(let i=0;i<R.cum.length;i++) if(R.cum[i]>a && R.cum[i]<b) c.push([T.route[i][1],T.route[i][0]]);
      const pb=pointAt(R,b); c.push([pb.lon,pb.lat]);
      const q=pointAt(R,Math.max(a,b-6)), [x0,y0]=toXY(q.lat,q.lon,R.lat0), [x1,y1]=toXY(pb.lat,pb.lon,R.lat0);
      const L=Math.hypot(x1-x0,y1-y0)||1, ux=(x1-x0)/L, uy=(y1-y0)/L;
      const head=[ll(x1+ux*8,y1+uy*8), ll(x1-uy*5.5,y1+ux*5.5), ll(x1+uy*5.5,y1-ux*5.5)]; head.push(head[0]);
      const props={next:n===0};
      fs.push({type:"Feature",geometry:{type:"LineString",coordinates:c},properties:props});
      fs.push({type:"Feature",geometry:{type:"Polygon",coordinates:[head]},properties:props});
      n++;
    }
    return {type:"FeatureCollection",features:fs};
  }
  // lagren läggs till i glDrawTour (och efter byte av kartstil); här bara synlighet och stil
  function glNavAdd(){
    const map=GL.map; if(!map || !navTurns()) return;
    const dark=isDark(), col=lineColor(), cas=dark?"#0b1a1f":"#0d2a33";
    if(map.getSource("openmaptiles") && !map.getLayer("gl-3d")){
      try{ map.addLayer({id:"gl-3d",type:"fill-extrusion",source:"openmaptiles","source-layer":"building",minzoom:14,layout:{visibility:"none"},
        paint:{"fill-extrusion-color":dark?"#2c383c":"#dde2e5","fill-extrusion-height":["coalesce",["get","render_height"],8],
               "fill-extrusion-base":["coalesce",["get","render_min_height"],0],"fill-extrusion-opacity":dark?0.9:0.8}},"gl-radius-fill"); }catch(e){}
    }
    map.addSource("gl-rest",{type:"geojson",data:restLine()});
    map.addSource("gl-man",{type:"geojson",data:manFeatures()});
    map.addLayer({id:"gl-rest",type:"line",source:"gl-rest",layout:{"line-join":"round","line-cap":"round",visibility:"none"},paint:{"line-color":col,"line-width":7}},"gl-minor");
    const isL=["==",["geometry-type"],"LineString"], isP=["==",["geometry-type"],"Polygon"];
    map.addLayer({id:"gl-man-case",type:"line",source:"gl-man",filter:isL,layout:{"line-join":"round","line-cap":"round",visibility:"none"},paint:{"line-color":cas,"line-width":14}});
    map.addLayer({id:"gl-man-hcase",type:"line",source:"gl-man",filter:isP,layout:{"line-join":"round",visibility:"none"},paint:{"line-color":cas,"line-width":3}});
    map.addLayer({id:"gl-man",type:"line",source:"gl-man",filter:isL,layout:{"line-join":"round","line-cap":"butt",visibility:"none"},
      paint:{"line-color":["case",["get","next"],"#ffcc33","#ffffff"],"line-width":8}});
    map.addLayer({id:"gl-man-head",type:"fill",source:"gl-man",filter:isP,layout:{visibility:"none"},paint:{"fill-color":["case",["get","next"],"#ffcc33","#ffffff"]}});
  }
  function glNavLayers(){
    const map=GL.map; if(!map || !GL.ready || !map.getLayer("gl-route")) return;
    const on=!!GL.nav3d, vis=on?"visible":"none", col=lineColor();
    ["gl-3d","gl-rest","gl-man-case","gl-man-hcase","gl-man","gl-man-head"].forEach(id=>{ if(map.getLayer(id)) map.setLayoutProperty(id,"visibility",vis); });
    // 3D: kvar att gå = stark linje, gånget = grå och tunn
    map.setPaintProperty("gl-route","line-opacity",on?0.18:0.45);
    map.setPaintProperty("gl-done","line-color",on?(isDark()?"#5d6b70":"#9aa5aa"):col);
    map.setPaintProperty("gl-done","line-opacity",on?0.7:1);
    map.setPaintProperty("gl-done","line-width",on?4:5);
    ["gl-radius-fill","gl-radius-line"].forEach(id=>{ if(map.getLayer(id)) map.setLayoutProperty(id,"visibility",on?"none":"visible"); });
  }
  function glNavUpdate(force){
    const map=GL.map; if(!map || !GL.nav3d) return;
    const now=performance.now(); if(!force && now-(GL.lastNav||0)<350) return; GL.lastNav=now;
    const r=map.getSource("gl-rest"); if(r) r.setData(restLine());
    const key=NAV.i+"|"+[...NAV.said].length;
    if(force || key!==GL.manKey){ GL.manKey=key; const m=map.getSource("gl-man"); if(m) m.setData(manFeatures()); }
  }
  // kameran i 3D: centrerad på positionen (lite under mitten), riktad längs vägen, utjämnad
  function glNavCamera(c){
    const map=GL.map;
    let tb=bearing(pointAt(R,Math.max(0,S.s-10)),pointAt(R,Math.min(R.len,S.s+35)));
    if(GL.cam==="heading" && headFresh() && GL.hs!=null) tb=GL.hs;
    if(GL.brg==null) GL.brg=tb; else { const d=angDiff(tb,GL.brg); if(Math.abs(d)>2) GL.brg=(GL.brg+d*0.35+360)%360; }
    const h=map.getContainer().clientHeight||300;
    map.easeTo({center:c,bearing:GL.brg,pitch:60,zoom:GL.navZoom||17.5,padding:{top:Math.round(h*0.38),bottom:0,left:0,right:0},duration:450,easing:x=>x});
  }

  // ---- Ljud ----------------------------------------------------------------
  const player=new Audio(); player.preload="auto";
  const SILENT="data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";
  function unlockAudio(){ try{ player.src=SILENT; const p=player.play(); if(p) p.catch(()=>{}); }catch(e){} }
  function setSpeaking(on){ stopAudioBtn.hidden=!on; }
  // kind: "story" | "look" | "hop". Returnerar promise som löses när klippet är slut.
  function play(kind, idx, src, textMs){
    stopNarr();
    const n={kind, idx, t0:Date.now(), done:false};
    S.narr=n;
    const finish=()=>{ if(n.done) return; n.done=true; if(S.narr===n){ S.narr=null; setSpeaking(false); } };
    n.ms=textMs;
    if(S.voice==="off" || !src){ n.timer=setTimeout(finish,textMs); return n; }
    // vakt: ett klipp som fastnar (seg nedladdning, Bluetooth, annan app tar ljudet) får inte tysta guiden
    n.rearm=()=>{ clearTimeout(n.watch); n.watch=setTimeout(()=>{ if(!n.done){ try{ player.pause(); }catch(e){} finish(); } }, Math.max(textMs,20000)*1.5+15000); };
    n.rearm();
    try{
      player.onended=()=>{ if(kind==="story" && !n.done) hit("audio_done",T.id); finish(); }; player.onerror=()=>{ n.timer=setTimeout(finish,textMs); };
      player.src=src; try{ player.volume=1; }catch(e){} setSpeaking(true); n.audio=true;
      const p=player.play(); if(p) p.catch(()=>{ setSpeaking(false); n.timer=setTimeout(finish,textMs); });
    }catch(e){ n.timer=setTimeout(finish,textMs); }
    return n;
  }
  function stopNarr(){
    lsCut();
    if(S.narr){ clearTimeout(S.narr.timer); clearTimeout(S.narr.watch); S.narr.done=true; S.narr=null; }
    try{ player.pause(); }catch(e){}
    setSpeaking(false);
    navCut();
  }
  const readMs=(text)=>Math.max(3500, text.length*55/Math.max(1,S.speed/3));

  // ---- Realtid via appens egen server: /api/vt (Västtrafik) och /api/sl (SL) ----
  const apiPath=()=> T && T.operator==="SL" ? "/api/sl" : "/api/vt";
  let apiOk=null;   // null = okänt, false = ingen server (t.ex. förhandsvisning)
  async function api(params){
    if(apiOk===false) throw new Error("ingen server");
    const r=await fetch(apiPath()+"?"+new URLSearchParams(params));
    const ct=r.headers.get("content-type")||"";
    if(!ct.includes("json")){ apiOk=false; throw new Error("ingen server"); }
    const j=await r.json(); apiOk=true;
    if(!r.ok) throw new Error(j.error||("fel "+r.status));
    return j;
  }
  const usesVT=()=>T && (T.operator==="Västtrafik" || T.operator==="SL");
  function minsUntil(iso){ const m=Math.round((Date.parse(iso)-Date.now())/60000); return m<=0?"Nu":m+" min"; }
  function clock(iso){ const d=new Date(iso); return String(d.getHours()).padStart(2,"0")+":"+String(d.getMinutes()).padStart(2,"0"); }
  function badge(line,colors){ const b=document.createElement("span"); b.className="badge"; b.textContent=line||"–";
    const c=colors||(T&&T.line===line?{bg:T.color[0],fg:T.color[1]}:null);
    if(c&&c.bg){ b.style.background=c.bg; b.style.color=c.fg||"#fff"; if((c.bg||"").toLowerCase()==="#ffffff") b.style.boxShadow="inset 0 0 0 1px "+(c.fg||"#000"); }
    return b; }
  let alertsFor=null;
  function loadAlerts(){
    const box=$("alerts"); box.hidden=true;
    if(!usesVT()) return;
    const key=T.line; alertsFor=key;
    api({op:"situations",line:T.line}).then(j=>{
      if(alertsFor!==key) return;
      const ul=$("alertList"); ul.textContent="";
      j.situations.forEach(s=>{
        const li=document.createElement("li");
        const b=document.createElement("b"); b.textContent=s.title||"Störning";
        const p=document.createElement("p"); p.textContent=s.description||"";
        li.append(b,p); ul.appendChild(li);
      });
      $("alertsTitle").textContent=tr("Trafikstörningar på linje ")+T.line+(LANG==="en"?" (in Swedish)":"");
      box.hidden=j.situations.length===0;
    }).catch(()=>{});
  }
  // tåg: avgångar i realtid från stationen via Trafiklab (alla operatörer)
  function showTrainDepartures(stopIdx){
    const box=$("deps"), st=T.stops[stopIdx];
    box.hidden=false; box.textContent=tr("Hämtar avgångar från ")+st.name+"…";
    const later=new Set(T.stops.slice(stopIdx+1).map(s=>normName(s.name).replace(/c$/,"")));
    fetch("/api/trv?op=departures"+(T.mode==="flyg"?"&kind=flyg":"")+"&name="+encodeURIComponent(st.name)+"&lat="+st.lat+"&lon="+st.lon).then(async r=>{
      if(!(r.headers.get("content-type")||"").includes("json")) throw new Error("ingen server");
      const j=await r.json(); if(!r.ok) throw new Error(j.error||r.status);
      box.textContent="";
      const h=document.createElement("b"); h.textContent=(T.mode==="flyg"?tr("Nästa flygbussar från "):tr("Nästa tåg från "))+j.station; box.appendChild(h);
      if(!j.departures.length){ const p=document.createElement("span"); p.className="muted"; p.textContent=tr("Inga avgångar de närmaste timmarna."); box.appendChild(p); return; }
      j.departures.slice(0,8).forEach(d=>{
        const row=document.createElement("div"); row.className="dep";
        const dn=normName(d.to).replace(/c$/,"");
        if([...later].some(n=>n===dn)) row.classList.add("match");
        const t=document.createElement("span"); t.className="badge"; t.textContent=clock(d.planned);
        const dir=document.createElement("span");
        dir.textContent=tr("mot ")+d.to+(d.product?" · "+d.product:"")+(d.track?tr(" · spår ")+d.track:"");
        const m=document.createElement("span"); m.className="min";
        const late=d.estimated && Date.parse(d.estimated)-Date.parse(d.planned)>=60000;
        m.textContent = d.cancelled ? tr("Inställd") : late ? tr("ny tid ")+clock(d.estimated) : minsUntil(d.planned);
        if(late||d.cancelled) m.classList.add("late");
        row.append(t,dir,m);
        row.classList.add("pick"); row.tabIndex=0; row.setAttribute("role","button");
        row.title=tr("Tryck om du åker med det här tåget");
        const pickIt=()=>chooseTrain(d,st);
        row.addEventListener("click",pickIt); row.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); pickIt(); } });
        box.appendChild(row);
      });
      const hint=document.createElement("small"); hint.className="muted"; hint.textContent=tr("Tryck på ditt tåg så följer guiden det och visar förseningar."); box.appendChild(hint);
    }).catch(()=>{ box.textContent=tr("Kunde inte hämta avgångar just nu."); });
  }
  // ---- Mitt tåg: valt i avgångslistan, följs med ankomsttider längs vägen ----------------
  let TRAIN_TYPES=null, myTrain=null, myTrainTimer=null;
  function saveMyTrain(){ try{ if(myTrain) sessionStorage.setItem("hp_train_"+T.id,JSON.stringify(myTrain)); else sessionStorage.removeItem("hp_train_"+T.id); }catch(e){} }
  function loadMyTrain(){ myTrain=null; try{ myTrain=JSON.parse(sessionStorage.getItem("hp_train_"+T.id)||"null"); }catch(e){} renderMyTrain(); }
  function chooseTrain(d,st){
    myTrain={product:d.product,operator:d.operator||"",to:d.to,trip:d.trip,from:st.name,planned:d.planned,estimated:d.estimated,next:null};
    saveMyTrain(); $("deps").hidden=true; hit("train",T.id); renderMyTrain(); trackTrain();
  }
  function renderMyTrain(){
    const box=$("myTrain");
    if(!T || T.mode!=="train" || !myTrain){ box.hidden=true; clearInterval(myTrainTimer); myTrainTimer=null; return; }
    box.hidden=false;
    label($("myTrainName"),"train",myTrain.product+tr(" mot ")+myTrain.to);
    const n=myTrain.next;
    let info = n ? (n.cancelled ? tr("Inställt vid ")+n.station
                 : tr("Ankomst ")+n.station+" "+clock(n.estimated||n.planned)+(n.delay>=60?" (+"+Math.round(n.delay/60)+" min)":tr(" (i tid)")))
                 : tr("Från ")+myTrain.from+" "+clock(myTrain.planned)+(myTrain.estimated?tr(", ny tid ")+clock(myTrain.estimated):"");
    $("myTrainInfo").textContent=info;
    $("myTrainAbout").hidden=!typeFor(myTrain);
    if(!myTrainTimer) myTrainTimer=setInterval(trackTrain,120000);
  }
  // nästa station framför oss (där tåget kan stanna) – vi frågar efter tågets ankomst dit
  async function trackTrain(){
    if(!myTrain || !T || T.mode!=="train") return;
    const ahead=T.stops.filter(st=>st.s>S.s+200), mine=myTrain, tid=T.id;
    for(const st of ahead.slice(0,4)){
      try{
        const r=await fetch("/api/trv?op=arrival&trip="+encodeURIComponent(myTrain.trip)+"&name="+encodeURIComponent(st.name)+"&lat="+st.lat+"&lon="+st.lon);
        const j=await r.json(); if(!r.ok) continue;
        if(myTrain!==mine || !T || T.id!==tid) return;
        if(j.found){ myTrain.next={station:j.station,planned:j.planned,estimated:j.estimated,delay:j.delay,cancelled:j.cancelled}; saveMyTrain(); renderMyTrain(); return; }
      }catch(e){ return; }
    }
  }
  function typeFor(t){
    if(!TRAIN_TYPES || !t) return null;
    const key=(t.operator+" "+t.product).toLowerCase();
    return TRAIN_TYPES.find(x=>x.match.some(m=>key.includes(m.toLowerCase())));
  }
  $("myTrainClear").addEventListener("click",()=>{ myTrain=null; saveMyTrain(); renderMyTrain(); });
  $("myTrainAbout").addEventListener("click",()=>{
    const ty=typeFor(myTrain), box=$("trainInfoBody"); box.textContent="";
    if(!ty) return;
    const en=LANG==="en";
    const intro=document.createElement("p"); intro.className="muted"; intro.textContent=en?ty.intro_en||ty.intro:ty.intro; box.appendChild(intro);
    (ty.cards||[]).forEach(c=>{
      const card=document.createElement("article"); card.className="more-card";
      const h=document.createElement("h4"); h.textContent=en&&c.h_en?c.h_en:c.h;
      const p=document.createElement("p"); p.textContent=en&&c.t_en?c.t_en:c.t;
      card.append(h,p);
      if(c.src){ const a=document.createElement("a"); a.className="srclink"; a.target="_blank"; a.rel="noopener";
        a.href="https://sv.wikipedia.org/wiki/"+encodeURIComponent(c.src.replace(/ /g,"_")); a.textContent=tr("Källa: Wikipedia – ")+c.src+" ↗"; card.append(a); }
      box.appendChild(card);
    });
    $("trainInfo").showModal();
  });
  function showDepartures(stopIdx){
    if(T.mode==="train" || T.mode==="flyg") return showTrainDepartures(stopIdx);
    const box=$("deps"); const st=T.stops[stopIdx];
    if(!usesVT()){ box.hidden=true; return; }
    box.hidden=false; box.textContent=tr("Hämtar avgångar från ")+st.name+"…";
    api({op:"departures",stop:st.name,line:T.line,lat:st.lat,lon:st.lon}).then(j=>{
      box.textContent="";
      const h=document.createElement("b"); h.textContent=tr("Nästa avgångar med ")+vL(T.vehicleLong)+" "+T.line+tr(" från ")+j.stop.split(",")[0]; box.appendChild(h);
      if(!j.departures.length){ const p=document.createElement("span"); p.className="muted"; p.textContent=tr("Inga avgångar den närmaste timmen."); box.appendChild(p); return; }
      j.departures.slice(0,6).forEach(d=>{
        const row=document.createElement("div"); row.className="dep";
        if(destMatch(T,d.direction) || (T.to && (d.direction||"").toLowerCase().includes(T.to.toLowerCase().split(" ")[0]))) row.classList.add("match");
        const dir=document.createElement("span"); dir.textContent=tr("mot ")+d.direction+(d.platform?tr(" · läge ")+d.platform:"");
        const m=document.createElement("span"); m.className="min";
        m.textContent = d.cancelled ? tr("Inställd") : minsUntil(d.estimated||d.planned)+(d.realtime?"":tr(" (tidtabell)"));
        row.append(badge(d.line),dir,m); box.appendChild(row);
      });
    }).catch(e=>{ box.textContent = apiOk===false ? tr("Avgångar i realtid finns i webbappen.") : tr("Kunde inte hämta avgångar just nu."); });
  }
  function showTrip(pos){
    const box=$("trip");
    if(!usesVT()){ box.hidden=true; return; }
    // närmaste guidade hållplats
    let best=guided[0], bd=Infinity;
    guided.forEach(i=>{ const d=distM(pos,T.stops[i],R.lat0); if(d<bd){bd=d;best=i;} });
    const st=T.stops[best];
    box.hidden=false; box.textContent=tr("Söker resa till ")+st.name+"…";
    api({op:"journey",fromLat:pos.lat.toFixed(5),fromLon:pos.lon.toFixed(5),toStop:st.name,toLat:st.lat,toLon:st.lon}).then(j=>{
      box.textContent="";
      const h=document.createElement("b"); h.textContent=tr("Så kommer du till ")+st.name+tr(" och turen"); box.appendChild(h);
      const jr=j.journeys[0];
      if(!jr){ box.append(tr("Hittade ingen resa just nu.")); return; }
      jr.legs.forEach(l=>{
        const row=document.createElement("div"); row.className="leg";
        const txt=document.createElement("span"); const m=document.createElement("span"); m.className="min";
        if(l.type==="walk"){ label(txt,"walk",l.label+(l.meters?" ("+l.meters+" m)":"")); m.textContent=(l.minutes??"?")+" min"; row.append(txt,m); }
        else{ txt.textContent=(l.from||"")+" → "+(l.to||"")+tr(" mot ")+(l.direction||""); m.textContent=l.cancelled?tr("Inställd"):clock(l.departs); row.append(badge(l.line,l.colors),txt,m); }
        box.appendChild(row);
      });
      const a=document.createElement("span"); a.className="muted"; a.textContent=tr("Framme ")+clock(jr.arrives)+tr(". Kliv på linje ")+T.line+tr(" mot ")+dest(T)+tr(" där."); box.appendChild(a);
    }).catch(()=>{ box.textContent = apiOk===false ? tr("Reseplaneraren finns i webbappen.") : tr("Kunde inte söka resa just nu."); });
  }

  // Vägbeskrivning till fots i telefonens kartapp: Apple Kartor på iPhone/iPad, annars Google Maps.
  // Utgår från hållplatsen. Tips utan koordinater blir en sökning på namnet i staden.
  const IOS=/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform==="MacIntel" && navigator.maxTouchPoints>1);
  function mapsLink(what,lat,lon,stop){
    const name=what.replace(/^(se|gå|besök|titta på|ta en paus i|ta en paus vid|fika på|ät på|promenera (till|längs|runt|i)|bada (i|vid)|upplev|kika på)\s+/i,"");
    const dest = lat!=null ? lat+","+lon : name+", "+T.city;
    const from = stop.lat+","+stop.lon;
    return IOS
      ? "https://maps.apple.com/?saddr="+from+"&daddr="+encodeURIComponent(dest)+(lat!=null?"&q="+encodeURIComponent(name):"")+"&dirflg=w"
      : "https://www.google.com/maps/dir/?api=1&origin="+from+"&destination="+encodeURIComponent(dest)+"&travelmode=walking";
  }
  // ---- Visning -------------------------------------------------------------
  function nextGuided(){ for(const i of guided){ if(T.stops[i].s > S.s+15) return i; } return -1; }
  function nearestStopAt(){ for(let i=0;i<T.stops.length;i++){ if(Math.abs(T.stops[i].s-S.s)<25) return i; } return -1; }
  // Vad det stora kortet visar just nu: en hållplats, en "titta ut" eller "på väg" mellan dem
  function curView(){
    const c=S.cur;
    if(c && c.kind==="stop"){ const st=T.stops[c.i]; const talking=S.narr && S.narr.kind==="story" && S.narr.idx===c.i;
      if(!S.started || S.hopped || talking || st.s > S.s-250) return c; }
    if(!S.started || S.hopped) return {kind:"stop", i: S.topic>=0 ? S.topic : guided[0]};
    return {kind:"way"};
  }
  function render(){
    const last=guided[guided.length-1];
    const V=curView(), ng0=nextGuided();
    // tips, "säg till" och "Läs mer" gäller hållplatsen kortet visar – annars nästa hållplats
    const D = V.kind==="stop" ? V.i : (ng0>=0 ? ng0 : last);
    const st=T.stops[D]; S.curD=D;
    { const again=S.played.size>0||S.cur; if(listenBtn._again!==again){ listenBtn._again=again; label(listenBtn,"volume",tr(again?"Lyssna igen":"Lyssna")); } }
    showCard(V); pcUpdate(V); peekTick();
    const ab=$("alightBtn"), on=S.alight>=0 && !S.alightDone;
    ab.setAttribute("aria-pressed",on?"true":"false");
    label(ab,"bell", on ? tr("Säger till före ")+T.stops[S.alight].name : tr("Säg till före"));
    ab.hidden = T.mode==="walk" || S.hopped || (S.started && st.s - S.s < 450 && !on);
    if(S.started && !S.hopped && ng0>=0){
      // "Nästa" är den faktiska nästa hållplatsen, även om den saknar berättelse (annars verkar den saknas)
      let nx=ng0; if(T.mode!=="walk"){ const k=T.stops.findIndex(x=>x.s>S.s+30); if(k>=0 && k<ng0) nx=k; }
      const m=T.stops[nx].s-S.s, mins=Math.max(1,Math.round(m/T.v/60));
      $("stopCount").textContent=tr("Nästa: ")+T.stops[nx].name+" · "+(m>=1000?(m/1000).toFixed(1).replace(".",LANG==="en"?".":",")+" km":Math.round(m/10)*10+" m")+" · "+tr("ca ")+mins+" min";
    } else $("stopCount").textContent=(T.mode==="walk"?tr("Plats "):tr("Guidad hållplats "))+(guided.indexOf(D)+1)+tr(" av ")+guided.length;
    const chip=$("status"); chip.className="chip";
    const at=nearestStopAt(), ng=nextGuided();
    const finished = S.started && S.s>=T.stops[last].s-10;
    if(finished) lsFinished(); pcOfferUpdate(finished); walkEndUpdate(finished); showQuiz(V);
    if(S.hopped){ chip.textContent=tr("Avstigen"); chip.classList.add("off"); }
    else if(finished){ chip.textContent=tr("Framme"); }
    else if(!S.started && S.mode==="sim"){ chip.textContent=T.mode==="walk"?tr("Redo att gå"):tr("Redo att åka"); }
    else if(S.mode==="gps" && !S.gpsSeen){ chip.textContent=tr("Väntar på GPS"); }
    else if(at>=0){ chip.textContent=tr("Vid ")+T.stops[at].name; chip.classList.add("live"); }
    else if(ng>=0){ const m=Math.round((T.stops[ng].s-S.s)/10)*10; chip.textContent=(T.mode==="walk"?tr("Till "):tr("Mot "))+T.stops[ng].name+" · "+(m>=1000?(m/1000).toFixed(1)+" km":m+" m"); chip.classList.add("live"); }
    const ul=$("tipList"), tk=T.id+"|"+D;
    if(ul.dataset.k!==tk){ ul.dataset.k=tk; ul.textContent="";
      st.tips.forEach(([what,walk,lat,lon],ti)=>{
        const shown = LANG==="en" && st.tips_en ? st.tips_en[ti] : what;
        const li=document.createElement("li");
        const link=document.createElement("a"); link.href=mapsLink(what,lat,lon,st); link.target="_blank"; link.rel="noopener";

        const a=document.createElement("span"); a.textContent=shown;
        const b=document.createElement("span"); b.textContent=walk;
        const c=document.createElement("span"); c.className="go"; c.textContent=tr("Visa vägen ↗");
        const sr=document.createElement("span"); sr.className="sr-only"; sr.textContent=", "+tr("öppnar vägbeskrivning i kartan");
        link.append(a,b,c,sr); li.appendChild(link); ul.appendChild(li);
      });
      ((ugcTips[T.city]||{})[st.name]||[]).slice(0,3).forEach(t=>{
        const li=document.createElement("li"); li.className="ugc";
        const a=document.createElement("span"); label(a,"message",t);
        const b=document.createElement("small"); b.textContent=tr("Tips från en resenär");
        li.append(a,b); ul.appendChild(li);
      });
      eventsFor(st);
      walksFrom(st).forEach(w=>{
        const li=document.createElement("li"); li.className="walk-from";
        const a=document.createElement("button"); a.type="button";
        label(a,w.ghost?"ghost":"walk",(w.ghost?tr("Spökvandring härifrån: "):tr("Promenad härifrån: "))+nameOf(w));
        const m=document.createElement("small"); m.textContent=walkMeta(w);
        a.appendChild(m); a.addEventListener("click",()=>{ hit("walk",w.id); location.hash=w.id; });
        li.appendChild(a); ul.appendChild(li);
      });
    }
    // "Läs mer": fördjupning man kan läsa i egen takt
    const MI = V.kind==="stop" ? V.i : V.kind==="way" && S.topic>=0 ? S.topic : -1;
    const mst = MI>=0 ? T.stops[MI] : {name:"",more:[]};
    const mp=$("morePanel"), mk=T.id+"|"+MI;
    if(mp.dataset.k!==mk){ mp.dataset.k=mk; mp.open=false; const box=$("moreList"); box.textContent="";
      const st=mst, loc=MI>=0 ? localOf(st) : []; mp.hidden=MI<0;
      if(MI>=0){ const b=document.createElement("button"); b.type="button"; b.className="more-place";
        b.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-image"/></svg>'; const sp=document.createElement("span"); sp.textContent=tr("Bilder, historia och Wikipedia om ")+st.name; b.append(sp," ›");
        b.addEventListener("click",()=>openPlace({name:st.name, lat:st.lat, lon:st.lon, st, tour:T.id})); box.appendChild(b); }
      $("moreTitle").textContent=tr("Läs mer om ")+st.name;
      { const c0=(st.more||[])[0], n=(st.more||[]).length;
        const l0=loc[0], nn=n+loc.length, h0 = l0 ? l0.h : c0 ? ((LANG==="en"&&c0.h_en?c0.h_en:c0.h)||"") : "";
        $("moreTeaser").textContent = nn ? (h0 ? h0+" · " : "")+nn+(LANG==="en"?(nn===1?" card":" cards"):" kort") : ""; }
      loc.forEach(c=>{
        const card=document.createElement("article"); card.className="more-card local";
        const k=document.createElement("span"); k.className="kicker"; k.textContent=tr("Lokal berättare");
        const h=document.createElement("h4"); h.textContent=c.h;
        const p=document.createElement("p"); p.textContent=c.t;
        const by=document.createElement("p"); by.className="byline"; by.textContent=tr("Berättat av ")+c.by;
        card.append(k,h,p,by);
        if(c.u && /^https:\/\//.test(c.u)){ const a=document.createElement("a"); a.className="srclink"; a.target="_blank"; a.rel="noopener nofollow ugc"; a.href=c.u;
          try{ a.textContent=tr("Läs mer hos ")+new URL(c.u).hostname.replace(/^www\./,"")+" ↗"; }catch(e){ a.textContent=c.u; } card.append(a); }
        box.appendChild(card);
      });
      const KICK={"Visste du?":"Did you know?","Historia":"History","Mat och fika":"Food and fika","Film, musik och kända personer":"Film, music and famous faces","Förr och nu":"Then and now","Arkitektur":"Architecture","Natur":"Nature"};
      (st.more||[]).forEach(c=>{
        const en=LANG==="en" && c.t_en;
        const card=document.createElement("article"); card.className="more-card";
        const k=document.createElement("span"); k.className="kicker"; k.textContent=en ? (KICK[c.k]||c.k) : c.k;
        const h=document.createElement("h4"); h.textContent=(en ? c.h_en : c.h)||"";
        const p=document.createElement("p"); p.textContent=en ? c.t_en : c.t;
        card.append(k); if(h.textContent) card.append(h); card.append(p);
        if(c.src){ const a=document.createElement("a"); a.className="srclink"; a.target="_blank"; a.rel="noopener";
          a.href="https://sv.wikipedia.org/wiki/"+encodeURIComponent(c.src.replace(/ /g,"_")); a.textContent=tr("Källa: Wikipedia – ")+c.src+" ↗"; card.append(a); }
        box.appendChild(card);
      });
    }
    // tyst sträcka till nästa hållplats: tipsa om att läsa mer
    const quiet = false;   // "Läs mer" ligger nu direkt under kortet
    $("moreHint").hidden=!quiet;
    if(quiet) label($("moreHint"),"book",tr("Medan vi åker: läs mer om ")+st.name+" ›");
    $("navHint").hidden = !(navTurns() && !S.started);
    navBanner();
    $("walkAbout").hidden = !(T.mode==="walk" && !S.started && ((LANG==="en"?T.pitch_en:T.pitch)||"").length>0);
    $("tips").querySelector("h3").textContent = T.mode==="walk" ? tr("Nära ")+st.name : S.hopped ? tr("Du har klivit av – passa på") : tr("Om du kliver av vid ")+st.name;
    hopBtn.textContent = S.hopped ? tr("Hoppa på igen") : tr("Hoppa av här"); hopBtn.hidden = T.mode==="walk";
    hopBtn.disabled = finished && !S.hopped;
    if(S.mode==="sim"){
      if(S.playing) label(playBtn,"pause",tr("Paus")); else if(!S.started) label(playBtn,"play",tr("Starta"));
      else if(finished) label(playBtn,"rotate",tr("Igen")); else label(playBtn,"play",tr("Fortsätt"));
      playBtn.disabled = S.hopped;
    }else{
      if(S.gpsOn) label(playBtn,"stop",tr("Stoppa")); else label(playBtn,"play",tr("Starta GPS"));
      playBtn.disabled = false;
    }
    [...list.children].forEach(li=>{
      const k=Number(li.dataset.i);
      li.classList.toggle("done",T.stops[k].s<S.s-15 && k!==D);
      li.classList.toggle("cur",k===D);
      li.setAttribute("aria-current",k===D?"step":"false");
      li.classList.toggle("alight",k===S.alight && !S.alightDone);
    });
    const mins = S.mode==="sim" ? S.simTime/60 : 0;
    const mm=Math.floor(mins), ss=Math.floor((mins-mm)*60);
    $("clock").textContent = S.mode==="sim" ? (S.started?tr("Simulering ")+S.speed+"× · ":"")+String(mm).padStart(2,"0")+":"+String(ss).padStart(2,"0")+" / "+T.total+" min" : (S.gpsSeen?tr("Följer din position"):tr("Söker position…"));
  }
  // ---- Pil som visar var du ska titta: färdriktning från linjen/GPS, och med kompassen även
  // åt vilket håll du sitter (framlänges, baklänges eller i sidled) ------------------------
  const HEAD={deg:null,at:0,on:false}, ARROW={L:null,timer:0};
  const angDiff=(a,b)=>((a-b+540)%360)-180;
  function bearing(a,b){ const y=(b.lon-a.lon)*Math.cos(a.lat*Math.PI/180), x=b.lat-a.lat; return (Math.atan2(y,x)*180/Math.PI+360)%360; }
  function travelBearing(){ return bearing(pointAt(R,Math.max(0,S.s-20)),pointAt(R,S.s+40)); }
  // Åkturer: pilen utgår från färdriktningen (kompassen störs av fordonet och av hur telefonen ligger).
  // Den som sitter baklänges säger det själv. Kompassen kan slås på. Promenader: kompassen är på.
  const lsGet=k=>{ try{ return localStorage.getItem(k); }catch(e){ return null; } }, lsSet=(k,v)=>{ try{ localStorage.setItem(k,v); }catch(e){} };
  HEAD.walkOff=lsGet("hp_nocompass")==="1"; HEAD.ride=lsGet("hp_ridecompass")==="1"; HEAD.back=false;
  const isWalk=()=>T && T.mode==="walk";
  const compassOn=()=>isWalk() ? !HEAD.walkOff : HEAD.ride;
  function seat(){
    if(!isWalk() && !HEAD.ride) return HEAD.back && S.started ? "bak" : null;
    if(!compassOn() || S.mode!=="gps" || HEAD.deg==null || Date.now()-HEAD.at>5000 || !S.gpsSeen) return null;
    const d=Math.abs(angDiff(HEAD.deg,travelBearing()));
    return d<55 ? "fram" : d>125 ? "bak" : "sida";
  }
  function onOrient(e){
    let h=null;
    if(typeof e.webkitCompassHeading==="number") h=e.webkitCompassHeading;
    else if((e.absolute || e.type==="deviceorientationabsolute") && e.alpha!=null) h=(360-e.alpha)%360;
    if(h==null) return;
    const so=(screen.orientation && screen.orientation.angle) || window.orientation || 0;
    HEAD.deg=(h+so+360)%360; HEAD.at=Date.now();
    if(ARROW.L) arrowUpdate();
  }
  function enableCompass(){
    if(HEAD.on) return; HEAD.on=true;
    const add=()=>{ window.addEventListener("deviceorientationabsolute",onOrient); window.addEventListener("deviceorientation",onOrient); };
    add();   // lyssna alltid; på iPhone kommer händelserna först när man gett lov nedan
    try{
      if(typeof DeviceOrientationEvent!=="undefined" && typeof DeviceOrientationEvent.requestPermission==="function")
        DeviceOrientationEvent.requestPermission().catch(()=>{});
    }catch(e){}
  }
  function arrowShow(L){
    if(ARROW.L===L && !$("lookArrow").hidden){ arrowUpdate(); return; }   // samma sevärdhet: ingen ny "pop"
    { const tb=!$("navBar").hidden ? $("navBar") : document.querySelector("#tourView .topbar"); if(tb) $("lookArrow").style.top=Math.round(Math.max(0,tb.getBoundingClientRect().bottom)+8)+"px"; }
    ARROW.L=L; $("lookArrow").hidden=false; $("lookArrow").classList.remove("pop"); void $("lookArrow").offsetWidth; $("lookArrow").classList.add("pop");
    $("laName").textContent=(L.title||"").replace(/\s*\(.*?\)/g,"").replace(/,.*$/,"");
    try{ navigator.vibrate && navigator.vibrate(120); }catch(e){}
    arrowUpdate(); clearTimeout(ARROW.timer);
    ARROW.timer=setTimeout(()=>{ $("lookArrow").hidden=true; ARROW.L=null; },12000);
  }
  function arrowUpdate(){
    const L=ARROW.L; if(!L || !T) return;
    const pos = S.mode==="gps" && S.gps ? S.gps : pointAt(R,S.s);
    const st=seat(), tb=travelBearing(), ref = !st ? tb : compassOn() ? HEAD.deg : (tb+180)%360;
    // ligger sevärdheten fortfarande en bit fram längs linjen: visa vilken sida den kommer på
    const [lx,ly]=toXY(L.lat,L.lon,R.lat0), sL=projectOn(R,lx,ly,-Infinity,Infinity).s, ahead=sL-S.s>150;
    let rel;
    if(ahead){
      const pp=pointAt(R,sL), side=angDiff(bearing(pp,L),bearing(pp,pointAt(R,sL+30)));
      rel=(side>0?60:-60)+angDiff(tb,ref);
    } else rel=angDiff(bearing(pos,L),ref);
    rel=angDiff(rel,0); const a=Math.abs(rel);
    $("laSvg").style.transform="rotate("+rel.toFixed(0)+"deg)";
    const R_=rel>0;
    $("laText").textContent = ahead && a>=12 && a<=168 ? (R_?tr("Snart till höger"):tr("Snart till vänster")) : a<12 ? tr("Titta rakt fram") : a>168 ? tr("Titta bakåt")
      : a<60 ? (R_?tr("Snett framåt till höger"):tr("Snett framåt till vänster"))
      : a<=120 ? (R_?tr("Titta åt höger"):tr("Titta åt vänster"))
      : (R_?tr("Snett bakåt till höger"):tr("Snett bakåt till vänster"));
    seatWatch(st);
    $("laSeat").hidden = st!=="bak" && st!=="sida";
    $("laSeat").textContent = st==="bak" ? tr("Du sitter baklänges") : st==="sida" ? tr("Du sitter i sidled") : "";
  }
  // Förklaringen av Titta ut visas en gång av sig själv: när kompassen säger att du sitter i sidled
  // eller baklänges, eller när läget hoppar fram och tillbaka (telefonen i knät, vriden osv.)
  const SEATW={last:null,ch:[],shown:false};
  try{ SEATW.shown=localStorage.getItem("hp_lookhelp")==="1"; }catch(e){}
  function seatWatch(st){
    if(!st || SEATW.shown || !compassOn()) return;
    const now=Date.now();
    if(st!==SEATW.last){ if(SEATW.last) SEATW.ch.push(now); SEATW.last=st; }
    SEATW.ch=SEATW.ch.filter(t=>now-t<60000);
    const jumpy=SEATW.ch.length>=3, odd=st!=="fram";
    if(!jumpy && !odd) return;
    // vänta tills läget har hållit i sig några sekunder, så att en kort vridning inte räknas
    clearTimeout(SEATW.t);
    SEATW.t=setTimeout(()=>{ const s2=seat(); if(SEATW.shown || !s2 || (!jumpy && s2==="fram")) return; lookHelp(jumpy ? "jumpy" : s2); },jumpy?0:4000);
  }
  function lookHelp(why){
    SEATW.shown=true; try{ localStorage.setItem("hp_lookhelp","1"); }catch(e){}
    const w=$("lhWhy"); w.hidden=!why;
    w.textContent = why==="jumpy" ? tr("Pilen har bytt håll flera gånger. Det beror oftast på hur telefonen hålls.")
      : why==="sida" ? tr("Det ser ut som att du sitter i sidled mot färdriktningen. Stämmer inte det, läs här.")
      : why==="bak" ? tr("Det ser ut som att du sitter baklänges. Stämmer inte det, läs här.") : "";
    lhRender();
    if(!$("lookHelp").open) $("lookHelp").showModal();
  }
  function lhRender(){
    const ride=!isWalk(), on=compassOn();
    $("lhP1").textContent = ride && !on ? tr("Pilen visar åt vilket håll du ska titta, räknat från färdriktningen. Höger och vänster gäller när du sitter framlänges.")
      : tr("Pilen visar åt vilket håll du ska titta. Appen räknar ut det med telefonens kompass och åt vilket håll du åker.");
    $("lhP2").hidden = ride && !on; $("lhP3").hidden = ride && !on;
    $("lhBack").hidden = !ride || on;
    $("lhBack").textContent = HEAD.back ? tr("Jag sitter framlänges") : tr("Jag sitter baklänges");
    $("lhOff").textContent = on ? tr("Stäng av kompassen") : tr("Använd kompassen");
    $("lhNote").textContent = on ? tr("Utan kompassen utgår pilen från att du sitter framlänges och tittar åt färdriktningen.")
      : ride ? tr("Med kompassen märker appen själv hur du sitter, men pilen kan hoppa om telefonen ligger snett eller vrids.") : "";
  }
  $("laHelp").addEventListener("click",()=>lookHelp(""));
  $("lhOff").addEventListener("click",()=>{
    const on=!compassOn();
    if(isWalk()){ HEAD.walkOff=!on; lsSet("hp_nocompass",on?"0":"1"); } else { HEAD.ride=on; lsSet("hp_ridecompass",on?"1":"0"); HEAD.back=false; }
    if(on) enableCompass();
    arrowUpdate(); toast(on ? tr("Kompassen är på.") : tr("Kompassen är avstängd. Pilen utgår från färdriktningen."));
  });
  $("lhBack").addEventListener("click",()=>{
    HEAD.back=!HEAD.back; arrowUpdate();
    toast(HEAD.back ? tr("Uppfattat: du sitter baklänges. Höger och vänster byts.") : tr("Uppfattat: du sitter framlänges."));
  });
  // texterna är skrivna för den som sitter framlänges – baklänges byts vänster och höger
  // på promenader säger vi "Se dig om" – "Titta ut" låter som genom ett fönster
  const lookLbl=L=>L&&L.kind==="kuriosa"?tr("Kuriosa"):T&&T.mode==="walk"?tr("Se dig om"):tr("Titta ut");
  const flipSides=t=>t.replace(/vänster|höger|left|right/g,w=>({"vänster":"höger","höger":"vänster","left":"right","right":"left"})[w]);
  function showLook(text,L,k){
    if(text && seat()==="bak" && T.mode!=="walk") text=flipSides(text);
    $("lookout").hidden=true; $("lookoutText").textContent=text||"";
    if(text && L && k!=null){ S.peek={k,t:Date.now(),text}; histAdd("look",k,lookTitle(L)||lookLbl(L),text); peekShow(); }
    if(text && L) arrowShow(L);
    const im=L && L.images && L.images[0], img=$("lookoutImg"), cr=$("lookoutCredit");
    img.hidden=!im; cr.hidden=!im;
    if(im){ img.src=im.src; cr.textContent=tr("Foto: ")+(im.credit||"")+(im.license?" · "+im.license:""); cr.href=(im.page||"").startsWith("https://")?im.page:"#"; }
  }

  // ---- Triggers: samma logik för simulator och GPS ----------------------------
  function triggers(pos){
    if(S.hopped) return;
    alightCheck();
    navTick();
    // medan en vägbeskrivning sägs väntar nya berättelser och "titta ut" (de kommer direkt efteråt)
    const navB=NAV.busy;
    // 1) Titta ut: inom radien från sevärdhetens punkt
    T.looks.forEach((L,k)=>{
      if(S.looked.has(k)) return;
      const d=distM(pos,L,R.lat0);
      if(d<=L.r){
        if((!S.narr || S.narr.kind==="look") && !navB){ S.looked.add(k); stampLook(L); if(S.pendingLook===k) S.pendingLook=null; play("look",k,lookAudio(L),readMs(lookText(L))); showLook(lookText(L),L,k); }
        else if(S.pendingLook!==k){ S.pendingLook=k; }   // visas (med pil) när guiden kommer till den
      }else if(S.pendingLook===k && d>L.r){ S.looked.add(k); S.pendingLook=null; }   // passerad: bara text
    });
    if(S.pendingLook!==null && S.looked.has(S.pendingLook)) S.pendingLook=null;
  if(S.pendingLook!==null && !S.narr && !navB){ const k=S.pendingLook; S.pendingLook=null; S.looked.add(k); stampLook(T.looks[k]); play("look",k,lookAudio(T.looks[k]),readMs(lookText(T.looks[k]))); showLook(lookText(T.looks[k]),T.looks[k],k); }
    // 2) Berättelse: starta så att den slutar ungefär vid ankomst
    // står vi vid en guidad hållplats som inte berättats (t.ex. när GPS:en startas vid första hållplatsen)
    const here = S.mode==="gps" && !S.narr && !navB ? guided.find(i=>!S.played.has(i) && Math.abs(T.stops[i].s-S.s)<=30) : undefined;
    if(here!==undefined){ startStory(here); return; }
    const g=nextGuided();
    if(g>=0 && !S.played.has(g) && !S.narr && !navB){
      const st=T.stops[g], trigger=storyTrigger(g);
      // vänta in ett "titta ut" som ligger strax före hållplatsen
      const lookAhead = T.looks.some((L,k)=>!S.looked.has(k) && L.s < st.s && L.s > S.s - L.r);
      if(st.s - S.s <= trigger && !lookAhead){ startStory(g); }
    }
  }
  // hur långt före hållplatsen berättelsen startar, så att den slutar ungefär vid ankomst
  function storyTrigger(g){
    const st=T.stops[g];
    const prevS = guided.indexOf(g)>0 ? T.stops[guided[guided.indexOf(g)-1]].s : -Infinity;
    const so=storyOf(st), reading = S.voice==="off" || !so.audio;
    // lyssnar man ska uppläsningen sluta vid hållplatsen; läser man ska texten vara utläst ~25 s före, så att man hinner titta
    const durS = (reading ? so.text.length/20 + 25 : (so.dur || so.text.length/14 || 20)) * (S.mode==="sim" ? S.speed : 1);
    // till fots: börja strax innan man är framme (man går långsamt och stannar gärna vid punkten)
    const trigger = T.mode==="walk" ? Math.max(25, Math.min(150, durS*T.v*0.5 + 15)) : Math.max(120, Math.min(T.mode==="train" ? 9000 : 1200, durS*T.v + 40));
    return Math.min(trigger, st.s-prevS-40);  // inte innan vi lämnat förra guidade hållplatsen
  }
  function startStory(i){
    lsStory(i); if(T.season==="jul") julBells();
    S.played.add(i); S.topic=i; showLook(""); S.cur={kind:"stop",i,t:Date.now()};
    const so=storyOf(T.stops[i]); play("story",i,so.audio,readMs(so.text));
    mediaMeta(i); histAdd("stop",i,T.stops[i].name,so.text);
    S.shownKey=""; render(); capStart(i);
  }
  // ---- "Det guiden berättat": allt som sagts, för att läsa eller lyssna igen ---------------
  function histAdd(kind,i,title,text){
    const key=kind+"|"+i; S.hist=(S.hist||[]).filter(h=>h.key!==key); S.hist.unshift({key,kind,i,title,text,t:Date.now()});
    const ul=$("histList"); ul.textContent=""; $("histPanel").hidden=false;
    $("histTitle").textContent=tr("Det guiden berättat")+" ("+S.hist.length+")";
    S.hist.forEach(h=>{
      const li=document.createElement("li"); li.className="hist-item "+h.kind;
      const d=document.createElement("details");
      const sm=document.createElement("summary"); label(sm,h.kind==="look"?"eye":"pin",h.title); d.appendChild(sm);
      const p=document.createElement("p"); p.textContent=h.text; d.appendChild(p);
      const b=document.createElement("button"); b.type="button"; b.className="btn"; label(b,"volume",tr("Lyssna igen"));
      b.addEventListener("click",()=>{ const v=S.voice; S.voice="guide";
        if(h.kind==="look"){ const L=T.looks[h.i]; play("look",h.i,lookAudio(L),readMs(lookText(L))); S.peek={k:h.i,t:Date.now(),text:h.text}; peekShow(); }
        else { const so=storyOf(T.stops[h.i]); play("story",h.i,so.audio,readMs(so.text)); S.cur={kind:"stop",i:h.i,t:Date.now()}; }
        S.voice=v; S.shownKey=""; render(); capStart(h.i,h.kind==="look"?"look":"story"); window.scrollTo({top:0,behavior:"smooth"}); });
      d.appendChild(b); li.appendChild(d); ul.appendChild(li);
    });
  }

  // ---- Låsskärm och hörlurar (Media Session) ------------------------------------
  function mediaMeta(i){
    if(!("mediaSession" in navigator) || !T) return;
    const st=T.stops[i]; const img=(st.images||[])[0];
    try{ navigator.mediaSession.metadata=new MediaMetadata({ title:st.name, artist:nameOf(T)+tr(" mot ")+dest(T), album:"Hoppa på",
      artwork: img ? [{src:img.src,sizes:"640x480"}] : [{src:"icons/icon-192.png",sizes:"192x192",type:"image/png"}] }); }catch(e){}
  }
  (function(){
    if(!("mediaSession" in navigator)) return;
    const h=(a,f)=>{ try{ navigator.mediaSession.setActionHandler(a,f); }catch(e){} };
    h("play",()=>{ if(S.mode==="sim" && !S.playing && !S.hopped) playBtn.click(); else if(player.src && player.paused) player.play().catch(()=>{}); });
    h("pause",()=>{ if(S.mode==="sim" && S.playing) playBtn.click(); else stopNarr(); });
    h("stop",()=>stopNarr());
    h("nexttrack",()=>{ const g=nextGuided(); if(g>=0) jumpTo(g); });
    h("previoustrack",()=>listenBtn.click());
  })();

  // ---- Säg till före avstigning ---------------------------------------------------------
  function alightClear(){
    if($("gpsMsg").dataset.alight){ delete $("gpsMsg").dataset.alight; $("gpsMsg").classList.remove("alight-banner"); gpsMsg(""); }
  }
  function alightCheck(){
    // påminnelsen tas bort när fordonet har lämnat hållplatsen (man åkte vidare)
    if(S.alight>=0 && S.alightDone && S.s > T.stops[S.alight].s + 40){ S.alight=-1; alightClear(); return; }
    if(S.alight<0 || S.alightDone || S.hopped || !S.started) return;
    const st=T.stops[S.alight], prev=T.stops[S.alight-1];
    const left = st.s - S.s;
    const nearPrev = prev ? S.s >= prev.s - 5 : true;
    if(left < -30){ S.alightDone=true; return; }
    if(left <= 450 || (nearPrev && left <= 1500)){
      S.alightDone=true; alightAlert(st);
    }
  }
  function alightAlert(st){
    const msg=tr("Nästa hållplats: ")+st.name+tr(". Dags att kliva av.");
    try{ navigator.vibrate && navigator.vibrate([400,200,400,200,400]); }catch(e){}
    gpsMsg(msg,"bell"); $("gpsMsg").classList.add("alight-banner"); $("gpsMsg").dataset.alight="1";
    try{
      if(S.voice!=="off" && "speechSynthesis" in window){
        stopNarr();
        const u=new SpeechSynthesisUtterance(msg); u.lang=LANG==="en"?"en-GB":"sv-SE"; u.rate=1; speechSynthesis.speak(u);
      }
    }catch(e){}
    try{
      if("Notification" in window && Notification.permission==="granted" && navigator.serviceWorker)
        navigator.serviceWorker.ready.then(r=>r.showNotification(tr("Dags att kliva av"),{body:msg,tag:"hoppa-pa-alight",renotify:true,vibrate:[400,200,400],icon:"icons/icon-192.png"})).catch(()=>{});
    }catch(e){}
    render();
  }
  // Säg till före: välj hållplats i en lista (förut valdes den som visades, ofta den du står vid)
  $("alightBtn").addEventListener("click",()=>{
    if(S.alight>=0 && !S.alightDone){ setAlight(S.alight); return; }   // på: stäng av
    const d=$("alightPick"), box=$("alightList"); box.textContent="";
    T.stops.forEach((st,i)=>{ if(i===0 || st.s<=S.s+20) return;
      const b=document.createElement("button"); b.type="button"; b.className="va-btn ap-row";
      const n=document.createElement("b"); n.textContent=st.name; const m=document.createElement("small"); m.textContent=Math.max(1,Math.round((st.min||0)-(S.simTime/60||0)))+" min";
      if(S.mode!=="sim") m.textContent=Math.round(st.min||0)+" min"+tr(" från start");
      b.append(n,m); b.onclick=()=>{ d.close(); setAlight(i); }; box.appendChild(b); });
    if(!box.children.length){ gpsMsg(tr("Inga fler hållplatser på den här turen.")); return; }
    d.showModal();
  });
  function setAlight(D){
    if(D<0) return;
    if(S.alight===D && !S.alightDone){ S.alight=-1; alightClear(); gpsMsg(""); render(); return; }
    S.alight=D; S.alightDone=false; hit("alight",T.id);
    gpsMsg(tr("Jag säger till när vi närmar oss ")+T.stops[D].name+tr(". Telefonen vibrerar och guiden säger till."),"bell");
    try{ if("Notification" in window && Notification.permission==="default") Notification.requestPermission().catch(()=>{}); }catch(e){}
    render();
  }

  // ---- Vägbeskrivning sväng för sväng (promenader) ------------------------------------------
  // Svängarna ligger i turen (T.turns, se tools/walks/README.md). Varje sväng sägs en gång, ca 20–35 m
  // före (mer med sämre GPS eller högre fart): en kort signal, rösten (inläst klipp, annars datorröst)
  // och en vibration. Avståndet sägs aldrig, det visas bara i skylten. Pågår en berättelse sänks den
  // medan svängen sägs (eller pausas, där volymen inte går att ändra, som på iPhone) och fortsätter
  // sedan där den var. Nya berättelser väntar tills svängen är sagd.
  const NAV={on:true, i:0, said:new Set(), busy:false, tok:0, guard:0, acc:null, gspd:null, hist:[], lastPos:null, mvBrg:null, mvAt:0,
             off:false, offSince:0, offSaid:0, backSaid:0, offInfo:null, duckN:null, duckMode:"", log:[], key:"", chimes:0};
  try{ NAV.on=localStorage.getItem("hp_nav")!=="0"; }catch(e){}
  const navPlayer=new Audio(); navPlayer.preload="auto";
  // iPhone: volymen på ett ljudelement går inte att ändra från sidan – då pausas berättelsen i stället
  const CAN_VOL=(()=>{ try{ const a=new Audio(); a.volume=0.5; return Math.abs(a.volume-0.5)<0.01; }catch(e){ return false; } })();
  let NAVCLIPS=null, navClipsAsked=false, navAC=null;
  const navTurns=()=>T && T.mode==="walk" && Array.isArray(T.turns) && T.turns.length && R ? T.turns : null;
  function navPrep(){
    navCut();
    Object.assign(NAV,{i:0, said:new Set(), off:false, offSince:0, offInfo:null, hist:[], lastPos:null, mvBrg:null, log:[], key:""});
    const tl=navTurns();
    $("nav3dBtn").hidden=!tl; $("mapglWrap").classList.toggle("has3d",!!tl);
    if(!tl){ if(GL.nav3d) nav3d(false); navBanner(); return; }
    // samma mått som S.s: projicera svängens punkt på turens väg nära "m"
    let prev=0;
    tl.forEach(t=>{ const [x,y]=toXY(t.lat,t.lon,R.lat0); const pr=projectOn(R,x,y,t.m-80,t.m+80);
      t.s=Math.max(prev, pr.d<30 ? pr.s : Math.min(R.len,t.m)); prev=t.s; });
    if(!navClipsAsked){ navClipsAsked=true; fetch("data/nav_audio.json").then(r=>r.ok && (r.headers.get("content-type")||"").includes("json") ? r.json() : null).then(j=>{ NAVCLIPS=j; }).catch(()=>{}); }
    navBanner();
  }
  function setNavOn(on){
    NAV.on=!!on; try{ localStorage.setItem("hp_nav",on?"1":"0"); }catch(e){}
    $("navOn").setAttribute("aria-pressed",on?"true":"false"); $("navOff").setAttribute("aria-pressed",on?"false":"true");
    if(!on) navCut();
  }
  $("navOn").addEventListener("click",()=>setNavOn(true));
  $("navOff").addEventListener("click",()=>setNavOn(false));
  setNavOn(NAV.on);
  // ljudet måste låsas upp med en tryckning (Starta / Starta GPS), annars får sidan inte spela senare
  function navUnlock(){
    if(!navTurns()) return;
    try{ if(navPlayer.paused){ navPlayer.src=SILENT; const p=navPlayer.play(); if(p) p.catch(()=>{}); } }catch(e){}
    try{ const AC=window.AudioContext||window.webkitAudioContext; if(AC && !navAC) navAC=new AC(); if(navAC && navAC.state==="suspended") navAC.resume().catch(()=>{}); }catch(e){}
  }
  // kort signal (två toner) före varje instruktion, genererad i webbläsaren
  function navChime(){
    const ac=navAC; if(!ac || ac.state==="closed") return false;
    try{
      if(ac.state==="suspended") ac.resume().catch(()=>{});
      const t0=ac.currentTime+0.02;
      [[880,0],[1318.5,0.14]].forEach(([f,dt])=>{ const o=ac.createOscillator(), g=ac.createGain(); o.type="sine"; o.frequency.value=f;
        g.gain.setValueAtTime(0.0001,t0+dt); g.gain.exponentialRampToValueAtTime(0.3,t0+dt+0.015); g.gain.exponentialRampToValueAtTime(0.0001,t0+dt+0.24);
        o.connect(g); g.connect(ac.destination); o.start(t0+dt); o.stop(t0+dt+0.26); });
      NAV.chimes++; return true;
    }catch(e){ return false; }
  }
  // vänster = två korta, höger = tre korta, rakt fram och trappor = en lång, framme = lång-kort-lång
  function navVibrate(type){
    const pat = /left/.test(type) ? [120,90,120] : /right/.test(type) ? [120,90,120,90,120] : type==="arrive" ? [450,150,150,150,450] : type==="off" ? [300,150,300,150,300] : [500];
    try{ navigator.vibrate && navigator.vibrate(pat); }catch(e){}
  }
  function navDuck(){
    const n=S.narr; NAV.duckN=null;
    if(!n || !n.audio || n.done || player.paused) return;
    NAV.duckN=n;
    if(CAN_VOL){ NAV.duckMode="vol"; try{ player.volume=0.25; }catch(e){} }
    else { NAV.duckMode="pause"; try{ player.pause(); }catch(e){} }
  }
  function navUnduck(){
    const n=NAV.duckN; NAV.duckN=null; if(!n) return;
    try{ player.volume=1; }catch(e){}
    if(NAV.duckMode==="pause" && S.narr===n && !n.done && player.paused){ if(n.rearm) n.rearm(); const p=player.play(); if(p) p.catch(()=>{}); }
  }
  // avbryt det som sägs nu (ny instruktion, användaren startar en berättelse, tyst-knappen, ny tur)
  function navCut(){
    NAV.tok++; clearTimeout(NAV.guard);
    if(NAV.busy){ NAV.busy=false; try{ navPlayer.pause(); }catch(e){} try{ window.speechSynthesis && speechSynthesis.cancel(); }catch(e){} }
    navUnduck();
  }
  function navTTS(text,done){
    const ss=window.speechSynthesis;
    if(!text || !ss || typeof SpeechSynthesisUtterance==="undefined"){ setTimeout(done,400); return; }
    const lang=LANG==="en"?"en-GB":"sv-SE";
    let vs=[]; try{ vs=ss.getVoices()||[]; }catch(e){}
    const norm=x=>(x.lang||"").replace("_","-").toLowerCase();
    const v=vs.find(x=>norm(x)===lang.toLowerCase()) || vs.find(x=>norm(x).startsWith(lang.slice(0,2)));
    if(vs.length && !v){ setTimeout(done,400); return; }   // ingen röst på rätt språk: bara signal, vibration och skylt
    try{
      ss.cancel(); const u=new SpeechSynthesisUtterance(text); u.lang=lang; if(v) u.voice=v; u.rate=0.95;
      u.onend=done; u.onerror=done; ss.speak(u);
      clearTimeout(NAV.guard); NAV.guard=setTimeout(done, 2500+text.length*110);
    }catch(e){ setTimeout(done,400); }
  }
  function navSpeak(src,text){
    navCut();
    const tok=++NAV.tok; NAV.busy=true;
    const done=()=>{ if(tok!==NAV.tok || !NAV.busy) return; clearTimeout(NAV.guard); NAV.busy=false; navUnduck(); };
    NAV.guard=setTimeout(done,12000);
    navDuck();
    const chimed=navChime();
    let fell=false; const fallback=()=>{ if(fell || tok!==NAV.tok) return; fell=true; navTTS(text,done); };
    const go=()=>{
      if(tok!==NAV.tok) return;
      if(!src){ fallback(); return; }
      try{ navPlayer.onended=done; navPlayer.onerror=fallback; navPlayer.src=src; navPlayer.volume=1;
        const p=navPlayer.play(); if(p) p.catch(fallback); }catch(e){ fallback(); }
    };
    if(chimed) setTimeout(go,380); else go();
  }
  // hur långt före svängen den sägs
  function navSpeed(){
    if(NAV.gspd!=null && NAV.gspd>=0) return NAV.gspd;
    const h=NAV.hist; if(h.length<2) return null;
    const a=h[0], b=h[h.length-1], dt=(b.t-a.t)/1000;
    return dt>=3 ? Math.max(0,(b.s-a.s)/dt) : null;
  }
  function navLead(){
    if(S.mode==="sim") return 30;   // simuleringen står still medan instruktionen sägs
    const acc=NAV.acc==null ? 15 : NAV.acc, v=navSpeed();
    let d = acc<=10 && v!=null && v<1.6 ? 20 : 30;
    if(acc>15) d+=Math.min(15,(acc-15)*0.6);
    if(v!=null && v>2) d+=Math.min(30,(v-2)*8);
    return d;
  }
  const navNear=t=>(LANG==="en" ? t.near_en : t.near) || t.near || "";
  function navTick(){
    const tl=navTurns(); if(!tl || !S.started || S.hopped) return;
    // passerade svängar: vidare till nästa (en sväng som inte hann sägas, t.ex. efter ett GPS-hopp, sägs aldrig i efterhand)
    while(NAV.i<tl.length-1 && tl[NAV.i].s < S.s-12){
      if(!NAV.said.has(NAV.i)) NAV.log.push({i:NAV.i, type:tl[NAV.i].type, m:tl[NAV.i].m, skipped:true, s:Math.round(S.s)});
      NAV.i++; NAV.key="";
    }
    const t=tl[NAV.i];
    if(!t || NAV.said.has(NAV.i) || NAV.busy || NAV.off) return;
    const ahead=t.s-S.s, end=S.s>=T.stops[T.stops.length-1].s-2;
    if(ahead < -4 && !(t.type==="arrive" && end)) return;   // redan förbi
    // vid start: låt guidens välkomstberättelse tala klart, så länge man inte börjat gå (10 m)
    const g0=guided[0], s0=g0!=null ? T.stops[g0].s : 0;
    if(S.narr && !S.narr.done && S.narr.kind==="story" && S.narr.idx===g0 && S.s < s0+10) return;
    if(ahead<=navLead() || (t.type==="arrive" && end)){ NAV.said.add(NAV.i); navAnnounce(t,ahead); }
  }
  function navAnnounce(t,ahead){
    NAV.log.push({i:NAV.i, type:t.type, m:t.m, s:Math.round(S.s), ahead:Math.round(ahead), lead:Math.round(navLead()),
      during:S.narr ? S.narr.kind+(S.narr.audio?":audio":":text") : "", clip:!!(LANG==="en"?t.audio_en:t.audio)});
    const txt=(LANG==="en" ? t.text_en : t.text) || navNear(t);
    $("nbLive").textContent=txt; NAV.key=""; navBanner(true);
    if(!NAV.on) return;   // Vägbeskrivning av: bara skylten
    navVibrate(t.turn && /^stairs/.test(t.type) ? t.turn : t.type);
    navSpeak(LANG==="en" ? t.audio_en : t.audio, txt);
  }
  // allmänna klipp: "offroute" och "back" (public/data/nav_audio.json; saknas den används datorrösten)
  function navClip(key){
    const en=LANG==="en", c=NAVCLIPS && NAVCLIPS[key];
    const def={offroute:["Du verkar ha gått av vägen.","You seem to have left the route."], back:["Nu är du på rätt väg igen.","You're back on the route."]}[key];
    const text=(c && (en ? c.text_en : c.text)) || def[en?1:0];
    $("nbLive").textContent=text; NAV.key=""; navBanner(true);
    if(!NAV.on) return;
    navVibrate(key==="offroute" ? "off" : "straight");
    navSpeak(c ? (en ? c.en : c.sv) : null, text);
  }
  // GPS: fart, färdriktning och om man gått av vägen
  function navGps(p,pos,d,acc){
    if(!navTurns() || S.mode!=="gps") return;
    const now=Date.now();
    NAV.acc=acc; NAV.gspd = p.coords && typeof p.coords.speed==="number" && p.coords.speed>=0 ? p.coords.speed : null;
    if(!NAV.lastPos) NAV.lastPos=pos;
    else if(distM(NAV.lastPos,pos,R.lat0)>8){ NAV.mvBrg=bearing(NAV.lastPos,pos); NAV.mvAt=now; NAV.lastPos=pos; }
    if(!S.gpsSeen || !S.started) return;
    if(acc>30) return;   // för osäker position för att säga något om vägen
    if(d>45){
      if(!NAV.offSince) NAV.offSince=now;
      if(!NAV.off && now-NAV.offSince>=20000){
        NAV.off=true; NAV.log.push({off:true, d:Math.round(d), s:Math.round(S.s)});
        if(now-NAV.offSaid>60000){ NAV.offSaid=now; navClip("offroute"); } else navBanner(true);
      }
    } else {
      NAV.offSince=0;
      if(NAV.off && d<=20){
        NAV.off=false; NAV.offInfo=null; NAV.log.push({back:true, d:Math.round(d), s:Math.round(S.s)});
        if(NAV.offSaid && now-NAV.backSaid>30000){ NAV.backSaid=now; navClip("back"); } else navBanner(true);
      }
    }
    if(NAV.off){
      const [x,y]=toXY(pos.lat,pos.lon,R.lat0), pr=projectOn(R,x,y,-Infinity,Infinity), q=pointAt(R,pr.s);
      NAV.offInfo={d:pr.d, brg:bearing(pos,q)};
    }
  }
  function navHist(){
    const now=Date.now(); NAV.hist.push({t:now,s:S.s}); while(NAV.hist.length>2 && now-NAV.hist[0].t>15000) NAV.hist.shift();
  }
  const navM=m=>m>=1000 ? (m/1000).toFixed(1).replace(".",LANG==="en"?".":",")+" km" : (m<100 ? Math.round(m/5)*5 : Math.round(m/10)*10)+" m";
  const CARD=["norr","nordost","öster","sydost","söder","sydväst","väster","nordväst"];
  const navIcon=t=>"nav-"+(/^stairs/.test(t.type) && t.turn && t.turn!=="straight" ? t.turn : t.type);
  // skylten överst: pil, avstånd och kort text. Uppdateras bara när något syns ändras.
  function navBanner(pop){
    const tl=navTurns(), bar=$("navBar");
    const show=!!tl && S.started && !S.hopped && document.body.dataset.view==="tour" && (S.mode!=="gps" || S.gpsSeen);
    if(!show){ if(!bar.hidden){ bar.hidden=true; document.body.classList.remove("has-nav"); $("dimNav").hidden=true; NAV.key=""; } return; }
    let ic, dist="", txt, nxt="", rot=0, off=false;
    if(NAV.off && NAV.offInfo){
      off=true; ic="nav-straight"; dist=navM(NAV.offInfo.d); txt=tr("Du verkar ha gått av vägen");
      const fresh=HEAD.deg!=null && Date.now()-HEAD.at<5000, ref = fresh ? HEAD.deg : (NAV.mvBrg!=null && Date.now()-NAV.mvAt<30000 ? NAV.mvBrg : null);
      if(ref!=null){ rot=Math.round(angDiff(NAV.offInfo.brg,ref)); nxt=tr("Pilen visar vägen tillbaka"); }
      else { rot=Math.round(NAV.offInfo.brg); nxt=tr("Vägen ligger åt ")+tr(CARD[Math.round(NAV.offInfo.brg/45)%8]); }
    } else {
      const t=tl[NAV.i], ahead=Math.max(0,t.s-S.s), t2=tl[NAV.i+1];
      if(ahead>250 && t.type!=="arrive"){ ic="nav-straight"; txt=tr("Fortsätt rakt fram"); nxt=tr("Sedan: ")+navNear(t); }
      else { ic=navIcon(t); txt=navNear(t); if(t2 && t2.s-t.s<80) nxt=tr("Sedan: ")+navNear(t2); }
      dist = t.type==="arrive" && ahead<15 ? "" : ahead<8 ? tr("Nu") : navM(ahead);
    }
    const key=[ic,dist,txt,nxt,rot,off].join("|");
    if(bar.hidden){ bar.hidden=false; document.body.classList.add("has-nav"); }
    if(key!==NAV.key){
      NAV.key=key;
      const tb=document.querySelector("#tourView .topbar"); if(tb) bar.style.top=Math.round(Math.max(0,tb.getBoundingClientRect().bottom)+6)+"px";
      bar.classList.toggle("off",off);
      $("nbIc").firstElementChild.setAttribute("href","#i-"+ic); $("nbIc").style.transform=rot?"rotate("+rot+"deg)":"";
      $("nbDist").textContent=dist; $("nbText").textContent=txt; $("nbNext").textContent=nxt; $("nbNext").hidden=!nxt;
      // svart skärm (sparläge): samma sak, stort
      $("dimNav").hidden=false; $("dimNav").querySelector("use").setAttribute("href","#i-"+ic); $("dimNav").querySelector("svg").style.transform=rot?"rotate("+rot+"deg)":"";
      $("dimNavD").textContent=dist; $("dimNavT").textContent=txt;
      if(GL.nav3d) glNavUpdate(true);
    }
    if(pop){ bar.classList.remove("pop"); void bar.offsetWidth; bar.classList.add("pop"); }
  }
  $("navStart").addEventListener("click",()=>{ if(S.mode!=="gps") setMode("gps"); if(!S.gpsOn) playBtn.click(); nav3d(true); });

  // ---- Textning och bilder -------------------------------------------------------
  // Orden tänds i takt med rösten (eller i lästakt utan ljud). Bilderna byts under berättelsen.
  const CAP={kind:"story",i:-1,spans:[],n:-1,imgs:[],img:-1,layer:0};
  function fillStage(kind,i,title,text,imgs,label){
    $("stopName").textContent=title;
    $("stageLabel").hidden=!label; $("stageLabel").textContent=label||"";
    const p=$("story"); p.textContent="";
    CAP.spans=(text||"").split(/(\s+)/).map(w=>{ if(/^\s+$/.test(w)) { p.appendChild(document.createTextNode(w)); return null; }
      const sp=document.createElement("span"); sp.className="w"; sp.textContent=w; p.appendChild(sp); return sp; }).filter(Boolean);
    CAP.kind=kind; CAP.i=i; CAP.n=-1; CAP.imgs=imgs||[]; CAP.img=-1;
    $("stage").classList.toggle("has-img",CAP.imgs.length>0);
    $("stage").dataset.kind=kind; p.classList.add("clamp"); S.storyOpen=false;
    if(!CAP.imgs.length){ $("bgA").classList.remove("on"); $("bgB").classList.remove("on"); $("credit").hidden=true; }
    else showImage(0);
  }
  const lookTitle=L=>(L.title||"").replace(/\s*\(.*?\)/g,"").replace(/,.*$/,"");
  function showCard(V){
    if(V.kind==="way" && S.mode==="gps" && !S.gpsSeen){
      // ingen position än: låtsas inte att vi rör oss
      const key="wait|gps"; if(S.shownKey===key) return; S.shownKey=key;
      const txt=tr("Guiden börjar berätta så fort telefonen vet var du är. Gå gärna ut i det fria om det dröjer.");
      fillStage("way",-1,tr("Väntar på din position"),txt,[],tr("GPS")); $("story").dataset.t=txt; return;
    }
    if(V.kind==="way"){
      // "på väg": nästa hållplats och vad som kommer härnäst (uppdateras löpande)
      const ng=nextGuided(), key="way|"+ng;
      const nx=ng>=0?T.stops[ng]:null;
      const m=nx?nx.s-S.s:0, mins=Math.max(1,Math.round(m/T.v/60));
      const L=T.looks.map((L,k)=>({L,k})).filter(o=>!S.looked.has(o.k) && o.L.s>S.s+50 && (!nx || o.L.s<nx.s+200)).sort((a,b)=>a.L.s-b.L.s)[0];
      let txt = nx ? tr("Ungefär ")+mins+tr(" min kvar till ")+nx.name+"." : tr("Snart framme.");
      if(L){ const lm=Math.max(1,Math.round((L.L.s-S.s)/T.v/60)); txt+=" "+tr("Härnäst: ")+(lookTitle(L.L)||tr("något att titta på"))+tr(" om ca ")+lm+" min."; }
      if(S.shownKey===key && $("story").dataset.t===txt) return;
      S.shownKey=key; fillStage("way",-1,nx?tr("På väg mot ")+nx.name:tr("Snart framme"),txt,[],tr("På väg"));
      $("story").dataset.t=txt; CAP.spans.forEach(sp=>sp.classList.remove("dim"));
      return;
    }
    const key=V.kind+"|"+V.i+"|"+T.id;
    if(S.shownKey===key) return;
    S.shownKey=key; $("story").dataset.t="";
    if(V.kind==="look"){
      const L=T.looks[V.i];
      fillStage("look",V.i,lookTitle(L)||lookLbl(L),V.text||lookText(L),L.images||[],lookLbl(L)+(kidsOf(L)?" · "+tr("Barnläge"):""));
    } else {
      const st=T.stops[V.i];
      const so=storyOf(st); fillStage("story",V.i,st.name,so.text,st.images||[],so.kids?tr("Barnläge"):KIDS?tr("Vanlig berättelse – barnversion saknas här"):"");
    }
  }
  function showStop(D){ showCard({kind:"stop",i:D}); }
  function showImage(k){
    if(k===CAP.img || !CAP.imgs[k]) return;
    CAP.img=k; const im=CAP.imgs[k];
    const next=CAP.layer===0?$("bgB"):$("bgA"), prev=CAP.layer===0?$("bgA"):$("bgB");
    const tok=CAP.kind+"|"+CAP.i+"|"+k;
    const pre=new Image(); pre.onload=()=>{ if(CAP.kind+"|"+CAP.i+"|"+CAP.img!==tok) return; next.style.backgroundImage="url(\""+im.src.replace(/"/g,"%22")+"\")"; next.classList.remove("on"); void next.offsetWidth; next.classList.add("on"); prev.classList.remove("on"); };
    pre.src=im.src; CAP.layer=1-CAP.layer;
    const c=$("credit"); c.hidden=false; c.textContent=(im.old?tr("Förr")+(im.year?" "+im.year:"")+" · ":"")+tr("Foto: ")+(im.credit||tr("okänd"))+(im.license?" · "+im.license:"");
    c.classList.toggle("old",!!im.old);
    c.href=(im.page||"").startsWith("https://")?im.page:"#"; c.title=im.title||"";
  }
  function capStart(i,kind){ if(CAP.i!==i || CAP.kind!==(kind||"story")) return; if(!(S.narr && S.narr.audio)) return; CAP.n=-1; CAP.spans.forEach(sp=>sp.classList.add("dim")); }
  function capUpdate(){
    if(SAVE.dark) return;
    if(!CAP.spans.length) return;
    const n=S.narr;
    let prog;
    if(n && n.audio && n.kind===CAP.kind && n.idx===CAP.i && !n.done){
      prog = n.audio && player.duration>0 ? player.currentTime/player.duration : (Date.now()-n.t0)/(n.ms||8000);
    } else prog = 1;
    if(CAP.kind==="way") return;
    const k=Math.min(CAP.spans.length, Math.ceil(prog*CAP.spans.length*1.04));
    if(k!==CAP.n){ CAP.n=k; CAP.spans.forEach((sp,j)=>sp.classList.toggle("dim", j>=k)); }
    if(CAP.imgs.length>1 && prog<1) showImage(Math.min(CAP.imgs.length-1, Math.floor(prog*CAP.imgs.length)));
  }

  // ---- Avgår nära dig ----------------------------------------------------------------
  const CITY_CENTERS=[{city:"Göteborg",api:"/api/vt",lat:57.7089,lon:11.9746},{city:"Stockholm",api:"/api/sl",lat:59.3293,lon:18.0686}];
  const slugify=s=>(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
  const normName=s=>(s||"").normalize("NFKD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
  function nearInfo(t){ $("nearInfo").textContent=t; }
  function findTour(city,mode,line,direction){
    const g=groups[slugify(city)+"-"+mode+"-"+slugify(line)]; if(!g) return null;
    const d=normName(direction);
    return g.find(id=>!byId[id].guide && d && destMatch(byId[id],d)) || g.find(id=>!byId[id].guide) || g[0];
  }
  // Nära dig: per hållplats (närmast först, i gångtid), en rad per linje med båda riktningarna,
  // och bara avgångar man hinner gå till
  function renderNearby(j,c){
    const list=$("nearList"); list.textContent="";
    const now=Date.now(), walkMin=w=>Math.max(1,Math.round((w||0)/75));
    const byStop=new Map();
    (j.lines||[]).forEach(l=>{
      const id=findTour(c.city,l.mode,l.line,l.direction); if(!id) return;
      const w=l.walk!=null ? l.walk : (l.dist!=null ? Math.round(l.dist*1.35) : null), wmin=walkMin(w);
      const times=(l.times||[l.time]).map(t=>Date.parse(t)).filter(t=>isFinite(t) && (t-now)/60000 >= wmin-1);
      if(!times.length) return;
      const k=l.si!=null ? l.si : l.stop;
      if(!byStop.has(k)) byStop.set(k,{stop:l.stop, walk:w, wmin, lines:new Map()});
      const g=byStop.get(k), lk=l.mode+"|"+l.line;
      if(!g.lines.has(lk)) g.lines.set(lk,{line:l.line, e:byId[id], dirs:[]});
      g.lines.get(lk).dirs.push({dir:l.direction, id, times, platform:l.platform});
    });
    const all=[...byStop.values()].sort((a,b)=>(a.walk??9e9)-(b.walk??9e9));
    if(!all.length){ nearInfo(tr("Inga turer avgår från hållplatserna nära dig den närmaste halvtimmen.")); return; }
    const near=all.filter((g,i)=>i===0 || (g.walk!=null && all[0].walk!=null && g.walk<=Math.max(250,all[0].walk+120)));
    const rest=all.filter(g=>!near.includes(g));
    // avgångstid och när man behöver gå hemifrån (avgång minus gångtid)
    const when=(t,wmin)=>{ const m=Math.max(0,Math.round((t-now)/60000)), leave=m-wmin;
      return {txt: m<1 ? tr("Nu") : m+" min", go: leave<=0, leave: leave<=0 ? tr("Gå nu") : tr("Gå om ")+leave+" min"}; };
    const stopBlock=g=>{
      const box=document.createElement("div"); box.className="near-stop";
      const h=document.createElement("div"); h.className="near-stop-h";
      label(h,"pin",g.stop); const sm=document.createElement("small");
      sm.textContent=g.wmin+tr(" min promenad")+(g.walk!=null?" · "+g.walk+" m":""); h.appendChild(sm); box.appendChild(h);
      [...g.lines.values()].sort((a,b)=>Math.min(...a.dirs.map(d=>d.times[0]))-Math.min(...b.dirs.map(d=>d.times[0]))).forEach(L=>{
        const row=document.createElement("div"); row.className="near-line";
        const n=document.createElement("span"); n.className="badge"; putBadge(n,L.line); paintNum(n,L.e.color);
        const dirs=document.createElement("div"); dirs.className="near-dirs";
        L.dirs.sort((a,b)=>a.times[0]-b.times[0]).forEach(d=>{
          const b=document.createElement("button"); b.type="button"; b.className="near-dir";
          const w1=when(d.times[0],g.wmin);
          const t=document.createElement("span"); t.className="nd-to"; t.textContent=tr("mot ")+d.dir+(d.platform?" · "+tr("läge ")+d.platform:"");
          const m=document.createElement("span"); m.className="nd-min"; m.textContent=w1.txt;
          const nx=document.createElement("small"); nx.className="nd-next";
          const lv=document.createElement("span"); lv.className="nd-leave"+(w1.go?" go":""); lv.textContent=w1.leave;
          nx.appendChild(lv);
          if(d.times[1]) nx.appendChild(document.createTextNode(" · "+tr("sen ")+Math.round((d.times[1]-now)/60000)+" min"));
          b.append(t,m,nx);
          b.setAttribute("aria-label",tr("Linje ")+L.line+" "+tr("mot ")+d.dir+tr(", går om ")+w1.txt+". "+w1.leave+". "+tr("Starta turen"));
          b.addEventListener("click",()=>{ if(location.hash!=="#"+d.id) location.hash=d.id; else route(); });
          dirs.appendChild(b);
        });
        row.append(n,dirs); box.appendChild(row);
      });
      return box;
    };
    near.forEach(g=>list.appendChild(stopBlock(g)));
    if(rest.length){
      const det=document.createElement("details"); det.className="near-more";
      const su=document.createElement("summary"); su.textContent=tr("Fler hållplatser i närheten")+" ("+rest.length+")";
      det.appendChild(su); rest.forEach(g=>det.appendChild(stopBlock(g))); list.appendChild(det);
    }
    nearInfo(tr("Gångtid längs gator och gångvägar. Tryck på en riktning för att starta turen."));
  }
  $("nearClose").addEventListener("click",()=>{ $("nearby").hidden=true; $("nearPrompt").hidden=false; $("nearClose").hidden=true; });
  $("nearBtn").addEventListener("click",()=>{
    const box=$("nearby"); box.hidden=false; $("nearPrompt").hidden=true; $("nearClose").hidden=false; $("nearList").textContent=""; nearInfo(tr("Söker din position…"));
    if(!("geolocation" in navigator)){ nearInfo(tr("Den här enheten saknar platstjänster.")); return; }
    navigator.geolocation.getCurrentPosition(async pos=>{
      const p={lat:pos.coords.latitude,lon:pos.coords.longitude};
      const c=CITY_CENTERS.map(c=>({...c,d:distM(p,c,p.lat)})).sort((a,b)=>a.d-b.d)[0];
      // byt stad automatiskt efter var man är
      if(c.d<=60000 && pick.city!==c.city && document.body.dataset.view==="home"){ pick.city=c.city; pick.mode=null; saveCity(c.city); buildTabs(); }
      if(c.d>60000){ nearInfo(tr("Hoppa på finns i Göteborg och Stockholm. Du är ")+Math.round(c.d/1000)+tr(" km från närmaste stad.")); return; }
      nearInfo(tr("Hämtar avgångar nära dig…"));
      try{
        const r=await fetch(c.api+"?op=nearby&lat="+p.lat.toFixed(5)+"&lon="+p.lon.toFixed(5));
        if(!(r.headers.get("content-type")||"").includes("json")) throw new Error("ingen server");
        const j=await r.json(); if(!r.ok) throw new Error(j.error);
        renderNearby(j,c);
      }catch(e){ nearInfo(tr("Kunde inte hämta avgångar just nu.")); }
    }, err=>{ nearInfo(err.code===1 ? tr("Appen får inte använda din position. ")+locDeniedHelp() : tr("Kunde inte läsa din position just nu.")); }, {enableHighAccuracy:true,timeout:15000,maximumAge:30000});
  });

  // ---- Simulator -------------------------------------------------------------
  function tick(now){
    const dt=Math.min(0.25,(now-S.last)/1000); S.last=now;
    if(T && S.mode==="sim" && S.playing && !S.hopped){
      const endS=T.stops[T.stops.length-1].s;
      const simDt=dt*S.speed;
      const holdForNarr = S.speed>1 && ((S.narr && (S.narr.kind==="look" || (S.narr.kind==="story" && Math.abs(T.stops[S.narr.idx].s - S.s) < 30))) || NAV.busy);
      if(S.simTime < S.dwellUntil || holdForNarr){
        S.simTime += S.simTime < S.dwellUntil ? simDt : 0;
      }else{
        const before=S.s;
        S.s=Math.min(endS, S.s + T.v*simDt); S.simTime+=simDt;
        // stanna vid hållplatser vi passerar
        const hit=T.stops.find(st=>st.s>before+0.5 && st.s<=S.s);
        if(hit){ S.s=hit.s; S.dwellUntil=S.simTime+T.dwellSec; }
        if(S.s>=endS){ S.playing=false; }
      }
      triggers(pointAt(R,S.s));
      drawPosition(); render();
    }
    if(T) capUpdate();
    requestAnimationFrame(tick);
  }

  // ---- GPS -------------------------------------------------------------------
  function gpsMsg(text,ic){ $("gpsMsg").hidden=!text; if(ic && text) label($("gpsMsg"),ic,text); else $("gpsMsg").textContent=text||""; }
  let wakeLock=null;
  // Nekad platsåtkomst: säg hur man slår på den igen (frågan kommer inte tillbaka av sig själv)
  function locDeniedHelp(){
    const ua=navigator.userAgent||"", ios=/iPhone|iPad|iPod/.test(ua), and=/Android/.test(ua);
    return ios ? tr("Slå på den i Inställningar → Integritet och säkerhet → Platstjänster → Safari-webbplatser (eller appen Hoppa på), och ladda om sidan.")
      : and ? tr("Tryck på ikonen till vänster om adressen, välj Behörigheter → Plats → Tillåt, och ladda om sidan.")
      : tr("Tillåt plats för den här sidan i webbläsarens inställningar och ladda om sidan.");
  }
  function gpsErr(err){
    if(S.gpsPolling){ S.gpsPolling=false; gpsWatchOn(); }   // en gles mätning misslyckades: tillbaka till löpande
    if(err.code===1){   // nekad: sluta vänta på GPS och erbjud simuleringen i stället
      stopGps(); S.whereAsked=true; setMode("sim");
      gpsMsg(tr("Appen får inte använda din position. ")+locDeniedHelp()+" "+tr("Du kan också trycka på Starta och prova turen som simulering.")); render(); return;
    }
    const why = err.code===1 ? ""
              : err.code===3 ? tr("Ingen position ännu. Gå gärna utomhus eller närmare ett fönster.")
              : tr("Kunde inte läsa positionen just nu.");
    gpsMsg(why); render();
  }
  function gpsWatchOn(){
    clearTimeout(S.gpsPoll); S.gpsPoll=null;
    if(S.gpsWatch!==null || !S.gpsOn) return;
    S.gpsWatch=geoWatch(onGps, gpsErr, {enableHighAccuracy:true, maximumAge:2000, timeout:20000});
  }
  function gpsWatchOff(){
    if(S.gpsWatch!==null){ try{ geoClear(S.gpsWatch); }catch(e){} }
    S.gpsWatch=null;
  }
  // Batterispar: GPS-chippet får vila mellan hållplatserna. Långt till nästa sak guiden ska säga
  // (berättelse, titta ut, avstigning): en position då och då. Nära: löpande som vanligt.
  function nextEventM(){
    let m=Infinity;
    const g=nextGuided(); if(g>=0 && !S.played.has(g)) m=Math.min(m, T.stops[g].s - storyTrigger(g) - S.s);
    T.looks.forEach((L,k)=>{ if(!S.looked.has(k) && L.s + L.r > S.s) m=Math.min(m, L.s - L.r - S.s); });
    if(S.alight>=0 && !S.alightDone) m=Math.min(m, T.stops[S.alight].s - 1500 - S.s);
    const tl=navTurns(); if(tl){ if(NAV.off || NAV.offSince) m=0; const t=tl.find((t,k)=>k>=NAV.i && !NAV.said.has(k)); if(t) m=Math.min(m, t.s - 80 - S.s); }
    return m;
  }
  function gpsPace(p){
    if(!S.gpsOn || !S.gpsSeen) return;
    const meas = p && p.coords && p.coords.speed>0 ? p.coords.speed : 0;
    const v = Math.max(meas*1.3, T.v*1.6, 8);             // räkna med att det går fortare än snittet
    const secs = (nextEventM() - 700) / v;
    if(secs > 30){
      gpsWatchOff(); clearTimeout(S.gpsPoll);
      S.gpsPoll=setTimeout(()=>{ S.gpsPoll=null; if(!S.gpsOn) return; S.gpsPolling=true;
        navigator.geolocation.getCurrentPosition(q=>{ S.gpsPolling=false; onGps(q); }, gpsErr, {enableHighAccuracy:true, maximumAge:3000, timeout:25000});
      }, Math.min(60, secs*0.5)*1000);
    } else gpsWatchOn();
  }
  function startGps(){
    if(!("geolocation" in navigator)){ gpsMsg(tr("Den här enheten saknar platstjänster.")); return; }
    unlockAudio(); navUnlock(); if(compassOn()) enableCompass();
    try{ navigator.wakeLock && navigator.wakeLock.request("screen").then(l=>{ wakeLock=l; }).catch(()=>{}); }catch(e){}
    gpsMsg(tr("Söker din position… Ha telefonen framme, så hålls skärmen tänd.")); hit("gps",T.id); markStarted();
    S.gpsSeen=false; S.started=true; S.gpsOn=true; S.lastFix=0; if(rideOf!==T.id){ rideT0=Date.now(); rideOf=T.id; }
    lsEnsure();
    gpsWatchOn(); batteryCheck(); dimArm();
    render();
  }
  function stopGps(){
    gpsWatchOff(); clearTimeout(S.gpsPoll); S.gpsPoll=null; S.gpsPolling=false;
    S.gpsOn=false; S.gps=null; S.gpsSeen=false; lsEnd();
    try{ wakeLock && wakeLock.release(); }catch(e){} wakeLock=null;
    dimOff(); clearTimeout(SAVE.idle); $("saveOffer").hidden=true;
    gpsMsg(""); render(); drawPosition();
  }
  // Åker man åt andra hållet än den valda turen byts riktning automatiskt (annars blir t.ex.
  // "till vänster" fel). Bygger på hur positionen rör sig längs linjen de senaste minuterna.
  let dirHist=[], pendingDirMsg="", dirNote="", dirNoteUntil=0;
  function checkDirection(x,y){
    if(T.mode==="walk") return false;
    const full=projectOn(R,x,y,-Infinity,Infinity), now=Date.now();
    if(full.d>150) return false;
    dirHist.push({t:now,s:full.s}); dirHist=dirHist.filter(h=>now-h.t<240000);
    if(dirHist.length<4) return false;
    const moved=dirHist[dirHist.length-1].s-dirHist[0].s;
    // tydligt bakåt: minst 300 m (tåg och bussar), och nästan alla steg bakåt
    let back=0; for(let i=1;i<dirHist.length;i++) if(dirHist[i].s<dirHist[i-1].s-5) back++;
    if(moved>-300 || back<(dirHist.length-1)*0.7) return false;
    const other=groups[T.group].filter(k=>k!==T.id && !byId[k].guide);
    const k=other.find(k=>normName(byId[k].to)===normName(T.from)) || other[0];
    if(!k) return false;
    dirHist=[]; pendingGps=true;
    pendingDirMsg=tr("Du verkar åka åt andra hållet, så jag bytte till turen mot ")+dest(byId[k])+".";
    location.hash=k;
    return true;
  }
  function onGps(p){
    const pos={lat:p.coords.latitude, lon:p.coords.longitude};
    S.gps=pos; S.fix={acc:p.coords.accuracy, head:p.coords.heading, spd:p.coords.speed, t:Date.now()};
    const [x,y]=toXY(pos.lat,pos.lon,R.lat0);
    if(checkDirection(x,y)) return;
    // första gången: sök längs hela linjen; därefter nära förra positionen (framåt)
    const gap = S.lastFix ? Math.min(600,(Date.now()-S.lastFix)/1000) : 0; S.lastFix=Date.now();
    // en runda börjar och slutar på samma ställe: första positionen söks bara i första halvan, annars kan man hamna "framme" direkt
    const loopEnd = T.mode==="walk" && isLoop(T) ? R.cum[R.cum.length-1]*0.5 : Infinity;
    const acc=Math.round(p.coords.accuracy||0);
    let pr = S.gpsSeen ? projectOn(R,x,y,S.s-150,S.s+1500+gap*70) : projectOn(R,x,y,-Infinity,loopEnd);
    // efter ett glapp (låst telefon, tunnel) kan fordonet ha kommit långt: sök då längs hela linjen
    if(S.gpsSeen && pr.d>250){ const full=projectOn(R,x,y,-Infinity,Infinity); if(full.d<=250){ pr=full;
      guided.forEach(i=>{ if(T.stops[i].s < pr.s-30) S.played.add(i); }); T.looks.forEach((L,k)=>{ if(L.s < pr.s - L.r) S.looked.add(k); }); S.s=pr.s; } }
    navGps(p,pos,pr.d,acc);
    if(pr.d>250){
      const far=(pr.d>=1000?(pr.d/1000).toFixed(1)+" km":Math.round(pr.d)+" m");
      if(T.mode==="walk") gpsMsg(tr("Du är ")+far+tr(" från promenaden. Den börjar vid ")+T.from+(T.startNote?" ("+T.startNote+")":"")+".");
      else gpsMsg(tr("Du är ")+far+tr(" från ")+lineRef(T)+tr(". Ta dig till en hållplats längs linjen och kliv på mot ")+dest(T)+".");
      if(!S.tripShown && T.mode!=="walk"){ S.tripShown=true; showTrip(pos); }
      drawPosition(); render(); return;
    }
    $("trip").hidden=true;
    if(!S.gpsSeen){
      // markera allt bakom oss som redan passerat, så att guiden inte pratar ikapp
      guided.forEach(i=>{ if(T.stops[i].s < pr.s-30) S.played.add(i); });
      T.looks.forEach((L,k)=>{ if(L.s < pr.s - L.r) S.looked.add(k); });
      S.gpsSeen=true;
    }
    S.s = Math.max(S.s - 40, pr.s);   // tål lite GPS-brus bakåt
    navHist();
    if(Date.now()<dirNoteUntil) gpsMsg(dirNote); else
    gpsMsg(tr("GPS aktiv · noggrannhet ±")+acc+" m · "+Math.round(pr.d)+(T.mode==="walk"?tr(" m från vägen"):tr(" m från linjen")));
    triggers(pos); stampTick(); drawPosition(); render(); dimUpdate();
    gpsPace(p);
  }


  // ---- Sparläge: svart skärm och batterikoll ---------------------------------------
  const SAVE={on:false, dark:false, idle:null};
  try{ SAVE.on=localStorage.getItem("hp_save")==="1"; }catch(e){}
  function setSave(on){
    SAVE.on=!!on; try{ localStorage.setItem("hp_save",on?"1":"0"); }catch(e){}
    $("saveOn").setAttribute("aria-pressed",on?"true":"false"); $("saveOff").setAttribute("aria-pressed",on?"false":"true");
    $("saveOffer").hidden=true; updateModes();
    if(on) dimArm(); else { dimOff(); clearTimeout(SAVE.idle); }
  }
  $("saveOn").setAttribute("aria-pressed",SAVE.on?"true":"false"); $("saveOff").setAttribute("aria-pressed",SAVE.on?"false":"true");
  $("saveOn").addEventListener("click",()=>setSave(true));
  $("saveOff").addEventListener("click",()=>setSave(false));
  $("saveOfferBtn").addEventListener("click",()=>{ setSave(true); toast(tr("Sparläge på. Skärmen blir svart när du inte rör telefonen.")); });
  function batteryCheck(){
    if(SAVE.on || !navigator.getBattery) return;
    navigator.getBattery().then(b=>{ if(S.gpsOn && !SAVE.on && b.level<=0.3 && !b.charging){
      $("saveOfferText").textContent=tr("Batteriet är på ")+Math.round(b.level*100)+" %."; $("saveOffer").hidden=false; } }).catch(()=>{});
  }
  // svart skärm efter en stunds orörd telefon, bara när guiden följer GPS
  function dimArm(){
    clearTimeout(SAVE.idle);
    if(!SAVE.on || !S.gpsOn || !T || $("tourView").hidden) return;
    SAVE.idle=setTimeout(dimOn, 25000);
  }
  function dimOn(){
    if(!SAVE.on || !S.gpsOn || document.querySelector("dialog[open]")) return;
    SAVE.dark=true; $("dim").hidden=false; document.body.classList.add("dimmed"); dimUpdate();
  }
  function dimOff(){
    if(!SAVE.dark) return;
    SAVE.dark=false; $("dim").hidden=true; document.body.classList.remove("dimmed");
    if(T){ drawPosition(); render(); }
  }
  function dimUpdate(){
    if(!SAVE.dark || !T) return;
    const V=curView();
    $("dimLine").textContent=(T.mode==="flyg"?"Flygbussarna":nameOf(T))+" · "+tr("Mot ")+dest(T);
    $("dimNow").textContent = V.kind==="look" ? lookTitle(T.looks[V.i])||lookLbl(T.looks[V.i]) : V.kind==="stop" && T.stops[V.i] ? T.stops[V.i].name : "";
    const la=$("lookArrow"), dl=$("dimLook"); dl.textContent="";
    if(!la.hidden){ const ar=document.createElement("span"); ar.className="dim-ar"; ar.textContent="↑"; ar.style.transform=$("laSvg").style.transform||"";
      dl.append(ar," "+$("laText").textContent); }
    const nx=T.stops.find(st=>st.s>S.s+30);
    $("dimNext").textContent = nx ? tr("Nästa: ")+nx.name : "";
  }
  ["pointerdown","keydown","wheel","touchstart"].forEach(ev=>document.addEventListener(ev,()=>{ if(SAVE.dark && ev!=="pointerdown" && ev!=="keydown") return; dimArm(); },{passive:true}));
  $("dim").addEventListener("click",e=>{ e.stopPropagation(); dimOff(); dimArm(); });
  $("dim").addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); dimOff(); dimArm(); } });
  // systemet släpper wake lock när sidan göms; ta tillbaka det när den syns igen
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible" && S.gpsOn){
    try{ navigator.wakeLock && navigator.wakeLock.request("screen").then(l=>{ wakeLock=l; }).catch(()=>{}); }catch(e){} } });

  let toastT=null;
  function toast(text){ const t=$("toast"); t.textContent=text; t.hidden=false; t.classList.remove("show"); void t.offsetWidth; t.classList.add("show");
    clearTimeout(toastT); toastT=setTimeout(()=>{ t.hidden=true; },4500); }

  // ---- Stämpelhäfte --------------------------------------------------------------
  // En stämpel per linje (båda riktningarna) när man åkt minst tre hållplatser med GPS.
  // Hela linjen, från första till sista hållplatsen, ger guldstämpel. Allt sparas bara i telefonen.
  const STAMP_KEY="hp_stamps";
  function stampLoad(){ try{ const j=JSON.parse(localStorage.getItem(STAMP_KEY)||"null"); if(j && j.v===1 && j.lines) return j; }catch(e){} return {v:1, lines:{}, looks:{}, km:0, stops:0}; }
  function stampSave(){ try{ localStorage.setItem(STAMP_KEY,JSON.stringify(STAMPS)); }catch(e){} }
  let STAMPS=stampLoad();
  const RIDE={id:null};
  const today=()=>new Date().toISOString().slice(0,10);
  function stampTick(){
    if(!T || !S.gpsSeen) return;
    if(RIDE.id!==T.id){ Object.assign(RIDE,{id:T.id, firstS:S.s, lastS:S.s, seen:new Set(), counted:false, gold:false}); }
    let dirty=false;
    const ds=S.s-RIDE.lastS; if(ds>0 && ds<30000){ STAMPS.km=(STAMPS.km||0)+ds/1000; dirty=true; } RIDE.lastS=Math.max(RIDE.lastS,S.s);
    const walk=T.mode==="walk";
    T.stops.forEach((st,i)=>{ if(st.s>=RIDE.firstS-40 && st.s<=S.s+25 && !RIDE.seen.has(i)){ RIDE.seen.add(i); if(walk) STAMPS.pts=(STAMPS.pts||0)+1; else STAMPS.stops=(STAMPS.stops||0)+1; dirty=true; } });
    const rStep=RND && (ROUNDS.find(x=>x.id===RND.id)||{steps:[]}).steps[RND.i], inRound=T.round || (rStep && rStep.tour===T.id);
    const need = T.mode==="train" || inRound ? Math.min(2, T.stops.length) : Math.min(walk?2:3, T.stops.length);
    const e=byId[T.id]||T, g=T.group;
    if(!RIDE.counted && RIDE.seen.size>=need){
      RIDE.counted=true; dirty=true; stampRoundStep();
      if(T.round){ stampSave(); return; }      // rundans gångdelar räknas till rundans stämpel
      const old=STAMPS.lines[g];
      STAMPS.lines[g]=Object.assign(old||{first:today()},{city:T.city, mode:T.mode, line:T.line, badge:badgeOf(e), label:e.label||"", label_en:e.title_en||"", color:T.color, n:(old?old.n:0)+1, last:today()});
      if(!old){ toast(tr("Ny stämpel: ")+stampName(STAMPS.lines[g])); try{ navigator.vibrate && navigator.vibrate([60,40,60]); }catch(e){} }
    }
    const last=T.stops.length-1;
    if(T.round) return;
    if(RIDE.counted && !RIDE.gold && RIDE.seen.has(0) && RIDE.seen.has(last)){
      RIDE.gold=true; dirty=true;
      if(!STAMPS.lines[g].full){ STAMPS.lines[g].full=today(); toast(tr("Guldstämpel! Du har åkt hela ")+stampName(STAMPS.lines[g])+"."); }
    }
    if(dirty) stampSave();
  }
  // rundor: en stämpel när första steget är gjort, guld när alla steg är gjorda
  function stampRoundStep(){
    const r=RND && ROUNDS.find(x=>x.id===RND.id), st=r && r.steps[RND.i];
    if(!st || !(st.tour===T.id || st.wid===T.id)) return;
    STAMPS.rounds=STAMPS.rounds||{};
    const old=STAMPS.rounds[r.id], x=STAMPS.rounds[r.id]=Object.assign(old||{first:today(),done:[]},{city:r.city,type:r.type,title:r.title,title_en:r.title_en||"",n:r.steps.length,last:today()});
    if(!x.done.includes(RND.i)) x.done.push(RND.i);
    if(!old) toast(tr("Ny stämpel: ")+rf(r,"title"));
    if(!x.full && x.done.length>=r.steps.length){ x.full=today(); toast(tr("Guldstämpel! Du har gjort hela rundan ")+rf(r,"title")+"."); }
  }
  function stampLook(L){
    if(S.mode!=="gps" || !S.gpsSeen || !L) return;
    const k=T.group+"|"+(L.title||L.id);
    if(!STAMPS.looks[k]){ STAMPS.looks[k]=today(); stampSave(); }
  }
  function stampName(x){
    if(x.mode==="walk") return LANG==="en"&&x.label_en?x.label_en:(x.label||tr("Promenad"));
    if(x.mode==="flyg") return "Flygbussarna "+(x.label||"");
    if(x.mode==="train") return tr("Västra stambanan");
    return (MODE_LABEL[x.mode]||"")+" "+x.line;
  }
  const CITY_EN={"Göteborg":"Gothenburg","Stockholm":"Stockholm"};
  const cityL=c=>LANG==="en"?(CITY_EN[c]||c):c;
  const COLL_SV={tram:"Spårvagnar",boat:"Båtar",flyg:"Flygbussarna",train:"Tåg",bus:"Bussar",walk:"Promenader"};
  function buildStamps(){
    STAMPS=stampLoad();
    const L=Object.entries(STAMPS.lines).filter(([g])=>!g.startsWith("round-")), RS=Object.entries(STAMPS.rounds||{});
    const nRide=L.filter(([,x])=>x.mode!=="walk").length, nWalk=L.length-nRide;
    const nL=L.length+RS.length, nGold=L.filter(([,x])=>x.full).length+RS.filter(([,x])=>x.full).length;
    $("stampSum").textContent = nL ? nL+" "+(nL===1?tr("stämpel"):tr("stämplar"))+(nGold?" · "+nGold+" "+tr("guld"):"") : tr("Samla stämplar för linjer, promenader och rundor");
    $("stampEmpty").hidden=nL>0; $("stampShareRow").hidden=!nL;
    const st=$("stampStats"); st.textContent="";
    if(nL){
      [[nRide,tr(nRide===1?"linje":"linjer")],[nWalk,tr(nWalk===1?"promenad":"promenader")],[RS.length,tr(RS.length===1?"runda":"rundor")],[Math.round(STAMPS.km||0),"km"]].forEach(([n,l])=>{
        const d=document.createElement("div"); const b=document.createElement("b"); b.textContent=n; const sm=document.createElement("small"); sm.textContent=l; d.append(b,sm); st.appendChild(d); });
    }
    // samlingar: färdmedel per stad (bussar visas som antal, det finns för många för en lista)
    const coll=$("stampColl"); coll.textContent="";
    const all={}; DATA.tours.filter(e=>!e.round).forEach(e=>{ const key=(e.mode==="train"||e.mode==="flyg")?e.mode:e.city+"|"+e.mode; (all[key]=all[key]||new Set()).add(e.group); });
    const have={}; L.forEach(([g,x])=>{ const key=(x.mode==="train"||x.mode==="flyg")?x.mode:x.city+"|"+x.mode; (have[key]=have[key]||new Set()).add(g); });
    Object.keys(all).sort((a,b)=>(have[b]?1:0)-(have[a]?1:0) || a.localeCompare(b)).forEach(key=>{
      const [c,m]=key.includes("|")?key.split("|"):["",key];
      if(!have[key] || !all[key]) return;   // bara samlingar man har påbörjat
      const tot=all[key].size, got=have[key]?have[key].size:0;
      const row=document.createElement("div"); row.className="coll";
      const name=document.createElement("span"); name.textContent=tr(COLL_SV[m]||m)+(c?" "+tr("i")+" "+cityL(c):"");
      const num=document.createElement("small");
      if(m==="train"){ const x=STAMPS.lines["train-vsb"]; if(x&&x.full) label(num,"star",tr("hela sträckan")); else num.textContent = x ? tr("en bit") : "0/1"; }
      else num.textContent = m==="bus" ? got+" "+(got===1?tr("linje"):tr("linjer")) : got+"/"+tot;
      const tx=STAMPS.lines["train-vsb"], pct = m==="train" ? (tx&&tx.full?100:tx?35:0) : Math.round(got/tot*100);
      const bar=document.createElement("i"); bar.style.setProperty("--p", pct+"%");
      row.append(name,num); if(m!=="bus") row.appendChild(bar); coll.appendChild(row);
    });
    // rundor per stad
    [...new Set(RS.map(([,x])=>x.city))].forEach(c=>{
      const tot=ROUNDS.filter(r=>r.city===c).length||RS.length, got=RS.filter(([,x])=>x.city===c).length;
      const row=document.createElement("div"); row.className="coll";
      const name=document.createElement("span"); name.textContent=tr("Rundor")+" "+tr("i")+" "+cityL(c);
      const num=document.createElement("small"); num.textContent=got+"/"+tot;
      const bar=document.createElement("i"); bar.style.setProperty("--p", Math.round(got/tot*100)+"%");
      row.append(name,num,bar); coll.appendChild(row);
    });
    const grid=$("stampGrid"); grid.textContent="";
    RS.sort((a,b)=>(b[1].last||"").localeCompare(a[1].last||"")).forEach(([id,x])=>{
      const d=document.createElement("div"); d.className="stamp round"+(x.full?" gold":"");
      let h=0; for(const ch of id) h=(h*31+ch.charCodeAt(0))|0; d.style.setProperty("--rot",((h%13)-6)+"deg");
      const ring=document.createElement("span"); ring.className="ring"; ring.appendChild(icoEl("pin"));
      const nm=LANG==="en"&&x.title_en?x.title_en:x.title;
      const cap_=document.createElement("small"); cap_.textContent=nm;
      const dt=document.createElement("small"); dt.className="when"; label(dt,x.full?"star":null,(x.full?"":x.done.length+"/"+x.n+" "+tr("steg")+" · ")+(x.first||""));
      d.title=nm; d.append(ring,cap_,dt); grid.appendChild(d);
    });
    L.sort((a,b)=>(b[1].last||"").localeCompare(a[1].last||"")).forEach(([g,x])=>{
      const d=document.createElement("div"); d.className="stamp"+(x.full?" gold":"");
      let h=0; for(const ch of g) h=(h*31+ch.charCodeAt(0))|0; d.style.setProperty("--rot",((h%13)-6)+"deg");
      const ring=document.createElement("span"); ring.className="ring"; putBadge(ring,x.badge||x.line);
      if(x.color) ring.style.setProperty("--c", x.color[0].toLowerCase()==="#ffffff"?x.color[1]:x.color[0]);
      const cap_=document.createElement("small"); cap_.textContent=(x.mode==="flyg"?(x.label||"Flygbussarna"):stampName(x));
      const dt=document.createElement("small"); dt.className="when"; label(dt,x.full?"star":null,(x.n>1?x.n+"× · ":"")+(x.first||""));
      d.title=stampName(x); d.append(ring,cap_,dt); grid.appendChild(d);
    });
  }
  $("stampPanel").addEventListener("toggle",()=>{ if($("stampPanel").open && DATA) buildStamps(); });   // utan DATA byggs den när turerna laddats

  // ---- Knappar -------------------------------------------------------------
  function resetRide(){
    stopNarr(); showLook("");
    Object.assign(S,{ s:T.stops[0].s, playing:false, hopped:false, started:false, dwellUntil:0, simTime:0, topic:-1, pendingLook:null, legFrom:null });
    S.played=new Set(); S.looked=new Set(); S.alight=-1; S.alightDone=false; S.cur=null; S.hist=[]; S.shownKey="";
    $("histList").textContent=""; $("histPanel").hidden=true;
    navPrep();
  }
  function jumpTo(i){
    if(!T.stops[i].story) return;
    if(S.mode==="sim"){
      S.hopped=false; S.started=true; S.s=T.stops[i].s; S.simTime=T.stops[i].min*60; S.dwellUntil=S.simTime+T.dwellSec;
      guided.forEach(g=>{ if(T.stops[g].s<=S.s) S.played.add(g); else S.played.delete(g); });
      T.looks.forEach((L,k)=>{ if(L.s<S.s) S.looked.add(k); else S.looked.delete(k); });
    }
    startStory(i); drawPosition(); render();
  }
  playBtn.addEventListener("click",()=>{
    if(voiceAskNeeded()){ voiceAsk(()=>playBtn.click()); return; }
    if(!S.started && S.mode==="sim" && !S.whereAsked){ whereAsk(); return; }
    navUnlock();
    if(S.mode==="gps"){ if(S.gpsOn){ stopGps(); } else startGps(); return; }
    const last=guided[guided.length-1];
    if(S.started && S.s>=T.stops[last].s-10 && !S.playing){ resetRide(); }
    if(!S.started){ markStarted(); hit("start",T.id); rideT0=Date.now(); rideOf=T.id; S.started=true; S.playing=true;
      const first = S.legFrom!=null ? (guided.find(g=>g>=S.legFrom && !S.played.has(g)) ?? guided[0]) : guided[0];
      if(S.legFrom==null) S.dwellUntil=T.dwellSec;
      startStory(first); drawPosition(); render(); return; }
    S.playing=!S.playing; if(!S.playing) stopNarr();
    render();
  });
  hopBtn.addEventListener("click",()=>{
    if(!S.hopped) setTimeout(maybeAskRating,1500);
    if(!S.hopped){
      // kliv av vid nästa guidade hållplats (eller den du står vid)
      let i = guided.find(g=>T.stops[g].s>=S.s-25); if(i===undefined) i=guided[guided.length-1];
      if(S.mode==="sim"){ S.s=T.stops[i].s; S.simTime=T.stops[i].min*60; S.playing=false; }
      S.played.add(i); S.topic=i; S.cur={kind:"stop",i,t:Date.now()}; S.hopped=true; showLook(""); S.alight=-1; alightClear();
      const hopA=LANG==="en"?null:T.stops[i].hopAudio; play("hop",i,hopA,2500);
      showDepartures(i);
      if(!hopA) gpsMsg(tr("Du har klivit av vid ")+T.stops[i].name+tr(". Nästa ")+(T.mode==="flyg"?tr("flygbuss"):vL(T.vehicle)+tr(" på linje ")+T.line)+tr(" kommer om några minuter. Tryck på Hoppa på igen när du vill fortsätta."));
      drawPosition(); render();
    }else{
      S.hopped=false; stopNarr(); $("deps").hidden=true; if(S.mode==="sim") gpsMsg("");
      if(S.mode==="sim"){ S.playing=true; S.dwellUntil=S.simTime+5; }
      else{ // i GPS-läge: hoppa över det vi passerat medan vi var avstigna
        guided.forEach(i=>{ if(T.stops[i].s < S.s-30) S.played.add(i); });
        T.looks.forEach((L,k)=>{ if(L.s < S.s - L.r) S.looked.add(k); });
      }
      render();
    }
  });
  listenBtn.addEventListener("click",()=>{
    const V=curView(), v=S.voice; S.voice="guide";
    if(v==="off") hit("listen_again",T.id);
    { const D=V.kind==="stop"?V.i:(S.topic>=0?S.topic:guided[0]); const so=storyOf(T.stops[D]); play("story",D,so.audio,readMs(so.text)); S.cur={kind:"stop",i:D,t:Date.now()}; S.shownKey=""; render(); setTimeout(()=>capStart(D),0); }
    S.voice=v; });
  stopAudioBtn.addEventListener("click",()=>{
    const n=S.narr; if(n && n.audio && !n.done){ const pr=player.duration>0?player.currentTime/player.duration:0; if(pr<0.8) hit("audio_cut",T.id); }
    stopNarr(); });
  $("depBtn").addEventListener("click",()=>{ const D=S.topic>=0?S.topic:guided[0]; showDepartures(D); });
  $("speed").addEventListener("change",e=>{ S.speed=Number(e.target.value)||10; });
  $("voice").addEventListener("change",e=>{
    const v=e.target.value; voicePrefSet(v);
    if(T && S.started && v!==S.voice) hit(v==="off"?"voice_off":"voice_on",T.id);
    if(!T) return;
    S.voice=(T.guide||T.tts||(LANG==="en"&&T.stops.some(st=>st.audio_en))) ? v : "off"; stopNarr(); render(); });
  // ---- Lyssna eller läsa: frågas första gången man startar en tur med röst, och mäts (anonymt) ----
  function voicePref(){ try{ const v=localStorage.getItem("hp_voice"); return v==="guide"||v==="off" ? v : null; }catch(e){ return null; } }
  function voicePrefSet(v){ try{ localStorage.setItem("hp_voice",v); }catch(e){} }
  function voiceAskNeeded(){ return !S.started && !$("voice").disabled && !voicePref(); }
  function voiceAsk(then){
    const d=$("voiceAsk");
    const pick=v=>{ voicePrefSet(v); $("voice").value=v; S.voice=v; hit(v==="off"?"voice_read":"voice_listen",T.id); d.close(); then(); };
    $("vaListen").onclick=()=>pick("guide"); $("vaRead").onclick=()=>pick("off");
    d.showModal();
  }
  // Första Starta: på plats (GPS) eller simulering. Utan frågan körde nya användare en låtsasresa utan att förstå det.
  function markStarted(){ try{ localStorage.setItem("hp_started","1"); }catch(e){} const h=$("homeIntro"); if(h) h.hidden=true; }
  function whereAsk(){
    const d=$("whereAsk");
    $("waGps").onclick=()=>{ d.close(); S.whereAsked=true; hit("where_gps",T.id);
      if(T.mode==="walk") $("navStart").click(); else { setMode("gps"); startGps(); } };
    $("waSim").onclick=()=>{ d.close(); S.whereAsked=true; hit("where_sim",T.id); playBtn.click(); };
    d.showModal();
  }
  function setMode(m){
    if(m===S.mode) return;
    if(S.mode==="gps") stopGps();
    S.mode=m; resetRide();
    $("modeSim").setAttribute("aria-pressed",m==="sim"); $("modeGps").setAttribute("aria-pressed",m==="gps");
    $("speedGroup").hidden = m==="gps";
    if(m==="gps"){ S.speed=1; gpsMsg(tr("Tryck på Starta med GPS när du är vid en hållplats längs linjen.")); }
    else{ S.speed=Number($("speed").value)||10; gpsMsg(""); }
    drawPosition(); render();
  }
  $("modeSim").addEventListener("click",()=>{ S.whereAsked=true; setMode("sim"); });
  $("modeGps").addEventListener("click",()=>{ S.whereAsked=true; setMode("gps"); });

  function offlineFail(msg){
    const d=$("loadFail"), box=$("loadFailSaved"); $("loadFailText").textContent=msg; box.textContent="";
    offList().filter(k=>byId[k] && (!T || k!==T.id)).slice(0,8).forEach(k=>{
      const b=document.createElement("button"); b.type="button"; b.className="btn";
      b.textContent=nameOf(byId[k])+(byId[k].mode==="walk"?"":tr(" mot ")+dest(byId[k]));
      b.onclick=()=>{ d.close(); location.hash=k; }; box.appendChild(b); });
    box.hidden=!box.children.length; d.showModal();
  }
  let loadSeq=0;
  async function loadTour(key){
    const tok=++loadSeq;
    lsEnd();
    if(!byId[key]) key=DEFAULT_TOUR in byId ? DEFAULT_TOUR : DATA.tours[0].id;
    if(S.gpsOn) stopGps();
    S.whereAsked=false;
    try{ await fetchTour(key); }catch(e){
      if(tok!==loadSeq) return;
      // turen gick inte att hämta (oftast utan nät): stanna den gamla turen och säg tydligt varför, i stället för att visa den gamla som om den vore den nya
      const off=!navigator.onLine;
      if(T){ stopNarr(); S.playing=false; try{ history.replaceState(null,"","#"+T.id); }catch(_){} render(); }
      offlineFail(off ? tr("Du är utan nät, och den här turen är inte sparad offline. Anslut till nätet, eller välj en tur du har sparat.") : tr("Kunde inte ladda turen. Kontrollera nätet och försök igen."));
      return; }
    if(tok!==loadSeq) return;   // en senare tur har valts medan den här laddades
    prepTour(key);
    pick.city=T.city; pick.mode=T.mode; buildTabs();
    buildDirs();
    paintNum($("signNum"),T.color);
    $("cityName").textContent=LANG==="en"&&T.city==="Göteborg"?"Gothenburg":T.city;
    putBadge($("signNum"),badgeOf(T));
    $("signTitle").textContent=T.mode==="walk" ? nameOf(T) : nameOf(T)+(T.label?" · "+T.label:(T.tab?" · "+tabL(T.tab):""));
    if(T.mode==="walk"){
      label($("signText"),T.season==="jul"?"tree":T.ghost?"ghost":"walk",(T.season==="jul"?tr("Julvandring"):T.ghost?tr("Spökvandring"):(T.km||0)<0.5?tr("Kort promenad"):isLoop(T)?tr("Runda"):tr("Promenad"))+" · "+walkMeta(T));
      $("signMeta").textContent=(isLoop(T) ? tr("Start och mål: ")+T.from : tr("Start: ")+T.from+" · "+tr("Mål: ")+T.to)
        +((LANG==="en"?T.best_time_en:T.best_time)?" · "+(LANG==="en"?T.best_time_en:T.best_time):"");
    } else {
    $("signText").textContent=tr("Mot ")+dest(T);
    $("signMeta").textContent=tr("från ")+T.from+" · "+tr("ca ")+T.total+" min";
    }
    $("swapBtn").hidden=!otherDirection();
    { const o=otherDirection(); $("swapBtn").setAttribute("aria-label", o ? tr("Byt riktning, till ")+tr("mot ")+dest(byId[o]) : tr("Byt riktning")); }
    const hasVoice = LANG==="en" ? T.stops.some(st=>st.audio_en) : !!(T.guide||T.tts);
    $("guideOpt").textContent= LANG==="en" ? (hasVoice ? "Computer voice (English)" : "No English voice yet") : (T.guide ? tr("Guiden ")+T.guide : (T.tts ? tr("Datorröst (")+T.tts+")" : tr("Ingen röst än")));
    $("voice").disabled=!hasVoice;
    const saved=voicePref();
    if(hasVoice && saved) $("voice").value=saved;
    S.voice = hasVoice ? $("voice").value : "off";
    svg.setAttribute("aria-label",tr("Karta över ")+nameOf(T).toLowerCase()+tr(" från ")+T.from+tr(" mot ")+dest(T));
    $("source").textContent=tr("Linjedragning och hållplatser: © OpenStreetMaps bidragsgivare (ODbL), ")+T.source+tr(". Kontrollera mot ")+T.operator+tr(" före lansering.");
    list.textContent="";
    guided.forEach(i=>{
      const st=T.stops[i];
      const li=document.createElement("li"); li.tabIndex=0; li.dataset.i=i;
      const t=document.createElement("span"); t.className="t"; t.textContent=Math.round(st.min)+" min";
      const d=document.createElement("span"); d.className="dot";
      const n=document.createElement("span"); n.className="nm"; n.textContent=st.name;
      const g=document.createElement("span"); g.className="tag"; g.textContent=st.tips.length? st.tips.length+tr(" tips") : "";
      const bell=document.createElement("button"); bell.type="button"; bell.className="bell"; bell.appendChild(icoEl("bell"));
      bell.setAttribute("aria-label",tr("Säg till före ")+st.name);
      bell.addEventListener("click",e=>{ e.stopPropagation(); setAlight(i); });
      if(T.mode==="walk") li.append(t,d,n,g); else li.append(t,d,n,g,bell);
      li.addEventListener("click",()=>jumpTo(i));
      li.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); jumpTo(i);} });
      list.appendChild(li);
    });
    drawMap(); resetRide(); drawPosition(); render();
    S.tripShown=false; $("trip").hidden=true; $("deps").hidden=true;
    $("depBtn").hidden=T.mode==="walk" || (T.mode!=="train" && T.mode!=="flyg" && (!usesVT() || apiOk===false));
    loadAlerts(); offLabel(); loadUgc(T.city); loadStories(T.city); loadEvents(T.city); hit("open",T.id); bingoShow();
    if(T.mode==="train"){ if(!TRAIN_TYPES) fetch("data/train_types.json").then(r=>r.ok?r.json():[]).then(j=>{ TRAIN_TYPES=j; renderMyTrain(); }).catch(()=>{ TRAIN_TYPES=[]; }); loadMyTrain(); trackTrain(); } else renderMyTrain();
    dirHist=[];
    if(pendingGps){ pendingGps=false; setMode("gps"); startGps(); if(pendingDirMsg){ const m=pendingDirMsg; pendingDirMsg=""; dirNote=m; dirNoteUntil=Date.now()+30000; gpsMsg(dirNote); } }
    applyLeg(); applyTo(); updateRoundBar();
  }

  // ---- Dela turen (länk och QR-kod) ---------------------------------------------------
  function loadScript(src){ return new Promise((res,rej)=>{ const sc=document.createElement("script"); sc.src=src; sc.onload=res; sc.onerror=rej; document.head.appendChild(sc); }); }
  $("shareBtn").addEventListener("click",async()=>{
    // vanliga turer har en egen delningssida (public/t/<id>.html) med bild och förhandsvisning
    const url=T.round?location.origin+location.pathname+"#"+T.id:location.origin+"/t/"+T.id;
    const title=tr("Hoppa på: ")+nameOf(T)+tr(" mot ")+dest(T);
    $("shareText").textContent=title+tr(" – en guidad tur med ")+guided.length+tr(" berättelser.");
    $("shareUrl").value=url;
    $("shareNative").hidden=!navigator.share;
    $("shareNative").onclick=()=>navigator.share({title,text:title,url}).catch(()=>{});
    $("shareCopy").onclick=()=>{ (navigator.clipboard?navigator.clipboard.writeText(url):Promise.reject()).then(()=>{ label($("shareCopy"),"check",tr("Kopierad")); }).catch(()=>{ $("shareUrl").select(); document.execCommand&&document.execCommand("copy"); label($("shareCopy"),"check",tr("Kopierad")); }); };
    $("shareCopy").textContent=tr("Kopiera länk");
    const box=$("qrBox"); box.textContent=""; box.hidden=false;
    $("share").showModal(); hit("share",T.id);
    try{
      if(!window.qrcode) await loadScript("vendor/qrcode.js");
      const q=qrcode(0,"M"); q.addData(url); q.make(); box.innerHTML=q.createSvgTag({cellSize:4,margin:2,scalable:true});
    }catch(e){ box.hidden=true; }
  });

  // ---- Spara turen för resor utan nät --------------------------------------------------
  // Turdata, ljud och bilder läggs i en egen cache som service workern läser från när nätet saknas.
  const OFF="hoppa-pa-offline";
  const offList=()=>{ try{ return JSON.parse(localStorage.getItem("hp_offline")||"[]"); }catch(e){ return []; } };
  const offSave=l=>{ try{ localStorage.setItem("hp_offline",JSON.stringify(l)); }catch(e){} };
  function offLabel(){ const b=$("dlBtn"); if(!("caches" in window)){ b.hidden=true; return; } b.disabled=false; offList().includes(T.id) ? label(b,"check",tr("Sparad offline")) : label(b,"download",tr("Spara offline")); }
  $("dlBtn").addEventListener("click",async()=>{
    const b=$("dlBtn"), id=T.id, t=T;
    if(offList().includes(id)){ label(b,"check",tr("Sparad offline – fungerar utan nät")); return; }
    const urls=new Set(["./","index.html","data/index.json","data/tours/"+encodeURIComponent(id)+".json"]);
    const ext=new Set();
    // ljud för båda språken och barnläget, så att det går att byta även utan nät
    t.stops.forEach(st=>{ [st.audio,st.audio_en,st.kids&&st.kids.audio,st.hopAudio].forEach(a=>a&&urls.add(a)); (st.images||[]).forEach(im=>im.src && ext.add(im.src)); });
    t.looks.forEach(x=>{ [x.audio,x.audio_en,x.kids&&x.kids.audio].forEach(a=>a&&urls.add(a)); });
    const all=[...urls].map(u=>[u,false]).concat([...ext].map(u=>[u,true]));
    let n=0, fail=0; b.disabled=true;
    try{
      const c=await caches.open(OFF);
      const q=[...all];
      const worker=async()=>{ while(q.length){ const [u,x]=q.shift();
        try{
          // bilder hämtas med CORS (Wikimedia tillåter det) så att de inte tar onödigt mycket lagring
          let r = x ? await fetch(u,{mode:"cors"}).catch(()=>fetch(u,{mode:"no-cors"})) : await fetch(u);
          if(r.ok || r.type==="opaque") await c.put(u,r); else fail++;
        }catch(e){ fail++; }
        n++; b.textContent=tr("Sparar… ")+Math.round(n/all.length*100)+" %"; } };
      await Promise.all([worker(),worker(),worker(),worker()]);
      const l=offList(); if(!l.includes(id)) l.push(id); offSave(l); hit("offline",id);
      b.disabled=false; label(b,"check", fail ? tr("Sparad offline – ")+fail+tr(" bilder kunde inte hämtas") : tr("Sparad offline"));
      try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
    }catch(e){ b.disabled=false; b.textContent=tr("Kunde inte spara – försök igen"); }
  });

  // ---- Statistik (anonyma räknare per dag) och resenärernas bidrag ----------------------
  let ugcOk=null; const ugcTips={};
  function hit(ev,tour){ if(ugcOk===false) return; try{ fetch("/api/hit",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({ev,tour:tour||""})}).then(r=>{ if(r.status===503||!(r.headers.get("content-type")||"").includes("json")) ugcOk=false; }).catch(()=>{}); }catch(e){} }
  async function loadUgc(city){
    if(ugcOk===false || ugcTips[city]) return;
    try{
      const r=await fetch("/api/ugc?city="+encodeURIComponent(city));
      if(!r.ok || !(r.headers.get("content-type")||"").includes("json")){ ugcOk=false; $("fbBtn").hidden=true; $("betaReport").hidden=true; return; }
      ugcOk=true; ugcTips[city]=await r.json(); $("fbBtn").hidden=false;
      const ul=$("tipList"); ul.dataset.k=""; if(T) render();
    }catch(e){}
  }
  // ---- Händer i närheten: evenemang från Visit Stockholm och Visit Sweden (tools/events_build.py) ----
  const EVENTS={};
  async function loadEvents(city){
    const slug=city==="Göteborg"?"goteborg":city==="Stockholm"?"stockholm":null;
    if(!slug || EVENTS[city]) return;
    EVENTS[city]="…";
    try{ const r=await fetch("/data/events-"+slug+".json"); if(!r.ok) throw 0; EVENTS[city]=await r.json(); }
    catch(e){ EVENTS[city]=null; return; }
    if(T && T.city===city){ $("tipList").dataset.k=""; render(); }
  }
  const MON_SV=["jan","feb","mar","apr","maj","jun","jul","aug","sep","okt","nov","dec"], MON_EN=["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const DOW_SV=["sön","mån","tis","ons","tor","fre","lör"], DOW_EN=["Sun","Mon","Tue","Wed","Thu","Fri","Sat"];
  function dayLabel(iso){ const d=new Date(iso+"T12:00:00"); return LANG==="en" ? DOW_EN[d.getDay()]+" "+d.getDate()+" "+MON_EN[d.getMonth()] : DOW_SV[d.getDay()]+" "+d.getDate()+" "+MON_SV[d.getMonth()]; }
  function eventsFor(st){
    const box=$("evBox"), list=$("evList"), E=EVENTS[T.city];
    list.textContent=""; box.hidden=true;
    if(!E || !E.events || !st) return;
    const now=new Date(), today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const wk=new Date(now.getTime()+7*864e5).toISOString().slice(0,10);
    const near=E.events.map(e=>({e, d:distM(st,e,st.lat)})).filter(x=>x.d<=750 && x.e.e>=today && x.e.s<=wk);
    const span=e=>(new Date(e.e)-new Date(e.s))/864e5;
    // i dag först (enstaka dagar före långa utställningar), sedan det som börjar de närmaste dagarna
    near.sort((a,b)=>{ const ta=a.e.s<=today?0:1, tb=b.e.s<=today?0:1; if(ta!==tb) return ta-tb;
      if(!ta){ const rank=e=>e.e===today?0:span(e)<=45?1:2, ra=rank(a.e), rb=rank(b.e); if(ra!==rb) return ra-rb; return a.d-b.d; }
      return a.e.s.localeCompare(b.e.s) || a.d-b.d; });
    near.slice(0,3).forEach(({e,d})=>{
      const li=document.createElement("li"), a=document.createElement(e.u?"a":"div");
      if(e.u){ a.href=e.u; a.target="_blank"; a.rel="noopener"; }
      const t=document.createElement("b"); t.textContent=LANG==="en"?(e.t_en||e.t):e.t;
      let when;
      if(e.s<=today && e.e===today) when=tr("I dag")+(e.h?" "+e.h:"");
      else if(e.s<=today) when=tr("Pågår till ")+dayLabel(e.e).replace(/^\S+ /,"");
      else when=dayLabel(e.s)+(e.h?" "+e.h:"");
      const w=document.createElement("span"); w.className="when"; w.textContent=when;
      const m=document.createElement("small"); label(m,"walk",[Math.max(1,Math.round(d*1.3/80))+" min", e.v].filter(Boolean).join(" · "));
      a.append(t,w,m); li.appendChild(a); list.appendChild(li);
    });
    if(list.children.length){ box.hidden=false; $("evSrc").textContent=tr("Källa: ")+E.source; }
  }
  // ---- Lokala berättare: godkända berättelser visas under "Läs mer" med berättarens namn ----
  const stories={};
  async function loadStories(city){
    if(ugcOk===false || stories[city]) return;
    stories[city]={};
    try{ const r=await fetch("/api/stories?city="+encodeURIComponent(city));
      if(!r.ok || !(r.headers.get("content-type")||"").includes("json")) return;
      stories[city]=await r.json(); if(T && T.city===city){ $("morePanel").dataset.k=""; render(); } }catch(e){}
  }
  const localOf=st=>((stories[T.city]||{})[st.name]||[]);
  function fbLocalToggle(){ const on=$("fbKind").value==="lokal"; $("fbLocal").hidden=!on; $("fbLocal2").hidden=!on; $("fbNote").hidden=on; $("fbCtxNote").hidden=on;
    $("fbText").rows = on ? 9 : 5;
    $("fbTextL").textContent = on ? tr("Berättelsen") : tr("Ditt meddelande"); }
  $("fbKind").addEventListener("change",fbLocalToggle);
  let fbStop=null;
  // Felrapportens sammanhang: vad guiden berättade/visade senast, ungefär var man var och hur appen användes.
  // Positionen avrundas till cirka 100 meter och skickas bara med rapporter som resenären själv skickar.
  function fbCtx(view,ep){
    const now=Date.now(), r3=x=>Math.round(x*1000)/1000;
    if(view!=="tour"){
      const c={v:"", view, lang:LANG};
      c.v=((([...document.scripts].map(x=>x.src).find(x=>/main\.\w+\.js/.test(x))||"").match(/main\.(\w+)\.js/))||[])[1]||"";
      if(view==="explore"){
        if(ep) c.recent=[{k:"explore",id:ep[3]?ep[3]+"#"+ep[4]:"",title:ep[0],ago:EXP.playing===expKey(ep)?0:undefined}];
        if(EXP.pos){ c.lat=r3(EXP.pos.lat); c.lon=r3(EXP.pos.lon); if(EXP.acc!=null) c.acc=Math.round(EXP.acc); if(EXP.posAt) c.fixAgo=Math.round((now-EXP.posAt)/1000); }
      }
      return c;
    }
    const ver=((([...document.scripts].map(x=>x.src).find(x=>/main\.\w+\.js/.test(x))||"").match(/main\.(\w+)\.js/))||[])[1]||"";
    const recent=(S.hist||[]).slice(0,3).map(h=>{
      const o={k:h.kind, title:h.title, ago:Math.round((now-(h.t||now))/1000)};
      if(h.kind==="look"){ const L=T.looks[h.i]; if(L){ o.id=L.id||("look"+h.i); o.text=(h.text||"").slice(0,300); } }
      else o.text=(h.text||"").slice(0,160);
      return o; });
    const c={v:ver, view:"tour", mode:S.mode, lang:LANG, recent, s:Math.round(S.s||0)};
    if(T.mode!=="walk") c.seat=seat();
    try{ c.compass=!!compassOn(); }catch(e){}
    if(S.mode==="gps" && S.gps){ c.lat=r3(S.gps.lat); c.lon=r3(S.gps.lon);
      const f=S.fix||{}; if(f.acc!=null) c.acc=Math.round(f.acc);
      if(f.head!=null && !isNaN(f.head)) c.head=Math.round(f.head);
      if(f.spd!=null && !isNaN(f.spd)) c.kmh=Math.round(f.spd*3.6);
      if(f.t) c.fixAgo=Math.round((now-f.t)/1000); }
    return c;
  }
  // "Rapportera fel" öppnar dialogen direkt som felrapport, utan listan med alla sorters tips
  // var rapporten skickas från: en tur, Utforska eller startsidan
  const fbView=()=>document.body.dataset.view==="tour" && T ? "tour" : document.body.dataset.view==="explore" ? "explore" : "home";
  function fbOpen(kind){
    const v=fbView(); if(v!=="tour") kind="fel";
    const st=v==="tour" ? T.stops[S.curD] : null; fbStop=st;
    const err=kind==="fel";
    if(err) $("fbKind").value="fel"; else if($("fbKind").dataset.err) $("fbKind").value="tips";
    $("fbKind").dataset.err=err?"1":"";
    $("fbKind").closest("label").hidden=err;
    $("fbH").textContent=err ? tr("Rapportera fel") : tr("Tipsa eller rapportera");
    const ep=v==="explore" && $("expNow") && !$("expNow").hidden ? $("expNow")._p : null;
    $("fbWhere").textContent= v==="tour" ? (st?st.name+" · ":"")+nameOf(T)+tr(" mot ")+dest(T)
      : v==="explore" ? tr("Utforska fritt")+(ep?" · "+ep[0]:"") : tr("Startsidan")+" · "+(savedCity()||"");
    $("fbMsg").textContent=""; $("fbSend").disabled=false; fbLocalToggle();
    if(err) $("fbTextL").textContent=tr("Vad är fel? Skriv, prata in eller välj ovan");
    $("fbQuick").hidden=!err; $("fbVoice").hidden=!err || !window.MediaRecorder;
    if(err) $("fbNote").hidden=true;
    $("fbQuick").querySelectorAll(".chip").forEach(b=>b.setAttribute("aria-pressed","false"));
    fbRecClear();
    $("feedback").showModal();
  }
  // Betaknappen: alltid synlig under turen, så att det är lätt att rapportera precis när något blir fel
  $("betaReport").addEventListener("click",()=>{ hit("beta_report",fbView()==="tour"?T.id:fbView()); fbOpen("fel"); });
  // Snabbval fyller i texten (och tar bort den igen vid nytt tryck)
  $("fbQuick").addEventListener("click",e=>{ const b=e.target.closest(".chip"); if(!b) return;
    const q=tr(b.dataset.q), ta=$("fbText"), on=b.getAttribute("aria-pressed")!=="true"; b.setAttribute("aria-pressed",String(on));
    const lines=ta.value.split("\n").filter(l=>l.trim() && l.trim()!==q+".");
    if(on) lines.unshift(q+"."); ta.value=lines.join("\n"); });
  // Röstmeddelande: högst två minuter, laddas upp efter att rapporten skickats
  const FB_MAX_S=120; const FBR={rec:null,blob:null,type:"",timer:null};
  const fbMime=()=>{ try{ return ["audio/mp4","audio/webm;codecs=opus","audio/webm","audio/ogg"].find(t=>MediaRecorder.isTypeSupported(t))||""; }catch(e){ return ""; } };
  function fbRecClear(){ if(FBR.rec){ FBR.rec.cancel=true; try{ FBR.rec.r.stop(); }catch(e){} }
    FBR.blob=null; const a=$("fbRecPlay"); if(a.src.startsWith("blob:")) URL.revokeObjectURL(a.src); a.removeAttribute("src");
    $("fbRecGot").hidden=true; $("fbRecT").hidden=true; $("fbRec").classList.remove("on"); $("fbRec").querySelector("span").textContent=tr("Prata in i stället"); }
  $("fbRecDel").addEventListener("click",fbRecClear);
  $("fbRec").addEventListener("click",async()=>{
    if(FBR.rec){ try{ FBR.rec.r.stop(); }catch(e){} return; }
    let stream; try{ stream=await navigator.mediaDevices.getUserMedia({audio:true}); }catch(e){ $("fbMsg").textContent=tr("Tillåt mikrofonen för att kunna prata in."); return; }
    const mime=fbMime(), opt={audioBitsPerSecond:32000}; if(mime) opt.mimeType=mime;
    let r; try{ r=new MediaRecorder(stream,opt); }catch(e){ try{ r=new MediaRecorder(stream); }catch(e2){ stream.getTracks().forEach(t=>t.stop()); $("fbMsg").textContent=tr("Inspelningen kunde inte starta."); return; } }
    const chunks=[], t0=Date.now(); FBR.rec={r,cancel:false}; $("fbMsg").textContent="";
    r.ondataavailable=e=>{ if(e.data && e.data.size) chunks.push(e.data); };
    r.onstop=()=>{ clearInterval(FBR.timer); stream.getTracks().forEach(t=>t.stop()); const cancel=FBR.rec&&FBR.rec.cancel; FBR.rec=null;
      $("fbRec").classList.remove("on"); $("fbRec").querySelector("span").textContent=tr("Spela in igen"); $("fbRecT").hidden=true;
      if(cancel || !chunks.length) return;
      FBR.type=((r.mimeType||mime||"audio/webm").split(";")[0]); FBR.blob=new Blob(chunks,{type:FBR.type});
      $("fbRecPlay").src=URL.createObjectURL(FBR.blob); $("fbRecGot").hidden=false; };
    r.start(1000); $("fbRec").classList.add("on"); $("fbRec").querySelector("span").textContent=tr("Klar – sluta spela in"); $("fbRecT").hidden=false;
    const fmt=x=>Math.floor(x/60)+":"+String(Math.floor(x%60)).padStart(2,"0");
    FBR.timer=setInterval(()=>{ const x=(Date.now()-t0)/1000; $("fbRecT").textContent=fmt(x)+" / "+fmt(FB_MAX_S); if(x>=FB_MAX_S){ try{ r.stop(); }catch(e){} } },250);
  });
  $("fbBtn").addEventListener("click",()=>fbOpen());
  $("fbSend").addEventListener("click",async()=>{
    if(FBR.rec){ $("fbMsg").textContent=tr("Avsluta inspelningen först."); return; }
    const voice=$("fbKind").value==="fel" && FBR.blob;
    let text=$("fbText").value.trim();
    if(voice && text.length<3) text=tr("(Röstmeddelande)");
    if(text.length<3){ $("fbMsg").textContent=tr("Skriv lite mer först."); return; }
    const local=$("fbKind").value==="lokal";
    if(local){
      if(text.length<80){ $("fbMsg").textContent=tr("Berättelsen behöver vara minst 80 tecken."); return; }
      if($("fbTitle").value.trim().length<3 || $("fbBy").value.trim().length<2){ $("fbMsg").textContent=tr("Fyll i rubrik och vem som berättar."); return; }
      if(!$("fbConsent").checked){ $("fbMsg").textContent=tr("Kryssa i rutan om att texten får visas."); return; }
    }
    const v=fbView(), ep=v==="explore" && $("expNow") && !$("expNow").hidden ? $("expNow")._p : null;
    const st=v==="tour" ? (fbStop||T.stops[S.curD]) : null; $("fbSend").disabled=true; $("fbMsg").textContent=tr("Skickar…");
    const city=v==="tour" ? T.city : v==="explore" ? (EXP.city||savedCity()||"") : (savedCity()||"");
    const tourId=v==="tour" ? T.id : v==="explore" ? "utforska" : "startsidan";
    const stopName=st ? st.name : ep ? ep[0] : "";
    try{
      const r=await fetch("/api/feedback",{method:"POST",headers:{"content-type":"application/json"},
        body:JSON.stringify({kind:$("fbKind").value,city,tour:tourId,stop:stopName,text,contact:$("fbContact").value,
          title:$("fbTitle").value, byline:$("fbBy").value, link:$("fbLink").value.trim(), consent:$("fbConsent").checked, lang:LANG,
          ctx:local?undefined:fbCtx(v,ep), audio:voice?{type:FBR.type,bytes:FBR.blob.size}:undefined})});
      const j=await r.json().catch(()=>({}));
      if(!r.ok) throw new Error(j.error||"fel");
      if(voice && j.id && j.t){ $("fbMsg").textContent=tr("Skickar ljudet…");
        const u=await fetch("/api/feedback/audio?id="+j.id+"&t="+encodeURIComponent(j.t),{method:"PUT",headers:{"content-type":FBR.type},body:FBR.blob}).catch(()=>null);
        if(!u || !u.ok) toast(tr("Rapporten kom fram, men inte ljudet. Skriv gärna några ord nästa gång."));
        fbRecClear(); }
      $("fbMsg").textContent=tr("Tack! Vi läser allt som kommer in."); $("fbText").value=""; if(local){ $("fbTitle").value=""; $("fbConsent").checked=false; }
      // tacket syns i dialogen och sedan som en ruta på skärmen när dialogen stängts
      const thanks=$("fbKind").value==="fel" ? tr("Tack för rapporten! Vi kollar felet.") : tr("Tack! Vi läser allt som kommer in.");
      setTimeout(()=>{ $("feedback").close(); toast(thanks); },1200);
    }catch(e){ $("fbSend").disabled=false; $("fbMsg").textContent=tr("Kunde inte skicka just nu (")+e.message+")."; }
  });

  // ---- Språkval, barnläge och engelska för sidans fasta texter ------------------------------
  const STATIC_EN=[
    ["#lhH","text","How Look out works"],
    ["#lhP2","text","Hold the phone in front of you with the top edge pointing the way you are looking. If it lies at an angle in your lap, sits in a pocket or gets turned, the arrow jumps and the app may think you are sitting sideways or backwards."],
    ["#lhP3","text","If you sit backwards, the app swaps left and right in the texts for you."],["#lhOk","text","Got it"],
["#laHelp","aria-label","How does the arrow work?"],
    ["#sdInput","placeholder","Line, stop or place"],["#sdClose","text","Close"],["#searchBtn","aria-label","Search for a line or place"],
    [".hero p","text","A guide that tells you about what you pass – on ordinary trams, buses and boats. Hop off wherever it sounds exciting."],
    ["#detH","text","On board already?"],
    ["#detectPrompt p","text","Ride a little and the app detects which bus, tram or boat you're on."],
    ["#detectBtn","ico","radar|Detect"],
    ["#nearH","text","Near you"],["#nearClose","text","Hide"],
    ["#nearPrompt p","text","See which lines leave from the stops around you right now."],["#nearBtn","ico","pin|Show"],
    ["#featH","text","With a recorded guide"],["#allH","text","All lines"],
    ["#roundH","text","Ready-made routes"],
    ["#stampH","text","My stamp book"],
    ["#evH","text","Happening nearby"],["#waH","text","About the walk"],["#rtH","text","How was the tour?"],["#rtTagsL","text","How would you describe it? (optional)"],["#rtSend","text","Send"],["#rtLater","text","Not now"],["#rtNote","text","Anonymous. Your rating helps others find the best tours."],["#walkH","text","Explore on foot"],["#walkSub","text","Guided walks at your own pace, with stories along the way."],["#swapL","text","Switch direction"],
    ["#tourSetH","text","This tour"],["#modeLbl","text","How should the guide follow you?"],["#guideSetH","text","The guide"],["#appSetH","text","The app"],
    ["#voiceListenL","text","Listen"],["#voiceReadL","text","Read"],["#themeLbl","text","Appearance"],
    ["#themeAuto","text","Match phone"],["#themeLight","text","Light"],["#themeDark","text","Dark"],
    ["#setStampsL","text","My stamp book"],["#setAboutL","text","How the guide works"],
    ["#homeSettings","aria-label","Settings"],["#settingsBtn","aria-label","Settings"],
    ["#vaH","text","How would you like to follow the guide?"],
    ["#lfH","text","The tour couldn't be opened"],
    ["#apH","text","Where are you getting off?"],["#apP","text","I'll let you know and the phone vibrates just before."],["#apCancel","text","Cancel"],
    ["#detectStop","text","Stop detecting"],
    ["#waH","text","Where are you?"],["#dirsSum","text","All directions"],["#waG1","text","I'm there now"],["#waG2","text","The guide follows your location and tells the story as you approach each place."],
    ["#waS1","text","Try it from home"],["#waS2","text","A simulation runs along the route at higher speed, so you can listen wherever you are."],
    ["#vaL1","text","Listen"],["#vaL2","text","I have headphones. The guide talks and you look out of the window."],
    ["#vaR1","text","Read"],["#vaR2","text","No sound. The text appears well before each stop."],
    ["#vaNote","text","You can change this in Settings."],
    ["#fbKind option[value='lokal']","text","Tell the story of this place, under your name"],

    ["#fbLocalHelp","html","Do you know something about this place that travellers should hear? Write it the way you'd tell a friend on the bus, ideally 400–1500 characters. Approved stories appear under Read more, with your name. <a href=\"/bidra.html\" target=\"_blank\">Got lots of stories?</a>"],
    ["#fbTitleL","text","Headline"],
    ["#fbByL","text","Told by (shown in the app), e.g. your name and local society"],
    ["#fbLinkL","text","Link for more (optional)"],
    ["#fbConsentL","text","I wrote this text myself (or have the right to share it) and agree that it is shown in Hoppa på under my name."],
    ["#betaReport span","text","Report a problem"],["#betaReport","aria-label","Report a problem (beta)"],["#fbRec span","text","Record instead"],["#fbRecDel","text","Remove"],
    ["#fbQuick [data-q='Fel fakta i texten']","text","Wrong facts"],["#fbQuick [data-q='Platsen syns inte härifrån']","text","Can't see it"],
    ["#fbQuick [data-q='Fel sida, vänster och höger är omkastade']","text","Wrong side"],["#fbQuick [data-q='Berättelsen kom för tidigt eller för sent']","text","Wrong timing"],
    ["#fbQuick [data-q='Rösten läser fel eller konstigt']","text","Odd pronunciation"],["#fbQuick [data-q='Något i appen fungerar inte']","text","App problem"],
    ["#fbCtxNote","text","Your report also includes roughly where you are and what the guide told you most recently, so we can find the error."],
    ["#fbNote","text","Everything is reviewed before it appears in the app. Approved tips are shown to other travellers without a name."],
    ["#stampEmpty","text","Keep GPS switched on and you get a stamp for every line you ride, every walk you take and every round you do. Finish the whole line, walk or round and the stamp turns gold."],
    ["#saveOfferBtn","text","Turn on battery saver"],
    ["#saveLbl","text","Battery saver"],
    ["#saveOff","text","Off"],
    ["#saveOn","ico","battery|On"],
    ["#saveHelp","text","The screen goes black when you're not touching the phone. The guide keeps going, and a tap brings the app back."],
    ["#dimHint","text","Battery saver · tap to show"],
    ["#dim","aria-label","Battery saver: tap to show the app"],
    ["#roundAll .sec-sub","text","Combine several lines with changes and short walks. The guide tells you where to get off."],
    [".foot","html","Prototype · <button type=\"button\" data-about>How the guide works</button>"],
    ["#backBtn","aria-label","Back to the lines"],["#sign","aria-label","Switch direction"],["#shareBtn","aria-label","Share the tour"],
    ["#followBtn","ico","locate|Follow the vehicle"],
    ["#tips h3","text","If you get off here"],
    ["#listen","ico","volume|Listen again"],["#stopAudio","ico","mute|Mute"],["#depBtn","text","Departures from here"],
    ["#fbBtn","ico","pen|Send a tip or report an error"],
    ["#myTrainAbout","text","About the train"],
    ["#bingoH","text","Window bingo"],["#bingoNew","text","New card"],
    ["#bingoHelp","text","Look out of the window. Tap a square when you spot the thing. Four in a row – across, down or diagonally – is bingo!"],["#trainInfoH","text","About your train"],

    ["#dirs","aria-label","Choose direction"],
    ["#setH","text","Settings"],["#kidsOff","text","Standard"],["#kidsOn","ico","smile|Kids mode"],["#kidsField > span","text","Stories"],["#kidsField small","text","Kids mode: shorter stories with things to spot, where available."],
    ["#navLbl","text","Directions"],["#navSeg","aria-label","Turn-by-turn directions"],["#navOff","text","Off"],["#navOn","ico","nav|On"],
    ["#navHelp","text","On walks: a chime and a voice before every turn, and the phone vibrates. Off: only the banner at the top."],
    ["#navHintT","text","Directions in your headphones – you can keep the phone in your pocket. Tap 3D on the map for a navigation view."],
    ["#navStartL","text","Start navigation"],["#nav3dBtn","aria-label","3D navigation view"],
    ["#modeSim","text","Simulate the ride"],["#modeGps","text","My position (GPS)"],
    ["#speedGroup span","text","Simulation speed"],
    ["#speed option[value='1']","text","Real time"],["#speed option[value='30']","text","Fast 30×"],
    ["#voice option[value='off']","text","Text only"],
    ["#shareH","text","Share the tour"],["#shareNative","text","Share…"],
    ["#share .small","text","Print the QR code, for example at your hotel or the tourist office. It opens the tour directly on the phone."],
    ["#fbH","text","Send a tip or report"],
    ["#fbKind option[value='tips']","text","A tip on something to see or do here"],
    ["#fbKind option[value='fel']","text","An error in the story, image or tips"],
    ["#fbKind option[value='berattelse']","text","Something you know about the place"],
    ["#fbKind option[value='kuriosa']","text","A nickname, a local legend or fun trivia"],
    ["#fbKind option[value='bild']","text","A better image"],
    ["#fbKind option[value='annat']","text","Other"],
    ["#fbSend","text","Send"],
    ["#feedback .small","text","Everything is reviewed before it appears in the app. Approved tips are shown to other travellers, without names."],
    ["#aboutH","text","How the guide works"],
  ];
  function applyLang(){
    // första besöket: välj språk (telefonens språk står först)
    let asked=null; try{ asked=localStorage.getItem("hp_lang"); }catch(e){ asked="?"; }
    if(asked===null){
      const d=$("langAsk"), box=$("laOpts");
      if(LANG==="en") box.prepend(box.querySelector('[data-l="en"]'));
      const pick=l=>{ try{ localStorage.setItem("hp_lang",l); }catch(e){} if(l==="en") hit("lang_en"); if(l!==LANG) location.reload(); else d.close(); };
      box.querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>pick(b.dataset.l)));
      d.addEventListener("cancel",()=>{ try{ localStorage.setItem("hp_lang",LANG); }catch(e){} });
      d.showModal(); box.querySelector("button").focus();
    }
    document.querySelectorAll("#langPick2 button").forEach(b=>{ b.setAttribute("aria-pressed",b.dataset.lang===LANG?"true":"false");
      b.addEventListener("click",()=>{ if(b.dataset.lang===LANG) return; try{ localStorage.setItem("hp_lang",b.dataset.lang); }catch(e){} if(b.dataset.lang==="en") hit("lang_en"); location.reload(); }); });
    if(LANG!=="en") return;
    document.querySelectorAll("#rtTones .tone").forEach(b=>b.textContent=b.dataset.en);
    STATIC_EN.forEach(([sel,prop,val])=>document.querySelectorAll(sel).forEach(el=>{ if(prop==="text") el.textContent=val; else if(prop==="ico"){ const [n,t]=val.split("|"); label(el,n,t); } else if(prop==="html") el.innerHTML=val; else el.setAttribute(prop,val); }));
    const h=document.querySelector(".hero h1"); if(h){ h.firstChild.textContent="Discover "; h.lastChild.textContent=" from the window"; }
    const fb=document.querySelectorAll("#feedback .field > span"); if(fb[0]) fb[0].textContent="What is it about?"; if(fb[1]) fb[1].textContent="Your message"; if(fb[2]) fb[2].textContent="E-mail (optional, if you want a reply)";
    const st=document.querySelectorAll("#settings .field > span"); if(st[0]) st[0].textContent="How should the guide follow you?";

    $("voiceLbl").textContent="Sound";
    const how=document.querySelectorAll("#about .how > div");
    const HOW=[["Position, not time","Everything is based on where the vehicle is along the real line. The story about a stop starts so that it ends around arrival."],
      ["Look out","Sights have a point and a radius. The tip comes when you're inside the radius, even if you're running late."],
      ["Simulate or ride for real","When you press Start, choose \"I'm there now\" and the guide follows the phone's GPS, or \"Try from home\" and a simulation runs along the route. You can switch under the cog in the tour."],
      ["Statistics","The app stores a random id on the phone, with no name or account, to count listens and votes and see which stories people like. We don't store where you are, except in walks you record and send yourself."],
      ["Images and facts","The stories are based on Swedish Wikipedia, rewritten in English. Images come from Wikimedia Commons and Swedish museum collections via K-samsök, with photographer and licence shown."]];
    how.forEach((d,k)=>{ if(HOW[k]){ d.querySelector("h3").textContent=HOW[k][0]; d.querySelector("p").textContent=HOW[k][1]; } });
    document.querySelectorAll("[aria-label='Stäng']").forEach(b=>b.setAttribute("aria-label","Close"));
    document.querySelectorAll(".foot [data-about]").forEach(b=>b.addEventListener("click",()=>$("about").showModal()));
  }
  function setKids(on){
    KIDS=!!on; try{ localStorage.setItem("hp_kids",on?"1":"0"); }catch(e){}
    $("kidsOn").setAttribute("aria-pressed",on?"true":"false"); $("kidsOff").setAttribute("aria-pressed",on?"false":"true"); updateModes();
    if(on) hit("kids",T?T.id:"");
    if(T){ S.shownKey=""; render(); bingoShow(); }
  }
  $("kidsOn").addEventListener("click",()=>setKids(true));
  $("kidsOff").addEventListener("click",()=>setKids(false));

  // ---- Färdiga rundor (tema och dagsturer) -------------------------------------------------
  let ROUNDS=[], pendingLeg=null;
  const rf=(o,f)=>LANG==="en" && o[f+"_en"] ? o[f+"_en"] : o[f];
  function buildRounds(){
    const box=$("rounds"), list=ROUNDS.filter(r=>r.city===pick.city);
    $("roundSec").hidden = !list.length;
    if(box.dataset.city===pick.city && box.childElementCount) return; box.dataset.city=pick.city; box.textContent="";
    $("roundAll").open=false;
    $("roundAllSum").textContent=tr("Alla rundor")+" ("+list.length+")";
    // utvalda som kort med bild: dagsturerna först, sedan några teman
    const feat=[...list.filter(r=>r.flag), ...list.filter(r=>r.type==="dag" && !r.flag), ...list.filter(r=>r.type!=="dag")].slice(0,6), fb=$("roundFeat"); fb.textContent="";
    feat.forEach(r=>{
      const b=document.createElement("button"); b.type="button"; b.className="fcard rfeat";
      const k=document.createElement("span"); k.className="rkind"; k.textContent=r.flag?tr("Börja här"):r.type==="dag"?tr("Dagstur"):tr("Tema");
      const t=document.createElement("b"); t.textContent=rf(r,"title");
      const m=document.createElement("small"); m.textContent=rf(r,"time")||"";
      b.append(k,t);
      if(rf(r,"pitch")){ const pp=document.createElement("span"); pp.className="pitch"; pp.textContent=rf(r,"pitch"); b.append(pp); }
      b.append(m); b.addEventListener("click",()=>openRound(r)); fb.appendChild(b);
      const st0=r.steps.find(x=>x.tour && byId[x.tour]);
      if(r.img) b.style.backgroundImage="url(\""+r.img.replace(/"/g,"%22")+"\")";
      else if(st0) fetchTour(st0.tour).then(t=>{
        const i=Math.max(0,t.stops.findIndex(x=>x.name===st0.from));
        const s=[...t.stops.slice(i),...t.stops].find(x=>x.images&&x.images.length);
        if(s) b.style.backgroundImage="url(\""+s.images[0].src.replace(/"/g,"%22")+"\")";
      }).catch(()=>{});
    });
    [...list.filter(r=>r.flag), ...list.filter(r=>!r.flag)].forEach(r=>{
      const b=document.createElement("button"); b.type="button"; b.className="rcard "+r.type;
      const k=document.createElement("span"); k.className="rkind"; k.textContent=r.flag?tr("Börja här"):r.type==="dag"?tr("Dagstur"):tr("Tema");
      const t=document.createElement("b"); t.textContent=rf(r,"title");
      const lines=[...new Set(r.steps.filter(s=>s.tour&&byId[s.tour]).map(s=>byId[s.tour].line))];
      const m=document.createElement("small"); m.textContent=(rf(r,"time")||"")+(lines.length?tr(" · linje ")+lines.join(", "):"");
      b.append(k,t,m); b.addEventListener("click",()=>openRound(r)); box.appendChild(b);
    });
  }
  // "Första gången i …?": stadens flaggskeppsrunda för tillresta, högt upp på startsidan
  function drawFirst(){
    const sec=$("firstSec"); if(!sec) return;
    const city=pick.city, r=ROUNDS.find(x=>x.flag && x.city===city);
    if(!ROUNDS.length && city) return; // vänta på rundorna, platsen är redan reserverad
    sec.classList.remove("first-wait"); sec.hidden=!r; if(!r) return;
    const cn=LANG==="en"&&city==="Göteborg"?"Gothenburg":city;
    $("firstK").textContent=tr("Första gången i ")+cn+"?";
    $("firstT").textContent=rf(r,"title");
    $("firstP").textContent=tr("Det viktigaste i staden på en dag, med kultur och historia längs vägen.");
    const n=(r.steps||[]).reduce((a,s)=>a+(s.pts?s.pts.length:0),0);
    $("firstM").textContent=(rf(r,"time")||"")+(n?" · "+n+tr(" guidade platser"):"");
    const c=$("firstCard");
    c.style.backgroundImage="linear-gradient(90deg,rgba(8,24,30,.86) 0%,rgba(8,24,30,.62) 55%,rgba(8,24,30,.2) 100%),"+(r.img?"url(\""+String(r.img).replace(/"/g,"%22")+"\"),":"")+"var(--img-fb)";
    c.onclick=()=>{ hit("first",r.id); openRound(r); };
  }
  // ---- Rundan som en helhet: karta, gångdelar som minipromenader, och "nästa steg" ----------
  let RND=null, RM=null;
  try{ RND=JSON.parse(sessionStorage.getItem("hp_round")||"null"); }catch(e){}
  const saveRnd=()=>{ try{ RND ? sessionStorage.setItem("hp_round",JSON.stringify(RND)) : sessionStorage.removeItem("hp_round"); }catch(e){} };
  const roundById=id=>ROUNDS.find(r=>r.id===id);
  const legColor=e=>!e||!e.color ? "#0d2a33" : (e.color[0].toLowerCase()==="#ffffff" ? e.color[1] : e.color[0]);
  const mTxt=m=>m>=1000 ? kmTxt(Math.round(m/100)/10) : m+" m";
  function stepTitle(st){
    if(st.tour && byId[st.tour]) return nameOf(byId[st.tour])+tr(" till ")+st.to;
    return tr("Promenad")+(st.end && st.end!==st.at ? tr(" till ")+st.end : st.pts && st.pts.length ? ": "+st.pts[0] : "");
  }
  function startStep(r,i){
    const st=r.steps[i]; if(!st) return;
    RND={id:r.id,i}; saveRnd();
    if(st.tour && byId[st.tour]){
      pendingLeg={tour:st.tour,from:st.from,to:st.to}; hit("theme",st.tour);
      if($("round").open) $("round").close();
      if(location.hash!=="#"+st.tour) location.hash=st.tour; else { applyLeg(); updateRoundBar(); }
    } else if(st.wid && byId[st.wid]){
      hit("walk",st.wid); if($("round").open) $("round").close();
      if(location.hash!=="#"+st.wid) location.hash=st.wid; else updateRoundBar();
    } else openRound(r,i);
  }
  function updateRoundBar(){
    const bar=$("roundBar"), r=RND && roundById(RND.id), st=r && r.steps[RND.i];
    const on=!!(st && T && (st.tour===T.id || st.wid===T.id));
    bar.hidden=!on; if(!on) return;
    $("roundBarTitle").textContent=rf(r,"title");
    const nx=r.steps[RND.i+1], nb=$("roundBarNext");
    $("roundBarStep").textContent=tr("Steg ")+(RND.i+1)+tr(" av ")+r.steps.length+(nx ? " · "+tr("sedan ")+(t=>t.charAt(0).toLowerCase()+t.slice(1))(stepTitle(nx)) : " · "+tr("sista steget"));
    nb.hidden=!nx; if(nx){ nb.textContent=tr("Nästa steg ›"); nb.title=stepTitle(nx); }
  }
  $("roundBarOpen").addEventListener("click",()=>{ const r=RND&&roundById(RND.id); if(r) openRound(r,RND.i); });
  $("roundBarNext").addEventListener("click",()=>{ const r=RND&&roundById(RND.id); if(r) startStep(r,RND.i+1); });
  $("roundBarX").addEventListener("click",()=>{ if(!confirm(tr("Vill du lämna rundan? Du kan starta den igen under Färdiga rundor."))) return; RND=null; saveRnd(); updateRoundBar(); });
  function drawRoundMap(r){
    const box=$("roundMap");
    if(RM){ try{ RM.remove(); }catch(e){} RM=null; }
    const lines=r.steps.filter(st=>st.line && st.line.length>1);
    if(!lines.length){ box.hidden=true; return; }
    box.hidden=false; box.textContent="";
    loadGL().then(()=>{
      if(!$("round").open) return;
      let map; try{ map=new maplibregl.Map({container:box,style:"https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"),attributionControl:{compact:true}}); }catch(e){ box.hidden=true; return; }
      RM=map;
      const b=new maplibregl.LngLatBounds(); lines.forEach(st=>st.line.forEach(p=>b.extend([p[1],p[0]])));
      map.fitBounds(b,{padding:28,duration:0});
      map.on("load",()=>{
        try{ map.getStyle().layers.forEach(l=>{ if(l.type==="symbol" && l.layout && l.layout["text-field"]) map.setLayoutProperty(l.id,"text-field",["coalesce",["get","name:sv"],["get","name"]]); }); }catch(e){}
        const F=[], P=[];
        r.steps.forEach((st,i)=>{
          if(!st.line || !st.line.length) return;
          const walk=!st.tour;
          F.push({type:"Feature",geometry:{type:"LineString",coordinates:st.line.map(p=>[p[1],p[0]])},properties:{walk,c:walk?"#2f6b4f":legColor(byId[st.tour])}});
          P.push({type:"Feature",geometry:{type:"Point",coordinates:[st.line[0][1],st.line[0][0]]},properties:{n:String(i+1),walk}});
        });
        map.addSource("r-legs",{type:"geojson",data:{type:"FeatureCollection",features:F}});
        map.addSource("r-pts",{type:"geojson",data:{type:"FeatureCollection",features:P}});
        map.addLayer({id:"r-case",type:"line",source:"r-legs",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":isDark()?"#0b1a1f":"#ffffff","line-width":7}});
        map.addLayer({id:"r-ride",type:"line",source:"r-legs",filter:["!",["get","walk"]],layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":["get","c"],"line-width":4.5}});
        map.addLayer({id:"r-walk",type:"line",source:"r-legs",filter:["get","walk"],layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":["get","c"],"line-width":4,"line-dasharray":[1,1.6]}});
        map.addLayer({id:"r-dot",type:"circle",source:"r-pts",paint:{"circle-radius":10,"circle-color":["case",["get","walk"],"#2f6b4f","#0d2a33"],"circle-stroke-color":"#ffffff","circle-stroke-width":2}});
        map.addLayer({id:"r-num",type:"symbol",source:"r-pts",layout:{"text-field":["get","n"],"text-font":["Noto Sans Bold"],"text-size":11,"text-allow-overlap":true,"icon-allow-overlap":true},paint:{"text-color":"#ffffff"}});
      });
    }).catch(()=>{ box.hidden=true; });
  }
  function openRound(r,cur){
    $("roundTitle").textContent=rf(r,"title"); $("roundIntro").textContent=rf(r,"pitch")||rf(r,"intro")||"";
    $("roundMeta").textContent=(r.type==="dag"?tr("Dagstur"):tr("Temarunda"))+(r.time?" · "+rf(r,"time")+(r.time_note?" "+rf(r,"time_note"):""):"");
    { const tk=rf(r,"ticket")||""; $("roundTicket").textContent=tk; $("roundTicket").hidden=!tk; }
    const wm=r.steps.reduce((a,st)=>a+(st.tour?0:(st.m||0)),0), nr=r.steps.filter(st=>st.tour).length, nw=r.steps.filter(st=>!st.tour).length;
    $("roundSum").textContent = nr+" "+(nr===1?tr("åkning"):tr("åkningar"))+" · "+nw+" "+(nw===1?tr("promenad"):tr("promenader"))+(wm?" ("+tr("ca ")+mTxt(Math.round(wm/100)*100)+tr(" till fots")+")":"")+(r.move_min?" · "+tr("ca ")+r.move_min+tr(" min i rörelse"):"");
    const ol=$("roundSteps"); ol.textContent="";
    r.steps.forEach((st,i)=>{
      const li=document.createElement("li"); if(cur===i) li.classList.add("cur");
      if(st.tour && byId[st.tour]){
        const e=byId[st.tour];
        const b=document.createElement("button"); b.type="button"; b.className="leg-btn";
        const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
        const w=document.createElement("span"); w.className="what"; w.textContent=nameOf(e)+tr(" från ")+st.from+tr(" till ")+st.to+(st.min?" · "+tr("ca ")+st.min+" min":"");
        const go=document.createElement("span"); go.className="go"; go.textContent=tr("Starta ›");
        b.append(n,w,go);
        b.addEventListener("click",()=>startStep(r,i));
        li.append(b);
        if(st.note){ const p=document.createElement("p"); p.className="muted"; p.textContent=rf(st,"note"); li.append(p); }
      }else{
        li.className="walk"+(cur===i?" cur":"");
        const card=document.createElement("div"); card.className="walk-step";
        const h=document.createElement("p"); h.className="ws-head";
        label(h,"walk",tr("Promenad")+(st.m?" · "+mTxt(st.m)+" · "+tr("ca ")+st.min+" min":"")+(st.end && st.end!==st.at ? " · "+tr("till ")+st.end : st.m ? " · "+tr("tillbaka till ")+st.at : ""));
        const p=document.createElement("p"); p.textContent=rf(st,"walk")||"";
        card.append(h,p);
        if(st.pts && st.pts.length){
          const ul=document.createElement("ul"); ul.className="ws-pts";
          st.pts.forEach(n=>{ const x=document.createElement("li"); x.textContent=n; ul.appendChild(x); });
          card.append(ul);
        }
        if(st.wid && byId[st.wid]){
          const b=document.createElement("button"); b.type="button"; b.className="leg-btn ws-go";
          const n=document.createElement("span"); n.className="badge walkb"; putBadge(n,"🚶");
          const w=document.createElement("span"); w.className="what"; w.textContent=(st.short!=null ? st.short : st.pts.length<2||(st.m||0)<400) ? tr("Kort promenad")+(st.min?" · "+tr("ca ")+st.min+" min":"") : tr("Guidad promenad, ")+st.pts.length+" "+tr("punkter");
          const go=document.createElement("span"); go.className="go"; go.textContent=tr("Starta ›");
          b.append(n,w,go); b.addEventListener("click",()=>startStep(r,i)); card.append(b);
        }
        (st.near||[]).filter(id=>byId[id]).forEach(id=>{
          const w=byId[id], a=document.createElement("button"); a.type="button"; a.className="ws-near";
          label(a,w.ghost?"ghost":"walk",tr("Mer tid? Promenaden ")+nameOf(w)+tr(" börjar här")+" · "+walkMeta(w)+" ›");
          a.addEventListener("click",()=>{ hit("walk",id); $("round").close(); location.hash=id; });
          card.append(a);
        });
        li.append(card);
      }
      ol.appendChild(li);
    });
    if(!$("round").open) $("round").showModal();
    drawRoundMap(r);
    const c=ol.querySelector("li.cur"); if(c) setTimeout(()=>c.scrollIntoView({block:"nearest"}),60);
  }
  $("round").addEventListener("close",()=>{ if(RM){ try{ RM.remove(); }catch(e){} RM=null; } });
  function applyLeg(){
    if(!pendingLeg || !T || T.id!==pendingLeg.tour) return;
    const L0=pendingLeg; pendingLeg=null;
    const names=T.stops.map(s=>s.name);
    const fi=names.indexOf(L0.from), ti=names.lastIndexOf(L0.to);
    if(fi<0 || ti<=fi) return;
    if(S.mode==="sim"){
      // ställ simuleringen vid påstigningen men starta inte: Starta frågar först om du är på plats
      const st=T.stops[fi];
      S.playing=false; S.hopped=false; S.s=st.s; S.simTime=st.min*60; S.dwellUntil=S.simTime+T.dwellSec; S.legFrom=fi;
      guided.forEach(g=>{ if(T.stops[g].s<st.s-5) S.played.add(g); });
      T.looks.forEach((x,k)=>{ if(x.s<st.s) S.looked.add(k); });
    }
    // restiden för den här delsträckan, inte hela linjens
    const legMin=Math.max(1,Math.round((T.stops[ti].min||0)-(T.stops[fi].min||0)));
    $("signMeta").textContent=tr("från ")+L0.from+tr(" till ")+L0.to+" · "+tr("ca ")+legMin+" min";
    setAlight(ti);
    gpsMsg(tr("Kliv på vid ")+L0.from+tr(". Jag säger till före ")+L0.to+tr(", där du ska kliva av."));
    drawPosition(); render();
  }

  // ---- Fönsterbingo (barnläge): saker att spana efter genom fönstret ------------------------
  const BINGO={
    land:[["cow","Ko","Cow"],["horse","Häst","Horse"],["sheep","Får","Sheep"],["tractor","Traktor","Tractor"],["red-house","Rött hus","Red house"],
      ["church","Kyrka","Church"],["lake","Sjö","Lake"],["bridge","Bro","Bridge"],["tunnel","Tunnel","Tunnel"],["wind-turbine","Vindkraftverk","Wind turbine"],
      ["deer","Rådjur","Deer"],["bird","Fågel","Bird"],["field","Åker","Field"],["forest","Skog","Forest"],["train","Annat tåg","Another train"],
      ["station","Station","Station"],["lorry","Lastbil","Lorry"],["sailboat","Båt","Boat"],["flag","Svensk flagga","Swedish flag"],["level-crossing","Järnvägsbom","Level crossing"],
      ["dog","Hund","Dog"],["factory","Fabrik","Factory"],["water-tower","Vattentorn","Water tower"],["hay-bales","Höbalar","Hay bales"],["red-car","Röd bil","Red car"],
      ["motorcycle","Motorcykel","Motorbike"],["swan","Svan","Swan"],["power-line","Kraftledning","Power line"],["barn","Lada","Barn"],["castle","Slott eller herrgård","Castle or manor"]],
    city:[["tram","Spårvagn","Tram"],["bus","Buss","Bus"],["bike","Cykel","Bike"],["dog","Hund","Dog"],["pigeon","Duva","Pigeon"],
      ["pram","Barnvagn","Pram"],["umbrella","Paraply","Umbrella"],["statue","Staty","Statue"],["fountain","Fontän","Fountain"],["church","Kyrka","Church"],
      ["crane","Lyftkran","Crane"],["sailboat","Båt","Boat"],["flag","Svensk flagga","Swedish flag"],["police-car","Polisbil","Police car"],["taxi","Taxi","Taxi"],
      ["ice-cream","Glass","Ice cream"],["big-tree","Stort träd","Big tree"],["traffic-light","Rött trafikljus","Red traffic light"],["scooter","Sparkcykel","Scooter"],["cat","Katt","Cat"],
      ["backpack","Ryggsäck","Backpack"],["trolley","Kundvagn","Shopping trolley"],["bridge","Bro","Bridge"],["duck","And","Duck"],["fire-engine","Brandbil","Fire engine"],
      ["balloon","Ballong","Balloon"],["yellow-house","Gult hus","Yellow house"],["clock","Klocka på vägg","Clock on a wall"]],
  };
  let bingoN=4;
  const bingoKey=()=>"hp_bingo_"+(T?T.group:"x");
  function bingoNew(){
    const pool=[...BINGO[T.mode==="train"?"land":"city"]];
    for(let i=pool.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [pool[i],pool[j]]=[pool[j],pool[i]]; }
    return {n:bingoN, items:pool.slice(0,bingoN*bingoN), marked:[], won:false};
  }
  function bingoLoad(){ try{ const b=JSON.parse(localStorage.getItem(bingoKey())||"null"); if(b && b.items && b.items.every(x=>/^[a-z-]+$/.test(x[0]))) return b; }catch(e){} return null; }
  function bingoSave(b){ try{ localStorage.setItem(bingoKey(),JSON.stringify(b)); }catch(e){} }
  function bingoLines(b){
    const n=b.n, m=new Set(b.marked), L=[];
    for(let r=0;r<n;r++) L.push([...Array(n)].map((_,c)=>r*n+c));
    for(let c=0;c<n;c++) L.push([...Array(n)].map((_,r)=>r*n+c));
    L.push([...Array(n)].map((_,i)=>i*n+i)); L.push([...Array(n)].map((_,i)=>i*n+(n-1-i)));
    return L.filter(l=>l.every(i=>m.has(i)));
  }
  function bingoRender(b){
    const g=$("bingoGrid"); g.textContent=""; g.style.gridTemplateColumns="repeat("+b.n+",minmax(0,1fr))";
    const win=new Set(bingoLines(b).flat());
    b.items.forEach((it,i)=>{
      const c=document.createElement("button"); c.type="button"; c.className="bingo-cell";
      const on=b.marked.includes(i); c.setAttribute("aria-pressed",on?"true":"false");
      if(win.has(i)) c.classList.add("win");
      const e=document.createElement("img"); e.className="em"; e.src="bingo/"+it[0]+".svg"; e.alt=""; e.decoding="async";
      const t=document.createElement("span"); t.textContent=LANG==="en"?it[2]:it[1];
      c.append(e,t);
      c.addEventListener("click",()=>{
        b.marked = on ? b.marked.filter(x=>x!==i) : [...b.marked,i];
        const had=b.won; b.won=bingoLines(b).length>0; bingoSave(b); bingoRender(b);
        if(b.won && !had){ try{ navigator.vibrate && navigator.vibrate([200,100,200,100,400]); }catch(e){} hit("kids",T.id); }
      });
      g.appendChild(c);
    });
    $("bingoHelp").textContent = LANG==="en"
      ? "Look out of the window. Tap a square when you spot it. "+(b.n===4?"Four":"Three")+" in a row – across, down or diagonally – is bingo!"
      : "Titta ut genom fönstret. Tryck på rutan när du ser saken. "+(b.n===4?"Fyra":"Tre")+" i rad – vågrätt, lodrätt eller snett – ger bingo!";
    const w=$("bingoWin"); w.hidden=!b.won; if(b.won) label(w,"star",LANG==="en"?"BINGO! Well spotted!":"BINGO! Bra spanat!"); else w.textContent="";
    $("bingoSize").textContent = b.n===4 ? (LANG==="en"?"3 × 3 (easier)":"3 × 3 (lättare)") : (LANG==="en"?"4 × 4 (harder)":"4 × 4 (svårare)");
  }
  $("bingoBtn").addEventListener("click",()=>{ let b=bingoLoad(); if(!b){ b=bingoNew(); bingoSave(b); } bingoN=b.n; bingoRender(b); $("bingo").showModal(); });
  $("bingoNew").addEventListener("click",()=>{ const b=bingoNew(); bingoSave(b); bingoRender(b); });
  $("bingoSize").addEventListener("click",()=>{ bingoN = bingoN===4 ? 3 : 4; const b=bingoNew(); bingoSave(b); bingoRender(b); });
  function bingoShow(){ $("bingoBtn").hidden = !(KIDS || (T && T.mode==="train")) || !!(T && T.mode==="walk"); label($("bingoBtn"),"grid", T && T.mode==="train" ? (LANG==="en"?"Train bingo":"Tågbingo") : (LANG==="en"?"Window bingo":"Fönsterbingo")); }

  // ---- Byt färdriktning med ett tryck på rubriken ---------------------------------------
  // motsatt riktning: tillbaka till turen man kom från om den går åt andra hållet, annars linjens vanliga tur
  let cameFrom=null;
  function otherDirection(){
    const same=k=>{ const e=byId[k]; return normName(dest(e))===normName(dest(T)) || normName(e.to)===normName(T.to); };
    const other=(groups[T.group]||[]).filter(k=>k!==T.id && !same(k));
    if(cameFrom && other.includes(cameFrom)) return cameFrom;
    const plain=other.filter(k=>!byId[k].guide);
    const pick=list=>list.find(k=>normName(byId[k].to)===normName(T.from)) || list.find(k=>normName(byId[k].from)===normName(T.to)) || list[0];
    return pick(plain) || pick(other);
  }
  function swapDirection(){
    const k=otherDirection(); if(!k) return;
    cameFrom=T.id;
    if(S.playing || S.gpsOn){ if(!confirm(tr("Byta färdriktning till ")+tr("mot ")+dest(byId[k])+"?")) return; }
    location.hash=k;
  }
  $("swapBtn").addEventListener("click",swapDirection);

  const DEFAULT_TOUR="goteborg-tram-11-rost";
  // ---- Sök: linjenummer, hållplatser och sevärdheter i båda städerna (data/search.json, tools/search_build.py) ----
  let SIDX=null;
  async function loadSearch(){ if(SIDX) return SIDX; try{ const r=await fetch("/data/search.json"); SIDX=await r.json(); SIDX.n=SIDX.p.map(p=>norm(p[0])); }catch(e){ SIDX=null; } return SIDX; }
  const norm=x=>(x||"").toLowerCase().replace(/[\u00e9\u00e8]/g,"e").replace(/\s+/g," ").trim();
  const cityLbl=c=>LANG==="en"&&c==="Göteborg"?"Gothenburg":c;
  const EX={"Göteborg":["Saltholmen","Liseberg","Slottsskogen","Landvetter flygplats"],"Stockholm":["Skansen","Vasamuseet","Djurgården","Arlanda"]};
  function openSearch(){ const d=$("searchDlg"); d.showModal(); $("sdInput").value=""; runSearch(""); $("sdInput").focus(); loadSearch().then(()=>runSearch($("sdInput").value)); }
  $("searchBtn").addEventListener("click",openSearch);
  $("sdClose").addEventListener("click",()=>$("searchDlg").close());
  $("sdInput").addEventListener("input",e=>runSearch(e.target.value));
  $("sdInput").addEventListener("keydown",e=>{ if(e.key==="Enter"){ const f=$("sdRes").querySelector("button"); if(f){ e.preventDefault(); f.click(); } } });
  function tourChip(id,si){
    const e=byId[id]; const b=document.createElement("button"); b.type="button"; b.className="sd-chip";
    const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
    b.append(n,document.createTextNode(e.mode==="walk" ? nameOf(e) : tr("mot ")+dest(e)));
    b.setAttribute("aria-label",nameOf(e)+tr(" mot ")+dest(e));
    b.addEventListener("click",()=>{ pendingTo={tour:id,stop:si}; $("searchDlg").close(); hit("search",id); if(location.hash!=="#"+id) location.hash=id; else applyTo(); });
    return b;
  }
  function runSearch(raw){
    const box=$("sdRes"); box.textContent=""; const q=norm(raw);
    const city=pick.city;
    if(!q){
      const h=document.createElement("p"); h.className="muted sd-hint"; h.textContent=tr("Sök på linjenummer, hållplats eller en plats du vill till. Prova:"); box.appendChild(h);
      const ex=document.createElement("div"); ex.className="sd-ex";
      (EX[city]||[]).forEach(w=>{ const b=document.createElement("button"); b.type="button"; b.className="chip-btn"; b.textContent=w; b.addEventListener("click",()=>{ $("sdInput").value=w; runSearch(w); }); ex.appendChild(b); });
      box.appendChild(ex); return;
    }
    const rows=[];
    // linjer
    const seenG=new Set();
    const lineHits=DATA.tours.filter(e=>e.mode!=="walk").filter(e=>{ const l=(e.line||"").toLowerCase(), lb=norm(e.label||""); return l.startsWith(q) || (e.mode==="flyg" && (lb.includes(q) || (q.length>=3 && ("flygbuss airport coach flygplats").includes(q)))) || (e.mode==="train" && "tåg train".includes(q) && q.length>=3); })
      .sort((a,b)=>(a.city!==city)-(b.city!==city) || ((a.line||"").toLowerCase()===q?0:1)-((b.line||"").toLowerCase()===q?0:1) || (a.line||"").length-(b.line||"").length);
    // promenader: titel, teman och "promenad"/"spök"
    DATA.tours.filter(e=>e.mode==="walk" && !e.round && inSeason(e) && (norm(nameOf(e)).includes(q) || (e.themes||[]).some(t=>norm(t).startsWith(q)) || (q.length>=3 && (("promenad walk gå".includes(q)) || (e.ghost && "spökvandring spöke ghost".includes(q)) || (e.season==="jul" && "julvandring julmarknad jul christmas".includes(q))))))
      .sort((a,b)=>(a.city!==city)-(b.city!==city)).slice(0,4).forEach(e=>{
        const b=document.createElement("button"); b.type="button"; b.className="sd-row sd-line";
        const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
        const t=document.createElement("span"); t.className="sd-t"; const bb=document.createElement("b"); bb.textContent=nameOf(e);
        const sm=document.createElement("small"); sm.textContent=(e.season==="jul"?tr("Julvandring"):e.ghost?tr("Spökvandring"):tr("Promenad"))+" · "+walkMeta(e)+(e.city!==city?" · "+cityLbl(e.city):""); t.append(bb,sm);
        b.append(n,t); b.addEventListener("click",()=>{ $("searchDlg").close(); hit("search",e.id); location.hash=e.id; }); b._other=e.city!==city; rows.push(b); });
    lineHits.forEach(e=>{ if(seenG.has(e.group) || seenG.size>=6) return; seenG.add(e.group);
      const first=byId[groups[e.group].find(id=>!byId[id].guide)||groups[e.group][0]];
      const b=document.createElement("button"); b.type="button"; b.className="sd-row sd-line";
      const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(first)); paintNum(n,first.color);
      const t=document.createElement("span"); t.className="sd-t"; const bb=document.createElement("b"); bb.textContent=nameOf(first)+(first.label?" · "+first.label:"");
      const sm=document.createElement("small"); sm.textContent=first.from+" – "+first.to+(first.city!==city?" · "+cityLbl(first.city):""); t.append(bb,sm);
      b.append(n,t); b.addEventListener("click",()=>{ $("searchDlg").close(); hit("search",first.id); location.hash=first.id; });
      b._other=first.city!==city; rows.push(b); });
    // platser
    if(SIDX && q.length>=2){
      const re=new RegExp("(^|[\\s/\\-–(])"+q.replace(/[.*+?^${}()|[\]\\]/g,"\\$&"));
      const hits=[];
      SIDX.p.forEach((p,i)=>{ const n=SIDX.n[i]; if(!n.includes(q)) return; const w=re.test(n);
        const sc=(n===q?0:n.startsWith(q)?1:w?2:4)+(SIDX.cities[p[2]]!==city?0.5:0)+(p[1]===1&&n!==q?0.2:0);
        if(sc<4 || q.length>=4) hits.push([sc,p]); });
      hits.sort((a,b)=>a[0]-b[0] || a[1][0].length-b[1][0].length);
      hits.slice(0,10).forEach(([,p])=>{
        const refs=p[3].map(([ti,si])=>[SIDX.tours[ti],si]).filter(([id])=>byId[id]);
        if(!refs.length) return;
        const r=document.createElement("div"); r.className="sd-row sd-place";
        const ic=document.createElement("span"); ic.className="sd-ic"; ic.appendChild(icoEl(p[1]===0?"pin":"eye"));
        const t=document.createElement("span"); t.className="sd-t"; const bb=document.createElement("b"); bb.textContent=p[0];
        const c=SIDX.cities[p[2]];
        const sm=document.createElement("small"); sm.textContent=(p[1]===0?tr("Hållplats"):tr("Sevärdhet"))+(c!==city?" · "+cityLbl(c):"")+" · "+tr("åk med:");
        const chips=document.createElement("div"); chips.className="sd-chips";
        const seen=new Set(); refs.forEach(([id,si])=>{ const g=byId[id].group; if(seen.has(g)||seen.size>=4) return; seen.add(g); chips.appendChild(tourChip(id,si)); });
        t.append(bb,sm,chips); r.append(ic,t); r._other=c!==city; rows.push(r); });
    }
    if(!rows.length){
      const h=document.createElement("p"); h.className="muted sd-hint";
      h.textContent = !SIDX && q.length>=2 ? tr("Laddar…") : tr("Inga träffar för ”")+raw.trim()+tr("”. Prova ett linjenummer eller en plats, till exempel ")+((EX[city]||[])[0]||"Skansen")+".";
      box.appendChild(h); return;
    }
    rows.sort((a,b)=>(a._other?1:0)-(b._other?1:0)).forEach(r=>box.appendChild(r));   // vald stad först, den andra staden sist
  }
  // sökträff på en plats: öppna turen och säg till före hållplatsen där man kliver av
  let pendingTo=null;
  function applyTo(){
    if(!pendingTo || !T || T.id!==pendingTo.tour) return;
    const i=pendingTo.stop; pendingTo=null;
    if(i>0 && i<T.stops.length && S.alight!==i){ setAlight(i); render(); }
  }
  // ---- Vilken linje åker jag? -------------------------------------------------------
  // GPS-spåret jämförs med alla linjers dragning i staden: linjer som spåret följer, i rätt riktning,
  // och som har hållplatser där fordonet stannat, föreslås.
  const DET={watch:null,pts:[],lines:{},city:null,pick:false,rt:{},rtAt:0,rtBusy:false,rtStop:"",veh:[],vehAt:0,vehBusy:false};
  // Stockholm: fordon som just nu befinner sig där du är (SL:s realtidspositioner)
  async function detVehicles(){
    const P=DET.pts, last=P[P.length-1]; if(!last || DET.city!=="Stockholm" || DET.vehBusy || Date.now()-DET.vehAt<8000) return;
    DET.vehBusy=true; DET.vehAt=Date.now();
    try{
      const r=await fetch("/api/rt?op=near&r=90&lat="+last.lat.toFixed(5)+"&lon="+last.lon.toFixed(5));
      if((r.headers.get("content-type")||"").includes("json") && r.ok){ DET.veh=((await r.json()).vehicles||[]).filter(v=>v.line && (v.age==null || v.age<90)); detAnalyse(); }
    }catch(e){}
    finally{ DET.vehBusy=false; }
  }
  // fordon som rör sig med dig: nära, åt samma håll och ungefär lika fort
  function vehicleWithYou(){
    const P=DET.pts; if(P.length<2 || !DET.veh.length) return [];
    const a=P[Math.max(0,P.length-4)], b=P[P.length-1], lat0=a.lat, d=distM(a,b,lat0), dt=(b.t-a.t)/1000;
    const v=dt>0?d/dt:0, hd=bearing(a,b);
    if(v<2) return DET.veh.filter(x=>x.dist<35 && (x.speed||0)<1.5).map(x=>({...x,still:true}));   // står still: bara ett tips
    return DET.veh.filter(x=>x.dist<70 && (x.bearing==null || Math.abs(angDiff(x.bearing,hd))<50) && (x.speed==null || Math.abs(x.speed-v)<6));
  }
  let pendingGps=false;
  function detInfo(t){ $("detectInfo").textContent=t; }
  function detStop(){
    clearTimeout(DET.autoT);
    if(DET.watch!==null){ geoClear(DET.watch); DET.watch=null; }
    $("detect").hidden=true; $("detectPrompt").hidden=false;
  }
  async function detLines(city){
    if(!DET.lines[city]){
      const r=await fetch("data/lines-"+slugify(city)+".json"); DET.lines[city]=await r.json();
    }
    return DET.lines[city];
  }
  function polyMeasure(r,lat0){
    const P=r.map(p=>toXY(p[0],p[1],lat0)), cum=[0];
    for(let i=1;i<P.length;i++) cum.push(cum[i-1]+Math.hypot(P[i][0]-P[i-1][0],P[i][1]-P[i-1][1]));
    return {P,cum};
  }
  function nearestOn(M,x,y){
    let best=Infinity,bs=0; const P=M.P;
    for(let i=1;i<P.length;i++){
      const ax=P[i-1][0],ay=P[i-1][1],dx=P[i][0]-ax,dy=P[i][1]-ay,L=dx*dx+dy*dy;
      const t=L?Math.max(0,Math.min(1,((x-ax)*dx+(y-ay)*dy)/L)):0;
      const d=Math.hypot(x-ax-t*dx,y-ay-t*dy);
      if(d<best){ best=d; bs=M.cum[i-1]+t*Math.sqrt(L); }
    }
    return [best,bs];
  }
  function detAnalyse(){
    const pts=DET.pts, lines=DET.lines[DET.city]; if(!lines || !pts.length) return;   // står man still kommer kanske bara en position: visa linjerna som går här direkt
    // fast referenslatitud per stad: linjernas förberäknade geometri (L._m, L._s, L._ss) måste ha samma
    const lat0=(CITY_CENTERS.find(c=>c.city===DET.city)||{lat:pts[0].lat}).lat, XY=pts.map(p=>toXY(p.lat,p.lon,lat0));
    let trav=0; for(let i=1;i<XY.length;i++) trav+=Math.hypot(XY[i][0]-XY[i-1][0],XY[i][1]-XY[i-1][1]);
    // platser där fordonet stått still en stund (hållplatser eller rödljus)
    const dwells=[];
    for(let i=0,j=0;i<pts.length;i=j){
      j=i+1; while(j<pts.length && distM(pts[i],pts[j],lat0)<20) j++;
      if(pts[j-1].t-pts[i].t>=12000) dwells.push(XY[i]);
    }
    const res=[], early=trav<250, withYou=vehicleWithYou();
    detVehicles();
    for(const id in lines){
      const L=lines[id]; if(!byId[id]) continue;
      // snabb gallring: första och sista punkten måste ligga nära linjen
      const M=L._m||(L._m=polyMeasure(L.r,lat0));
      const tol=Math.max(40,Math.min(80,pts[pts.length-1].acc*1.3));
      const z=nearestOn(M,XY[XY.length-1][0],XY[XY.length-1][1]); if(z[0]>tol*1.5) continue;
      if(early){
        // kort sträcka: alla linjer som går här; har vi rullat en bit måste riktningen stämma
        const a0=nearestOn(M,XY[0][0],XY[0][1]);
        if(trav>40 && (a0[0]>tol*1.5 || z[1]-a0[1]<trav*.4)) continue;
        res.push({id,score:z[0]}); continue;
      }
      const a=nearestOn(M,XY[0][0],XY[0][1]); if(a[0]>tol*1.5) continue;
      let sum=0,inside=0,back=0,prev=a[1];
      for(const [x,y] of XY){ const [d,sv]=nearestOn(M,x,y); sum+=d; if(d<=tol) inside++; if(sv<prev-40) back++; prev=Math.max(prev,sv); }
      if(inside/XY.length<.85 || z[1]-a[1]<trav*.55 || back>XY.length*.15) continue;
      let score=sum/XY.length;
      if(dwells.length){
        const SP=L._s||(L._s=L.s.map(q=>toXY(q[0],q[1],lat0)));
        for(const [x,y] of dwells) score+= SP.some(q=>Math.hypot(q[0]-x,q[1]-y)<70) ? -8 : 4;
      }
      res.push({id,score});
    }
    // realtid: linjer vars fordon väntas vid nästa hållplats ungefär när vi är där går först,
    // linjer som inte har något fordon på väg in hamnar sist
    res.forEach(r=>{ const q=DET.rt[r.id]; if(q) r.score+= q.ok ? -40 : 25; });
    // SL:s fordonspositioner: ett fordon på linjen rör sig med dig – nästan säkert det du sitter i
    res.forEach(r=>{ const e=byId[r.id];
      const m=withYou.find(x=>String(x.line)===String(e.line) && (!x.dest || destMatch(e,x.dest) || normName(x.dest).includes(normName(e.to).slice(0,6)) || normName(e.to).includes(normName(x.dest).slice(0,6))));
      if(m && !m.still){ r.score-=200; r.veh=m; } else if(m) r.score-=60; else if(withYou.some(x=>String(x.line)===String(e.line))) r.score-=60; });
    res.sort((p,q)=>p.score-q.score);
    // innan riktningen är känd räknas varje linje en gång; sedan varje linje och riktning
    const seen=new Set(), top=[], keyOf=r=>{ const e=byId[r.id]; return early && trav<=40 ? e.group : e.group+"|"+e.to; };
    for(const r of res){ const k=keyOf(r); if(seen.has(k)) continue; seen.add(k); top.push(r); }
    const total=top.length;
    // ett fordon följer dig: visa bara de linjer det kan vara
    const sure=top.filter(r=>r.veh); if(sure.length) top.splice(0,top.length,...sure);
    top.splice(early&&!sure.length?6:4);
    if(top.length>1 && !early) detRealtime(top, XY, lat0);
    const list=$("detectList"); list.textContent="";
    if(!top.length){ detInfo(trav>800 ? tr("Hittar ingen linje som stämmer med sträckan. Fortsätter att lyssna…") : trav<20 ? tr("Ingen linje går precis här. Väntar på att du ska åka…") : tr("Letar efter linjer som stämmer… ")+Math.round(trav)+tr(" m hittills.")); return; }
    detInfo(total===1 ? tr("Det ser ut som att du åker med:")
      : (early ? tr("Sitter du på någon av de här?") : tr("Det ser ut som någon av de här. Välj rätt:")));
    top.forEach(r=>{
      const e=byId[r.id];
      const b=document.createElement("button"); b.type="button"; b.className="near-row";
      const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
      const both = early && trav<=40;
      const w=document.createElement("span"); w.className="what"; w.textContent=nameOf(e)+(both ? "" : tr(" mot ")+dest(e));
      const q=DET.rt[r.id];
      const sm=document.createElement("small");
      if(r.veh) label(sm,"radar",tr("Fordonet bredvid dig enligt SL:s realtid"));
      else if(q && q.ok){ label(sm,"live",q.text); sm.classList.add("live-ok"); }
      else sm.textContent = q ? tr("Inget fordon på väg in enligt ")+(DET.city==="Stockholm"?"SL":"Västtrafik") : (e.guided?e.guided+tr(" berättelser · "):"")+tr("startar guiden med GPS");
      if(q && !q.ok) b.style.opacity=".6";
      w.appendChild(sm);
      const go=document.createElement("span"); go.className="min"; go.textContent="›";
      b.append(n,w,go);
      b.addEventListener("click",()=>{
        // finns en inläst tur åt samma håll väljs den
        const v=groups[e.group].find(k=>byId[k].guide && normName(byId[k].to)===normName(e.to));
        detStop(); pendingGps=true; location.hash=v||r.id;
      });
      list.appendChild(b);
    });
  }
  // Frågar SL/Västtrafik vilka fordon som väntas vid nästa hållplats. Fordonet man sitter i
  // ska vara på väg dit och komma ungefär när vi beräknas vara framme.
  async function detRealtime(top, XY, lat0){
    const now=Date.now();
    if(DET.rtBusy || now-DET.rtAt<40000) return;
    const lines=DET.lines[DET.city], L0=lines[top[0].id], M=L0._m;
    const [x,y]=XY[XY.length-1], cur=nearestOn(M,x,y)[1];
    const ss=L0._ss||(L0._ss=L0.s.map(q=>{ const [a,b]=toXY(q[0],q[1],lat0); return nearestOn(M,a,b)[1]; }));
    const k=ss.findIndex(v=>v>cur+60); if(k<0) return;
    // fart de senaste ~60 sekunderna
    const P=DET.pts, last=P[P.length-1]; let i=P.length-1; while(i>0 && last.t-P[i-1].t<60000) i--;
    const v=Math.max(3, distM(P[i],last,lat0)/Math.max(1,(last.t-P[i].t)/1000));
    const eta=(ss[k]-cur)/v/60;                 // minuter till nästa hållplats
    const stop=L0.n[k], c=CITY_CENTERS.find(c=>c.city===DET.city);
    DET.rtBusy=true; DET.rtAt=now; DET.rtStop=stop;
    try{
      const r=await fetch(c.api+"?op=departures&all=1&stop="+encodeURIComponent(stop)+"&lat="+L0.s[k][0]+"&lon="+L0.s[k][1]);
      if(!(r.headers.get("content-type")||"").includes("json")) throw new Error("ingen server");
      const j=await r.json(); if(!r.ok) throw new Error(j.error);
      const deps=(j.departures||[]).filter(d=>!d.cancelled);
      top.forEach(t=>{
        const e=byId[t.id];
        if(!lines[t.id].n.includes(stop)) return;      // linjen stannar inte där – kan inte avgöras
        const mine=deps.filter(d=>String(d.line)===String(e.line));
        if(!mine.length){ DET.rt[t.id]={ok:false}; return; }
        const dir=mine.filter(d=>destMatch(e,d.direction));
        const pool=dir.length?dir:mine;
        const hit=pool.map(d=>(Date.parse(d.estimated||d.planned)-Date.now())/60000).filter(m=>m>=-1.5 && m<=eta+3).sort((a,b)=>a-b)[0];
        if(hit===undefined){ if(dir.length) DET.rt[t.id]={ok:false}; return; }
        const m=Math.max(0,Math.round(hit));
        DET.rt[t.id]={ok:true,text:tr("Väntas vid ")+stop+(m?tr(" om ")+m+" min":tr(" nu"))+tr(" enligt realtid")};
      });
      detAnalyse();
    }catch(e){ /* realtid saknas – förslagen bygger då bara på sträckan */ }
    finally{ DET.rtBusy=false; }
  }
  $("detectStop").addEventListener("click",detStop);
  $("detectBtn").addEventListener("click",()=>detStart());
  // startsidan: är platsåtkomst redan tillåten börjar appen känna av direkt
  function detAuto(){
    if(DET.watch!==null || !navigator.permissions || document.body.dataset.view!=="home") return;
    navigator.permissions.query({name:"geolocation"}).then(r=>{ if(r.state==="granted" && document.body.dataset.view==="home") detStart(true); }).catch(()=>{});
  }
  // utanför städerna: ligger positionen längs fjärrtågets bana (Västra stambanan) föreslås tågturen.
  // Riktningen avgörs när man har åkt en bit; innan dess visas båda.
  async function detTrain(p){
    const es=DATA.tours.filter(e=>e.mode==="train" && !e.round); if(!es.length) return false;
    const ts=[]; for(const e of es){ try{ ts.push({e,t:await fetchTour(e.id)}); }catch(x){} }
    const idx=(t,q)=>{ let bi=-1,bd=1e12; const R0=t.route; for(let i=0;i<R0.length;i++){ const d=distM(q,{lat:R0[i][0],lon:R0[i][1]},q.lat); if(d<bd){ bd=d; bi=i; } } return [bi,bd]; };
    const near=ts.map(o=>({...o,at:idx(o.t,p)})).filter(o=>o.at[1]<2500);
    if(!near.length){ DET.train0=null; return false; }
    if(!DET.train0) DET.train0=p;
    let pick=near;
    if(distM(p,DET.train0,p.lat)>400){ const fwd=near.filter(o=>idx(o.t,DET.train0)[0]<o.at[0]); if(fwd.length) pick=fwd; }
    detInfo(pick.length===1 ? tr("Det ser ut som att du sitter på tåget:") : tr("Sitter du på tåget mellan Stockholm och Göteborg?"));
    const list=$("detectList"); list.textContent="";
    pick.forEach(({e})=>{
      const b=document.createElement("button"); b.type="button"; b.className="near-row";
      const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(e)); paintNum(n,e.color);
      const w=document.createElement("span"); w.className="what"; w.textContent=nameOf(e)+tr(" mot ")+dest(e);
      const sm=document.createElement("small"); sm.textContent=(e.guided?e.guided+tr(" berättelser · "):"")+tr("startar guiden med GPS"); w.appendChild(sm);
      const go=document.createElement("span"); go.className="min"; go.textContent="›";
      b.append(n,w,go);
      b.addEventListener("click",()=>{ detStop(); pendingGps=true; location.hash=e.id; });
      list.appendChild(b);
    });
    return true;
  }
  function detStart(auto){
    if(!("geolocation" in navigator) || DET.watch!==null){ return; }
    $("detectPrompt").hidden=true; $("detect").hidden=false; $("detectList").textContent="";
    DET.pts=[]; DET.city=null; DET.train0=null; DET.rt={}; DET.rtAt=0; detInfo(tr("Söker din position…"));
    // startad av sig själv på startsidan: håll inte skärmen tänd, och sluta efter tre minuter om du inte rör dig (sparar batteri)
    clearTimeout(DET.autoT);
    if(auto===true) DET.autoT=setTimeout(()=>{ const P=DET.pts; let m=0; for(let i=1;i<P.length;i++) m+=distM(P[i],P[i-1],P[i].lat); if(DET.watch!==null && m<150) detStop(); },180000);
    else try{ navigator.wakeLock && navigator.wakeLock.request("screen").catch(()=>{}); }catch(e){}
    DET.watch=geoWatch(async pos=>{
      const p={lat:pos.coords.latitude,lon:pos.coords.longitude,acc:pos.coords.accuracy||30,t:pos.timestamp||Date.now()};
      if(p.acc>80) { detInfo(tr("Väntar på bättre GPS-signal (±")+Math.round(p.acc)+" m)…"); return; }
      if(!DET.city){
        const c=CITY_CENTERS.map(c=>({...c,d:distM(p,c,p.lat)})).sort((a,b)=>a.d-b.d)[0];
        if(c.d>60000){ if(!(await detTrain(p))) detInfo(tr("Hoppa på finns i Göteborg och Stockholm. Du är ")+Math.round(c.d/1000)+tr(" km från närmaste stad.")); return; }
        DET.city=c.city;
        if(pick.city!==c.city){ pick.city=c.city; pick.mode=null; saveCity(c.city); buildTabs(); }
        detInfo(tr("Laddar linjerna i ")+c.city+"…");
        try{ await detLines(c.city); }catch(e){ detInfo(tr("Kunde inte ladda linjerna. Försök igen.")); return; }
      }
      DET.pts.push(p);
      // behåll ungefär de senaste 2 km
      let d=0; for(let i=DET.pts.length-1;i>0;i--){ d+=distM(DET.pts[i],DET.pts[i-1],p.lat); if(d>2000){ DET.pts=DET.pts.slice(i); break; } }
      detAnalyse();
    }, err=>{ detInfo(err.code===1 ? tr("Appen får inte använda din position. ")+locDeniedHelp() : tr("Kunde inte läsa positionen just nu.")); },
    {enableHighAccuracy:true,maximumAge:1000,timeout:20000});
  }

  // stad: senast valda sparas; vid första besöket (eller om platsåtkomst redan är tillåten)
  // läses positionen av, så att rätt stad och linjerna nära en visas direkt
  function savedCity(){ try{ return localStorage.getItem("hp_city"); }catch(e){ return null; } }
  function saveCity(c){ try{ localStorage.setItem("hp_city",c); }catch(e){} }
  async function autoLocate(){
    if(!("geolocation" in navigator)) return;
    let state="prompt";
    try{ state=(await navigator.permissions.query({name:"geolocation"})).state; }catch(e){}
    if(!(state==="granted" || (state==="prompt" && !savedCity()))) return;
    // läser bara av staden – "Nära dig" fälls ut först när man trycker på Visa
    navigator.geolocation.getCurrentPosition(pos=>{
      const p={lat:pos.coords.latitude,lon:pos.coords.longitude}; SUGG.pos=p;
      const c=CITY_CENTERS.map(c=>({...c,d:distM(p,c,p.lat)})).sort((a,b)=>a.d-b.d)[0];
      if(c.d<=60000 && pick.city!==c.city && document.body.dataset.view==="home"){ pick.city=c.city; pick.mode=null; saveCity(c.city); buildTabs(); }
      else if(c.d<=60000) saveCity(c.city);
    }, ()=>{}, {enableHighAccuracy:false,timeout:15000,maximumAge:300000});
  }
  // två lägen: startsidan (ingen tur i adressen) och turen (#tur-id)
  function setView(v){
    if(v==="tour") glStart();
    document.body.dataset.view=v;
    if(v==="tour" && GL.map) setTimeout(()=>{ GL.map.resize(); if(T){ GL.lastPan=0; glPosition(true); } },50);
  }
  function route(){
    const key=location.hash.slice(1);
    if(key==="spela-in"){
      MINI.keep=false; miniUpdate();
      if(S.playing){ S.playing=false; stopNarr(); }
      if(S.gpsOn) stopGps();
      if(DET.watch!==null) detStop();
      lsEnd(); setView("rec"); window.scrollTo(0,0); recOpen(); return;
    }
    recLeave();
    if(key==="utforska"){
      if(DET.watch!==null) detStop();
      if(T && S.started && !miniFinished()) MINI.keep=true;
      setView("explore"); window.scrollTo(0,0); expOpen(); return;
    }
    expLeave();
    if(key && byId[key]){ if(DET.watch!==null) detStop(); if(MINI.keep && T && T.id!==key) miniEnd(); MINI.keep=false; miniUpdate(); setView("tour"); window.scrollTo(0,0); if(!T || T.id!==key) loadTour(key);
      else{ applyLeg(); applyTo(); updateRoundBar(); if(pendingGps){ pendingGps=false; setMode("gps"); if(!S.gpsOn) startGps(); } } }
    else{
      // en pågående tur fortsätter i bakgrunden, med en minispelare på startsidan
      if(T && S.started && !miniFinished()){ MINI.keep=true; }
      else{
        /* betyg frågas inte längre automatiskt */
        if(S.playing){ S.playing=false; stopNarr(); }
        if(S.gpsOn) stopGps();
        lsEnd(); MINI.keep=false;
      }
      setView("home"); miniUpdate(); setTimeout(()=>{ if(!MINI.keep) detAuto(); },300);
      if(!pick.city){ pick.city=savedCity() || DATA.tours[0].city; autoLocate(); }
      buildTabs();
    }
  }
  $("morePanel").addEventListener("toggle",()=>{ if($("morePanel").open) hit("more",T.id); });
  $("moreHint").addEventListener("click",()=>{ const mp=$("morePanel"); mp.open=true; $("moreHint").hidden=true; mp.scrollIntoView({behavior:"smooth",block:"start"}); });
  // ---- Lägen som ändrar upplevelsen märks ut överst (startsidan och turens rubrikrad) ----
  function updateModes(){
    const on=[]; if(KIDS) on.push(["kids","smile",tr("Barnläge")]); if(SAVE.on) on.push(["save","battery",tr("Sparläge")]);
    document.body.classList.toggle("has-modes",on.length>0);
    ["modesHome","modesTour"].forEach(id=>{ const box=$(id); box.textContent=""; box.hidden=!on.length;
      on.forEach(([k,ic,t])=>{ const b=document.createElement("button"); b.type="button"; b.className="mode-pill "+k;
        b.setAttribute("aria-label",t+" "+tr("är på. Öppna inställningar")); label(b,ic,t+" "+tr("på")); b.addEventListener("click",openSettings); box.appendChild(b); }); });
  }
  // ---- Betyg: efter att ha upplevt en del av turen (minst 3 berättelser; till fots minst en fjärdedel) ----
  let RATINGS={};
  const devId=(()=>{ try{ let d=localStorage.getItem("hp_dev"); if(!d){ d=[...crypto.getRandomValues(new Uint8Array(12))].map(x=>x.toString(16).padStart(2,"0")).join(""); localStorage.setItem("hp_dev",d); } return d; }catch(e){ return ""; } })();
  const ratedSet=()=>{ try{ return new Set(JSON.parse(localStorage.getItem("hp_rated")||"[]")); }catch(e){ return new Set(); } };
  function loadRatings(){ fetch("/api/ratings").then(r=>r.ok && (r.headers.get("content-type")||"").includes("json") ? r.json() : {}).then(j=>{ RATINGS=j||{}; const b=$("walkFeat"); if(b){ b.dataset.city=""; buildWalks(); } }).catch(()=>{}); }
  function ratingTxt(g){ const r=RATINGS[g]; if(!r || r.n<3) return ""; return (LANG==="en"?r.avg.toFixed(1):r.avg.toFixed(1).replace(".",","))+" ("+r.n+")"; }
  const asked=new Set(); let rideT0=0, rideOf=null;
  function rideProgress(){
    if(!T) return {heard:0,frac:0};
    const heard=guided.filter(i=>S.played.has(i)).length;
    return {heard, frac: guided.length ? heard/guided.length : 0};
  }
  function maybeAskRating(){
    if(!T || ugcOk===false || !devId) return;
    const g=T.group, p=rideProgress(), secs=Math.round((Date.now()-rideT0)/1000);
    if(asked.has(g) || ratedSet().has(g) || rideOf!==T.id || !rideT0) return;
    if(p.heard<3 || (T.mode==="walk" && p.frac<0.25) || secs<(T.mode==="walk"?300:120)) return;
    asked.add(g);
    const ctx={g, tour:T.id, mode:T.mode, heard:p.heard, frac:Math.round(p.frac*100)/100, secs, name:nameOf(T)+(T.mode==="walk"?"":tr(" mot ")+dest(T))};
    setTimeout(()=>openRating(ctx), 600);
  }
  function openRating(ctx){
    const d=$("rateDlg"); if(d.open || document.querySelector("dialog[open]")) return;
    $("rtName").textContent=ctx.name+(ctx.frac<0.95 ? " · "+tr("så här långt") : "");
    let stars=0; const tags=new Set();
    const paint=()=>[...$("rtStars").children].forEach(b=>{ const on=Number(b.dataset.s)<=stars; b.classList.toggle("on",on); b.setAttribute("aria-checked",Number(b.dataset.s)===stars); });
    [...$("rtStars").children].forEach(b=>b.onclick=()=>{ stars=Number(b.dataset.s); paint(); $("rtSend").disabled=false; });
    [...$("rtTones").children].forEach(b=>{ b.setAttribute("aria-pressed","false"); b.onclick=()=>{ const t=b.dataset.t; tags.has(t)?tags.delete(t):tags.add(t); b.setAttribute("aria-pressed",tags.has(t)); }; });
    stars=0; paint(); $("rtSend").disabled=true;
    $("rtLater").onclick=()=>d.close();
    $("rtSend").onclick=async()=>{
      $("rtSend").disabled=true;
      try{
        const r=await fetch("/api/rate",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({tour:ctx.g,dev:devId,stars,tags:[...tags],heard:ctx.heard,frac:ctx.frac,secs:ctx.secs,mode:ctx.mode})});
        if(!r.ok) throw 0;
        const s2=ratedSet(); s2.add(ctx.g); try{ localStorage.setItem("hp_rated",JSON.stringify([...s2])); }catch(e){}
        hit("rate",ctx.tour); d.close(); toast(tr("Tack för betyget!"));
      }catch(e){ $("rtSend").disabled=false; toast(tr("Kunde inte skicka just nu.")); }
    };
    d.showModal();
  }
  // ---- Inställningar: kugghjulet överst på startsidan och i turen ----
  function openSettings(){
    const inTour = !!(T && !$("tourView").hidden && location.hash.length>1);
    $("tourSet").hidden=!inTour;
    voiceUI(); themeUI();
    $("settings").showModal();
  }
  $("settingsBtn").addEventListener("click",openSettings);
  $("homeSettings").addEventListener("click",openSettings);
  loadRatings();
  updateModes();
  function voiceUI(){
    const v = voicePref() || $("voice").value || "guide";
    $("voiceListen").setAttribute("aria-pressed",v!=="off"); $("voiceRead").setAttribute("aria-pressed",v==="off");
    const inTour=T && !$("tourView").hidden;
    $("voiceNote").textContent = inTour && $("voice").disabled ? tr("Den här turen har ingen inläst röst än, så texten visas.")
      : inTour && v!=="off" ? $("guideOpt").textContent : v==="off" ? tr("Texten kommer i god tid före varje hållplats.") : tr("Med hörlurar kan du titta ut medan guiden berättar.");
  }
  function setVoice(v){ voicePrefSet(v); const sel=$("voice"); sel.value=v; if(T) sel.dispatchEvent(new Event("change")); voiceUI(); }
  $("voiceListen").addEventListener("click",()=>setVoice("guide"));
  $("voiceRead").addEventListener("click",()=>setVoice("off"));
  // utseende: som telefonen, ljust eller mörkt
  const themePref=()=>{ try{ const t=localStorage.getItem("hp_theme"); return t==="light"||t==="dark"?t:"auto"; }catch(e){ return "auto"; } };
  function themeUI(){ const t=themePref(); document.querySelectorAll("#themePick button").forEach(b=>b.setAttribute("aria-pressed",b.dataset.themeV===t)); }
  function applyTheme(t){
    try{ localStorage.setItem("hp_theme",t); }catch(e){}
    if(t==="auto") document.documentElement.removeAttribute("data-theme"); else document.documentElement.setAttribute("data-theme",t);
    const m=document.querySelector('meta[name="theme-color"]'); if(m) m.setAttribute("content",isDark()?"#0c1214":"#0d2a33");
    themeUI(); restyleMap();
  }
  function restyleMap(){
    const map=GL.map; if(!map || !GL.ready) return;
    const want="https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"); if(GL.style===want) return;
    GL.style=want; GL.ready=false;
    map.once("style.load",()=>{
      try{ map.getStyle().layers.forEach(l=>{ if(l.type==="symbol" && l.layout && l.layout["text-field"]) map.setLayoutProperty(l.id,"text-field",["coalesce",["get","name:sv"],["get","name"]]); }); }catch(e){}
      GL.ready=true; if(T){ glDrawTour(); glPosition(true); }
    });
    map.setStyle(want,{diff:false});
  }
  document.querySelectorAll("#themePick button").forEach(b=>b.addEventListener("click",()=>applyTheme(b.dataset.themeV)));
  try{ window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change",()=>{ if(themePref()==="auto") restyleMap(); }); }catch(e){}
  $("setStamps").addEventListener("click",()=>{
    $("settings").close();
    const show=()=>{ if(document.body.classList.contains("tabs")) setTab("me"); const d=$("stampPanel"); d.open=true; buildStamps(); d.scrollIntoView({behavior:"smooth",block:"start"}); };
    if(!$("tourView").hidden && location.hash.length>1){ location.hash=""; setTimeout(show,350); } else show();
  });
  $("setAbout").addEventListener("click",()=>$("settings").close(),true);
  document.querySelectorAll("[data-about]").forEach(b=>b.addEventListener("click",()=>$("about").showModal()));
  $("backBtn").addEventListener("click",e=>{ e.preventDefault(); location.hash=""; });

  // ---- Förslag just nu, vykort och lyssningsstatistik: engelska texter ----
  Object.assign(EN_UI,{"Förslag just nu":"Suggestions right now","Det regnar – åk spårvagn och lyssna":"It's raining – take the tram and listen",
    "Det regnar – åk buss och lyssna":"It's raining – take the bus and listen","Det regnar – se staden från båten":"It's raining – see the city from the boat",
    "Det snöar – sitt varmt och lyssna":"It's snowing – stay warm on board and listen","Kallt ute – sitt varmt och lyssna":"Cold outside – stay warm on board and listen",
    "Se staden från vattnet, varmt inne i båten":"See the city from the water, warm inside the boat","Mörkt ute – dags för en spökvandring":"Dark outside – time for a ghost walk",
    "Mörkt ute – klä dig varmt och gå en spökvandring":"Dark outside – wrap up warm for a ghost walk","Mörkt ute – åk och lyssna":"Dark outside – ride and listen",
    "Sommarväder – ta båten ut i skärgården":"Summer weather – take the boat out to the archipelago","Sommarväder – se staden från vattnet":"Summer weather – see the city from the water",
    "Uppehåll och milt – perfekt för en promenad":"Dry and mild – perfect for a walk","Uppehåll – klä dig varmt och ta en promenad":"Dry – wrap up warm and take a walk",
    "Helg – gör en dagstur":"Weekend – make a day of it","Åk en tur och lyssna":"Take a ride and listen","I dag i närheten: ":"Today nearby: ",
    "Klart":"Clear","Molnigt":"Cloudy","Dimma":"Fog","Regn":"Rain","Snö":"Snow",
    "Dela":"Share","Dela vykort":"Share postcard","Spara bild":"Save image","Mitt stämpelhäfte":"My stamp book",
    "Jag har gått hela":"I walked the whole","Jag har åkt hela":"I rode the whole","Jag har följt med på hela":"I came along for the whole",
    "och":"and","berättelser":"stories","Guidade turer med kollektivtrafik och till fots":"Guided tours by public transport and on foot",
    "Guldstämpel! Dela ett vykort från turen.":"Gold stamp! Share a postcard from the tour.","Framme! Dela ett vykort från turen.":"You made it! Share a postcard from the tour.",
    "Kunde inte skapa vykortet.":"Couldn't create the postcard."});

  // ---- Förslag just nu: väder (Open-Meteo, ingen nyckel), tid på dygnet, årstid och helg ----
  // Vädret hämtas från telefonen för stadens mitt (eller ungefärlig position, avrundad till ~1 km) och sparas 30 min.
  var SUGG={pos:null,key:"",seq:0};
  const SUN_UP=[8.8,7.9,6.7,6.2,5,4.2,4.4,5.4,6.6,7.6,8,8.8], SUN_DOWN=[15.6,16.8,18.1,20.1,21.2,22,21.8,20.8,19.3,17.8,16,15.2];
  const SUGG_BOAT=["goteborg-boat-286-lindholmspiren","stockholm-boat-80-ropsten"], SUGG_ARCHI=["goteborg-walk-styrso"];
  const WX_SV={clear:"Klart",cloudy:"Molnigt",fog:"Dimma",rain:"Regn",snow:"Snö"}, WX_ICO={clear:"sun",cloudy:"cloud",fog:"cloud",rain:"rain",snow:"snow"};
  async function loadWx(city){
    const c=CITY_CENTERS.find(x=>x.city===city); if(!c) return null;
    const key="hp_wx_"+(city==="Göteborg"?"gbg":"sthlm");
    try{ const j=JSON.parse(localStorage.getItem(key)||"null"); if(j && j.d && Date.now()-j.at<30*60e3) return j.d; }catch(e){}
    let lat=c.lat, lon=c.lon;
    if(SUGG.pos && distM(SUGG.pos,c,c.lat)<60000){ lat=SUGG.pos.lat; lon=SUGG.pos.lon; }
    const ctl=window.AbortController ? new AbortController() : null, to=setTimeout(()=>ctl && ctl.abort(),6000);
    try{
      const r=await fetch("https://api.open-meteo.com/v1/forecast?latitude="+lat.toFixed(2)+"&longitude="+lon.toFixed(2)+"&current=temperature_2m,precipitation,weather_code,is_day&timezone=auto",ctl?{signal:ctl.signal}:{});
      if(!r.ok) throw 0;
      const cu=(await r.json()).current;
      if(!cu || typeof cu.temperature_2m!=="number") throw 0;
      const d={t:cu.temperature_2m, p:Number(cu.precipitation)||0, c:Number(cu.weather_code)||0, day:cu.is_day!==0};
      try{ localStorage.setItem(key,JSON.stringify({at:Date.now(),d})); }catch(e){}
      return d;
    }catch(e){ return null; }
    finally{ clearTimeout(to); }
  }
  function wxKind(w){
    if(!w) return null; const c=w.c;
    if((c>=71 && c<=77) || c===85 || c===86) return "snow";
    if((c>=51 && c<=67) || (c>=80 && c<=82) || c>=95 || w.p>=0.2) return "rain";
    if(c===45 || c===48) return "fog";
    return c<=1 ? "clear" : "cloudy";
  }
  function suggestions(city,w){
    const now=new Date(), mon=now.getMonth(), h=now.getHours()+now.getMinutes()/60, dow=now.getDay();
    const k=wxKind(w), wet=k==="rain"||k==="snow", cold=!!w && w.t<2;
    const dark = w ? !w.day : (h<SUN_UP[mon] || h>=SUN_DOWN[mon]);
    const warm = w ? w.t>=10 : (mon>=4 && mon<=8), summer=mon>=5 && mon<=7, weekend=dow===0 || dow===6, evening=h>=15 && h<23;
    const doy=Math.floor((now-new Date(now.getFullYear(),0,0))/864e5);
    const out=[], seen=new Set();
    const add=(o,ic,why,isRound)=>{ if(!o || seen.has(o.id) || o.round) return; seen.add(o.id); out.push(isRound?{ic,why,r:o}:{ic,why,e:o}); };
    const inCity=DATA.tours.filter(e=>e.city===city && !e.round);
    const guideT=inCity.find(e=>e.guide && e.mode==="tram") || inCity.find(e=>e.guide) || inCity.find(e=>e.mode==="tram");
    const boat=SUGG_BOAT.map(id=>byId[id]).find(e=>e && e.city===city) || inCity.find(e=>e.mode==="boat");
    const ghost=inCity.find(e=>e.ghost);
    const walks=walksIn(city).filter(e=>!e.ghost && !SUGG_ARCHI.includes(e.id)), walk=walks.length ? walks[doy%walks.length] : null;
    const archi=SUGG_ARCHI.map(id=>byId[id]).find(e=>e && e.city===city);
    const days=ROUNDS.filter(r=>r.city===city && r.type==="dag"), dayR=days.length ? days[doy%days.length] : null;
    const gm=guideT && guideT.mode;
    const julW=walksIn(city).find(e=>e.season==="jul");
    if(julW) add(julW,"tree", dark ? tr("Mörkt och juligt – gå julvandringen") : tr("December – dags för julvandringen"));
    if(wet || cold){
      const why = k==="snow" ? tr("Det snöar – sitt varmt och lyssna") : !wet ? tr("Kallt ute – sitt varmt och lyssna")
        : gm==="tram" ? tr("Det regnar – åk spårvagn och lyssna") : gm==="bus" ? tr("Det regnar – åk buss och lyssna") : tr("Det regnar – se staden från båten");
      add(guideT, k==="snow"?"snow":wet?"rain":"thermo", why);
      if(dark && evening && !wet) add(ghost,"moon",tr("Mörkt ute – klä dig varmt och gå en spökvandring"));
      add(boat,"boat",wet ? tr("Det regnar – se staden från båten") : tr("Se staden från vattnet, varmt inne i båten"));
    } else if(dark){
      if(evening) add(ghost,"moon",tr("Mörkt ute – dags för en spökvandring"));
      add(guideT,"moon",tr("Mörkt ute – åk och lyssna"));
    } else {
      if(summer && warm){ if(archi) add(archi,"boat",tr("Sommarväder – ta båten ut i skärgården")); else add(boat,"boat",tr("Sommarväder – se staden från vattnet")); }
      add(walk, warm?"sun":"walk", warm ? tr("Uppehåll och milt – perfekt för en promenad") : tr("Uppehåll – klä dig varmt och ta en promenad"));
    }
    if(weekend && !dark && !wet) add(dayR,"calendar",tr("Helg – gör en dagstur"),true);
    if(!out.length) add(guideT,"headphones",tr("Åk en tur och lyssna"));
    return out.slice(0,3);
  }
  async function buildSuggest(){
    const city=pick.city; if(!DATA || !city) return;
    const key=city+"|"+LANG+"|"+Math.floor(Date.now()/18e5)+"|"+ROUNDS.length;
    if(SUGG.key===key) return; SUGG.key=key;
    const seq=++SUGG.seq;
    const w=await loadWx(city);
    if(seq!==SUGG.seq || pick.city!==city) return;
    drawSuggest(city,w);
  }
  function drawSuggest(city,w){
    $("suggH").textContent=tr("Förslag just nu");
    const list=$("suggList"), items=suggestions(city,w); list.textContent="";
    $("suggSec").hidden=!items.length;
    const wx=$("suggWx"), k=wxKind(w); wx.textContent="";
    if(w) label(wx,WX_ICO[k],String(Math.round(w.t)).replace("-","−")+"° · "+tr(WX_SV[k]));
    items.forEach(s=>{
      const b=document.createElement("button"); b.type="button"; b.className="near-row sugg";
      const ic=document.createElement("span"); ic.className="sg-ic sg-"+s.ic; ic.appendChild(icoEl(s.ic));
      const what=document.createElement("span"); what.className="what";
      const why=document.createElement("span"); why.className="why"; why.textContent=s.why;
      const t=document.createElement("small");
      if(s.r) t.textContent=tr("Dagstur")+": "+rf(s.r,"title");
      else t.textContent=s.e.mode==="walk" ? nameOf(s.e)+" · "+walkMeta(s.e) : nameOf(s.e)+" · "+tr("Mot ")+dest(s.e);
      what.append(why,t); b.append(ic,what);
      if(s.e && s.e.mode!=="walk"){ const n=document.createElement("span"); n.className="badge"; putBadge(n,badgeOf(s.e)); paintNum(n,s.e.color); b.append(n); }
      h2Photo(b,s);
      b.addEventListener("click",()=>{ if(s.r){ hit("suggest",""); openRound(s.r); return; } hit("suggest",s.e.id); if(s.e.mode==="walk") hit("walk",s.e.id); location.hash=s.e.id; });
      list.appendChild(b);
      if(s.e && s.e.mode==="walk") suggEvent(s.e,what);
    });
    // hjältebilden högst upp leder till det första förslaget, så att det första man ser också går att trycka på
    const hg=$("hero2Go"), first=list.firstElementChild;
    hg.hidden=!first; if(first){ $("hero2GoT").textContent=items[0].r ? rf(items[0].r,"title") : nameOf(items[0].e); hg.onclick=()=>first.click(); }
    $("hero2").onclick=e=>{ if(hg.hidden || e.target.closest("a,button")) return; first.click(); };
  }
  // ett evenemang i dag (inte långa utställningar) nära någon punkt på promenaden nämns under förslaget
  async function suggEvent(e,box){
    await loadEvents(e.city);
    const E=EVENTS[e.city]; if(!E || !E.events) return;
    let t; try{ t=await fetchTour(e.id); }catch(x){ return; }
    const now=new Date(), today=new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10);
    const best=E.events.filter(x=>x.s<=today && x.e>=today && (new Date(x.e)-new Date(x.s))/864e5<=3 && typeof x.lat==="number")
      .map(x=>({x, d:Math.min(...t.stops.map(st=>distM(st,x,st.lat)))})).filter(o=>o.d<=500).sort((a,b)=>a.d-b.d)[0];
    if(!best || !box.isConnected || box.querySelector(".sg-ev")) return;
    const m=document.createElement("small"); m.className="sg-ev"; label(m,"calendar",tr("I dag i närheten: ")+(LANG==="en"?(best.x.t_en||best.x.t):best.x.t));
    box.appendChild(m);
  }

  // ---- Vykort: dela stämpelhäftet eller en hel tur som bild (1080×1350, ritas på en canvas) ----
  var PC={blob:null,objUrl:"",text:"",url:"",tour:""};
  const pcNum=n=>LANG==="en"?String(n):String(n).replace(".",",");
  const pcColor=c=>c ? (c[0].toLowerCase()==="#ffffff"?c[1]:c[0]) : "#0d2a33";
  function pcStampOf(x,isRound){
    if(isRound) return {ic:"pin",txt:"",color:"#2f6b4f",gold:!!x.full};
    const b=x.badge||x.line||"", ic=BADGE_ICO[b] || (x.mode==="walk"?"walk":x.mode==="flyg"?"plane":x.mode==="train"?"train":null);
    return {ic, txt:ic?"":b, color:pcColor(x.color), gold:!!x.full};
  }
  function pcRecent(skip){
    const L=Object.entries(STAMPS.lines).filter(([g])=>!g.startsWith("round-") && g!==skip), RS=Object.entries(STAMPS.rounds||{});
    return [...RS.map(([,x])=>({last:x.last||"",s:pcStampOf(x,true),city:x.city})), ...L.map(([,x])=>({last:x.last||"",s:pcStampOf(x),city:x.city}))]
      .sort((a,b)=>b.last.localeCompare(a.last));
  }
  function pcFromStamps(){
    STAMPS=stampLoad();
    const city=pick.city, allL=Object.entries(STAMPS.lines).filter(([g])=>!g.startsWith("round-")), allR=Object.entries(STAMPS.rounds||{});
    let L=allL.filter(([,x])=>x.city===city), RS=allR.filter(([,x])=>x.city===city), inCity=true;
    if(!L.length && !RS.length){ L=allL; RS=allR; inCity=false; }
    const nRide=L.filter(([,x])=>x.mode!=="walk").length, nWalk=L.length-nRide, nR=RS.length, nGold=[...L,...RS].filter(([,x])=>x.full).length;
    const parts=[]; if(nRide) parts.push(nRide+" "+tr(nRide===1?"linje":"linjer")); if(nWalk) parts.push(nWalk+" "+tr(nWalk===1?"promenad":"promenader")); if(nR) parts.push(nR+" "+tr(nR===1?"runda":"rundor"));
    let title=parts.length>1 ? parts.slice(0,-1).join(", ")+" "+tr("och")+" "+parts[parts.length-1] : (parts[0]||"");
    if(inCity) title+=" "+tr("i")+" "+cityL(city);
    const stats=[[nRide,tr(nRide===1?"linje":"linjer")],[nWalk,tr(nWalk===1?"promenad":"promenader")],[nR,tr(nR===1?"runda":"rundor")],[nGold,tr("guld")]].filter(s=>s[0]>0).slice(0,3);
    stats.push([pcNum(Math.round(STAMPS.km||0)),"km"]);
    const stamps=pcRecent().filter(o=>!inCity || o.city===city).slice(0,6).map(o=>o.s);
    return {kicker:tr("Mitt stämpelhäfte"), title, stats, stamps, city:inCity?city:"", url:location.origin+location.pathname, tour:""};
  }
  function pcFromTour(){
    STAMPS=stampLoad();
    const e=byId[T.id]||T, x=STAMPS.lines[T.group], gold=!!(x && x.full), walk=T.mode==="walk", real=S.mode==="gps" || gold;
    // en promenad har man gått; en åkning utan GPS eller guld har man följt med på
    const kicker=T.season==="jul" ? tr("God jul! Jag har gått hela") : walk ? tr("Jag har gått hela") : real ? tr("Jag har åkt hela") : tr("Jag har följt med på hela");
    const heard=guided.filter(i=>S.played.has(i)).length;
    const stats=[[heard+"/"+guided.length,tr("berättelser")],[pcNum(Math.round(R.len/100)/10),"km"],[T.total,"min"]];
    const own=pcStampOf({badge:badgeOf(e),line:T.line,mode:T.mode,color:T.color,full:gold});
    const st=T.stops.find(s=>s.images && s.images.length);
    return {jul:T.season==="jul", kicker, title:walk ? nameOf(T) : nameOf(T)+tr(" mot ")+dest(T), stats, stamps:[own,...pcRecent(T.group).slice(0,4).map(o=>o.s)],
      city:T.city, url:T.round?location.origin+location.pathname+"#"+T.id:location.origin+"/t/"+T.id, tour:T.id, img:(st && st.images[0].src) || e.img || ""};
  }
  // ikonerna ur spriten blir små SVG-bilder som kan ritas på canvas
  function pcIcon(name,color){
    return new Promise(res=>{
      const sym=document.getElementById("i-"+name); if(!sym) return res(null);
      const at=["fill","stroke","stroke-width","stroke-linecap","stroke-linejoin"].map(a=>sym.getAttribute(a)!=null?" "+a+"=\""+sym.getAttribute(a)+"\"":"").join("");
      const s="<svg xmlns=\"http://www.w3.org/2000/svg\" viewBox=\""+(sym.getAttribute("viewBox")||"0 0 24 24")+"\" width=\"96\" height=\"96\" color=\""+color+"\""+at+">"+sym.innerHTML+"</svg>";
      const im=new Image(); im.onload=()=>res(im); im.onerror=()=>res(null); im.src="data:image/svg+xml;charset=utf-8,"+encodeURIComponent(s);
    });
  }
  // turens bild bara om servern tillåter (CORS), annars blir canvasen "smutsig" och kan inte sparas
  function pcPhoto(src){
    return new Promise(res=>{
      if(!src || !/^https:\/\//.test(src)) return res(null);
      const im=new Image(), t=setTimeout(()=>res(null),7000); im.crossOrigin="anonymous";
      im.onload=()=>{ clearTimeout(t); res(im.naturalWidth ? im : null); }; im.onerror=()=>{ clearTimeout(t); res(null); }; im.src=src;
    });
  }
  function pcRR(x,a,b,w,h,r){ x.beginPath(); x.moveTo(a+r,b); x.arcTo(a+w,b,a+w,b+h,r); x.arcTo(a+w,b+h,a,b+h,r); x.arcTo(a,b+h,a,b,r); x.arcTo(a,b,a+w,b,r); x.closePath(); }
  function pcWrap(x,text,maxW){ const lines=[]; let cur="";
    for(const w of String(text).split(/\s+/)){ const t=cur?cur+" "+w:w; if(!cur || x.measureText(t).width<=maxW) cur=t; else { lines.push(cur); cur=w; } }
    if(cur) lines.push(cur); return lines; }
  async function pcRender(o){
    const W=1080, H=1350, M=64, c=document.createElement("canvas"); c.width=W; c.height=H;
    const x=c.getContext("2d"), F='system-ui,-apple-system,"Segoe UI",Roboto,Helvetica,Arial,sans-serif';
    const icons={}, want=[["logo","#2b2100"],...o.stamps.filter(s=>s.ic).map(s=>[s.ic,s.gold?"#8a6410":s.color])];
    await Promise.all(want.map(async([n,col])=>{ icons[n+col]=await pcIcon(n,col); }));
    const photo=await pcPhoto(o.img);
    const now=new Date(), date=now.getDate()+" "+(LANG==="en"?MON_EN:MON_SV)[now.getMonth()]+" "+now.getFullYear();
    const draw=ph=>{
      x.setTransform(1,0,0,1,0,0); x.setLineDash([]); x.shadowColor="transparent"; x.textAlign="left"; x.textBaseline="alphabetic";
      const g=x.createLinearGradient(0,0,0,H); g.addColorStop(0,"#0d2a33"); g.addColorStop(.55,"#0d2a33"); g.addColorStop(1,"#061519");
      x.fillStyle=g; x.fillRect(0,0,W,H);
      let y;
      if(ph){
        const PH=560, s=Math.max(W/ph.naturalWidth,PH/ph.naturalHeight), w=ph.naturalWidth*s, h=ph.naturalHeight*s;
        x.save(); x.beginPath(); x.rect(0,0,W,PH); x.clip(); x.drawImage(ph,(W-w)/2,(PH-h)/2,w,h); x.restore();   // bilden får inte gå ner under rubriken
        const ov=x.createLinearGradient(0,0,0,PH); ov.addColorStop(0,"rgba(13,42,51,.6)"); ov.addColorStop(.3,"rgba(13,42,51,.15)"); ov.addColorStop(1,"#0d2a33");
        x.fillStyle=ov; x.fillRect(0,0,W,PH+1); y=540;
      }else{
        // ingen bild: en linje med hållplatser, som på en linjekarta
        x.lineWidth=12; x.lineCap="round"; x.lineJoin="round"; x.strokeStyle="rgba(255,204,51,.35)";
        x.beginPath(); x.moveTo(-20,360); x.bezierCurveTo(240,250,420,430,620,330); x.bezierCurveTo(800,240,900,320,1100,280); x.stroke();
        x.fillStyle="#0d2a33"; x.strokeStyle="rgba(255,255,255,.7)"; x.lineWidth=6;
        [[120,312],[390,352],[640,322],[930,300]].forEach(([a,b])=>{ x.beginPath(); x.arc(a,b,15,0,7); x.fill(); x.stroke(); });
        y=480;
      }
      // logga och namn
      x.shadowColor="rgba(0,0,0,.35)"; x.shadowBlur=ph?14:0;
      x.fillStyle="#ffcc33"; pcRR(x,M,M,88,88,22); x.fill(); x.shadowBlur=0;
      if(icons["logo#2b2100"]) x.drawImage(icons["logo#2b2100"],M+14,M+14,60,60);
      x.shadowBlur=ph?14:0; x.fillStyle="#fff"; x.font="800 52px "+F; x.fillText("Hoppa på",M+112,M+62); x.shadowBlur=0;
      // poststämpel med stad och datum
      x.save(); x.translate(W-176,M+86); x.rotate(-0.16); x.strokeStyle="rgba(255,255,255,.85)"; x.fillStyle="rgba(255,255,255,.92)";
      x.lineWidth=5; x.beginPath(); x.arc(0,0,98,0,7); x.stroke(); x.lineWidth=2; x.beginPath(); x.arc(0,0,84,0,7); x.stroke();
      x.textAlign="center"; x.font="700 30px "+F; x.fillText((o.city?cityL(o.city):"Hoppa på").toUpperCase(),0,-6,150);
      x.font="500 25px "+F; x.fillText(date,0,32,150); x.restore();
      // rubrik
      x.fillStyle="#ffcc33"; x.font="700 42px "+F; x.fillText(o.kicker,M,y,W-2*M); y+=22;
      // helst två rader i stor stil, annars tre i mindre
      let size=88, lines;
      for(const [fs,max] of [[88,2],[76,2],[66,3],[56,3]]){ size=fs; x.font="800 "+fs+"px "+F; lines=pcWrap(x,o.title,W-2*M); if(lines.length<=max) break; }
      if(lines.length>3){ lines=lines.slice(0,3); lines[2]+="…"; }
      x.fillStyle="#fff"; lines.forEach(l=>{ y+=size*1.06; x.fillText(l,M,y,W-2*M); }); y+=44;
      // siffror
      const n=o.stats.length, gap=18, tw=(W-2*M-gap*(n-1))/n, th=156;
      o.stats.forEach(([num,lab],i)=>{
        const a=M+i*(tw+gap); x.fillStyle="rgba(255,255,255,.09)"; pcRR(x,a,y,tw,th,26); x.fill();
        x.textAlign="center"; x.fillStyle="#fff"; let fs=64; x.font="800 "+fs+"px "+F;
        while(fs>36 && x.measureText(String(num)).width>tw-24){ fs-=4; x.font="800 "+fs+"px "+F; }
        x.fillText(String(num),a+tw/2,y+82); x.fillStyle="rgba(255,255,255,.72)"; x.font="500 28px "+F; x.fillText(lab,a+tw/2,y+126,tw-16); x.textAlign="left";
      });
      y+=th+40;
      // stämplar
      const D=132, sg=24, ns=Math.min(o.stamps.length,6);
      if(ns && y+D<=H-168){
        let a=(W-(ns*D+(ns-1)*sg))/2+D/2;
        o.stamps.slice(0,ns).forEach((s,i)=>{
          x.save(); x.translate(a,y+D/2); x.rotate(((i*37)%7-3)*0.03);
          if(s.gold){ const gg=x.createRadialGradient(0,0,8,0,0,D/2); gg.addColorStop(0,"#fff3c4"); gg.addColorStop(1,"#f7d774"); x.fillStyle=gg; } else x.fillStyle="#f4efe4";
          x.beginPath(); x.arc(0,0,D/2,0,7); x.fill();
          const col=s.gold?"#c9971b":s.color; x.strokeStyle=col; x.lineWidth=7; x.beginPath(); x.arc(0,0,D/2-8,0,7); x.stroke();
          x.lineWidth=2; x.setLineDash([6,6]); x.beginPath(); x.arc(0,0,D/2-20,0,7); x.stroke(); x.setLineDash([]);
          const im=s.ic && icons[s.ic+(s.gold?"#8a6410":s.color)];
          if(im) x.drawImage(im,-32,-32,64,64);
          else{ x.fillStyle=s.gold?"#8a6410":col; x.textAlign="center"; x.textBaseline="middle"; const t=String(s.txt||"").slice(0,5);
            x.font="800 "+(t.length<=2?54:t.length<=3?40:30)+"px "+F; x.fillText(t,0,3,D-44); }
          x.restore(); a+=D+sg;
        });
      }
      // fot: adressen
      x.fillStyle="rgba(255,255,255,.15)"; x.fillRect(M,H-150,W-2*M,2);
      x.textAlign="left"; x.textBaseline="alphabetic";
      x.fillStyle="rgba(255,255,255,.75)"; x.font="500 30px "+F; x.fillText(tr("Guidade turer med kollektivtrafik och till fots"),M,H-94,W-2*M);
      x.fillStyle="#ffcc33"; x.font="700 36px "+F; x.fillText(o.url.replace(/^https?:\/\//,"").replace(/index\.html/,""),M,H-46,W-2*M);
    };
    draw(photo);
    if(photo){ try{ x.getImageData(0,0,1,1); }catch(e){ draw(null); } }
    return c;
  }
  async function pcOpen(o){
    const d=$("pcDlg"); if(d.open) return;
    $("pcH").textContent=tr("Dela vykort"); label($("pcShare"),"share",tr("Dela")); label($("pcSave"),"download",tr("Spara bild"));
    $("pcImg").removeAttribute("src"); $("pcImg").alt=o.kicker+" "+o.title; $("pcShare").disabled=$("pcSave").disabled=true; PC.blob=null;
    d.showModal();
    let blob=null;
    try{ const c=await pcRender(o); if(o.jul) julSnowCard(c); blob=await new Promise(r=>{ try{ c.toBlob(r,"image/png"); }catch(e){ r(null); } }); }catch(e){}
    if(!blob){ d.close(); toast(tr("Kunde inte skapa vykortet.")); return; }
    if(PC.objUrl) URL.revokeObjectURL(PC.objUrl);
    Object.assign(PC,{blob, objUrl:URL.createObjectURL(blob), text:o.kicker+" "+o.title+" – Hoppa på", url:o.url, tour:o.tour});
    $("pcImg").src=PC.objUrl; $("pcShare").disabled=$("pcSave").disabled=false;
    hit("postcard",o.tour);
  }
  function pcDownload(){ const a=document.createElement("a"); a.href=PC.objUrl; a.download="hoppa-pa-vykort.png"; document.body.appendChild(a); a.click(); a.remove(); }
  $("pcShare").addEventListener("click",async()=>{
    if(!PC.blob) return;
    const f=new File([PC.blob],"hoppa-pa-vykort.png",{type:"image/png"});
    try{ if(navigator.canShare && navigator.canShare({files:[f]})){ await navigator.share({files:[f],text:PC.text,url:PC.url}); hit("share",PC.tour); return; } }
    catch(e){ if(e && e.name==="AbortError") return; }
    pcDownload();
  });
  $("pcSave").addEventListener("click",()=>{ if(PC.blob) pcDownload(); });
  $("stampShare").addEventListener("click",()=>pcOpen(pcFromStamps()));
  $("pcOfferBtn").addEventListener("click",()=>{ if(T) pcOpen(pcFromTour()); });
  label($("stampShare"),"share",tr("Dela"));
  // i turen: när man är framme eller har fått guldstämpel
  function pcOfferUpdate(finished){
    const x=T && STAMPS.lines[T.group], gold=!!(x && x.full && RIDE.id===T.id && RIDE.gold), show=!!T && (finished || gold), o=$("pcOffer");
    if(o.hidden===!show && o.dataset.g===String(gold)) return;
    o.hidden=!show; o.dataset.g=String(gold);
    $("pcOfferText").textContent=gold ? tr("Guldstämpel! Dela ett vykort från turen.") : tr("Framme! Dela ett vykort från turen.");
    label($("pcOfferBtn"),"share",tr("Dela vykort"));
  }

  // ---- Lyssningsstatistik: var slutar folk lyssna? ----
  // Ett anonymt utskick per turtillfälle (slumpat id som bara gäller tillfället, inget sparas i telefonen):
  // hur många berättelser som spelats av hur många, den sista, om turen gjordes klart, lyssnad tid och avbrutna klipp.
  var LS=null, lsPlayAt=0;
  function lsEnsure(){
    if(!T) return null;
    if(LS && !LS.sent && (LS.tour!==T.id || LS.nav!==S.mode)) lsEnd();
    if(!LS || LS.sent){
      let sid=""; try{ sid=[...crypto.getRandomValues(new Uint8Array(8))].map(b=>b.toString(16).padStart(2,"0")).join(""); }catch(e){ sid=Math.random().toString(16).slice(2,18); }
      LS={sid, tour:T.id, mode:T.mode, nav:S.mode, t0:Date.now(), total:guided.length, guided:guided.slice(), played:new Set(), last:-1, cuts:[], listen:0, done:false, sent:false, voice:"listen", fin:0};
    }
    LS.voice=S.voice==="off" ? "read" : "listen";
    return LS;
  }
  function lsStory(i){ const L=lsEnsure(); if(L && L.guided.includes(i)){ L.played.add(i); L.last=i; } }
  function lsCut(){
    const n=S.narr, L=LS;
    if(!L || L.sent || !T || L.tour!==T.id || !n || n.kind!=="story" || !n.audio || n.done) return;
    const pr=player.duration>0 ? player.currentTime/player.duration : 0;
    if(pr<0.8 && L.cuts.length<50) L.cuts.push(n.idx);
  }
  function lsTick(){ if(lsPlayAt && LS && !LS.sent) LS.listen+=(performance.now()-lsPlayAt)/1000; lsPlayAt=0; }
  player.addEventListener("playing",()=>{ lsTick(); if(S.narr && S.narr.audio && LS && !LS.sent) lsPlayAt=performance.now(); });
  ["pause","ended","emptied","abort","error"].forEach(ev=>player.addEventListener(ev,lsTick));
  // framme: skickas när sista berättelsen har talat klart
  function lsFinished(){
    const L=LS; if(!L || L.sent || !T || L.tour!==T.id || L.fin) return;
    L.done=true;
    L.fin=setInterval(()=>{ if(L.sent || LS!==L){ clearInterval(L.fin); return; } if(!S.narr){ clearInterval(L.fin); lsEnd(); } },3000);
  }
  function lsEnd(){
    const L=LS; if(!L || L.sent) return;
    lsTick(); L.sent=true; if(L.fin) clearInterval(L.fin);
    const secs=Math.round((Date.now()-L.t0)/1000);
    if(!L.played.size && secs<10) return;
    const p={sid:L.sid, tour:L.tour, mode:L.mode, nav:L.nav, total:L.total, played:L.played.size, last:L.last, lastN:L.guided.indexOf(L.last)+1,
      // klar = framme med minst hälften av berättelserna (inte bara hoppat till slutet), eller alla berättelser spelade
      done:((L.done && L.played.size*2>=L.total) || (L.total>0 && L.played.size>=L.total)) ? 1 : 0, secs, listen:Math.round(L.listen), cuts:L.cuts.length,
      cutAt:[...new Set(L.cuts)].slice(0,20), lang:LANG, voice:L.voice, kids:KIDS?1:0};
    if(ugcOk===false) return;
    try{
      const body=JSON.stringify(p);
      if(!(navigator.sendBeacon && navigator.sendBeacon("/api/listen",new Blob([body],{type:"text/plain;charset=UTF-8"}))))
        fetch("/api/listen",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body}).catch(()=>{});
    }catch(e){}
  }
  // stängs sidan skickas tillfället; göms den i simuleringsläge också (med GPS fortsätter turen i fickan)
  window.addEventListener("pagehide",()=>lsEnd());
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="hidden" && LS && !LS.sent && !S.gpsOn) lsEnd(); });

  document.body.dataset.view="home";
  // ---- Promenader: praktiskt (barnvagn, toaletter, fika), skattjakt för barn och slutet ----
  function fmtM(m){ return m>=1000 ? (m/1000).toFixed(1).replace(".",LANG==="en"?".":",")+" km" : Math.round(m/10)*10+" m"; }
  function placeLink(lat,lon,name){ return IOS ? "https://maps.apple.com/?ll="+lat+","+lon+"&q="+encodeURIComponent(name) : "https://www.google.com/maps/search/?api=1&query="+lat+","+lon; }
  const ACC_TXT={ja:"ja",delvis:"delvis",nej:"nej"};
  function placeItem(ul,ic,txt,sub,lat,lon){
    const li=document.createElement("li"), a=document.createElement("a");
    a.href=placeLink(lat,lon,txt); a.target="_blank"; a.rel="noopener"; label(a,ic,txt);
    const s=document.createElement("small"); s.textContent=sub; a.appendChild(s); li.appendChild(a); ul.appendChild(li);
  }
  function buildPractical(){
    const box=$("waPrac"); box.textContent="";
    const a=T.access, p=T.practical, hasQuiz=T.stops.some(s=>s.quiz);
    if(T.mode!=="walk" || (!a && !p && !hasQuiz)){ box.hidden=true; return; }
    box.hidden=false;
    if(a){
      const row=document.createElement("div"); row.className="wa-acc";
      [["pram","pram",tr("Barnvagn")],["wheelchair","wheelchair",tr("Rullstol")]].forEach(([k,ic,n])=>{
        if(!a[k]) return; const sp=document.createElement("span"); sp.className="acc acc-"+a[k]; label(sp,ic,n+": "+tr(ACC_TXT[a[k]]||a[k])); row.appendChild(sp); });
      if(a.hilly){ const sp=document.createElement("span"); sp.className="acc"; label(sp,"stairs",tr("Backar")); row.appendChild(sp); }
      box.appendChild(row);
      const note=LANG==="en"?a.note_en:a.note;
      if(note){ const n=document.createElement("p"); n.className="wa-note"; n.textContent=note; box.appendChild(n); }
    }
    if(p){
      const items=[];
      (p.toilets||[]).forEach(x=>items.push({m:x.m, ic:"wc", t:(x.name||tr("Toalett"))+(x.fee===true?" · "+tr("avgift"):"")+(x.wheelchair==="yes"?" · "+tr("tillgänglig"):""), lat:x.lat, lon:x.lon}));
      (p.cafes||[]).forEach(x=>items.push({m:x.m, ic:"coffee", t:x.name, lat:x.lat, lon:x.lon}));
      (p.steps||[]).forEach(x=>items.push({m:x.m, ic:"stairs", t:tr("Trappa")+(x.n?" · "+x.n+tr(" steg"):"")+(x.ramp?" · "+tr("med ramp"):""), lat:x.lat, lon:x.lon}));
      if(items.length){
        const cnt=(arr,one,many)=>arr&&arr.length ? arr.length+" "+tr(arr.length===1?one:many) : null;
        const d=document.createElement("details"); d.className="wa-more";
        const su=document.createElement("summary");
        su.textContent=tr("Längs vägen: ")+[cnt(p.toilets,"toalett","toaletter"),cnt(p.cafes,"kafé","kaféer"),cnt(p.steps,"trappa","trappor")].filter(Boolean).join(" · ");
        const ul=document.createElement("ul"); ul.className="place-list";
        items.sort((x,y)=>x.m-y.m).forEach(x=>placeItem(ul,x.ic,x.t,fmtM(x.m)+tr(" från start"),x.lat,x.lon));
        const src=document.createElement("small"); src.className="muted"; src.textContent=tr("Källa: ")+"OpenStreetMap";
        d.append(su,ul,src); box.appendChild(d);
      }
    }
    if(hasQuiz){
      const q=document.createElement("div"); q.className="wa-quiz";
      const t=document.createElement("span"); label(t,"trophy",KIDS ? tr("Skattjakt: en fråga vid varje punkt.") : tr("Med barn? Slå på barnläget för en skattjakt med en fråga vid varje punkt."));
      q.appendChild(t);
      if(!KIDS){ const b=document.createElement("button"); b.type="button"; b.className="btn"; label(b,"smile",tr("Barnläge")); b.addEventListener("click",()=>{ setKids(true); buildPractical(); S.shownKey=""; render(); }); q.appendChild(b); }
      box.appendChild(q);
    }
  }
  // skattjakt: en fråga per punkt i barnläget; svaren sparas per promenad (index för valt svar)
  let QZ={}; try{ QZ=JSON.parse(localStorage.getItem("hp_quiz")||"{}")||{}; }catch(e){}
  function quizSave(){ try{ localStorage.setItem("hp_quiz",JSON.stringify(QZ)); }catch(e){} }
  const quizOn=()=>!!(T && T.mode==="walk" && KIDS && T.stops.some(s=>s.quiz));
  function quizScore(){
    const all=T.stops.map((s,i)=>({s,i})).filter(o=>o.s.quiz), A=QZ[T.id]||{};
    return {right:all.filter(o=>A[o.i]===o.s.quiz.c).length, answered:all.filter(o=>A[o.i]!=null).length, total:all.length};
  }
  function showQuiz(V){
    const box=$("quiz"), st=V && V.kind==="stop" && T ? T.stops[V.i] : null;
    if(!quizOn() || !st || !st.quiz){ box.hidden=true; box.dataset.k=""; return; }
    const k=T.id+"|"+V.i+"|"+LANG; if(box.dataset.k===k) return;
    box.dataset.k=k; box.hidden=false; box.textContent="";
    const q=st.quiz, en=LANG==="en" && q.q_en, alts=en?q.a_en:q.a;
    const h=document.createElement("b"); h.className="quiz-h"; label(h,"trophy",tr("Skattjakt"));
    const p=document.createElement("p"); p.className="quiz-q"; p.textContent=en?q.q_en:q.q;
    const hint=document.createElement("small"); hint.className="muted"; // "Lyssnade du på guiden?" bara när svaret finns i texten guiden faktiskt läser (barnversionen i barnläget)
    const heard=((storyOf(st).text||"").toLowerCase()).includes(String(alts[q.c]).toLowerCase().replace(/[.!]+$/,""));
    hint.textContent=q.how==="look"?tr("Titta dig omkring!"):heard?tr("Lyssnade du på guiden?"):tr("Gissa om du inte vet!");
    const opts=document.createElement("div"); opts.className="quiz-a";
    const res=document.createElement("p"); res.className="quiz-r"; res.setAttribute("aria-live","polite");
    const mark=pick=>{
      [...opts.children].forEach((b,i)=>{ b.disabled=true; b.classList.toggle("right",i===q.c); b.classList.toggle("wrong",i===pick && pick!==q.c); });
      const sc=quizScore();
      res.textContent=(pick===q.c ? tr("Rätt! ") : tr("Nästan! Rätt svar: ")+alts[q.c]+". ")+sc.right+tr(" av ")+sc.total+tr(" rätt hittills.");
      // har guiden inte sagt svaret: visa meningen ur berättelsen där det står
      if(!heard && q.how!=="look"){
        const full=(LANG==="en" && st.story_en) ? st.story_en : st.story, a=String(alts[q.c]).toLowerCase().replace(/[.!]+$/,"");
        const sent=(full||"").split(/(?<=[.!?])\s+/).find(x=>x.toLowerCase().includes(a));
        fact.hidden=!sent; fact.textContent=sent||"";
      }
    };
    const fact=document.createElement("p"); fact.className="quiz-fact"; fact.hidden=true;
    alts.forEach((t,i)=>{ const b=document.createElement("button"); b.type="button"; b.className="btn"; b.textContent=t;
      b.addEventListener("click",()=>{ (QZ[T.id]=QZ[T.id]||{})[V.i]=i; quizSave(); mark(i); if(i===q.c && navigator.vibrate) navigator.vibrate(60); });
      opts.appendChild(b); });
    box.append(h,p,hint,opts,res,fact);
    const prev=(QZ[T.id]||{})[V.i]; if(prev!=null) mark(prev);
  }
  // framme: hem härifrån, fika vid målet och promenader som börjar nära
  function walkEndUpdate(finished){
    const box=$("walkEnd"), show=!!(finished && T && T.mode==="walk" && !T.round);
    if(!show){ box.hidden=true; box.dataset.k=""; return; }
    if(box.dataset.k===T.id+"|"+LANG) return;
    box.dataset.k=T.id+"|"+LANG; box.hidden=false; box.textContent="";
    const end=T.stops[T.stops.length-1];
    const h=document.createElement("h3"); if(T.season==="jul") label(h,"tree",tr("God jul – du är framme!")); else label(h,"check",tr("Bra gått – du är framme!"));
    const sum=document.createElement("p"); sum.className="muted small"; sum.textContent=kmTxt(T.km)+" · "+guided.length+tr(" berättelser");
    box.append(h,sum);
    if(quizOn()){ const sc=quizScore(); if(sc.answered){ const q=document.createElement("p"); q.className="we-quiz"; label(q,"trophy",tr("Skattjakten: ")+sc.right+tr(" av ")+sc.total+tr(" rätt")+(sc.right===sc.total?" – "+tr("alla rätt!"):"")); box.appendChild(q); } }
    const sec=(ic,title)=>{ const d=document.createElement("div"); d.className="we-sec"; const b=document.createElement("h4"); label(b,ic,title); d.appendChild(b); box.appendChild(d); return d; };
    const deps=sec("pin",tr("Hem härifrån")); const dl=document.createElement("div"); dl.className="we-deps"; deps.appendChild(dl); weDeps(dl,end);
    const fika=(T.practical&&T.practical.end)||[];
    if(fika.length){ const f=sec("coffee",tr("Fika eller mat nära målet")); const ul=document.createElement("ul"); ul.className="place-list";
      fika.forEach(x=>placeItem(ul,x.kind==="restaurant"?"pin":"coffee",x.name,x.d+" m · "+tr({cafe:"kafé",restaurant:"restaurang",ice_cream:"glass"}[x.kind]||x.kind),x.lat,x.lon)); f.appendChild(ul); }
    const nxt=(T.next_walks||[]).filter(w=>byId[w.id]);
    if(nxt.length){ const m=sec("walk",tr("Orkar du mer?")); nxt.forEach(w=>{ const e=byId[w.id], b=document.createElement("button"); b.type="button"; b.className="we-next";
      label(b,e.ghost||/spok/.test(w.id)?"ghost":"walk",nameOf(e)); const sm=document.createElement("small"); sm.textContent=tr("Börjar ")+w.d+tr(" m härifrån")+" · "+walkMeta(e); b.appendChild(sm);
      b.addEventListener("click",()=>{ location.hash=w.id; }); m.appendChild(b); }); }
  }
  async function weDeps(el,p){
    const c=CITY_CENTERS.find(c=>c.city===T.city); if(!c){ el.parentNode.hidden=true; return; }
    el.textContent=tr("Hämtar avgångar…");
    try{
      const r=await fetch(c.api+"?op=nearby&lat="+p.lat.toFixed(5)+"&lon="+p.lon.toFixed(5));
      if(!(r.headers.get("content-type")||"").includes("json")) throw new Error("ingen server");
      const j=await r.json(); if(!r.ok) throw new Error(j.error);
      const now=Date.now(), rows=[];
      (j.lines||[]).forEach(l=>{
        const w=l.walk!=null ? l.walk : (l.dist!=null ? Math.round(l.dist*1.35) : 0), wmin=Math.max(1,Math.round(w/75));
        const t=(l.times||[l.time]).map(x=>Date.parse(x)).filter(x=>isFinite(x) && (x-now)/60000>=wmin-1)[0];
        if(t) rows.push({l, w, wmin, t, id:findTour(c.city,l.mode,l.line,l.direction)});
      });
      el.textContent="";
      if(!rows.length){ el.textContent=tr("Inga avgångar den närmaste timmen."); return; }
      rows.sort((a,b)=>a.w-b.w || a.t-b.t);
      const stop=rows[0].l.stop, hd=document.createElement("small"); hd.className="muted";
      hd.textContent=stop.split(",")[0]+" · "+rows[0].wmin+tr(" min promenad"); el.appendChild(hd);
      rows.filter(r=>r.l.stop===stop).sort((a,b)=>a.t-b.t).slice(0,5).forEach(r=>{
        const b=document.createElement("button"); b.type="button"; b.className="we-dep";
        const n=document.createElement("span"); n.className="badge"; putBadge(n,r.l.line); if(r.id) paintNum(n,byId[r.id].color);
        const to=document.createElement("span"); to.className="nd-to"; to.textContent=tr("mot ")+r.l.direction;
        const m=document.createElement("span"); m.className="nd-min"; const mm=Math.round((r.t-now)/60000); m.textContent=mm<1?tr("Nu"):mm+" min";
        b.append(n,to,m);
        if(r.id) b.addEventListener("click",()=>{ location.hash=r.id; }); else b.disabled=true;
        el.appendChild(b);
      });
    }catch(e){ el.textContent=tr("Kunde inte hämta avgångar just nu."); }
  }
  Object.assign(EN_UI,{"Barnvagn":"Pram","Rullstol":"Wheelchair","ja":"yes","delvis":"partly","nej":"no","Backar":"Hills","Toalett":"Toilet","avgift":"fee","tillgänglig":"accessible","Trappa":"Stairs"," steg":" steps","med ramp":"with ramp","Längs vägen: ":"Along the way: ","toalett":"toilet","toaletter":"toilets","kafé":"café","kaféer":"cafés","trappa":"flight of stairs","trappor":"flights of stairs"," från start":" from the start","Skattjakt: en fråga vid varje punkt.":"Treasure hunt: one question at every point.","Med barn? Slå på barnläget för en skattjakt med en fråga vid varje punkt.":"With kids? Turn on kids mode for a treasure hunt with a question at every point.","Skattjakt":"Treasure hunt","Titta dig omkring!":"Look around!","Lyssnade du på guiden?":"Did you listen to the guide?","Gissa om du inte vet!":"Have a guess if you don't know!","Rätt! ":"Correct! ","Nästan! Rätt svar: ":"Nearly! The answer is: "," rätt hittills.":" right so far.","Bra gått – du är framme!":"Well walked – you made it!","Skattjakten: ":"Treasure hunt: "," rätt":" right","alla rätt!":"all correct!","Hem härifrån":"Getting home","Fika eller mat nära målet":"Coffee or food near the finish","restaurang":"restaurant","glass":"ice cream","Orkar du mer?":"Up for more?","Börjar ":"Starts "," m härifrån":" m from here","Hämtar avgångar…":"Fetching departures…","Nu":"Now"});
  // ---- Spela in en promenad: resenären spelar in sin egen promenad och skickar den för granskning (lib/walks_ugc.mjs) ----
  // Utkastet (sträckan, platserna och texterna) sparas i IndexedDB efter varje ändring, bilderna som Blobbar i en egen tabell.
  // Går IndexedDB inte att använda sparas utkastet (utan bilder) i localStorage.
  Object.assign(EN_UI,{"Spela in din promenad":"Record your walk","Dela din bästa promenadsträcka":"Share your favourite walking route",
    "Spela in en promenad":"Record a walk","Tillbaka till startsidan":"Back to the start page","Karta över din promenad":"Map of your walk",
    "Följ mig":"Follow me","Sträcka":"Distance","Tid":"Time","Platser":"Places","Dina platser":"Your places",
    "Gå din favoritpromenad och spela in vägen. Tryck på Markera här vid varje plats du vill berätta om – skriv, prata in eller ta en bild.":"Walk your favourite route and record the way. Tap Mark here at every place you want to tell people about – type, dictate or take a photo.",
    "Inspelningen sparas i telefonen hela tiden, även om appen stängs. Du väljer själv var den börjar och slutar.":"The recording is saved on your phone all the time, even if the app closes. You decide where it starts and ends.",
    "Inspelningen är pausad. Tryck Fortsätt när du vill spela in igen.":"The recording is paused. Tap Resume when you want to record again.",
    "Släng inspelningen":"Discard the recording","Starta inspelning":"Start recording","Markera här":"Mark here","Avsluta":"Finish",
    "Pausa":"Pause","Fortsätt":"Resume","Granska och skicka":"Review and send","Fortsätt spela in":"Continue recording",
    "Vad heter promenaden?":"What is the walk called?","Varför ska man gå den här?":"Why should people walk it?","Stad":"City","Annan ort":"Other place",
    "Berättat av (valfritt, visas om promenaden publiceras)":"Told by (optional, shown if the walk is published)","E-post (valfritt)":"Email (optional)",
    "Används bara om vi har frågor om promenaden. Den visas aldrig.":"Only used if we have questions about the walk. It is never shown.",
    "Jag godkänner att texterna och bilderna publiceras i Hoppa på. Jag har tagit bilderna själv eller har rätt att dela dem.":"I agree that the texts and photos may be published in Hoppa på. I took the photos myself or have the right to share them.",
    "Allt granskas innan något visas. Platsinformation i bilderna tas bort.":"Everything is reviewed before anything is shown. Location data is removed from the photos.",
    "Skicka promenaden":"Send the walk","Tack för din promenad!":"Thank you for your walk!","Skicka bilderna igen":"Send the photos again",
    "Till startsidan":"To the start page","Släng bilderna":"Discard the photos","Stäng":"Close","Vad heter platsen?":"What is this place called?",
    "Berätta":"Tell us","Vad ska man se här? Vad har hänt här?":"What should people look at here? What happened here?",
    "Bilder (högst 3)":"Photos (up to 3)","Ta foto":"Take photo","Välj bild":"Choose photo","Platsinformation i bilderna tas bort.":"Location data is removed from the photos.",
    "Klar":"Done","Ta bort platsen":"Remove this place","Plats ":"Place ","Prata in":"Dictate","Lyssnar… tryck för att sluta":"Listening… tap to stop",
    "Mikrofonen fick inte användas.":"The microphone wasn't allowed.","Spelar in":"Recording","Pausad":"Paused","Granska":"Review",
    "Söker GPS…":"Looking for GPS…","GPS ±":"GPS ±","Svag GPS-signal (±":"Weak GPS signal (±"," m). Väntar på bättre…":" m). Waiting for a better one…",
    "Appen får inte använda din position. Tillåt plats för sidan i webbläsarens inställningar.":"The app isn't allowed to use your location. Allow location for this site in your browser settings.",
    "Telefonen saknar GPS.":"This phone has no GPS.","Väntar på din position…":"Waiting for your position…","Högst 40 platser.":"40 places at most.",
    "Högst 3 bilder per plats.":"3 photos per place at most.","Bilden kunde inte läsas.":"The photo couldn't be read.",
    "Ta bort platsen?":"Remove this place?","Släng hela inspelningen? Det går inte att ångra.":"Discard the whole recording? This can't be undone.",
    "Ändra":"Edit","bild":"photo","bilder":"photos","plats":"place","platser":"places",
    "Ge promenaden ett namn.":"Give the walk a name.","Kryssa i att texterna och bilderna får publiceras.":"Tick the box to agree that the texts and photos may be published.",
    "Markera minst en plats längs vägen.":"Mark at least one place along the way.","Sträckan är för kort. Gå en bit med inspelningen igång.":"The route is too short. Walk a bit with the recording on.",
    "Skickar promenaden…":"Sending the walk…","Skickar bilder ":"Sending photos "," av ":" of ",
    "Ingen kontakt med nätet. Promenaden är sparad i telefonen – försök igen när du har täckning.":"No connection. The walk is saved on your phone – try again when you have coverage.",
    "Det går inte att skicka just nu. Promenaden är sparad i telefonen – försök igen senare.":"It can't be sent right now. The walk is saved on your phone – try again later.",
    "Du har skickat många promenader i dag. Försök igen i morgon.":"You've sent a lot of walks today. Please try again tomorrow.",
    "Något stämmer inte: ":"Something isn't right: ","Försök igen":"Try again",
    "Vi läser den och hör av oss om vi har frågor. Godkända promenader kan bli en del av Hoppa på.":"We'll read it and get in touch if we have questions. Approved walks may become part of Hoppa på.",
    "Promenaden är skickad, men bilderna kunde inte skickas just nu. De ligger kvar i telefonen, så du kan försöka igen senare.":"The walk has been sent, but the photos couldn't be sent right now. They're still on your phone, so you can try again later.",
    "Bilderna är skickade.":"The photos have been sent.","Bilderna kan inte längre skickas.":"The photos can no longer be sent.",
    "Fortsätt din inspelning":"Continue your recording","Bilder väntar på att skickas":"Photos waiting to be sent","Tryck för att försöka igen":"Tap to try again","Ta bort":"Remove",
    "Avbryt":"Cancel","Lägg till plats":"Add a place","Ångra":"Undo","Så här blir promenaden":"Preview the walk",
    "Dra en siffra på kartan för att flytta platsen.":"Drag a number on the map to move the place.",
    "Tryck på en del av vägen för att välja mellan gator och stigar eller din inspelade väg.":"Tap a part of the route to choose between streets and paths or your recorded way.",
    "Var börjar och slutar promenaden?":"Where does the walk start and end?","Start":"Start","Slut":"End","Ta bort dem":"Remove them",
    "Flytta på kartan":"Move on the map","Kvar: ":"Kept: ","1 plats ligger utanför den del du sparar.":"1 place is outside the part you keep.",
    " platser ligger utanför den del du sparar.":" places are outside the part you keep.","Utanför den del du sparar":"Outside the part you keep",
    "Tryck på kartan där den nya platsen ska vara.":"Tap the map where the new place should be.","Tryck på kartan där platsen ska vara.":"Tap the map where the place should be.",
    "Hämtar gångvägen…":"Fetching the walking route…",
    "Gångvägen kunde inte visas just nu. Det gör inget – promenaden går att skicka ändå.":"The walking route can't be shown right now. That's fine – you can still send the walk.",
    "Gångväg ":"Walking route ","gator":"streets","din väg":"your way","Din väg":"Your way","Mål":"Finish",
    "Följ gator och stigar":"Follow streets and paths","Följ min inspelade väg":"Follow my recorded way",
    "Flytta upp":"Move up","Flytta ned":"Move down","Tillagd i efterhand":"Added afterwards"," Tryck för att byta.":" Tap to switch."});

  const REC={hist:[],mode:null,rt:null,rtBusy:false,rtFail:false,sliding:false,trimSnap:null,drag:0,cl:null,focus:null,open:false,jumps:0,watch:null,seg:null,last:null,lastT:0,wake:null,timer:0,map:null,rmap:null,follow:true,edit:null,urls:[],sr:null,srOn:false,busy:false};
  let RD=null;   // utkastet
  const REC_MAX_TRACK=20000, REC_MAX_PTS=40, REC_MIN_STEP=5, REC_MAX_ACC=40;
  // ---- lagring ----
  let recIdbP=null;
  function recIdb(){
    if(!recIdbP) recIdbP=new Promise((res,rej)=>{ try{ const o=indexedDB.open("hp_rec",1);
      o.onupgradeneeded=()=>{ const d=o.result; if(!d.objectStoreNames.contains("kv")) d.createObjectStore("kv"); if(!d.objectStoreNames.contains("photos")) d.createObjectStore("photos"); };
      o.onsuccess=()=>res(o.result); o.onerror=()=>rej(o.error); }catch(e){ rej(e); } });
    return recIdbP;
  }
  function recTx(store,mode,fn){ return recIdb().then(d=>new Promise((res,rej)=>{ const tx=d.transaction(store,mode), r=fn(tx.objectStore(store));
    tx.oncomplete=()=>res(r&&r.result); tx.onerror=()=>rej(tx.error); tx.onabort=()=>rej(tx.error); })); }
  let recSaveQ=Promise.resolve();
  function recSave(){
    if(!RD) return recSaveQ;
    if(REC.seg){ const now=Date.now(); RD.elapsed+=now-REC.seg; REC.seg=now; }
    RD.saved=Date.now();
    const copy=JSON.parse(JSON.stringify(RD));
    recSaveQ=recSaveQ.then(()=>recTx("kv","readwrite",st=>st.put(copy,"draft")).then(()=>{ try{ localStorage.removeItem("hp_rec"); }catch(e){} })
      .catch(()=>{ try{ localStorage.setItem("hp_rec",JSON.stringify(copy)); }catch(e){} }));
    recCardUpdate();
    return recSaveQ;
  }
  function recLoad(){
    let ls=null; try{ ls=JSON.parse(localStorage.getItem("hp_rec")||"null"); }catch(e){}
    return recTx("kv","readonly",st=>st.get("draft")).then(d=>{ const a=d||null; return a && (!ls || (a.saved||0)>=(ls.saved||0)) ? a : ls; }).catch(()=>ls);
  }
  async function recClear(){
    RD=null; recCardUpdate();
    try{ localStorage.removeItem("hp_rec"); }catch(e){}
    try{ await recTx("kv","readwrite",st=>st.delete("draft")); await recTx("photos","readwrite",st=>st.clear()); }catch(e){}
  }
  const recPutPhoto=(id,blob)=>recTx("photos","readwrite",st=>st.put(blob,id));
  const recGetPhoto=id=>recTx("photos","readonly",st=>st.get(id)).catch(()=>null);
  const recDelPhoto=id=>recTx("photos","readwrite",st=>st.delete(id)).catch(()=>{});
  const recNewDraft=()=>({v:1,state:"new",created:Date.now(),saved:0,elapsed:0,dist:0,track:[],points:[],meta:{title:"",desc:"",city:"",credit:"",email:""},sub:null});
  const recId=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);

  // ---- hjälpare ----
  const recHav=(a,b)=>{ const R=6371000, k=Math.PI/180, dLa=(b[0]-a[0])*k, dLo=(b[1]-a[1])*k;
    const h=Math.sin(dLa/2)**2+Math.cos(a[0]*k)*Math.cos(b[0]*k)*Math.sin(dLo/2)**2; return 2*R*Math.asin(Math.min(1,Math.sqrt(h))); };
  const r6=x=>Math.round(x*1e6)/1e6;
  function recDistTxt(m){ if(m<1000) return Math.round(m)+" m"; const k=(m/1000).toFixed(m<10000?2:1); return (LANG==="en"?k:k.replace(".",","))+" km"; }
  function recTimeTxt(ms){ const s=Math.floor(ms/1000), h=Math.floor(s/3600), m=Math.floor(s/60)%60, ss=String(s%60).padStart(2,"0"); return h ? h+":"+String(m).padStart(2,"0")+":"+ss : m+":"+ss; }
  const recElapsed=()=>RD ? RD.elapsed+(REC.seg?Date.now()-REC.seg:0) : 0;
  const recCount=(n,one,many)=>n+" "+tr(n===1?one:many);
  let recToastT=0;
  function recToast(t){ const e=$("recToast"); e.textContent=t; e.hidden=false; e.classList.remove("show"); void e.offsetWidth; e.classList.add("show"); clearTimeout(recToastT); recToastT=setTimeout(()=>{ e.hidden=true; },4000); }
  function recCityOf(track){
    if(!track.length) return pick.city||"Göteborg";
    const m=track[track.length>>1];
    const c=CITY_CENTERS.map(c=>({city:c.city,d:recHav(m,[c.lat,c.lon])})).sort((a,b)=>a.d-b.d)[0];
    return c.d<60000 ? c.city : "Annan";
  }

  // ---- karta: MapLibre som turerna, med en enkel SVG-karta tills (eller om) den inte laddas ----
  function recMapMake(boxId,svgId,live){
    const M={gl:null,ready:false,d:{track:[],points:[],cur:null},lastPan:0,fitted:false,mk:new Map(),inv:null,dragging:false};
    const svgEl=$(svgId);
    const dark=isDark(), WALK=dark?"#5fb98c":"#2f6b4f", MINE=dark?"#c39bf0":"#8e4ec6";
    function drawSvg(){
      const d=M.d, all=d.track.map(p=>[p[0],p[1]]).concat(d.points.map(p=>[p.lat,p.lon])); if(d.cur) all.push([d.cur.lat,d.cur.lon]);
      (d.cut||[]).forEach(l=>l.forEach(p=>all.push([p[0],p[1]])));
      svgEl.textContent=""; const W=400,H=300,pad=24;
      if(!all.length){ const t=document.createElementNS(NS,"text"); t.setAttribute("x",W/2); t.setAttribute("y",H/2); t.setAttribute("text-anchor","middle"); t.setAttribute("fill","currentColor"); t.setAttribute("opacity",".45"); t.setAttribute("font-size","14"); t.textContent=tr("Väntar på din position…"); svgEl.appendChild(t); return; }
      const lat0=all[0][0], kx=Math.cos(lat0*Math.PI/180);
      let x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity; all.forEach(([a,b])=>{ const x=b*kx, y=-a; x0=Math.min(x0,x); x1=Math.max(x1,x); y0=Math.min(y0,y); y1=Math.max(y1,y); });
      const span=Math.max(x1-x0,y1-y0,0.0015), s=Math.min((W-2*pad)/Math.max(x1-x0,span*0.2,1e-9),(H-2*pad)/Math.max(y1-y0,span*0.2,1e-9));
      const cx=(x0+x1)/2, cy=(y0+y1)/2, P=(a,b)=>[(W/2+(b*kx-cx)*s).toFixed(1),(H/2+(-a-cy)*s).toFixed(1)];
      M.inv=(x,y)=>[-((y-H/2)/s+cy),((x-W/2)/s+cx)/kx];   // vyns koordinater → [lat,lon] (för att trycka på SVG-kartan)
      const mk=(tag,at)=>{ const e=document.createElementNS(NS,tag); for(const k in at) e.setAttribute(k,at[k]); svgEl.appendChild(e); return e; };
      const PL=l=>l.map(p=>P(p[0],p[1]).join(",")).join(" ");
      (d.cut||[]).forEach(l=>{ if(l.length>1) mk("polyline",{points:PL(l),fill:"none",stroke:"#e5484d","stroke-width":3,"stroke-linejoin":"round",opacity:.3,"stroke-dasharray":"2 5"}); });
      if(d.track.length>1){ const pts=PL(d.track);
        mk("polyline",{points:pts,fill:"none",stroke:"#ffffff","stroke-width":7,"stroke-linejoin":"round","stroke-linecap":"round",opacity:.8});
        mk("polyline",{points:pts,fill:"none",stroke:"#e5484d","stroke-width":4,"stroke-linejoin":"round","stroke-linecap":"round",opacity:d.dim?.45:1}); }
      (d.segs||[]).forEach(g=>{ if(g.line.length<2) return; const e=mk("polyline",{points:PL(g.line),fill:"none",stroke:g.mode==="track"?MINE:WALK,"stroke-width":g.mode==="track"?4.5:4,"stroke-linejoin":"round","stroke-linecap":"round",...(g.mode==="track"?{}:{"stroke-dasharray":"7 6"})});
        e.dataset.seg=g.key; e.style.cursor="pointer"; });
      (d.ends||[]).forEach((p,i)=>{ if(!p) return; const [x,y]=P(p[0],p[1]); mk("circle",{cx:x,cy:y,r:6,fill:i?"#111b1f":WALK,stroke:"#fff","stroke-width":2.5}); });
      d.points.forEach((p,i)=>{ const [x,y]=P(p.lat,p.lon); const c=mk("circle",{cx:x,cy:y,r:11,fill:p.added?"#1f6f85":"#0d2a33",stroke:d.out&&d.out.has(p.id)?"#f5a524":"#fff","stroke-width":2});
        const t=mk("text",{x,y:(+y+4).toFixed(1),"text-anchor":"middle","font-size":11,"font-weight":800,fill:"#fff"}); t.textContent=String(i+1);
        if(d.edit){ c.dataset.pt=p.id; t.dataset.pt=p.id; c.style.cursor=t.style.cursor="pointer"; } });
      if(d.cur){ const [x,y]=P(d.cur.lat,d.cur.lon); mk("circle",{cx:x,cy:y,r:13,fill:"rgba(42,125,225,.25)"}); mk("circle",{cx:x,cy:y,r:7,fill:"#2a7de1",stroke:"#fff","stroke-width":3}); }
    }
    const FC=f=>({type:"FeatureCollection",features:f});
    const LS=(l,pr={})=>({type:"Feature",geometry:{type:"LineString",coordinates:l.map(p=>[p[1],p[0]])},properties:pr});
    const PT=(p,pr={})=>({type:"Feature",geometry:{type:"Point",coordinates:[p[1],p[0]]},properties:pr});
    function glData(){
      const d=M.d, g=M.gl;
      g.getSource("rt").setData(FC(d.track.length>1?[LS(d.track)]:[]));
      g.getSource("rp").setData(FC(d.edit?[]:d.points.map((p,i)=>({type:"Feature",geometry:{type:"Point",coordinates:[p.lon,p.lat]},properties:{n:String(i+1)}}))));
      g.getSource("rc").setData(FC(d.cur?[{type:"Feature",geometry:{type:"Point",coordinates:[d.cur.lon,d.cur.lat]},properties:{}}]:[]));
      if(live) return;
      // granskning: bortklippta delar svagt, gångvägen streckad, "din väg" heldragen, start och mål, platserna som flyttbara markörer
      try{ g.setPaintProperty("rt-line","line-opacity",d.dim?.45:1); }catch(e){}
      const segs=d.segs||[];
      g.getSource("rx").setData(FC((d.cut||[]).filter(l=>l.length>1).map(l=>LS(l))));
      g.getSource("rr").setData(FC(segs.filter(x=>x.mode!=="track"&&x.line.length>1).map(x=>LS(x.line,{key:x.key}))));
      g.getSource("rm").setData(FC(segs.filter(x=>x.mode==="track"&&x.line.length>1).map(x=>LS(x.line,{key:x.key}))));
      g.getSource("rml").setData(FC(segs.filter(x=>x.mode==="track"&&x.line.length>1).map(x=>PT(x.line[x.line.length>>1],{t:tr("Din väg")}))));
      g.getSource("rh").setData(FC(segs.filter(x=>x.line.length>1).map(x=>LS(x.line,{key:x.key}))));
      g.getSource("rs").setData(FC((d.ends||[]).filter(Boolean).map((p,i)=>PT(p,{end:i?1:0}))));
      syncMk();
    }
    // platserna som HTML-markörer: stor yta att ta i, dra för att flytta, tryck för att ändra
    function syncMk(){
      const d=M.d, seen=new Set();
      (d.edit?d.points:[]).forEach((p,i)=>{
        seen.add(p.id); let m=M.mk.get(p.id);
        if(!m){
          const el=document.createElement("div"); el.className="rp-mk"; el.tabIndex=0; el.setAttribute("role","button"); el.appendChild(document.createElement("span"));
          const id=p.id;
          m=new maplibregl.Marker({element:el,draggable:true}).setLngLat([p.lon,p.lat]).addTo(M.gl);
          m.on("dragstart",()=>{ M.dragging=true; REC.drag=Date.now(); recPush(); el.classList.add("drag"); });
          m.on("dragend",()=>{ M.dragging=false; REC.drag=Date.now(); el.classList.remove("drag"); const ll=m.getLngLat(); recMoveTo(id,ll.lat,ll.lng,true); });
          const open=()=>{ if(Date.now()-REC.drag<400) return; const q=RD&&RD.points.find(x=>x.id===id); if(q) recEditPoint(q); };
          el.addEventListener("click",e=>{ e.stopPropagation(); open(); });
          el.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); open(); } });
          M.mk.set(id,m);
        }
        const el=m.getElement(); el.firstChild.textContent=String(i+1);
        el.classList.toggle("added",!!p.added); el.classList.toggle("out",!!(d.out&&d.out.has(p.id)));
        el.setAttribute("aria-label",tr("Plats ")+(i+1)+(p.name?": "+p.name:""));
        if(!M.dragging) m.setLngLat([p.lon,p.lat]);
      });
      for(const [id,m] of M.mk) if(!seen.has(id)){ m.remove(); M.mk.delete(id); }
    }
    function fit(){
      if(!M.ready) return; const d=M.d, b=new maplibregl.LngLatBounds(); let n=0;
      d.track.forEach(p=>{ b.extend([p[1],p[0]]); n++; }); d.points.forEach(p=>{ b.extend([p.lon,p.lat]); n++; }); (d.cut||[]).forEach(l=>l.forEach(p=>{ b.extend([p[1],p[0]]); n++; }));
      if(n>1) M.gl.fitBounds(b,{padding:36,duration:0,maxZoom:17}); else if(n===1) M.gl.jumpTo({center:b.getCenter(),zoom:16});
    }
    M.set=(d)=>{ M.d=d; drawSvg(); if(!M.ready) return; glData();
      if(live){ if(d.cur && REC.follow && Date.now()-M.lastPan>2500){ M.lastPan=Date.now(); M.gl.easeTo({center:[d.cur.lon,d.cur.lat],zoom:Math.max(M.gl.getZoom(),16),duration:600}); } }
      else if(!M.fitted){ M.fitted=true; fit(); } };
    M.remove=()=>{ M.mk.forEach(m=>{ try{ m.remove(); }catch(e){} }); M.mk.clear(); try{ M.gl && M.gl.remove(); }catch(e){} M.gl=null; M.ready=false; };
    if(!live) svgEl.addEventListener("click",e=>{   // SVG-kartan (om MapLibre inte laddas): tryck på en plats, en del av vägen eller kartan
      const t=e.target, pid=t.dataset&&t.dataset.pt, sk=t.dataset&&t.dataset.seg;
      if(REC.mode && M.inv){ const pt=svgEl.createSVGPoint(); pt.x=e.clientX; pt.y=e.clientY; const q=pt.matrixTransform(svgEl.getScreenCTM().inverse()); const [la,lo]=M.inv(q.x,q.y); recPlace(la,lo); return; }
      if(pid){ const q=RD&&RD.points.find(x=>x.id===pid); if(q) recEditPoint(q); }
      else if(sk) recSegToggle(sk);
    });
    M.resize=()=>{ try{ M.gl && M.gl.resize(); }catch(e){} };
    drawSvg();
    loadGL().then(()=>{
      if(!REC.open) return;
      const c=CITY_CENTERS.find(c=>c.city===pick.city)||CITY_CENTERS[0];
      let g; try{ g=new maplibregl.Map({container:boxId,style:"https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"),center:[c.lon,c.lat],zoom:13,attributionControl:{compact:true}}); }catch(e){ return; }
      M.gl=g;
      const fail=setTimeout(()=>{ if(!M.ready) M.remove(); },9000);
      if(live) g.on("dragstart",()=>{ REC.follow=false; $("recFollow").hidden=false; });
      g.on("load",()=>{
        clearTimeout(fail);
        try{ g.getStyle().layers.forEach(l=>{ if(l.type==="symbol" && l.layout && l.layout["text-field"]) g.setLayoutProperty(l.id,"text-field",["coalesce",["get","name:sv"],["get","name"]]); }); }catch(e){}
        ["rt","rp","rc"].forEach(id=>g.addSource(id,{type:"geojson",data:FC([])}));
        g.addLayer({id:"rt-case",type:"line",source:"rt",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":isDark()?"#0b1a1f":"#ffffff","line-width":8}});
        g.addLayer({id:"rt-line",type:"line",source:"rt",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":"#e5484d","line-width":4.5}});
        g.addLayer({id:"rc-halo",type:"circle",source:"rc",paint:{"circle-radius":14,"circle-color":"rgba(42,125,225,.25)"}});
        g.addLayer({id:"rc-dot",type:"circle",source:"rc",paint:{"circle-radius":7,"circle-color":"#2a7de1","circle-stroke-color":"#fff","circle-stroke-width":3}});
        g.addLayer({id:"rp-dot",type:"circle",source:"rp",paint:{"circle-radius":12,"circle-color":"#0d2a33","circle-stroke-color":"#ffffff","circle-stroke-width":2}});
        g.addLayer({id:"rp-num",type:"symbol",source:"rp",layout:{"text-field":["get","n"],"text-font":["Noto Sans Bold"],"text-size":12,"text-allow-overlap":true,"text-ignore-placement":true},paint:{"text-color":"#ffffff"}});
        g.on("click","rp-dot",e=>{ const f=e.features&&e.features[0]; if(f && RD && RD.state!=="sent") recEditPoint(RD.points[+f.properties.n-1]); });
        if(!live){
          ["rx","rr","rm","rml","rh","rs"].forEach(id=>g.addSource(id,{type:"geojson",data:FC([])}));
          g.addLayer({id:"rx-line",type:"line",source:"rx",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":"#e5484d","line-width":3.5,"line-opacity":.3,"line-dasharray":[1,2]}},"rt-case");
          g.addLayer({id:"rr-line",type:"line",source:"rr",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":WALK,"line-width":4.5,"line-dasharray":[1.6,1.4]}},"rc-halo");
          g.addLayer({id:"rm-case",type:"line",source:"rm",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":dark?"#0b1a1f":"#ffffff","line-width":8}},"rc-halo");
          g.addLayer({id:"rm-line",type:"line",source:"rm",layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":MINE,"line-width":5}},"rc-halo");
          g.addLayer({id:"rml-t",type:"symbol",source:"rml",layout:{"text-field":["get","t"],"text-font":["Noto Sans Bold"],"text-size":12,"text-offset":[0,-1.3],"text-allow-overlap":true},paint:{"text-color":MINE,"text-halo-color":dark?"#0b1a1f":"#ffffff","text-halo-width":2}});
          g.addLayer({id:"rh",type:"line",source:"rh",paint:{"line-color":"#000","line-width":24,"line-opacity":0}});
          g.addLayer({id:"rs-dot",type:"circle",source:"rs",paint:{"circle-radius":7,"circle-color":["case",["==",["get","end"],1],"#111b1f",WALK],"circle-stroke-color":"#ffffff","circle-stroke-width":3}});
          g.on("click",e=>{
            const t=e.originalEvent&&e.originalEvent.target; if(t && t.closest && t.closest(".rp-mk")) return;
            if(REC.mode){ recPlace(e.lngLat.lat,e.lngLat.lng); return; }
            const f=g.queryRenderedFeatures([[e.point.x-12,e.point.y-12],[e.point.x+12,e.point.y+12]],{layers:["rh"]});
            if(f.length) recSegToggle(f[0].properties.key);
          });
        }
        M.ready=true; svgEl.setAttribute("hidden",""); g.resize(); glData();   // (SVG-element har ingen .hidden-egenskap)
        if(live){ if(M.d.cur) g.jumpTo({center:[M.d.cur.lon,M.d.cur.lat],zoom:16}); else if(M.d.track.length) fit(); } else { M.fitted=true; fit(); }
      });
    }).catch(()=>{});
    return M;
  }
  const recMapData=(live=true)=>({track:RD?RD.track:[],points:RD?RD.points:[],cur:live?REC.last:null});

  // ---- vyn ----
  function recScreen(which){ ["recRecord","recReview","recDone"].forEach(id=>{ $(id).hidden=id!==which; }); window.scrollTo(0,0); }
  function recRender(){
    if(!RD) return;
    const st=RD.state, has=RD.track.length>0||RD.points.length>0;
    $("recDist").textContent=recDistTxt(RD.dist); $("recTime").textContent=recTimeTxt(recElapsed()); $("recCount").textContent=RD.points.length;
    const chip=$("recState"); chip.className="chip"+(st==="rec"?" on":"");
    chip.textContent=st==="rec"?tr("Spelar in"):st==="paused"?tr("Pausad"):st==="review"?tr("Granska"):"";
    $("recIntro").hidden=st!=="new"; $("recPaused").hidden=st!=="paused";
    $("recStart").hidden=st!=="new"; $("recMark").hidden=st==="new"; $("recRow").hidden=st==="new";
    label($("recPause"),st==="rec"?"pause":"play",st==="rec"?tr("Pausa"):tr("Fortsätt"));
    $("recFinish").disabled=!has;
    const box=$("recPts"); box.textContent="";
    RD.points.forEach((p,i)=>{ const b=document.createElement("button"); b.type="button"; b.className="rec-chip";
      const n=document.createElement("i"); n.className="rec-n"; n.textContent=i+1; const t=document.createElement("span"); t.textContent=p.name||tr("Plats ")+(i+1);
      b.append(n,t); b.addEventListener("click",()=>recEditPoint(p)); box.appendChild(b); });
    if(REC.map) REC.map.set(recMapData());
  }
  function recGpsMsg(t,warn){ const e=$("recGps"); e.textContent=t||""; e.classList.toggle("warn",!!warn); }
  function recCardUpdate(){
    const c=$("recCard"); if(!c) return;
    const t=$("recCardT"), s=$("recCardSub");
    c.classList.toggle("pending",!!(RD && RD.state==="sent"));
    if(!RD || RD.state==="new" && !RD.track.length && !RD.points.length){ t.textContent=tr("Spela in din promenad"); s.textContent=tr("Dela din bästa promenadsträcka"); }
    else if(RD.state==="sent"){ t.textContent=tr("Bilder väntar på att skickas"); s.textContent=tr("Tryck för att försöka igen"); }
    else { t.textContent=tr("Fortsätt din inspelning"); s.textContent=recDistTxt(RD.dist)+" · "+recCount(RD.points.length,"plats","platser"); }
  }

  // ---- GPS och skärmlås ----
  function recWakeOn(){ try{ navigator.wakeLock && navigator.wakeLock.request("screen").then(l=>{ REC.wake=l; }).catch(()=>{}); }catch(e){} }
  function recWakeOff(){ try{ REC.wake && REC.wake.release(); }catch(e){} REC.wake=null; }
  document.addEventListener("visibilitychange",()=>{ if(document.visibilityState==="visible" && REC.open && RD && RD.state==="rec") recWakeOn(); });
  function recWatch(){
    if(REC.watch!==null) return;
    if(!navigator.geolocation){ recGpsMsg(tr("Telefonen saknar GPS."),true); return; }
    if(!REC.last) recGpsMsg(tr("Söker GPS…"));
    REC.watch=geoWatch(recFix,recGpsErr,{enableHighAccuracy:true,maximumAge:0,timeout:30000});
  }
  function recUnwatch(){ if(REC.watch!==null){ try{ geoClear(REC.watch); }catch(e){} } REC.watch=null; }
  function recGpsErr(e){
    if(e && e.code===1){ recGpsMsg(tr("Appen får inte använda din position. ")+locDeniedHelp(),true);
      recUnwatch(); if(RD && RD.state==="rec") recPause(); }
    else if(!REC.last) recGpsMsg(tr("Söker GPS…"));
  }
  function recFix(pos){
    const c=pos.coords, acc=Math.round(c.accuracy||999), now=Date.now();
    REC.last={lat:c.latitude,lon:c.longitude,acc,t:now};
    if(acc>REC_MAX_ACC) recGpsMsg(tr("Svag GPS-signal (±")+acc+tr(" m). Väntar på bättre…"),true); else recGpsMsg(tr("GPS ±")+acc+" m");
    if(RD && RD.state==="rec" && acc<=REC_MAX_ACC && RD.track.length<REC_MAX_TRACK){
      const p=[r6(c.latitude),r6(c.longitude),Math.round((now-(RD.created||now))/1000)], prev=RD.track[RD.track.length-1];   // tiden (s) används när spåret städas
      const d=prev ? recHav(prev,p) : 0;
      // hopp som är orimligt snabba till fots (över 15 m/s sedan förra punkten) är troligen GPS-fel
      // (tre sådana i rad betyder i stället att den förra punkten var fel, t.ex. en gammal position när inspelningen startade)
      const fast=prev && REC.lastT && d/Math.max(1,(now-REC.lastT)/1000)>15 && d>60 && ++REC.jumps<3;
      if((!prev || d>=REC_MIN_STEP) && !fast){ RD.track.push(p); RD.dist+=d; REC.lastT=now; REC.jumps=0; recSave(); }
    }
    if(REC.open) recRender();
  }
  function recStart(){
    if(!RD) RD=recNewDraft();
    RD.state="rec"; REC.seg=Date.now(); REC.lastT=0; REC.follow=true; $("recFollow").hidden=true;
    recWatch(); recWakeOn(); recSave(); recRender();
  }
  function recPause(){ if(!RD) return; recSave(); REC.seg=null; RD.state="paused"; recWakeOff(); recSave(); recRender(); }
  function recHere(){
    const L=REC.last, now=Date.now();
    if(L && (L.acc<=REC_MAX_ACC ? now-L.t<60000 : now-L.t<20000)) return {lat:r6(L.lat),lon:r6(L.lon)};
    const t=RD && RD.track[RD.track.length-1]; if(t) return {lat:t[0],lon:t[1]};
    return L ? {lat:r6(L.lat),lon:r6(L.lon)} : null;
  }
  function recMark(){
    if(!RD) return;
    if(RD.points.length>=REC_MAX_PTS){ recToast(tr("Högst 40 platser.")); return; }
    const h=recHere(); if(!h){ recToast(tr("Väntar på din position…")); return; }
    const p={id:recId(),name:"",text:"",lat:h.lat,lon:h.lon,t:Date.now(),photos:[]};
    RD.points.push(p); recSave(); recRender(); recEditPoint(p);
  }
  async function recDiscard(){
    if(!confirm(tr("Släng hela inspelningen? Det går inte att ångra."))) return;
    REC.seg=null; recUnwatch(); recWakeOff(); await recClear(); RD=recNewDraft(); REC.last=null;
    recScreen("recRecord"); recRender(); recGpsMsg("");
  }

  // ---- en plats: namn, text, diktering och bilder ----
  const SR=window.SpeechRecognition||window.webkitSpeechRecognition;
  function recEditPoint(p){
    if(!p || !RD || RD.state==="sent") return;
    REC.edit=p; const i=RD.points.indexOf(p);
    $("rpH").textContent=tr("Plats ")+(i+1);
    $("rpName").value=p.name||""; $("rpText").value=p.text||""; $("rpInterim").textContent="";
    $("rpMicRow").hidden=!SR; recMicUI(); $("rpMove").hidden=RD.state!=="review";
    recThumbs(); const d=$("recPt"); if(!d.open) d.showModal();
  }
  function recPtSave(){ const p=REC.edit; if(!p) return; p.name=$("rpName").value.slice(0,80); p.text=$("rpText").value.slice(0,4000); recSave(); }
  let recPtT=0;
  ["rpName","rpText"].forEach(id=>$(id).addEventListener("input",()=>{ clearTimeout(recPtT); recPtT=setTimeout(recPtSave,400); }));
  $("recPt").addEventListener("close",()=>{ clearTimeout(recPtT); recMicStop(); recPtSave(); REC.edit=null; REC.urls.forEach(u=>URL.revokeObjectURL(u)); REC.urls=[]; recRender(); if(!$("recReview").hidden) recReviewList(); });
  $("rpDel").addEventListener("click",async()=>{
    const p=REC.edit; if(!p || !confirm(tr("Ta bort platsen?"))) return;
    // i granskningen går borttagningen att ångra, så bilderna ligger kvar i telefonen tills promenaden skickas eller slängs
    if(RD.state==="review") recPush(); else p.photos.forEach(recDelPhoto);
    RD.points=RD.points.filter(x=>x!==p); REC.edit=null; recSave(); $("recPt").close();
  });
  $("rpMove").addEventListener("click",()=>{ const p=REC.edit; if(!p) return; $("recPt").close(); recModeSet({k:"move",id:p.id}); });
  async function recThumbs(){
    const p=REC.edit, box=$("rpThumbs"); if(!p) return;
    REC.urls.forEach(u=>URL.revokeObjectURL(u)); REC.urls=[]; box.textContent="";
    $("rpAdd").hidden=p.photos.length>=3;
    for(const id of p.photos){
      const blob=await recGetPhoto(id); if(REC.edit!==p) return;
      const w=document.createElement("div"); w.className="rp-th";
      if(blob){ const im=document.createElement("img"); const u=URL.createObjectURL(blob); REC.urls.push(u); im.src=u; im.alt=""; w.appendChild(im); }
      const x=document.createElement("button"); x.type="button"; x.setAttribute("aria-label",tr("Ta bort")); x.appendChild(icoEl("x"));
      x.addEventListener("click",()=>{ p.photos=p.photos.filter(q=>q!==id); recDelPhoto(id); recSave(); recThumbs(); });
      w.appendChild(x); box.appendChild(w);
    }
  }
  // bilden skalas om till högst 1600 px och sparas som ny JPEG; då försvinner EXIF (bland annat GPS-position) automatiskt
  async function recShrink(file){
    let src=null, w=0, h=0, done=()=>{};
    try{ const bm=await createImageBitmap(file,{imageOrientation:"from-image"}); src=bm; w=bm.width; h=bm.height; done=()=>{ try{ bm.close(); }catch(e){} }; }
    catch(e){ const u=URL.createObjectURL(file); const im=new Image(); im.src=u; await im.decode(); src=im; w=im.naturalWidth; h=im.naturalHeight; done=()=>URL.revokeObjectURL(u); }
    if(!w || !h){ done(); throw new Error("size"); }
    const k=Math.min(1,1600/Math.max(w,h)), cw=Math.max(1,Math.round(w*k)), ch=Math.max(1,Math.round(h*k));
    const c=document.createElement("canvas"); c.width=cw; c.height=ch; c.getContext("2d").drawImage(src,0,0,cw,ch); done();
    const enc=q=>new Promise((res,rej)=>c.toBlob(b=>b?res(b):rej(new Error("toBlob")),"image/jpeg",q));
    let b=await enc(0.8); if(b.size>2.8*1024*1024) b=await enc(0.6);
    return b;
  }
  async function recAddFiles(input){
    const p=REC.edit, files=[...(input.files||[])]; input.value="";
    if(!p) return;
    for(const f of files){
      if(p.photos.length>=3){ recToast(tr("Högst 3 bilder per plats.")); break; }
      try{ const b=await recShrink(f); const id=recId(); await recPutPhoto(id,b); p.photos.push(id); recSave(); }
      catch(e){ recToast(tr("Bilden kunde inte läsas.")); }
    }
    recThumbs();
  }
  $("rpCam").addEventListener("change",e=>recAddFiles(e.target));
  $("rpGal").addEventListener("change",e=>recAddFiles(e.target));
  // diktering med Web Speech API (där den finns): tryck för att börja, tryck igen för att sluta. Texten läggs till sist.
  function recMicUI(){ const b=$("rpMic"); b.setAttribute("aria-pressed",REC.srOn?"true":"false"); $("rpMicL").textContent=REC.srOn?tr("Lyssnar… tryck för att sluta"):tr("Prata in"); }
  function recMicStop(){ if(REC.sr){ try{ REC.sr.stop(); }catch(e){} } REC.srOn=false; recMicUI(); }
  function recAppend(txt){ txt=(txt||"").trim(); if(!txt) return; const ta=$("rpText"); const v=ta.value;
    ta.value=(v && !/\s$/.test(v) ? v+" " : v)+txt; recPtSave(); }
  $("rpMic").addEventListener("click",()=>{
    if(!SR) return;
    if(REC.srOn){ recMicStop(); return; }
    let r; try{ r=new SR(); }catch(e){ $("rpMicRow").hidden=true; return; }
    REC.sr=r; r.lang=LANG==="en"?"en-GB":"sv-SE"; r.continuous=true; r.interimResults=true;
    r.onresult=e=>{ let interim=""; for(let i=e.resultIndex;i<e.results.length;i++){ const x=e.results[i]; if(x.isFinal) recAppend(x[0].transcript); else interim+=x[0].transcript; } $("rpInterim").textContent=interim; };
    r.onerror=e=>{ if(e.error==="not-allowed"||e.error==="service-not-allowed") $("rpInterim").textContent=tr("Mikrofonen fick inte användas."); };
    r.onend=()=>{ if(REC.sr!==r) return; REC.srOn=false; REC.sr=null; recMicUI();
      if($("rpInterim").textContent!==tr("Mikrofonen fick inte användas.")) $("rpInterim").textContent=""; };
    try{ r.start(); REC.srOn=true; recMicUI(); }catch(e){ REC.srOn=false; recMicUI(); }
  });

  // ---- granska och skicka ----
  function recReviewOpen(){
    if(!RD) return;
    if(RD.state==="rec") recPause();
    RD.state="review"; recWakeOff(); recUnwatch();
    if(!RD.meta.city) RD.meta.city=recCityOf(RD.track);
    if(!RD.trim) RD.trim={a:0,b:null}; if(!RD.segOv) RD.segOv={};
    REC.hist=[]; REC.trimSnap=null; REC.sliding=false; recModeSet(null);
    recSave();
    const m=RD.meta; $("rwTitle").value=m.title||""; $("rwDesc").value=m.desc||""; $("rwCity").value=m.city||"Annan";
    $("rwCredit").value=m.credit||""; $("rwEmail").value=m.email||""; $("rwConsent").checked=!!m.consent;
    $("rwMsg").textContent=""; $("rwMsg").className="rec-msg"; $("rwProg").hidden=true; $("rwSend").disabled=false; label($("rwSend"),null,tr("Skicka promenaden"));
    if(REC.rmap) REC.rmap.remove(); REC.rmap=recMapMake("recRevMap","recRevSvg",false); $("recRevSvg").removeAttribute("hidden");
    recScreen("recReview"); recRender(); recReviewList(); recPrevRefresh();
  }
  let recListN=0;
  function recReviewList(){
    const ol=$("recList"); ol.textContent=""; if(!RD) return;
    const gen=++recListN, n=RD.points.length, focus=REC.focus; REC.focus=null;
    RD.points.forEach((p,i)=>{
      const li=document.createElement("li"); li.dataset.id=p.id;
      const nn=document.createElement("span"); nn.className="rec-n"; nn.textContent=i+1;
      const t=document.createElement("div"); t.className="rec-li-t";
      const b=document.createElement("b"); b.textContent=p.name||tr("Plats ")+(i+1); t.appendChild(b);
      if(p.added){ const a=document.createElement("span"); a.className="re-badge"; a.textContent=tr("Tillagd i efterhand"); t.appendChild(a); }
      const w=document.createElement("span"); w.className="re-li-warn"; w.textContent=tr("Utanför den del du sparar"); t.appendChild(w);
      if(p.text){ const q=document.createElement("p"); q.textContent=p.text; t.appendChild(q); }
      if(p.photos.length){ const ph=document.createElement("div"); ph.className="rec-li-ph"; t.appendChild(ph);
        (async()=>{ for(const id of p.photos){ const bl=await recGetPhoto(id); if(gen!==recListN) return; if(!bl) continue; const im=document.createElement("img"); const u=URL.createObjectURL(bl); im.src=u; im.alt=""; im.onload=()=>URL.revokeObjectURL(u); ph.appendChild(im); } })(); }
      const e=document.createElement("button"); e.type="button"; e.className="btn"; label(e,"pen",tr("Ändra")); e.addEventListener("click",()=>recEditPoint(p)); t.appendChild(e);
      const o=document.createElement("div"); o.className="re-ord";
      [["up",-1,"Flytta upp"],["down",1,"Flytta ned"]].forEach(([ic,dir,lb])=>{ const x=document.createElement("button"); x.type="button"; x.className="re-"+ic;
        x.setAttribute("aria-label",tr(lb)+": "+(p.name||tr("Plats ")+(i+1))); x.appendChild(icoEl(ic)); x.disabled=dir<0?i===0:i===n-1;
        x.addEventListener("click",()=>recReorder(p.id,dir)); o.appendChild(x); });
      li.append(nn,t,o); ol.appendChild(li);
      if(focus && focus.id===p.id){ const f=li.querySelector(".re-"+focus.dir); if(f && !f.disabled) f.focus(); else { const g=li.querySelector(".re-ord button:not([disabled])"); if(g) g.focus(); } }
    });
    recEditRender();
  }
  // ---- granska och ändra: städat spår, start och slut, flytta/lägga till/ordna platser, förhandsvisad gångväg och ångra ----
  // Spåret städas automatiskt (enstaka GPS-hopp bort, lätt utjämning) och visas bara som en bättre linje. RD.track är kvar orört i utkastet;
  // det som skickas är det städade och kortade spåret plus antalet bortplockade punkter (spikes).
  // RD.trim = {a, b}: index i det städade spåret (b null = till slutet). RD.segOv: användarens val per del ("route"/"track"). RD.prev: förhandsvisning på.
  const recXY=lat0=>{ const kx=Math.cos(lat0*Math.PI/180)*111320; return p=>[p[1]*kx,p[0]*110574]; };
  // närmaste punkt på en linje: segmentets index i, andel f, avstånd d (m) och sträcka s längs linjen (m)
  function recProj(line,pt){
    if(!line.length) return {i:0,f:0,d:Infinity,s:0};
    if(line.length===1) return {i:0,f:0,d:recHav(line[0],pt),s:0};
    const X=recXY(pt[0]), q=X(pt); let best={i:0,f:0,d:Infinity,s:0}, acc=0, a=X(line[0]);
    for(let i=0;i<line.length-1;i++){
      const b=X(line[i+1]), dx=b[0]-a[0], dy=b[1]-a[1], L2=dx*dx+dy*dy;
      let f=L2?((q[0]-a[0])*dx+(q[1]-a[1])*dy)/L2:0; f=f<0?0:f>1?1:f;
      const d=Math.hypot(a[0]+f*dx-q[0],a[1]+f*dy-q[1]), Lm=recHav(line[i],line[i+1]);
      if(d<best.d) best={i,f,d,s:acc+f*Lm};
      acc+=Lm; a=b;
    }
    return best;
  }
  function recCum(line){ const c=[0]; for(let i=1;i<line.length;i++) c.push(c[i-1]+recHav(line[i-1],line[i])); return c; }
  function recAt(line,cum,s){
    const n=line.length-1; if(s<=0||n<1) return [line[0][0],line[0][1]]; if(s>=cum[n]) return [line[n][0],line[n][1]];
    let lo=0,hi=n; while(hi-lo>1){ const m=(lo+hi)>>1; if(cum[m]<=s) lo=m; else hi=m; }
    const f=(s-cum[lo])/((cum[hi]-cum[lo])||1);
    return [r6(line[lo][0]+(line[hi][0]-line[lo][0])*f),r6(line[lo][1]+(line[hi][1]-line[lo][1])*f)];
  }
  // delen av linjen mellan sträckorna s1 och s2 (baklänges om s2 < s1)
  function recSlice(line,cum,s1,s2){
    const rev=s2<s1; if(rev){ const x=s1; s1=s2; s2=x; }
    const out=[recAt(line,cum,s1)]; for(let i=0;i<line.length;i++) if(cum[i]>s1&&cum[i]<s2) out.push([line[i][0],line[i][1]]);
    out.push(recAt(line,cum,s2)); return rev?out.reverse():out;
  }
  // GPS-hopp: punkter som (1–3 i rad) ligger mer än 40 m från linjen mellan grannarna och kommer tillbaka, eller kräver över 12 m/s
  function recClean(raw){
    let t=raw.filter(p=>Array.isArray(p)&&isFinite(p[0])&&isFinite(p[1])), removed=0;
    if(t.length>2 && recHav(t[0],t[1])>40 && recHav(t[0],t[2])>40 && recHav(t[1],t[2])<recHav(t[0],t[1])/2){ t=t.slice(1); removed++; }
    for(let pass=0;pass<3;pass++){
      const out=t.length?[t[0]]:[]; let ch=0;
      for(let i=1;i<t.length;i++){
        const prev=out[out.length-1], p=t[i], nx=t[i+1];
        const d=recHav(prev,p), dt=(p[2]!=null&&prev[2]!=null)?p[2]-prev[2]:0;
        if(dt>0 && d>20 && d/dt>12 && (!nx || recHav(prev,nx)<d)){ ch++; continue; }
        let skip=0;
        for(let k=1;k<=3 && i+k<t.length;k++){
          const e=t[i+k], base=recHav(prev,e); let far=true;
          for(let j=i;j<i+k;j++) if(recProj([prev,e],t[j]).d<=40){ far=false; break; }
          if(far && recHav(prev,t[i])+recHav(t[i+k-1],e)>2*base+40){ skip=k; break; }
        }
        if(skip){ ch+=skip; i+=skip-1; continue; }
        out.push(p);
      }
      removed+=ch; t=out; if(!ch) break;
    }
    const track=t.map((p,i)=>{ if(!i||i===t.length-1) return [p[0],p[1]]; const a=t[i-1], b=t[i+1];
      if(recHav(a,b)>80) return [p[0],p[1]];
      return [r6(a[0]*.25+p[0]*.5+b[0]*.25),r6(a[1]*.25+p[1]*.5+b[1]*.25)]; });
    return {track,removed};
  }
  function recCl(){
    const T=RD.track, k=T.length+"|"+(T[0]||"")+"|"+(T[T.length-1]||"");
    if(REC.cl && REC.cl.k===k) return REC.cl;
    const c=recClean(T); c.k=k; c.cum=recCum(c.track); return REC.cl=c;
  }
  function recKept(){
    const c=recCl(), n=c.track.length, t=RD.trim||{a:0,b:null};
    let a=Math.max(0,Math.min(t.a|0,n-1)), b=t.b==null?n-1:Math.max(0,Math.min(t.b|0,n-1));
    if(b<a+1){ b=Math.min(n-1,a+1); a=Math.max(0,Math.min(a,b-1)); }
    const line=c.track.slice(a,b+1), cut=[];
    if(a>0) cut.push(c.track.slice(0,a+1)); if(b<n-1) cut.push(c.track.slice(b));
    return {c,n,a,b,line,cum:recCum(line),cut,full:c.track,sA:c.cum[a]||0,sB:c.cum[b]||0,L:c.cum[n-1]||0};
  }
  // platser som ligger utanför den sparade delen (bara en varning; användaren bestämmer)
  function recOut(K){
    const o=new Set(); if(K.n<2) return o;
    RD.points.forEach(p=>{ const s=recProj(K.full,[p.lat,p.lon]).s;
      if((s<K.sA-15||s>K.sB+15) && recProj(K.line,[p.lat,p.lon]).d>30) o.add(p.id); });
    return o;
  }
  // vägpunkter: den sparade delens start, platserna i ordning, den sparade delens slut
  function recWps(K){
    const L=K.line.length?K.line:[[0,0]], f=L[0], l=L[L.length-1];
    return [{id:"S",lat:f[0],lon:f[1]}].concat(RD.points.map(p=>({id:p.id,lat:p.lat,lon:p.lon})),[{id:"E",lat:l[0],lon:l[1]}]);
  }
  const recRouteKey=W=>W.map(w=>(+w.lon).toFixed(5)+","+(+w.lat).toFixed(5)).join(";");
  function recDev(tl,rl){   // hur långt den inspelade delen ligger från gångvägen: medel (m) och andel längre bort än 25 m
    const cum=recCum(tl), L=cum[cum.length-1]; if(L<1) return {avg:0,far:0};
    const n=Math.max(2,Math.min(300,Math.ceil(L/10))); let sum=0,far=0;
    for(let i=0;i<=n;i++){ const d=recProj(rl,recAt(tl,cum,L*i/n)).d; sum+=d; if(d>25) far++; }
    return {avg:sum/(n+1),far:far/(n+1)};
  }
  // en del per par av vägpunkter. Automatiskt: den inspelade vägen om gångvägen ligger långt ifrån den (i snitt över 20 m,
  // eller över 30 % längre bort än 25 m) eller är mycket längre (över 1,4 × inspelat + 50 m), t.ex. upp på ett berg utan stig.
  function recSegs(K,route){
    const W=recWps(K), last=W.length-1, Lk=K.cum[K.cum.length-1]||0, ov=RD.segOv||{};
    const pr=W.map((w,i)=>i===0?{s:0,d:0}:i===last?{s:Lk,d:0}:recProj(K.line,[w.lat,w.lon]));
    const out=[];
    for(let k=0;k<last;k++){
      const sl=K.line.length>1?recSlice(K.line,K.cum,pr[k].s,pr[k+1].s):[];
      const tline=[[W[k].lat,W[k].lon]].concat(sl,[[W[k+1].lat,W[k+1].lon]]);
      const tm=Math.abs(pr[k+1].s-pr[k].s)+pr[k].d+pr[k+1].d;
      const leg=route&&route.legs&&route.legs[k];
      const rline=leg?route.line.slice(leg.a,leg.b+1):null, rm=leg?leg.m:null;
      let auto="route";
      if(rline && rline.length>1 && tm>5){ const st=recDev(sl.length>1?sl:tline,rline); if(st.avg>20||st.far>0.3||rm>1.4*tm+50) auto="track"; }
      const key=W[k].id+">"+W[k+1].id, mode=ov[key]||auto;
      out.push({k,key,from:k,to:k+1,auto,mode,isAuto:!ov[key],line:mode==="track"||!rline?tline:rline,tm,rm});
    }
    return out;
  }
  async function recRouteGet(W,timeout){
    const key=recRouteKey(W);
    if(REC.rt && REC.rt.key===key) return REC.rt.data;
    const ctl=new AbortController(), to=setTimeout(()=>ctl.abort(),timeout||9000);
    try{
      const r=await fetch("/api/walk/route?coords="+key,{signal:ctl.signal});
      if(!r.ok) throw new Error(r.status);
      const j=await r.json();
      if(!j || !Array.isArray(j.line) || j.line.length<2 || !Array.isArray(j.legs)) throw new Error("data");
      REC.rt={key,data:j}; return j;
    }catch(e){ return null; } finally{ clearTimeout(to); }
  }
  let recPrevT=0, recPrevN=0;
  function recPrevRefresh(){
    clearTimeout(recPrevT); if(!RD || !RD.prev){ recEditRender(); return; }
    const W=recWps(recKept());
    if(REC.rt && REC.rt.key===recRouteKey(W)){ REC.rtFail=false; recEditRender(); return; }
    REC.rtBusy=true; recEditRender();
    recPrevT=setTimeout(async()=>{ const n=++recPrevN; const d=await recRouteGet(recWps(recKept()));
      if(n!==recPrevN) return; REC.rtBusy=false; REC.rtFail=!d; recEditRender(); },400);
  }
  const recMinTxt=m=>tr("ca ")+Math.max(1,Math.round(m/75))+" min";   // 4,5 km/h
  function recEditRender(){
    if(!RD || $("recReview").hidden) return;
    const K=recKept(), out=recOut(K);
    $("recSum").textContent=recDistTxt(K.sB-K.sA)+" · "+recTimeTxt(recElapsed())+" · "+recCount(RD.points.length,"plats","platser");
    const A=$("reA"), B=$("reB"); A.max=B.max=String(Math.max(1,K.n-1));
    if(!REC.sliding){ A.value=String(K.a); B.value=String(K.b); }
    $("reTrim").hidden=K.n<3;
    $("reTrimSum").textContent=tr("Kvar: ")+recDistTxt(K.sB-K.sA)+tr(" av ")+recDistTxt(K.L);
    $("reOut").hidden=!out.size;
    $("reOutT").textContent=out.size===1?tr("1 plats ligger utanför den del du sparar."):out.size+tr(" platser ligger utanför den del du sparar.");
    document.querySelectorAll("#recList li").forEach(li=>li.classList.toggle("out",out.has(li.dataset.id)));
    $("reUndo").disabled=!REC.hist.length;
    $("reAdd").disabled=RD.points.length>=REC_MAX_PTS;
    $("rePrev").setAttribute("aria-pressed",RD.prev?"true":"false"); $("rePrevBox").hidden=!RD.prev;
    let segs=null;
    const ol=$("reSegs"); ol.textContent="";
    if(RD.prev){
      const W=recWps(K), rt=REC.rt && REC.rt.key===recRouteKey(W) ? REC.rt.data : null;
      if(rt){
        segs=recSegs(K,rt);
        const tot=segs.reduce((a,x)=>a+(x.mode==="track"?x.tm:x.rm),0);
        $("rePrevSum").textContent=tr("Gångväg ")+recDistTxt(tot)+" · "+recMinTxt(tot); $("rePrevSum").className="re-prev-sum";
        const nm=i=>i===0?tr("Start"):i===W.length-1?tr("Mål"):String(i);
        segs.forEach(x=>{ const li=document.createElement("li"), b=document.createElement("button"); b.type="button"; b.className="re-seg";
          const a=document.createElement("span"); a.className="re-seg-n"; a.textContent=nm(x.from)+" → "+nm(x.to);
          const m=document.createElement("span"); m.className="re-sm "+(x.mode==="track"?"track":"route"); m.textContent=tr(x.mode==="track"?"din väg":"gator");
          const d=document.createElement("span"); d.className="re-seg-d"; d.textContent=recDistTxt(x.mode==="track"?x.tm:x.rm);
          b.append(a,m,d);
          b.setAttribute("aria-label",a.textContent+": "+tr(x.mode==="track"?"Följ min inspelade väg":"Följ gator och stigar")+", "+d.textContent+"."+tr(" Tryck för att byta."));
          b.addEventListener("click",()=>{ REC.segFocus=x.key; recSegToggle(x.key); });
          li.appendChild(b); ol.appendChild(li);
          if(REC.segFocus===x.key){ REC.segFocus=null; b.focus(); } });
      } else {
        $("rePrevSum").textContent=REC.rtBusy?tr("Hämtar gångvägen…"):tr("Gångvägen kunde inte visas just nu. Det gör inget – promenaden går att skicka ändå.");
        $("rePrevSum").className="re-prev-sum"+(REC.rtBusy?"":" calm");
      }
      $("reSegHint").hidden=!segs;
    }
    if(REC.rmap) REC.rmap.set({track:K.line,cut:K.cut,points:RD.points,cur:null,edit:true,out,
      ends:K.line.length>1?[K.line[0],K.line[K.line.length-1]]:[],segs,dim:!!segs});
  }
  // ---- ändringar och ångra (en liten historik i minnet; utkastet sparas i IndexedDB efter varje ändring) ----
  const recSnap=()=>JSON.stringify({points:RD.points,trim:RD.trim||{a:0,b:null},segOv:RD.segOv||{}});
  function recPush(snap){ if(!RD) return; REC.hist.push(snap||recSnap()); if(REC.hist.length>40) REC.hist.shift(); $("reUndo").disabled=false; }
  function recEdited(){ recSave(); recReviewList(); recPrevRefresh(); }
  function recUndo(){
    const s=REC.hist.pop(); if(!s || !RD) return;
    const o=JSON.parse(s), cur=new Map(RD.points.map(p=>[p.id,p]));
    // platsernas läge och ordning tillbaka; namn, text och bilder som ändrats sedan dess behålls
    RD.points=o.points.map(sp=>{ const c=cur.get(sp.id); return c?Object.assign(c,{lat:sp.lat,lon:sp.lon}):sp; });
    RD.trim=o.trim; RD.segOv=o.segOv; recModeSet(null); recEdited();
  }
  function recMoveTo(id,lat,lon,pushed){
    const p=RD && RD.points.find(x=>x.id===id); if(!p) return;
    if(!pushed) recPush();
    p.lat=r6(lat); p.lon=r6(lon); recEdited();
  }
  function recAddAt(lat,lon){
    if(RD.points.length>=REC_MAX_PTS){ recToast(tr("Högst 40 platser.")); return; }
    recPush();
    // läggs in i ordning efter var den hamnar längs den sparade delen av sträckan
    const K=recKept(), sNew=recProj(K.line,[lat,lon]).s; let idx=RD.points.length;
    for(let i=0;i<RD.points.length;i++) if(recProj(K.line,[RD.points[i].lat,RD.points[i].lon]).s>sNew){ idx=i; break; }
    const p={id:recId(),name:"",text:"",lat:r6(lat),lon:r6(lon),t:Date.now(),photos:[],added:true};
    RD.points.splice(idx,0,p); recEdited(); recEditPoint(p);
  }
  function recPlace(lat,lon){ const m=REC.mode; if(!m || !RD) return; recModeSet(null); if(m.k==="add") recAddAt(lat,lon); else recMoveTo(m.id,lat,lon); }
  function recModeSet(m){
    REC.mode=m; const box=$("reMode"); if(!box) return; box.hidden=!m; $("recRevBox").classList.toggle("picking",!!m);
    if(!m) return;
    $("reModeT").textContent=m.k==="add"?tr("Tryck på kartan där den nya platsen ska vara."):tr("Tryck på kartan där platsen ska vara.");
    window.scrollTo({top:0,behavior:"smooth"});
  }
  function recReorder(id,dir){
    const i=RD.points.findIndex(p=>p.id===id), j=i+dir; if(i<0 || j<0 || j>=RD.points.length) return;
    recPush(); const a=RD.points; [a[i],a[j]]=[a[j],a[i]]; REC.focus={id,dir:dir<0?"up":"down"}; recEdited();
  }
  function recSegToggle(key){
    if(!RD || !RD.prev) return;
    const K=recKept(), W=recWps(K), rt=REC.rt && REC.rt.key===recRouteKey(W) ? REC.rt.data : null;
    const x=recSegs(K,rt).find(s=>s.key===key); if(!x) return;
    recPush(); const nm=x.mode==="track"?"route":"track"; RD.segOv=Object.assign({},RD.segOv);
    if(nm===x.auto) delete RD.segOv[key]; else RD.segOv[key]=nm;
    recEdited();
  }
  $("reAdd").addEventListener("click",()=>recModeSet(REC.mode && REC.mode.k==="add"?null:{k:"add"}));
  $("reModeX").addEventListener("click",()=>recModeSet(null));
  $("reUndo").addEventListener("click",recUndo);
  $("rePrev").addEventListener("click",()=>{ if(!RD) return; RD.prev=!RD.prev; recSave(); recPrevRefresh(); });
  $("reOutDel").addEventListener("click",()=>{ const out=recOut(recKept()); if(!out.size) return; recPush(); RD.points=RD.points.filter(p=>!out.has(p.id)); recEdited(); });
  // start och slut: dras live (kartan och sträckan följer med), sparas och hamnar i ångra-historiken när reglaget släpps
  ["reA","reB"].forEach(id=>{
    const el=$(id);
    el.addEventListener("input",()=>{
      if(!RD) return; if(!REC.trimSnap) REC.trimSnap=recSnap(); REC.sliding=true;
      const n=recCl().track.length, A=$("reA"), B=$("reB"); let a=+A.value, b=+B.value;
      if(b<a+1){ if(id==="reA"){ a=Math.max(0,b-1); A.value=String(a); } else { b=Math.min(n-1,a+1); B.value=String(b); } }
      RD.trim={a,b:b>=n-1?null:b}; recEditRender();
    });
    el.addEventListener("change",()=>{ REC.sliding=false; if(REC.trimSnap){ recPush(REC.trimSnap); REC.trimSnap=null; } recEdited(); });
  });

  function recMetaSave(){ if(!RD || RD.state==="sent") return; Object.assign(RD.meta,{title:$("rwTitle").value,desc:$("rwDesc").value,city:$("rwCity").value,credit:$("rwCredit").value,email:$("rwEmail").value,consent:$("rwConsent").checked}); recSave(); }
  ["rwTitle","rwDesc","rwCity","rwCredit","rwEmail","rwConsent"].forEach(id=>$(id).addEventListener(id==="rwCity"||id==="rwConsent"?"change":"input",()=>{ clearTimeout(recPtT); recPtT=setTimeout(recMetaSave,300); }));
  function recMsg(id,t,err){ const e=$(id); e.textContent=t||""; e.className="rec-msg"+(err?" err":""); }
  function recProg(id,f){ $(id).hidden=f===null; if(f!==null) $(id==="rwProg"?"rwBar":"rdBar").style.width=Math.round(f*100)+"%"; }
  async function recSubmit(){
    if(REC.busy || !RD) return;
    recMetaSave(); const m=RD.meta;
    if(!RD.sub){
      if(m.title.trim().length<3){ recMsg("rwMsg",tr("Ge promenaden ett namn."),true); $("rwTitle").focus(); return; }
      if(!RD.points.length){ recMsg("rwMsg",tr("Markera minst en plats längs vägen."),true); return; }
      if(recKept().line.length<2){ recMsg("rwMsg",tr("Sträckan är för kort. Gå en bit med inspelningen igång."),true); return; }
      if(!m.consent){ recMsg("rwMsg",tr("Kryssa i att texterna och bilderna får publiceras."),true); $("rwConsent").focus(); return; }
    }
    REC.busy=true; $("rwSend").disabled=true; recProg("rwProg",0.05); recMsg("rwMsg",tr("Skickar promenaden…"));
    try{
      if(!RD.sub){
        // spåret skickas städat (GPS-hopp bortplockade, lätt utjämnat) och kortat som användaren valt; antalet bortplockade punkter följer med.
        // Delarna mellan start, platserna och mål får läge "route" (gator och stigar) eller "track" (den inspelade vägen).
        const K=recKept(), W=recWps(K); let rt=null; try{ rt=await recRouteGet(W,6000); }catch(e){}
        const segments=recSegs(K,rt).map(x=>({from:x.from,to:x.to,mode:x.mode,auto:x.isAuto}));
        const body={title:m.title.trim(),desc:m.desc.trim(),city:m.city,lang:LANG,credit:m.credit.trim(),email:m.email.trim(),consent:true,
          secs:Math.round(recElapsed()/1000),track:K.line,spikes:K.c.removed,ordered:true,segments,
          points:RD.points.map(p=>({name:p.name.trim(),text:p.text.trim(),lat:p.lat,lon:p.lon,photos:p.photos.length,...(p.added?{added:true}:{})}))};
        let r; try{ r=await fetch("/api/walk",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}); }
        catch(e){ throw new Error("offline"); }
        const j=(r.headers.get("content-type")||"").includes("json") ? await r.json().catch(()=>null) : null;
        if(r.status===429) throw new Error("many");
        if(r.status===400 && j && j.error) throw new Error("bad:"+j.error);
        if(!r.ok || !j || !j.id) throw new Error("server");
        RD.sub={id:j.id,token:j.uploadToken,sent:[],noStorage:false}; RD.state="sent"; await recSave();
      }
      await recPhotos("rwProg");
    }catch(e){
      const k=e.message||"";
      recProg("rwProg",null); $("rwSend").disabled=false;
      recMsg("rwMsg",k==="offline"?tr("Ingen kontakt med nätet. Promenaden är sparad i telefonen – försök igen när du har täckning.")
        : k==="many"?tr("Du har skickat många promenader i dag. Försök igen i morgon.")
        : k.startsWith("bad:")?tr("Något stämmer inte: ")+k.slice(4)
        : tr("Det går inte att skicka just nu. Promenaden är sparad i telefonen – försök igen senare."),true);
      label($("rwSend"),null,tr("Försök igen"));
    }
    REC.busy=false;
  }
  // bilderna skickas en i taget efter promenaden. Svarar servern no_storage/storage_full behålls de i telefonen.
  async function recPhotos(progId){
    const S2=RD.sub, all=[];
    RD.points.forEach((p,i)=>p.photos.forEach((id,n)=>all.push({k:i+"-"+n,p:i,n,id})));
    const todo=all.filter(x=>!S2.sent.includes(x.k));
    let done=all.length-todo.length, stop=null;
    if(todo.length) recMsg(progId==="rwProg"?"rwMsg":"rdMsg",tr("Skickar bilder ")+(done+1)+tr(" av ")+all.length);
    for(const x of todo){
      const blob=await recGetPhoto(x.id);
      if(blob){
        let r; try{ r=await fetch("/api/walk/photo?id="+encodeURIComponent(S2.id)+"&p="+x.p+"&n="+x.n+"&t="+encodeURIComponent(S2.token),{method:"PUT",headers:{"content-type":"image/jpeg"},body:blob}); }
        catch(e){ stop="later"; break; }
        if(r.status===503||r.status===507){ stop="later"; break; }
        if(r.status===403||r.status===410||r.status===404){ stop="gone"; break; }
        if(!r.ok && r.status!==400 && r.status!==413 && r.status!==415){ stop="later"; break; }
      }
      S2.sent.push(x.k); done++; await recSave();
      recProg(progId,all.length?done/all.length:1);
      recMsg(progId==="rwProg"?"rwMsg":"rdMsg",done<all.length?tr("Skickar bilder ")+(done+1)+tr(" av ")+all.length:"");
    }
    recProg("rwProg",null); recProg("rdProg",null);
    recScreen("recDone"); if(REC.rmap){ REC.rmap.remove(); REC.rmap=null; }
    $("rdText").textContent=tr("Vi läser den och hör av oss om vi har frågor. Godkända promenader kan bli en del av Hoppa på.");
    if(stop==="later"){
      S2.noStorage=true; await recSave();
      recMsg("rdMsg",tr("Promenaden är skickad, men bilderna kunde inte skickas just nu. De ligger kvar i telefonen, så du kan försöka igen senare."));
      $("rdRetry").hidden=false; $("rdDrop").hidden=false; $("rdRetry").disabled=false;
    } else {
      recMsg("rdMsg",stop==="gone"?tr("Bilderna kan inte längre skickas."):progId==="rdProg"?tr("Bilderna är skickade."):"");
      $("rdRetry").hidden=true; $("rdDrop").hidden=true;
      await recClear(); RD=null;
    }
    recRender();
  }
  $("rdRetry").addEventListener("click",async()=>{ if(REC.busy || !RD || !RD.sub) return; REC.busy=true; $("rdRetry").disabled=true; recProg("rdProg",0.02); await recPhotos("rdProg"); REC.busy=false; });
  $("rdDrop").addEventListener("click",async()=>{ if(!confirm(tr("Släng hela inspelningen? Det går inte att ångra."))) return; await recClear(); $("rdRetry").hidden=true; $("rdDrop").hidden=true; recMsg("rdMsg",""); });
  $("rdHome").addEventListener("click",()=>{ location.hash=""; });
  window.addEventListener("online",()=>{ if(REC.open && RD && RD.sub && RD.sub.noStorage && !$("recDone").hidden && !REC.busy) $("rdRetry").click(); });

  // ---- öppna och stänga (adressen #spela-in, så att telefonens bakåtknapp stänger vyn) ----
  async function recOpen(){
    if(REC.open) return; REC.open=true;
    if(!RD) RD=await recLoad();
    if(!REC.open) return;
    if(!RD) RD=recNewDraft();
    if(RD.state==="rec") RD.state="paused";   // efter omladdning: fortsätt när användaren vill
    REC.seg=null;
    if(RD.state==="sent"){
      recScreen("recDone"); $("rdText").textContent=tr("Promenaden är skickad, men bilderna kunde inte skickas just nu. De ligger kvar i telefonen, så du kan försöka igen senare.");
      recMsg("rdMsg",""); $("rdRetry").hidden=false; $("rdRetry").disabled=false; $("rdDrop").hidden=false; recProg("rdProg",null);
    } else if(RD.state==="review") recReviewOpen();
    else {
      recScreen("recRecord");
      REC.map=recMapMake("recMap","recSvg",true); $("recSvg").removeAttribute("hidden");
      if(RD.state==="paused") recWatch();
    }
    recRender();
    clearInterval(REC.timer); REC.timer=setInterval(()=>{ if(RD && RD.state==="rec"){ $("recTime").textContent=recTimeTxt(recElapsed()); } },1000);
  }
  function recLeave(){
    if(!REC.open) return; REC.open=false;
    if(RD && RD.state==="rec") recPause();   // kortet på startsidan visar "Fortsätt din inspelning"
    if($("recPt").open) $("recPt").close();
    recUnwatch(); recWakeOff(); clearInterval(REC.timer); recModeSet(null);
    if(REC.map){ REC.map.remove(); REC.map=null; } if(REC.rmap){ REC.rmap.remove(); REC.rmap=null; }
    recCardUpdate();
  }
  $("recStart").addEventListener("click",recStart);
  $("recMark").addEventListener("click",recMark);
  $("recPause").addEventListener("click",()=>{ if(RD && RD.state==="rec") recPause(); else recStart(); });
  $("recFinish").addEventListener("click",recReviewOpen);
  $("recBack").addEventListener("click",()=>{ if(!RD) return; recMetaSave(); recModeSet(null); RD.state="paused"; recSave(); if(REC.rmap){ REC.rmap.remove(); REC.rmap=null; }
    recScreen("recRecord"); if(!REC.map){ REC.map=recMapMake("recMap","recSvg",true); $("recSvg").removeAttribute("hidden"); } else REC.map.resize(); recWatch(); recRender(); });
  $("recDiscard").addEventListener("click",recDiscard);
  $("rwDiscard").addEventListener("click",recDiscard);
  $("rwSend").addEventListener("click",recSubmit);
  $("recFollow").addEventListener("click",()=>{ REC.follow=true; $("recFollow").hidden=true; if(REC.map){ REC.map.lastPan=0; REC.map.set(recMapData()); } });
  $("recClose").addEventListener("click",()=>{ location.hash=""; });
  $("recCard").addEventListener("click",()=>{ location.hash="spela-in"; });
  $("setRec").addEventListener("click",()=>{ $("settings").close(); location.hash="spela-in"; });
  // översätt den fasta texten i vyn (data-tr) och visa ett påbörjat utkast på kortet
  document.querySelectorAll("[data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  document.querySelectorAll("[data-tr-aria]").forEach(e=>e.setAttribute("aria-label",tr(e.getAttribute("aria-label"))));
  document.querySelectorAll("[data-tr-ph]").forEach(e=>e.setAttribute("placeholder",tr(e.getAttribute("placeholder"))));
  recLoad().then(d=>{ if(!RD && d){ RD=d; } recCardUpdate(); }).catch(()=>{});
  // ===== Hem: bild med hälsning, dagens berättelse, förslag som fotokort, dina stämplar. ?hem2=0 visar den enklare varianten (gäller fliken) =====
  const H2=(()=>{ try{ localStorage.removeItem("hp_hem2"); const q=new URLSearchParams(location.search); if(q.has("hem2")){ sessionStorage.setItem("hp_hem2",q.get("hem2")==="0"?"0":"1"); history.replaceState(null,"",location.pathname+location.hash); } return sessionStorage.getItem("hp_hem2")!=="0"; }catch(e){ return true; } })();
  const cssUrl=u=>"url(\""+String(u).replace(/"/g,"%22")+"\")";
  const doyNow=()=>{ const n=new Date(); return Math.floor((n-new Date(n.getFullYear(),0,0))/864e5); };
  function h2Photo(b,s){
    if(!H2) return;
    b.classList.add("sg-photo");
    const img=s.r ? s.r.img : s.e.img;
    if(img){ b.style.backgroundImage=cssUrl(img)+",var(--img-fb)"; return; }
    const id=s.r ? (s.r.steps.find(x=>x.tour)||{}).tour : s.e.id; if(!id) return;
    fetchTour(id).then(t=>{ const st=t.stops.find(x=>x.images && x.images.length); if(st && b.isConnected) b.style.backgroundImage=cssUrl(st.images[0].src)+",var(--img-fb)"; }).catch(()=>{});
  }
  // julbild i "God dag"-rutan under julsäsongen (Wikimedia Commons, fotograf och licens visas)
  const JUL_HERO={"Göteborg": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/da/Christmas_in_Gothenburg_2009_-HDR_-photog.jpg/1280px-Christmas_in_Gothenburg_2009_-HDR_-photog.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Erik Söderström from Gothenburg, Sweden / CC BY 2.0", "url": "https://commons.wikimedia.org/wiki/File:Christmas_in_Gothenburg_2009_-HDR_-photog.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d7/G%C3%B6teborg_-_Liseberg_winter_decoration_at_night.jpg/1280px-G%C3%B6teborg_-_Liseberg_winter_decoration_at_night.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Martin from Tyrol / CC BY-SA 2.0", "url": "https://commons.wikimedia.org/wiki/File:G%C3%B6teborg_-_Liseberg_winter_decoration_at_night.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8a/Christmas_at_Lisebergs_hamn.jpg/1280px-Christmas_at_Lisebergs_hamn.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Mattias Agar / CC BY-SA 2.0", "url": "https://commons.wikimedia.org/wiki/File:Christmas_at_Lisebergs_hamn.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/7/75/Liseberg_lights_2013-12-19.jpg/1280px-Liseberg_lights_2013-12-19.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Nahid Vafaie from Göteborg, Sweden / CC BY 2.0", "url": "https://commons.wikimedia.org/wiki/File:Liseberg_lights_2013-12-19.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/dd/Jul_p%C3%A5_Liseberg%2C_2010-11-13.jpg/1280px-Jul_p%C3%A5_Liseberg%2C_2010-11-13.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Guillaume Baviere / CC BY 2.0", "url": "https://commons.wikimedia.org/wiki/File:Jul_p%C3%A5_Liseberg%2C_2010-11-13.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/85/Liseberg_tower_Gbg_as_Xmas_tree.jpg/1280px-Liseberg_tower_Gbg_as_Xmas_tree.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Rolf Broberg (Rolf B) / CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Liseberg_tower_Gbg_as_Xmas_tree.jpg"}], "Stockholm": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e0/Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017b.jpg/1280px-Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017b.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Bysmon / CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017b.jpg"}, {"src": "https://upload.wikimedia.org/wikipedia/commons/1/11/Stockholm_Sergels_Torg_julmarknad_2009.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail_unscaled", "by": "Gumisza / CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Stockholm_Sergels_Torg_julmarknad_2009.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/0/07/Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017e.jpg/1280px-Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017e.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Bysmon / CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017e.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/1/19/Stockholm_by_night_2008b.jpg/1280px-Stockholm_by_night_2008b.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Holger.Ellgaard / CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Stockholm_by_night_2008b.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/5/58/Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017k.jpg/1280px-Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017k.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Bysmon / CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Julmarknad_p%C3%A5_Stortorget%2C_Gamla_stan%2C_Stockholm%2C_2017k.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c4/Sthlm-11_%2815447766944%29.jpg/1280px-Sthlm-11_%2815447766944%29.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Magnus Johansson / CC BY-SA 2.0", "url": "https://commons.wikimedia.org/wiki/File:Sthlm-11_%2815447766944%29.jpg"}]};
  // bilderna tonar över i varandra (två lager); nästa bild laddas klart innan den visas
  const HR={city:"",i:0,list:null,t:null,layer:0,fail:0};
  function heroLayers(){
    const h=$("hero2"); let L=h.querySelectorAll(".hero2-bg");
    if(!L.length){ for(let k=0;k<2;k++){ const d=document.createElement("div"); d.className="hero2-bg"; h.prepend(d); } L=h.querySelectorAll(".hero2-bg"); }
    return L;
  }
  function heroShow(x){
    const L=heroLayers(), cur=L[HR.layer], cr=$("hero2Credit");
    const credit=()=>{ cr.hidden=!x.by; if(x.by){ cr.textContent=tr("Foto: ")+x.by; cr.href=x.url; } };
    if(cur.dataset.src===x.src){ credit(); return; }
    const im=new Image();
    im.onload=()=>{ const nx=L[1-HR.layer]; nx.style.backgroundImage="linear-gradient(to top,rgba(5,14,18,.82),rgba(5,14,18,.15) 60%,rgba(5,14,18,.35)),"+cssUrl(x.src);
      nx.dataset.src=x.src; nx.classList.add("on"); cur.classList.remove("on"); HR.layer=1-HR.layer; HR.fail=0; credit(); };
    im.onerror=()=>{ if(HR.list && HR.list.length>1 && HR.list.includes(x) && ++HR.fail<HR.list.length) setTimeout(heroNext,0); };
    im.src=x.src;
  }
  function heroNext(){
    if(!HR.list || HR.list.length<2 || document.hidden || document.body.dataset.view!=="home") return;
    if(SAVE.on || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    HR.i=(HR.i+1)%HR.list.length; heroShow(HR.list[HR.i]);
  }
  function h2Hero(w){
    const city=pick.city; if(!city) return;
    const now=new Date(), h=now.getHours(), m=now.getMonth();
    const dark = h<SUN_UP[m] || h>=SUN_DOWN[m];
    const hi = h<5 ? "God natt" : h<10 ? "God morgon" : h<13 ? "God dag" : h<17 ? "God eftermiddag" : h<23 ? "God kväll" : "God natt";
    $("hero2H").textContent=tr(hi)+"!";
    const c=cityL(city);
    $("hero2P").textContent = JUL_ON ? (dark ? tr("Mörkt och juligt i ")+c : tr("Juletid i ")+c) : dark ? tr("Kvällsljus i ")+c : m>=5 && m<=7 ? tr("Sommar i ")+c : tr("Upptäck ")+c;
    const wx=$("hero2Wx"); wx.textContent=""; const k=wxKind(w);
    if(w) label(wx,WX_ICO[k],String(Math.round(w.t)).replace("-","−")+"° · "+tr(WX_SV[k]));
    const walks=walksIn(city).filter(e=>e.img), jul=walks.find(e=>e.season==="jul");
    const pickW = JUL_ON && jul ? jul : walks.filter(e=>!e.season)[doyNow()%Math.max(1,walks.filter(e=>!e.season).length)];
    h2Go(city, pickW);
    const list=JUL_ON && JUL_HERO[city];
    if(HR.city!==city){ HR.city=city; HR.i=list ? doyNow()%list.length : 0; }
    HR.list=list||null;
    if(list) heroShow(list[HR.i%list.length]); else if(pickW) heroShow({src:pickW.img});
    if(list && !HR.t) HR.t=setInterval(heroNext,7000);
    $("hero2").classList.toggle("jul",!!JUL_ON);
  }
  // ===== Test: enkla animerade loopar (vitt mot svart) i stället för foton på Åk/Gå =====
  const GOANIM={on:(()=>{ try{ const q=new URLSearchParams(location.search); if(q.has("anim")) localStorage.setItem("hp_goanim",q.get("anim")==="0"?"0":"1"); return localStorage.getItem("hp_goanim")!=="0"; }catch(e){ return true; } })()};
  const ANIM_RIDE=`<svg class="go-anim" viewBox="0 0 200 200" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs><path id="trk" d="M44 22C70 8 96 30 126 16C154 4 172 36 152 54C134 70 112 50 86 61C60 72 30 70 22 50C15 33 28 30 44 22Z"/></defs>
    <rect width="200" height="200" fill="#3cc3e8"/>
    <path class="ride-wave" d="M-30 80C0 72 30 70 60 76S120 90 150 80 200 70 230 76V200H-30Z" fill="#2f6bf2"/>
    <g transform="translate(6 4) scale(.86)">
    <use href="#trk" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="13" stroke-dasharray="2 5"/>
    <use href="#trk" fill="none" stroke="#fff" stroke-width="7.6"/><use href="#trk" fill="none" style="stroke:var(--rail,#3cc3e8)" stroke-width="4.6"/>
    <g class="mover" data-path="trk" data-dur="7" data-rot="1"><rect x="-21" y="-4.8" width="42" height="9.6" rx="4" fill="#ffd23f"/><path d="M-7-4.8v9.6M7-4.8v9.6" style="stroke:var(--rail,#3cc3e8)" stroke-width="1.4"/>
</g></g></svg>`;
  const ANIM_WALK=`<svg class="go-anim" viewBox="0 0 200 200" preserveAspectRatio="xMidYMin slice" aria-hidden="true">
    <defs><path id="ter" d="M-30 64C-10 59 10 54 35 57S70 67 95 64 135 50 160 53 200 62 230 58"/>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffb347"/><stop offset=".4" stop-color="#ff7a59"/></linearGradient></defs>
    <rect width="200" height="200" fill="url(#sky)"/>
    <circle cx="128" cy="22" r="10" fill="#fff3b0"/>
    <path d="M-30 64C-10 59 10 54 35 57S70 67 95 64 135 50 160 53 200 62 230 58V200H-30Z" fill="#d6336c"/>
    <g class="mover" data-path="ter" data-dur="9" fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round">
      <g transform="scale(.72)"><g><animateTransform attributeName="transform" type="translate" values="0 0;0 -1.4;0 0" dur=".7s" repeatCount="indefinite"/>
        <circle cx="0" cy="-33" r="4.4"/><path d="M0-28.5V-15"/>
        <path d="M0-25l0 10"><animateTransform attributeName="transform" type="rotate" values="30 0 -25;-30 0 -25;30 0 -25" dur="1.4s" repeatCount="indefinite"/></path>
        <path d="M0-25l0 10"><animateTransform attributeName="transform" type="rotate" values="-30 0 -25;30 0 -25;-30 0 -25" dur="1.4s" repeatCount="indefinite"/></path>
        <path d="M0-15l0 14"><animateTransform attributeName="transform" type="rotate" values="-28 0 -15;28 0 -15;-28 0 -15" dur="1.4s" repeatCount="indefinite"/></path>
        <path d="M0-15l0 14"><animateTransform attributeName="transform" type="rotate" values="28 0 -15;-28 0 -15;28 0 -15" dur="1.4s" repeatCount="indefinite"/></path></g></g></g></svg>`;
  // rörelsen längs banan/terrängen drivs här (SMIL:s animateMotion startade ojämnt i mobilen)
  const MOVE={raf:0};
  function moveTick(now){
    MOVE.raf=0;
    if(document.hidden || SAVE.on || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches)) return;
    let any=false;
    document.querySelectorAll(".go-anim .mover").forEach(g=>{
      const svg=g.ownerSVGElement; if(!svg || !svg.getClientRects().length) return;
      any=true;
      const p=g._p || (g._p=svg.querySelector('path[id^="'+g.dataset.path+'"]')); if(!p) return;
      const L=g._L || (g._L=p.getTotalLength()), dur=+g.dataset.dur*1000;
      const d=(now%dur)/dur*L, a=p.getPointAtLength(d);
      let tf="translate("+a.x.toFixed(2)+" "+a.y.toFixed(2)+")";
      if(g.dataset.rot){ const b=p.getPointAtLength((d+1)%L); tf+=" rotate("+(Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI).toFixed(1)+")"; }
      g.setAttribute("transform",tf);
    });
    if(any) MOVE.raf=requestAnimationFrame(moveTick);
  }
  function moveStart(){ if(!MOVE.raf) MOVE.raf=requestAnimationFrame(moveTick); }
  document.addEventListener("visibilitychange",moveStart);
  window.addEventListener("hashchange",()=>setTimeout(moveStart,60));
  document.addEventListener("click",()=>setTimeout(moveStart,60));
  function goAnimApply(){
    const on=GOANIM.on;
    document.body.classList.toggle("go-anim-on",on);
    const stillMotion = SAVE.on || (window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches);
    [["ride",ANIM_RIDE],["walk",ANIM_WALK]].forEach(([k,svg])=>{
      const card=document.querySelector('.go-card[data-go="'+k+'"]'); if(!card) return;
      let a=card.querySelector(".go-anim");
      if(on && !a){ card.insertAdjacentHTML("afterbegin",svg); a=card.querySelector(".go-anim"); }
      if(!on && a){ a.remove(); a=null; }
      if(a){ try{ stillMotion ? a.pauseAnimations() : a.unpauseAnimations(); }catch(e){} }
    });
    document.querySelectorAll(".tab-hero").forEach(h=>{
      let a=h.querySelector(".go-anim");
      if(!a){ h.insertAdjacentHTML("afterbegin",(h.dataset.th==="ride"?ANIM_RIDE:ANIM_WALK).replace(/id="(\w+)"/g,'id="$1-th"').replace(/#(trk|ter|sky)\b/g,"#$1-th")); a=h.querySelector(".go-anim"); }
      try{ stillMotion ? a.pauseAnimations() : a.unpauseAnimations(); }catch(e){}
    });
    moveStart();
    const ms=$("meAnimS"); if(ms) ms.textContent=tr(on ? "På · tryck för foton" : "Av · tryck för att testa");
  }
  $("meAnim").addEventListener("click",()=>{ GOANIM.on=!GOANIM.on; try{ localStorage.setItem("hp_goanim",GOANIM.on?"1":"0"); }catch(e){} goAnimApply(); });
  // färgen bär hela bakgrunden på Åk/Gå – standard är "scen" (2); ?bg=1|3 provar andra, ?bg=0 stänger av (gäller fliken)
  (()=>{ try{ const q=new URLSearchParams(location.search); if(q.has("bg")) sessionStorage.setItem("hp_bgv",q.get("bg")); const v=sessionStorage.getItem("hp_bgv")||"2"; if(v!=="0") document.body.classList.add("bgv","bgv-"+v); }catch(e){} })();
  const GOIMG={key:""};
  // fasta foton för korten: kollektivtrafik på Åk, folk som promenerar på Gå (Wikimedia Commons)
  const GO_PH={"ride": {"Göteborg": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/eb/M32_and_bus_-_Brunnsparken.jpg/1280px-M32_and_bus_-_Brunnsparken.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Wikigabriel11", "lic": "CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:M32_and_bus_-_Brunnsparken.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d0/Gothenburg_tram_on_line_14.jpg/1280px-Gothenburg_tram_on_line_14.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "JIP", "lic": "CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Gothenburg_tram_on_line_14.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/46/Goteborg_tramwaj_804.jpg/1280px-Goteborg_tramwaj_804.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Andrzej Otrębski", "lic": "CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Goteborg_tramwaj_804.jpg"}], "Stockholm": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f8/Sp%C3%A5rvagn_Djurg%C3%A5rdsv%C3%A4gen_January_2013.jpg/1280px-Sp%C3%A5rvagn_Djurg%C3%A5rdsv%C3%A4gen_January_2013.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Arild Vågen", "lic": "CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Sp%C3%A5rvagn_Djurg%C3%A5rdsv%C3%A4gen_January_2013.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/b0/Tram_in_front_of_Kvarteret_Bodarna%2C_Stockholm.jpg/1280px-Tram_in_front_of_Kvarteret_Bodarna%2C_Stockholm.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Liberaler Humanist", "lic": "CC BY-SA 3.0", "url": "https://commons.wikimedia.org/wiki/File:Tram_in_front_of_Kvarteret_Bodarna%2C_Stockholm.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/3/3d/SL_A32%2C_Sp%C3%A5rv%C3%A4g_City_-_20260106_-_11.jpg/1280px-SL_A32%2C_Sp%C3%A5rv%C3%A4g_City_-_20260106_-_11.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "AleWi", "lic": "CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:SL_A32%2C_Sp%C3%A5rv%C3%A4g_City_-_20260106_-_11.jpg"}]}, "walk": {"Göteborg": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/b/bf/Haga_Ambience_-_panoramio.jpg/1280px-Haga_Ambience_-_panoramio.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "tonyfurrer", "lic": "CC BY 3.0", "url": "https://commons.wikimedia.org/wiki/File:Haga_Ambience_-_panoramio.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/e/e6/Looking_down_Haga_Nygata%2C_G%C3%B6teborg%2C_2006.jpg/1280px-Looking_down_Haga_Nygata%2C_G%C3%B6teborg%2C_2006.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "DimiTalen", "lic": "CC0", "url": "https://commons.wikimedia.org/wiki/File:Looking_down_Haga_Nygata%2C_G%C3%B6teborg%2C_2006.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d4/Haga_Nygata%2C_ca_2010.jpg/1280px-Haga_Nygata%2C_ca_2010.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Andersreilund", "lic": "CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Haga_Nygata%2C_ca_2010.jpg"}], "Stockholm": [{"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4a/Gamla_Stan_Tourists.jpg/1280px-Gamla_Stan_Tourists.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Mars3", "lic": "CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Gamla_Stan_Tourists.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/8/8b/Peatonal-Estocolmo.jpg/1280px-Peatonal-Estocolmo.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Ezarate", "lic": "CC BY-SA 4.0", "url": "https://commons.wikimedia.org/wiki/File:Peatonal-Estocolmo.jpg"}, {"src": "https://thumb.wikimedia.org/wikipedia/commons/thumb/f/fd/Stockholm%2C_Sweden_%28April_7%2C_2014%29_-_Pedestrians.jpg/1280px-Stockholm%2C_Sweden_%28April_7%2C_2014%29_-_Pedestrians.jpg?utm_source=commons.wikimedia.org&utm_campaign=imageinfo&utm_content=thumbnail", "by": "Sharon Hahn Darlin", "lic": "CC BY 2.0", "url": "https://commons.wikimedia.org/wiki/File:Stockholm%2C_Sweden_%28April_7%2C_2014%29_-_Pedestrians.jpg"}]}};
  function goPhoto(card,x,shade){
    card.style.backgroundImage=shade+cssUrl(x.src); card.classList.add("photo");
    let c=card.querySelector(".go-cr"); if(!c){ c=document.createElement("span"); c.className="go-cr"; card.appendChild(c); }
    c.textContent=tr("Foto: ")+x.by+" / "+x.lic;
  }
  function h2Go(city, heroW){
    const inC=DATA.tours.filter(e=>e.city===city && !e.round);
    const lines=new Set(inC.filter(e=>e.mode!=="walk").map(e=>e.group)).size;
    const walks=walksIn(city);
    $("goRideMeta").textContent=(lines>100 ? Math.floor(lines/50)*50+"+" : lines)+" "+tr("linjer");
    $("goWalkMeta").textContent=walks.length+" "+tr("promenader");
    const key=city+"|"+(heroW?heroW.id:""); if(GOIMG.key===key) return; GOIMG.key=key;
    const shade="linear-gradient(to top,rgba(5,14,18,.86),rgba(5,14,18,.25) 65%,rgba(5,14,18,.4)),";
    const gw=document.querySelector('.go-card[data-go="walk"]'), gr=document.querySelector('.go-card[data-go="ride"]');
    const pw=GO_PH.walk[city], pr=GO_PH.ride[city], d=doyNow();
    if(pw) goPhoto(gw,pw[d%pw.length],shade);
    if(pr) goPhoto(gr,pr[d%pr.length],shade);
    goAnimApply();
  }
  const DAILY={audio:null, e:null, i:-1, key:""};
  async function h2Daily(){
    const city=pick.city; if(!city) return;
    const key=city+"|"+LANG+"|"+doyNow()+"|"+(KIDS?1:0); if(DAILY.key===key) return; DAILY.key=key;
    const cands=DATA.tours.filter(e=>e.city===city && !e.round && inSeason(e) && (e.mode==="walk" || e.guide));
    if(!cands.length){ $("dailySec").hidden=true; $("dailySec").classList.remove("daily-wait"); return; }
    const d=doyNow(), e=cands[(d*7)%cands.length];
    let t; try{ t=await fetchTour(e.id); }catch(x){ return; }
    if(DAILY.key!==key) return;
    const ok=t.stops.map((st,i)=>({st,i})).filter(o=>o.st.story && o.st.images && o.st.images.length && storyOf(o.st).audio);
    if(!ok.length){ $("dailySec").hidden=true; $("dailySec").classList.remove("daily-wait"); return; }
    const o=ok[(d*3)%ok.length], so=storyOf(o.st);
    DAILY.e=e; DAILY.i=o.i; DAILY.src=so.audio;
    $("dailyImg").style.backgroundImage=cssUrl(o.st.images[0].src)+",var(--img-fb)";
    $("dailyT").textContent=o.st.name;
    $("dailyX").textContent=so.text;
    $("dailyMore").textContent=(e.mode==="walk" ? tr("Gå hela promenaden: ") : tr("Åk hela turen: "))+nameOf(e)+" ›";
    dailyBtn(false); $("dailySec").hidden=false; $("dailySec").classList.remove("daily-wait");
  }
  function dailyBtn(on){ $("dailyPlay").querySelector("use").setAttribute("href",on?"#i-pause":"#i-play"); $("dailyPlay").setAttribute("aria-label",tr(on?"Paus":"Lyssna")); $("daily").classList.toggle("on",on); }
  function dailyStop(){ if(DAILY.audio){ DAILY.audio.pause(); } dailyBtn(false); }
  $("dailyPlay").addEventListener("click",e=>{
    e.stopPropagation();
    if(!DAILY.src) return;
    if(DAILY.audio && !DAILY.audio.paused){ dailyStop(); return; }
    if(MINI.keep && S.playing){ playBtn.click(); }   // en pågående tur pausas medan man lyssnar
    if(!DAILY.audio || DAILY.audio.dataset.src!==DAILY.src){ if(DAILY.audio) DAILY.audio.pause(); DAILY.audio=new Audio(DAILY.src); DAILY.audio.dataset.src=DAILY.src; DAILY.audio.addEventListener("ended",()=>dailyBtn(false)); }
    const p=DAILY.audio.play(); if(p) p.catch(()=>dailyBtn(false)); dailyBtn(true);
  });
  $("dailyMore").addEventListener("click",()=>{ if(DAILY.e){ dailyStop(); location.hash=DAILY.e.id; } });
  window.addEventListener("hashchange",()=>{ if(location.hash.length>1) dailyStop(); });
  function h2Prog(){
    const city=pick.city; if(!city) return;
    STAMPS=stampLoad();
    const all=walksIn(city), mine=Object.entries(STAMPS.lines).filter(([g,x])=>x.city===city && x.mode==="walk" && !g.startsWith("round-"));
    const rides=Object.entries(STAMPS.lines).filter(([g,x])=>x.city===city && x.mode!=="walk" && !g.startsWith("round-")).length;
    const gold=Object.values(STAMPS.lines).filter(x=>x.city===city && x.full).length;
    const n=Math.min(mine.length,all.length);
    $("progT").textContent = n||rides ? n+tr(" av ")+all.length+tr(" promenader") : tr("Samla stämplar");
    $("progS").textContent = n||rides ? [rides ? rides+" "+tr(rides===1?"linje":"linjer") : "", gold ? gold+" "+tr("guld") : ""].filter(Boolean).join(" · ") || tr("Fortsätt samla i stämpelhäftet") : tr("Gå en promenad eller åk en linje med GPS");
    $("progBar").style.width=Math.round(100*n/Math.max(1,all.length))+"%";
    $("progRow").hidden=false;
  }
  $("progRow").addEventListener("click",()=>setTab("me"));
  const WXC={};
  async function h2Build(){
    if(!H2 || !DATA || !pick.city) return;
    h2Prog(); h2Daily();
    const city=pick.city; h2Hero(WXC[city]||null);
    const w=await loadWx(city); if(pick.city===city){ WXC[city]=w; h2Hero(w); }
  }
  if(H2){
    document.body.classList.add("hem2");
    const go=()=>{ if(document.body.dataset.view==="home") h2Build(); };
    window.addEventListener("hashchange",()=>setTimeout(go,50));
    // stadsbyte (knapparna, positionen eller en öppnad tur) bygger om allt via buildTabs – Hem följer med direkt
    const bt0=buildTabs; let h2City=pick.city;
    buildTabs=function(){ const r=bt0.apply(this,arguments); if(pick.city!==h2City){ h2City=pick.city; setTimeout(go,0); } return r; };
    setInterval(go,60000); setTimeout(go,600); setTimeout(go,2500);
  }
  Object.assign(EN_UI,{"Dagens berättelse":"Today's story","Lyssna":"Listen","God natt":"Good night","God morgon":"Good morning","God dag":"Hello","God eftermiddag":"Good afternoon","God kväll":"Good evening",
    "Mörkt och juligt i ":"Dark and festive in ","Juletid i ":"Christmas time in ","Kvällsljus i ":"Evening light in ","Sommar i ":"Summer in ","Upptäck ":"Discover ",
    "Gå hela promenaden: ":"Take the whole walk: ","linjer":"lines","med inläst guide":"with a recorded guide","ny julvandring":"new Christmas walk","Åk hela turen: ":"Ride the whole tour: "," promenader":" walks","Samla stämplar":"Collect stamps","Fortsätt samla i stämpelhäftet":"Keep collecting in your stamp book",
    "Gå en promenad eller åk en linje med GPS":"Take a walk or ride a line with GPS","Animerade kort på Hem":"Animated cards on Home","Spårvagn, buss och båt – med berättelser om det du åker förbi":"Tram, bus and boat – with stories about what you pass","Guidade promenader i din egen takt":"Guided walks at your own pace","På · tryck för foton":"On · tap for photos","Av · tryck för att testa":"Off · tap to try","Testläge: ny Hem":"Test: new Home","Tryck för att stänga av":"Tap to turn off"});
  document.querySelectorAll("#dailySec [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  // ===== Utforska fritt: berättelser om det som finns där du är, och förslag i närheten =====
  var EXP={city:null, pts:null, load:null, watch:null, pos:null, acc:null, heard:new Set(), auto:true, round:null, track:[], posAt:0, stale:0, pocket:false, hiddenAt:0, audio:new Audio(), playing:null, nowKey:"", listKey:"", tick:0, wake:null};
  EXP.audio.preload="auto";
  // hörda platser minns i 60 dagar (nyckeln är namn + position, så den håller när turerna byggs om)
  const EXP_HEARD_DAYS=60;
  EXP.heardAt={};
  try{ const o=JSON.parse(localStorage.getItem("hp_exp_heard2")||"{}"), lim=Date.now()-EXP_HEARD_DAYS*864e5;
    for(const k in o) if(o[k]>lim) EXP.heardAt[k]=o[k]; }catch(e){}
  EXP.heard=new Set(Object.keys(EXP.heardAt));
  try{ EXP.auto=localStorage.getItem("hp_exp_auto")!=="0"; }catch(e){}
  const expKey=p=>p[0]+"@"+(+p[1]).toFixed(3)+","+(+p[2]).toFixed(3);
  const expSlug=c=>c==="Göteborg"?"goteborg":"stockholm";
  const MODE_SV={walk:"Promenad",tram:"Spårvagn",bus:"Buss",boat:"Båt",train:"Tåg"};
  function expFmt(m){ return m<1000 ? Math.round(m/10)*10+" m" : (m/1000).toFixed(1).replace(".",LANG==="en"?".":",")+" km"; }
  function expAreaDist(poly,pos,k){
    const P=poly.map(q=>[(q[1]-pos.lon)*111320*k,(q[0]-pos.lat)*111320]);
    let inside=false, best=Infinity;
    for(let i=0,j=P.length-1;i<P.length;j=i++){
      const [xi,yi]=P[i], [xj,yj]=P[j];
      if((yi>0)!==(yj>0) && 0<(xj-xi)*(0-yi)/(yj-yi)+xi) inside=!inside;
      const ex=xj-xi, ey=yj-yi, L=ex*ex+ey*ey, t=L?Math.max(0,Math.min(1,-(xi*ex+yi*ey)/L)):0;
      best=Math.min(best,Math.hypot(xi+t*ex,yi+t*ey));
    }
    return inside?0:best;
  }
  // fritt läge: den fristående versionen av texten (explore_build.py) – utan "strax kör vi …" och "till vänster"
  function freeOf(st){
    const so=storyOf(st); if(so.kids) return so;
    if(LANG==="en" && st.story_en) return st.free_en ? {text:st.free_en, audio:st.free_audio_en||null} : so;
    return st.free ? {text:st.free, audio:LANG==="en"?null:(st.free_audio||null)} : so;
  }
  ["play","pause","ended"].forEach(ev=>EXP.audio.addEventListener(ev,()=>{ expSyncBtns(); if(ev==="ended"){ const done=EXP.playing; setTimeout(()=>{ expRender(); setTimeout(()=>expBridge(done),900); },400); } }));
  (()=>{ let t=0; const hold=$("expPocketHold");
    const start=e=>{ e.preventDefault(); hold.classList.add("holding"); t=setTimeout(()=>{ hold.classList.remove("holding"); expPocket(false); },1200); };
    const stop=()=>{ clearTimeout(t); hold.classList.remove("holding"); };
    hold.addEventListener("pointerdown",start); ["pointerup","pointerleave","pointercancel"].forEach(ev=>hold.addEventListener(ev,stop));
    $("expPocket").addEventListener("contextmenu",e=>e.preventDefault());
  })();
  document.addEventListener("visibilitychange",()=>{
    if(document.body.dataset.view!=="explore") return;
    if(document.visibilityState==="hidden"){ EXP.hiddenAt=Date.now(); return; }
    expWake();
    if(EXP.hiddenAt && Date.now()-EXP.hiddenAt>30000 && EXP.auto && !EXP.pocket)
      $("expStatus").textContent=tr("Skärmen var avstängd, så platser du passerade under tiden berättades inte. Använd fickläge när telefonen ligger i fickan.");
    EXP.hiddenAt=0;
  });
  $("expPocketBtn").addEventListener("click",()=>{ enableCompass(); expPocket(true); });
  // ---- tumme upp/ner: visar oss vilka berättelser som är svaga eller ligger fel (adminsidan listar dem) ----
  const expVotes=(()=>{ try{ return JSON.parse(localStorage.getItem("hp_exp_votes")||"{}"); }catch(e){ return {}; } })();
  $("expUp").addEventListener("click",()=>{ const p=$("expNow")._p; if(p) expVote(expVotes[expKey(p)]===1?0:1); });
  $("expDown").addEventListener("click",()=>{ const p=$("expNow")._p; if(p) expVote(expVotes[expKey(p)]===-1?0:-1); });
  $("expWhy").addEventListener("click",e=>{ const c=e.target.closest(".chip"); if(!c) return; expVote(-1,c.dataset.why);
    let t=$("expWhyThx"); if(!t){ t=document.createElement("span"); t.id="expWhyThx"; t.className="exp-thx"; $("expWhy").appendChild(t); }
    t.textContent=tr("Tack! Vi tittar på det."); });
  // ---- spara området offline: platserna inom 1,5 km, deras turdata, ljud (båda språken) och bilder ----
  const EXP_OFF_R=1500;
  function expOffAreas(){ try{ return JSON.parse(localStorage.getItem("hp_offline_areas")||"[]"); }catch(e){ return []; } }
  $("expOffBtn").addEventListener("click",async()=>{
    const b=$("expOffBtn"); if(!EXP.pos || !EXP.pts || b.disabled) return;
    const here={lat:EXP.pos.lat,lon:EXP.pos.lon}, k=Math.cos(here.lat*Math.PI/180);
    const pts=EXP.pts.filter(p=>(p[7]?expAreaDist(p[7],here,k):distM(here,{lat:p[1],lon:p[2]},here.lat))<=EXP_OFF_R);
    const urls=new Set(["./","index.html","data/index.json","/data/explore-"+expSlug(EXP.city)+".json"]), ext=new Set();
    b.disabled=true; b.textContent=tr("Förbereder…");
    let n=0, fail=0;
    try{
      const tids=[...new Set(pts.map(p=>p[3]))];
      tids.forEach(id=>urls.add("data/tours/"+encodeURIComponent(id)+".json"));
      for(const id of tids){ let t; try{ t=await fetchTour(id); }catch(e){ fail++; continue; }
        pts.filter(p=>p[3]===id).forEach(p=>{ const st=t.stops[p[4]]; if(!st) return;
          [st.free_audio,st.free_audio_en,st.audio,st.audio_en,st.deep_audio,st.deep_audio_en].forEach(a=>a&&urls.add(a)); }); }
      pts.forEach(p=>{ if(p[6]) ext.add(p[6]); });
      const all=[...urls].map(u=>[u,false]).concat([...ext].map(u=>[u,true])), q=[...all], c=await caches.open(OFF);
      const worker=async()=>{ while(q.length){ const [u,x]=q.shift();
        try{ if(!(await c.match(u))){ const r = x ? await fetch(u,{mode:"cors"}).catch(()=>fetch(u,{mode:"no-cors"})) : await fetch(u);
            if(r.ok || r.type==="opaque") await c.put(u,r); else fail++; } }catch(e){ fail++; }
        n++; b.textContent=tr("Sparar… ")+Math.round(n/all.length*100)+" %"; } };
      await Promise.all([worker(),worker(),worker(),worker()]);
      const l=expOffAreas().filter(x=>!(x.city===EXP.city && distM(here,x,here.lat)<300)); l.push({city:EXP.city,lat:here.lat,lon:here.lon,n:pts.length,at:Date.now()});
      try{ localStorage.setItem("hp_offline_areas",JSON.stringify(l.slice(-12))); }catch(e){}
      try{ navigator.storage && navigator.storage.persist && navigator.storage.persist(); }catch(e){}
      hit("offline","explore-"+expSlug(EXP.city));
      b.disabled=false; label(b,"check",(fail?tr("Sparad (")+fail+tr(" filer saknas)"):tr("Området är sparat offline"))+" · "+pts.length+tr(" platser"));
    }catch(e){ b.disabled=false; b.textContent=tr("Kunde inte spara – försök igen"); }
  });
  // ---- gå en runda: ohörda platser i en slinga som börjar och slutar där du står ----
  const EXP_WALK=75;   // m per minut
  $("expRoundPick").addEventListener("click",e=>{ const b=e.target.closest("button[data-min]"); if(b) expRoundStart(+b.dataset.min); });
  $("expRoundEnd").addEventListener("click",expRoundEnd);
  if(/[?&]debug\b/.test(location.search)) window.__exp={EXP,expKey,expNear,get M(){ return EXPM.map; }};   // bara för tester
  if(/[?&]debug\b/.test(location.search)) window.__tour={showLook,get T(){ return T; },get S(){ return S; },render};
  // ---- Berätta mer: en längre fördjupning för en del platser (st.deep, explore_build.py) ----
  function expDeepOf(st){
    if(LANG==="en") return st.deep_en ? {text:st.deep_en, audio:st.deep_audio_en||null} : null;
    return st.deep ? {text:st.deep, audio:st.deep_audio||null} : null;
  }
  $("expDeep").addEventListener("click",()=>{
    const b=$("expDeep"), d=b._d, p=$("expNow")._p; if(!d || !p) return;
    const k="deep:"+expKey(p);
    $("expDeepText").textContent=d.text; $("expDeepText").hidden=false;
    if(!d.audio){ expDeepBtn(); return; }
    if(EXP.playing===k && !EXP.audio.paused){ EXP.audio.pause(); }
    else if(EXP.playing===k && EXP.audio.src){ EXP.audio.play().catch(()=>{}); }
    else { EXP.pick={pos:EXP.pos}; EXP.playing=k; EXP.audio.src=d.audio; EXP.audio.play().catch(()=>{}); expMedia(p); }
    expDeepBtn(); expSyncBtns();
  });
  ["play","pause","ended"].forEach(ev=>EXP.audio.addEventListener(ev,expDeepBtn));
  $("expImg").addEventListener("click",()=>$("expMore").click());
  // reserv när bygget inte hittade någon bild: huvudbilden i Wikipedia-artikeln som heter som platsen och ligger nära
  const EXP_IMG=new Map();
  let EXP_THQ=Promise.resolve();
  // promenadtexter börjar ibland med en vägbeskrivning ("Nu går vi …") – den passar inte i fritt läge
  const EXP_WAY=/^(nu (går|fortsätter|svänger|viker|tar) (vi|du)|(vi|du) (går|fortsätter|svänger|viker)|gå |fortsätt |sväng |härifrån (går|fortsätter)|now (we|you) (walk|head|continue|turn)|(walk|head|continue|turn) )/i;
  // kartläge: alla platser som prickar, din position och den valda platsen; tryck på en prick för att visa den
  const EXPM={map:null, ready:false, me:null, centered:false, dataKey:"", city:null};
  try{ EXP.mode=localStorage.getItem("hp_exp_mode")==="list"?"list":"map"; }catch(e){ EXP.mode="map"; }
  $("expModeList").addEventListener("click",()=>expSetMode("list"));
  $("expModeMap").addEventListener("click",()=>expSetMode("map"));
  $("expMe").addEventListener("click",()=>{ if(EXPM.map && EXP.pos) EXPM.map.easeTo({center:[EXP.pos.lon,EXP.pos.lat],zoom:Math.max(EXPM.map.getZoom(),15)}); });
  $("expCard").addEventListener("click",()=>{ enableCompass(); location.hash="utforska"; });
  $("expClose").addEventListener("click",()=>{ if(history.length>1 && document.referrer!==location.href) history.back(); else location.hash=""; setTimeout(()=>{ if(location.hash==="#utforska") location.hash=""; },300); });
  $("expAuto").addEventListener("click",()=>{ EXP.auto=!EXP.auto; try{ localStorage.setItem("hp_exp_auto",EXP.auto?"1":"0"); }catch(e){} expAutoBtn(); });
  $("expPlay").addEventListener("click",()=>{ const p=$("expNow")._p; if(p) expPlay(p); });
  $("expFrom").addEventListener("click",()=>{ const p=$("expNow")._p; if(p){ expLeave(); location.hash=p[3]; } });
  $("expText").addEventListener("click",()=>$("expText").classList.toggle("open"));
  Object.assign(EN_UI,{"Utforska fritt":"Explore freely","Gå vart du vill – guiden berättar om det som finns runt dig":"Go wherever you like – the guide tells you about what's around you",
    "Berättelser om det som finns runt dig":"Stories about what's around you",
    "Fickläge – lyssna med telefonen i fickan":"Pocket mode – listen with your phone in your pocket","Fickläge":"Pocket mode","Håll inne för att avsluta":"Press and hold to exit",
    "Berättar om ":"Telling you about ","rakt fram":"straight ahead","bakom dig":"behind you","till höger":"to your right","till vänster":"to your left",
    "norrut":"to the north","åt nordost":"to the northeast","österut":"to the east","åt sydost":"to the southeast","söderut":"to the south","åt sydväst":"to the southwest","västerut":"to the west","åt nordväst":"to the northwest",
    "Nästa berättelse: ":"Next story: ","Berätta mer":"Tell me more","Nästa på rundan: ":"Next on the walk: ","Gå en runda härifrån":"Take a walk from here","Avsluta rundan":"End the walk","Rundan":"The walk",
    "Hittade för få nya platser här för en runda.":"Couldn't find enough new places here for a walk.","Lägger rundan…":"Planning the walk…","Runda: ":"Walk: "," kvar":" left",
    "gångvägen kunde inte hämtas":"couldn't fetch the walking route","Rundan är klar! Du har hört alla ":"Walk complete! You've heard all ","Spara området offline":"Save this area offline","Området är sparat offline":"This area is saved offline","Förbereder…":"Preparing…"," platser":" places",
    "Berättelser, ljud och bilder inom 1,5 km härifrån, så att guiden fungerar utan täckning. Kartbilden behöver nät.":"Stories, audio and pictures within 1.5 km of here, so the guide works without coverage. The map background needs a connection.","Var berättelsen bra?":"Was the story good?","Bra berättelse":"Good story","Inte så bra":"Not so good","Vad var fel?":"What was wrong?",
    "Fel plats":"Wrong place","Fel fakta":"Wrong facts","För kort":"Too short","Tråkig":"Boring","Konstig text":"Odd text","ungefär ":"about ","Positionen har inte uppdaterats på ":"Your position hasn't updated for "," s. Kontrollera att platstjänster är på.":" s. Check that location services are on.",
    "Skärmen var avstängd, så platser du passerade under tiden berättades inte. Använd fickläge när telefonen ligger i fickan.":"The screen was off, so places you passed in the meantime weren't told. Use pocket mode when your phone is in your pocket.","Berättar automatiskt":"Tells automatically","Bara när jag trycker":"Only when I tap",
    "Kunde inte ladda platserna just nu.":"Couldn't load the places right now.","Tillåt platsåtkomst så att guiden vet var du är.":"Allow location access so the guide knows where you are.",
    "Laddar platserna…":"Loading places…","Inga berättelser inom två kilometer härifrån.":"No stories within two kilometres of here."," platser med berättelser inom 2 km":" places with stories within 2 km",
    "Du är här":"You are here","Lista":"List","Karta":"Map","Visa som":"Show as","Laddar kartan…":"Loading the map…","Kartan kunde inte visas här.":"The map can't be shown here.","Kartan kunde inte laddas. Kontrollera uppkopplingen.":"The map couldn't load. Check your connection."," bort":" away","hörd":"heard","Ingår i promenaden ":"Part of the walk ","Berättas på ":"Told on ","I närheten":"Nearby","Tillbaka":"Back"});
  document.querySelectorAll("#expView [data-tr], #expCard [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  // ===== Din berättelse: egna berättelser om en plats (röst, film, foto, text). Skickas till /api/ps och granskas innan de visas. =====
  // Media ligger i IndexedDB tills allt är uppladdat, så att en avbruten uppladdning (dålig täckning, appen stängd) kan fortsätta senare.
  const PS={findN:0, pos:null, map:null, media:{}, main:null, extra:new Set(), rec:null, recT:0, items:[], city:null, shown:new Set(), busy:false, layer:false};
  const PS_MAX_SECS=300, PS_MAX_FILE=300*1024*1024, PS_PART=8*1024*1024;
  let psIdbP=null;
  const psQPut=rec=>psQ("readwrite",st=>st.put(rec)), psQDel=id=>psQ("readwrite",st=>st.delete(id)), psQAll=()=>psQ("readonly",st=>st.getAll());
  const psMine=()=>{ try{ return JSON.parse(localStorage.getItem("hp_ps_mine")||"[]"); }catch(e){ return []; } };
  const psMineSave=l=>{ try{ localStorage.setItem("hp_ps_mine",JSON.stringify(l.slice(-50))); }catch(e){} };
  const psFmt=s=>Math.floor(s/60)+":"+String(Math.floor(s%60)).padStart(2,"0");
  const psMime=(kind)=>{ const c=kind==="video" ? ["video/mp4;codecs=avc1,mp4a","video/mp4","video/webm;codecs=vp9,opus","video/webm;codecs=vp8,opus","video/webm"] : ["audio/mp4","audio/webm;codecs=opus","audio/webm","audio/ogg"];
    try{ return c.find(t=>window.MediaRecorder && MediaRecorder.isTypeSupported(t))||""; }catch(e){ return ""; } };
  const psErr=t=>{ const e=$("psErr"); e.textContent=t||""; e.hidden=!t; if(t) e.scrollIntoView({behavior:"smooth",block:"center"}); };

  function psDirty(){ return $("psDone").hidden && (!!PS.main || Object.keys(PS.media||{}).length>0 || ["psText","psTitle"].some(i=>$(i).value.trim().length>0)); }
  // ett sätt att berätta i taget; knappen gör saken direkt (öppnar kameran, väljer foto; röst startas med en egen knapp). Sedan kan man lägga till:
  // skriv → foto, foto → skriv/prata, prata → skriv. Film klarar sig själv.
  const PS_EL={audio:"psAudioPart",video:"psVideoPart",photo:"psPhotoPart",text:"psTextPart"}, PS_EXTRA={text:["photo"],photo:["text","audio"],audio:["text"],video:[]};
  const psHas=k=>k==="text" ? $("psText").value.trim().length>0 : !!PS.media[k] || !!(PS.rec && PS.rec.kind===k);
  const psOnCell=()=>{ try{ const c=navigator.connection; return !!(c && c.type && c.type!=="wifi" && c.type!=="ethernet"); }catch(e){ return false; } };
  // ---- lyssnare och berättare: "har lyssnat", hjärtan och färdiga hälsningar (ingen fritext, inget konto) ----
  const PS_GREET={g1:"Tack för att du delade!",g2:"Jag minns också det här!",g3:"Vilket fint minne!"};
  const psJ=(k,d)=>{ try{ return JSON.parse(localStorage.getItem(k)||"")||d; }catch(e){ return d; } }, psJSet=(k,v)=>{ try{ localStorage.setItem(k,JSON.stringify(v)); }catch(e){} };
  const psIsMine=id=>psMine().some(x=>x.id===id);
  // berättaren: siffrorna för de egna berättelserna, och vad som är nytt sedan man tittade senast
  const psTot=j=>(j.listens||0)+(j.hearts||0)+Object.values(j.greets||{}).reduce((a,b)=>a+b,0);


  // ---- eget lager i Utforska fritt: besökarnas minnen i en lista, och röstberättelser spelas när man går förbi ----
  PS.heard=new Set(psJ("hp_ps_heard",[]));
  const psIcon=it=>it.vi?"#i-rec":it.au?"#i-mic":it.ph?"#i-camera":"#i-pen";
  EXP.audio.addEventListener("timeupdate",()=>{ const it=PS.playIt; if(it && EXP.playing==="ps:"+it.id && EXP.audio.currentTime>=10){ PS.playIt=null; psListened(it); } });
  EXP.audio.addEventListener("ended",()=>{ const it=PS.playIt; if(it && EXP.playing==="ps:"+it.id){ PS.playIt=null; psListened(it); } });

  // frågor som lockar fram personliga minnen; först platsen man står vid, sedan stadens och allmänna (växlar var 5:e sekund eller vid tryck)
  const PS_ASK=["Växte du upp i ett av husen här?","Träffade du din kärlek här?","Gick du i skolan här i närheten?","Hade du ditt första jobb här?","Minns du hur det såg ut här förr?",
    "Har du firat något stort här – ett bröllop, en student, en midsommar?","Har du en gammal bild härifrån?","Vad hände här som bara du vet om?","Lekte du här som barn?","Bodde din mormor eller farfar här?",
    "Jobbade du här en gång i tiden?","Gick du förbi här varje dag på väg till jobbet eller skolan?","Fanns det en affär eller ett kafé här som du saknar?","Hade du din första dejt här?",
    "Flyttade du hit från en annan stad eller ett annat land?","Var du med om något här som du aldrig glömmer?"];
  if(/[?&]debug\b/.test(location.search)) window.__ps={PS,PS_ASK};   // bara för tester
  $("psAskHere").addEventListener("click",()=>{ const p=$("expNow")._p; psOpen(p ? {lat:p[1],lon:p[2],name:p[0]} : null); });
  $("psAddBtn").addEventListener("click",()=>psOpen());
  $("psCard").addEventListener("click",()=>psOpen());
  $("mePs").addEventListener("click",()=>{ psOpen(); if(psMine().length) setTimeout(()=>{ const m=$("psMine"); if(m && !m.hidden) m.scrollIntoView({block:"start"}); },350); });
  $("psClose").addEventListener("click",()=>{ if(psDirty() && !confirm(tr("Vill du lämna? Det du har gjort i berättelsen sparas inte."))) return; psClose(); });
  $("psDoneOk").addEventListener("click",psClose);
  $("psHere").addEventListener("click",()=>{ psLocate(true); });
  document.querySelectorAll(".ps-kind").forEach(b=>b.addEventListener("click",()=>psKind(b.dataset.k)));
  $("psAudioBtn").addEventListener("click",psAudioToggle);
  $("psAudioDel").addEventListener("click",()=>{ delete PS.media.audio; $("psAudioGot").hidden=true; $("psAudioBtn").querySelector("span").textContent=tr("Börja prata"); });
  $("psExtra").querySelectorAll(".ps-plus").forEach(b=>b.addEventListener("click",()=>psAddExtra(b.dataset.x)));
  $("psCamFile").addEventListener("change",e=>{ psCamClose(); psVideoFile(e.target); });
  $("psFind").addEventListener("input",e=>{ clearTimeout(PS.findT); PS.findT=setTimeout(()=>psFind(e.target.value),350); });
  $("psFind").addEventListener("keydown",e=>{ if(e.key==="Enter"){ e.preventDefault(); clearTimeout(PS.findT); psFind(e.target.value); } if(e.key==="Escape") $("psFindList").hidden=true; });
  $("psFind").addEventListener("search",e=>{ if(!e.target.value) $("psFindList").hidden=true; });
  $("psVidRec").addEventListener("click",()=>psCamOpen());
  $("psVidFile").addEventListener("change",e=>psVideoFile(e.target));
  $("psVideoDel").addEventListener("click",()=>{ delete PS.media.video; $("psVideoGot").hidden=true; $("psVidPick").hidden=false; $("psWifiRow").hidden=true; $("psVideoNote").textContent=tr("Upp till 5 minuter. Filmar du här i appen blir filmen liten och snabb att skicka."); });
  $("psCamRec").addEventListener("click",psCamRec);
  $("psCamX").addEventListener("click",psCamClose);
  $("psCamFlip").addEventListener("click",()=>{ if(PS.rec) return; const f=PS.face==="user"?"environment":"user"; if(PS.camStream) PS.camStream.getTracks().forEach(t=>t.stop()); psCamOpen(f); });
  $("psPhotoFile").addEventListener("change",e=>psPhotoFile(e.target));
  $("psPhotoDel").addEventListener("click",()=>{ delete PS.media.photo; $("psPhotoGot").hidden=true; $("psPhotoPick").hidden=false; });
  $("psSend").addEventListener("click",psSend);
  $("psShowX").addEventListener("click",psShowClose);
  $("psShow").addEventListener("click",e=>{ if(e.target===$("psShow")) psShowClose(); });
  $("psHereBox").addEventListener("click",()=>{ const it=$("psHereBox")._it; if(!it) return; if(EXP.playing==="ps:"+it.id) EXP.audio.pause(); psShowItem(it); });
  $("psHeart").addEventListener("click",()=>{ const it=PS.showIt; if(!it) return; const on=$("psHeart").getAttribute("aria-pressed")!=="true";
    it.hearts=Math.max(0,(it.hearts||0)+(on?1:-1)); psReactSend(it,"h",on).then(()=>{ if(PS.showIt===it) psReactSync(it); }); psReactSync(it); psListened(it);
    if(on){ try{ navigator.vibrate && navigator.vibrate(30); }catch(e){} } });
  $("psGreet").querySelectorAll("button").forEach(b=>b.addEventListener("click",()=>{ const it=PS.showIt; if(!it) return; psReactSend(it,b.dataset.g); psReactSync(it); psListened(it); }));
  setTimeout(psMineCheck,3500);
  window.addEventListener("online",()=>setTimeout(psResume,2000));
  setTimeout(psResume,6000);
  try{ navigator.connection && navigator.connection.addEventListener && navigator.connection.addEventListener("change",()=>setTimeout(psResume,3000)); }catch(e){}
  Object.assign(EN_UI,{"Berätta om en plats":"Tell a story about a place","Har du ett minne från en plats? Berätta det med din röst, en film, ett foto eller några rader text.":"Do you have a memory of a place? Tell it with your voice, a video, a photo or a few lines of text.",
    "Var?":"Where?","Där jag står":"Where I am","Flytta kartan så att nålen hamnar på rätt ställe.":"Move the map so the pin is in the right spot.","Berätta":"Tell it","Prata in":"Speak","Film":"Video","Foto":"Photo","Skriv":"Write",
    "Börja prata":"Start talking","Spela in igen":"Record again","Klar – sluta spela in":"Done – stop recording","Ta bort":"Remove","Upp till 5 minuter.":"Up to 5 minutes.","Filma nu":"Film now","Välj en film":"Choose a video",
    "Upp till 5 minuter. Filmar du här i appen blir filmen liten och snabb att skicka.":"Up to 5 minutes. Filming here in the app keeps the video small and quick to send.","Ta eller välj ett foto":"Take or choose a photo",
    "Gamla bilder är extra roliga: så här såg det ut förr.":"Old pictures are extra fun: this is how it looked back then.","Skriv din berättelse här…":"Write your story here…","Om berättelsen":"About the story","Rubrik":"Title",
    "t.ex. Badet vid bryggan":"e.g. Swimming off the jetty","Vilket år ungefär? (om du vill)":"About what year? (optional)","t.ex. 1962":"e.g. 1962","Ditt namn eller en signatur (om du vill)":"Your name or a signature (optional)","t.ex. Gunnel, 78":"e.g. Gunnel, 78",
    "Jag har rätt att dela det här, och de som syns eller hörs har sagt ja. Berättelsen granskas innan den visas för andra.":"I have the right to share this, and anyone who can be seen or heard has agreed. The story is reviewed before others can see it.",
    "Skicka filmen först när jag är på wifi":"Send the video only when I'm on wifi","Skicka berättelsen":"Send the story","Klart":"Done","Mina berättelser":"My stories","Filma":"Film","Avbryt":"Cancel","Börja filma":"Start filming","Byt kamera":"Switch camera",
    "Berättat av en besökare":"Told by a visitor","Vi hittar inte din position. Flytta kartan till platsen du vill berätta om.":"We can't find your position. Move the map to the place you want to tell about.",
    "Telefonen kan inte spela in ljud här. Skriv i stället.":"Your phone can't record audio here. Write instead.","Tillåt mikrofonen för att kunna prata in.":"Allow the microphone to record.","Telefonen kan inte filma här. Välj en film du redan har.":"Your phone can't film here. Choose a video you already have.",
    "Tillåt kameran och mikrofonen för att kunna filma.":"Allow the camera and microphone to film.","Filmen är ":"The video is ","Filmen är för stor (högst 300 MB). Filma direkt här i appen i stället, då blir den mindre.":"The video is too large (max 300 MB). Film directly in the app instead, which makes it smaller.",
    "Filmen är längre än 5 minuter. Korta den i telefonens bildapp och välj den igen.":"The video is longer than 5 minutes. Trim it in your phone's photo app and choose it again.","Inspelningen kunde inte starta.":"The recording couldn't start.","Bilden kunde inte läsas.":"The picture couldn't be read.",
    "Avsluta inspelningen först.":"Finish the recording first.","Berätta något: prata in, filma, ta ett foto eller skriv minst en mening.":"Tell us something: speak, film, take a photo or write at least a sentence.","Skriv en rubrik eller några ord om bilden.":"Write a title or a few words about the picture.",
    "Ge berättelsen en rubrik.":"Give the story a title.","Välj platsen på kartan.":"Choose the place on the map.","Kryssa i rutan om att du får dela det här.":"Tick the box confirming you may share this.",
    "Just nu tar vi inte emot fler filmer. Försök igen senare eller skicka bara text och foto.":"We can't take more videos right now. Try later or send just text and a photo.","Det gick inte: ":"That didn't work: ","Det gick inte att skicka. Försök igen.":"Couldn't send. Please try again.",
    "Ingen uppkoppling. Försök igen när du har nät.":"No connection. Try again when you're online.","Tack för din berättelse!":"Thank you for your story!","Vi läser den och publicerar den snart. Du hittar den under Mina berättelser här nedanför.":"We'll read it and publish it soon. You'll find it under My stories below.",
    "Filmen skickas när telefonen är på wifi. Du kan stänga appen under tiden.":"The video will be sent when your phone is on wifi. You can close the app meanwhile.","Skickar… Du kan fortsätta använda appen. Stängs den fortsätter uppladdningen nästa gång du öppnar den.":"Sending… You can keep using the app. If it's closed, the upload continues next time you open it.",
    "Allt är skickat. Vi tittar på berättelsen och publicerar den snart.":"Everything is sent. We'll look at the story and publish it soon.","Uppladdningen blev inte klar. Den fortsätter automatiskt nästa gång du har nät.":"The upload didn't finish. It will continue automatically next time you're online.",
    "Din berättelse ”":"Your story “","” är uppladdad.":"” has been uploaded.","Väntar på uppladdning":"Waiting to upload","Kollar…":"Checking…","Publicerad":"Published","Inte publicerad":"Not published","Granskas":"Being reviewed","Borttagen":"Removed",
    "Ta bort ”":"Remove “","”? Den försvinner för alla och går inte att få tillbaka.":"”? It disappears for everyone and can't be restored.","Det gick inte att ta bort just nu. Försök igen när du har nät.":"Couldn't remove it right now. Try again when you're online.",
    "Här finns en berättelse från ":"There's a story here from ","en besökare":"a visitor","Berätta om en plats – röst, film, foto eller text":"Tell a story about a place – voice, video, photo or text","Dela ditt minne av en plats":"Share your memory of a place","Röst, film, foto eller text":"Voice, video, photo or text",
    "Växte du upp här? Träffade du din kärlek här? Berätta!":"Did you grow up here? Meet your love here? Tell us!","Tryck för fler frågor":"Tap for more questions",
    "Det är de personliga berättelserna som gör en plats levande: där du växte upp, där du jobbade, där något hände dig. Berätta med din röst, en film, ett foto eller några rader text.":"Personal stories are what bring a place to life: where you grew up, where you worked, where something happened to you. Tell it with your voice, a video, a photo or a few lines of text.",
    "Till exempel: Här växte jag upp. Varje sommar…":"For example: I grew up here. Every summer…","t.ex. Där jag träffade Gösta":"e.g. Where I met Gösta",
    "Har du ett eget minne från ":"Do you have a memory of ","Har du ett eget minne av ":"Do you have a memory of ","? Berätta det":"? Tell us",
    "Växte du upp i ett av husen här?":"Did you grow up in one of the houses here?","Träffade du din kärlek här?":"Did you meet your love here?","Gick du i skolan här i närheten?":"Did you go to school near here?",
    "Hade du ditt första jobb här?":"Did you have your first job here?","Minns du hur det såg ut här förr?":"Do you remember what it looked like here before?",
    "Har du firat något stort här – ett bröllop, en student, en midsommar?":"Did you celebrate something big here – a wedding, a graduation, a midsummer?","Har du en gammal bild härifrån?":"Do you have an old picture from here?",
    "Vad hände här som bara du vet om?":"What happened here that only you know about?","Lekte du här som barn?":"Did you play here as a child?","Bodde din mormor eller farfar här?":"Did your grandparents live here?",
    "Jobbade du på varvet?":"Did you work at the shipyard?","Åkte du spårvagn hit varje dag?":"Did you take the tram here every day?","Var du på Liseberg som barn?":"Did you go to Liseberg as a child?",
    "Var du på Ullevi en kväll du aldrig glömmer?":"Were you at Ullevi on a night you'll never forget?","Handlade du på Saluhallen med dina föräldrar?":"Did you shop at the market hall with your parents?",
    "Träffade du din kärlek i Kungsträdgården?":"Did you meet your love in Kungsträdgården?","Åkte du skridskor i Kungsträdgården?":"Did you skate in Kungsträdgården?","Jobbade du i hamnen?":"Did you work in the harbour?",
    "Jobbade du här en gång i tiden?":"Did you once work here?","Gick du förbi här varje dag på väg till jobbet eller skolan?":"Did you pass by here every day on your way to work or school?",
    "Fanns det en affär eller ett kafé här som du saknar?":"Was there a shop or café here that you miss?","Hade du din första dejt här?":"Did you have your first date here?",
    "Flyttade du hit från en annan stad eller ett annat land?":"Did you move here from another city or country?","Var du med om något här som du aldrig glömmer?":"Did something happen to you here that you'll never forget?",
    "Hur vill du berätta?":"How do you want to tell it?","Vill du lägga till något?":"Want to add something?","Skriv några rader":"Write a few lines","Lägg till ett foto":"Add a photo",
    "Vill du berätta på ett annat sätt? Det du redan har gjort tas bort.":"Tell it another way? What you've already made will be removed.",
    "Sök plats eller adress":"Search for a place or address","Hittade inget. Prova en annan stavning eller flytta kartan.":"Nothing found. Try another spelling or move the map.",
    "Välj en film du redan har":"Choose a video you already have",
    "Skicka en hälsning till den som berättade":"Send a greeting to the storyteller","Tack för att du delade!":"Thank you for sharing!","Jag minns också det här!":"I remember this too!","Vilket fint minne!":"What a lovely memory!",
    "Det här är din berättelse.":"This is your story.","Ta bort hjärtat":"Remove the heart","Ge ett hjärta":"Give a heart","1 har lyssnat":"1 person listened"," har lyssnat":" people listened",
    "1 har lyssnat på dina berättelser":"1 person has listened to your stories"," har lyssnat på dina berättelser":" people have listened to your stories","Nytt":"New",
    "Minnen från besökare":"Memories from visitors","En besökare":"A visitor","En besökare berättar: ":"A visitor tells: ","Spelar: ":"Playing: ","Här finns ett minne från ":"There's a memory here from "});
  document.querySelectorAll("#psView [data-tr], #psCam [data-tr], #psShow [data-tr], #psAddBtn [data-tr], #psCard [data-tr], #mePs [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  document.querySelectorAll("#psView [data-tr-aria], #psCam [data-tr-aria], #psShow [data-tr-aria]").forEach(e=>e.setAttribute("aria-label",tr(e.getAttribute("aria-label"))));
  document.querySelectorAll("#psView [data-tr-ph]").forEach(e=>e.setAttribute("placeholder",tr(e.getAttribute("placeholder"))));
  // ===== Mer om platsen: Wikipedia-text, bildgalleri och historiska bilder, hämtas först när man öppnar =====
  const PL={cache:new Map(), cur:null, imgs:[], lb:-1, depth:0};
  const PL_SKIP=/^(referenser|källor|noter|fotnoter|externa länkar|se även|vidare läsning|litteratur|galleri|bildgalleri|bilder|references|notes|sources|external links|see also|further reading|bibliography|gallery)$/i;
  const PL_BADNAME=/(\bmap\b|karta|kartan|logo|logga|coat[_ ]of[_ ]arms|vapen|flag|flagga|icon|ikon|symbol|signature|signatur|diagram|plan[_ ]över|\.svg$|\.gif$|commons-logo|wiki)/i;
  const PL_OLDCAT=/(histor|\bold\b|äldre|gamla|förr|1[5-9]\d0s|\b1[5-9]\d\d\b)/i;
  const PL_II={prop:"imageinfo",iiprop:"url|extmetadata|mime|size",iiurlwidth:"1280",iiextmetadatafilter:"DateTimeOriginal|Artist|LicenseShortName|ImageDescription|ObjectName"};
  // handskrivna rubriker per Wikipedia-artikel (public/teasers.json), hämtas en gång när vyn öppnas första gången
  let plCur=null;
  // ----- Snabbfakta och "Visste du att …": plockas ur Wikipedia-texten, varje kort leder till rätt mening i texten -----
  const PLF={
    sup:/\b(äldsta|största|enda|högsta|längsta|minsta|kändaste|mest kända|unika?|first in|oldest|largest|biggest|only|tallest|longest|smallest|most famous|unique)\b|\b(första|first)\b(?=\s+(i Sverige|i Norden|i världen|i landet|i staden|i Stockholm|i Göteborg|svenska|gången|in Sweden|in the world|time))/i,
    supNo:/största sannolikhet|enda(st)?\s+(en|ett)\b|den enda vägen/i,
    drama:/\b(brann\w*|brand(?:en)?\b|eldsvåda|revs|rivas|rivning|mord|mördad|spök|krig(?:et)?\\b|pest\\b|kolera|explo|sprängdes|skandal|hemlig|fängelse|häkte|avrättad|nobel|olycka|förlist|sjönk|smuggl|strejk|besatt|guld|konkurs|utfattig|misär|förslösade|förmögenhet|skattkammare|kungen\\b|drottningen?\\b|fire|burned|demolished|murder|ghost|war|plague|explosion|exploded|scandal|secret|prison|executed|shipwreck|sank|gold|bankrupt|fortune|royal)/i,
    life:/\b(bodde|levde|hyrde|föddes|dog|döpte|döptes|uppkallad|fick sitt namn|spelades in|filmades|lived|born|died|named after|was filmed)\b/i,
    dull:/församling|stiftet|förslag|regeringsform|stadsfullmäktige|nämnd|detaljplan|planändring|fastighet|kvarteret|ägs av|förvaltas|tomtbok|inlämna|kommun|municipality|parish|proposal|council/i,
    num:/(\d[\d\u00a0 ]{0,6}(?:,\d+)?|en|ett|två|tre|fyra|fem|sex|sju|åtta|nio|tio|tolv|hundra|tusen)\s+(miljoner|miljon|miljarder|våningar|meter|ton|rum|platser|sittplatser|kanoner|personer|människor|arbetare|fönster|trappsteg|kvadratmeter|m²|kronor|million|floors|storeys|rooms|seats|people|workers|windows|steps|square metres)\b/i,
    year:/\b(1[0-9]\d\d|20[0-2]\d)\b/,
  };
  { const h=$("plHero"); let x0=null, y0=0, moved=false;
    h.addEventListener("touchstart",e=>{ x0=e.touches[0].clientX; y0=e.touches[0].clientY; moved=false; },{passive:true});
    h.addEventListener("touchend",e=>{ if(x0===null) return; const dx=e.changedTouches[0].clientX-x0, dy=e.changedTouches[0].clientY-y0; x0=null;
      if(Math.abs(dx)>40 && Math.abs(dx)>Math.abs(dy)){ moved=true; plHeroStep(dx<0?1:-1); } });
    h.addEventListener("click",e=>{ if(moved){ moved=false; return; }
      const r=h.getBoundingClientRect(), fx=(e.clientX-r.left)/r.width;
      if(e.target.closest(".pl-hero-nav")){ plHeroStep(e.target.closest(".pl-hero-nav").dataset.d|0); return; }
      const x=PL.seq[PL.hi]; if(x) plLbOpen(PL.imgs.indexOf(x)); }); }
  window.addEventListener("popstate",()=>{
    if(!$("plLb").hidden){ plLbHide(); PL.depth=1; return; }
    if(!$("psView").hidden || document.querySelector("dialog[open]")) return;   // Bakåt stänger det som ligger överst först
    if(!$("plView").hidden && !(history.state && history.state.pl)){ plClose(); PL.depth=0; }
  });
  $("plClose").addEventListener("click",plBack);
  $("plLbClose").addEventListener("click",plBack);
  $("plLbPrev").addEventListener("click",()=>plLbStep(-1));
  $("plLbNext").addEventListener("click",()=>plLbStep(1));
  $("plLb").addEventListener("click",e=>{ if(e.target.id==="plLb") plBack(); });
  { let x0=null; const lb=$("plLb");
    lb.addEventListener("touchstart",e=>{ x0=e.touches[0].clientX; },{passive:true});
    lb.addEventListener("touchend",e=>{ if(x0===null) return; const dx=e.changedTouches[0].clientX-x0; x0=null; if(Math.abs(dx)>50) plLbStep(dx<0?1:-1); }); }
  document.addEventListener("keydown",e=>{
    if($("plView").hidden || document.querySelector("dialog[open]")) return;
    if(e.key==="Escape"){ e.preventDefault(); plBack(); }
    else if(!$("plLb").hidden && e.key==="ArrowRight") plLbStep(1);
    else if(!$("plLb").hidden && e.key==="ArrowLeft") plLbStep(-1);
  });
  $("expMore").addEventListener("click",async()=>{ const p=$("expNow")._p; if(!p) return; let st=null; try{ st=(await expStory(p)).st; }catch(e){}
    openPlace({name:p[0], lat:p[1], lon:p[2], st, explore:true, title:typeof p[7]==="string"?p[7]:"", tour:p[3]}); });
  Object.assign(EN_UI,{"Mer om platsen":"More about this place","Mer om platsen – bilder och historia":"More about this place – photos and history",
    "Bilder":"Photos","Visste du?":"Did you know?","Visste du att …":"Did you know …","Från guiden":"From the guide","Läs vidare":"Read on","Läs vidare i ":"Read on in ","Fördjupning":"In depth","Hämtar bilder och fakta…":"Fetching photos and facts…",
    "Tryck på en bild för att se den större, med fotograf och licens.":"Tap a photo to see it larger, with photographer and licence.",
    "Hela artikeln på Wikipedia (text CC BY-SA 4.0) ↗":"Full article on Wikipedia (text CC BY-SA 4.0) ↗",
    "Hittade ingen mer information om platsen.":"Couldn't find more information about this place.",
    "Kunde inte hämta mer just nu. Kontrollera uppkopplingen.":"Couldn't fetch more right now. Check your connection.",
    "Föregående":"Previous","Nästa":"Next","Stäng":"Close","Läs mer hos ":"Read more at ",
    "Bilder, historia och Wikipedia om ":"Photos, history and Wikipedia about "});
  document.querySelectorAll("#plView [data-tr], #expMore [data-tr], #pcMore [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  document.querySelectorAll("#plView [data-tr-aria], #plLb [data-tr-aria]").forEach(e=>e.setAttribute("aria-label",tr(e.getAttribute("aria-label"))));
  // ===== Gemensamt platskort: samma knapprad, ⋯-meny och tummar överallt =====
  function pcMenuOpen(title,items){
    const d=$("pcMenu"), box=$("pcMenuList"); $("pcMenuT").textContent=title||""; box.textContent="";
    items.filter(Boolean).forEach(it=>{
      const b=document.createElement(it.href?"a":"button"); b.className="pc-menu-it";
      if(it.href){ b.href=it.href; b.target="_blank"; b.rel="noopener"; } else b.type="button";
      b.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-'+(it.ic||"info")+'"/></svg>';
      const t=document.createElement("span"); t.textContent=it.label; b.appendChild(t);
      if(it.sub){ const sm=document.createElement("small"); sm.textContent=it.sub; t.appendChild(sm); }
      b.addEventListener("click",()=>{ d.close(); if(it.fn) setTimeout(it.fn,0); });
      box.appendChild(b);
    });
    try{ d.showModal(); }catch(e){ d.setAttribute("open",""); }
  }
  const walkTo=(lat,lon)=>"https://www.google.com/maps/dir/?api=1&travelmode=walking&destination="+lat+","+lon;
  const placeKey=(name,lat,lon)=>name+"@"+(+lat).toFixed(3)+","+(+lon).toFixed(3);
  function pcStop(){ const V=curView(); return V.kind==="stop" ? T.stops[V.i] : null; }
  function pcOpenPlace(){ const st=pcStop(); if(st) openPlace({name:st.name, lat:st.lat, lon:st.lon, st, tour:T.id}); }
  // kicker ("Om ca 3 min", "Du är här"), "Hållplats 4 av 9", ihopfälld text och tummar
  function pcUpdate(V){
    const way=V.kind!=="stop", st=way?null:T.stops[V.i];
    $("pcMore").hidden=way; $("pcFoot").hidden=way; $("pcDots").hidden=way;
    $("stageImg").disabled=way;
    if(!way){
      const so=storyOf(st), walk=T.mode==="walk", parts=[];
      if(S.started && !S.hopped){ const d=st.s-S.s;
        if(d>60) parts.push(walk ? tr("Om ")+(d>=1000?(d/1000).toFixed(1).replace(".",LANG==="en"?".":",")+" km":Math.round(d/10)*10+" m") : tr("Om ca ")+Math.max(1,Math.round(d/T.v/60))+" min");
        else if(d>-150) parts.push(walk?tr("Du är här"):tr("Vid hållplatsen")); }
      if(so.kids) parts.push(tr("Barnläge")); else if(KIDS) parts.push(tr("Vanlig berättelse – barnversion saknas här"));
      const lb=$("stageLabel"), t=parts.join(" · "); if(lb.textContent!==t){ lb.textContent=t; } lb.hidden=!t;
      $("pcCtx").textContent=(walk?tr("Plats "):tr("Hållplats "))+(guided.indexOf(V.i)+1)+tr(" av ")+guided.length;
      pcVoteSync(st);
    }
    const p=$("story"), talking=S.narr && !S.narr.done && S.narr.kind==="story" && S.narr.idx===V.i;
    p.classList.toggle("clamp", !way && !talking && !S.storyOpen);
    requestAnimationFrame(()=>{ $("storyMore").hidden = !p.classList.contains("clamp") || p.scrollHeight<=p.clientHeight+2; });
  }
  $("storyMore").addEventListener("click",()=>{ S.storyOpen=true; $("story").classList.remove("clamp"); $("storyMore").hidden=true; });
  $("pcMore").addEventListener("click",pcOpenPlace);
  $("stageImg").addEventListener("click",pcOpenPlace);
  $("pcDots").addEventListener("click",()=>{ const st=pcStop(); if(!st) return;
    pcMenuOpen(st.name,[
      {ic:"nav",label:tr("Visa vägen"),href:walkTo(st.lat,st.lon)},
      {ic:"share",label:tr("Dela turen"),fn:()=>$("shareBtn").click()},
      {ic:"mic",label:tr("Berätta något om platsen"),sub:tr("Ett minne, ett foto eller en rättelse"),fn:()=>psOpen({lat:st.lat,lon:st.lon,name:st.name})},
      ugcOk!==false && {ic:"flag",label:tr("Rapportera fel"),fn:()=>fbOpen("fel")},
    ]); });
  function pcVoteSync(st){ const v=expVotes[placeKey(st.name,st.lat,st.lon)]||0;
    $("pcUp").setAttribute("aria-pressed",v===1?"true":"false"); $("pcDown").setAttribute("aria-pressed",v===-1?"true":"false"); }
  function pcVote(dir){ const st=pcStop(); if(!st) return; const k=placeKey(st.name,st.lat,st.lon), vote=expVotes[k]===dir?0:dir;
    if(vote) expVotes[k]=vote; else delete expVotes[k];
    try{ localStorage.setItem("hp_exp_votes",JSON.stringify(expVotes)); }catch(e){}
    pcVoteSync(st);
    try{ fetch("/api/vote",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({place:k,city:T.city,tour:T.id,dev:devId,vote,reason:""})}).catch(()=>{}); }catch(e){}
    if(vote===-1 && ugcOk!==false) pcMenuOpen(tr("Vad var fel?"),[
      {ic:"flag",label:tr("Rapportera fel"),sub:tr("Fel fakta, fel plats eller konstig text"),fn:()=>fbOpen("fel")},
      {ic:"x",label:tr("Inget särskilt")} ]);
  }
  $("pcUp").addEventListener("click",()=>pcVote(1));
  $("pcDown").addEventListener("click",()=>pcVote(-1));
  // ---- Titta ut: litet kort över kartan, turkortet ligger kvar på hållplatsen ----
  // utsiktspunkter utan titel: namnet står oftast i texten ("Till vänster står Blå porten, …")
  function lookName(L){
    const t=lookTitle(L); if(t) return t;
    const m=String(L.text||"").match(/(?:står|ligger|syns|ser du|skymtar|reser sig|passerar vi|tornar upp sig)\s+([A-ZÅÄÖ][^,.;:!?()]{1,40}?)(?=[,.;:!?(]| som | med | och | där | från | till | på | i dag|$)/);
    return m ? m[1].trim() : lookLbl(L);
  }
  function peekShow(){
    const P=S.peek, L=P && T.looks[P.k]; if(!L) return;
    const im=L.images && L.images[0], th=$("lpImg");
    th.style.backgroundImage=im?cssUrl(im.src):""; th.hidden=!im;
    $("lpK").textContent=lookLbl(L); $("lpName").textContent=lookName(L); $("lpText").textContent=P.text||lookText(L);
    $("lookPeek").hidden=false;
  }
  function peekTick(){
    const P=S.peek; if(!P || $("lookPeek").hidden) return;
    const talking=S.narr && S.narr.kind==="look" && S.narr.idx===P.k;
    if(!talking && Date.now()-P.t>35000){ $("lookPeek").hidden=true; S.peek=null; }
  }
  $("lookPeek").addEventListener("click",()=>{ const P=S.peek, L=P && T.looks[P.k]; if(!L) return;
    const nm=lookName(L); openPlace({name:nm, lat:L.lat, lon:L.lon, st:{name:nm, story:lookText(L), images:L.images||[]}, look:P.k, tour:T.id}); });
  // ---- Utforska: verktygen i ⋯ uppe till höger, platsens val i ⋯ på kortet ----
  $("expMenuBtn").addEventListener("click",()=>pcMenuOpen(tr("Utforska"),[
    {ic:"headphones",label:tr("Fickläge"),sub:tr("Lyssna med telefonen i fickan"),fn:()=>$("expPocketBtn").click()},
    {ic:"mic",label:tr("Berätta om en plats"),sub:tr("Röst, film, foto eller text"),fn:()=>$("psAddBtn").click()} ]));
  $("expDots").addEventListener("click",()=>{ const p=$("expNow")._p; if(!p) return; const d=$("expDeep")._d;
    pcMenuOpen(p[0],[
      {ic:"nav",label:tr("Visa vägen"),href:walkTo(p[1],p[2])},
      d && d.audio && {ic:"book",label:tr("Lyssna på fördjupningen"),sub:tr("ca ")+Math.max(1,Math.round(d.text.length/14/60))+" min",fn:()=>$("expDeep").click()},
      {ic:"mic",label:tr("Berätta något om platsen"),sub:tr("Ett minne, ett foto eller en rättelse"),fn:()=>psOpen({lat:p[1],lon:p[2],name:p[0]})},
      {ic:"flag",label:tr("Rapportera fel"),fn:()=>{ expVote(-1); $("expWhy").scrollIntoView({behavior:"smooth",block:"center"}); }} ]); });
  // ---- Mer om platsen: Lyssna, Visa vägen, ⋯, källor och besökarnas minnen ----
  function plActs(o){
    const lis=$("plListen"); let fn=null;
    if(o.explore){ const p=$("expNow")._p; if(p && Math.abs(p[1]-o.lat)<1e-6 && Math.abs(p[2]-o.lon)<1e-6) fn=()=>$("expPlay").click(); }
    else if(T && o.tour===T.id && o.look!=null){ const L=T.looks[o.look]; fn=()=>play("look",o.look,lookAudio(L),readMs(lookText(L))); }
    else if(T && o.tour===T.id && o.st){ const i=T.stops.indexOf(o.st); if(i>=0 && o.st.story) fn=()=>{ const so=storyOf(o.st); play("story",i,so.audio,readMs(so.text)); S.cur={kind:"stop",i,t:Date.now()}; S.shownKey=""; render(); }; }
    lis.hidden=!fn; lis.onclick=fn;
    $("plWay").href=walkTo(o.lat,o.lon);
  }
  $("plDots").addEventListener("click",()=>{ const o=PL.cur; if(!o) return;
    pcMenuOpen(o.name,[
      {ic:"mic",label:tr("Berätta något om platsen"),sub:tr("Ett minne, ett foto eller en rättelse"),fn:()=>psOpen({lat:o.lat,lon:o.lon,name:o.name})},
      navigator.share && {ic:"share",label:tr("Dela platsen"),fn:()=>navigator.share({title:o.name,text:o.name+" – Hoppa på",url:location.origin+"/"}).catch(()=>{})},
      T && o.tour===T.id && !o.explore && ugcOk!==false && {ic:"flag",label:tr("Rapportera fel"),fn:()=>{ plBack(); setTimeout(()=>fbOpen("fel"),250); }},
      o.explore && {ic:"flag",label:tr("Rapportera fel"),fn:()=>{ plBack(); setTimeout(()=>{ expVote(-1); $("expWhy").scrollIntoView({behavior:"smooth",block:"center"}); },250); }} ]); });
  $("plMemBtn").addEventListener("click",()=>{ const o=PL.cur; if(o) psOpen({lat:o.lat,lon:o.lon,name:o.name}); });
  // källorna berättelsen och korten bygger på – det man kan kontrollera själv
  function plSources(o,w){
    const ul=$("plSrc"), seen=new Set(); ul.textContent="";
    const add=(href,text)=>{ if(!href || !/^https:\/\//.test(href) || seen.has(href)) return; seen.add(href);
      const li=document.createElement("li"), a=document.createElement("a"); a.href=href; a.target="_blank"; a.rel="noopener"; a.textContent=text+" ↗"; li.appendChild(a); ul.appendChild(li); };
    if(w) add("https://"+w.host+"/wiki/"+encodeURIComponent(w.title.replace(/ /g,"_")),"Wikipedia: "+w.title);
    ((o.st&&o.st.more)||[]).forEach(c=>{ if(c.src){ let h=""; try{ h=new URL(c.src).hostname.replace(/^www\./,""); }catch(e){} add(c.src,h+((c.h)?": "+c.h:"")); } });
    ((o.st&&o.st.sources)||[]).forEach(x=>add(typeof x==="string"?x:x.url, typeof x==="string"?x.replace(/^https:\/\/(www\.)?/,"").slice(0,60):(x.title||x.url)));
    if(PL.imgs.length){ const li=document.createElement("li"); li.textContent=tr("Bilder: fotograf och licens står vid varje bild (Wikimedia Commons och museernas samlingar)."); ul.appendChild(li); }
    $("plSrcSec").hidden=!seen.size;
  }
  // ===== Headlines: tidslinjespel – lägg rubrikerna i kronologisk ordning =====
  // Dagens tidslinje: samma tio brickor för alla i staden under dygnet. Fritt spel: tre liv, så långt du kommer.
  const HL={data:null, g:null, busy:false};
  function hlLS(k,v){ try{ if(v===undefined) return JSON.parse(localStorage.getItem(k)||"null"); localStorage.setItem(k,JSON.stringify(v)); }catch(e){ return null; } }
  function hlToday(){ const d=new Date(); return d.getFullYear()+"-"+String(d.getMonth()+1).padStart(2,"0")+"-"+String(d.getDate()).padStart(2,"0"); }
  const HL_DAY_N=10;
  function hlDayKey(city){ return "hp_hl_day_"+city; }
  window.addEventListener("popstate",()=>{ if(!$("hlView").hidden && $("plView").hidden && !(history.state && history.state.hl)) hlClose(); });
  $("hlClose").addEventListener("click",hlBack);
  $("hlTabDay").addEventListener("click",()=>{ if(!HL.busy && HL.g && HL.g.mode!=="day") hlStart("day"); });
  $("hlTabFree").addEventListener("click",()=>{ if(!HL.busy && HL.g && HL.g.mode!=="free") hlStart("free"); });
  $("hlEntry").addEventListener("click",()=>openHeadlines());
  document.addEventListener("keydown",e=>{ if(!$("hlView").hidden && $("plView").hidden && e.key==="Escape"){ e.preventDefault(); hlBack(); } });
  function hlEntryMeta(){ const s=hlLS(hlDayKey(pick.city)); $("hlEntryMeta").textContent = s && s.day===hlToday() && s.res && s.res.length>=HL_DAY_N ? tr("Dagens tidslinje: ")+s.res.filter(Boolean).length+"/"+s.res.length+" "+tr("rätt") : tr("Dagens tidslinje")+" · "+HL_DAY_N+" "+tr("brickor"); }
  hlEntryMeta();
  // delad länk: /#headlines öppnar dagens tidslinje
  if(location.hash==="#headlines"){ try{ history.replaceState(null,"",location.pathname+location.search); }catch(e){} setTimeout(()=>openHeadlines("day"),400); }
  Object.assign(EN_UI,{"Lägg stadens historia i rätt ordning – dagens tidslinje":"Put the city's history in the right order – today's timeline",
    "Dagens tidslinje":"Today's timeline","Fritt spel":"Free play","Hände det här före eller efter? Dra brickan dit den hör hemma – eller tryck på en lucka.":"Did this happen before or after? Drag the tile to where it belongs – or tap a gap.",
    "Var på tidslinjen hör den här hemma?":"Where on the timeline does this belong?","Rätt!":"Correct!","Fel – det hände ":"Wrong – it happened in ",
    "rätt":"correct","Nya brickor i morgon. Tryck på en bricka för att läsa mer.":"New tiles tomorrow. Tap a tile to read more.","Dela resultatet":"Share your result",
    "Spela fritt":"Free play","Slut på liv":"Out of lives","Slut på brickor":"Out of tiles","bricka":"tile","brickor":"tiles","Nytt rekord!":"New record!",
    "Ditt rekord: ":"Your record: ","Spela igen":"Play again","Före ":"Before ","Efter ":"After ","Lägg brickan här: ":"Place the tile here: ",
    "Läs mer om platsen":"More about this place","Lägg stadens historia i rätt ordning":"Put the city's history in the right order",
    "Dagens tidslinje: ":"Today's timeline: ","Topplista i dag":"Today's leaderboard","spelare":"players","Hämtar topplistan…":"Loading the leaderboard…","Topplistan går inte att nå just nu.":"The leaderboard can't be reached right now.","Anonym":"Anonymous","du":"you","Ditt namn":"Your name","Ditt namn på topplistan":"Your name on the leaderboard","Spara":"Save","Byt namn på topplistan":"Change your name on the leaderboard","Vill du synas med namn? Annars står du som Anonym.":"Want to show your name? Otherwise you're listed as Anonymous.","Byt namn":"Change name","Flest rätt vinner, vid lika gäller snabbast tid. Ett försök per dag.":"Most correct wins; ties go to the fastest time. One try per day.","plats ":"rank ","av ":"of ","Det namnet går inte att använda. Välj ett annat.":"That name can't be used. Please choose another.","Tryck för mer · dra för att placera":"Tap for more · drag to place","Spela ett spel!":"Play a game!","Hur väl känner du din stad?":"How well do you know your city?","Lägg historien i rätt ordning":"Put history in the right order","Bricka ":"Tile "});
  document.querySelectorAll("#hlView [data-tr], #hlEntryWrap [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  document.querySelectorAll("#hlView [data-tr-aria]").forEach(e=>e.setAttribute("aria-label",tr(e.getAttribute("aria-label"))));

  // ===== Blindbiljett: veckans hemliga mål. Vägen dit räknas ut från där du står (SL:s reseplanerare via /api/sl?op=trip),
  // instruktionerna kommer ett steg i taget, ledtrådarna bygger spänning och målet avslöjas först när du är framme.
  // Målen och ledtrådarna väljs för hand i tools/blind_build.py -> public/blind/<stad>.json. Bara Stockholm än så länge.
  const BB={data:{}, prom:{}, len:"mid", plan:null, planning:0, run:null, watch:null, pos:null, map:null, audio:null, gift:null, tick:0};
  const BB_CITY={"Stockholm":{slug:"stockholm",api:"/api/sl",lat:59.3293,lon:18.0686,ticket:"En SL-biljett räcker",valid:72},
    "Göteborg":{slug:"goteborg",api:"/api/vt",lat:57.7089,lon:11.9746,ticket:"En Västtrafik-biljett räcker",valid:88}};
  const BB_LEN={short:{lo:40,hi:85,mid:65,label:"ca 1 h"},mid:{lo:90,hi:190,mid:150,label:"2–3 h"},long:{lo:180,hi:330,mid:240,label:"Halvdag"}};
  const bbEsc=s=>String(s==null?"":s).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
  const bbLS=(k,v)=>{ try{ if(v===undefined){ const x=localStorage.getItem(k); return x?JSON.parse(x):null; } if(v===null) localStorage.removeItem(k); else localStorage.setItem(k,JSON.stringify(v)); }catch(e){ return null; } };
  const bbD=(a,b)=>distM(a,b,a.lat);
  const bbHM=t=>new Date(t).toLocaleTimeString(LANG==="en"?"en-GB":"sv-SE",{hour:"2-digit",minute:"2-digit",timeZone:"Europe/Stockholm"});
  // ISO-vecka, t.ex. "2026-W51"
  function bbWeekKey(d){ d=new Date(Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())); const day=d.getUTCDay()||7; d.setUTCDate(d.getUTCDate()+4-day);
    const y0=new Date(Date.UTC(d.getUTCFullYear(),0,1)); return d.getUTCFullYear()+"-W"+String(Math.ceil(((d-y0)/864e5+1)/7)).padStart(2,"0"); }
  const BB_IC={
    bus:'<path d="M6 4h12a2 2 0 0 1 2 2v10H4V6a2 2 0 0 1 2-2z"/><path d="M4 11h16M7 20v-4M17 20v-4"/><circle cx="8" cy="14" r=".6"/><circle cx="16" cy="14" r=".6"/>',
    tram:'<rect x="6" y="5" width="12" height="12" rx="2"/><path d="M6 11h12M9 21l1.5-4M15 21l-1.5-4M10 2h4M12 2v3"/>',
    metro:'<rect x="5" y="3" width="14" height="14" rx="4"/><path d="M5 10h14M8 21l2-4M16 21l-2-4"/>',
    train:'<rect x="5" y="3" width="14" height="14" rx="3"/><path d="M5 10h14M9 21l1.5-4M15 21l-1.5-4"/><circle cx="9" cy="13.5" r=".6"/><circle cx="15" cy="13.5" r=".6"/>',
    boat:'<path d="M3 17c2 1.5 4 1.5 6 0s4-1.5 6 0 4 1.5 6 0"/><path d="M5 14l1-5h12l1 5"/><path d="M12 9V4"/>',
    walk:'<circle cx="13" cy="4" r="1.6"/><path d="M10 21l2-6-2-3 1-5 3 3 3 1M8 12l2-5M14 15l2 6"/>'};
  const bbIc=(m,cls)=>'<svg class="'+(cls||"bb-ic")+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(BB_IC[m]||BB_IC.bus)+'</svg>';
  const BB_MODE={bus:"Buss",tram:"Spårvagn",metro:"Tunnelbana",train:"Tåg",boat:"Båt",walk:"Promenad"};
  const bbTx=(t,k)=>LANG==="en" && t[k+"_en"] ? t[k+"_en"] : t[k];

  function bbLoad(city){
    const c=BB_CITY[city]; if(!c) return Promise.resolve(null);
    if(BB.prom[city]) return BB.prom[city];
    return BB.prom[city]=fetch("/blind/"+c.slug+".json").then(r=>r.ok?r.json():null).then(j=>{ BB.data[city]=j; return j; }).catch(()=>{ BB.prom[city]=null; return null; });
  }
  // veckans pott: den här veckan, annars den senaste som finns (så att biljetten aldrig försvinner)
  function bbWeek(d){ if(!d||!d.weeks||!d.weeks.length) return null; const k=bbWeekKey(new Date());
    return d.weeks.find(w=>w.week===k) || d.weeks.filter(w=>w.week<=k).sort((a,b)=>a.week<b.week?1:-1)[0] || d.weeks[0]; }
  async function bbEntrySync(){
    const w=$("bbEntryWrap"); if(!w) return; const city=pick.city;
    if(!BB_CITY[city]){ w.hidden=true; return; }
    w.hidden=false;
    const d=await bbLoad(city); if(pick.city!==city) return;
    const wk=bbWeek(d); w.hidden=!wk; if(!wk) return;
    const run=bbLS("hp_bb_run"), done=(bbLS("hp_bb_done")||{})[wk.week];
    $("bbEntryK").textContent=tr("Veckans blindbiljett")+" · "+tr("v. ")+(+wk.week.split("W")[1]);
    if(run && run.phase!=="done" && run.city===city){ $("bbEntryT").textContent=tr("Ditt äventyr pågår"); $("bbEntryS").textContent=tr("Fortsätt där du slutade"); }
    else if(done){ $("bbEntryT").textContent=tr("Du hittade till ")+done.name; $("bbEntryS").textContent=tr("Ge bort biljetten, eller vänta på nästa – den släpps på måndag"); }
    else { $("bbEntryT").textContent=tr("Vart ska du? Ingen aning."); $("bbEntryS").textContent=tr("Ett hemligt äventyr – steg för steg dit och tillbaka"); }
  }

  window.addEventListener("popstate",()=>{ if(!$("bbView").hidden && $("plView").hidden && !document.querySelector("dialog[open]") && !(history.state && history.state.bb)) bbHide(); });
  document.addEventListener("keydown",e=>{ if(!$("bbView").hidden && $("plView").hidden && !document.querySelector("dialog[open]") && e.key==="Escape"){ e.preventDefault(); bbBack(); } });
  $("bbClose").addEventListener("click",bbBack);
  $("bbEntry").addEventListener("click",bbOpen);


  const bbTripMin=j=>(Date.parse(j.arrives)-Math.min(Date.now(),Date.parse(j.departs)))/60000;
  const bbWalkM=j=>j.legs.filter(l=>l.type==="walk").reduce((s,l)=>s+(l.meters||0),0);





  $("bbGiftCancel").addEventListener("click",()=>$("bbGift").close());
  $("bbGiftForm").addEventListener("submit",e=>{
    e.preventDefault();
    const fr=$("bbGiftFrom").value.trim().slice(0,40), m=$("bbGiftMsg").value.trim().slice(0,140); if(fr) bbLS("hp_bb_from",fr);
    const city=(BB.run&&BB.run.city)||(BB_CITY[pick.city]?pick.city:"Stockholm");
    const u=new URL(location.origin+"/"); u.searchParams.set("bb",BB_CITY[city].slug); if(fr) u.searchParams.set("fr",fr); if(m) u.searchParams.set("m",m);
    const txt=(fr?fr+tr(" har gett dig"):tr("Du har fått"))+tr(" en blindbiljett i ")+city+tr(" – ett hemligt äventyr där du inte vet vart du ska.");
    $("bbGift").close(); hit("blind_gift","");
    if(navigator.share) navigator.share({title:tr("Blindbiljett"),text:txt,url:u.toString()}).catch(()=>{});
    else { try{ navigator.clipboard.writeText(txt+" "+u.toString()); alert(tr("Länken är kopierad. Klistra in den i ett meddelande.")); }catch(_){ prompt(tr("Kopiera länken"),u.toString()); } }
  });
  // delad länk: /?bb=stockholm[&fr=Namn&m=Hälsning]
  (function(){
    const q=new URLSearchParams(location.search); let g=null;
    // språkvalet första gången kan ladda om sidan: då ligger länkens innehåll kvar en stund i sessionStorage
    if(q.has("bb")){ g={slug:q.get("bb"),fr:(q.get("fr")||"").slice(0,40),m:(q.get("m")||"").slice(0,140),at:Date.now()};
      try{ sessionStorage.setItem("hp_bb_link",JSON.stringify(g)); }catch(e){}
      try{ ["bb","fr","m"].forEach(k=>q.delete(k)); history.replaceState(null,"",location.pathname+(q.toString()?"?"+q:"")); }catch(e){} }
    else { try{ g=JSON.parse(sessionStorage.getItem("hp_bb_link")||"null"); }catch(e){} if(!g || Date.now()-g.at>120000) return; }
    try{ if(localStorage.getItem("hp_lang")!==null) sessionStorage.removeItem("hp_bb_link"); }catch(e){}
    const city=Object.keys(BB_CITY).find(c=>BB_CITY[c].slug===g.slug) || "Stockholm";
    if(g.fr||g.m) BB.gift={city,fr:g.fr,m:g.m};
    setTimeout(()=>{ if(pick.city!==city && BB_CITY[city]){ pick.city=city; pick.mode=null; try{ saveCity(city); buildTabs(); }catch(e){} } bbOpen(); },500);
  })();
  Object.assign(EN_UI,{"Veckans blindbiljett":"This week's mystery ticket","Blindbiljett":"Mystery ticket","v. ":"wk ","Vart ska du? Ingen aning.":"Where are you going? No idea.",
    "Ett hemligt äventyr – steg för steg dit och tillbaka":"A secret adventure – step by step there and back","Ditt äventyr pågår":"Your adventure is under way","Fortsätt där du slutade":"Pick up where you left off",
    "Du hittade till ":"You found your way to ","Ge bort biljetten, eller vänta på nästa – den släpps på måndag":"Give the ticket away, or wait for the next one – it's out on Monday",
    "Du vet inte vart du ska. Följ instruktionerna ett steg i taget – till fots, med buss, spårvagn eller båt – och kom tillbaka dit du började. En ny biljett varje måndag.":"You don't know where you're going. Follow the instructions one step at a time – on foot, by bus, tram or boat – and get back to where you started. A new ticket every Monday.",
    "Hur lång tid har du?":"How much time do you have?","ca 1 h":"about 1 h","2–3 h":"2–3 h","Halvdag":"Half a day","Start: där du står":"Start: where you are","Okänt mål":"Unknown destination","Räknar ut din resa…":"Working out your trip…",
    "Riv biljetten och börja":"Tear the ticket and go","Ge bort biljetten":"Give the ticket away","Det finns ingen blindbiljett här än.":"There's no mystery ticket here yet.",
    "Blindbiljetten behöver veta var du står för att kunna räkna ut vägen dit och tillbaka. Slå på platstjänster och försök igen.":"The mystery ticket needs to know where you are to work out the way there and back. Turn on location services and try again.",
    "Blindbiljetten utgår från där du står, och du verkar inte vara i ":"The mystery ticket starts from where you are, and you don't seem to be in "," just nu.":" right now.",
    "Du står nästan vid veckans mål redan! Gå en bit bort och försök igen.":"You're practically at this week's destination already! Walk a bit further away and try again.",
    "Reseplaneraren svarar inte just nu. Försök igen om en stund.":"The journey planner isn't answering right now. Try again in a while.","Tillbaka hos dig efter":"Back where you started after","ca ":"about ",
    "Ingen biljett behövs":"No ticket needed","En SL-biljett räcker":"One SL ticket is enough","En Västtrafik-biljett räcker":"One Västtrafik ticket is enough","Två enkelbiljetter eller ett periodkort":"Two single tickets or a travel pass","Du går":"You walk","Resor":"Rides","Biljett":"Ticket","Tillbaka":"Back","Terräng":"Terrain","Bara promenad":"Walking only","Räknat med ca ":"Allowing about "," min på plats":" min there"," – tid för fika eller lunch.":" – time for a coffee or lunch.",
    "Det här är veckans mål som passar bäst härifrån.":"This is the destination this week that fits best from here.",
    "Det är mörkt när du är framme, och vägen dit går genom en park. Ta gärna med en ficklampa – eller vänta till i morgon.":"It will be dark when you arrive, and the way there goes through a park. Bring a torch – or wait until tomorrow.",
    "Det blir mörkt ca ":"It gets dark around ",". Börja senast ":". Start by "," om du vill vara ute medan det är ljust.":" if you want to be out while it's light.","Provgången av Hoppa på ":"Tested on foot by Hoppa på on ",
    "Snart framme. Kliv av vid nästa hållplats.":"Almost there. Get off at the next stop.","Planerar om…":"Re-planning…","Det gick inte. Försök igen":"That didn't work. Try again","På väg tillbaka":"On the way back","Mål: okänt":"Destination: unknown","Till där du började":"To where you started",
    "Steg ":"Step "," av ":" of ","Gå":"Walk","Åk":"Ride","till målet":"to the destination","tillbaka dit du började":"back to where you started","till ":"to ","Gå ":"Walk ",
    "Följ linjen på kartan till frågetecknet. Där är målet.":"Follow the line on the map to the question mark. That's the destination.","Följ linjen på kartan. Appen går vidare av sig själv när du är framme.":"Follow the line on the map. The app moves on by itself when you get there.",
    "Buss":"Bus","Spårvagn":"Tram","Tunnelbana":"Metro","Båt":"Boat","från ":"from ",", läge ":", stand "," mot ":" towards ","Avgår":"Departs","Kliv av":"Get off","om ":"in ","hållplats":"stop","hållplatser":"stops","Vi säger till":"We'll tell you","hållplatsen efter ":"the stop after ","Visa hållplatsens namn (kan avslöja målet)":"Show the stop name (may give away the destination)",
    "Luta dig tillbaka. Appen säger till när det är dags att kliva av.":"Sit back. The app tells you when it's time to get off.","Missade du avgången?":"Missed the departure?","Jag är framme":"I'm there","Jag är tillbaka":"I'm back","Jag är vid hållplatsen":"I'm at the stop","Jag har klivit av":"I've got off",
    "Planera om härifrån":"Re-plan from here","Ledtrådar":"Clues","Ledtråd ":"Clue ","Tidigare ledtrådar":"Earlier clues","Ge mig nästa ledtråd nu":"Give me the next clue now","Avslöja målet":"Reveal the destination","Ta mig hem":"Take me home","Avsluta här":"End here",
    "Vill du se vart du är på väg? Då är överraskningen borta.":"Do you want to see where you're going? Then the surprise is gone.","Vill du avbryta och ta dig tillbaka dit du började?":"Do you want to stop and head back to where you started?",
    "nu":"now","gick ":"left ","ändrad tid":"new time","Kliv av nu":"Get off now","Kliv av vid nästa":"Get off at the next stop","hållplatser kvar":"stops left","Räknar ut vägen tillbaka…":"Working out the way back…","Det gick inte att räkna ut vägen tillbaka just nu.":"Couldn't work out the way back right now.","Försök igen":"Try again",
    "Målet avslöjat":"Destination revealed","Framme!":"You're there!","Foto: ":"Photo: ","Du är på väg till":"You're on your way to","Du har kommit fram till":"You've arrived at","Lyssna":"Listen","Pausa":"Pause","Mer om platsen":"More about this place","Stanna så länge du vill.":"Stay as long as you like.",
    "Fortsätt dit":"Keep going","Ta mig tillbaka":"Take me back","Avsluta här – jag tar mig hem själv":"End here – I'll make my own way home","Stanna så länge du vill. Hemresan tar ca ":"Stay as long as you like. The trip back takes about ",
    "Äventyret är klart":"Adventure complete","Bra kämpat!":"Well done!","Snyggt jobbat!":"Nicely done!","Där du stod → ":"Where you started → "," → tillbaka":" → back","Tid":"Time","Nästa blindbiljett släpps på måndag.":"The next mystery ticket is out on Monday.",
    "Ge bort biljetten till någon":"Give the ticket to someone","Dela hur det gick":"Share how it went","Stäng":"Close",
    "Jag klarade veckans blindbiljett i ":"I completed this week's mystery ticket in "," på ":" in "," – utan att veta vart jag skulle. Vågar du?":" – without knowing where I was going. Dare you?","Kopierat!":"Copied!",
    " har gett dig":" has given you","Du har fått":"You've got"," en blindbiljett i ":" a mystery ticket in "," – ett hemligt äventyr där du inte vet vart du ska.":" – a secret adventure where you don't know where you're going.",
    "Länken är kopierad. Klistra in den i ett meddelande.":"The link is copied. Paste it into a message.","Kopiera länken":"Copy the link"," har gett dig en blindbiljett":" has given you a mystery ticket","Du har fått en blindbiljett":"You've got a mystery ticket",
    "Vägen räknas ut från där du står när du river biljetten. Tid, sträcka och resor ser du innan du bestämmer dig.":"The route is worked out from where you are when you tear the ticket. You see the time, distance and rides before you decide.","Öppna biljetten":"Open the ticket",
    "Den du skickar till får veckans blindbiljett. Vägen räknas ut från där hen står, och målet förblir hemligt.":"The person you send it to gets this week's mystery ticket. The route is worked out from where they are, and the destination stays secret.",
    "Från (frivilligt)":"From (optional)","Hälsning (frivilligt)":"Greeting (optional)","Hälsningen följer med i länken. Skriv inget du inte vill att andra ska kunna läsa.":"The greeting travels in the link. Don't write anything you wouldn't want others to read.","Avbryt":"Cancel","Skicka länken":"Send the link"});
  document.querySelectorAll("#bbView [data-tr], #bbEntryWrap [data-tr], #bbGift [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  document.querySelectorAll("#bbView [data-tr-aria]").forEach(e=>e.setAttribute("aria-label",tr(e.getAttribute("aria-label"))));

  // ===== Minispelare: en pågående tur/promenad går att återuppta, pausa eller avsluta från startsidan =====
  const MINI={keep:false};
  function miniFinished(){ if(!T || !guided.length) return true; const last=guided[guided.length-1]; return S.s>=T.stops[T.stops.length-1].s-10 && S.played.has(last) && !S.narr; }
  function miniUpdate(){
    const box=$("mini"), on=!!(MINI.keep && T && document.body.dataset.view==="home");
    box.hidden=!on; document.body.classList.toggle("has-mini",on); if(!on) return;
    putBadge($("miniBadge"),badgeOf(T)); if(T.color){ $("miniBadge").style.background=T.color[0]; $("miniBadge").style.color=T.color[1]; }
    $("miniTitle").textContent=T.mode==="walk" ? nameOf(T) : nameOf(T)+tr(" mot ")+dest(T);
    const st=S.topic>=0 ? T.stops[S.topic] : null;
    const state = S.mode==="gps" ? (S.gpsOn ? tr("GPS på") : tr("Pausad")) : (S.playing ? tr("Spelar") : tr("Pausad"));
    $("miniSub").textContent=state+(st ? " · "+st.name : "");
    // samma läge som turens stora knapp
    const u=playBtn.querySelector("use"); if(u) $("miniPlay").querySelector("use").setAttribute("href",u.getAttribute("href"));
    $("miniPlay").setAttribute("aria-label",playBtn.textContent.trim());
    box.classList.toggle("live",S.mode==="gps" ? !!S.gpsOn : !!S.playing);
  }
  function miniEnd(){
    if(S.gpsOn) stopGps();
    if(S.playing){ S.playing=false; } stopNarr(); lsEnd();
    if(T) resetRide();
    MINI.keep=false; miniUpdate(); render();
  }
  $("miniOpen").addEventListener("click",()=>{ if(T) location.hash=T.id; });
  $("miniPlay").addEventListener("click",()=>{ playBtn.click(); setTimeout(miniUpdate,50); });
  $("miniEnd").addEventListener("click",()=>{ miniEnd(); setTimeout(detAuto,300); });
  setInterval(()=>{ if(MINI.keep && document.body.dataset.view==="home"){ if(miniFinished() && !S.gpsOn && !S.playing){ MINI.keep=false; } miniUpdate(); } },1000);
  Object.assign(EN_UI,{"GPS på":"GPS on","Pausad":"Paused","Spelar":"Playing","Avsluta":"End"});
  $("miniEnd").setAttribute("aria-label",tr("Avsluta"));
  // ===== Jul: snöfall, bjällror och julvykort på julvandringarna =====
  const SNOW={on:true, raf:0, flakes:[], w:0, h:0, last:0};
  try{ const v=localStorage.getItem("hp_snow"); SNOW.on = v ? v==="1" : !(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches); }catch(e){}
  function julActive(){ return !!(T && T.season==="jul" && document.body.dataset.view==="tour"); }
  function snowSize(){ const c=$("snow"), d=Math.min(2,window.devicePixelRatio||1); SNOW.w=innerWidth; SNOW.h=innerHeight; c.width=SNOW.w*d; c.height=SNOW.h*d; c.getContext("2d").setTransform(d,0,0,d,0,0); }
  function snowTick(ts){
    const c=$("snow"), x=c.getContext("2d"), dt=Math.min(50,ts-(SNOW.last||ts))/16.7; SNOW.last=ts;
    x.clearRect(0,0,SNOW.w,SNOW.h);
    x.fillStyle="#fff"; x.shadowColor="rgba(20,45,60,.55)"; x.shadowBlur=3;
    for(const f of SNOW.flakes){
      f.y+=f.v*dt; f.p+=0.02*dt; f.x+=Math.sin(f.p)*0.35*dt;
      if(f.y>SNOW.h+6){ f.y=-6; f.x=Math.random()*SNOW.w; }
      x.globalAlpha=f.a; x.beginPath(); x.arc(f.x,f.y,f.r,0,6.283); x.fill();
    }
    SNOW.raf=requestAnimationFrame(snowTick);
  }
  function julUpdate(){
    const act=julActive(), run=act && SNOW.on && !document.hidden, c=$("snow");
    document.body.classList.toggle("jul",act);
    $("snowBtn").hidden=!act; $("snowBtn").setAttribute("aria-pressed",SNOW.on?"true":"false"); $("snowBtn").classList.toggle("on",SNOW.on);
    if(run && !SNOW.raf){
      snowSize(); c.hidden=false;
      const n=Math.round(Math.min(70,SNOW.w*SNOW.h/9000));
      SNOW.flakes=Array.from({length:n},()=>({x:Math.random()*SNOW.w, y:Math.random()*SNOW.h, r:1+Math.random()*2.4, v:0.35+Math.random()*0.9, p:Math.random()*6, a:0.45+Math.random()*0.45}));
      SNOW.last=0; SNOW.raf=requestAnimationFrame(snowTick);
    } else if(!run && SNOW.raf){ cancelAnimationFrame(SNOW.raf); SNOW.raf=0; c.hidden=true; }
    else if(!run) c.hidden=true;
  }
  $("snowBtn").addEventListener("click",()=>{ SNOW.on=!SNOW.on; try{ localStorage.setItem("hp_snow",SNOW.on?"1":"0"); }catch(e){} julUpdate(); });
  window.addEventListener("resize",()=>{ if(SNOW.raf) snowSize(); });
  document.addEventListener("visibilitychange",julUpdate);
  window.addEventListener("hashchange",()=>setTimeout(julUpdate,60));
  setInterval(()=>{ if(julActive()!==document.body.classList.contains("jul")) julUpdate(); },1000);
  // bjällerklang: korta metalliska toner, genererade i webbläsaren, lågt så att rösten hörs
  let julAC=null;
  function julBells(){
    try{
      const AC=window.AudioContext||window.webkitAudioContext; if(!AC) return;
      if(!julAC) julAC=new AC(); const ac=julAC; if(ac.state==="suspended") ac.resume().catch(()=>{});
      const t0=ac.currentTime+0.03, out=ac.createGain(); out.gain.value=0.16; out.connect(ac.destination);
      for(let k=0;k<7;k++){
        const t=t0+k*0.085+(k%2)*0.02;
        [2637,3951,5274].forEach((f,j)=>{ const o=ac.createOscillator(), g=ac.createGain(); o.type="sine"; o.frequency.value=f*(1+((k*7)%5-2)*0.004);
          g.gain.setValueAtTime(0.0001,t); g.gain.exponentialRampToValueAtTime([0.5,0.25,0.12][j],t+0.004); g.gain.exponentialRampToValueAtTime(0.0001,t+0.32-j*0.08);
          o.connect(g); g.connect(out); o.start(t); o.stop(t+0.34); });
      }
    }catch(e){}
  }
  document.addEventListener("click",e=>{ if(e.target.closest && e.target.closest("#play") && T && T.season==="jul"){ try{ const AC=window.AudioContext||window.webkitAudioContext; if(AC && !julAC) julAC=new AC(); if(julAC && julAC.state==="suspended") julAC.resume(); }catch(_){} } },true);
  // julvykortet: snöflingor och en gran i hörnet
  function julSnowCard(c){
    const x=c.getContext("2d"), W=c.width, H=c.height; x.save(); x.setTransform(1,0,0,1,0,0); x.fillStyle="#fff";
    let seed=7; const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
    for(let k=0;k<150;k++){ const y=rnd()*H, edge=y<H*0.5; x.globalAlpha=edge?0.55+rnd()*0.4:0.25+rnd()*0.3; x.beginPath(); x.arc(rnd()*W,y,2+rnd()*(edge?6:3),0,6.283); x.fill(); }
    x.restore();
  }
  Object.assign(EN_UI,{"Julvandring":"Christmas walk","Mörkt och juligt – gå julvandringen":"Dark and festive – take the Christmas walk","December – dags för julvandringen":"December – time for the Christmas walk",
    "God jul! Jag har gått hela":"Merry Christmas! I walked the whole","God jul – du är framme!":"Merry Christmas – you made it!","Snöfall":"Snowfall"});
  $("snowBtn").setAttribute("aria-label",tr("Snöfall"));
  julUpdate();
  // ===== Startsidan med flikar (Hem · Åk · Gå · Mina). ?flikar=0 visar den gamla långa sidan (nödutgång) =====
  function setTab(t,scroll,noHist){
    if(!["home","ride","walk","me"].includes(t)) t="home";
    // bakåtknappen: andra flikar än Hem får en historikpost, så att Bakåt går till Hem i stället för att stänga appen
    const cur=document.body.dataset.tab||"home";
    if(!noHist && t!==cur && document.body.dataset.view!=="tour" && !location.hash){
      try{
        if(cur==="home") history.pushState({tab:t},"");
        else if(t==="home"){ if(history.state && history.state.tab) history.back(); }
        else history.replaceState({tab:t},"");
      }catch(e){}
    }
    document.body.dataset.tab=t;
    try{ sessionStorage.setItem("hp_tab",t); }catch(e){}
    document.querySelectorAll("#tabBar [data-tabv]").forEach(b=>{ const on=b.dataset.tabv===t; b.classList.toggle("on",on); if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
    if(t==="me"){ const d=$("stampPanel"); if(d && !d.open){ d.open=true; } }
    if(scroll!==false) window.scrollTo(0,0);
    if(typeof moveStart==="function") setTimeout(moveStart,60);   // gubben/tåget rör sig igen när fliken syns (även vid svep)
  }
  // svep åt vänster/höger på startsidan byter flik (Hem · Åk · Gå · Mina). Sidan följer fingret och glider ut/in.
  // Inte i karuseller, kartor eller fält, och inte från skärmkanten (systemets bakåtgest).
  (function(){
    const ORDER=["home","ride","walk","me"], h=$("home"), root=document.documentElement; let s=null, busy=false;
    const hscroll=el=>{ for(let e=el;e && e!==document.body;e=e.parentElement){
      if(/^(INPUT|TEXTAREA|SELECT|CANVAS)$/.test(e.tagName) || e.classList.contains("maplibregl-map")) return true;
      if(e.scrollWidth>e.clientWidth+4){ const o=getComputedStyle(e).overflowX; if(o==="auto"||o==="scroll") return true; } } return false; };
    const calm=()=>matchMedia("(prefers-reduced-motion: reduce)").matches;
    const put=(x,ms,ease)=>{ h.style.transition=ms?`transform ${ms}ms ${ease||"cubic-bezier(.2,.7,.3,1)"}`:"none"; h.style.transform=x?`translate3d(${x}px,0,0)`:""; };
    const after=(ms,fn)=>{ let done=false; const go=()=>{ if(done) return; done=true; h.removeEventListener("transitionend",go); fn(); };
      h.addEventListener("transitionend",go); setTimeout(go,ms+80); };
    const reset=()=>{ put(0,0); h.style.transition=""; root.classList.remove("swiping"); busy=false; };
    const next=dx=>{ const j=ORDER.indexOf(document.body.dataset.tab||"home")+(dx<0?1:-1); return j>=0 && j<ORDER.length ? ORDER[j] : null; };
    h.addEventListener("touchstart",e=>{
      s=null; if(busy || e.touches.length!==1 || !document.body.classList.contains("tabs") || h.hidden || document.body.dataset.view && document.body.dataset.view!=="home") return;
      const t=e.touches[0]; if(t.clientX<24 || t.clientX>innerWidth-24 || hscroll(e.target)) return;
      s={x:t.clientX,y:t.clientY,lock:0,dx:0,hist:[[Date.now(),t.clientX]]};
    },{passive:true});
    h.addEventListener("touchmove",e=>{
      if(!s) return; const t=e.touches[0], dx=t.clientX-s.x, dy=t.clientY-s.y;
      if(!s.lock){ if(Math.abs(dx)<10 && Math.abs(dy)<10) return;
        if(Math.abs(dx)<=Math.abs(dy)*1.2){ s=null; return; }        // lodrätt: vanlig scroll
        s.lock=1; s.x=t.clientX; root.classList.add("swiping"); }
      e.preventDefault();
      let x=t.clientX-s.x; if(!next(x)) x=x/3;                          // ingen flik åt det hållet: gummiband
      s.dx=x; s.hist.push([Date.now(),t.clientX]); if(s.hist.length>6) s.hist.shift();
      put(x,0);
    },{passive:false});
    const end=()=>{
      if(!s) return; const st=s; s=null; if(!st.lock) return;
      const [t0,x0]=st.hist[0], [t1,x1]=st.hist[st.hist.length-1], v=t1>t0?(x1-x0)/(t1-t0):0;  // px/ms
      const to=next(st.dx), W=innerWidth;
      const go=to && (Math.abs(st.dx)>W*0.3 || (Math.abs(v)>0.35 && Math.abs(st.dx)>30 && Math.sign(v)===Math.sign(st.dx)));
      if(!go){ busy=true; put(0,220); after(220,reset); return; }
      busy=true; const dir=st.dx<0?-1:1;
      if(calm()){ reset(); setTab(to); return; }
      const ms=Math.max(120,Math.min(260,(W-Math.abs(st.dx))/Math.max(Math.abs(v),1.2)));
      put(dir*W,ms,"ease-in");
      after(ms,()=>{ setTab(to); put(-dir*W,0); void h.offsetWidth; put(0,280); after(280,reset); });
    };
    h.addEventListener("touchend",end,{passive:true});
    h.addEventListener("touchcancel",()=>{ if(s && s.lock){ s=null; busy=true; put(0,220); after(220,reset); } else s=null; },{passive:true});
  })();
  function setTabsOn(on){
    document.body.classList.toggle("tabs",on); $("tabBar").hidden=!on;
    if(on){ let t="home"; try{ t=(history.state&&history.state.tab)||sessionStorage.getItem("hp_tab")||"home"; }catch(e){} setTab(t,false,true); }
    else delete document.body.dataset.tab;
  }
  (function(){
    let on=false;
    try{
      const q=new URLSearchParams(location.search);
      localStorage.removeItem("hp_tabs");   // val sparade under testperioden gäller inte längre
      if(q.has("flikar")){ sessionStorage.setItem("hp_tabs",q.get("flikar")==="0"?"0":"1"); history.replaceState(null,"",location.pathname+location.hash); }
      on=sessionStorage.getItem("hp_tabs")!=="0";
    }catch(e){ on=true; }
    document.querySelectorAll("#tabBar [data-tabv]").forEach(b=>b.addEventListener("click",()=>{ if(b.classList.contains("on")) window.scrollTo({top:0,behavior:"smooth"}); else setTab(b.dataset.tabv); }));
    document.querySelectorAll(".go-card[data-go]").forEach(b=>b.addEventListener("click",()=>setTab(b.dataset.go)));
    $("meSettings").addEventListener("click",openSettings);
    $("meRec").addEventListener("click",()=>$("recCard").click());
    setTabsOn(on);
  })();
  Object.assign(EN_UI,{"Åk med guide":"Ride with the guide","Spårvagn, buss och båt":"Tram, bus and boat","Gå en promenad":"Take a walk","Guidat i din egen takt":"Guided, at your own pace",
    "Mina sidor":"My page","Inställningar":"Settings","Röst, språk, barnläge och tema":"Voice, language, kids mode and theme","Så fungerar guiden":"How the guide works","GPS, ljud och offline":"GPS, sound and offline",
    "Bli lokal berättare":"Become a local storyteller","Skriv om din stadsdel":"Write about your neighbourhood","Gamla startsidan":"Old home screen","Stäng av testet med flikar":"Turn off the tabs test",
    "Hem":"Home","Åk":"Ride","Gå":"Walk","Mina":"Me","Huvudmeny":"Main menu"});
  document.querySelectorAll("#hero2Go [data-tr],.home-go [data-tr],.me-sec [data-tr],#tabBar [data-tr],.tab-hero [data-tr],#homeIntro [data-tr]").forEach(e=>{ e.textContent=tr(e.textContent); });
  // kort förklaring på Hem tills man har startat sin första tur
  try{ $("homeIntro").hidden=!!localStorage.getItem("hp_started"); }catch(e){ $("homeIntro").hidden=false; }
  $("tabBar").setAttribute("aria-label",tr("Huvudmeny"));
  // ---- Bakåtknappen: stäng dialoger och överlägg, och gå tillbaka mellan flikar, i stället för att lämna appen ----
  (function(){
    const proto=HTMLDialogElement.prototype, show=proto.showModal;
    proto.showModal=function(){
      show.call(this);
      if(this.id){ const h=history.state||{}; try{ history[h.done?"replaceState":"pushState"]({dlg:this.id, tab:h.tab, pl:h.pl, hl:h.hl},""); }catch(e){} }
      if(!this._hpBack){ this._hpBack=1; this.addEventListener("close",()=>{
        // stängd på annat sätt än med bakåt: gör posten "tom" så att nästa Bakåt inte stänger något annat
        const h=history.state; if(h && h.dlg===this.id){ try{ history.replaceState({tab:h.tab, done:1},""); }catch(e){} }
      }); }
    };
    window.addEventListener("popstate",e=>{
      const st=e.state||{};
      const open=[...document.querySelectorAll("dialog[open]")].filter(d=>d.id!==st.dlg);
      if(open.length){ open.forEach(d=>d.close()); return; }
      if(!$("psView").hidden && !st.ps){
        if(psDirty() && !confirm(tr("Vill du lämna? Det du har gjort i berättelsen sparas inte."))){ try{ history.pushState({ps:1,tab:st.tab},""); }catch(_){} return; }
        psClose(true); return;
      }
      if(st.pl||st.hl||st.bb) return;
      setTimeout(()=>{ if(document.body.classList.contains("tabs") && document.body.dataset.view==="home") setTab(st.tab||"home",false,true); },0);
    });
  })();
  applyLang(); setKids(KIDS);
  fetch("data/rounds.json").then(r=>r.ok?r.json():[]).then(r=>{ ROUNDS=r||[]; if(DATA) buildRounds(); drawFirst(); updateRoundBar(); }).catch(()=>{});
  fetch("data/index.json").then(r=>{ if(!r.ok) throw new Error(r.status); return r.json(); }).then(d=>{
    DATA=d; buildIndex();
    // kartbiblioteket (ca 210 kB) laddas först när en tur öppnas, inte på startsidan
    GL.canStart=true; if(document.body.dataset.view==="tour") glStart();
    window.addEventListener("hashchange",route);
    route();
    S.last=performance.now(); requestAnimationFrame(tick);
  }).catch(()=>{ $("nearInfo").textContent=tr("Kunde inte ladda turerna. Ladda om sidan."); });

