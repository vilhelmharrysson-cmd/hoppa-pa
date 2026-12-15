"use strict";
  function bbDur(min){ min=Math.max(5,Math.round(min/5)*5); const h=Math.floor(min/60), m=min%60; return (h?h+" h"+(m?" ":""):"")+(m?m+" min":""); }
  function bbKm(m){ return m<950 ? Math.round(m/50)*50+" m" : (Math.round(m/100)/10).toString().replace(".",LANG==="en"?".":",")+" km"; }
  // solnedgång (NOAA:s förenklade formel), som tid i ms
  function bbSunset(date,lat,lon){
    const rad=Math.PI/180, d0=Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate()), n=Math.round((d0-Date.UTC(2000,0,1,12))/864e5)+0.0008;
    const J=n-lon/360, M=(357.5291+0.98560028*J)%360, C=1.9148*Math.sin(M*rad)+0.02*Math.sin(2*M*rad)+0.0003*Math.sin(3*M*rad);
    const L=(M+C+180+102.9372)%360, Jt=2451545+J+0.0053*Math.sin(M*rad)-0.0069*Math.sin(2*L*rad);
    const dec=Math.asin(Math.sin(L*rad)*Math.sin(23.44*rad)), cw=(Math.sin(-0.833*rad)-Math.sin(lat*rad)*Math.sin(dec))/(Math.cos(lat*rad)*Math.cos(dec));
    if(cw<-1||cw>1) return null; const w=Math.acos(cw)/rad; return (Jt+w/360-2440587.5)*864e5;
  }
  // ---- vyn ----
  function bbOpen(){
    const v=$("bbView");
    if(v.hidden){ v.hidden=false; document.documentElement.classList.add("pl-open"); try{ history.pushState({bb:1},""); }catch(e){} }
    try{ hit("blind",""); }catch(e){}
    BB.run=bbLS("hp_bb_run");
    if(BB.run && BB.run.phase!=="done" && BB_CITY[BB.run.city]) return bbLoad(BB.run.city).then(()=>{ bbGpsOn(); bbRender(); });
    if(BB.run && BB.run.phase==="done") return bbRender();
    BB.run=null; bbLoad(pick.city).then(()=>bbRender());
  }
  function bbHide(){ $("bbView").hidden=true; bbGpsOff(); bbMapOff(); bbAudioStop(); clearInterval(BB.tick); BB.tick=0;
    if($("plView").hidden && $("hlView").hidden) document.documentElement.classList.remove("pl-open");
    if(BB.run && BB.run.phase==="done"){ bbLS("hp_bb_run",null); BB.run=null; } BB.gift=null; bbEntrySync(); }
  function bbBack(){ if(history.state && history.state.bb) history.back(); else bbHide(); }
  function bbSave(){ if(BB.run) bbLS("hp_bb_run",BB.run); }
  function bbHead(title,sub,prog){
    $("bbTitle").textContent=title; $("bbSub").textContent=sub||"";
    const p=$("bbProg"); p.hidden=!prog; if(prog){ p.innerHTML=""; p.setAttribute("aria-label",tr("Steg ")+prog[0]+tr(" av ")+prog[1]);
      for(let i=1;i<=prog[1];i++){ const s=document.createElement("i"); if(i<=prog[0]) s.className="on"; p.appendChild(s); } }
  }
  function bbRender(){
    bbMapOff(); clearInterval(BB.tick); BB.tick=0;
    const r=BB.run;
    if(BB.gift && !r) return bbRenderGift();
    if(!r) return bbRenderPick();
    if(r.phase==="out" || r.phase==="back") return bbRenderStep();
    if(r.phase==="there") return bbRenderThere();
    return bbRenderDone();
  }
  function bbTarget(r){ const d=BB.data[r.city]; const all=(d && d.weeks||[]).flatMap(w=>w.targets); return all.find(t=>t.id===r.tid) || r.t; }
  // ---- 1. Välj längd och riv biljetten ----
  function bbRenderPick(){
    const city=BB_CITY[pick.city] ? pick.city : "Stockholm", d=BB.data[city], wk=bbWeek(d);
    bbHead(tr("Veckans blindbiljett"), city+(wk?" · "+tr("v. ")+(+wk.week.split("W")[1]):""));
    const b=$("bbBody");
    b.innerHTML='<p class="bb-lead">'+bbEsc(tr("Du vet inte vart du ska. Följ instruktionerna ett steg i taget – till fots, med buss, spårvagn eller båt – och kom tillbaka dit du började. En ny biljett varje måndag."))+'</p>'
      +'<div class="seg bb-len" role="group" aria-label="'+bbEsc(tr("Hur lång tid har du?"))+'">'+Object.entries(BB_LEN).map(([k,v])=>'<button type="button" data-len="'+k+'" aria-pressed="'+(BB.len===k)+'">'+bbEsc(tr(v.label))+'</button>').join("")+'</div>'
      +'<article class="bb-ticket" id="bbTicket"><div class="bb-t-top"><span class="bb-t-k">'+bbEsc(tr("Start: där du står"))+'</span><b class="bb-t-h">'+bbEsc(tr("Okänt mål"))+'</b><span class="bb-t-s" id="bbTotS">'+bbEsc(tr("Räknar ut din resa…"))+'</span><b class="bb-t-big" id="bbTot"></b></div>'
      +'<div class="bb-t-perf" aria-hidden="true"></div><dl class="bb-t-dl" id="bbDl"></dl></article>'
      +'<p class="bb-note" id="bbNote" hidden></p>'
      +'<div class="bb-acts"><button type="button" class="btn primary bb-go" id="bbStart" disabled>'+bbEsc(tr("Riv biljetten och börja"))+'</button>'
      +'<button type="button" class="btn bb-link" id="bbGiveBtn">'+bbEsc(tr("Ge bort biljetten"))+'</button></div>';
    b.querySelectorAll("[data-len]").forEach(x=>x.addEventListener("click",()=>{ BB.len=x.dataset.len; b.querySelectorAll("[data-len]").forEach(y=>y.setAttribute("aria-pressed",y===x)); BB.plan=null; bbPlan(city); }));
    $("bbStart").addEventListener("click",()=>bbStart(city));
    $("bbGiveBtn").addEventListener("click",bbGiftOpen);
    if(!wk){ $("bbTotS").textContent=tr("Det finns ingen blindbiljett här än."); return; }
    bbPlan(city);
  }
  function bbHere(){
    return new Promise((res,rej)=>{
      const dbg=/[?&]debug/.test(location.search) && (location.search.match(/[?&]bbfrom=([\d.]+),([\d.]+)/)||null);
      if(dbg) return res({lat:+dbg[1],lon:+dbg[2],acc:5});
      if(BB.pos && Date.now()-BB.pos.t<60000) return res(BB.pos);
      if(!navigator.geolocation) return rej(new Error("nogeo"));
      navigator.geolocation.getCurrentPosition(p=>{ BB.pos={lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy,t:Date.now()}; res(BB.pos); },
        e=>rej(e),{enableHighAccuracy:true,timeout:15000,maximumAge:30000});
    });
  }
  async function bbTrip(city,from,to,at){
    const q="op=trip&fromLat="+from.lat.toFixed(5)+"&fromLon="+from.lon.toFixed(5)+"&toLat="+to.lat.toFixed(5)+"&toLon="+to.lon.toFixed(5)+(at?"&at="+encodeURIComponent(new Date(at).toISOString()):"");
    const r=await fetch(BB_CITY[city].api+"?"+q); if(!r.ok) throw new Error("trip "+r.status);
    const j=await r.json(), now=Date.now()-60000;
    const js=(j.journeys||[]).filter(x=>Date.parse(x.departs)>=now-120000);
    if(!js.length) throw new Error("nojourney");
    return js.sort((a,b)=>bbCost(a)-bbCost(b))[0];
  }
  // Vad en resa "kostar" i minuter (lägst vinner). Att kliva på kostar väntan, krångel och en biljett, så varje åktur räknas som 6 minuter extra
  // och en åktur på bara en eller två hållplatser som 12 till – då är det nästan alltid bättre att gå. Långa promenader blir tunga:
  // gång över 3 km räknas dyrare. Promenad hela vägen jämförs på samma sätt (servern lägger till det alternativet).
  function bbCost(x){
    const now=Date.now(), min=(Date.parse(x.arrives)-Math.min(now,Date.parse(x.departs)))/60000;
    const rides=x.legs.filter(l=>l.type==="ride"), walkM=x.legs.filter(l=>l.type==="walk").reduce((s,l)=>s+(l.meters||0),0);
    // väntan på hållplatsen utöver 5 minuter räknas dubbelt (man står och fryser i stället för att vara på väg)
    let t=now, wait=0;
    for(const l of x.legs){ if(l.type==="walk") t+=(l.seconds||0)*1000; else { const d=Date.parse(l.departs); if(d>t) wait+=Math.max(0,(d-t)/60000-5); t=Math.max(t,Date.parse(l.arrives)||d); } }
    return min + wait + rides.length*6 + rides.filter(l=>(l.stops||0)<=2).length*12 + Math.max(0,walkM-3000)/1000*12;
  }
  async function bbPlan(city){
    const my=++BB.planning, d=BB.data[city], wk=bbWeek(d), L=BB_LEN[BB.len];
    const set=(s,big)=>{ if(my!==BB.planning || !$("bbTotS")) return; $("bbTotS").textContent=s; $("bbTot").textContent=big||""; };
    $("bbStart").disabled=true; $("bbDl").innerHTML=""; $("bbNote").hidden=true; set(tr("Räknar ut din resa…"));
    let me; try{ me=await bbHere(); }catch(e){ set(tr("Blindbiljetten behöver veta var du står för att kunna räkna ut vägen dit och tillbaka. Slå på platstjänster och försök igen.")); return; }
    if(my!==BB.planning) return;
    const c=BB_CITY[city];
    if(bbD(me,c)>45000){ set(tr("Blindbiljetten utgår från där du står, och du verkar inte vara i ")+city+tr(" just nu.")); return; }
    const done=Object.values(bbLS("hp_bb_done")||{}).map(x=>x.id);
    const stay=t=>BB.len==="long" ? (t.stay||30)+45 : BB.len==="short" ? Math.min(20,t.stay||30) : (t.stay||30);
    const est=t=>{ const km=bbD(me,t)/1000; return 2*(km*7+12)+stay(t); };
    let cands=wk.targets.filter(t=>bbD(me,t)>400);
    if(cands.some(t=>!done.includes(t.id))) cands=cands.filter(t=>!done.includes(t.id));
    if(!cands.length){ set(tr("Du står nästan vid veckans mål redan! Gå en bit bort och försök igen.")); return; }
    cands.sort((a,b)=>Math.abs(est(a)-L.mid)-Math.abs(est(b)-L.mid));
    let best=null;
    for(const t of cands.slice(0,3)){
      try{ const j=await bbTrip(city,me,t); if(my!==BB.planning) return; const tot=2*bbTripMin(j)+stay(t);
        const sc=tot<L.lo ? L.lo-tot : tot>L.hi ? tot-L.hi : Math.abs(tot-L.mid)/10;
        if(!best || sc<best.sc) best={t,j,tot,sc}; }catch(e){}
    }
    if(my!==BB.planning) return;
    if(!best){ set(tr("Reseplaneraren svarar inte just nu. Försök igen om en stund.")); return; }
    BB.plan={city,week:wk.week,t:best.t,j:best.j,tot:best.tot,me,at:Date.now(),len:BB.len,stay:stay(best.t)};
    const back=Date.now()+best.tot*60000, rides=best.j.legs.filter(l=>l.type==="ride"), modes=[...new Set(rides.map(l=>l.mode))];
    set(tr("Tillbaka hos dig efter"),tr("ca ")+bbDur(best.tot));
    const ticket=!rides.length ? tr("Ingen biljett behövs") : best.tot-2*((best.j.legs[0].type==="walk"?best.j.legs[0].seconds:0)/60)<=c.valid ? tr(c.ticket) : tr("Två enkelbiljetter eller ett periodkort");
    $("bbDl").innerHTML='<div><dt>'+bbEsc(tr("Du går"))+'</dt><dd>'+bbEsc(tr("ca ")+bbKm(2*bbWalkM(best.j)))+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Resor"))+'</dt><dd class="bb-modes">'+(modes.length?modes.map(m=>'<span role="img" aria-label="'+bbEsc(tr(BB_MODE[m]))+'">'+bbIc(m)+'</span>').join(""):bbEsc(tr("Bara promenad")))+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Biljett"))+'</dt><dd>'+bbEsc(ticket)+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Tillbaka"))+'</dt><dd>'+bbEsc(tr("ca ")+bbHM(back))+'</dd></div>'
      +(best.t.terrain?'<div><dt>'+bbEsc(tr("Terräng"))+'</dt><dd>'+bbEsc(bbTx(best.t,"terrain"))+'</dd></div>':"");
    const notes=[]; const ss=bbSunset(new Date(),best.t.lat,best.t.lon);
    if(best.tot<L.lo-10 || best.tot>L.hi+20) notes.push(tr("Det här är veckans mål som passar bäst härifrån."));
    notes.push(tr("Räknat med ca ")+stay(best.t)+tr(" min på plats")+(BB.len==="long"?tr(" – tid för fika eller lunch."):"."));
    if(ss && best.t.park){ if(Date.now()+bbTripMin(best.j)*60000>ss) notes.push(tr("Det är mörkt när du är framme, och vägen dit går genom en park. Ta gärna med en ficklampa – eller vänta till i morgon."));
      else if(back>ss) notes.push(tr("Det blir mörkt ca ")+bbHM(ss)+tr(". Börja senast ")+bbHM(ss-best.tot*60000)+tr(" om du vill vara ute medan det är ljust.")); }
    if(best.t.tested) notes.push(tr("Provgången av Hoppa på ")+best.t.tested+".");
    if(notes.length){ $("bbNote").hidden=false; $("bbNote").textContent=notes.join(" "); }
    $("bbStart").disabled=false;
  }
  async function bbStart(city){
    let p=BB.plan; if(!p) return;
    $("bbStart").disabled=true;
    const tear=bbTear();
    if(Date.now()-p.at>4*60000){ try{ const me=await bbHere(); p.j=await bbTrip(city,me,p.t); p.me=me; }catch(e){} }
    await tear;
    try{ enableCompass(); }catch(e){}
    BB.run={v:1,city,week:p.week,tid:p.t.id,t:p.t,len:p.len,origin:p.me,started:Date.now(),phase:"out",legs:p.j.legs,i:0,clues:1,early:0,walked:0,modes:[],warn:{}};
    bbSave(); hit("blind_start",p.t.id); bbGpsOn(); bbRender(); bbEntrySync();
  }
  // Biljetten rivs: överdelen slits loss längs perforeringen (taggig kant), vickar till och faller bort; stubben skakar till.
  function bbTear(){
    const tk=$("bbTicket"); if(!tk) return Promise.resolve();
    try{ navigator.vibrate && navigator.vibrate([18,30,18,30,18,30,40]); }catch(e){}
    if(window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches){ tk.style.opacity=".4"; return new Promise(r=>setTimeout(r,250)); }
    const top=tk.querySelector(".bb-t-top"), n=18, pts=["0% 0%","100% 0%"];
    for(let i=n;i>=0;i--) pts.push((i/n*100).toFixed(2)+"% "+(i%2?"calc(100% - 7px)":"100%"));
    top.style.clipPath="polygon("+pts.join(",")+")";
    const stub=tk.querySelector(".bb-t-dl"); if(stub){ const q=[]; for(let i=0;i<=n;i++) q.push((i/n*100).toFixed(2)+"% "+(i%2?"0px":"7px")); q.push("100% 100%","0% 100%"); stub.style.clipPath="polygon("+q.join(",")+")"; stub.style.marginTop="-7px"; }
    tk.classList.add("tearing");
    return new Promise(r=>setTimeout(r,1050));
  }
  // ---- 2–3. Ett steg i taget ----
  function bbGpsOn(){
    if(BB.watch!=null || !navigator.geolocation) return;
    const dbg=/[?&]debug/.test(location.search);
    BB.watch=navigator.geolocation.watchPosition(p=>bbFix({lat:p.coords.latitude,lon:p.coords.longitude,acc:p.coords.accuracy,t:Date.now()}),()=>{},{enableHighAccuracy:true,maximumAge:3000,timeout:30000});
    if(dbg) window.__bb={fix:bbFix,BB};
  }
  function bbGpsOff(){ if(BB.watch!=null){ try{ navigator.geolocation.clearWatch(BB.watch); }catch(e){} BB.watch=null; } }
  function bbLeg(){ const r=BB.run; return r && r.legs[r.i]; }
  function bbFix(p){
    const r=BB.run, prev=BB.pos; BB.pos=p; if(!r || (r.phase!=="out" && r.phase!=="back")) return;
    const leg=bbLeg(); if(!leg) return;
    if(leg.type==="walk" && prev && p.acc<35){ const d=bbD(prev,p); if(d>6 && d<120) r.legW=(r.legW||0)+d; }
    if(leg.type==="walk"){
      const final=r.i===r.legs.length-1, dEnd=bbD(p,leg.to);
      if(dEnd<(final?45:30)+Math.min(30,p.acc/2)) return bbNext();
    } else {
      const dEnd=bbD(p,leg.to);
      if(!r.on) r.on={};
      const span=bbD(leg.from,leg.to);
      // ombord: du har varit vid påstigningen, eller (om GPS:en missade det) du är en bit ut på sträckan efter avgång – men inte redan vid avstigningen
      if(!r.on[r.i] && (bbD(p,leg.from)<150 || Date.now()>Date.parse(leg.departs)+60000 && bbD(p,leg.from)>300 && dEnd>150 && dEnd<span-150)){ r.on[r.i]=1; bbSave(); }
      // än har du inte varit vid påstigningen: säg inget om avstigning (du kan råka stå nära den)
      if(!r.on[r.i] || Date.now()<Date.parse(leg.departs)-30000){ bbLive(); return; }
      if(dEnd<450 && !r.warn[r.i]){ r.warn[r.i]=1; bbSave(); try{ navigator.vibrate && navigator.vibrate([200,120,200]); }catch(e){} bbSay(tr("Snart framme. Kliv av vid nästa hållplats.")); }
      if(dEnd<70) return bbNext();
    }
    if(r.phase==="out" && r.clues<3 && bbD(p,bbTarget(r))<900){ r.clues=3; bbSave(); }
    bbLive();
  }
  function bbSay(msg){ if(S.voice==="off" || !("speechSynthesis" in window)) return; try{ const u=new SpeechSynthesisUtterance(msg); u.lang=LANG==="en"?"en-GB":"sv-SE"; speechSynthesis.speak(u); }catch(e){} }
  function bbNext(){
    const r=BB.run; if(!r) return;
    const leg=bbLeg(); if(leg && leg.type==="ride") r.modes.push(leg.mode);
    // promenaden: det GPS:en mätt under steget, men minst den planerade sträckan (GPS:en hoppar och tappar bitar)
    if(leg && leg.type==="walk") r.walked+=Math.max(r.legW||0,leg.meters||0);
    r.legW=0;
    r.i++;
    if(r.phase==="out"){ const n=r.legs.length, want=1+Math.floor(r.i*3/Math.max(1,n)); if(want>r.clues) r.clues=Math.min(3,want); }
    if(r.i>=r.legs.length){
      if(r.phase==="out"){ r.phase="there"; r.arrived=Date.now(); hit("blind_there",r.tid); try{ navigator.vibrate && navigator.vibrate([100,80,100,80,300]); }catch(e){} }
      else { r.phase="done"; r.ended=Date.now(); bbFinish(); }
    }
    bbSave(); bbRender();
  }
  function bbFinish(){ const r=BB.run, t=bbTarget(r); const all=bbLS("hp_bb_done")||{}; all[r.week]={id:r.tid,name:t.name,at:Date.now()}; bbLS("hp_bb_done",all); hit("blind_done",r.tid); }
  async function bbReplan(){
    const r=BB.run; if(!r) return; const btn=$("bbReplan"); if(btn){ btn.disabled=true; btn.textContent=tr("Planerar om…"); }
    try{ const me=await bbHere(); const to=r.phase==="out"?bbTarget(r):r.origin; const j=await bbTrip(r.city,me,to);
      r.legs=r.legs.slice(0,r.i).concat(j.legs); bbSave(); bbRender(); }
    catch(e){ if(btn){ btn.disabled=false; btn.textContent=tr("Det gick inte. Försök igen"); } }
  }
  function bbSteps(r){ return r.phase==="out" ? [r.i+1,r.legs.length+2] : null; }
  function bbRenderStep(){
    const r=BB.run, leg=bbLeg(), t=bbTarget(r), out=r.phase==="out", final=r.i===r.legs.length-1;
    bbHead(out?tr("Veckans blindbiljett"):tr("På väg tillbaka"), out?tr("Mål: okänt"):tr("Till där du började"), out?bbSteps(r):null);
    const b=$("bbBody"); if(!leg) return bbNext();
    let h='<article class="bb-step">';
    const kick=(out?tr("Steg ")+(r.i+1)+tr(" av ")+(r.legs.length+2)+" · ":"")+(leg.type==="walk"?tr("Gå"):tr("Åk"));
    if(leg.type==="walk"){
      const to=final ? (out?tr("till målet"):tr("tillbaka dit du började")) : tr("till ")+leg.to.name;
      h+='<span class="bb-step-k walk">'+bbEsc(kick)+'</span>'
        +'<div class="bb-step-row"><span class="bb-arrow" id="bbArrow" aria-hidden="true"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5"/><path d="M6 11l6-6 6 6"/></svg></span>'
        +'<div><b class="bb-big" id="bbDist">'+bbEsc(bbKm(leg.meters||0))+'</b><h2 class="bb-step-h">'+bbEsc(tr("Gå ")+to)+'</h2></div></div>'
        +'<div class="bb-map" id="bbMap"></div>'
        +'<p class="bb-step-x">'+bbEsc(final&&out?tr("Följ linjen på kartan till frågetecknet. Där är målet."):tr("Följ linjen på kartan. Appen går vidare av sig själv när du är framme."))+'</p>';
    } else {
      // avslöjar avstigningens namn målet: säg i stället "hållplatsen efter X" (X = hållplatsen före), och låt namnet gå att visa
      const hide=out && bbHides(leg.to.name,t.name) && !(r.shown && r.shown[r.i]);
      const prev=hide && leg.seq && leg.seq.length>=2 && leg.seq.length-1===leg.stops ? leg.seq[leg.seq.length-2].name : "";
      h+='<span class="bb-step-k ride">'+bbEsc(kick)+'</span>'
        +'<div class="bb-step-row"><span class="bb-mode bb-m-'+leg.mode+'"'+(leg.colors&&/^#[0-9a-f]{3,8}$/i.test(leg.colors.bg||"")&&/^#[0-9a-f]{3,8}$/i.test(leg.colors.fg||"")?' style="background:'+leg.colors.bg+';color:'+leg.colors.fg+'"':"")+'>'+bbIc(leg.mode)+'</span><div><h2 class="bb-step-h">'+bbEsc(tr(BB_MODE[leg.mode])+" "+leg.line)+'</h2><p class="bb-step-s">'+bbEsc(tr("från ")+leg.from.name+(leg.from.platform?tr(", läge ")+leg.from.platform:"")+tr(" mot ")+leg.direction)+'</p></div></div>'
        +'<div class="bb-boxes"><div class="bb-box ok"><small>'+bbEsc(tr("Avgår"))+'</small><b id="bbDep"></b><small id="bbDepT"></small></div>'
        +'<div class="bb-box"><small>'+bbEsc(tr("Kliv av"))+'</small><b id="bbAlight">'+bbEsc(hide?(prev?tr("hållplatsen efter ")+prev:tr("om ")+leg.stops+" "+(leg.stops===1?tr("hållplats"):tr("hållplatser"))):leg.to.name)+'</b><small id="bbLeft">'+bbEsc(leg.stops+" "+(leg.stops===1?tr("hållplats"):tr("hållplatser")))+'</small></div></div>'
        +(hide?'<button type="button" class="bb-more bb-showstop" id="bbShowStop">'+bbEsc(tr("Visa hållplatsens namn (kan avslöja målet)"))+'</button>':"")
        +'<p class="bb-step-x">'+bbEsc(tr("Luta dig tillbaka. Appen säger till när det är dags att kliva av."))+'</p>'
        +'<p class="bb-missed" id="bbMissed" hidden>'+bbEsc(tr("Missade du avgången?"))+'</p>';
    }
    h+='<div class="bb-row"><button type="button" class="btn" id="bbManual">'+bbEsc(leg.type==="walk"?(final?(out?tr("Jag är framme"):tr("Jag är tillbaka")):tr("Jag är vid hållplatsen")):tr("Jag har klivit av"))+'</button>'
      +'<button type="button" class="btn" id="bbReplan">'+bbEsc(tr("Planera om härifrån"))+'</button></div></article>';
    if(out){
      const cl=bbTx(t,"clues")||[];
      h+='<section class="bb-clue" aria-label="'+bbEsc(tr("Ledtrådar"))+'"><span class="bb-clue-k">'+bbEsc(tr("Ledtråd ")+r.clues+tr(" av ")+cl.length)+'</span><p>'+bbEsc(cl[r.clues-1]||"")+'</p>'
        +(r.clues>1?'<details><summary>'+bbEsc(tr("Tidigare ledtrådar"))+'</summary><ol>'+cl.slice(0,r.clues-1).map(x=>'<li>'+bbEsc(x)+'</li>').join("")+'</ol></details>':"")
        +(r.clues<cl.length?'<button type="button" class="bb-more" id="bbMoreClue">'+bbEsc(tr("Ge mig nästa ledtråd nu"))+'</button>':"")+'</section>';
      h+='<div class="bb-escape"><button type="button" class="btn" id="bbReveal">'+bbEsc(tr("Avslöja målet"))+'</button><button type="button" class="btn" id="bbHome">'+bbEsc(tr("Ta mig hem"))+'</button></div>';
    } else h+='<div class="bb-escape"><button type="button" class="btn" id="bbEnd">'+bbEsc(tr("Avsluta här"))+'</button></div>';
    b.innerHTML=h; b.scrollTop=0;
    $("bbManual").addEventListener("click",bbNext);
    $("bbReplan").addEventListener("click",bbReplan);
    if($("bbMissed")) $("bbMissed").addEventListener("click",bbReplan);
    if($("bbShowStop")) $("bbShowStop").addEventListener("click",()=>{ r.shown=r.shown||{}; r.shown[r.i]=1; bbSave(); bbRender(); });
    if($("bbMoreClue")) $("bbMoreClue").addEventListener("click",()=>{ r.clues++; r.early++; bbSave(); bbRender(); });
    if($("bbReveal")) $("bbReveal").addEventListener("click",()=>{ if(!confirm(tr("Vill du se vart du är på väg? Då är överraskningen borta."))) return; r.peek=1; r.phase="there"; bbSave(); bbRender(); });
    if($("bbHome")) $("bbHome").addEventListener("click",()=>{ if(!confirm(tr("Vill du avbryta och ta dig tillbaka dit du började?"))) return; bbGoBack(); });
    if($("bbEnd")) $("bbEnd").addEventListener("click",()=>{ r.phase="done"; r.ended=Date.now(); bbFinish(); bbSave(); bbRender(); });
    if(leg.type==="walk") bbMapOn(leg, final&&out);
    bbLive(); BB.tick=setInterval(bbLive,5000);
  }
  // visa inte avstigningens namn om det avslöjar målet (t.ex. "Rosendals trädgård" på väg till Rosendals slott)
  function bbHides(stop,target){ const w=s=>bbNorm(s).split(/\s+/).filter(x=>x.length>=4).map(x=>x.slice(0,6)); const a=w(target); return w(stop).some(x=>a.includes(x)); }
  function bbNorm(s){ return (s||"").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g,"").replace(/[^a-z0-9 ]/g," "); }
  function bbLive(){
    const r=BB.run, leg=bbLeg(); if(!leg || $("bbView").hidden) return; const p=BB.pos;
    if(leg.type==="walk"){
      if(p && $("bbDist")){
        // återstående väg längs linjen: från närmaste punkt på linjen till slutet
        const path=(leg.path||[]).map(c=>({lat:c[0],lon:c[1]})); let rest=bbD(p,leg.to);
        if(path.length>1){ let bi=0,bd=1e9; path.forEach((q,k)=>{ const d=bbD(p,q); if(d<bd){bd=d;bi=k;} }); rest=bd; for(let k=bi;k<path.length-1;k++) rest+=bbD(path[k],path[k+1]); rest+=bbD(path[path.length-1],leg.to); }
        $("bbDist").textContent=bbKm(rest);
        const ahead=path.find(q=>bbD(p,q)>35 && bbD(q,leg.to)<bbD(p,leg.to)) || leg.to;
        const br=bearing(p,ahead), hd=HEAD.deg!=null && Date.now()-HEAD.at<5000 ? HEAD.deg : null;
        const a=$("bbArrow"); if(a){ a.style.transform="rotate("+((hd==null?br:br-hd)+360)%360+"deg)"; a.classList.toggle("abs",hd==null); }
        if(BB.me) BB.me.setLngLat([p.lon,p.lat]);
      }
    } else {
      const dep=Date.parse(leg.departs), m=Math.round((dep-Date.now())/60000);
      if($("bbDep")){ $("bbDep").textContent=m>0?tr("om ")+m+" min":m===0?tr("nu"):tr("gick ")+bbHM(dep); $("bbDepT").textContent=bbHM(dep)+(leg.plannedDeparts && Math.abs(Date.parse(leg.plannedDeparts)-dep)>=60000?" · "+tr("ändrad tid"):""); }
      if($("bbMissed")) $("bbMissed").hidden=!(Date.now()>dep+90000 && p && bbD(p,leg.from)<250);
      if(p && $("bbLeft") && leg.seq && leg.seq.length>1 && r.on && r.on[r.i] && Date.now()>dep-30000){
        let bi=-1,bd=1e9; leg.seq.forEach((s,k)=>{ if(s.lat==null) return; const d=bbD(p,s); if(d<bd){bd=d;bi=k;} });
        if(bi>0 && bd<400){ const left=leg.seq.length-1-bi; $("bbLeft").textContent=left<=0?tr("Kliv av nu"):left===1?tr("Kliv av vid nästa"):left+" "+tr("hållplatser kvar"); }
      }
    }
  }
  function bbMapOff(){ if(BB.map){ try{ BB.map.remove(); }catch(e){} BB.map=null; BB.me=null; } }
  function bbMapOn(leg,secret){
    const box=$("bbMap"); if(!box) return;
    loadGL().then(()=>{
      if(!$("bbMap") || bbLeg()!==leg) return;
      const path=(leg.path||[]).map(c=>[c[1],c[0]]); if(!path.length) path.push([leg.to.lon,leg.to.lat]);
      let M; try{ M=new maplibregl.Map({container:box,style:"https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"),center:path[0],zoom:15,attributionControl:{compact:true}}); }catch(e){ box.hidden=true; return; }
      BB.map=M;
      M.on("load",()=>{
        M.addSource("bbp",{type:"geojson",data:{type:"Feature",geometry:{type:"LineString",coordinates:path}}});
        M.addLayer({id:"bbp",type:"line",source:"bbp",paint:{"line-color":"#d6336c","line-width":6,"line-opacity":.9},layout:{"line-cap":"round","line-join":"round"}});
        const end=document.createElement("div"); end.className="bb-end"+(secret?" q":""); end.textContent=secret?"?":"";
        new maplibregl.Marker({element:end}).setLngLat([leg.to.lon,leg.to.lat]).addTo(M);
        const me=document.createElement("div"); me.className="exp-me"; me.setAttribute("role","img"); me.setAttribute("aria-label",tr("Du är här")); BB.me=new maplibregl.Marker({element:me}).setLngLat(BB.pos?[BB.pos.lon,BB.pos.lat]:path[0]).addTo(M);
        const bb=new maplibregl.LngLatBounds(path[0],path[0]); path.forEach(c=>bb.extend(c)); if(BB.pos) bb.extend([BB.pos.lon,BB.pos.lat]);
        M.fitBounds(bb,{padding:{top:40,left:40,right:40,bottom:56},maxZoom:17,duration:0});
        // upphovstexten fälls ihop (i-knappen visar den) så att den inte täcker målet
        bbFold(); M.once("idle",bbFold); setTimeout(bbFold,1500);
      });
      // MapLibre kan fälla ut texten igen när kartdata laddas, så den fälls ihop även efteråt (men inte efter att man själv tryckt på i-knappen)
      let touched=false; box.addEventListener("click",e=>{ if(e.target.closest(".maplibregl-ctrl-attrib-button")) touched=true; },true);
      function bbFold(){ if(touched) return; try{ box.querySelectorAll(".maplibregl-compact-show").forEach(e=>e.classList.remove("maplibregl-compact-show")); box.querySelectorAll(".maplibregl-ctrl-attrib-button").forEach(e=>e.setAttribute("aria-expanded","false")); }catch(e){} }
    }).catch(()=>{ box.hidden=true; });
  }
  async function bbGoBack(){
    const r=BB.run; $("bbBody").innerHTML='<p class="bb-lead">'+bbEsc(tr("Räknar ut vägen tillbaka…"))+'</p>';
    try{ const me=await bbHere(); const j=await bbTrip(r.city,me,r.origin); r.legs=j.legs; r.i=0; r.phase="back"; r.backAt=Date.now(); bbSave(); bbGpsOn(); bbRender(); }
    catch(e){ $("bbBody").innerHTML='<p class="bb-lead">'+bbEsc(tr("Det gick inte att räkna ut vägen tillbaka just nu."))+'</p><div class="bb-acts"><button type="button" class="btn primary" id="bbRetry">'+bbEsc(tr("Försök igen"))+'</button></div>'; $("bbRetry").addEventListener("click",bbGoBack); }
  }
  // ---- 4. Avslöjandet ----
  function bbAudioStop(){ if(BB.audio){ try{ BB.audio.pause(); }catch(e){} BB.audio=null; } try{ window.speechSynthesis && speechSynthesis.cancel(); }catch(e){} }
  function bbRenderThere(){
    const r=BB.run, t=bbTarget(r), early=r.peek && r.i<r.legs.length;
    bbHead(tr("Veckans blindbiljett"),early?tr("Målet avslöjat"):tr("Framme!"),early?null:[r.legs.length+1,r.legs.length+2]);
    const b=$("bbBody");
    b.innerHTML=(t.image?'<figure class="bb-hero"><img alt="" src="'+bbEsc(t.image)+'" onerror="this.parentNode.hidden=true"><figcaption>'+bbEsc(tr("Foto: ")+(t.credit||""))+'</figcaption></figure>':"")
      +'<div class="bb-reveal"><span class="bb-rev-k">'+bbEsc(early?tr("Du är på väg till"):tr("Du har kommit fram till"))+'</span><h2>'+bbEsc(t.name)+'</h2>'
      +'<p>'+bbEsc(bbTx(t,"story"))+'</p>'
      +'<div class="bb-row"><button type="button" class="btn primary" id="bbListen"><svg class="ic" aria-hidden="true"><use href="#i-play"/></svg>'+bbEsc(tr("Lyssna"))+'</button><button type="button" class="btn" id="bbMorePl">'+bbEsc(tr("Mer om platsen"))+'</button></div></div>'
      +'<p class="bb-note" id="bbBackNote">'+bbEsc(early?"":tr("Stanna så länge du vill."))+'</p>'
      +'<div class="bb-acts">'+(early?'<button type="button" class="btn primary bb-go" id="bbCont">'+bbEsc(tr("Fortsätt dit"))+'</button>':"")
      +'<button type="button" class="btn '+(early?"":"primary ")+'bb-go" id="bbBackBtn">'+bbEsc(tr("Ta mig tillbaka"))+'</button>'
      +'<button type="button" class="btn bb-link" id="bbStay">'+bbEsc(tr("Avsluta här – jag tar mig hem själv"))+'</button></div>';
    $("bbListen").addEventListener("click",()=>{
      const btn=$("bbListen");
      if(BB.audio || (window.speechSynthesis && speechSynthesis.speaking)){ bbAudioStop(); btn.lastChild.textContent=tr("Lyssna"); return; }
      const src=LANG==="en"?t.audio_en:t.audio; btn.lastChild.textContent=tr("Pausa");
      if(src && S.voice!=="off"){ BB.audio=new Audio(src); BB.audio.onended=()=>{ BB.audio=null; if($("bbListen")) $("bbListen").lastChild.textContent=tr("Lyssna"); }; BB.audio.play().catch(()=>{ BB.audio=null; }); }
      else bbSay(bbTx(t,"story"));
    });
    $("bbMorePl").addEventListener("click",()=>{ bbAudioStop(); openPlace({name:t.name,lat:t.lat,lon:t.lon,st:{name:t.name,story:t.story,story_en:t.story_en,audio:t.audio,audio_en:t.audio_en},explore:true,tour:"blind"}); });
    if($("bbCont")) $("bbCont").addEventListener("click",()=>{ r.phase="out"; r.peek=1; bbSave(); bbRender(); });
    $("bbBackBtn").addEventListener("click",()=>{ bbAudioStop(); bbGoBack(); });
    $("bbStay").addEventListener("click",()=>{ bbAudioStop(); r.phase="done"; r.ended=Date.now(); bbFinish(); bbSave(); bbRender(); });
    if(!early) bbHere().then(me=>bbTrip(r.city,me,r.origin)).then(j=>{ const n=$("bbBackNote"); if(n) n.textContent=tr("Stanna så länge du vill. Hemresan tar ca ")+bbDur(bbTripMin(j))+"."; }).catch(()=>{});
  }
  // ---- 5. Tillbaka: sammanfattning ----
  function bbRenderDone(){
    const r=BB.run, t=bbTarget(r); bbGpsOff();
    bbHead(tr("Veckans blindbiljett"),tr("Äventyret är klart"));
    const mins=((r.ended||Date.now())-r.started)/60000, modes=[...new Set(r.modes)], cl=(bbTx(t,"clues")||[]).length;
    const b=$("bbBody");
    b.innerHTML='<h2 class="bb-done-h">'+bbEsc(r.peek?tr("Bra kämpat!"):tr("Snyggt jobbat!"))+'</h2>'
      +'<article class="bb-ticket done"><div class="bb-t-top"><span class="bb-t-k">'+bbEsc(tr("Veckans blindbiljett")+" · "+tr("v. ")+(+r.week.split("W")[1]))+'</span><b class="bb-t-h">'+bbEsc(t.name)+'</b><span class="bb-t-s">'+bbEsc(tr("Där du stod → ")+t.name+(r.phase==="done"&&r.backAt?tr(" → tillbaka"):""))+'</span></div>'
      +'<div class="bb-t-perf" aria-hidden="true"></div><dl class="bb-t-dl">'
      +'<div><dt>'+bbEsc(tr("Tid"))+'</dt><dd>'+bbEsc(bbDur(mins))+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Promenad"))+'</dt><dd>'+bbEsc(bbKm(r.walked||0))+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Resor"))+'</dt><dd class="bb-modes">'+(modes.length?modes.map(m=>'<span role="img" aria-label="'+bbEsc(tr(BB_MODE[m]))+'">'+bbIc(m)+'</span>').join(""):bbEsc(tr("Bara promenad")))+'</dd></div>'
      +'<div><dt>'+bbEsc(tr("Ledtrådar"))+'</dt><dd>'+bbEsc(r.clues+tr(" av ")+cl)+'</dd></div></dl></article>'
      +'<p class="bb-note">'+bbEsc(tr("Nästa blindbiljett släpps på måndag."))+'</p>'
      +'<div class="bb-acts"><button type="button" class="btn primary bb-go" id="bbGiveBtn">'+bbEsc(tr("Ge bort biljetten till någon"))+'</button>'
      +'<button type="button" class="btn bb-go" id="bbShare"><svg class="ic" aria-hidden="true"><use href="#i-share"/></svg>'+bbEsc(tr("Dela hur det gick"))+'</button>'
      +'<button type="button" class="btn bb-link" id="bbDoneClose">'+bbEsc(tr("Stäng"))+'</button></div>';
    $("bbGiveBtn").addEventListener("click",bbGiftOpen);
    $("bbShare").addEventListener("click",()=>{
      const txt=tr("Jag klarade veckans blindbiljett i ")+r.city+tr(" på ")+bbDur(mins)+tr(" – utan att veta vart jag skulle. Vågar du?");
      const url=location.origin+"/?bb=1";
      if(navigator.share) navigator.share({title:tr("Blindbiljett"),text:txt,url}).catch(()=>{});
      else { try{ navigator.clipboard.writeText(txt+" "+url); alert(tr("Kopierat!")); }catch(e){} }
      hit("blind_share",r.tid);
    });
    $("bbDoneClose").addEventListener("click",bbBack);
  }
  // ---- Ge bort ----
  function bbGiftOpen(){ $("bbGiftFrom").value=bbLS("hp_bb_from")||""; $("bbGiftMsg").value=""; $("bbGift").showModal(); }
  function bbRenderGift(){
    const g=BB.gift; bbHead(tr("Blindbiljett"),g.city);
    const b=$("bbBody");
    b.innerHTML='<h2 class="bb-done-h">'+bbEsc(g.fr?g.fr+tr(" har gett dig en blindbiljett"):tr("Du har fått en blindbiljett"))+'</h2>'
      +(g.m?'<blockquote class="bb-msg">'+bbEsc("”"+g.m+"”")+(g.fr?'<small>– '+bbEsc(g.fr)+'</small>':"")+'</blockquote>':"")
      +'<article class="bb-ticket"><div class="bb-t-top"><span class="bb-t-k">'+bbEsc(tr("Veckans blindbiljett"))+'</span><b class="bb-t-h">'+bbEsc(tr("Okänt mål"))+'</b><span class="bb-t-s">'+bbEsc(tr("Ett hemligt äventyr – steg för steg dit och tillbaka"))+'</span></div></article>'
      +'<p class="bb-lead">'+bbEsc(tr("Vägen räknas ut från där du står när du river biljetten. Tid, sträcka och resor ser du innan du bestämmer dig."))+'</p>'
      +'<div class="bb-acts"><button type="button" class="btn primary bb-go" id="bbOpenT">'+bbEsc(tr("Öppna biljetten"))+'</button></div>';
    $("bbOpenT").addEventListener("click",()=>{ BB.gift=null; bbRender(); });
  }
