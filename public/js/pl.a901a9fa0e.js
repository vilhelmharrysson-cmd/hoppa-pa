"use strict";
  function plText(html){ try{ return (new DOMParser().parseFromString(String(html||""),"text/html").body.textContent||"").replace(/\s+/g," ").trim(); }catch(e){ return ""; } }
  async function plApi(host,params){
    const u=new URL("https://"+host+"/w/api.php"); Object.entries({format:"json",formatversion:"2",origin:"*",...params}).forEach(([k,v])=>u.searchParams.set(k,v));
    for(let i=0;;i++){ const r=await fetch(u); if(r.ok) return r.json();
      if(r.status!==429 || i>=2) throw new Error(r.status); await new Promise(z=>setTimeout(z,1200*(i+1))); }
  }
  function plKm(a,b,c,d){ return distM({lat:a,lon:b},{lat:c,lon:d},a)/1000; }
  // välj Wikipedia-artikel: turens källor först, sedan platsens namn (bara om artikeln ligger nära)
  async function plFindTitle(o){
    const cand=[], seen=new Set(), add=(t,near)=>{ t=String(t||"").trim(); if(!t || /^https?:/.test(t) || seen.has(t)) return; seen.add(t); cand.push({t,near}); };
    if(o.title) add(o.title,false);
    const src=[...((o.st&&o.st.src)||[]), ...((o.st&&o.st.more)||[]).map(c=>c.src)];
    if(o.explore){ add(o.name,true); src.forEach(t=>add(t,true)); } else { src.forEach(t=>add(t,false)); add(o.name,true); }
    add(String(o.name||"").replace(/\s*[(,–-].*$/,""),true);
    if(!cand.length) return null;
    const j=await plApi("sv.wikipedia.org",{action:"query",titles:cand.map(c=>c.t).slice(0,20).join("|"),redirects:"1",prop:"pageprops|coordinates",ppprop:"disambiguation|wikibase_item"});
    const q=j.query||{}, map={}; (q.normalized||[]).concat(q.redirects||[]).forEach(n=>{ map[n.from]=n.to; });
    const pages={}; (q.pages||[]).forEach(p=>{ pages[p.title]=p; });
    for(const c of cand){
      let t=c.t; for(let i=0;i<3 && map[t];i++) t=map[t];
      const p=pages[t]; if(!p || p.missing || p.invalid || (p.pageprops&&"disambiguation" in p.pageprops)) continue;
      const co=(p.coordinates||[])[0];
      if(co && o.lat && plKm(o.lat,o.lon,co.lat,co.lon)>6) continue;
      if(c.near && !co) continue;
      return {title:p.title, qid:p.pageprops&&p.pageprops.wikibase_item};
    }
    return null;
  }
  function plSections(txt){
    const parts=String(txt||"").split(/\n*(={2,4}) *(.+?) *\1\n*/);
    const intro=parts[0].trim(), secs=[];
    let skip=false;
    for(let i=1;i<parts.length;i+=3){
      const lvl=parts[i].length, h=parts[i+1].trim(), body=(parts[i+2]||"").trim();
      if(lvl===2){ skip=PL_SKIP.test(h); if(!skip) secs.push({h,body,sub:[]}); }
      else if(!skip && secs.length && !PL_SKIP.test(h)) secs[secs.length-1].sub.push({h,body});
    }
    return {intro, secs:secs.filter(s=>s.body || s.sub.some(x=>x.body))};
  }
  async function plWiki(title){
    let host="sv.wikipedia.org", t=title;
    if(LANG==="en"){ try{ const j=await plApi(host,{action:"query",titles:title,prop:"langlinks",lllang:"en"}); const l=((j.query.pages||[])[0].langlinks||[])[0]; if(l){ host="en.wikipedia.org"; t=l.title; } }catch(e){} }
    const get=async(h,tt)=>{ const j=await plApi(h,{action:"query",titles:tt,prop:"extracts",explaintext:"1",exsectionformat:"wiki",redirects:"1"});
      const p=(j.query.pages||[])[0]||{}; if(!p.extract) throw new Error("tom"); return {host:h, title:p.title||tt, ...plSections(p.extract)}; };
    if(host!=="sv.wikipedia.org"){ try{ return await get(host,t); }catch(e){} }   // engelska saknas eller går inte att nå → svenska
    return get("sv.wikipedia.org",title);
  }
  function plYear(s){ const m=String(s||"").match(/\b(1[5-9]\d\d|20[0-2]\d)\b/); return m?+m[1]:null; }
  function plInfo(p,tag){
    const ii=(p.imageinfo||[])[0]; if(!ii) return null;
    if(!/^image\/(jpeg|png|tiff|webp)$/.test(ii.mime||"") || (ii.width||0)<400 || PL_BADNAME.test(p.title)) return null;
    const m=ii.extmetadata||{}, v=k=>m[k]&&m[k].value, lic=plText(v("LicenseShortName"));
    if(/non-free|fair use/i.test(lic)) return null;
    const clean=t=>t.replace(/^.*?(denna sida|this page)\s*\.\s*/i,"").replace(/\s*(Kategori|Nyckelord|Motiv|Category|Keywords?):.*$/i,"")
      .replace(/\s+-\s+(KMB|Nordiska museet|Stockholms stadsmuseum|Göteborgs stadsmuseum|Tekniska museet|SMVK)\b.*$/i,"").trim();
    const name=clean(plText(v("ObjectName"))) || clean(p.title.replace(/^[^:]+:/,"").replace(/\.\w+$/,"").replace(/_/g," "));
    let desc=clean(plText(v("ImageDescription"))).slice(0,260); if(desc===name) desc="";
    if(/\b(karta|kartan|map of|plan över|ritning)\b/i.test(name+" "+desc)) return null;
    const yr=plYear(plText(v("DateTimeOriginal"))) || plYear(p.title) || plYear(name+" "+desc);
    const big=ii.thumburl||ii.url, small=/\/1280px-/.test(big)?big.replace("/1280px-","/500px-"):big;
    return {key:p.title.replace(/^[^:]+:/,"").replace(/_/g," ").toLowerCase(), small, big, title:name,
      desc, year:yr, credit:(c=>/^(okänd|unknown|anonym|anonymous|upphovsperson okänd)/i.test(c)?"":c)(plText(v("Artist"))).slice(0,120), license:lic, page:ii.descriptionurl, old:yr ? yr<1960 : tag==="old"};
  }
  async function plImages(title,qid){
    const out=[];
    const art=plApi("sv.wikipedia.org",{action:"query",titles:title,generator:"images",gimlimit:"50",...PL_II}).then(j=>((j.query||{}).pages||[]).forEach(p=>{ const x=plInfo(p); if(x){ x.src="art"; out.push(x); } })).catch(()=>{});
    let cat="Category:"+title;
    if(qid){ try{ const j=await fetch("https://www.wikidata.org/w/api.php?action=wbgetclaims&format=json&origin=*&property=P373&entity="+encodeURIComponent(qid)).then(r=>r.json());
      const c=(((j.claims||{}).P373||[])[0]||{}).mainsnak; if(c && c.datavalue) cat="Category:"+c.datavalue.value; }catch(e){} }
    const files=(t,tag,n)=>plApi("commons.wikimedia.org",{action:"query",generator:"categorymembers",gcmtitle:t,gcmtype:"file",gcmlimit:String(n),...PL_II})
      .then(j=>((j.query||{}).pages||[]).forEach(p=>{ const x=plInfo(p,tag); if(x){ x.src="cat"; out.push(x); } })).catch(()=>{});
    const subs=plApi("commons.wikimedia.org",{action:"query",list:"categorymembers",cmtitle:cat,cmtype:"subcat",cmlimit:"50"})
      .then(j=>Promise.all(((j.query||{}).categorymembers||[]).filter(c=>PL_OLDCAT.test(c.title)).slice(0,3).map(c=>files(c.title,"old",40)))).catch(()=>{});
    await Promise.all([art, files(cat,"",80), subs]);
    return out;
  }
  function plCurated(){ return plCur || (plCur=fetch("/teasers.json").then(r=>r.ok?r.json():{}).catch(()=>{ plCur=null; return {}; })); }
  async function plLoad(o){
    const key=(o.title||"")+"|"+o.name+"|"+LANG;
    if(PL.cache.has(key)) return PL.cache.get(key);
    const pr=(async()=>{
      const hit=await plFindTitle(o);
      if(!hit) return {wiki:null, imgs:[]};
      const [wiki,imgs,cur]=await Promise.all([plWiki(hit.title).catch(()=>null), plImages(hit.title,hit.qid).catch(()=>[]), plCurated().then(d=>d[hit.title]||null)]);
      return {wiki, imgs, title:hit.title, cur};
    })();
    PL.cache.set(key,pr); pr.catch(()=>PL.cache.delete(key));
    return pr;
  }
  function plTile(im,i){
    const b=document.createElement("button"); b.type="button"; b.className="pl-tile";
    b.setAttribute("aria-label",(im.year?im.year+": ":"")+(im.title||im.desc));
    const img=document.createElement("img"); img.loading="lazy"; img.decoding="async"; img.alt=""; img.src=im.small;
    img.addEventListener("error",()=>{ b.remove(); });
    b.appendChild(img);
    if(im.old && im.year){ const y=document.createElement("span"); y.className="yr"; y.textContent=im.year; b.appendChild(y); }
    b.addEventListener("click",()=>plLbOpen(i));
    return b;
  }
  function plSentences(t){ return String(t||"").replace(/\s+/g," ").split(/(?<=[.!?])\s+(?=[A-ZÅÄÖ0-9"“])/).map(s=>s.trim()).filter(Boolean); }
  function plShort(s,n){ if(s.length<=n) return s; const cut=s.slice(0,n); const i=Math.max(cut.lastIndexOf(", "),cut.lastIndexOf(" – "),cut.lastIndexOf(" och "),cut.lastIndexOf(" and ")); return (i>n*0.55?cut.slice(0,i):cut.slice(0,cut.lastIndexOf(" ")))+" …"; }
  function plFacts(w,cur){
    const tiles=[], all=w.intro+"\n"+w.secs.map(s=>s.body+"\n"+s.sub.map(x=>x.body).join("\n")).join("\n"), flat=all.replace(/\s+/g," ");
    const add=(fig,label,ref)=>{ if(fig && !tiles.some(t=>t.label===label) && tiles.length<4) tiles.push({fig:String(fig).trim(),label,ref}); };
    const sentOf=i=>{ const a=flat.lastIndexOf(". ",i)+2, b=flat.indexOf(". ",i); return flat.slice(a<2?0:a, b<0?flat.length:b+1).trim(); };
    let m;
    const BUILT=LANG==="en" ? /\b(built|completed|opened|inaugurated|founded|constructed|erected|established)\b[^.]{0,50}?\b(1[0-9]\d\d|20[0-2]\d)(?:[–-](\d{2,4}))?/i
                            : /\b(uppfördes|byggdes|invigdes|anlades|grundades|stod klar|färdigställdes|öppnade|öppnades|byggd|uppförd|invigd|anlagd|grundad)\b[^.]{0,50}?\b(1[0-9]\d\d|20[0-2]\d)(?:[–-](\d{2,4}))?/i;
    if((m=flat.match(BUILT))){
      const y=+m[2], v=m[1].toLowerCase();
      const lbl=LANG==="en" ? (/open|inaug/.test(v)?"Opened":/found|estab/.test(v)?"Founded":"Built") : (/invig/.test(v)?"Invigd":/öppna/.test(v)?"Öppnade":/grund/.test(v)?"Grundad":/anla/.test(v)?"Anlagd":"Byggd");
      add(m[3]&&m[3].length===4 ? y+"–"+m[3] : y, lbl, sentOf(m.index));
      const age=new Date().getFullYear()-y; if(age>=30) add(age+(LANG==="en"?" years":" år"), LANG==="en"?"Old":"Gammal", sentOf(m.index));
    }
    const NM="([A-ZÅÄÖ][\\wåäöé'-]+(?:\\s+(?:von\\s+|af\\s+|de\\s+|la\\s+)?[A-ZÅÄÖ][\\wåäöé'-]+){1,2})";
    const ARK=LANG==="en" ? [new RegExp("\\b(?:designed by|plans by|architect)\\s+(?:the architect\\s+)?"+NM)]
      : [new RegExp("\\b(?:ritad(?:es)?|ritats|ritat|ritningar|uppförd(?:es)?)\\s+(?:\\w+\\s+){0,2}?av\\s+(?:arkitekte?n?\\s+|stadsarkitekten\\s+)?"+NM), new RegExp("som arkitekt\\s+"+NM)];
    for(const rx of ARK){ if((m=flat.match(rx))){ add(m[1], LANG==="en"?"Architect":"Arkitekt", sentOf(m.index)); break; } }
    const PROT=[[/världsarv|world heritage/i,LANG==="en"?"World Heritage":"Världsarv"],[/byggnadsminne|listed building/i,LANG==="en"?"Listed building":"Byggnadsminne"],
      [/blåklassad/i,LANG==="en"?"Highest heritage class":"Blåklassad"],[/grönklassad/i,LANG==="en"?"High heritage value":"Grönklassad"],[/kyrkligt kulturminne/i,"Kyrkligt kulturminne"],[/riksintresse/i,"Riksintresse"]];
    { let best=null; for(const [rx,f] of PROT){ const i=flat.search(rx); if(i>=0 && (!best || i<best.i)) best={i,f}; } if(best) add(best.f, LANG==="en"?"Protected":"Skydd", sentOf(best.i)); }
    if((m=flat.match(/(\d+(?:,\d+)?)\s*(?:meter|m)\s+(?:hög|högt|höga|high|tall)\b/i)) || (m=flat.match(/höjd(?:en)?\s+(?:på|är)\s+(\d+(?:,\d+)?)\s*(?:meter|m)\b/i)))
      add(m[1]+" m", LANG==="en"?"Height":"Höjd", sentOf(m.index));
    // teasers: den mest lockande meningen i varje avsnitt
    const parts=[{h:LANG==="en"?"In short":"Kort om platsen", sec:-1, text:w.intro.split(/\n+/).slice(1).join("\n")}];
    w.secs.forEach((s,i)=>{ parts.push({h:s.h, sec:i, text:s.body}); s.sub.forEach(x=>parts.push({h:x.h, sec:i, text:x.body})); });
    const used=new Set(tiles.map(t=>t.ref)), teasers=[];
    if(cur && cur.length){
      const en=w.host!=="sv.wikipedia.org", norm=x=>x.replace(/\s+/g," ").trim(), ws=t=>new Set(t.toLowerCase().match(/[\wåäöé]{3,}/g)||[]);
      cur.forEach(c=>{
        let at=null;
        if(!en){ const q=norm(c.q||""), qa=ws(q); let bs=0;
          parts.concat([{h:"",sec:-2,text:w.intro.split(/\n+/)[0]}]).forEach(p=>plSentences(p.text).forEach(x=>{
            if(at && at.exact) return;
            if(x===q || x.includes(q)) { at={p,s:x===q?x:q,exact:true}; return; }
            const b=ws(x); let n=0; qa.forEach(y=>b.has(y)&&n++); const sc=n/Math.max(1,qa.size); if(sc>0.6 && sc>bs){ bs=sc; at={p,s:x}; } })); }
        const hd=en ? (c.h_en||c.h) : c.h, tx=en ? (c.t_en||"") : (at?at.s:c.q);
        if(!hd || !tx) return;
        teasers.push({h:at&&at.p.h ? at.p.h.replace(/["”“]/g,"") : "", sec:at?at.p.sec:-1, s:at?at.s:null, fig:c.fig||"", head:hd, text:tx});
        if(at) used.add(at.s);
      });
      return {tiles, teasers};
    }
    parts.forEach(p=>{
      let best=null;
      plSentences(p.text).forEach(s=>{
        if(s.length<45 || used.has(s) || /^(se även|källa|not)/i.test(s)) return;
        const sup=PLF.sup.test(s) && !PLF.supNo.test(s);
        let sc=0; if(sup) sc+=3; if(PLF.drama.test(s)) sc+=2.5; if(PLF.life.test(s)) sc+=1.5; if(PLF.num.test(s)) sc+=1.5; if(PLF.year.test(s)) sc+=0.8;
        if(PLF.dull.test(s)) sc-=1.8; if(s.length>230) sc-=1.5; if(s.length<70) sc-=0.5;
        if(/^(Den|Det|De|Dessa|Detta|It|They|This)\b/.test(s)) sc-=0.7; if(/[;:]|”[^”]{40,}/.test(s)) sc-=0.8;
        if(sc>=1.5 && (!best || sc>best.sc)) best={s,sc,sup};
      });
      if(!best) return;
      const s=best.s; let fig=null, m2;
      const cap=x=>x[0].toUpperCase()+x.slice(1);
      if((m2=s.match(PLF.num)) && !/^(ett|en)$/i.test(m2[1]) || (m2 && /miljon|miljard|million/i.test(m2[2]))) fig=cap(m2[1].replace(/\s/g,"\u00a0")+" "+m2[2]);
      else if(PLF.drama.test(s) && (m2=s.match(PLF.year))) fig=m2[1];
      else if(best.sup && (m2=s.match(PLF.sup))) fig=cap((m2[1]||m2[2]).toLowerCase());
      else if((m2=s.match(PLF.year))) fig=m2[1];
      if(fig && /^\d{4}$/.test(fig) && new RegExp(fig+"-tal").test(s)) fig+="-talet";
      const ws=t=>new Set(t.toLowerCase().match(/[\wåäöé]{4,}/g)||[]), a=ws(s);
      if(teasers.some(t=>{ const b=ws(t.s); let n=0; a.forEach(x=>b.has(x)&&n++); return n/Math.min(a.size,b.size)>0.5; })) return;
      teasers.push({h:p.h.replace(/["”“]/g,""), sec:p.sec, s, fig, sc:best.sc}); used.add(s);
    });
    teasers.sort((a,b)=>b.sc-a.sc);
    return {tiles, teasers:teasers.filter((t,i)=>t.sc>=2.5 || i<3).slice(0,6)};
  }
  // visa ett ställe i texten: öppna avsnittet, scrolla dit och låt meningen lysa upp en stund
  function plJump(id){
    const el=document.getElementById(id); if(!el) return;
    const d=el.closest("details"); if(d) d.open=true;
    $("plWikiSec").hidden=false;
    el.scrollIntoView({behavior:"smooth",block:"center"});
    el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash");
  }
  function plRender(o,res){
    const imgs=[], keys=new Set(), same={}, push=x=>{ if(!x || !x.small || keys.has(x.key)) return; keys.add(x.key);
      const t=(x.title||"").toLowerCase(); if(t && (same[t]=(same[t]||0)+1)>2) return; imgs.push(x); };
    ((o.st&&o.st.images)||[]).forEach(im=>push({key:String(im.page||im.src).replace(/^.*\/(File:)?/,"").replace(/_/g," ").toLowerCase(), small:im.src, big:im.src,
      title:im.title||"", desc:im.title||"", year:im.year||null, credit:im.credit||"", license:im.license||"", page:im.page||"", old:!!im.old}));
    // nycklar från commons-titlar: "File:Heleneborg Stockholm.JPG" → "heleneborg stockholm.jpg"
    imgs.forEach(x=>{ try{ x.key=decodeURIComponent(x.key); }catch(e){} });
    imgs.forEach(x=>keys.add(x.key));
    const ext=(res&&res.imgs)||[];
    ext.filter(x=>x.src==="art").forEach(push); ext.filter(x=>x.src!=="art").forEach(push);
    const old=imgs.filter(x=>x.old).sort((a,b)=>(a.year||9999)-(b.year||9999)).slice(0,24);
    const now=imgs.filter(x=>!x.old).slice(0,30);
    PL.imgs=[...old,...now];
    const hero=now[0]||old[0];
    $("plHero").hidden=!hero; PL.seq=hero?[hero,...PL.imgs.filter(x=>x!==hero)]:[]; PL.hi=0; if(hero) plHeroShow();
    const fill=(box,list,off)=>{ box.textContent=""; list.forEach((x,i)=>box.appendChild(plTile(x,off+i))); };
    fill($("plOld"),old,0); $("plOldSec").hidden=!old.length;
    const rest=now.filter(x=>x!==hero);
    fill($("plPics"),rest,old.length+1); $("plPicSec").hidden=!rest.length;
    // tile-index: now[0] är hjälten → rest börjar på old.length+1
    $("plPicNote").hidden=!PL.imgs.length;
    const w=res&&res.wiki;
    const so=o.st ? (o.explore?freeOf(o.st):storyOf(o.st)) : null;
    // påstignings- och sluthälsningen ("Välkommen ombord …", "Snart är vi framme …") hör inte hemma på en platssida
    const soT=(so&&so.text||"").replace(/^(Välkommen ombord|Welcome aboard)[^.!]*[.!]\s*(Resan tar[^.]*\.\s*|The (trip|journey) takes[^.]*\.\s*)?(Luta dig[^.]*\.\s*|Sit back[^.]*\.\s*)?/,"").replace(/^(Snart är vi framme|We're almost)[^.!]*[.!]\s*(Tack för att du åkte med!?|Thanks for riding[^.!]*[.!])?\s*/,"");
    $("plIntro").textContent = w && w.intro ? w.intro.split(/\n+/)[0] : soT;
    const box=$("plWiki"); box.textContent="";
    const F=w ? plFacts(w,res.cur) : {tiles:[],teasers:[]}, marks=[];
    F.tiles.concat(F.teasers.map(t=>({ref:t.s, tz:t}))).forEach((x,i)=>{ x.id="plm"+i; marks.push({s:x.ref, id:x.id}); });
    // från Headlines: meningen rubriken bygger på
    PL.qid=null;
    if(o.hlq && w){ const qs=String(o.hlq).replace(/\s+/g," ").trim(), ex=marks.find(m=>m.s===qs); if(ex) PL.qid=ex.id; else { marks.push({s:qs, id:"plmq"}); PL.qid="plmq"; } }
    // stycke med markerade meningar (de som fakta och kort pekar på)
    const para=(t,into)=>String(t||"").split(/\n+/).forEach(x=>{ x=x.trim(); if(!x) return; const p=document.createElement("p");
      let rest=x.replace(/\s+/g," ");
      while(rest){ let hit=null; marks.forEach(m=>{ if(!m.done && m.s){ const i=rest.indexOf(m.s); if(i>=0 && (!hit || i<hit.i)) hit={i,m}; } });
        if(!hit){ p.append(rest); break; }
        p.append(rest.slice(0,hit.i)); const mk=document.createElement("mark"); mk.className="pl-hl"; mk.id=hit.m.id; mk.textContent=hit.m.s; p.append(mk); hit.m.done=true;
        rest=rest.slice(hit.i+hit.m.s.length); }
      into.appendChild(p); });
    // inledningens första stycke visas överst – även där kan en faktamening sitta
    if(w && w.intro){ const ip=$("plIntro"); ip.textContent=""; const tmp=document.createElement("div"); para(w.intro.split(/\n+/)[0],tmp); if(tmp.firstChild) ip.append(...tmp.firstChild.childNodes); }
    if(w){
      para(w.intro.split(/\n+/).slice(1).join("\n"),box);
      w.secs.forEach(s=>{
        const d=document.createElement("details"), sm=document.createElement("summary"); sm.textContent=s.h; d.appendChild(sm);
        para(s.body,d); s.sub.forEach(x=>{ if(!x.body) return; const h=document.createElement("h5"); h.textContent=x.h; d.appendChild(h); para(x.body,d); });
        box.appendChild(d);
      });
      const a=$("plWikiSrc"); a.href="https://"+w.host+"/wiki/"+encodeURIComponent(w.title.replace(/ /g,"_"));
      a.textContent=tr("Hela artikeln på Wikipedia (text CC BY-SA 4.0) ↗");
    }
    // snabbfakta
    const fb=$("plFacts"); fb.textContent="";
    F.tiles.forEach((t,i)=>{ const b=document.createElement("button"); b.type="button"; b.className="pl-fact";
      const f=document.createElement("b"); f.textContent=t.fig; const l=document.createElement("small"); l.textContent=t.label;
      b.append(l,f); b.addEventListener("click",()=>plJump("plm"+i)); fb.appendChild(b); });
    fb.hidden=!F.tiles.length;
    // "Visste du att …"-kort
    const tb=$("plTeasers"); tb.textContent="";
    F.teasers.forEach((t,i)=>{ const id="plm"+(F.tiles.length+i);
      const c=document.createElement("button"); c.type="button"; c.className="pl-tz tz"+(i%4);
      const k=document.createElement("small"); k.textContent=t.h;
      const f=document.createElement("b"); f.className="fig"+((t.fig||"").length>11?" long":""); f.textContent=t.fig||"";
      const hd=document.createElement("b"); hd.className="hd"; hd.textContent=t.head||"";
      const p=document.createElement("span"); p.className="tx"; p.textContent=plShort(t.text||t.s,t.head?130:150);
      const go=document.createElement("span"); go.className="go"; go.textContent=(t.h && t.sec>=0 ? tr("Läs vidare i ")+t.h : tr("Läs vidare"))+" ›";
      [k.textContent&&k, f.textContent&&f, t.head&&hd, p, go].forEach(e=>e&&c.append(e));
      c.addEventListener("click",()=>{ if(t.s) plJump(id); else { $("plWikiSec").hidden=false; $("plWikiSec").scrollIntoView({behavior:"smooth",block:"start"}); } }); tb.appendChild(c); });
    $("plTzSec").hidden=!F.teasers.length;
    $("plWikiSec").hidden=!(w && (box.childElementCount));
    plSources(o,w);
  }
  // toppbilden: svep mellan bilderna direkt, tryck för att se den stor
  function plHeroShow(){
    const x=PL.seq[PL.hi]; if(!x) return; const n=PL.seq.length;
    $("plHeroImg").src=x.big; $("plHeroImg").alt=x.desc||x.title||"";
    const c=$("plCount"); c.textContent=(n>1?(PL.hi+1)+" / "+n:"")+(x.year?(n>1?" · ":"")+x.year:""); c.hidden=!c.textContent;
    const nx=PL.seq[PL.hi+1]; if(nx){ const im=new Image(); im.src=nx.big; }
  }
  function plHeroStep(d){ const n=PL.hi+d; if(n>=0 && n<PL.seq.length){ PL.hi=n; plHeroShow(); } }
  function plCards(o){
    const box=$("plCards"); box.textContent="";
    { const d=o.st && expDeepOf(o.st); if(d){ const card=document.createElement("article"); card.className="more-card deep";
        const k=document.createElement("span"); k.className="kicker"; k.textContent=tr("Berätta mer");
        const p=document.createElement("p"); p.textContent=d.text; card.append(k,p); box.appendChild(card); } }
    if(o.st && T && o.tour===T.id) localOf(o.st).forEach(c=>{
        const card=document.createElement("article"); card.className="more-card local";
        const k=document.createElement("span"); k.className="kicker"; k.textContent=tr("Lokal berättare");
        const h=document.createElement("h4"); h.textContent=c.h;
        const p=document.createElement("p"); p.textContent=c.t;
        const by=document.createElement("p"); by.className="byline"; by.textContent=tr("Berättat av ")+c.by;
        card.append(k,h,p,by); box.appendChild(card); });
    ((o.st&&o.st.more)||[]).forEach(c=>{
      const en=LANG==="en" && c.t_en;
      const card=document.createElement("article"); card.className="more-card";
      const k=document.createElement("span"); k.className="kicker"; k.textContent=(en && {"Visste du?":"Did you know?","Historia":"History","Mat och fika":"Food and fika","Film, musik och kända personer":"Film, music and famous faces","Förr och nu":"Then and now","Arkitektur":"Architecture","Natur":"Nature"}[c.k])||c.k||"";
      const h=document.createElement("h4"); h.textContent=(en?c.h_en:c.h)||"";
      const p=document.createElement("p"); p.textContent=en?c.t_en:c.t;
      card.append(k); if(h.textContent) card.append(h); card.append(p);
      if(c.src && /^https:\/\//.test(c.src)){ const a=document.createElement("a"); a.className="srclink"; a.target="_blank"; a.rel="noopener"; a.href=c.src;
        try{ a.textContent=tr("Läs mer hos ")+new URL(c.src).hostname.replace(/^www\./,"")+" ↗"; }catch(e){} card.append(a); }
      box.appendChild(card);
    });
    $("plCardSec").hidden=!box.childElementCount;
  }
  async function openPlace(o){
    PL.cur=o; const v=$("plView");
    $("plName").textContent=o.name;
    ["plHero","plOldSec","plPicSec","plPicNote","plWikiSec","plFacts","plTzSec"].forEach(id=>$(id).hidden=true);
    $("plIntro").textContent=""; $("plWiki").textContent="";
    plCards(o); plActs(o);
    plRender(o,null);
    $("plStatus").textContent=tr("Hämtar bilder och fakta…");
    if(v.hidden){ v.hidden=false; v.scrollTop=0; document.documentElement.classList.add("pl-open"); try{ history.pushState({pl:1},""); PL.depth=1; }catch(e){ PL.depth=0; } }
    try{ hit("place",o.tour||""); }catch(e){}
    try{
      const res=await plLoad(o); if(PL.cur!==o) return;
      plRender(o,res);
      $("plStatus").textContent = res.wiki||res.imgs.length ? "" : tr("Hittade ingen mer information om platsen.");
      if(o.hlq && PL.qid && document.getElementById(PL.qid)) setTimeout(()=>{ if(PL.cur===o) plJump(PL.qid); },350);
    }catch(e){ if(PL.cur===o) $("plStatus").textContent=tr("Kunde inte hämta mer just nu. Kontrollera uppkopplingen."); }
  }
  function plClose(){ $("plView").hidden=true; plLbHide(); PL.cur=null; document.documentElement.classList.remove("pl-open"); }
  function plLbOpen(i){
    if(i<0 || !PL.imgs[i]) return;
    const first=$("plLb").hidden; PL.lb=i; plLbShow();
    if(first){ $("plLb").hidden=false; try{ history.pushState({pl:2},""); PL.depth=2; }catch(e){} }
  }
  function plLbShow(){
    const im=PL.imgs[PL.lb]; if(!im) return;
    $("plLbImg").src=im.big; $("plLbImg").alt=im.desc||im.title||"";
    $("plLbYear").textContent=im.year ? (im.old?tr("Förr")+" · ":"")+im.year : "";
    $("plLbDesc").textContent=[im.title, im.desc].filter(Boolean).join(" – ");
    const a=$("plLbCredit"); a.textContent=tr("Foto: ")+(im.credit||tr("okänd"))+(im.license?" · "+im.license:"")+(im.page?" ↗":"");
    if(im.page) a.href=im.page; else a.removeAttribute("href");
    $("plLbPrev").hidden=PL.lb<=0; $("plLbNext").hidden=PL.lb>=PL.imgs.length-1;
  }
  function plLbHide(){ $("plLb").hidden=true; $("plLbImg").removeAttribute("src"); }
  function plLbStep(d){ const n=PL.lb+d; if(n>=0 && n<PL.imgs.length){ PL.lb=n; plLbShow(); } }
  function plBack(){ if(PL.depth>0) history.back(); else if(!$("plLb").hidden) plLbHide(); else plClose(); }
