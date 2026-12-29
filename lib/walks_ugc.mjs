// "Spela in en promenad": resenärernas egna promenader, med bilder. Lagras i D1 (binding DB) och bilderna i R2 (binding IMG).
//
//   POST /api/walk                     {title, desc, city, lang, credit, email, consent: true, track: [[lat,lon],…], points: [{name, text, lat, lon, photos}]}
//                                      → {id, uploadToken}. Hamnar i granskningskön (status 'new'). Högst 5 per avsändare och dygn.
//   PUT  /api/walk/photo?id=&p=&n=&t=  kropp: image/jpeg (högst 3 MB). p = punktens index, n = bildens nummer (0–2), t = uploadToken.
//                                      Utan R2 (IMG saknas) svarar den 503 {error:"no_storage"}; appen behåller då bilderna och försöker igen senare.
//                                      Valfritt: points[].added (platsen lades till i efterhand i granskningen), ordered: true (platserna i
//                                      användarens ordning, inte sorterade längs sträckan), spikes (antal GPS-hopp som städats bort ur track),
//                                      segments: [{from, to, mode: "route"|"track", auto}] – delarna mellan vägpunkterna (0 = sträckans start,
//                                      1..n = platserna, n+1 = slutet): "route" = gator och stigar (OSRM), "track" = den inspelade vägen.
//   GET  /api/walk/route?coords=lon,lat;lon,lat;…   gångväg (OSRM foot, routing.openstreetmap.de) genom 2–42 punkter, för appens förhandsvisning
//                                      → {line: [[lat,lon],…], m, legs: [{m, a, b}]} (a–b = index i line för varje del). Cachas; högst 30 nya per minut och avsändare.
//   GET  /api/walk/photo?id=&p=&n=     bilden, bara om promenaden är godkänd eller med admin-nyckel (x-admin-key eller ?key=)
//   GET  /api/admin/walks?status=new   lista (kräver ADMIN_KEY)
//   GET  /api/admin/walk?id=           hela inskicket
//   POST /api/admin/walk               {id, status: 'new'|'approved'|'rejected'}  (avvisad → bilderna raderas ur R2)
//   DELETE /api/admin/walk?id=         raderar inskicket och dess bilder
//   GET  /api/admin/walk/export?id=    färdig promenadfil i formatet för tools/walks/<id>.json (utkast, draft: true)
//
// Inget av det här visas i appen. Godkända promenader blir vanliga promenader via repot.
// Lagringstak: summan av alla bilder hålls i storage_usage (k='img'). En bild som skulle ta summan över STORAGE_CAP
// avvisas med 507 {error:"storage_full"} (appen gör då som vid no_storage). Varje bilds storlek står i walk_photos.
// Tabellerna skapas automatiskt första gången. E-postadressen sparas bara i inskicket och följer inte med i exporten.
import { json, who, clip } from "./ugc.mjs";
import { notify } from "./notify.mjs";

export const STORAGE_CAP = 8 * 1024 ** 3;   // 8 GB, under R2:s gratisnivå (10 GB)

const MAX_TRACK = 20000, MAX_POINTS = 40, MAX_PHOTOS = 3, MAX_PHOTO_BYTES = 3 * 1024 * 1024, MAX_BODY = 2_000_000;
const PER_DAY = 5, UPLOAD_DAYS = 14;
const CITIES = ["Göteborg", "Stockholm", "Annan"];
const CENTERS = [{ city: "Göteborg", lat: 57.7089, lon: 11.9746 }, { city: "Stockholm", lat: 59.3293, lon: 18.0686 }];
const STATUSES = ["new", "approved", "rejected"];
let ready = null;

function init(db) {
  if (!ready) ready = db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS walk_submissions (id TEXT PRIMARY KEY, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      json TEXT NOT NULL, who TEXT, token TEXT NOT NULL, title TEXT, city TEXT, npts INTEGER NOT NULL DEFAULT 0, km REAL NOT NULL DEFAULT 0,
      nphotos INTEGER NOT NULL DEFAULT 0, got TEXT NOT NULL DEFAULT '')`),
    db.prepare(`CREATE INDEX IF NOT EXISTS walk_submissions_status ON walk_submissions(status, created)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS walk_submissions_who ON walk_submissions(who, created)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS walk_photos (sub TEXT NOT NULL, k TEXT NOT NULL, bytes INTEGER NOT NULL, PRIMARY KEY (sub, k))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS storage_usage (k TEXT PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`INSERT OR IGNORE INTO storage_usage (k, bytes) VALUES ('img', 0)`),
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const okLat = (x) => typeof x === "number" && Number.isFinite(x) && x >= -90 && x <= 90;
const okLon = (x) => typeof x === "number" && Number.isFinite(x) && x >= -180 && x <= 180;
function meters(a, b) {
  const R = 6371000, toR = Math.PI / 180, dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const lengthM = (t) => t.reduce((s, p, i) => (i ? s + meters(t[i - 1], p) : 0), 0);
function sameStr(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length || !a.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const isAdmin = (req, url, env) => !!env.ADMIN_KEY && sameStr(req.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.ADMIN_KEY);
const intParam = (url, k, max) => { const v = url.searchParams.get(k); return /^\d{1,3}$/.test(v || "") && +v <= max ? +v : -1; };
const okId = (id) => /^w[0-9a-f]{16}$/.test(id || "");

// Gör om inskickad data till en säker, begränsad form. Returnerar {error} eller {data}.
export function cleanSubmission(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "ogiltig data" };
  const title = clip(b.title, 100);
  if (title.length < 3) return { error: "promenaden behöver en titel" };
  if (b.consent !== true) return { error: "godkänn villkoren" };
  let track = (Array.isArray(b.track) ? b.track : [])
    .filter((p) => Array.isArray(p) && okLat(p[0]) && okLon(p[1])).map((p) => [r6(p[0]), r6(p[1])]);
  if (track.length > MAX_TRACK) {   // gles ut jämnt i stället för att klippa bort slutet
    const k = track.length / MAX_TRACK, out = [];
    for (let i = 0; i < MAX_TRACK - 1; i++) out.push(track[Math.floor(i * k)]);
    out.push(track[track.length - 1]); track = out;
  }
  if (track.length < 2) return { error: "sträckan saknas" };
  const points = (Array.isArray(b.points) ? b.points : []).slice(0, MAX_POINTS)
    .filter((p) => p && typeof p === "object" && okLat(p.lat) && okLon(p.lon))
    .map((p, i) => ({ name: clip(p.name, 80) || `Plats ${i + 1}`, text: clip(p.text, 4000), lat: r6(p.lat), lon: r6(p.lon),
      photos: Math.max(0, Math.min(MAX_PHOTOS, Math.round(Number(p.photos)) || 0)), ...(p.added === true ? { added: true } : {}) }));
  if (!points.length) return { error: "markera minst en plats" };
  // delarna mellan vägpunkterna: bara giltiga, i följd från start till slut; annars utelämnas de (bygget följer då gator hela vägen)
  let segments;
  if (Array.isArray(b.segments) && b.segments.length === points.length + 1) {
    const s = b.segments.map((x, k) => (x && x.from === k && x.to === k + 1 && (x.mode === "route" || x.mode === "track"))
      ? { from: k, to: k + 1, mode: x.mode, auto: x.auto !== false } : null);
    if (s.every(Boolean)) segments = s;
  }
  let city = CITIES.includes(b.city) ? b.city : "";
  if (!city) {   // gissa ur sträckans mitt
    const m = track[track.length >> 1];
    const c = CENTERS.map((c) => ({ ...c, d: meters(m, [c.lat, c.lon]) })).sort((a, z) => a.d - z.d)[0];
    city = c.d < 60000 ? c.city : "Annan";
  }
  let email = clip(b.email, 120);
  if (email && !/^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>"]+$/.test(email)) email = "";
  const secs = Math.max(0, Math.min(86400, Math.round(Number(b.secs)) || 0));
  const spikes = Math.max(0, Math.min(MAX_TRACK, Math.round(Number(b.spikes)) || 0));
  return { data: { title, desc: clip(b.desc, 1500), city, lang: b.lang === "en" ? "en" : "sv", credit: clip(b.credit, 80), email,
    secs, km: Math.round(lengthM(track) / 100) / 10, track, points,
    ...(b.ordered === true ? { ordered: true } : {}), ...(spikes ? { spikes } : {}), ...(segments ? { segments } : {}) } };
}

const usage = async (db) => ((await db.prepare(`SELECT bytes FROM storage_usage WHERE k='img'`).first()) || { bytes: 0 }).bytes;
// Raderar alla bilder till ett inskick ur R2 och drar av deras storlek från summan. Utan R2 görs inget (bilderna finns kvar och räknas).
async function dropPhotos(db, env, id) {
  if (!env.IMG) return { deleted: 0, storage: false };
  const { results } = await db.prepare(`SELECT k, bytes FROM walk_photos WHERE sub=?`).bind(id).all();
  const keys = new Set(results.map((r) => `walks/${id}/${r.k}.jpg`));
  try {   // även sådant som inte står i tabellen (t.ex. om en skrivning till D1 misslyckades)
    let cursor;
    do { const l = await env.IMG.list({ prefix: `walks/${id}/`, cursor }); l.objects.forEach((o) => keys.add(o.key)); cursor = l.truncated ? l.cursor : null; } while (cursor);
  } catch {}
  const list = [...keys];
  for (let i = 0; i < list.length; i += 1000) await env.IMG.delete(list.slice(i, i + 1000));
  const sum = results.reduce((a, r) => a + r.bytes, 0);
  await db.batch([
    db.prepare(`UPDATE storage_usage SET bytes = MAX(0, bytes - ?) WHERE k='img'`).bind(sum),
    db.prepare(`DELETE FROM walk_photos WHERE sub=?`).bind(id),
    db.prepare(`UPDATE walk_submissions SET got='' WHERE id=?`).bind(id),
  ]);
  return { deleted: list.length, storage: true };
}

function slug(s) {
  return String(s).normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "promenad";
}
// Promenadfil i formatet för tools/walks/<id>.json. Punkterna sorteras i den ordning sträckan passerar dem,
// utom när användaren själv har ordnat dem i granskningen (ordered); då behålls ordningen (och segments gäller den).
export function toWalkFile(row, origin) {
  const d = JSON.parse(row.json);
  const got = new Set(String(row.got || "").split(",").filter(Boolean));
  const near = (p) => { let bi = 0, bd = Infinity; d.track.forEach((q, i) => { const m = meters([p.lat, p.lon], q); if (m < bd) { bd = m; bi = i; } }); return bi; };
  const pts = d.ordered ? d.points.map((p, i) => ({ p, i })) : d.points.map((p, i) => ({ p, i, at: near(p) })).sort((a, z) => a.at - z.at || a.i - z.i);
  const prefix = d.city === "Göteborg" ? "goteborg-walk-" : d.city === "Stockholm" ? "stockholm-walk-" : "walk-";
  const teaser = (d.desc.match(/^[^.!?]+[.!?]?/) || [""])[0].trim().slice(0, 160);
  return {
    id: prefix + slug(d.title),
    draft: true,
    city: d.city,
    title: d.title,
    teaser,
    pitch: d.desc,
    themes: [],
    tones: [],
    ghost: false,
    kids: false,
    credit: d.credit ? (d.lang === "en" ? "Told by " : "Berättat av ") + d.credit : "",
    points: pts.map(({ p, i }) => {
      const photos = [];
      for (let n = 0; n < p.photos; n++) if (got.has(`${i}-${n}`)) photos.push({ key: `walks/${row.id}/${i}-${n}.jpg`, url: `${origin}/api/walk/photo?id=${row.id}&p=${i}&n=${n}` });
      return { name: p.name, lat: p.lat, lon: p.lon, story: p.text, ...(photos.length ? { photos } : {}), ...(p.added ? { added: true } : {}) };
    }),
    // inspelad gångväg, städad och kortad i appen (walk_build.py räknar egen väg mellan punkterna, så den här är bara underlag)
    track: d.track,
    // per del mellan vägpunkterna (0 = trackens start, 1..n = points, n+1 = trackens slut): "route" = gator, "track" = följ track
    ...(d.segments ? { segments: d.segments } : {}),
    ugc: { submission: row.id, created: row.created, lang: d.lang, credit: d.credit, km: d.km, minutes: Math.round(d.secs / 60), spikes: d.spikes || 0,
      note: "Inskickad via Spela in en promenad. Granska texterna, lägg till src/story_en och ta bort draft innan bygget." },
  };
}

// ---- gångväg för appens förhandsvisning: proxy till OSRM (foot) med cache och en enkel spärr per avsändare ----
const ROUTE_MAX = 42, ROUTE_PER_MIN = 30, ROUTE_SPAN = 30000;
const routeHits = new Map(), routeMem = new Map();
const ROUTE_CACHE = "public, max-age=86400";
export async function route(req, env = {}) {
  if (req.method !== "GET") return json({ error: "saknas" }, 405);
  const url = new URL(req.url);
  const parts = (url.searchParams.get("coords") || "").split(";");
  if (parts.length < 2 || parts.length > ROUTE_MAX) return json({ error: "2–42 punkter" }, 400);
  const pts = [];
  for (const s of parts) {
    const m = /^\s*(-?\d{1,3}(?:\.\d{1,9})?),(-?\d{1,2}(?:\.\d{1,9})?)\s*$/.exec(s);
    if (!m) return json({ error: "ogiltiga koordinater" }, 400);
    const lon = +m[1], lat = +m[2];
    if (!okLat(lat) || !okLon(lon)) return json({ error: "ogiltiga koordinater" }, 400);
    pts.push([lat, lon]);
  }
  if (pts.some((p) => meters(pts[0], p) > ROUTE_SPAN)) return json({ error: "för långt" }, 400);
  const key = pts.map(([la, lo]) => `${lo.toFixed(5)},${la.toFixed(5)}`).join(";");
  const hit = routeMem.get(key);
  if (hit) return json(hit, 200, { "cache-control": ROUTE_CACHE });
  const cache = typeof caches !== "undefined" && caches.default ? caches.default : null;
  const ckey = new Request("https://hoppa-route.cache/foot/" + key);
  if (cache) {
    const c = await cache.match(ckey).catch(() => null);
    if (c) return new Response(c.body, { headers: { "content-type": "application/json; charset=utf-8", "cache-control": ROUTE_CACHE } });
  }
  // spärr bara för frågor som går vidare till OSRM (i minnet per worker-instans, avsändaren som dygnshash som i lib/ugc.mjs)
  const w = await who(req), now = Date.now();
  let h = routeHits.get(w);
  if (!h || now - h.t > 60000) { if (routeHits.size > 5000) routeHits.clear(); routeHits.set(w, (h = { t: now, n: 0 })); }
  if (++h.n > ROUTE_PER_MIN) return json({ error: "för många frågor" }, 429, { "retry-after": "60" });
  let j;
  try {
    const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 8000);
    const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${key}?overview=full&geometries=geojson`,
      { signal: ctl.signal, headers: { "User-Agent": "hoppa-pa (kollektivtrafikguide)" } });
    clearTimeout(t);
    if (!r.ok) throw new Error("status " + r.status);
    j = await r.json();
  } catch { return json({ error: "gångvägen kunde inte hämtas" }, 502); }
  const rt = j && j.code === "Ok" && j.routes && j.routes[0];
  const coords = rt && rt.geometry && rt.geometry.coordinates;
  if (!Array.isArray(coords) || coords.length < 2) return json({ error: "ingen gångväg" }, 502);
  const line = coords.map(([lo, la]) => [r6(la), r6(lo)]);
  // dela linjen per del (mellan två vägpunkter) efter delarnas längd längs linjen
  const cum = [0]; for (let i = 1; i < line.length; i++) cum.push(cum[i - 1] + meters(line[i - 1], line[i]));
  const legsIn = Array.isArray(rt.legs) ? rt.legs : [];
  const legs = []; let at = 0, s = 0;
  for (let k = 0; k < pts.length - 1; k++) {
    const lm = Number(legsIn[k] && legsIn[k].distance) || 0; s += lm;
    let b = at; while (b < line.length - 1 && Math.abs(cum[b + 1] - s) <= Math.abs(cum[b] - s)) b++;
    if (k === pts.length - 2) b = line.length - 1;
    legs.push({ m: Math.round(lm), a: at, b }); at = b;
  }
  const out = { line, m: Math.round(Number(rt.distance) || cum[cum.length - 1]), legs };
  if (routeMem.size > 300) routeMem.clear();
  routeMem.set(key, out);
  if (cache) await cache.put(ckey, json(out, 200, { "cache-control": ROUTE_CACHE })).catch(() => {});
  return json(out, 200, { "cache-control": ROUTE_CACHE });
}

export async function handle(req, env = {}, ctx = null) {
  const url = new URL(req.url);
  const path = url.pathname, db = env.DB;
  if (path === "/api/walk/route") return route(req, env);
  if (!db) return json({ error: "ingen databas" }, 503);
  await init(db);

  if (path === "/api/walk" && req.method === "POST") {
    if (Number(req.headers.get("content-length") || 0) > MAX_BODY) return json({ error: "för stor" }, 413);
    const raw = await req.text().catch(() => "");
    if (raw.length > MAX_BODY) return json({ error: "för stor" }, 413);
    let b; try { b = JSON.parse(raw); } catch { return json({ error: "ogiltig data" }, 400); }
    const { error, data } = cleanSubmission(b);
    if (error) return json({ error }, 400);
    const w = await who(req), day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM walk_submissions WHERE who=? AND created>=?`).bind(w, day).first();
    if (n >= PER_DAY) return json({ error: "för många promenader i dag" }, 429);
    const id = "w" + hex(8), token = hex(16);
    const nphotos = data.points.reduce((s, p) => s + p.photos, 0);
    await db.prepare(`INSERT INTO walk_submissions (id, created, status, json, who, token, title, city, npts, km, nphotos) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(id, new Date().toISOString(), "new", JSON.stringify(data), w, token, data.title, data.city, data.points.length, data.km, nphotos).run();
    notify(env, ctx, "Hoppa på: ny promenad – " + data.title, ["Promenad: " + data.title + " · " + (data.city || ""), data.points.length + " punkter · " + data.km + " km · " + nphotos + " bilder"]);
    return json({ id, uploadToken: token });
  }

  if (path === "/api/walk/photo" && (req.method === "PUT" || req.method === "GET")) {
    const id = url.searchParams.get("id") || "", p = intParam(url, "p", MAX_POINTS - 1), n = intParam(url, "n", MAX_PHOTOS - 1);
    if (!okId(id) || p < 0 || n < 0) return json({ error: "ogiltig data" }, 400);
    const row = await db.prepare(`SELECT id, created, status, json, token, got FROM walk_submissions WHERE id=?`).bind(id).first();
    if (!row) return json({ error: "saknas" }, 404);
    const key = `walks/${id}/${p}-${n}.jpg`;

    if (req.method === "GET") {
      if (row.status !== "approved" && !isAdmin(req, url, env)) return json({ error: "saknas" }, 404);
      if (!env.IMG) return json({ error: "no_storage" }, 503);
      const obj = await env.IMG.get(key);
      if (!obj) return json({ error: "saknas" }, 404);
      return new Response(obj.body, { headers: { "content-type": "image/jpeg", "x-content-type-options": "nosniff",
        "cache-control": row.status === "approved" ? "public, max-age=31536000, immutable" : "private, max-age=604800" } });
    }

    if (!sameStr(url.searchParams.get("t"), row.token)) return json({ error: "fel nyckel" }, 403);
    if (row.status === "rejected" || Date.now() - Date.parse(row.created) > UPLOAD_DAYS * 864e5) return json({ error: "stängd" }, 410);
    const pts = JSON.parse(row.json).points;
    if (p >= pts.length || n >= pts[p].photos) return json({ error: "ogiltig bild" }, 400);
    if (!env.IMG) return json({ error: "no_storage" }, 503);
    if (Number(req.headers.get("content-length") || 0) > MAX_PHOTO_BYTES) return json({ error: "för stor" }, 413);
    const buf = new Uint8Array(await req.arrayBuffer());
    if (buf.length > MAX_PHOTO_BYTES) return json({ error: "för stor" }, 413);
    if (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8 || buf[2] !== 0xff) return json({ error: "inte en jpeg" }, 415);
    const k = `${p}-${n}`;
    const old = ((await db.prepare(`SELECT bytes FROM walk_photos WHERE sub=? AND k=?`).bind(id, k).first()) || { bytes: 0 }).bytes;
    if ((await usage(db)) - old + buf.length > STORAGE_CAP) return json({ error: "storage_full" }, 507);
    await env.IMG.put(key, buf, { httpMetadata: { contentType: "image/jpeg" } });
    await db.batch([
      db.prepare(`INSERT INTO walk_photos (sub, k, bytes) VALUES (?,?,?) ON CONFLICT(sub, k) DO UPDATE SET bytes=excluded.bytes`).bind(id, k, buf.length),
      db.prepare(`UPDATE storage_usage SET bytes = MAX(0, bytes + ?) WHERE k='img'`).bind(buf.length - old),
      db.prepare(`UPDATE walk_submissions SET got = CASE WHEN instr(','||got||',', ','||?1||',')>0 THEN got WHEN got='' THEN ?1 ELSE got||','||?1 END WHERE id=?2`).bind(k, id),
    ]);
    return json({ ok: true });
  }

  if (path.startsWith("/api/admin/walk")) {
    if (!isAdmin(req, url, env)) return json({ error: "fel nyckel" }, 401);
    if (path === "/api/admin/walks" && req.method === "GET") {
      const status = STATUSES.includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "new";
      const { results } = await db.prepare(`SELECT id, created, status, title, city, npts, km, nphotos, got FROM walk_submissions WHERE status=? ORDER BY created DESC LIMIT 200`).bind(status).all();
      const { results: counts } = await db.prepare(`SELECT status, COUNT(*) n FROM walk_submissions GROUP BY status`).all();
      return json({ items: results, counts, storage: !!env.IMG, usage: { bytes: await usage(db), cap: STORAGE_CAP } });
    }
    const id = url.searchParams.get("id") || "";
    if (path === "/api/admin/walk" && req.method === "GET") {
      if (!okId(id)) return json({ error: "ogiltig data" }, 400);
      const row = await db.prepare(`SELECT id, created, status, json, got FROM walk_submissions WHERE id=?`).bind(id).first();
      if (!row) return json({ error: "saknas" }, 404);
      return json({ id: row.id, created: row.created, status: row.status, got: String(row.got || "").split(",").filter(Boolean), ...JSON.parse(row.json) });
    }
    if (path === "/api/admin/walk" && req.method === "POST") {
      let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
      if (!b || !okId(b.id) || !STATUSES.includes(b.status)) return json({ error: "ogiltig data" }, 400);
      const row = await db.prepare(`SELECT id FROM walk_submissions WHERE id=?`).bind(b.id).first();
      if (!row) return json({ error: "saknas" }, 404);
      await db.prepare(`UPDATE walk_submissions SET status=? WHERE id=?`).bind(b.status, b.id).run();
      const photos = b.status === "rejected" ? await dropPhotos(db, env, b.id) : null;
      return json({ ok: true, ...(photos ? { photos } : {}) });
    }
    if (path === "/api/admin/walk" && req.method === "DELETE") {
      if (!okId(id)) return json({ error: "ogiltig data" }, 400);
      if (!env.IMG && (await db.prepare(`SELECT COUNT(*) n FROM walk_photos WHERE sub=?`).bind(id).first()).n)
        return json({ error: "no_storage" }, 503);   // bilderna kan inte raderas utan R2; låt raden vara kvar så att inget glöms bort
      const photos = await dropPhotos(db, env, id);
      await db.prepare(`DELETE FROM walk_submissions WHERE id=?`).bind(id).run();
      return json({ ok: true, photos });
    }
    if (path === "/api/admin/walk/export" && req.method === "GET") {
      if (!okId(id)) return json({ error: "ogiltig data" }, 400);
      const row = await db.prepare(`SELECT id, created, status, json, got FROM walk_submissions WHERE id=?`).bind(id).first();
      if (!row) return json({ error: "saknas" }, 404);
      const w = toWalkFile(row, url.origin);
      return new Response(JSON.stringify(w, null, 2) + "\n", { headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store",
        "content-disposition": `attachment; filename="${w.id}.json"` } });
    }
  }
  return json({ error: "saknas" }, 404);
}
