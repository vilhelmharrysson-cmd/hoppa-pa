// "Din berättelse": egna berättelser knutna till en plats, med röst, foto, film och/eller text. Lagras i D1 (DB) och media i R2 (IMG).
// Inget konto: den som skickar får en nyckel (t) som telefonen sparar, och den behövs för uppladdning och för att ta bort berättelsen.
// Allt granskas innan det visas (status 'new' → 'approved' / 'rejected').
//
//   POST /api/ps                     {lat, lon, city?, title, year?, sig?, text?, lang, consent: true,
//                                     photo?: true, audio?: {type, bytes}, video?: {type, bytes, secs}} → {id, t}
//   PUT  /api/ps/photo?id=&t=        kropp: image/jpeg, högst 3 MB
//   PUT  /api/ps/audio?id=&t=        kropp: ljud (webm/ogg/mp4/m4a), högst 25 MB
//   POST /api/ps/video/start?id=&t=  → {upload, size}. Filmen laddas upp i delar om exakt PART byte (sista delen får vara mindre).
//   PUT  /api/ps/video/part?id=&t=&upload=&n=   kropp: del n (1…) → {n, etag}
//   POST /api/ps/video/done?id=&t=&upload=      {parts: [{n, etag}]} → {ok, bytes}
//   GET  /api/ps?city=               godkända berättelser {items: [{id, lat, lon, h, y, by, t, lang, ph, au, vi, secs}]}
//   GET  /api/ps/media?id=&k=photo|audio|video  mediet (godkänd eller med admin-nyckel). Stöder Range, som video kräver i Safari.
//   GET  /api/ps/mine?id=&t=         den egna berättelsens status
//   DELETE /api/ps?id=&t=            den som skickade tar bort sin berättelse och dess media
//   POST /api/ps/react               {id, dev, kind: l|h|g1|g2|g3, on?} – lyssning, hjärta eller hälsning från en lyssnare (en per telefon och sort)
//   GET  /api/ps/mine svarar också {listens, hearts, greets: {g1, g2, g3}} så att den som berättat ser att någon lyssnat
//   GET  /api/admin/ps?status=new    granskningslista (ADMIN_KEY)
//   POST /api/admin/ps               {id, status, text?} – avvisad → media raderas
//   DELETE /api/admin/ps?id=
//
// Lagringstak för media: storage_usage k='ps' (eget tak, PS_CAP_GB i miljön, annars 40 GB).
import { json, who, clip } from "./ugc.mjs";
import { notify } from "./notify.mjs";

export const PART = 8 * 1024 * 1024;     // R2 kräver lika stora delar (utom den sista) och minst 5 MB
const MAX_PHOTO = 3 * 1024 * 1024, MAX_AUDIO = 25 * 1024 * 1024, MAX_VIDEO = 320 * 1024 * 1024, MAX_SECS = 330;
const PER_DAY = 10, UPLOAD_DAYS = 14, MAX_BODY = 40000, REACT_PER_DAY = 600;
const KINDS = ["l", "h", "g1", "g2", "g3"];
const STATUSES = ["new", "approved", "rejected"];
const CENTERS = [{ city: "Göteborg", lat: 57.7089, lon: 11.9746 }, { city: "Stockholm", lat: 59.3293, lon: 18.0686 }];
const cap = (env) => (Number(env.PS_CAP_GB) > 0 ? Number(env.PS_CAP_GB) : 40) * 1024 ** 3;
let ready = null;

function init(db) {
  if (!ready) ready = db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS place_stories (id TEXT PRIMARY KEY, created TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'new',
      who TEXT, token TEXT NOT NULL, city TEXT, lat REAL NOT NULL, lon REAL NOT NULL, title TEXT NOT NULL, year TEXT, sig TEXT, text TEXT,
      lang TEXT, want TEXT NOT NULL DEFAULT '', got TEXT NOT NULL DEFAULT '', atype TEXT, vtype TEXT, vsecs INTEGER NOT NULL DEFAULT 0,
      vbytes INTEGER NOT NULL DEFAULT 0, vupload TEXT, bytes INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS place_stories_status ON place_stories(status, city, created)`),
    db.prepare(`CREATE INDEX IF NOT EXISTS place_stories_who ON place_stories(who, created)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS storage_usage (k TEXT PRIMARY KEY, bytes INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`INSERT OR IGNORE INTO storage_usage (k, bytes) VALUES ('ps', 0)`),
    // lyssnarnas reaktioner: en rad per berättelse, telefon (slumpat id, inget konto) och sort
    db.prepare(`CREATE TABLE IF NOT EXISTS ps_react (story TEXT NOT NULL, dev TEXT NOT NULL, kind TEXT NOT NULL, at TEXT NOT NULL, who TEXT, PRIMARY KEY (story, dev, kind))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS ps_react_who ON ps_react(who, at)`),
  ]).catch((e) => { ready = null; throw e; });
  return ready;
}

const hex = (n) => [...crypto.getRandomValues(new Uint8Array(n))].map((b) => b.toString(16).padStart(2, "0")).join("");
const r6 = (x) => Math.round(x * 1e6) / 1e6;
const okId = (id) => /^p[0-9a-f]{16}$/.test(id || "");
function sameStr(a, b) {
  a = String(a || ""); b = String(b || "");
  if (a.length !== b.length || !a.length) return false;
  let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
const isAdmin = (req, url, env) => !!env.ADMIN_KEY && sameStr(req.headers.get("x-admin-key") || url.searchParams.get("key") || "", env.ADMIN_KEY);
function meters(a, b) {
  const R = 6371000, toR = Math.PI / 180, dLat = (b[0] - a[0]) * toR, dLon = (b[1] - a[1]) * toR;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * toR) * Math.cos(b[0] * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const AUDIO = /^audio\/(webm|ogg|mp4|mpeg|aac|x-m4a|m4a|wav)/, VIDEO = /^video\/(mp4|webm|quicktime|x-m4v)/;
const ext = (k, type) => k === "photo" ? "jpg" : /webm/.test(type) ? "webm" : /ogg/.test(type) ? "ogg" : /quicktime/.test(type) ? "mov" : /mpeg/.test(type) ? "mp3" : /wav/.test(type) ? "wav" : "mp4";
const keyOf = (row, k) => `ps/${row.id}/${k}.${ext(k, k === "audio" ? row.atype : k === "video" ? row.vtype : "")}`;
const has = (list, k) => String(list || "").split(",").includes(k);
const addTo = (list, k) => (has(list, k) ? list : [list, k].filter(Boolean).join(","));

// Kontrollerar och rensar ett inskick. Returnerar {error} eller {data}.
export function cleanStory(b) {
  if (!b || typeof b !== "object" || Array.isArray(b)) return { error: "ogiltig data" };
  if (b.consent !== true) return { error: "godkänn villkoren" };
  const lat = Number(b.lat), lon = Number(b.lon);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return { error: "platsen saknas" };
  const title = clip(b.title, 100), text = clip(b.text, 6000);
  const want = [];
  if (b.photo === true) want.push("photo");
  let atype = "", vtype = "", vsecs = 0, vbytes = 0;
  if (b.audio && typeof b.audio === "object") {
    atype = clip(b.audio.type, 60).toLowerCase();
    if (!AUDIO.test(atype) || !(Number(b.audio.bytes) > 0) || Number(b.audio.bytes) > MAX_AUDIO) return { error: "ljudet är för långt" };
    want.push("audio");
  }
  if (b.video && typeof b.video === "object") {
    vtype = clip(b.video.type, 60).toLowerCase();
    vbytes = Math.round(Number(b.video.bytes)); vsecs = Math.round(Number(b.video.secs) || 0);
    if (!VIDEO.test(vtype)) return { error: "filmformatet stöds inte" };
    if (!(vbytes > 0) || vbytes > MAX_VIDEO) return { error: "filmen är för stor" };
    if (vsecs > MAX_SECS) return { error: "filmen är för lång" };
    want.push("video");
  }
  if (!want.length && text.length < 20) return { error: "berätta något: prata in, filma, ta ett foto eller skriv" };
  if (title.length < 2) return { error: "ge berättelsen en rubrik" };
  let city = ["Göteborg", "Stockholm"].includes(b.city) ? b.city : "";
  if (!city) { const c = CENTERS.map((c) => ({ ...c, d: meters([lat, lon], [c.lat, c.lon]) })).sort((a, z) => a.d - z.d)[0]; city = c.d < 60000 ? c.city : "Annan"; }
  return { data: { lat: r6(lat), lon: r6(lon), city, title, text, year: clip(b.year, 20), sig: clip(b.sig, 60), lang: b.lang === "en" ? "en" : "sv",
    want: want.join(","), atype, vtype, vsecs, vbytes } };
}

const usage = async (db) => ((await db.prepare(`SELECT bytes FROM storage_usage WHERE k='ps'`).first()) || { bytes: 0 }).bytes;
async function addUsage(db, id, n) {
  await db.batch([
    db.prepare(`UPDATE storage_usage SET bytes = MAX(0, bytes + ?) WHERE k='ps'`).bind(n),
    db.prepare(`UPDATE place_stories SET bytes = MAX(0, bytes + ?) WHERE id=?`).bind(n, id),
  ]);
}
// raderar all media till en berättelse (även en halvfärdig filmuppladdning)
async function dropMedia(db, env, row) {
  if (!env.IMG) return false;
  if (row.vupload) { try { await env.IMG.resumeMultipartUpload(keyOf(row, "video"), row.vupload).abort(); } catch {} }
  const keys = [];
  try { let cursor; do { const l = await env.IMG.list({ prefix: `ps/${row.id}/`, cursor }); l.objects.forEach((o) => keys.push(o.key)); cursor = l.truncated ? l.cursor : null; } while (cursor); } catch {}
  if (keys.length) await env.IMG.delete(keys);
  await db.batch([
    db.prepare(`UPDATE storage_usage SET bytes = MAX(0, bytes - ?) WHERE k='ps'`).bind(row.bytes || 0),
    db.prepare(`UPDATE place_stories SET bytes=0, got='', vupload=NULL WHERE id=?`).bind(row.id),
  ]);
  return true;
}

// Range-svar för R2-objekt (video i Safari spelar bara med 206)
async function serve(env, key, req, type, cache) {
  const size = (await env.IMG.head(key))?.size;
  if (size == null) return json({ error: "saknas" }, 404);
  const h = { "content-type": type, "accept-ranges": "bytes", "x-content-type-options": "nosniff", "cache-control": cache };
  const m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get("range") || "");
  if (m && (m[1] || m[2])) {
    let a = m[1] ? +m[1] : size - +m[2], z = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
    if (a < 0) a = 0;
    if (a >= size || a > z) return new Response(null, { status: 416, headers: { "content-range": `bytes */${size}` } });
    const obj = await env.IMG.get(key, { range: { offset: a, length: z - a + 1 } });
    if (!obj) return json({ error: "saknas" }, 404);
    return new Response(obj.body, { status: 206, headers: { ...h, "content-range": `bytes ${a}-${z}/${size}`, "content-length": String(z - a + 1) } });
  }
  const obj = await env.IMG.get(key);
  if (!obj) return json({ error: "saknas" }, 404);
  return new Response(obj.body, { headers: { ...h, "content-length": String(size) } });
}

const pub = (r) => ({ id: r.id, lat: r.lat, lon: r.lon, h: r.title, y: r.year || "", by: r.sig || "", t: r.text || "", lang: r.lang || "sv",
  ph: has(r.got, "photo") ? 1 : 0, au: has(r.got, "audio") ? 1 : 0, vi: has(r.got, "video") ? 1 : 0, secs: r.vsecs || 0, at: String(r.created).slice(0, 10),
  ...(r.hearts != null ? { hearts: r.hearts, listens: r.listens } : {}) });
async function counts(db, id) {
  const { results } = await db.prepare(`SELECT kind, COUNT(*) n FROM ps_react WHERE story=? GROUP BY kind`).bind(id).all();
  const c = Object.fromEntries(results.map((r) => [r.kind, r.n]));
  return { listens: c.l || 0, hearts: c.h || 0, greets: { g1: c.g1 || 0, g2: c.g2 || 0, g3: c.g3 || 0 } };
}

export async function handle(req, env = {}, ctx = null) {
  const url = new URL(req.url), path = url.pathname, db = env.DB;
  if (!db) return json({ error: "ingen databas" }, 503);
  await init(db);
  const id = url.searchParams.get("id") || "";

  if (path === "/api/ps" && req.method === "GET") {
    const city = clip(url.searchParams.get("city"), 40);
    const { results } = await db.prepare(`SELECT p.*, (SELECT COUNT(*) FROM ps_react r WHERE r.story=p.id AND r.kind='h') hearts,
      (SELECT COUNT(*) FROM ps_react r WHERE r.story=p.id AND r.kind='l') listens
      FROM place_stories p WHERE status='approved' AND city=? ORDER BY created DESC LIMIT 2000`).bind(city).all();
    return json({ items: results.map(pub) }, 200, { "cache-control": "public, max-age=120" });
  }

  if (path === "/api/ps" && req.method === "POST") {
    const raw = await req.text().catch(() => "");
    if (raw.length > MAX_BODY) return json({ error: "för stor" }, 413);
    let b; try { b = JSON.parse(raw); } catch { return json({ error: "ogiltig data" }, 400); }
    const { error, data } = cleanStory(b);
    if (error) return json({ error }, 400);
    const w = await who(req), day = new Date().toISOString().slice(0, 10);
    const { n } = await db.prepare(`SELECT COUNT(*) n FROM place_stories WHERE who=? AND created>=?`).bind(w, day).first();
    if (n >= PER_DAY) return json({ error: "för många berättelser i dag" }, 429);
    if (data.want && (await usage(db)) + data.vbytes + MAX_PHOTO > cap(env)) return json({ error: "storage_full" }, 507);
    const sid = "p" + hex(8), t = hex(16);
    await db.prepare(`INSERT INTO place_stories (id, created, status, who, token, city, lat, lon, title, year, sig, text, lang, want, atype, vtype, vsecs, vbytes)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(sid, new Date().toISOString(), "new", w, t, data.city, data.lat, data.lon, data.title, data.year,
      data.sig, data.text, data.lang, data.want, data.atype, data.vtype, data.vsecs, data.vbytes).run();
    notify(env, ctx, "Hoppa på: ny platsberättelse – " + data.title, ["Din berättelse: " + data.title + (data.city ? " · " + data.city : ""),
      [data.want.includes("audio") && "röst", data.want.includes("video") && "film", data.want.includes("photo") && "foto", data.text && "text"].filter(Boolean).join(", "),
      "", (data.text || "").slice(0, 500)]);
    return json({ id: sid, t });
  }

  if (path === "/api/ps/media" && req.method === "GET") {
    const k = url.searchParams.get("k");
    if (!okId(id) || !["photo", "audio", "video"].includes(k)) return json({ error: "ogiltig data" }, 400);
    const row = await db.prepare(`SELECT * FROM place_stories WHERE id=?`).bind(id).first();
    if (!row || !has(row.got, k)) return json({ error: "saknas" }, 404);
    const own = sameStr(url.searchParams.get("t"), row.token);
    if (row.status !== "approved" && !own && !isAdmin(req, url, env)) return json({ error: "saknas" }, 404);
    if (!env.IMG) return json({ error: "no_storage" }, 503);
    const type = k === "photo" ? "image/jpeg" : k === "audio" ? row.atype.split(";")[0] : row.vtype.split(";")[0];
    return serve(env, keyOf(row, k), req, type, row.status === "approved" ? "public, max-age=604800" : "private, no-store");
  }

  // ---- lyssnare: har lyssnat, hjärta, hälsning (godkända berättelser, en per telefon och sort) ----
  if (path === "/api/ps/react" && req.method === "POST") {
    let b; try { b = JSON.parse((await req.text()).slice(0, 2000)); } catch { return json({ error: "ogiltig data" }, 400); }
    const sid = b && b.id, dev = String((b && b.dev) || ""), kind = b && b.kind;
    if (!okId(sid) || !/^[0-9a-f]{16,32}$/.test(dev) || !KINDS.includes(kind)) return json({ error: "ogiltig data" }, 400);
    const row = await db.prepare(`SELECT status FROM place_stories WHERE id=?`).bind(sid).first();
    if (!row || row.status !== "approved") return json({ error: "saknas" }, 404);
    if (kind === "h" && b.on === false) await db.prepare(`DELETE FROM ps_react WHERE story=? AND dev=? AND kind='h'`).bind(sid, dev).run();
    else {
      const w = await who(req), day = new Date().toISOString().slice(0, 10);
      const { n } = await db.prepare(`SELECT COUNT(*) n FROM ps_react WHERE who=? AND at>=?`).bind(w, day).first();
      if (n >= REACT_PER_DAY) return json({ error: "för många" }, 429);
      await db.prepare(`INSERT OR IGNORE INTO ps_react (story, dev, kind, at, who) VALUES (?,?,?,?,?)`).bind(sid, dev, kind, new Date().toISOString(), w).run();
    }
    const c = await counts(db, sid);
    return json({ ok: true, hearts: c.hearts, listens: c.listens });
  }

  // ---- den som skickat: uppladdning, status och borttagning (kräver t) ----
  if (path.startsWith("/api/ps") && !path.startsWith("/api/admin")) {
    if (!okId(id)) return json({ error: "ogiltig data" }, 400);
    const row = await db.prepare(`SELECT * FROM place_stories WHERE id=?`).bind(id).first();
    if (!row) return json({ error: "saknas" }, 404);
    if (!sameStr(url.searchParams.get("t"), row.token)) return json({ error: "fel nyckel" }, 403);

    if (path === "/api/ps/mine" && req.method === "GET") return json({ status: row.status, want: row.want, got: row.got, ...(await counts(db, id)) });
    if (path === "/api/ps" && req.method === "DELETE") {
      if (row.got || row.vupload) { if (!(await dropMedia(db, env, row))) return json({ error: "no_storage" }, 503); }
      await db.prepare(`DELETE FROM place_stories WHERE id=?`).bind(id).run();
      await db.prepare(`DELETE FROM ps_react WHERE story=?`).bind(id).run();
      return json({ ok: true });
    }
    if (row.status === "rejected" || Date.now() - Date.parse(row.created) > UPLOAD_DAYS * 864e5) return json({ error: "stängd" }, 410);
    if (!env.IMG) return json({ error: "no_storage" }, 503);

    if ((path === "/api/ps/photo" || path === "/api/ps/audio") && req.method === "PUT") {
      const k = path.endsWith("photo") ? "photo" : "audio", max = k === "photo" ? MAX_PHOTO : MAX_AUDIO;
      if (!has(row.want, k)) return json({ error: "ogiltig data" }, 400);
      if (Number(req.headers.get("content-length") || 0) > max) return json({ error: "för stor" }, 413);
      const buf = new Uint8Array(await req.arrayBuffer());
      if (buf.length > max) return json({ error: "för stor" }, 413);
      if (k === "photo" && (buf.length < 100 || buf[0] !== 0xff || buf[1] !== 0xd8)) return json({ error: "inte en jpeg" }, 415);
      if (k === "audio" && buf.length < 200) return json({ error: "för kort" }, 400);
      if (has(row.got, k)) return json({ ok: true, again: true });
      if ((await usage(db)) + buf.length > cap(env)) return json({ error: "storage_full" }, 507);
      await env.IMG.put(keyOf(row, k), buf, { httpMetadata: { contentType: k === "photo" ? "image/jpeg" : row.atype } });
      await db.prepare(`UPDATE place_stories SET got=? WHERE id=?`).bind(addTo(row.got, k), id).run();
      await addUsage(db, id, buf.length);
      return json({ ok: true });
    }

    if (path.startsWith("/api/ps/video/")) {
      if (!has(row.want, "video")) return json({ error: "ogiltig data" }, 400);
      if (has(row.got, "video")) return json({ ok: true, done: true });
      const key = keyOf(row, "video");
      if (path === "/api/ps/video/start" && req.method === "POST") {
        if (row.vupload) return json({ upload: row.vupload, size: PART });   // fortsätt på samma uppladdning
        const up = await env.IMG.createMultipartUpload(key, { httpMetadata: { contentType: row.vtype.split(";")[0] } });
        await db.prepare(`UPDATE place_stories SET vupload=? WHERE id=?`).bind(up.uploadId, id).run();
        return json({ upload: up.uploadId, size: PART });
      }
      const upload = url.searchParams.get("upload") || "";
      if (!row.vupload || upload !== row.vupload) return json({ error: "okänd uppladdning" }, 409);
      const up = env.IMG.resumeMultipartUpload(key, upload);
      if (path === "/api/ps/video/part" && req.method === "PUT") {
        const n = Number(url.searchParams.get("n"));
        const parts = Math.ceil(row.vbytes / PART);
        if (!Number.isInteger(n) || n < 1 || n > parts) return json({ error: "ogiltig del" }, 400);
        const buf = new Uint8Array(await req.arrayBuffer());
        const want = n < parts ? PART : row.vbytes - PART * (parts - 1);
        if (buf.length !== want) return json({ error: "fel storlek på delen", want }, 400);
        const box = String.fromCharCode(buf[4], buf[5], buf[6], buf[7]);   // mp4/mov börjar med en ftyp-ruta (äldre mov ibland wide/moov/mdat/free)
        if (n === 1 && !/webm/.test(row.vtype) && !["ftyp", "wide", "moov", "mdat", "free", "skip"].includes(box)) return json({ error: "inte en film" }, 415);
        if (n === 1 && /webm/.test(row.vtype) && !(buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3)) return json({ error: "inte en film" }, 415);
        const p = await up.uploadPart(n, buf);
        return json({ n, etag: p.etag });
      }
      if (path === "/api/ps/video/done" && req.method === "POST") {
        let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
        const parts = (Array.isArray(b && b.parts) ? b.parts : []).map((p) => ({ partNumber: Number(p.n), etag: clip(p.etag, 200) }))
          .filter((p) => Number.isInteger(p.partNumber) && p.partNumber > 0 && p.etag).sort((a, z) => a.partNumber - z.partNumber);
        if (parts.length !== Math.ceil(row.vbytes / PART)) return json({ error: "delar saknas" }, 400);
        if ((await usage(db)) + row.vbytes > cap(env)) { try { await up.abort(); } catch {} await db.prepare(`UPDATE place_stories SET vupload=NULL WHERE id=?`).bind(id).run(); return json({ error: "storage_full" }, 507); }
        try { await up.complete(parts); } catch { return json({ error: "filmen kunde inte sättas ihop" }, 400); }
        await db.prepare(`UPDATE place_stories SET got=?, vupload=NULL WHERE id=?`).bind(addTo(row.got, "video"), id).run();
        await addUsage(db, id, row.vbytes);
        return json({ ok: true, bytes: row.vbytes });
      }
    }
    return json({ error: "saknas" }, 404);
  }

  if (path === "/api/admin/ps") {
    if (!isAdmin(req, url, env)) return json({ error: "fel nyckel" }, 401);
    if (req.method === "GET") {
      const status = STATUSES.includes(url.searchParams.get("status")) ? url.searchParams.get("status") : "new";
      const { results } = await db.prepare(`SELECT * FROM place_stories WHERE status=? ORDER BY created DESC LIMIT 300`).bind(status).all();
      const { results: counts } = await db.prepare(`SELECT status, COUNT(*) n FROM place_stories GROUP BY status`).all();
      return json({ items: results.map((r) => ({ ...pub(r), status: r.status, city: r.city, want: r.want, got: r.got, created: r.created, bytes: r.bytes })),
        counts, usage: { bytes: await usage(db), cap: cap(env) }, storage: !!env.IMG });
    }
    if (req.method === "POST") {
      let b; try { b = await req.json(); } catch { return json({ error: "ogiltig data" }, 400); }
      if (!b || !okId(b.id) || !STATUSES.includes(b.status)) return json({ error: "ogiltig data" }, 400);
      const row = await db.prepare(`SELECT * FROM place_stories WHERE id=?`).bind(b.id).first();
      if (!row) return json({ error: "saknas" }, 404);
      const sets = ["status=?"], vals = [b.status];
      if (typeof b.title === "string") { sets.push("title=?"); vals.push(clip(b.title, 100)); }
      if (typeof b.text === "string") { sets.push("text=?"); vals.push(clip(b.text, 6000)); }
      await db.prepare(`UPDATE place_stories SET ${sets.join(", ")} WHERE id=?`).bind(...vals, b.id).run();
      if (b.status === "rejected") await dropMedia(db, env, row);
      return json({ ok: true });
    }
    if (req.method === "DELETE") {
      if (!okId(id)) return json({ error: "ogiltig data" }, 400);
      const row = await db.prepare(`SELECT * FROM place_stories WHERE id=?`).bind(id).first();
      if (!row) return json({ error: "saknas" }, 404);
      if ((row.got || row.vupload) && !(await dropMedia(db, env, row))) return json({ error: "no_storage" }, 503);
      await db.prepare(`DELETE FROM place_stories WHERE id=?`).bind(id).run();
      await db.prepare(`DELETE FROM ps_react WHERE story=?`).bind(id).run();
      return json({ ok: true });
    }
  }
  return json({ error: "saknas" }, 404);
}
