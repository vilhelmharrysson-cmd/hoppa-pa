"use strict";
  function psIdb(){ if(!psIdbP) psIdbP=new Promise((res,rej)=>{ try{ const o=indexedDB.open("hp_ps",1); o.onupgradeneeded=()=>o.result.createObjectStore("q",{keyPath:"id"}); o.onsuccess=()=>res(o.result); o.onerror=()=>rej(o.error); }catch(e){ rej(e); } }); return psIdbP; }
  async function psQ(mode,fn){ const db=await psIdb(); return new Promise((res,rej)=>{ const tx=db.transaction("q",mode), st=tx.objectStore("q"); const r=fn(st); tx.oncomplete=()=>res(r&&r.result); tx.onerror=()=>rej(tx.error); }); }
  function psOpen(at){
    PS.media={}; PS.main=null; PS.extra.clear(); psErr(""); $("psFind").value=""; $("psFindList").hidden=true;
    ["psText","psTitle","psYear","psSig"].forEach(i=>{ $(i).value=""; }); $("psOk").checked=false; $("psWifi").checked=false;
    document.querySelectorAll(".ps-kind").forEach(b=>b.setAttribute("aria-pressed","false"));
    ["psAudioPart","psVideoPart","psPhotoPart","psTextPart","psAudioGot","psVideoGot","psPhotoGot","psWifiRow","psDone","psExtra"].forEach(i=>{ $(i).hidden=true; });
    $("psVidPick").hidden=$("psPhotoPick").hidden=false; $("psAudioBtn").querySelector("span").textContent=tr("Börja prata");
    $("psForm").hidden=false; $("psView").hidden=false; document.body.classList.add("ps-open"); $("psView").scrollTop=0;
    try{ const h=history.state||{}; history[h.done?"replaceState":"pushState"]({ps:1, tab:h.tab},""); }catch(e){}
    psMineRender();
    const start=at && at.lat ? {lat:at.lat,lon:at.lon} : EXP.pos ? {...EXP.pos} : null;
    psAskStart(at && at.name);
    PS.pos=start;
    psMapInit(start);
    if(!start) psLocate(true);
  }
  function psClose(fromPop){
    if(fromPop!==true && history.state && history.state.ps){ try{ history.replaceState({tab:history.state.tab,done:1},""); }catch(e){} }
    psStopRec(true); clearInterval(PS.askT);
    $("psView").hidden=true; document.body.classList.remove("ps-open");
    ["psAudioPlay","psVideoPlay"].forEach(i=>{ const m=$(i); try{ m.pause(); }catch(e){} if(m.src.startsWith("blob:")) URL.revokeObjectURL(m.src); m.removeAttribute("src"); });
  }
  function psLocate(move){
    if(!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(p=>{ PS.pos={lat:p.coords.latitude,lon:p.coords.longitude}; if(move && PS.map) PS.map.jumpTo({center:[PS.pos.lon,PS.pos.lat],zoom:17}); },
      ()=>{ $("psPosNote").textContent=tr("Vi hittar inte din position. Flytta kartan till platsen du vill berätta om."); },{enableHighAccuracy:true,timeout:15000,maximumAge:10000});
  }
  function psMapInit(start){
    loadGL().then(()=>{
      const c=start ? [start.lon,start.lat] : (()=>{ const x=CITY_CENTERS.find(c=>c.city===(EXP.city||savedCity()))||CITY_CENTERS[0]; return [x.lon,x.lat]; })();
      if(PS.map){ PS.map.resize(); PS.map.jumpTo({center:c,zoom:start?17:13}); return; }
      try{ PS.map=new maplibregl.Map({container:"psMapGL",style:"https://tiles.openfreemap.org/styles/"+(isDark()?"dark":"positron"),center:c,zoom:start?17:13,attributionControl:{compact:true}}); }catch(e){ return; }
      PS.map.on("moveend",()=>{ const m=PS.map.getCenter(); PS.pos={lat:m.lat,lon:m.lng}; });
    }).catch(()=>{});
  }
  function psClear(k){
    $(PS_EL[k]).hidden=true;
    if(k==="text"){ $("psText").value=""; return; }
    if(PS.rec && PS.rec.kind===k) psStopRec(true);
    delete PS.media[k];
    if(k==="audio"){ $("psAudioGot").hidden=true; $("psAudioBtn").querySelector("span").textContent=tr("Börja prata"); }
    if(k==="video"){ $("psVideoGot").hidden=true; $("psVidPick").hidden=false; $("psWifiRow").hidden=true; $("psVideoNote").textContent=tr("Upp till 5 minuter. Filmar du här i appen blir filmen liten och snabb att skicka."); }
    if(k==="photo"){ $("psPhotoGot").hidden=true; $("psPhotoPick").hidden=false; }
  }
  function psAct(k){
    if(k==="audio"){ setTimeout(()=>$("psAudioBtn").focus({preventScroll:true}),250); }   // inspelningen startar först när man trycker på "Börja prata"
    else if(k==="video"){ if(!PS.media.video) psCamOpen(); }
    else if(k==="photo"){ if(!PS.media.photo) $("psPhotoFile").click(); }
    else setTimeout(()=>$("psText").focus(),250);
  }
  function psShowPart(k,order){ const e=$(PS_EL[k]); e.style.order=order; e.hidden=false; setTimeout(()=>e.scrollIntoView({behavior:"smooth",block:"nearest"}),60); }
  function psExtraSync(){
    const l=(PS_EXTRA[PS.main]||[]).filter(x=>!PS.extra.has(x));
    $("psExtra").hidden=!l.length; $("psExtra").querySelectorAll(".ps-plus").forEach(b=>{ b.hidden=!l.includes(b.dataset.x); });
  }
  function psKind(k){
    if(PS.main===k){ psAct(k); return; }
    const was=[PS.main,...PS.extra].filter(Boolean);
    if(was.some(psHas) && !confirm(tr("Vill du berätta på ett annat sätt? Det du redan har gjort tas bort."))) return;
    was.forEach(psClear); PS.extra.clear(); PS.main=k; psErr("");
    document.querySelectorAll(".ps-kind").forEach(b=>b.setAttribute("aria-pressed",b.dataset.k===k?"true":"false"));
    psShowPart(k,0); psExtraSync(); psAct(k);
  }
  function psAddExtra(x){ PS.extra.add(x); psShowPart(x,PS.extra.size); psExtraSync(); psAct(x); }
  // ---- sök plats eller adress (egna platser först, sedan adresser från OpenStreetMap via Photon) ----
  function psFindGo(lat,lon,label){
    $("psFindList").hidden=true; $("psFind").value=label; $("psFind").blur(); PS.pos={lat,lon};
    if(PS.map) PS.map.jumpTo({center:[lon,lat],zoom:17});
  }
  async function psFind(q){
    const ul=$("psFindList"); q=q.trim();
    if(q.length<3){ ul.hidden=true; return; }
    const my=++PS.findN, c=PS.map ? PS.map.getCenter() : null, ql=q.toLocaleLowerCase("sv");
    const own=(EXP.pts||[]).filter(p=>p[0].toLocaleLowerCase("sv").includes(ql)).slice(0,3).map(p=>({lat:p[1],lon:p[2],a:p[0],b:""}));
    let osm=[];
    try{
      const u="https://photon.komoot.io/api/?limit=6&lang=default&bbox=10.5,55.0,24.3,69.1&q="+encodeURIComponent(q)+(c?`&lat=${c.lat.toFixed(4)}&lon=${c.lng.toFixed(4)}`:"");
      const j=await (await fetch(u)).json();
      osm=(j.features||[]).map(f=>{ const g=f.properties||{}, [lon,lat]=f.geometry.coordinates;
        const street=g.street ? g.street+(g.housenumber?" "+g.housenumber:"") : "";
        const a=g.name || street || g.city || "", b=[g.name?street:"", g.district||g.locality||"", g.city||g.county||""].filter((x,i,l)=>x && x!==a && l.indexOf(x)===i).join(", ");
        return {lat,lon,a,b}; }).filter(x=>x.a);
    }catch(e){}
    if(my!==PS.findN) return;
    const seen=new Set(), l=[...own,...osm].filter(x=>{ const k=x.a+"|"+x.b; if(seen.has(k)) return false; seen.add(k); return true; }).slice(0,7);
    ul.innerHTML="";
    if(!l.length){ const li=document.createElement("li"); li.className="ps-find-none"; li.textContent=tr("Hittade inget. Prova en annan stavning eller flytta kartan."); ul.appendChild(li); }
    l.forEach(x=>{ const li=document.createElement("li"), b=document.createElement("button"); b.type="button"; b.setAttribute("role","option");
      const s=document.createElement("b"); s.textContent=x.a; b.appendChild(s); if(x.b){ const m=document.createElement("small"); m.textContent=x.b; b.appendChild(m); }
      b.addEventListener("click",()=>psFindGo(x.lat,x.lon,x.a)); li.appendChild(b); ul.appendChild(li); });
    ul.hidden=false;
  }
  // ---- röst ----
  async function psAudioToggle(){
    if(PS.rec && PS.rec.kind==="audio"){ psStopRec(); return; }
    if(!window.MediaRecorder){ psErr(tr("Telefonen kan inte spela in ljud här. Skriv i stället.")); return; }
    let s; try{ s=await navigator.mediaDevices.getUserMedia({audio:true}); }catch(e){ psErr(tr("Tillåt mikrofonen för att kunna prata in.")); return; }
    psErr(""); psRecord("audio",s,b=>{ PS.media.audio={blob:b,type:(b.type||"audio/webm")}; const a=$("psAudioPlay"); a.src=URL.createObjectURL(b); $("psAudioGot").hidden=false; });
  }
  // ---- film ----
  async function psCamOpen(face){
    if(!window.MediaRecorder){ psErr(tr("Telefonen kan inte filma här. Välj en film du redan har.")); return; }
    PS.face=face||PS.face||"environment";
    let s; try{ s=await navigator.mediaDevices.getUserMedia({audio:true,video:{facingMode:PS.face,width:{ideal:1280},height:{ideal:720},frameRate:{ideal:30,max:30}}}); }
    catch(e){ psErr(tr("Tillåt kameran och mikrofonen för att kunna filma.")); return; }
    psErr(""); PS.camStream=s; const v=$("psCamV"); v.srcObject=s; v.play().catch(()=>{});
    $("psCam").hidden=false; $("psCamRec").classList.remove("on"); $("psCamT").textContent="0:00 / "+psFmt(PS_MAX_SECS);
  }
  function psCamClose(){ psStopRec(true); if(PS.camStream){ PS.camStream.getTracks().forEach(t=>t.stop()); PS.camStream=null; } $("psCamV").srcObject=null; $("psCam").hidden=true; }
  function psCamRec(){
    if(PS.rec){ psStopRec(); return; }
    if(!PS.camStream) return;
    $("psCamRec").classList.add("on"); $("psCamFlip").disabled=true;
    psRecord("video",PS.camStream,(b,secs)=>{ psSetVideo(b,secs); psCamClose(); $("psCamFlip").disabled=false; },true);
  }
  function psSetVideo(blob,secs,name){
    const type=(blob.type||"").split(";")[0] || (/\.mov$/i.test(name||"") ? "video/quicktime" : /\.webm$/i.test(name||"") ? "video/webm" : "video/mp4");
    PS.media.video={blob,type:blob.type||type,secs:Math.round(secs||0)}; $("psVidPick").hidden=true;
    const v=$("psVideoPlay"); if(v.src.startsWith("blob:")) URL.revokeObjectURL(v.src); v.src=URL.createObjectURL(blob); $("psVideoGot").hidden=false;
    $("psVideoNote").textContent=tr("Filmen är ")+psFmt(secs||0)+" · "+(blob.size/1048576).toFixed(blob.size<1048576*10?1:0).replace(".",",")+" MB";
    $("psWifiRow").hidden=!(blob.size>20*1048576 && navigator.connection && "type" in navigator.connection);
  }
  async function psVideoFile(input){
    const f=input.files && input.files[0]; input.value=""; if(!f) return;
    if(f.size>PS_MAX_FILE){ psErr(tr("Filmen är för stor (högst 300 MB). Filma direkt här i appen i stället, då blir den mindre.")); return; }
    const secs=await new Promise(res=>{ const v=document.createElement("video"); v.preload="metadata"; const u=URL.createObjectURL(f); let done=false;
      const end=x=>{ if(done) return; done=true; URL.revokeObjectURL(u); res(x); }; v.onloadedmetadata=()=>end(v.duration); v.onerror=()=>end(0); setTimeout(()=>end(0),8000); v.src=u; });
    if(secs>PS_MAX_SECS+30){ psErr(tr("Filmen är längre än 5 minuter. Korta den i telefonens bildapp och välj den igen.")); return; }
    psErr(""); psSetVideo(f,isFinite(secs)?secs:0,f.name);
  }
  // gemensam inspelare för röst och film: stannar själv efter 5 minuter
  function psRecord(kind,stream,done,keepStream){
    const mime=psMime(kind), opt=kind==="video" ? {videoBitsPerSecond:1200000,audioBitsPerSecond:64000} : {audioBitsPerSecond:48000};
    if(mime) opt.mimeType=mime;
    let r; try{ r=new MediaRecorder(stream,opt); }catch(e){ try{ r=new MediaRecorder(stream); }catch(e2){ psErr(tr("Inspelningen kunde inte starta.")); return; } }
    const chunks=[], t0=Date.now(), label=kind==="audio"?$("psAudioTime"):$("psCamT");
    PS.rec={r,kind,stream,keepStream,cancel:false};
    r.ondataavailable=e=>{ if(e.data && e.data.size) chunks.push(e.data); };
    r.onstop=()=>{ clearInterval(PS.recT); const secs=(Date.now()-t0)/1000, cancel=PS.rec && PS.rec.cancel; PS.rec=null;
      if(!keepStream) stream.getTracks().forEach(t=>t.stop());
      if(kind==="audio"){ $("psAudioBtn").classList.remove("on"); $("psAudioBtn").querySelector("span").textContent=tr("Spela in igen"); $("psAudioTime").hidden=true; }
      $("psCamRec").classList.remove("on");
      if(cancel || !chunks.length) return;
      done(new Blob(chunks,{type:(r.mimeType||mime||"").split(";")[0]||(kind==="audio"?"audio/webm":"video/webm")}),secs); };
    r.start(1000);
    if(kind==="audio"){ $("psAudioBtn").classList.add("on"); $("psAudioBtn").querySelector("span").textContent=tr("Klar – sluta spela in"); label.hidden=false; }
    clearInterval(PS.recT);
    PS.recT=setInterval(()=>{ const s=(Date.now()-t0)/1000; label.textContent=psFmt(s)+" / "+psFmt(PS_MAX_SECS); if(s>=PS_MAX_SECS) psStopRec(); },250);
  }
  function psStopRec(cancel){ if(!PS.rec) return; PS.rec.cancel=!!cancel; try{ PS.rec.r.state!=="inactive" ? PS.rec.r.stop() : null; }catch(e){} }
  // ---- foto ----
  async function psPhotoFile(input){
    const f=input.files && input.files[0]; input.value=""; if(!f) return;
    try{ const b=await recShrink(f); PS.media.photo={blob:b}; $("psPhotoPick").hidden=true; const im=$("psPhotoImg"); if(im.src.startsWith("blob:")) URL.revokeObjectURL(im.src); im.src=URL.createObjectURL(b); $("psPhotoGot").hidden=false; psErr(""); }
    catch(e){ psErr(tr("Bilden kunde inte läsas.")); }
  }
  // ---- skicka ----
  async function psSend(){
    if(PS.busy) return;
    if(PS.rec){ psErr(tr("Avsluta inspelningen först.")); return; }
    const text=$("psText").value.trim(), title=$("psTitle").value.trim(), m=PS.media;
    if(!m.audio && !m.video && !m.photo && text.length<20){ psErr(tr("Berätta något: prata in, filma, ta ett foto eller skriv minst en mening.")); return; }
    if(!m.audio && !m.video && m.photo && text.length<20 && !title){ psErr(tr("Skriv en rubrik eller några ord om bilden.")); return; }
    if(title.length<2){ psErr(tr("Ge berättelsen en rubrik.")); $("psTitle").focus(); return; }
    if(!PS.pos){ psErr(tr("Välj platsen på kartan.")); return; }
    if(!$("psOk").checked){ psErr(tr("Kryssa i rutan om att du får dela det här.")); return; }
    PS.busy=true; $("psSend").disabled=true; psErr("");
    const body={lat:PS.pos.lat, lon:PS.pos.lon, city:EXP.city||savedCity()||"", title, text, year:$("psYear").value.trim(), sig:$("psSig").value.trim(), lang:LANG, consent:true,
      ...(m.photo?{photo:true}:{}), ...(m.audio?{audio:{type:m.audio.type,bytes:m.audio.blob.size}}:{}), ...(m.video?{video:{type:m.video.type,bytes:m.video.blob.size,secs:m.video.secs}}:{})};
    let j;
    try{ const r=await fetch("/api/ps",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)}); j=await r.json().catch(()=>({}));
      if(!r.ok){ psErr(j.error==="storage_full" ? tr("Just nu tar vi inte emot fler filmer. Försök igen senare eller skicka bara text och foto.") : (j.error ? tr("Det gick inte: ")+j.error : tr("Det gick inte att skicka. Försök igen."))); PS.busy=false; $("psSend").disabled=false; return; } }
    catch(e){ psErr(tr("Ingen uppkoppling. Försök igen när du har nät.")); PS.busy=false; $("psSend").disabled=false; return; }
    const rec={id:j.id, t:j.t, title, at:Date.now(), photo:m.photo?m.photo.blob:null, audio:m.audio?m.audio.blob:null, atype:m.audio?m.audio.type:"",
      video:m.video?m.video.blob:null, done:[], upload:null, parts:[], wifi:!$("psWifiRow").hidden && $("psWifi").checked};
    const mine=psMine(); mine.push({id:j.id,t:j.t,title,at:rec.at}); psMineSave(mine);
    const needs=rec.photo||rec.audio||rec.video;
    if(needs){ try{ await psQPut(rec); }catch(e){} }
    $("psForm").hidden=true; $("psDone").hidden=false; $("psView").scrollTop=0;
    $("psDoneH").textContent=tr("Tack för din berättelse!");
    PS.busy=false; $("psSend").disabled=false;
    if(!needs){ $("psDoneP").textContent=tr("Vi läser den och publicerar den snart. Du hittar den under Mina berättelser här nedanför."); $("psBar").hidden=true; psMineRender(); return; }
    if(rec.wifi && psOnCell()){ $("psDoneP").textContent=tr("Filmen skickas när telefonen är på wifi. Du kan stänga appen under tiden."); psMineRender(); return; }
    $("psDoneP").textContent=tr("Skickar… Du kan fortsätta använda appen. Stängs den fortsätter uppladdningen nästa gång du öppnar den.");
    $("psBar").hidden=false; $("psBarIn").style.width="2%";
    const ok=await psPump(rec,f=>{ $("psBarIn").style.width=Math.max(2,Math.round(f*100))+"%"; });
    $("psDoneP").textContent= ok===true ? tr("Allt är skickat. Vi tittar på berättelsen och publicerar den snart.") : tr("Uppladdningen blev inte klar. Den fortsätter automatiskt nästa gång du har nät.");
    if(ok===true) $("psBar").hidden=true;
    psMineRender();
  }
  // laddar upp det som saknas i en köpost; true när allt är klart. Sparar framstegen efter varje del.
  async function psPump(rec,onProg){
    if(rec._run) return rec._run;
    rec._run=(async()=>{
      const q=`id=${rec.id}&t=${rec.t}`, total=(rec.photo?rec.photo.size:0)+(rec.audio?rec.audio.size:0)+(rec.video?rec.video.size:0);
      let sent=0; const prog=()=>onProg && onProg(Math.min(1,sent/Math.max(1,total)));
      const put=async(url,body,type)=>{ for(let i=0;i<4;i++){ try{ const r=await fetch(url,{method:"PUT",headers:type?{"content-type":type}:{},body}); if(r.ok) return r.json().catch(()=>({}));
          if(r.status===403||r.status===404||r.status===410) throw Object.assign(new Error("gone"),{gone:true}); if(r.status===409) throw Object.assign(new Error("restart"),{restart:true}); }
          catch(e){ if(e.gone||e.restart) throw e; } await new Promise(r=>setTimeout(r,1500*(i+1)*(i+1))); } throw new Error("net"); };
      try{
        for(const k of ["photo","audio"]){
          if(!rec[k]) continue;
          if(!rec.done.includes(k)){ await put(`/api/ps/${k}?${q}`,rec[k],k==="photo"?"image/jpeg":rec.atype); rec.done.push(k); await psQPut(rec).catch(()=>{}); }
          sent+=rec[k].size; prog();
        }
        if(rec.video && !rec.done.includes("video")){
          for(let attempt=0;attempt<2;attempt++){
            try{
              if(!rec.upload){ const r=await fetch(`/api/ps/video/start?${q}`,{method:"POST"}); const j=await r.json().catch(()=>({})); if(j.done) break; if(!r.ok||!j.upload) throw new Error("start");
                if(j.upload!==rec.upload){ rec.parts=[]; } rec.upload=j.upload; rec.size=j.size||PS_PART; await psQPut(rec).catch(()=>{}); }
              const size=rec.size||PS_PART, n=Math.ceil(rec.video.size/size);
              for(let i=1;i<=n;i++){
                const chunk=rec.video.slice((i-1)*size,Math.min(i*size,rec.video.size));
                if(!rec.parts[i-1]){ const j=await put(`/api/ps/video/part?${q}&upload=${encodeURIComponent(rec.upload)}&n=${i}`,chunk); rec.parts[i-1]={n:i,etag:j.etag}; await psQPut(rec).catch(()=>{}); }
                sent+=chunk.size; prog();
              }
              const r=await fetch(`/api/ps/video/done?${q}&upload=${encodeURIComponent(rec.upload)}`,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({parts:rec.parts})});
              if(r.status===409){ throw Object.assign(new Error("restart"),{restart:true}); }
              if(!r.ok) throw new Error("done");
              break;
            }catch(e){ if(e.restart && attempt===0){ rec.upload=null; rec.parts=[]; sent=(rec.photo?rec.photo.size:0)+(rec.audio?rec.audio.size:0); continue; } throw e; }
          }
          rec.done.push("video");
        }
        await psQDel(rec.id).catch(()=>{});
        return true;
      }catch(e){
        if(e.gone){ await psQDel(rec.id).catch(()=>{}); return "gone"; }
        await psQPut({...rec,_run:undefined}).catch(()=>{});
        return false;
      }finally{ rec._run=null; }
    })();
    return rec._run;
  }
  // vid start och när nätet kommer tillbaka: fortsätt avbrutna uppladdningar
  async function psResume(){
    if(!navigator.onLine || !window.indexedDB) return;
    let list=[]; try{ list=await psQAll(); }catch(e){ return; }
    for(const rec of list){
      if(rec.wifi && psOnCell()) continue;
      if(Date.now()-rec.at>14*864e5){ psQDel(rec.id).catch(()=>{}); continue; }
      const ok=await psPump(rec);
      if(ok===true) toast(tr("Din berättelse ”")+rec.title+tr("” är uppladdad."));
    }
  }
  async function psMineRender(){
    const mine=psMine().slice().reverse(), box=$("psMineList");
    $("psMine").hidden=!mine.length; if(!mine.length) return;
    let queued=new Set(); try{ queued=new Set((await psQAll()).map(r=>r.id)); }catch(e){}
    box.innerHTML="";
    for(const s of mine){
      const row=document.createElement("div"); row.className="ps-mine-row";
      row.innerHTML=`<span><b></b><small></small></span><button type="button" class="btn ps-mine-del"><svg class="ic" aria-hidden="true"><use href="#i-trash"/></svg>${tr("Ta bort")}</button>`;
      row.querySelector("b").textContent=s.title;
      const st=row.querySelector("small"); st.textContent=queued.has(s.id) ? tr("Väntar på uppladdning") : tr("Kollar…");
      if(!queued.has(s.id)) fetch(`/api/ps/mine?id=${s.id}&t=${s.t}`).then(r=>r.ok?r.json():Promise.reject(r.status)).then(j=>{
        (PS.mineStats=PS.mineStats||{})[s.id]=j;
        const stat=psStatsLine(j), seen=psJ("hp_ps_seen",{})[s.id]||0, fresh=psTot(j)>seen;
        st.textContent=(j.status==="approved" ? tr("Publicerad") : j.status==="rejected" ? tr("Inte publicerad") : tr("Granskas"))+(stat?" · "+stat:"");
        const g=psGreetLine(j); if(g){ const gs=document.createElement("small"); gs.className="ps-mine-g"; gs.textContent=g; st.after(gs); }
        if(fresh){ row.classList.add("new"); const n=document.createElement("em"); n.className="ps-new"; n.textContent=tr("Nytt"); row.querySelector("b").append(" ",n); }
        clearTimeout(PS.seenT); PS.seenT=setTimeout(()=>{ if(!$("psView").hidden) psMineSeen(); },4000);
      }).catch(x=>{ st.textContent=x===404 ? tr("Borttagen") : ""; });
      row.querySelector("button").addEventListener("click",async()=>{
        if(!confirm(tr("Ta bort ”")+s.title+tr("”? Den försvinner för alla och går inte att få tillbaka."))) return;
        try{ const r=await fetch(`/api/ps?id=${s.id}&t=${s.t}`,{method:"DELETE"}); if(!r.ok && r.status!==404) throw new Error(r.status); }catch(e){ alert(tr("Det gick inte att ta bort just nu. Försök igen när du har nät.")); return; }
        psQDel(s.id).catch(()=>{}); psMineSave(psMine().filter(x=>x.id!==s.id)); PS.items=PS.items.filter(x=>x.id!==s.id); psMapSync(); psMineRender();
      });
      box.appendChild(row);
    }
  }
  function psDev(){ let d=""; try{ d=localStorage.getItem("hp_dev")||""; }catch(e){}
    if(!/^[0-9a-f]{16,32}$/.test(d)){ d=[...crypto.getRandomValues(new Uint8Array(12))].map(b=>b.toString(16).padStart(2,"0")).join(""); try{ localStorage.setItem("hp_dev",d); }catch(e){} } return d; }
  async function psReactSend(it,kind,on){
    const R=psJ("hp_ps_react",{}), r=R[it.id]||(R[it.id]={});
    if(kind==="h") r.h=on?1:0; else { if(r[kind]) return null; r[kind]=1; }
    psJSet("hp_ps_react",R);
    try{ const x=await fetch("/api/ps/react",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({id:it.id,dev:psDev(),kind,on})});
      const j=x.ok ? await x.json() : null; if(j){ it.hearts=j.hearts; it.listens=j.listens; } return j; }catch(e){ return null; }
  }
  function psListened(it){ if(!it || psIsMine(it.id) || (psJ("hp_ps_react",{})[it.id]||{}).l) return; psReactSend(it,"l").then(()=>{ if(PS.showIt===it) psReactSync(it); }); }
  function psReactSync(it){
    const own=psIsMine(it.id), r=psJ("hp_ps_react",{})[it.id]||{};
    $("psReact").hidden=false; $("psGreet").hidden=own; $("psHeart").hidden=own; $("psOwn").hidden=!own;
    if(own) $("psOwn").textContent=tr("Det här är din berättelse.");
    $("psHeart").setAttribute("aria-pressed",r.h?"true":"false"); $("psHeart").setAttribute("aria-label",tr(r.h?"Ta bort hjärtat":"Ge ett hjärta"));
    $("psHeartN").textContent=it.hearts ? String(it.hearts) : "";
    $("psListens").textContent=it.listens ? (it.listens===1 ? tr("1 har lyssnat") : it.listens+tr(" har lyssnat")) : "";
    $("psGreet").querySelectorAll("button").forEach(b=>{ const done=!!r[b.dataset.g]; b.disabled=done; b.classList.toggle("sent",done); b.textContent=tr(PS_GREET[b.dataset.g])+(done?" ✓":""); });
  }
  function psStatsLine(j){
    const a=[]; if(j.listens) a.push(j.listens===1?tr("1 har lyssnat"):j.listens+tr(" har lyssnat")); if(j.hearts) a.push("♥ "+j.hearts);
    return a.join(" · ");
  }
  function psGreetLine(j){ return Object.entries(j.greets||{}).filter(([,n])=>n).map(([g,n])=>"”"+tr(PS_GREET[g])+"”"+(n>1?" ×"+n:"")).join(" · "); }
  async function psMineCheck(){
    const mine=psMine().slice(-20); if(!mine.length) return;
    const seen=psJ("hp_ps_seen",{}); let L=0, news=0; PS.mineStats={};
    await Promise.all(mine.map(s=>fetch(`/api/ps/mine?id=${s.id}&t=${s.t}`).then(r=>r.ok?r.json():null).then(j=>{ if(!j) return; PS.mineStats[s.id]=j; L+=j.listens||0; news+=Math.max(0,psTot(j)-(seen[s.id]||0)); }).catch(()=>{})));
    const sub=$("mePsSub"); if(!sub) return;
    sub.textContent = L ? (L===1?tr("1 har lyssnat på dina berättelser"):L+tr(" har lyssnat på dina berättelser")) : tr("Röst, film, foto eller text");
    $("mePsDot").hidden=!news; PS.news=news;
  }
  function psMineSeen(){ const S2=psJ("hp_ps_seen",{}); Object.entries(PS.mineStats||{}).forEach(([id,j])=>{ S2[id]=psTot(j); }); psJSet("hp_ps_seen",S2); $("mePsDot").hidden=true; PS.news=0; }
  // ---- visa godkända berättelser: prickar på Utforska-kartan och en ruta när man står vid en ----
  function psLoad(city){
    if(!city || PS.city===city) return; PS.city=city;
    fetch("/api/ps?city="+encodeURIComponent(city)).then(r=>r.ok?r.json():{items:[]}).then(j=>{ PS.items=(j.items||[]).filter(x=>!x.lang||x.lang===LANG||LANG==="sv"); psMapSync(); psNearSync(); }).catch(()=>{});
  }
  function psMapAdd(M){
    if(!M || M.getSource("ps")) return;
    M.addSource("ps",{type:"geojson",data:{type:"FeatureCollection",features:[]}});
    M.addLayer({id:"ps-dots",type:"circle",source:"ps",paint:{"circle-radius":["interpolate",["linear"],["zoom"],11,4,15,8,17,11],"circle-color":"#7048e8","circle-stroke-color":"#fff","circle-stroke-width":2}});
    M.addLayer({id:"ps-ic",type:"symbol",source:"ps",minzoom:14,layout:{"text-field":["get","ic"],"text-size":11,"text-allow-overlap":true,"text-font":["Noto Sans Regular"]},paint:{"text-color":"#fff"}});
    M.on("click","ps-dots",e=>{ const f=e.features && e.features[0]; const it=f && PS.items.find(x=>x.id===f.properties.id); if(it){ e.originalEvent && (e.originalEvent._ps=1); psShowItem(it); } });
    M.on("mouseenter","ps-dots",()=>{ M.getCanvas().style.cursor="pointer"; }); M.on("mouseleave","ps-dots",()=>{ M.getCanvas().style.cursor=""; });
    psMapSync();
  }
  function psMapSync(){
    const M=EXPM.map; if(!M || !M.getSource || !M.getSource("ps")) return;
    M.getSource("ps").setData({type:"FeatureCollection",features:PS.items.map(x=>({type:"Feature",properties:{id:x.id,ic:x.vi?"▶":x.au?"♪":x.ph?"■":"✎"},geometry:{type:"Point",coordinates:[x.lon,x.lat]}}))});
  }
  function psNearSync(){
    const box=$("psHere"+"Box"); if(!box) return;
    const np=$("expNow")._p, ah=$("psAskHere");
    if(np && !$("expNow").hidden){ ah.hidden=false; ah.querySelector("span").textContent=tr("Har du ett eget minne av ")+np[0]+tr("? Berätta det"); } else ah.hidden=true;
    psListRender();
    if(!EXP.pos || !PS.items.length){ box.hidden=true; return; }
    const near=PS.items.map(x=>({x,d:distM(EXP.pos,x,EXP.pos.lat)})).filter(o=>o.d<=60).sort((a,b)=>a.d-b.d)[0];
    if(!near){ box.hidden=true; return; }
    const it=near.x; box.hidden=false;
    if(EXP.playing==="ps:"+it.id && !EXP.audio.paused) return;          // spelar redan just den
    const busy=EXP.playing && !EXP.audio.paused;
    if(it.au && EXP.auto && !busy && !PS.heard.has(it.id) && !psIsMine(it.id) && document.body.dataset.view==="explore"){
      try{ navigator.vibrate && navigator.vibrate([60,80,60]); }catch(e){} PS.shown.add(it.id); psPlay(it,true); return; }
    box._it=it;
    $("psHereT").textContent=tr("Här finns ett minne från ")+(it.by||tr("en besökare"))+": "+it.h;
    if(!PS.shown.has(it.id)){ PS.shown.add(it.id); try{ navigator.vibrate && navigator.vibrate([60,80,60]); }catch(e){} }
  }
  function psShowItem(it){
    $("psShowH").textContent=it.h;
    $("psShowBy").textContent=[it.by, it.y].filter(Boolean).join(" · ");
    $("psShowT").textContent=it.t||"";
    const m=$("psShowMedia"); m.innerHTML="";
    const src=k=>`/api/ps/media?id=${it.id}&k=${k}`;
    if(it.vi){ const v=document.createElement("video"); v.controls=true; v.playsInline=true; v.preload="metadata"; v.src=src("video"); if(it.ph) v.poster=src("photo"); m.appendChild(v); }
    else if(it.ph){ const im=document.createElement("img"); im.alt=""; im.src=src("photo"); m.appendChild(im); }
    if(it.au){ const a=document.createElement("audio"); a.controls=true; a.preload="metadata"; a.src=src("audio"); m.appendChild(a); }
    if(it.vi && it.ph){ const im=document.createElement("img"); im.alt=""; im.src=src("photo"); m.appendChild(im); }
    try{ EXP.audio && !EXP.audio.paused && EXP.audio.pause(); }catch(e){}
    $("psShow").hidden=false; document.body.classList.add("ps-open");
    PS.showIt=it; psReactSync(it);
    // räknas som lyssnad när man haft den öppen en stund eller börjat spela den
    clearTimeout(PS.lisT); PS.lisT=setTimeout(()=>{ if(PS.showIt===it && !$("psShow").hidden) psListened(it); },(it.au||it.vi)?15000:6000);
    m.querySelectorAll("audio,video").forEach(x=>x.addEventListener("playing",()=>{ clearTimeout(PS.lisT); PS.lisT=setTimeout(()=>{ if(PS.showIt===it) psListened(it); },4000); }));
    PS.heard.add(it.id); psHeardSave(); psListRender(true);
  }
  function psShowClose(){ clearTimeout(PS.lisT); PS.showIt=null; $("psShow").querySelectorAll("video,audio").forEach(x=>{ try{ x.pause(); }catch(e){} }); $("psShow").hidden=true; if($("psView").hidden) document.body.classList.remove("ps-open"); }
  function psHeardSave(){ psJSet("hp_ps_heard",[...PS.heard].slice(-2000)); }
  function psNearList(){ if(!EXP.pos) return []; return PS.items.map(x=>({x,d:distM(EXP.pos,x,EXP.pos.lat)})).filter(o=>o.d<=1500).sort((a,b)=>a.d-b.d).slice(0,8); }
  function psListRender(force){
    const box=$("psList"); if(!box) return;
    const list=document.body.dataset.view==="explore" ? psNearList() : [];
    $("psLH").hidden=!list.length;
    const key=list.map(o=>o.x.id).join(",");
    if(force || key!==PS.listKey){
      PS.listKey=key; box.textContent="";
      list.forEach(o=>{ const it=o.x, row=document.createElement("div"); row.className="exp-row ps-row"; row._it=it;
        const th=document.createElement("span"); th.className="exp-th ps-th"; th.innerHTML=`<svg class="ic" aria-hidden="true"><use href="${psIcon(it)}"/></svg>`;
        if(it.ph && !it.vi) th.style.backgroundImage=cssUrl(`/api/ps/media?id=${it.id}&k=photo`);
        const t=document.createElement("button"); t.type="button"; t.className="exp-t";
        const b=document.createElement("b"); b.textContent=it.h; const sm=document.createElement("small"); sm.className="exp-d";
        t.append(b,sm); t.addEventListener("click",()=>psShowItem(it)); row.append(th,t);
        if(it.au){ const pl=document.createElement("button"); pl.type="button"; pl.className="iconbtn exp-play"; pl.dataset.k="ps:"+it.id; pl.setAttribute("aria-label",tr("Lyssna")+": "+it.h);
          pl.innerHTML='<svg class="ic" aria-hidden="true"><use href="#i-play"/></svg>'; pl.addEventListener("click",()=>psPlay(it)); row.append(pl); }
        box.appendChild(row); });
    }
    box.querySelectorAll(".ps-row").forEach((r,i)=>{ const o=list[i]; if(!o) return; const it=o.x;
      r.classList.toggle("heard",PS.heard.has(it.id));
      r.querySelector(".exp-d").textContent=[it.by||tr("En besökare"), it.y, expFmt(o.d), it.hearts?"♥ "+it.hearts:"", PS.heard.has(it.id)?tr("hörd"):""].filter(Boolean).join(" · "); });
    expSyncBtns();
  }
  // spela en besökares röst i Utforskas spelare (samma som platsberättelserna, så fickläge och låsskärm fungerar)
  function psPlay(it,auto){
    const k="ps:"+it.id;
    if(EXP.playing===k && !EXP.audio.paused){ EXP.audio.pause(); return; }
    if(EXP.playing===k && EXP.audio.src){ EXP.audio.play().catch(()=>{}); return; }
    if(typeof dailyStop==="function") dailyStop();
    EXP.playing=k; EXP.audio.src=`/api/ps/media?id=${it.id}&k=audio`; EXP.audio.play().catch(()=>{});
    PS.heard.add(it.id); psHeardSave(); PS.playIt=it;
    if("mediaSession" in navigator){ try{ navigator.mediaSession.metadata=new MediaMetadata({title:it.h, artist:(it.by||tr("En besökare"))+" · "+tr("Minnen från besökare"), album:"Hoppa på"}); }catch(e){} }
    $("psHereBox")._it=it; $("psHereBox").hidden=false; $("psHereT").textContent=tr(auto?"En besökare berättar: ":"Spelar: ")+it.h+(it.by?" – "+it.by:"");
    $("expPocketSt").textContent=tr("En besökare berättar: ")+it.h;
    psListRender(true);
  }
  function psAskList(name){
    const l=PS_ASK.map(tr);
    for(let i=l.length-1;i>0;i--){ const j=Math.floor(Math.random()*(i+1)); [l[i],l[j]]=[l[j],l[i]]; }
    const here=name;
    if(here) l.unshift(tr("Har du ett eget minne från ")+here+"?");
    return l;
  }
  function psAskStart(name){
    PS.ask=psAskList(name); PS.askI=0; $("psAsk").textContent=""; psAskShow();
    clearInterval(PS.askT); PS.askT=setInterval(()=>{ if(!$("psView").hidden && !document.hidden){ PS.askI++; psAskShow(); } },4500);
  }
  function psAskShow(){
    const e=$("psAsk"); if(!PS.ask || !PS.ask.length) return;
    const txt=PS.ask[PS.askI%PS.ask.length];
    if(!e.textContent || matchMedia("(prefers-reduced-motion: reduce)").matches){ e.textContent=txt; return; }
    e.classList.remove("in"); e.classList.add("out");
    setTimeout(()=>{ e.textContent=txt; e.classList.remove("out"); void e.offsetWidth; e.classList.add("in"); },350);
  }
