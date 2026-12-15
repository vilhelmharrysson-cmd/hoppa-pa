"use strict";
  function hlData(){ if(!HL.data) HL.data=fetch("/headlines.json").then(r=>r.ok?r.json():[]).then(d=>{ d.forEach((x,i)=>x.i=i); return d; }).catch(()=>{ HL.data=null; return []; }); return HL.data; }
  function hlRng(seed){ let h=1779033703^seed.length; for(let i=0;i<seed.length;i++){ h=Math.imul(h^seed.charCodeAt(i),3432918353); h=h<<13|h>>>19; }
    return ()=>{ h=Math.imul(h^h>>>16,2246822507); h=Math.imul(h^h>>>13,3266489909); h^=h>>>16; return (h>>>0)/4294967296; }; }
  function hlShuffle(a,r){ r=r||Math.random; for(let i=a.length-1;i>0;i--){ const j=Math.floor(r()*(i+1)); [a[i],a[j]]=[a[j],a[i]]; } return a; }
  function hlDaySet(pool,city,day){
    // ankare + tio brickor, alla från olika år
    const r=hlRng(day+"|"+city), years=new Set(), out=[];
    for(const x of hlShuffle(pool.slice(),r)){ if(years.has(x.y)) continue; years.add(x.y); out.push(x); if(out.length>HL_DAY_N) break; }
    return out;
  }
  function hlPick(g){
    // fritt spel: i början långt mellan åren, sedan allt tätare
    const left=g.pool.filter(x=>!g.used.has(x.i)); if(!left.length) return null;
    const gap=Math.max(0,40-4*g.line.length), ok=left.filter(x=>g.line.every(l=>Math.abs(l.y-x.y)>=gap));
    const from=ok.length?ok:left; return from[Math.floor(Math.random()*from.length)];
  }
  function hlTitle(x){ return (LANG==="en"&&x.he ? x.he : x.h).replace(/ - /g," – "); }
  function hlKick(x){ return (LANG==="en"&&x.ke ? x.ke : x.k)||""; }
  function hlCity(c){ return LANG==="en"&&c==="Göteborg"?"Gothenburg":c; }
  function hlStart(mode){
    const g=HL.g={mode, city:HL.city, pool:HL.pool, line:[], used:new Set(), res:[], lives:3, cur:null, over:false, open:-1};
    if(mode==="day"){
      g.day=hlToday(); g.set=hlDaySet(g.pool,g.city,g.day);
      const saved=hlLS(hlDayKey(g.city)), ok=saved && saved.day===g.day && Array.isArray(saved.res);
      g.set.forEach(x=>x.miss=false); g.set.forEach((x,i)=>x.st=i?"done":"anchor");
      if(ok && saved.res.length>=g.set.length-1){
        g.line=g.set.slice().sort((a,b)=>a.y-b.y); g.res=saved.res; g.secs=saved.secs||0; g.sent=!!saved.sent;
        g.set.slice(1).forEach((x,i)=>x.miss=!saved.res[i]); g.over=true; g.set.forEach(x=>g.used.add(x.i)); hlRender(); hlBoardLoad(); return; }
      // påbörjad men inte klar: fortsätt där man var (dagens brickor går inte att spela om)
      const k=ok ? saved.res.length : 0;
      g.res=ok ? saved.res.slice() : []; g.t0=ok && saved.t0 ? saved.t0 : Date.now();
      g.set.slice(1,k+1).forEach((x,i)=>x.miss=!g.res[i]);
      g.line=g.set.slice(0,k+1).sort((a,b)=>a.y-b.y); g.line.forEach(x=>g.used.add(x.i)); g.queue=g.set.slice(k+1);
      hlLS(hlDayKey(g.city),{day:g.day, res:g.res, t0:g.t0});
      hlNext(); return;
    } else {
      g.pool.forEach(x=>x.miss=false); const a=g.pool[Math.floor(Math.random()*g.pool.length)]; if(a){ g.line=[a]; g.used.add(a.i); }
    }
    g.line.forEach(x=>x.st="anchor");
    hlNext();
  }
  function hlNext(){
    const g=HL.g; g.line.forEach(x=>{ if(x.st==="new"||x.st==="bad"||x.st==="good") x.st="done"; });
    g.curOpen=false;
    g.cur = g.mode==="day" ? g.queue.shift()||null : hlPick(g);
    if(!g.cur || (g.mode==="free" && g.lives<=0)){ g.cur=null; g.over=true; hlFinish(); }
    else g.used.add(g.cur.i);
    hlRender();
  }
  function hlPlace(pos){
    const g=HL.g, x=g.cur; if(!x || HL.busy) return;
    const lo=g.line[pos-1], hi=g.line[pos], ok=(!lo||lo.y<=x.y)&&(!hi||x.y<=hi.y);
    g.res.push(ok); x.miss=!ok; if(!ok && g.mode==="free") g.lives--;
    if(g.mode==="day") hlLS(hlDayKey(g.city),{day:g.day, res:g.res, t0:g.t0});
    let at=pos; if(!ok){ at=g.line.findIndex(l=>l.y>x.y); if(at<0) at=g.line.length; }
    x.st=ok?"good":"bad"; g.line.splice(at,0,x); g.cur=null; g.last={x,ok};
    if(navigator.vibrate) try{ navigator.vibrate(ok?25:[60,60,60]); }catch(e){}
    HL.busy=true; hlRender();
    const el=document.querySelector('.hl-tile[data-i="'+x.i+'"]'); if(el) el.scrollIntoView({behavior:"smooth",block:"center"});
    setTimeout(()=>{ HL.busy=false; hlNext(); },ok?1100:2000);
  }
  // dra brickan: en kopia följer fingret, närmaste lucka lyser upp och listan rullar när man närmar sig kanten
  function hlDrag(t){
    t.addEventListener("pointerdown",e=>{
      if(HL.busy || (e.pointerType==="mouse" && e.button!==0)) return;
      const r=t.getBoundingClientRect(), sx=e.clientX, sy=e.clientY, body=$("hlBody");
      let ghost=null, over=null, y=sy, raf=0;
      try{ t.setPointerCapture(e.pointerId); }catch(err){}
      const pick=()=>{ const top=$("hlCur").getBoundingClientRect().bottom; let best=null, bd=1e9;
        document.querySelectorAll("#hlLine .hl-gap").forEach(g=>{ const q=g.getBoundingClientRect(); if(q.bottom<top) return; const d=Math.abs((q.top+q.bottom)/2-y); if(d<bd){ bd=d; best=g; } });
        if(y<top-10) best=null;
        if(best!==over){ if(over) over.classList.remove("over"); over=best; if(over){ over.classList.add("over"); if(navigator.vibrate) try{ navigator.vibrate(8); }catch(err){} } } };
      const loop=()=>{ raf=0; if(!ghost) return; const br=body.getBoundingClientRect(), top=$("hlCur").getBoundingClientRect().bottom;
        let v=0; if(y>br.bottom-70) v=Math.min(18,(y-(br.bottom-70))/3); else if(y<top+50 && y>top-40) v=-Math.min(18,(top+50-y)/3);
        if(v){ body.scrollTop+=v; pick(); } raf=requestAnimationFrame(loop); };
      const move=ev=>{ y=ev.clientY;
        if(!ghost){ if(Math.hypot(ev.clientX-sx,ev.clientY-sy)<6) return;
          ghost=t.cloneNode(true); ghost.classList.add("hl-ghost"); ghost.style.width=r.width+"px"; document.body.appendChild(ghost);
          t.classList.add("lifted"); t._dragged=true; $("hlView").classList.add("dragging"); raf=requestAnimationFrame(loop); }
        ev.preventDefault();
        // kopian svävar ovanför fingret så att luckan under fingret syns
        ghost.style.transform="translate("+(r.left+ev.clientX-sx)+"px,"+Math.max(8,ev.clientY-r.height*0.82-18)+"px) rotate(-2deg) scale(.82)";
        pick(); };
      const end=ev=>{ t.removeEventListener("pointermove",move); t.removeEventListener("pointerup",end); t.removeEventListener("pointercancel",end);
        if(raf) cancelAnimationFrame(raf); raf=0;
        if(!ghost) return;
        const pos=over && ev.type==="pointerup" ? +over.dataset.pos : null;
        ghost.remove(); ghost=null; t.classList.remove("lifted"); $("hlView").classList.remove("dragging"); if(over) over.classList.remove("over");
        if(pos!==null) hlPlace(pos); };
      t.addEventListener("pointermove",move); t.addEventListener("pointerup",end); t.addEventListener("pointercancel",end);
    });
  }
  function hlFinish(){
    const g=HL.g; hit("headlines_done",g.mode);
    if(g.mode==="day"){ g.secs=Math.max(1,Math.round((Date.now()-(g.t0||Date.now()))/1000)); g.sent=false; hlLS(hlDayKey(g.city),{day:g.day, res:g.res, t0:g.t0, secs:g.secs, sent:false}); hlBoardLoad(); }
    else { const k="hp_hl_best_"+g.city, best=hlLS(k)||0, n=g.line.length-1; g.best=Math.max(best,n); g.record=n>best && n>0; if(n>best) hlLS(k,n); }
  }
  function hlFmt(sec){ sec=Math.round(sec||0); return Math.floor(sec/60)+":"+String(sec%60).padStart(2,"0"); }
  function hlMyName(){ return hlLS("hp_hl_name")||""; }
  // topplistan: skicka in resultatet (en gång, sedan bara namnbyten) och hämta dagens lista
  async function hlBoardLoad(nameErr){
    const g=HL.g; if(!g || g.mode!=="day" || !g.over) return;
    const q="day="+g.day+"&city="+encodeURIComponent(g.city)+"&dev="+devId;
    try{
      let r;
      if(!g.sent || nameErr===false) r=await fetch("/api/hl",{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({day:g.day,city:g.city,dev:devId,name:hlMyName(),res:g.res,secs:g.secs||1})});
      else r=await fetch("/api/hl?"+q);
      const d=await r.json().catch(()=>null);
      if(!r.ok){ g.boardErr = r.status===400 && d && d.error==="välj ett annat namn" ? tr("Det namnet går inte att använda. Välj ett annat.") : tr("Topplistan går inte att nå just nu."); if(r.status===400 && nameErr===false){ g.nameErr=g.boardErr; g.boardErr=""; g.editName=true; hlLS("hp_hl_name",g.prevName||""); } }
      else { g.board=d; g.boardErr=""; g.nameErr=""; if(!g.sent){ g.sent=true; const s=hlLS(hlDayKey(g.city))||{}; s.sent=true; hlLS(hlDayKey(g.city),s); } }
    }catch(e){ g.boardErr=tr("Topplistan går inte att nå just nu."); }
    if(HL.g===g) hlBoardRender();
  }
  function hlBoardRender(){
    const g=HL.g, box=$("hlBoard"); box.textContent="";
    box.hidden=!(g && g.mode==="day" && g.over); if(box.hidden) return;
    const head=hlEl("div","hl-bhead"); head.append(hlEl("b",null,tr("Topplista i dag")), hlEl("small",null,hlCity(g.city)+(g.board?" · "+g.board.n+" "+tr("spelare"):"")));
    box.append(head);
    if(!g.board){ box.append(hlEl("p","hl-bmsg",g.boardErr||tr("Hämtar topplistan…"))); return; }
    const ol=hlEl("ol","hl-blist"), row=(rank,r,me)=>{ const li=hlEl("li",me?"me":null);
      li.append(hlEl("span","hl-brank",String(rank)), hlEl("span","hl-bname",(r.name||tr("Anonym"))+(me?" ("+tr("du")+")":"")), hlEl("span","hl-bscore",r.score+"/10"), hlEl("span","hl-btime",hlFmt(r.secs))); return li; };
    const top=g.board.top.slice(0,10); top.forEach((r,i)=>ol.append(row(i+1,r,r.me)));
    const me=g.board.me;
    if(me && !top.some(r=>r.me)){ ol.append(hlEl("li","hl-bgap","…")); ol.append(row(me.rank,me,true)); }
    box.append(ol);
    if(g.boardErr) box.append(hlEl("p","hl-bmsg",g.boardErr));
    // namn på topplistan
    const named=!!hlMyName();
    if(!named || g.editName){
      const f=hlEl("form","hl-bname-f"); const inp=document.createElement("input"); inp.maxLength=16; inp.placeholder=tr("Ditt namn"); inp.value=hlMyName(); inp.autocomplete="nickname"; inp.setAttribute("aria-label",tr("Ditt namn på topplistan"));
      const btn=hlEl("button","hl-bsave",tr("Spara")); btn.type="submit";
      f.append(hlEl("label",null,named?tr("Byt namn på topplistan"):tr("Vill du synas med namn? Annars står du som Anonym.")), inp, btn);
      if(g.nameErr) f.append(hlEl("small","hl-berr",g.nameErr));
      f.addEventListener("submit",e=>{ e.preventDefault(); const v=inp.value.trim(); g.prevName=hlMyName(); hlLS("hp_hl_name",v); g.editName=false; btn.disabled=true; hlBoardLoad(false); });
      box.append(f);
    } else { const ch=hlEl("button","hl-bedit",tr("Byt namn")); ch.type="button"; ch.addEventListener("click",()=>{ g.editName=true; hlBoardRender(); }); box.append(ch); }
    box.append(hlEl("small","hl-bnote",tr("Flest rätt vinner, vid lika gäller snabbast tid. Ett försök per dag.")));
  }
  function hlShare(){
    const g=HL.g, ok=g.res.filter(Boolean).length;
    const txt="Headlines – "+tr("Dagens tidslinje")+" "+hlCity(g.city)+" "+g.day.slice(8).replace(/^0/,"")+"/"+g.day.slice(5,7).replace(/^0/,"")+"\n"+g.res.map(b=>b?"🟩":"🟥").join("")+"\n"+ok+"/"+g.res.length+(g.board&&g.board.me?" · "+tr("plats ")+g.board.me.rank+" "+tr("av ")+g.board.n:"")+"\n"+location.origin+"/#headlines";
    hit("share","headlines");
    if(navigator.share) navigator.share({text:txt}).catch(()=>{});
    else if(navigator.clipboard) navigator.clipboard.writeText(txt).then(()=>{ const b=$("hlShareBtn"); if(b){ b.textContent=tr("Kopierad"); setTimeout(()=>b.textContent=tr("Dela resultatet"),1800); } }).catch(()=>{});
  }
  function hlGrid(res){ const d=hlEl("div","hl-grid"); d.setAttribute("aria-label",res.filter(Boolean).length+"/"+res.length); res.forEach(b=>d.append(hlEl("i",b?"ok":null))); return d; }
  function hlEl(tag,cls,txt){ const e=document.createElement(tag); if(cls) e.className=cls; if(txt!=null) e.textContent=txt; return e; }
  function hlRender(){
    const g=HL.g; if(!g) return;
    $("hlTabDay").setAttribute("aria-selected",g.mode==="day"?"true":"false"); $("hlTabFree").setAttribute("aria-selected",g.mode==="free"?"true":"false");
    const ok=g.res.filter(Boolean).length;
    $("hlStat").textContent = g.mode==="day" ? (g.over?ok+"/"+g.res.length+" "+tr("rätt"):tr("Bricka ")+Math.min(g.res.length+1,HL_DAY_N)+"/"+HL_DAY_N) : "♥".repeat(Math.max(0,g.lives))+"♡".repeat(3-Math.max(0,g.lives))+"  "+(g.line.length-1);
    // aktuell bricka eller resultat
    const cur=$("hlCur"); cur.textContent=""; cur.className="hl-cur";
    if(g.cur){
      cur.append(hlEl("small","hl-hint",g.line.length===1&&g.res.length===0?tr("Hände det här före eller efter? Dra brickan dit den hör hemma – eller tryck på en lucka."):tr("Var på tidslinjen hör den här hemma?")));
      const t=hlEl("div","hl-tile cur"); t.append(hlEl("small","hl-k",hlKick(g.cur)), hlEl("b","hl-h",hlTitle(g.cur)), hlEl("span","hl-pl",g.cur.p+" · "+hlCity(g.cur.c))); hlDrag(t);
      const x=g.cur;
      if(g.curOpen){ const more=hlEl("div","hl-curmore"); const p=hlEl("p",null,(LANG==="en"&&x.xe?x.xe:x.x)||""); more.append(p);
        t.append(more); }
      else t.append(hlEl("span","hl-tap",tr("Tryck för mer · dra för att placera")));
      t.setAttribute("role","button"); t.tabIndex=0; t.setAttribute("aria-expanded",g.curOpen?"true":"false");
      const tog=()=>{ if(t._dragged){ t._dragged=false; return; } g.curOpen=!g.curOpen; hlRender(); };
      t.addEventListener("click",tog); t.addEventListener("keydown",e=>{ if(e.key==="Enter"||e.key===" "){ e.preventDefault(); tog(); } });
      cur.append(t);
    } else if(g.last && HL.busy){
      cur.classList.add(g.last.ok?"good":"bad");
      const v=hlEl("b","hl-verdict"); v.append(hlEl("i",null,g.last.ok?"✓":"✕"), g.last.ok?tr("Rätt!"):tr("Fel – det hände ")+g.last.x.y); cur.append(v);
    } else if(g.over){
      cur.classList.add("end");
      if(g.mode==="day"){
        cur.append(hlEl("small","hl-hint",tr("Dagens tidslinje")+" · "+hlCity(g.city)), hlEl("b","hl-big",ok+"/"+g.res.length+" "+tr("rätt")),
          hlGrid(g.res),
          hlEl("small","hl-hint",tr("Nya brickor i morgon. Tryck på en bricka för att läsa mer.")));
        const row=hlEl("div","hl-btns"), sh=hlEl("button","hl-btn pri",tr("Dela resultatet")); sh.type="button"; sh.id="hlShareBtn"; sh.addEventListener("click",hlShare);
        const fr=hlEl("button","hl-btn",tr("Spela fritt")); fr.type="button"; fr.addEventListener("click",()=>hlStart("free"));
        row.append(sh,fr); cur.append(row);
      } else {
        const n=g.line.length-1;
        cur.append(hlEl("small","hl-hint",g.lives<=0?tr("Slut på liv"):tr("Slut på brickor")), hlEl("b","hl-big",n+" "+(n===1?tr("bricka"):tr("brickor"))),
          hlEl("small","hl-hint",g.record?tr("Nytt rekord!"):tr("Ditt rekord: ")+(g.best||0)));
        const row=hlEl("div","hl-btns"), again=hlEl("button","hl-btn pri",tr("Spela igen")); again.type="button"; again.addEventListener("click",()=>hlStart("free"));
        row.append(again); cur.append(row);
      }
    }
    hlBoardRender();
    // tidslinjen, nyast överst och äldst underst, med luckor att trycka i
    const ol=$("hlLine"); ol.textContent="";
    const gap=pos=>{ const li=hlEl("li","hl-gapli"), b=hlEl("button","hl-gap"); b.type="button";
      const lo=g.line[pos-1], hi=g.line[pos];
      b.textContent = !lo ? tr("Före ")+hi.y : !hi ? tr("Efter ")+lo.y : lo.y+" – "+hi.y;
      b.setAttribute("aria-label",tr("Lägg brickan här: ")+b.textContent); b.dataset.pos=pos; b.addEventListener("click",()=>hlPlace(pos)); li.append(b); ol.append(li); };
    if(g.cur && !HL.busy) gap(g.line.length);
    g.line.slice().reverse().forEach((x,r)=>{
      const i=g.line.length-1-r;
      const li=hlEl("li"), t=hlEl("button","hl-tile "+(x.st||"done")+(x.st==="anchor"?"":x.miss?" miss":" hit")); t.type="button"; t.dataset.i=x.i;
      const yr=hlEl("span","hl-yr"); yr.append(hlEl("b",null,String(x.y))); if(x.d && LANG!=="en") yr.append(hlEl("small",null,x.d));
      const tx=hlEl("span","hl-tx"); tx.append(hlEl("small","hl-k",hlKick(x)), hlEl("b","hl-h",hlTitle(x)), hlEl("span","hl-pl",x.p));
      t.append(yr,tx); li.append(t);
      if(g.open===x.i){ const more=hlEl("div","hl-open"); more.append(hlEl("p",null,(LANG==="en"&&x.xe?x.xe:x.x)||""));
        const a=hlEl("button","hl-more",tr("Läs mer om platsen")+" ›"); a.type="button";
        a.addEventListener("click",()=>{ hit("headlines_more",x.t||""); openPlace({name:x.p, lat:x.la, lon:x.lo, title:x.a, tour:x.t, hlq:x.q}); });
        more.append(a); li.append(more); }
      t.addEventListener("click",()=>{ if(HL.busy) return; g.open = g.open===x.i ? -1 : x.i; hlRender(); });
      t.setAttribute("aria-expanded",g.open===x.i?"true":"false");
      ol.append(li);
      if(g.cur && !HL.busy) gap(i);
    });
  }
  async function openHeadlines(mode){
    const v=$("hlView");
    if(v.hidden){ v.hidden=false; document.documentElement.classList.add("pl-open"); try{ history.pushState({hl:1},""); }catch(e){} }
    hit("headlines","");
    const all=await hlData();
    HL.city=pick.city; HL.pool=all.filter(x=>x.c===HL.city);
    if(!HL.g || HL.g.city!==HL.city || mode) hlStart(mode||"day"); else hlRender();
  }
  function hlClose(){ hlEntryMeta(); $("hlView").hidden=true; if($("plView").hidden) document.documentElement.classList.remove("pl-open"); }
  function hlBack(){ if(history.state && history.state.hl) history.back(); else hlClose(); }
