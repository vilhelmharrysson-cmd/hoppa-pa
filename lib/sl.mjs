import { walkMeters } from "./walk.mjs";
// Hoppa på – liten server mot SL:s öppna API:er via Trafiklab (ingen nyckel krävs):
//   transport.integration.sl.se (hållplatser, avgångar)
//   deviations.integration.sl.se (störningar)
//   journeyplanner.integration.sl.se (reseplanerare)
//
// GET /api/sl?op=departures&stop=Hornstull&line=66[&lat=..&lon=..]
// GET /api/sl?op=situations&line=66
// GET /api/sl?op=journey&fromLat=..&fromLon=..&toStop=Hornstull[&toLat=..&toLon=..]
// Svaren har samma form som /api/vt, så appen kan använda båda likadant.

let ENV = {};
const cache = new Map();
// cachen får inte växa obegränsat (nycklar innehåller användarens koordinater)
function remember(map, k, v, max = 500) {
  if (map.size >= max) { const now = Date.now(); for (const [kk, vv] of map) if (!vv || !vv.expires || vv.expires < now) map.delete(kk);
    while (map.size >= max) map.delete(map.keys().next().value); }
  map.set(k, v);
}
class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function get(url, ttlMs = 0) {
  const hit = cache.get(url);
  if (ttlMs && hit && hit.expires > Date.now()) return hit.value;
  const res = await fetch(url, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new HttpError(502, `SL svarade ${res.status}`);
  const value = await res.json();
  if (ttlMs) remember(cache, url, { value, expires: Date.now() + ttlMs });
  return value;
}

const norm = (s) => (s || "").toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));

// Hållplatsnamn -> SL-site. Flera kan heta likadant, så närmast angiven position vinner.
async function site(name, lat, lon) {
  const sites = await get("https://transport.integration.sl.se/v1/sites?expand=false", 24 * 3600_000);
  const want = norm(name);
  let cands = sites.filter((s) => norm(s.name) === want);
  if (!cands.length) cands = sites.filter((s) => norm(s.name).startsWith(want));
  if (!cands.length) throw new HttpError(404, `Hittade ingen SL-hållplats som heter ${name}`);
  if (lat && lon && cands.length > 1) {
    const p = { lat: +lat, lon: +lon };
    cands.sort((a, b) => dist(p, a) - dist(p, b));
  }
  return cands[0];
}

// SL ger lokal tid utan zon i avgångar; gör om till ISO med svensk tidszon.
function isoLocal(s) {
  if (!s || /[zZ]|[+-]\d\d:?\d\d$/.test(s)) return s || null;
  const d = new Date(s + "Z");
  const fmt = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", timeZoneName: "longOffset" });
  const off = (fmt.formatToParts(d).find((p) => p.type === "timeZoneName")?.value || "GMT+01:00").replace("GMT", "") || "+00:00";
  return s + (off.length === 3 ? off + ":00" : off);
}

async function departures(q) {
  const s = await site(q.stop, q.lat, q.lon);
  const j = await get(`https://transport.integration.sl.se/v1/sites/${s.id}/departures?forecast=90`, 20_000);
  const line = (q.line || "").toString();
  const out = (j.departures || [])
    .filter((d) => !line || d.line?.designation === line)
    .map((d) => ({
      line: d.line?.designation, direction: d.destination || d.direction,
      planned: isoLocal(d.scheduled), estimated: isoLocal(d.expected),
      platform: d.stop_point?.designation || null,
      cancelled: d.state === "CANCELLED",
      realtime: d.state === "EXPECTED" || d.state === "ATSTOP",
    }));
  return { stop: s.name, stopGid: s.gid, departures: out.slice(0, q.all ? 60 : 12) };
}

async function situations(q) {
  const line = (q.line || "").toString();
  const list = await get(`https://deviations.integration.sl.se/v1/messages?line=${encodeURIComponent(line)}`, 120_000);
  const now = Date.now();
  return {
    line,
    situations: (list || [])
      .filter((m) => !m.publish?.from || Date.parse(m.publish.from) <= now + 2 * 3600_000)
      .map((m) => {
        const v = (m.message_variants || []).find((x) => x.language === "sv") || (m.message_variants || [])[0] || {};
        return { id: m.deviation_case_id, title: v.header, description: v.details, start: m.publish?.from, end: m.publish?.upto,
                 stops: (m.scope?.stop_areas || []).map((s) => s.name) };
      }),
  };
}

async function journey(q) {
  const dest = await site(q.toStop, q.toLat, q.toLon);
  const lon = (+q.fromLon).toFixed(5), lat = (+q.fromLat).toFixed(5);
  const url = "https://journeyplanner.integration.sl.se/v2/trips?" + new URLSearchParams({
    type_origin: "coord", name_origin: `${lon}:${lat}:WGS84[dd.ddddd]`,
    type_destination: "any", name_destination: String(dest.gid), calc_number_of_trips: "3",
  });
  const j = await get(url);
  const short = (n) => (n || "").split(",")[0];
  const journeys = (j.journeys || []).map((jr) => {
    const legs = (jr.legs || []).map((l) => {
      const tr = l.transportation || {};
      const walk = /footpath|fussweg|gang/i.test(tr.product?.name || "") || (!tr.disassembledName && !tr.number);
      if (walk) return { type: "walk", minutes: Math.round((l.duration || 0) / 60), meters: l.distance || null, label: "Gå" };
      return {
        type: "ride", line: tr.disassembledName || tr.number, direction: tr.destination?.name || "",
        mode: tr.product?.name, from: short(l.origin?.name), to: short(l.destination?.name),
        departs: l.origin?.departureTimeEstimated || l.origin?.departureTimePlanned,
        arrives: l.destination?.arrivalTimeEstimated || l.destination?.arrivalTimePlanned,
        cancelled: !!l.isCancelled,
      };
    }).filter((l) => l.type === "ride" || l.minutes > 0);
    const rides = (jr.legs || []);
    return {
      departs: rides[0]?.origin?.departureTimeEstimated || rides[0]?.origin?.departureTimePlanned,
      arrives: rides.at(-1)?.destination?.arrivalTimeEstimated || rides.at(-1)?.destination?.arrivalTimePlanned,
      legs,
    };
  });
  return { to: dest.name, journeys };
}

// Blindbiljett: resa mellan två koordinater med alla detaljer stegvis (gångsträckor med väg, hållplatser längs resan,
// plattform och avgångstider). GET /api/sl?op=trip&fromLat=..&fromLon=..&toLat=..&toLon=..[&at=ISO-tid för avresa]
const tripMode = (n) => /tunnelbana|metro/i.test(n) ? "metro" : /spårväg|spårvagn|tram/i.test(n) ? "tram" : /båt|färja|ship|ferry|pendelbåt/i.test(n) ? "boat"
  : /pendeltåg|lokaltåg|tåg|train|roslagsbanan|saltsjöbanan/i.test(n) ? "train" : /buss|bus/i.test(n) ? "bus" : "bus";
const stopName = (p) => (p?.parent?.disassembledName && !/^[A-Z]?\d*[A-Z]?$/.test(p.parent.disassembledName) ? p.parent.disassembledName : (p?.name || "").split(",")[0]) || "";
const thin = (cs, max = 80) => { if (!Array.isArray(cs) || cs.length <= max) return cs || []; const k = cs.length / max; const out = []; for (let i = 0; i < max; i++) out.push(cs[Math.floor(i * k)]); out.push(cs.at(-1)); return out; };
const rnd = (c) => [Math.round(c[0] * 1e5) / 1e5, Math.round(c[1] * 1e5) / 1e5];
async function trip(q) {
  const c = (la, lo) => `${(+lo).toFixed(5)}:${(+la).toFixed(5)}:WGS84[dd.ddddd]`;
  const p = { type_origin: "coord", name_origin: c(q.fromLat, q.fromLon), type_destination: "coord", name_destination: c(q.toLat, q.toLon), calc_number_of_trips: "3", gen_c: "true" };
  if (q.at) {
    const d = new Date(q.at); if (isNaN(d)) throw new HttpError(400, "Ogiltig tid");
    const parts = Object.fromEntries(new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Stockholm", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(d).map((x) => [x.type, x.value]));
    Object.assign(p, { itd_date: parts.year + parts.month + parts.day, itd_time: parts.hour + parts.minute, itd_trip_date_time_dep_arr: "dep" });
  }
  const j = await get("https://journeyplanner.integration.sl.se/v2/trips?" + new URLSearchParams(p));
  const journeys = (j.journeys || []).map((jr) => {
    const legs = [];
    for (const l of jr.legs || []) {
      const tr = l.transportation || {}, pn = tr.product?.name || "";
      const o = l.origin || {}, d = l.destination || {};
      const walk = tr.product?.class === 100 || /footpath|fussweg|gång/i.test(pn) || (!tr.disassembledName && !tr.number);
      const path = thin((l.coords || []).map(rnd));
      if (walk) {
        const prev = legs.at(-1);
        const leg = { type: "walk", seconds: l.duration || 0, meters: l.distance || null, to: { name: stopName(d), lat: d.coord?.[0], lon: d.coord?.[1] },
          from: { lat: o.coord?.[0], lon: o.coord?.[1] }, path, departs: o.departureTimePlanned };
        if (prev && prev.type === "walk") { prev.seconds += leg.seconds; prev.meters = (prev.meters || 0) + (leg.meters || 0) || null; prev.to = leg.to; prev.path = prev.path.concat(path); }
        else legs.push(leg);
        continue;
      }
      const seq = (l.stopSequence || []).map((s) => ({ name: stopName(s), lat: s.coord?.[0] ?? s.parent?.coord?.[0], lon: s.coord?.[1] ?? s.parent?.coord?.[1] }));
      legs.push({
        type: "ride", mode: tripMode(pn), product: pn, line: tr.disassembledName || tr.number || "", direction: tr.destination?.name || "",
        from: { name: stopName(o), lat: o.coord?.[0], lon: o.coord?.[1], platform: o.properties?.platform || null },
        to: { name: stopName(d), lat: d.coord?.[0], lon: d.coord?.[1] },
        departs: o.departureTimeEstimated || o.departureTimePlanned, plannedDeparts: o.departureTimePlanned,
        arrives: d.arrivalTimeEstimated || d.arrivalTimePlanned, stops: Math.max(0, seq.length - 1), seq, path, cancelled: !!l.isCancelled,
      });
    }
    for (const l of legs) if (l.type === "walk" && !l.meters) l.meters = Math.round((l.seconds || 0) * 1.25);
    const first = (jr.legs || [])[0], last = (jr.legs || []).at(-1);
    return { departs: first?.origin?.departureTimeEstimated || first?.origin?.departureTimePlanned,
      arrives: last?.destination?.arrivalTimeEstimated || last?.destination?.arrivalTimePlanned, legs };
  }).filter((x) => x.legs.length && !x.legs.some((l) => l.cancelled));
  // Alternativet att bara gå: reseplaneraren föreslår gärna en buss en hållplats fast det är närmare att gå hela vägen.
  // Gångvägen tas från OSRM för fotgängare (routing.openstreetmap.de). Appen jämför och väljer.
  const from = { lat: +q.fromLat, lon: +q.fromLon }, to = { lat: +q.toLat, lon: +q.toLon };
  if (dist(from, to) <= 4500) {
    try {
      const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson`,
        { signal: ctl.signal, headers: { "User-Agent": "hoppa-pa (kollektivtrafikguide)" } });
      clearTimeout(tm);
      const w = await r.json(), rt = w?.routes?.[0];
      if (w.code === "Ok" && rt) {
        const m = Math.round(rt.distance), sec = Math.round(m / 1.3), t0 = q.at ? Date.parse(q.at) : Date.now();
        journeys.push({ walkOnly: true, departs: new Date(t0).toISOString(), arrives: new Date(t0 + sec * 1000).toISOString(),
          legs: [{ type: "walk", seconds: sec, meters: m, from, to: { name: "", lat: to.lat, lon: to.lon },
            path: thin(rt.geometry.coordinates.map((c) => rnd([c[1], c[0]])), 120), departs: new Date(t0).toISOString() }] });
      }
    } catch {}
  }
  return { journeys };
}

const SL_MODE = { BUS: "bus", TRAM: "tram", SHIP: "boat", FERRY: "boat" };
async function nearby(q) {
  const sites = await get("https://transport.integration.sl.se/v1/sites?expand=false", 24 * 3600_000);
  const p = { lat: +q.lat, lon: +q.lon };
  const near = sites.map((s) => ({ s, d: dist(p, s) })).filter((x) => x.d <= 700).sort((a, b) => a.d - b.d).slice(0, 5);
  const wm = await walkMeters(p, near.map(({ s }) => ({ lat: s.lat, lon: s.lon })));
  const stops = near.map(({ s, d }, i) => ({ name: s.name, dist: Math.round(d), walk: wm[i], lat: s.lat, lon: s.lon }));
  const seen = new Map();
  for (const [i, { s }] of near.entries()) {   // en i taget: SL begränsar samtidiga anrop
    let j; try { j = await get(`https://transport.integration.sl.se/v1/sites/${s.id}/departures?forecast=40`, 20_000); } catch { continue; }
    for (const x of j.departures || []) {
      const mode = SL_MODE[x.line?.transport_mode]; const line = x.line?.designation; if (!mode || !line) continue;
      const dir = x.destination || x.direction; const time = isoLocal(x.expected || x.scheduled);
      const k = `${i}|${mode}|${line}|${dir}`;
      const e = seen.get(k) || { line, mode, direction: dir, stop: s.name, si: i, dist: stops[i].dist, walk: stops[i].walk, times: [], platform: x.stop_point?.designation || null, cancelled: false };
      if (x.state !== "CANCELLED") e.times.push(time);
      seen.set(k, e);
    }
  }
  const lines = [...seen.values()].filter((e) => e.times.length).map((e) => {
    e.times.sort((a, b) => Date.parse(a) - Date.parse(b)); e.times = e.times.slice(0, 3); e.time = e.times[0]; return e; })
    .sort((a, b) => Date.parse(a.time) - Date.parse(b.time));
  return { stops, lines };
}

export async function handle(req, env = {}) {
  ENV = env;
  const q = Object.fromEntries(new URL(req.url).searchParams);
  try {
    let body;
    if (q.op === "departures" && q.stop) body = await departures(q);
    else if (q.op === "situations" && q.line) body = await situations(q);
    else if (q.op === "journey" && q.toStop && q.fromLat && q.fromLon) body = await journey(q);
    else if (q.op === "nearby" && q.lat && q.lon) body = await nearby(q);
    else if (q.op === "trip" && q.fromLat && q.fromLon && q.toLat && q.toLon) body = await trip(q);
    else throw new HttpError(400, "Okänd fråga. Använd op=departures, op=situations, op=journey, op=nearby eller op=trip.");
    return Response.json(body, { headers: { "Cache-Control": "public, max-age=15" } });
  } catch (e) {
    const status = e.status || 500;
    if (status >= 500) console.error(e);
    return Response.json({ error: e.message }, { status });
  }
}
