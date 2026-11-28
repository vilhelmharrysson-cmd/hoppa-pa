// Tågavgångar i realtid via Trafiklab Realtime APIs (alla operatörer: SJ, VR, Mälartåg, Västtågen m.fl.).
//
//   GET /api/trv?op=departures&name=Skövde&lat=58.39&lon=13.85   → nästa tåg från stationen
//
// Stationen slås upp på namn (Stop Lookup) och väljs som den tågstation som ligger närmast punkten.
// Kräver hemligheten TRAFIKLAB_RT_KEY (nyckel för "Trafiklab Realtime APIs" på trafiklab.se).

const BASE = "https://realtime-api.trafiklab.se/v1";
let ENV = {};
const areaCache = new Map();

const json = (data, status = 200, maxAge = 0) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8",
    "cache-control": maxAge ? `public, max-age=${maxAge}` : "no-store" } });

async function get(path) {
  const r = await fetch(`${BASE}${path}${path.includes("?") ? "&" : "?"}key=${encodeURIComponent(ENV.TRAFIKLAB_RT_KEY)}`,
    { headers: { accept: "application/json" } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.message || j.error || `Trafiklab svarade ${r.status}`);
  return j;
}

const dist = (a, b) => Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos(a.lat * Math.PI / 180));

// "Skövde C" → "Skövde"; "Södertälje syd" behålls
const searchName = (n) => n.replace(/\s+(C|Central|centralstation|station)$/i, "").trim();

async function findArea(name, lat, lon, mode = "TRAIN") {
  const key = `${mode}|${name}|${lat.toFixed(3)}|${lon.toFixed(3)}`;
  if (areaCache.has(key)) { const a = areaCache.get(key); return a && { ...a, alts: [...(a.alts || [])] }; }
  // sök på hela namnet; hittas inget passande, på första ordet (t.ex. "Landvetter flygplats" → "Landvetter")
  let failed = false;
  const look = async (n) => { try { return (await get(`/stops/name/${encodeURIComponent(n)}`)).stop_groups || []; } catch { failed = true; return []; } };
  const groups = await look(searchName(name));
  const first = searchName(name).split(/\s+/)[0];
  if (first && first !== searchName(name)) groups.push(...await look(first));
  const here = { lat, lon };
  let best = null, bd = Infinity; const cands = [];
  for (const g of groups) {
    // bara hållplatsområden där det går tåg; närmast vinner
    if (!(g.transport_modes || []).map((m) => String(m).toUpperCase()).includes(mode)) continue;
    for (const s of g.stops || []) {
      if (s.lat == null) continue;
      const d = dist(here, { lat: s.lat, lon: s.lon });
      if (d < bd) { bd = d; best = { id: g.id, name: g.name }; }
      if (d <= 2500) cands.push({ id: g.id, name: g.name, d, meta: g.area_type !== "RIKSHALLPLATS" });
    }
  }
  // rikshållplatser före metahållplatser (de senare ger ibland fel), sedan närmast
  cands.sort((a, b) => (a.meta - b.meta) || (a.d - b.d));
  const seen = new Set(), list = cands.filter((c) => !seen.has(c.id) && seen.add(c.id));
  const area = list.length ? Object.assign(list[0], { alts: list.slice(1, 5) }) : null;
  if (area && !failed) { if (areaCache.size > 2000) areaCache.clear(); areaCache.set(key, { ...area, alts: [...(area.alts || [])] }); }   // misslyckade uppslag cachas inte
  return area;
}

function pick(j, q) {
  const out = [];
  for (const d of j.departures || []) {
    const r = d.route || {};
    if (q.kind === "flyg") {
      // flygbussarna: bara bussar från Flygbussarna
      if (!/flygbuss/i.test(`${d.agency?.name || ""} ${d.agency?.operator || ""} ${r.name || ""}`)) continue;
    } else {
      if (String(r.transport_mode || "").toUpperCase() !== "TRAIN") continue;
      // pendeltåg (SL) hör inte till långfärdsturen
      if (r.transport_mode_code === 109 || /^(SL|Storstockholms Lokaltrafik)$/i.test(d.agency?.operator || "")) continue;
    }
    out.push({
      planned: d.scheduled,
      estimated: d.realtime && d.realtime !== d.scheduled ? d.realtime : null,
      to: r.direction || r.destination?.name || "",
      product: q.kind === "flyg" ? "Flygbussarna" : [r.name || [d.agency?.operator, d.agency?.name].find((x) => x && !/^\d+$/.test(x))?.replace(/ AB$/, "") || "Tåg", d.trip?.technical_number || r.designation || ""].filter(Boolean).join(" "),
      track: d.realtime_platform?.designation || d.scheduled_platform?.designation || "",
      cancelled: !!d.canceled,
      realtime: !!d.is_realtime,
      operator: d.agency?.operator || "",
      trip: d.trip?.trip_id || "",
      date: d.trip?.start_date || "",
    });
  }
  return out;
}

export async function handle(req, env = {}) {
  ENV = env;
  if (!ENV.TRAFIKLAB_RT_KEY) return json({ error: "TRAFIKLAB_RT_KEY saknas" }, 503);
  const q = Object.fromEntries(new URL(req.url).searchParams);
  try {
    if (q.op === "departures") {
      const lat = +q.lat, lon = +q.lon;
      if (!q.name || !isFinite(lat) || !isFinite(lon)) return json({ error: "name, lat och lon krävs" }, 400);
      const area = await findArea(q.name, lat, lon, q.kind === "flyg" ? "BUS" : "TRAIN");
      if (!area) return json({ error: "ingen station hittades" }, 404);
      // prova närmaste hållplatsområden tills något har avgångar av rätt slag
      let out = [], used = area, err = null, ok = false;
      for (const a of [area, ...(area.alts || [])]) {
        let j;
        try { j = await get(`/departures/${encodeURIComponent(a.id)}`); ok = true; } catch (e) { err = e; continue; }
        out = pick(j, q); used = a;
        if (out.length) break;
      }
      if (!ok) return json({ error: err?.message || "fel", station: area.name }, 502);
      area.name = used.name;
      return json({ station: area.name, departures: out.slice(0, 15) }, 200, 30);
    }
    if (q.op === "arrival") {
      // ankomst för ett visst tåg (trip) till en station, för att följa förseningar under resan
      const lat = +q.lat, lon = +q.lon;
      if (!q.name || !q.trip || !isFinite(lat) || !isFinite(lon)) return json({ error: "name, lat, lon och trip krävs" }, 400);
      const area = await findArea(q.name, lat, lon);
      if (!area) return json({ error: "ingen tågstation hittades" }, 404);
      const j = await get(`/arrivals/${encodeURIComponent(area.id)}`);
      const a = (j.arrivals || []).find((x) => x.trip?.trip_id === q.trip);
      if (!a) return json({ station: area.name, found: false }, 200, 30);
      return json({ station: area.name, found: true, planned: a.scheduled, estimated: a.realtime || null,
        delay: a.delay || 0, cancelled: !!a.canceled, track: a.realtime_platform?.designation || a.scheduled_platform?.designation || "" }, 200, 30);
    }
    return json({ error: "okänd op" }, 400);
  } catch (e) {
    return json({ error: e.message }, 502);
  }
}
