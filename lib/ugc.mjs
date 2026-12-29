// Resenärernas bidrag och enkel statistik, lagrat i Cloudflare D1 (binding DB).
//
//   POST /api/feedback   {kind, city, tour, stop, text, contact?, ctx?, audio?: {type, bytes}}  → hamnar i granskningskön ({id, t} om ljud ska laddas upp)
//   PUT  /api/feedback/audio?id=&t=   röstmeddelandet till en felrapport (högst 3 MB, sparas i R2 som fb/<id>)
//   GET  /api/admin/fbaudio?id=        lyssna på det (ADMIN_KEY)
//   GET  /api/ugc?city=Göteborg                                     → godkända tips per hållplats
//   GET  /api/stories?city=Göteborg                                 → godkända berättelser från lokala berättare
//        (POST /api/feedback med kind "lokal": title, text, byline, link?, consent: true)
//   POST /api/hit        {ev, tour?}                                → räknare per dag (inga personuppgifter)
//   POST /api/rate       {tour, dev, stars, tags, heard, frac, secs, mode} → betyg efter (en del av) turen, ett per telefon och tur
//   GET  /api/ratings                                               → {tur: {n, avg, tags}} för alla turer
//   POST /api/listen     {sid, tour, mode, nav, total, played, last, lastN, done, secs, listen, cuts, cutAt, lang, voice, kids}
//                        → ett anonymt utskick per turtillfälle (sid är slumpat per tillfälle), för att se var folk slutar lyssna
//   POST /api/hl        {day, city, dev, name, res, secs}          → resultat i Headlines dagens tidslinje (ett per telefon, stad och dag; namnet kan ändras)
//   GET  /api/hl?day=&city=&dev=                                    → dagens topplista {n, top: [{name, score, secs}], me}
//   GET/POST /api/admin  (kräver hemligheten ADMIN_KEY)             → granska bidrag, se statistik
//
// Tabellerna skapas automatiskt första gången. Utan DB svarar API:t 503 och appen döljer funktionerna.

// Felrapportens sammanhang (vad som spelades, ungefärlig position, läge). Bara kända fält och rimliga värden sparas.
const num = (x, lo, hi) => (typeof x === "number" && isFinite(x) && x >= lo && x <= hi ? x : undefined);
const str = (x, n) => (typeof x === "string" ? x.slice(0, n) : undefined);
function cleanCtx(c) {
  if (!c || typeof c !== "object") return null;
  const o = {
    v: str(c.v, 20), view: str(c.view, 10), mode: str(c.mode, 10), lang: str(c.lang, 4), seat: str(c.seat, 10),
    compass: typeof c.compass === "boolean" ? c.compass : undefined, s: num(c.s, 0, 2e6),
    lat: num(c.lat, -90, 90), lon: num(c.lon, -180, 180), acc: num(c.acc, 0, 1e5), head: num(c.head, 0, 360),
    kmh: num(c.kmh, 0, 500), fixAgo: num(c.fixAgo, 0, 1e6),
  };
  if (o.lat !== undefined) o.lat = Math.round(o.lat * 1000) / 1000;
  if (o.lon !== undefined) o.lon = Math.round(o.lon * 1000) / 1000;
  if (Array.isArray(c.recent)) o.recent = c.recent.slice(0, 3).filter((r) => r && typeof r === "object").map((r) => ({
    k: str(r.k, 10), id: str(r.id, 40), title: str(r.title, 120), text: str(r.text, 300), ago: num(r.ago, 0, 1e7),
  }));
  const j = JSON.stringify(o);
  return j === "{}" ? null : j.slice(0, 3000);
}

import { notify, ctxLines } from "./notify.mjs";
const AUDIO_TYPES = ["audio/mp4", "audio/webm", "audio/ogg", "audio/aac", "audio/x-m4a", "audio/mpeg"];
const MAX_FB_AUDIO = 3 * 1024 * 1024;   // två minuter röst ryms med god marginal
const KINDS = ["fel", "tips", "berattelse", "bild", "annat", "lokal", "kuriosa"];
const EVENTS = ["open", "start", "gps", "finish", "offline", "share", "more", "alight", "lang_en", "kids", "theme", "train",
  "voice_listen", "voice_read", "voice_on", "voice_off", "audio_done", "audio_cut", "listen_again", "search", "walk", "rate", "suggest", "first", "postcard", "place", "headlines", "headlines_more", "headlines_done"];
const TONES = ["rolig", "personlig", "upplysande", "mystisk", "laskig", "barnvanlig"];
let ready = null;

export const json = (data, status = 200, extra = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extra } });

async function init(db) {
  if (!ready) ready = db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS feedback (id INTEGER PRIMARY KEY AUTOINCREMENT, created TEXT NOT NULL,
      kind TEXT NOT NULL, city TEXT, tour TEXT, stop TEXT, text TEXT NOT NULL, contact TEXT, status TEXT NOT NULL DEFAULT 'ny',
      reply TEXT, who TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS feedback_status ON feedback(status, kind, city)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hits (day TEXT NOT NULL, ev TEXT NOT NULL, tour TEXT NOT NULL DEFAULT '', n INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, ev, tour))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS ratings (tour TEXT NOT NULL, dev TEXT NOT NULL, created TEXT NOT NULL, stars INTEGER NOT NULL,
      tags TEXT NOT NULL DEFAULT '', heard INTEGER NOT NULL DEFAULT 0, frac REAL NOT NULL DEFAULT 0, secs INTEGER NOT NULL DEFAULT 0, w REAL NOT NULL DEFAULT 1, who TEXT,
      PRIMARY KEY (tour, dev))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS listens (id INTEGER PRIMARY KEY AUTOINCREMENT, sid TEXT NOT NULL UNIQUE, day TEXT NOT NULL,
      tour TEXT NOT NULL, mode TEXT NOT NULL DEFAULT '', nav TEXT NOT NULL DEFAULT '', total INTEGER NOT NULL, played INTEGER NOT NULL,
      last INTEGER NOT NULL DEFAULT -1, last_n INTEGER NOT NULL DEFAULT 0, done INTEGER NOT NULL DEFAULT 0, secs INTEGER NOT NULL DEFAULT 0,
      listen INTEGER NOT NULL DEFAULT 0, cuts INTEGER NOT NULL DEFAULT 0, cut_at TEXT NOT NULL DEFAULT '', lang TEXT NOT NULL DEFAULT 'sv',
      voice TEXT NOT NULL DEFAULT '', kids INTEGER NOT NULL DEFAULT 0, who TEXT)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS listens_day ON listens(day, tour)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS hl_scores (day TEXT NOT NULL, city TEXT NOT NULL, dev TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
      score INTEGER NOT NULL, secs INTEGER NOT NULL, res TEXT NOT NULL, created TEXT NOT NULL, who TEXT, hidden INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (day, city, dev))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS hl_scores_rank ON hl_scores(day, city, score, secs)`),
    // tumme upp/ner på enskilda berättelser i Utforska fritt (place = namn@lat,lon; en röst per enhet och plats)
    db.prepare(`CREATE TABLE IF NOT EXISTS story_votes (place TEXT NOT NULL, dev TEXT NOT NULL, city TEXT NOT NULL DEFAULT '', tour TEXT NOT NULL DEFAULT '',
      vote INTEGER NOT NULL, reason TEXT NOT NULL DEFAULT '', created TEXT NOT NULL, who TEXT, PRIMARY KEY (place, dev))`),
  ]).then(async () => {
    // fält för lokala berättare (tillkom senare): lägg till dem i en befintlig tabell
    const { results } = await db.prepare(`PRAGMA table_info(feedback)`).all();
    const have = new Set(results.map((r) => r.name));
    for (const col of ["title", "byline", "link", "lang", "ctx", "atype", "atoken", "abytes"]) if (!have.has(col)) await db.prepare(`ALTER TABLE feedback ADD COLUMN ${col} TEXT`).run();
  }).catch((e) => { ready = null; throw e; });
  return ready;
}

// grov spamspärr: högst 20 bidrag per avsändare och dygn (avsändaren lagras bara som en hash med dygnets datum)
export async function who(req) {
  const ip = req.headers.get("cf-connecting-ip") || "";
  const day = new Date().toISOString().slice(0, 10);
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(day + "|" + ip));
  return [...new Uint8Array(buf)].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Lyssning per tur: tillfällen, andel fullföljda, median andel spelade berättelser,
// var de som inte fullföljde slutade (sista berättelsens hållplatsindex) och var klipp avbröts.
export async function listenStats(db, since) {
  const { results } = await db.prepare(`SELECT tour, total, played, last, done, secs, listen, cut_at, voice FROM listens WHERE day>=? ORDER BY id DESC LIMIT 20000`).bind(since).all();
  const per = new Map();
  for (const r of results) {
    let p = per.get(r.tour);
    if (!p) per.set(r.tour, p = { tour: r.tour, n: 0, done: 0, read: 0, shares: [], listen: 0, stops: {}, cuts: {} });
    p.n++; if (r.done) p.done++; if (r.voice === "read") p.read++;
    p.shares.push(r.total ? r.played / r.total : 0); p.listen += r.listen || 0;
    if (!r.done && r.last >= 0) p.stops[r.last] = (p.stops[r.last] || 0) + 1;
    for (const c of String(r.cut_at || "").split(",")) if (c !== "") p.cuts[c] = (p.cuts[c] || 0) + 1;
  }
  const median = (a) => { if (!a.length) return 0; const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
  const top = (o) => Object.entries(o).map(([i, n]) => ({ i: Number(i), n })).sort((a, b) => b.n - a.n).slice(0, 5);
  return [...per.values()].sort((a, b) => b.n - a.n).slice(0, 50).map((p) => ({
    tour: p.tour, n: p.n, done: p.done, read: p.read, med: Math.round(median(p.shares) * 100) / 100,
    listenMin: Math.round(p.listen / 60), drop: top(p.stops), cuts: top(p.cuts),
  }));
}
const HL_CITIES = ["Göteborg", "Stockholm"];
// dagen räknas i telefonens tid – godta i dag och i går/i morgon (UTC) så att midnatt i Sverige fungerar
function hlDayOk(day) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const t = Date.parse(day + "T12:00:00Z"); return Number.isFinite(t) && Math.abs(t - Date.now()) < 36 * 3600e3;
}
// visningsnamn: 2–16 tecken, bokstäver/siffror/mellanslag/bindestreck; tomt blir anonymt; några grova ord stoppas
const HL_BAD = /(neger|nigg|hora|fitta|kuk|knull|hitler|nazi|bög|fuck|cunt|whore|rape|våldt)/i;
function hlName(s) {
  const n = clip(s, 40).replace(/[^\p{L}\p{N} .\-_']/gu, "").replace(/\s+/g, " ").trim().slice(0, 16);
  if (!n) return "";
  if (n.length < 2 || HL_BAD.test(n.replace(/[\s._\-']/g, ""))) return null;
  return n;
}
async function hlBoard(db, day, city, dev) {
  const { results: top } = await db.prepare(`SELECT name, score, secs, dev FROM hl_scores WHERE day=? AND city=? AND hidden=0 ORDER BY score DESC, secs ASC, created ASC LIMIT 20`).bind(day, city).all();
  const { n } = await db.prepare(`SELECT COUNT(*) n FROM hl_scores WHERE day=? AND city=? AND hidden=0`).bind(day, city).first();
  let me = null;
  if (dev) {
    const r = await db.prepare(`SELECT name, score, secs, created FROM hl_scores WHERE day=? AND city=? AND dev=?`).bind(day, city, dev).first();
    if (r) {
      const { k } = await db.prepare(`SELECT COUNT(*) k FROM hl_scores WHERE day=? AND city=? AND hidden=0 AND (score>? OR (score=? AND (secs<? OR (secs=? AND created<?))))`)
        .bind(day, city, r.score, r.score, r.secs, r.secs, r.created).first();
      me = { rank: k + 1, name: r.name, score: r.score, secs: r.secs };
    }
  }
  return { n, top: top.map((r) => ({ name: r.name, score: r.score, secs: r.secs, me: !!dev && r.dev === dev })), me };
}
const VOTE_WHY = ["fel_plats", "fel_fakta", "for_kort", "trakig", "konstig_text"];
export const clip = (s, n) => String(s ?? "").replace(/[\u0000-\u0008\u000b-\u001f]/g, "").trim().slice(0, n);

export async function handle(req, env = {}, ctx = null) {
  const url = new URL(req.url);
  const db = env.DB;
  if (!db) return json({ error: "ingen databas" }, 503);
  await init(db);
  const path = url.pathname;

  if (path === "/api/feedback" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
    if (!b || typeof b !== "object") return json({ error: "ogiltig data" }, 400);
    const kind = KINDS.includes(b.kind) ? b.kind : "annat";
    const text = clip(b.text, 2000);
    if (text.length < 3) return json({ error: "skriv lite mer" }, 400);
    let title = "", byline = "", link = "";
    if (kind === "lokal") {
      title = clip(b.title, 80); byline = clip(b.byline, 80); link = clip(b.link, 200);
      if (text.length < 80) return json({ error: "berättelsen behöver vara minst 80 tecken" }, 400);
      if (title.length < 3 || byline.length < 2) return json({ error: "rubrik och namn behövs" }, 400);
      if (b.consent !== true) return json({ error: "godkänn villkoren" }, 400);
      if (link && !/^https:\/\/[^\s<>"]+$/.test(link)) return json({ error: "länken ska börja med https://" }, 400);
    }
    const fctx = kind === "lokal" ? null : cleanCtx(b.ctx);
    const w = await who(req);
    const day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM feedback WHERE who=? AND created>=?`).bind(w, day).first();
    if (n >= 20) return json({ error: "för många bidrag i dag" }, 429);
    // röstmeddelande till felrapporten: laddas upp i ett andra steg med en engångsnyckel
    const au = kind === "fel" && b.audio && typeof b.audio === "object" && AUDIO_TYPES.includes(String(b.audio.type || "").split(";")[0])
      && Number(b.audio.bytes) > 0 && Number(b.audio.bytes) <= MAX_FB_AUDIO && env.IMG ? String(b.audio.type).split(";")[0] : null;
    const atoken = au ? [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("") : null;
    const ins = await db.prepare(`INSERT INTO feedback (created, kind, city, tour, stop, text, contact, who, title, byline, link, lang, ctx, atype, atoken) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(new Date().toISOString(), kind, clip(b.city, 40), clip(b.tour, 80), clip(b.stop, 80), text, clip(b.contact, 120), w,
        title || null, byline || null, link || null, b.lang === "en" ? "en" : "sv", fctx, au, atoken).run();
    const KN = { fel: "Felrapport", tips: "Tips", lokal: "Berättelse med namn", berattelse: "Något att berätta", kuriosa: "Kuriosa", bild: "Bildförslag", annat: "Annat" };
    notify(env, ctx, "Hoppa på: " + (KN[kind] || kind) + (b.stop ? " – " + clip(b.stop, 80) : b.city ? " – " + clip(b.city, 40) : ""), [
      (KN[kind] || kind) + " · " + [clip(b.city, 40), clip(b.stop, 80), clip(b.tour, 80)].filter(Boolean).join(" · "),
      "", (title ? title + "\n" : "") + text + (au ? "\n(+ röstmeddelande, lyssna i granskningen)" : ""),
      ...(b.contact ? ["", "Kontakt: " + clip(b.contact, 120)] : []), "", ...ctxLines(fctx)]);
    if (au) return json({ ok: true, id: ins.meta.last_row_id, t: atoken });
    return json({ ok: true });
  }

  if (path === "/api/feedback/audio" && req.method === "PUT") {
    const id = Number(url.searchParams.get("id")), t = clip(url.searchParams.get("t"), 64);
    if (!Number.isInteger(id) || !t || !env.IMG) return json({ error: "ogiltig data" }, 400);
    const row = await db.prepare(`SELECT atype, atoken, abytes FROM feedback WHERE id=?`).bind(id).first();
    if (!row || !row.atoken || row.atoken !== t || row.abytes) return json({ error: "fel nyckel" }, 403);
    const buf = await req.arrayBuffer();
    if (!buf.byteLength || buf.byteLength > MAX_FB_AUDIO) return json({ error: "för stor" }, 413);
    await env.IMG.put("fb/" + id, buf, { httpMetadata: { contentType: row.atype } });
    await db.prepare(`UPDATE feedback SET abytes=?, atoken=NULL WHERE id=?`).bind(buf.byteLength, id).run();
    return json({ ok: true });
  }

  if (path === "/api/admin/fbaudio" && req.method === "GET") {
    const key = req.headers.get("x-admin-key") || "";
    if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) return json({ error: "fel nyckel" }, 401);
    const id = Number(url.searchParams.get("id"));
    const obj = Number.isInteger(id) && env.IMG ? await env.IMG.get("fb/" + id) : null;
    if (!obj) return json({ error: "saknas" }, 404);
    return new Response(obj.body, { headers: { "content-type": obj.httpMetadata?.contentType || "audio/webm", "cache-control": "no-store" } });
  }

  if (path === "/api/ugc" && req.method === "GET") {
    const city = clip(url.searchParams.get("city"), 40);
    const { results } = await db.prepare(`SELECT stop, text, reply FROM feedback WHERE status='ok' AND kind='tips' AND city=? ORDER BY id DESC LIMIT 2000`).bind(city).all();
    const out = Object.create(null);   // hållplatsnamn som "constructor" får inte krocka med Object
    for (const r of results) (out[r.stop] = out[r.stop] || []).push(r.reply || r.text);
    return json(out, 200, { "cache-control": "public, max-age=300" });
  }

  if (path === "/api/stories" && req.method === "GET") {
    const city = clip(url.searchParams.get("city"), 40);
    const { results } = await db.prepare(`SELECT id, stop, title, text, reply, byline, link, lang FROM feedback WHERE status='ok' AND kind='lokal' AND city=? ORDER BY id DESC LIMIT 1000`).bind(city).all();
    const out = Object.create(null);
    for (const r of results) (out[r.stop] = out[r.stop] || []).push({ id: r.id, h: r.title || "", t: r.reply || r.text, by: r.byline || "", u: r.link || "", lang: r.lang || "sv" });
    return json(out, 200, { "cache-control": "public, max-age=300" });
  }

  if (path === "/api/rate" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
    if (!b || typeof b !== "object") return json({ error: "ogiltig data" }, 400);
    const tour = clip(b.tour, 80).replace(/[^a-z0-9-]/g, ""), dev = clip(b.dev, 40).replace(/[^a-z0-9]/g, "");
    const stars = Math.round(Number(b.stars)), heard = Math.max(0, Math.round(Number(b.heard) || 0));
    const frac = Math.max(0, Math.min(1, Number(b.frac) || 0)), secs = Math.max(0, Math.round(Number(b.secs) || 0));
    const walk = b.mode === "walk";
    if (!tour || dev.length < 8 || !(stars >= 1 && stars <= 5)) return json({ error: "ogiltig data" }, 400);
    // man ska ha upplevt en del av turen: minst 3 berättelser, och till fots minst en fjärdedel; orimligt snabbt räknas inte
    if (heard < 3 || (walk && frac < 0.25) || secs < (walk ? 300 : 120)) return json({ error: "för lite av turen" }, 400);
    const w = await who(req), day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM ratings WHERE who=? AND created>=?`).bind(w, day).first();
    if (n >= 40) return json({ error: "för många betyg i dag" }, 429);
    const tags = (Array.isArray(b.tags) ? b.tags : []).map((t) => String(t)).filter((t) => TONES.includes(t)).slice(0, 4).join(",");
    const weight = frac >= 0.5 || (!walk && heard >= 3) ? 1 : 0.5;
    await db.prepare(`INSERT INTO ratings (tour, dev, created, stars, tags, heard, frac, secs, w, who) VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(tour, dev) DO UPDATE SET created=excluded.created, stars=excluded.stars, tags=excluded.tags, heard=excluded.heard,
      frac=excluded.frac, secs=excluded.secs, w=excluded.w, who=excluded.who`)
      .bind(tour, dev, new Date().toISOString(), stars, tags, heard, frac, secs, weight, w).run();
    return json({ ok: true });
  }

  if (path === "/api/ratings" && req.method === "GET") {
    const { results } = await db.prepare(`SELECT tour, COUNT(*) n, SUM(stars*w)/SUM(w) avg, GROUP_CONCAT(tags) tags FROM ratings GROUP BY tour`).all();
    const out = Object.create(null);
    for (const r of results) {
      const tags = {}; for (const t of String(r.tags || "").split(",")) if (t) tags[t] = (tags[t] || 0) + 1;
      out[r.tour] = { n: r.n, avg: Math.round(r.avg * 100) / 100, tags };
    }
    return json(out, 200, { "cache-control": "public, max-age=300" });
  }

  if (path === "/api/hit" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ ok: false }, 400); }
    if (!b || typeof b !== "object") return json({ ok: false }, 400);
    if (!EVENTS.includes(b.ev)) return json({ ok: false }, 400);
    const tour = clip(b.tour, 80).replace(/[^a-z0-9-]/g, "");
    await db.prepare(`INSERT INTO hits (day, ev, tour, n) VALUES (?,?,?,1) ON CONFLICT(day, ev, tour) DO UPDATE SET n=n+1`)
      .bind(new Date().toISOString().slice(0, 10), b.ev, tour).run();
    return json({ ok: true });
  }

  if (path === "/api/listen" && req.method === "POST") {
    // skickas med sendBeacon (text/plain), därför läses kroppen som text
    const raw = await req.text().catch(() => "");
    if (raw.length > 4000) return json({ ok: false }, 413);
    let b; try { b = JSON.parse(raw); } catch { return json({ ok: false }, 400); }
    if (!b || typeof b !== "object" || Array.isArray(b)) return json({ ok: false }, 400);
    const int = (v, max) => Math.max(0, Math.min(max, Math.round(Number(v)) || 0));
    const tour = clip(b.tour, 80).replace(/[^a-z0-9-]/g, ""), sid = clip(b.sid, 40).replace(/[^a-z0-9]/g, "");
    const total = int(b.total, 500), played = Math.min(total, int(b.played, 500));
    const last = Number.isInteger(b.last) && b.last >= 0 && b.last < 5000 ? b.last : -1;
    const cutAt = [...new Set((Array.isArray(b.cutAt) ? b.cutAt : []).filter((x) => Number.isInteger(x) && x >= 0 && x < 5000))].slice(0, 20);
    const secs = int(b.secs, 86400), listen = Math.min(secs + 60, int(b.listen, 86400));
    if (!tour || sid.length < 8 || !total) return json({ ok: false }, 400);
    const w = await who(req), day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM listens WHERE who=? AND day=?`).bind(w, day).first();
    if (n >= 200) return json({ ok: false }, 429);
    await db.prepare(`INSERT OR IGNORE INTO listens (sid, day, tour, mode, nav, total, played, last, last_n, done, secs, listen, cuts, cut_at, lang, voice, kids, who)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(sid, day, tour, ["tram", "bus", "boat", "train", "flyg", "walk"].includes(b.mode) ? b.mode : "", b.nav === "gps" ? "gps" : "sim",
        total, played, last, Math.min(total, int(b.lastN, 500)), b.done ? 1 : 0, secs, listen, Math.max(cutAt.length, int(b.cuts, 50)),
        cutAt.join(","), b.lang === "en" ? "en" : "sv", b.voice === "read" ? "read" : "listen", b.kids ? 1 : 0, w).run();
    return json({ ok: true });
  }

  // Headlines – dagens tidslinje: ett resultat per telefon, stad och dag. Första inskickade resultatet gäller; namnet får ändras.
  if (path === "/api/hl" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
    if (!b || typeof b !== "object") return json({ error: "ogiltig data" }, 400);
    const city = HL_CITIES.includes(b.city) ? b.city : "", dev = clip(b.dev, 40).replace(/[^a-z0-9]/g, ""), day = clip(b.day, 10);
    const res = Array.isArray(b.res) ? b.res.slice(0, 20).map((x) => x === true) : [];
    const secs = Math.round(Number(b.secs) || 0), name = hlName(b.name);
    if (!city || dev.length < 8 || !hlDayOk(day) || res.length !== 10) return json({ error: "ogiltig data" }, 400);
    if (name === null) return json({ error: "välj ett annat namn" }, 400);
    const score = res.filter(Boolean).length, w = await who(req);
    const old = await db.prepare(`SELECT score FROM hl_scores WHERE day=? AND city=? AND dev=?`).bind(day, city, dev).first();
    if (old) {
      await db.prepare(`UPDATE hl_scores SET name=? WHERE day=? AND city=? AND dev=?`).bind(name, day, city, dev).run();
    } else {
      const { n } = await db.prepare(`SELECT COUNT(*) n FROM hl_scores WHERE day=? AND who=?`).bind(day, w).first();
      if (n >= 30) return json({ error: "för många resultat i dag" }, 429);
      await db.prepare(`INSERT INTO hl_scores (day, city, dev, name, score, secs, res, created, who) VALUES (?,?,?,?,?,?,?,?,?)`)
        .bind(day, city, dev, name, score, Math.max(1, Math.min(secs, 36000)), res.map((x) => (x ? 1 : 0)).join(""), new Date().toISOString(), w).run();
    }
    return json(await hlBoard(db, day, city, dev));
  }
  if (path === "/api/vote" && req.method === "POST") {
    let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
    if (!b || typeof b !== "object") return json({ error: "ogiltig data" }, 400);
    const place = clip(b.place, 140), dev = clip(b.dev, 40).replace(/[^a-z0-9]/g, ""), vote = Math.round(Number(b.vote));
    const city = ["Göteborg", "Stockholm"].includes(b.city) ? b.city : "", tour = clip(b.tour, 80).replace(/[^a-z0-9-]/g, "");
    const reason = VOTE_WHY.includes(b.reason) ? b.reason : "";
    if (!place || dev.length < 8 || ![1, -1, 0].includes(vote)) return json({ error: "ogiltig data" }, 400);
    if (vote === 0) { await db.prepare(`DELETE FROM story_votes WHERE place=? AND dev=?`).bind(place, dev).run(); return json({ ok: true }); }
    const w = await who(req), day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM story_votes WHERE who=? AND created>=?`).bind(w, day).first();
    if (n >= 200) return json({ error: "för många röster i dag" }, 429);
    await db.prepare(`INSERT INTO story_votes (place, dev, city, tour, vote, reason, created, who) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(place, dev) DO UPDATE SET vote=excluded.vote, reason=excluded.reason, created=excluded.created, who=excluded.who, tour=excluded.tour`)
      .bind(place, dev, city, tour, vote, reason, new Date().toISOString(), w).run();
    return json({ ok: true });
  }

  if (path === "/api/hl" && req.method === "GET") {
    const city = HL_CITIES.includes(url.searchParams.get("city")) ? url.searchParams.get("city") : "", day = clip(url.searchParams.get("day"), 10);
    if (!city || !hlDayOk(day)) return json({ error: "ogiltig data" }, 400);
    return json(await hlBoard(db, day, city, clip(url.searchParams.get("dev"), 40).replace(/[^a-z0-9]/g, "")));
  }

  if (path === "/api/admin") {
    const key = req.headers.get("x-admin-key") || "";
    if (!env.ADMIN_KEY || key !== env.ADMIN_KEY) return json({ error: "fel nyckel" }, 401);
    if (req.method === "GET") {
      const status = clip(url.searchParams.get("status") || "ny", 10);
      const { results: items } = await db.prepare(`SELECT id, created, kind, city, tour, stop, text, contact, status, reply, title, byline, link, lang, ctx, abytes FROM feedback WHERE status=? ORDER BY id DESC LIMIT 300`).bind(status).all();
      const days = Math.min(90, Number(url.searchParams.get("days")) || 30);
      const since = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
      const { results: byEv } = await db.prepare(`SELECT ev, SUM(n) n FROM hits WHERE day>=? GROUP BY ev ORDER BY n DESC`).bind(since).all();
      const { results: byDay } = await db.prepare(`SELECT day, SUM(n) n FROM hits WHERE day>=? AND ev='open' GROUP BY day ORDER BY day`).bind(since).all();
      const { results: topTours } = await db.prepare(`SELECT tour, SUM(n) n FROM hits WHERE day>=? AND ev='open' AND tour<>'' GROUP BY tour ORDER BY n DESC LIMIT 25`).bind(since).all();
      const { results: counts } = await db.prepare(`SELECT status, COUNT(*) n FROM feedback GROUP BY status`).all();
      const { results: votes } = await db.prepare(`SELECT place, city, tour, SUM(vote=1) up, SUM(vote=-1) down, GROUP_CONCAT(CASE WHEN vote=-1 THEN reason END) why
        FROM story_votes GROUP BY place ORDER BY down DESC, up ASC LIMIT 60`).all();
      return json({ items, stats: { byEv, byDay, topTours }, counts, listen: await listenStats(db, since), votes });
    }
    if (req.method === "POST") {
      let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
      if (!b || typeof b !== "object") return json({ error: "ogiltig data" }, 400);
      const status = ["ok", "nej", "klar", "ny"].includes(b.status) ? b.status : null;
      if (!status || !Number.isInteger(b.id)) return json({ error: "ogiltig data" }, 400);
      await db.prepare(`UPDATE feedback SET status=?, reply=COALESCE(?, reply), title=COALESCE(?, title), byline=COALESCE(?, byline) WHERE id=?`)
        .bind(status, b.reply ? clip(b.reply, 2000) : null, b.title ? clip(b.title, 80) : null, b.byline ? clip(b.byline, 80) : null, b.id).run();
      if (status === "nej" && env.IMG) { try { await env.IMG.delete("fb/" + b.id); } catch {} }
      return json({ ok: true });
    }
  }
  return json({ error: "saknas" }, 404);
}
