"use strict";
  function expLoad(city){
    if(EXP.city===city && (EXP.pts || EXP.load)) return EXP.load;
    EXP.city=city; EXP.pts=null; EXP.nowKey=EXP.listKey="";
    psLoad(city);
    EXP.load=fetch("/data/explore-"+expSlug(city)+".json").then(r=>{ if(!r.ok) throw 0; return r.json(); })
      .then(j=>{ if(EXP.city===city){ EXP.pts=j; expRender(); if(typeof expMapSync==="function") expMapSync(); } }).catch(()=>{ if(EXP.city===city) $("expStatus").textContent=tr("Kunde inte ladda platserna just nu."); });
    return EXP.load;
  }
  function expAutoBtn(){ const b=$("expAuto"); b.setAttribute("aria-pressed",EXP.auto?"true":"false"); b.textContent=tr(EXP.auto?"Berättar automatiskt":"Bara när jag trycker"); b.classList.toggle("on",EXP.auto); }
  function expOpen(){
    EXP.pick=null;
    $("expSub").textContent=tr("Berättelser om det som finns runt dig");
    expAutoBtn();
    if(!EXP.pos) $("expStatus").textContent=tr("Söker din position…");
    expLoad(pick.city || savedCity() || DATA.tours[0].city);
    psLoad(pick.city || savedCity() || DATA.tours[0].city);
    if(EXP.watch===null && "geolocation" in navigator){
      EXP.watch=navigator.geolocation.watchPosition(pos=>{
        EXP.pos={lat:pos.coords.latitude,lon:pos.coords.longitude}; EXP.acc=pos.coords.accuracy; EXP.posAt=Date.now();
        if(pos.coords.accuracy<=50){ EXP.track.push({lat:EXP.pos.lat,lon:EXP.pos.lon,t:EXP.posAt}); if(EXP.track.length>40) EXP.track.shift(); }
        const c=CITY_CENTERS.map(c=>({...c,d:distM(EXP.pos,c,EXP.pos.lat)})).sort((a,b)=>a.d-b.d)[0];
        if(c.d<=60000 && c.city!==EXP.city) expLoad(c.city);
        if(c.d>60000){ $("expStatus").textContent=tr("Hoppa på finns i Göteborg och Stockholm. Du är ")+Math.round(c.d/1000)+tr(" km från närmaste stad."); return; }
        expRender();
      }, err=>{ $("expStatus").textContent = err.code===1 ? tr("Appen får inte använda din position. ")+locDeniedHelp() : tr("Kunde inte läsa positionen just nu."); },
      {enableHighAccuracy:true, maximumAge:3000, timeout:30000});
    }
    try{ navigator.wakeLock && navigator.wakeLock.request("screen").then(l=>{ EXP.wake=l; }).catch(()=>{}); }catch(e){}
    clearInterval(EXP.tick); EXP.tick=setInterval(expArrows,400);
    clearInterval(EXP.stale); EXP.stale=setInterval(expStaleCheck,5000);
    expSetMode(EXP.mode||"map");
    expRender();
  }
  function expLeave(){
    if(!EXP) return;
    if(EXP.watch!==null){ try{ navigator.geolocation.clearWatch(EXP.watch); }catch(e){} EXP.watch=null; }
    clearInterval(EXP.tick); EXP.tick=0;
    EXP.audio.pause(); EXP.playing=null;
    try{ EXP.wake && EXP.wake.release(); }catch(e){} EXP.wake=null;
    clearInterval(EXP.stale); expPocket(false);
  }
  function expNear(){
    if(!EXP.pts || !EXP.pos) return [];
    const lat0=EXP.pos.lat, k=Math.cos(lat0*Math.PI/180), out=[];
    for(const p of EXP.pts){
      const dy=(p[1]-EXP.pos.lat)*111320, dx=(p[2]-EXP.pos.lon)*111320*k;
      if(Math.abs(dy)>4500 || Math.abs(dx)>4500) continue;
      // områden (ö, stadsdel, park …) har en gräns: avståndet är 0 innanför och annars avståndet till kanten
      const d=p[7] ? expAreaDist(p[7],EXP.pos,k) : Math.hypot(dx,dy); if(d<=2000) out.push({p,d});
    }
    return out.sort((a,b)=>a.d-b.d);
  }
  function expArrowDeg(p){
    const b=bearing(EXP.pos,{lat:p[1],lon:p[2]});
    return headFresh() ? b-HEAD.deg : b;
  }
  function expArrows(){
    if(!EXP.pos) return;
    document.querySelectorAll("#expList .exp-arrow").forEach(a=>{ const p=a._p; if(p) a.style.transform="rotate("+expArrowDeg(p).toFixed(0)+"deg)"; });
    const n=$("expNow")._p, na=$("expK").querySelector(".exp-arrow"); if(n && na) na.style.transform="rotate("+expArrowDeg(n).toFixed(0)+"deg)";
  }
  function expPlayIcon(btn,on){ btn.querySelector("use").setAttribute("href",on?"#i-pause":"#i-play"); }
  function expSyncBtns(){
    const k=EXP.playing && !EXP.audio.paused ? EXP.playing : "";
    document.querySelectorAll("#expList .exp-play, #psList .exp-play").forEach(b=>expPlayIcon(b,b.dataset.k===k));
    const n=$("expNow")._p; if(n){ const on=k===expKey(n); expPlayIcon($("expPlay"),on); $("expPlay").querySelector("span").textContent=tr(on?"Paus":"Lyssna"); }
  }
  async function expStory(p){ const t=await fetchTour(p[3]); const st=t.stops[p[4]]; return {st, so:st?freeOf(st):null}; }
  async function expPlay(p){
    const k=expKey(p);
    if(EXP.playing===k && !EXP.audio.paused){ EXP.audio.pause(); expSyncBtns(); return; }
    if(EXP.playing===k && EXP.audio.src){ EXP.audio.play().catch(()=>{}); expSyncBtns(); return; }
    let r; try{ r=await expStory(p); }catch(e){ return; }
    if(!r.so || !r.so.audio){ expShow(p,true); return; }
    if(MINI.keep && S.playing) playBtn.click();
    if(typeof dailyStop==="function") dailyStop();
    EXP.playing=k; EXP.audio.src=r.so.audio; EXP.audio.play().catch(()=>{});
    EXP.heard.add(k); EXP.heardAt[k]=Date.now();
    try{ const e=Object.entries(EXP.heardAt).sort((a,b)=>b[1]-a[1]).slice(0,3000); localStorage.setItem("hp_exp_heard2",JSON.stringify(Object.fromEntries(e))); }catch(e){}
    expShow(p,true); expSyncBtns(); expRenderList(true); expMedia(p);
  }
  // ---- riktning: kompassen när telefonen hålls i handen, annars gångriktningen (i fickan pekar kompassen fel) ----
  function expWalkHeading(){
    const t=EXP.track, last=t[t.length-1]; if(!last || Date.now()-last.t>30000) return null;
    for(let i=t.length-2;i>=0;i--){ if(last.t-t[i].t>90000) break; if(distM(t[i],last,last.lat)>=18) return bearing(t[i],last); }
    return null;
  }
  function expDirWords(p){
    const b=bearing(EXP.pos,{lat:p[1],lon:p[2]}), h=(!EXP.pocket && headFresh()) ? HEAD.deg : expWalkHeading();
    if(h!=null){ const a=angDiff(b,h), A=Math.abs(a); return tr(A<=40?"rakt fram":A>=140?"bakom dig":a>0?"till höger":"till vänster"); }
    return tr(["norrut","åt nordost","österut","åt sydost","söderut","åt sydväst","västerut","åt nordväst"][Math.round(b/45)%8]);
  }
  // ---- när en berättelse tagit slut och inget nytt börjar: säg kort vart nästa berättelse finns ----
  function expBridge(doneKey){
    if(!EXP.auto || document.body.dataset.view!=="explore" || !EXP.pos) return;
    if(EXP.playing!==doneKey || !EXP.audio.paused) return;            // något nytt har redan börjat
    const rp=expRoundNext(), nx=rp ? {p:rp, d:distM(EXP.pos,{lat:rp[1],lon:rp[2]},EXP.pos.lat)} : (EXP._near||[]).find(x=>!EXP.heard.has(expKey(x.p)) && x.d>0 && x.d<=700);
    if(!nx || !("speechSynthesis" in window) || S.voice==="off") return;
    const msg=tr(rp?"Nästa på rundan: ":"Nästa berättelse: ")+nx.p[0]+", "+tr("ungefär ")+expFmt(Math.max(20,Math.round(nx.d/10)*10))+" "+expDirWords(nx.p)+".";
    try{ const u=new SpeechSynthesisUtterance(msg); u.lang=LANG==="en"?"en-GB":"sv-SE"; u.rate=1; speechSynthesis.cancel(); speechSynthesis.speak(u); }catch(e){}
    $("expPocketSt").textContent=msg;
  }
  // ---- låsskärm och hörlurar: titel och knappar (nästa = närmaste ohörda) ----
  function expMedia(p){
    if(!("mediaSession" in navigator)) return;
    try{ navigator.mediaSession.metadata=new MediaMetadata({title:p[0], artist:tr("Utforska fritt"), album:"Hoppa på", artwork:p[6]?[{src:p[6],sizes:"512x512"}]:[]}); }catch(e){}
    const h=(a,f)=>{ try{ navigator.mediaSession.setActionHandler(a,f); }catch(e){} };
    h("play",()=>EXP.audio.play().catch(()=>{})); h("pause",()=>EXP.audio.pause());
    h("nexttrack",()=>{ const nx=(EXP._near||[]).find(x=>!EXP.heard.has(expKey(x.p))); if(nx) expPlay(nx.p); });
    h("previoustrack",null);
  }
  // ---- fickläge: svart skärm som håller telefonen vaken (då fortsätter positionen att uppdateras) ----
  async function expWake(){ try{ if(navigator.wakeLock && !(EXP.wake && !EXP.wake.released)) EXP.wake=await navigator.wakeLock.request("screen"); }catch(e){} }
  function expPocket(on){
    EXP.pocket=!!on; $("expPocket").hidden=!on; document.body.classList.toggle("exp-pocket-on",!!on);
    if(on){ if(!EXP.auto){ EXP.auto=true; try{ localStorage.setItem("hp_exp_auto","1"); }catch(e){} expAutoBtn(); } expWake(); expPocketSync(); }
  }
  function expPocketSync(){
    if(!EXP.pocket) return; const p=$("expNow")._p;
    $("expPocketNow").textContent = p ? ((EXP.playing===expKey(p) && !EXP.audio.paused ? tr("Berättar om ") : "")+p[0]) : tr("Söker din position…");
  }
  // ---- har positionen stannat? (skärmen låst, platstjänster av, inne i ett hus) ----
  function expStaleCheck(){
    if(document.body.dataset.view!=="explore" || document.visibilityState!=="visible" || !EXP.posAt) return;
    const s=Math.round((Date.now()-EXP.posAt)/1000);
    if(s>=45){ const m=tr("Positionen har inte uppdaterats på ")+s+tr(" s. Kontrollera att platstjänster är på."); $("expStatus").textContent=m; $("expPocketSt").textContent=m; }
  }
  function expVoteSync(){
    const p=$("expNow")._p; if(!p) return; const v=expVotes[expKey(p)]||0;
    $("expUp").setAttribute("aria-pressed",v===1?"true":"false"); $("expDown").setAttribute("aria-pressed",v===-1?"true":"false");
    $("expWhy").hidden=v!==-1; $("expWhy").querySelectorAll(".chip").forEach(c=>c.setAttribute("aria-pressed",c.dataset.why===expVotes[expKey(p)+"|why"]?"true":"false"));
  }
  function expVote(vote,reason){
    const p=$("expNow")._p; if(!p) return; const k=expKey(p);
    if(vote!==-1) delete expVotes[k+"|why"]; else if(reason) expVotes[k+"|why"]=reason;
    if(vote) expVotes[k]=vote; else delete expVotes[k];
    try{ localStorage.setItem("hp_exp_votes",JSON.stringify(expVotes)); }catch(e){}
    expVoteSync();
    try{ fetch("/api/vote",{method:"POST",keepalive:true,headers:{"content-type":"application/json"},body:JSON.stringify({place:k,city:EXP.city,tour:p[3],dev:devId,vote,reason:reason||""})}).catch(()=>{}); }catch(e){}
  }
  function expOffSync(){
    const b=$("expOffBtn"); if(!("caches" in window)){ $("expOffBtn").parentNode.hidden=true; return; }
    if(b.disabled) return;
    const a=EXP.pos && expOffAreas().find(x=>x.city===EXP.city && distM(EXP.pos,x,EXP.pos.lat)<=EXP_OFF_R*0.6);
    label(b,a?"check":"download",a?tr("Området är sparat offline"):tr("Spara området offline"));
  }
  function expRoundNext(){ if(!EXP.round) return null; return EXP.round.pts.find(p=>!EXP.heard.has(expKey(p)))||null; }
  function expPlan(min){
    const here={lat:EXP.pos.lat,lon:EXP.pos.lon}, k=Math.cos(here.lat*Math.PI/180);
    const xy=p=>[(p[2]-here.lon)*111320*k,(p[1]-here.lat)*111320];
    const budgetM=min*EXP_WALK, R=budgetM/1.3/3.2;
    const C=(EXP.pts||[]).filter(p=>!EXP.heard.has(expKey(p))).map(p=>{ const q=xy(p); return {p, x:q[0], y:q[1], r:Math.hypot(q[0],q[1])}; })
      .filter(c=>c.r>=40 && c.r<=R).map(c=>({...c, v:1+(c.p[5]==="walk"||c.p[5]==="place"?0.6:0)+(c.p[6]?0.3:0)+(c.p[7]?0.4:0)}));
    const D=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y), O={x:0,y:0};
    let tour=[O,O], len=0; const used=new Set();
    const cost=(n,l)=>l*1.3/EXP_WALK+n*1.4;    // gångtid (gatorna slingrar sig) + ungefär lyssningstid
    for(;;){
      let best=null;
      for(const c of C){ if(used.has(c)) continue;
        // samma plats två gånger (eller två platser nästan på samma ställe) är onödigt
        if(tour.some(t=>t!==O && D(t,c)<35)) continue;
        for(let i=0;i<tour.length-1;i++){ const add=D(tour[i],c)+D(c,tour[i+1])-D(tour[i],tour[i+1]);
          if(cost(used.size+1,len+add)>min) continue;
          const sc=c.v/(add+60); if(!best || sc>best.sc) best={c,i,add,sc}; } }
      if(!best || used.size>=24) break;
      tour.splice(best.i+1,0,best.c); used.add(best.c); len+=best.add;
    }
    return tour.slice(1,-1).map(c=>c.p);
  }
  async function expRoundStart(min){
    if(!EXP.pos || !EXP.pts) return;
    let pts=expPlan(min);
    if(pts.length<2){ $("expRoundInfo").textContent=tr("Hittade för få nya platser här för en runda."); $("expRoundOn").hidden=false; $("expRoundPick").hidden=true; EXP.round=null; return; }
    $("expRoundPick").hidden=true; $("expRoundOn").hidden=false; $("expRoundInfo").textContent=tr("Lägger rundan…");
    let line=null, m=0;
    for(let tries=0;tries<4;tries++){
      const coords=[[EXP.pos.lon,EXP.pos.lat],...pts.map(p=>[p[2],p[1]]),[EXP.pos.lon,EXP.pos.lat]].map(c=>c[0].toFixed(5)+","+c[1].toFixed(5)).join(";");
      try{ const r=await fetch("/api/walk/route?coords="+coords); if(r.ok){ const j=await r.json(); line=j.line; m=j.m; } }catch(e){}
      if(!line) break;
      if(m/EXP_WALK+pts.length*1.4<=min*1.15 || pts.length<=3) break;
      pts=pts.slice(0,-1);   // för lång på riktiga gator: ta bort den sista platsen och lägg om
      line=null;
    }
    EXP.round={min, pts, line, m};
    expRoundInfo(); expRender(); expRenderList(true); expMapSync();
  }
  function expRoundInfo(){
    const r=EXP.round; if(!r) return;
    const left=r.pts.filter(p=>!EXP.heard.has(expKey(p))).length;
    const km=r.m ? (Math.round(r.m/100)/10).toLocaleString(LANG==="en"?"en-GB":"sv-SE")+" km · " : "";
    $("expRoundInfo").textContent=tr("Runda: ")+r.pts.length+tr(" platser")+" · "+km+tr("ca ")+r.min+" min"+(left<r.pts.length?" · "+left+tr(" kvar"):"")+(r.line?"":" · "+tr("gångvägen kunde inte hämtas"));
    if(!left) $("expRoundInfo").textContent=tr("Rundan är klar! Du har hört alla ")+r.pts.length+tr(" platser.");
  }
  function expRoundEnd(){ EXP.round=null; $("expRoundPick").hidden=false; $("expRoundOn").hidden=true; expRender(); expRenderList(true); expMapSync(); }
  function expDeepBtn(){
    const b=$("expDeep"), d=b._d; if(!d) return;
    const on=EXP.playing==="deep:"+EXP.nowKey && !EXP.audio.paused, min=Math.max(1,Math.round(d.text.length/14/60));
    b.querySelector("span").textContent = on ? tr("Paus") : tr("Berätta mer")+" · "+tr("ca ")+min+" min";
  }
  function expImgLookup(p){
    const k=expKey(p); if(EXP_IMG.has(k)) return EXP_IMG.get(k);
    const pr=(async()=>{ try{
      const hit=await plFindTitle({name:p[0], lat:p[1], lon:p[2], explore:true}); if(!hit) return "";
      const j=await plApi("sv.wikipedia.org",{action:"query",titles:hit.title,prop:"pageimages",piprop:"thumbnail",pithumbsize:"800"});
      const pg=((j.query||{}).pages||[])[0]||{}, th=pg.thumbnail&&pg.thumbnail.source||"";
      return /\.(jpe?g|png|webp)/i.test(th) ? th : "";
    }catch(e){ return ""; } })();
    EXP_IMG.set(k,pr); return pr;
  }
  function expPick(p){ EXP.pick={pos:EXP.pos}; expShow(p,true); }
  async function expShow(p,force){
    const k=expKey(p); if(!force && EXP.nowKey===k) return; EXP.nowKey=k;
    const box=$("expNow"); box._p=p; box.hidden=false;
    $("expName").textContent=p[0];
    { const im=$("expImg"); im.style.backgroundImage=p[6]?cssUrl(p[6]):""; im.hidden=!p[6]; $("expCredit").textContent=p[8]?tr("Foto: ")+p[8]:"";
      // bilden visar vilket hus eller vilken staty det gäller – går den inte att ladda döljs den
      if(p[6]){ const t=new Image(); t.onerror=()=>{ if(box._p===p) im.hidden=true; }; t.src=p[6]; }
      else expImgLookup(p).then(src=>{ if(!src || box._p!==p) return; const t=new Image(); t.onload=()=>{ if(box._p!==p) return; im.style.backgroundImage=cssUrl(src); im.hidden=false; $("expCredit").textContent=tr("Foto: ")+"Wikimedia Commons"; }; t.src=src; }); }
    $("expWay").textContent=tr("Visa vägen ↗"); $("expWay").href="https://www.google.com/maps/dir/?api=1&travelmode=walking&destination="+p[1]+","+p[2];
    const e=byId[p[3]];
    $("expFrom").textContent = e ? (e.mode==="walk" ? tr("Ingår i promenaden ")+nameOf(e) : tr("Berättas på ")+nameOf(e))+" ›" : "";
    $("expFrom").hidden=!e;
    $("expText").textContent="…";
    expSyncBtns(); expUpdateNow(); if(typeof expMapSync==="function") expMapSync(); expPocketSync(); expVoteSync();
    $("expDeep").hidden=true; $("expDeepText").hidden=true; $("expDeep")._d=null;
    try{ const r=await expStory(p); if(EXP.nowKey===k && r.so) $("expText").textContent=expTrim(r.so.text);
      const d=r.st && expDeepOf(r.st); if(EXP.nowKey===k && d){ $("expDeep")._d=d; expDeepBtn(); } }catch(e){ $("expText").textContent=""; }
  }
  function expTrim(t){
    const m=String(t||"").match(/^[^.!?]*[.!?]\s+/);
    return m && EXP_WAY.test(m[0].trim()) ? t.slice(m[0].length) : t;
  }
  function expUpdateNow(){
    const p=$("expNow")._p; if(!p || !EXP.pos) return;
    const d=p[7] ? expAreaDist(p[7],EXP.pos,Math.cos(EXP.pos.lat*Math.PI/180)) : distM(EXP.pos,{lat:p[1],lon:p[2]},EXP.pos.lat), here=d<=Math.max(60,Math.min(EXP.acc||0,90));
    const kk=$("expK"); kk.textContent="";
    if(!here){ const a=document.createElement("span"); a.className="exp-arrow"; a.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-nav"/></svg>'; kk.appendChild(a); }
    kk.append(here ? tr("Du är här") : expFmt(d)+tr(" bort")+" · "+expDirWords(p));
    $("expWay").hidden=here;
  }
  function expRenderList(force){
    const near=EXP._near||[], now=$("expNow")._p, nk=now?expKey(now):"";
    const list=EXP.round ? EXP.round.pts.map(p=>({p, d:EXP.pos?distM(EXP.pos,{lat:p[1],lon:p[2]},EXP.pos.lat):0}))
      : near.filter(x=>expKey(x.p)!==nk).slice(0,14);
    $("expLH").textContent=tr(EXP.round?"Rundan":"I närheten");
    const key=list.map(x=>expKey(x.p)).join(",");
    const box=$("expList");
    if(force || key!==EXP.listKey){
      EXP.listKey=key; box.textContent="";
      list.forEach(x=>{
        const p=x.p, k=expKey(p), row=document.createElement("div"); row.className="exp-row"+(EXP.heard.has(k)?" heard":"");
        const th=document.createElement("span"); th.className="exp-th"; if(p[6]) th.style.backgroundImage=cssUrl(p[6]);
        // saknas bild från bygget: samma reserv som kortet (Wikipedia), hämtas en i taget
        else EXP_THQ=EXP_THQ.then(()=>expImgLookup(p)).then(src=>{ if(src && th.isConnected) th.style.backgroundImage=cssUrl(src); }).catch(()=>{});
        const t=document.createElement("button"); t.type="button"; t.className="exp-t";
        const b=document.createElement("b"); b.textContent=p[0];
        const sm=document.createElement("small"); sm.className="exp-d";
        t.append(b,sm); t.addEventListener("click",()=>{ expPick(p); window.scrollTo({top:0,behavior:"smooth"}); });
        const ar=document.createElement("span"); ar.className="exp-arrow"; ar._p=p; ar.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-nav"/></svg>';
        const pl=document.createElement("button"); pl.type="button"; pl.className="iconbtn exp-play"; pl.dataset.k=k; pl.setAttribute("aria-label",tr("Lyssna")+": "+p[0]);
        pl.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-play"/></svg>'; pl.addEventListener("click",()=>{ EXP.pick={pos:EXP.pos}; expPlay(p); });
        row.append(th,t,ar,pl); row._x=x; box.appendChild(row);
      });
    }
    box.querySelectorAll(".exp-row").forEach((r,i)=>{ const x=list[i]; if(!x) return;
      const m=MODE_SV[x.p[5]]; r.querySelector(".exp-d").textContent=expFmt(x.d)+(EXP.heard.has(expKey(x.p))?" · "+tr("hörd"):""); });
    $("expLH").hidden=!list.length;
    expSyncBtns(); expArrows();
  }
  function expRender(){
    if(document.body.dataset.view!=="explore") return;
    if(!EXP.pos){ return; }
    if(!EXP.pts){ $("expStatus").textContent=tr("Laddar platserna…"); return; }
    expMapSync();
    const near=EXP._near=expNear();
    if(!near.length){ $("expStatus").textContent=tr("Inga berättelser inom två kilometer härifrån."); $("expNow").hidden=true; expRenderList(); return; }
    const acc=EXP.acc>40 ? " · ±"+Math.round(EXP.acc)+" m" : "";
    $("expStatus").textContent=near.length+tr(" platser med berättelser inom 2 km")+acc;
    // nära (inom ca 60 m) och inte hörd → berätta direkt; annars visa närmaste
    const here=near.find(x=>x.d<=Math.max(45,Math.min(EXP.acc||0,70)) && !EXP.heard.has(expKey(x.p)));
    const busy=EXP.playing && !EXP.audio.paused;
    // en plats man själv valt (i listan eller på kartan) står kvar tills man gått ca 100 m därifrån
    if(EXP.pick && !(EXP.pick.pos && distM(EXP.pick.pos,EXP.pos,EXP.pos.lat)<100)) EXP.pick=null;
    if(EXP.pick){}
    else if(here && EXP.auto && !busy){ expPlay(here.p); try{ navigator.vibrate && navigator.vibrate(120); }catch(e){} }
    else if(!busy){
      // redan hörd närmast? visa hellre nästa ohörda om den inte ligger mycket längre bort
      const fresh=near.find(x=>!EXP.heard.has(expKey(x.p)) && x.d<=near[0].d+150), rn=expRoundNext();
      expShow(here ? here.p : rn ? rn : (fresh||near[0]).p);
    }
    expUpdateNow(); expRenderList(); expMapSync(); expOffSync(); expRoundInfo(); psNearSync();
  }
  function expSetMode(m){
    EXP.mode=m; try{ localStorage.setItem("hp_exp_mode",m); }catch(e){}
    $("expModeList").setAttribute("aria-pressed",m==="list"?"true":"false"); $("expModeMap").setAttribute("aria-pressed",m==="map"?"true":"false");
    $("expMap").hidden=m!=="map"; $("expView").classList.toggle("map-mode",m==="map");
    if(m==="map") expMapInit(); else expRenderList(true);
  }
  function expMapData(){
    const now=$("expNow")._p, nk=now?expKey(now):"";
    const pts=EXP.pts||[], fs=pts.map((p,i)=>({type:"Feature", id:i, geometry:{type:"Point",coordinates:[p[2],p[1]]},
      properties:{i, name:p[0], heard:EXP.heard.has(expKey(p))?1:0, now:expKey(p)===nk?1:0}}));
    if(EXP.round){ const rk=new Map(EXP.round.pts.map((p,j)=>[expKey(p),j+1])); fs.forEach(f=>{ const n=rk.get(expKey(pts[f.properties.i])); if(n) f.properties.rn=n; });
      if(EXP.round.line) fs.push({type:"Feature", geometry:{type:"LineString",coordinates:EXP.round.line.map(q=>[q[1],q[0]])}, properties:{}}); }
    pts.forEach((p,i)=>{ if(p[7]) fs.push({type:"Feature", geometry:{type:"Polygon",coordinates:[p[7].map(q=>[q[1],q[0]])]}, properties:{i, now:expKey(p)===nk?1:0}}); });
    return {type:"FeatureCollection", features:fs};
  }
  function expMapSync(){
    const M=EXPM.map; if(!M || !EXPM.ready || EXP.mode!=="map") return;
    const now=$("expNow")._p, key=EXP.city+"|"+(EXP.pts?EXP.pts.length:0)+"|"+(now?expKey(now):"")+"|"+EXP.heard.size+"|"+(EXP.round?EXP.round.pts.length+":"+!!EXP.round.line:"");
    if(key!==EXPM.dataKey){ EXPM.dataKey=key; M.getSource("exp").setData(expMapData());
      if(EXP.round && EXP.round.line && EXPM.fitRound!==EXP.round){ EXPM.fitRound=EXP.round; try{ const ln=EXP.round.line.filter(q=>Array.isArray(q)&&isFinite(q[0])&&isFinite(q[1])); if(ln.length>1){ const b=new maplibregl.LngLatBounds([ln[0][1],ln[0][0]],[ln[0][1],ln[0][0]]); ln.forEach(q=>b.extend([q[1],q[0]])); M.fitBounds(b,{padding:40,maxZoom:16}); } }catch(e){} } }
    if(EXP.pos){
      if(!EXPM.me){ const d=document.createElement("div"); d.className="exp-me"; d.setAttribute("role","img"); EXPM.me=new maplibregl.Marker({element:d}).setLngLat([EXP.pos.lon,EXP.pos.lat]).addTo(M); }
      else EXPM.me.setLngLat([EXP.pos.lon,EXP.pos.lat]);
      if(!EXPM.centered){ EXPM.centered=true; M.jumpTo({center:[EXP.pos.lon,EXP.pos.lat],zoom:15}); }
    }
    if(EXP.city && EXPM.city!==EXP.city){ EXPM.city=EXP.city; if(!EXP.pos || distM(EXP.pos,CITY_CENTERS.find(c=>c.city===EXP.city),EXP.pos.lat)>60000){ const c=CITY_CENTERS.find(c=>c.city===EXP.city); M.jumpTo({center:[c.lon,c.lat],zoom:13}); } }
  }
  function expMapInit(){
    if(EXPM.map){ setTimeout(()=>{ EXPM.map.resize(); expMapSync(); },0); return; }
    $("expMapMsg").hidden=false; $("expMapMsg").textContent=tr("Laddar kartan…");
    loadGL().then(()=>{
      if(EXPM.map) return;
      const c=EXP.pos ? [EXP.pos.lon,EXP.pos.lat] : (()=>{ const x=CITY_CENTERS.find(c=>c.city===EXP.city)||CITY_CENTERS[0]; return [x.lon,x.lat]; })();
      let M; try{ M=new maplibregl.Map({container:"expMapGL",style:"https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"),center:c,zoom:EXP.pos?15:13,attributionControl:{compact:true}}); }
      catch(e){ $("expMapMsg").textContent=tr("Kartan kunde inte visas här."); return; }
      EXPM.map=M; if(EXP.pos) EXPM.centered=true;
      M.on("load",()=>{
        $("expMapMsg").hidden=true;
        M.addSource("exp",{type:"geojson",data:expMapData()});
        M.addLayer({id:"exp-area",type:"fill",source:"exp",filter:["==",["geometry-type"],"Polygon"],paint:{"fill-color":"#d6336c","fill-opacity":["case",["==",["get","now"],1],0.16,0.05]}});
        M.addLayer({id:"exp-area-edge",type:"line",source:"exp",filter:["all",["==",["geometry-type"],"Polygon"],["==",["get","now"],1]],paint:{"line-color":"#d6336c","line-width":1.5,"line-opacity":0.6}});
        M.addLayer({id:"exp-route",type:"line",source:"exp",filter:["==",["geometry-type"],"LineString"],layout:{"line-join":"round","line-cap":"round"},paint:{"line-color":"#d6336c","line-width":4,"line-opacity":0.75,"line-dasharray":[1,1.6]}});
        M.addLayer({id:"exp-dots",type:"circle",source:"exp",filter:["==",["geometry-type"],"Point"],paint:{
          "circle-radius":["interpolate",["linear"],["zoom"],11,["case",["has","rn"],6,3],14,["case",["has","rn"],9,6],17,["case",["has","rn"],11,9]],
          "circle-color":["case",["==",["get","heard"],1],"#e9a3bd","#d6336c"],
          "circle-stroke-color":"#fff","circle-stroke-width":["interpolate",["linear"],["zoom"],11,1,15,2]}});
        M.addLayer({id:"exp-now",type:"circle",source:"exp",filter:["all",["==",["geometry-type"],"Point"],["==",["get","now"],1]],paint:{
          "circle-radius":["interpolate",["linear"],["zoom"],11,7,15,12,17,15],"circle-color":"#d6336c","circle-stroke-color":"#fff","circle-stroke-width":3}});
        M.addLayer({id:"exp-names",type:"symbol",source:"exp",minzoom:15,filter:["==",["geometry-type"],"Point"],layout:{"text-field":["get","name"],"text-font":["Noto Sans Regular"],"text-size":12,
          "text-offset":[0,1.1],"text-anchor":"top","text-max-width":9,"text-optional":true},paint:{"text-color":isDark()?"#f3c4d5":"#a61e4d","text-halo-color":isDark()?"#111":"#fff","text-halo-width":1.4}});
        M.addLayer({id:"exp-rnum",type:"symbol",source:"exp",filter:["all",["==",["geometry-type"],"Point"],["has","rn"]],layout:{"text-field":["to-string",["get","rn"]],"text-font":["Noto Sans Regular"],"text-size":11,"text-allow-overlap":true},paint:{"text-color":"#fff"}});
        EXPM.ready=true; EXPM.dataKey=""; expMapSync(); psMapAdd(M);
      });
      const pickAt=e=>{ if(M.getLayer("ps-dots") && M.queryRenderedFeatures([[e.point.x-12,e.point.y-12],[e.point.x+12,e.point.y+12]],{layers:["ps-dots"]}).length) return; const f=M.queryRenderedFeatures([[e.point.x-14,e.point.y-14],[e.point.x+14,e.point.y+14]],{layers:["exp-dots"]});
        if(!f.length) return; const ctr=e.point; f.sort((a,b)=>{ const pa=M.project(a.geometry.coordinates), pb=M.project(b.geometry.coordinates); return Math.hypot(pa.x-ctr.x,pa.y-ctr.y)-Math.hypot(pb.x-ctr.x,pb.y-ctr.y); });
        const p=EXP.pts[f[0].properties.i]; if(!p) return;
        expPick(p); expMapSync(); setTimeout(()=>$("expNow").scrollIntoView({behavior:"smooth",block:"nearest"}),60); };
      M.on("click",pickAt);
      M.on("mouseenter","exp-dots",()=>{ M.getCanvas().style.cursor="pointer"; }); M.on("mouseleave","exp-dots",()=>{ M.getCanvas().style.cursor=""; });
    }).catch(()=>{ $("expMapMsg").textContent=tr("Kartan kunde inte laddas. Kontrollera uppkopplingen."); });
  }
