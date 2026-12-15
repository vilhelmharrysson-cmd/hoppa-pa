// Gångavstånd från en punkt till närliggande hållplatser, för "Nära dig".
// Fågelvägen ljuger vid vatten och järnvägar (en hållplats 300 m bort kan vara en promenad på en kilometer),
// så avstånden räknas med OSRM för fotgängare (routing.openstreetmap.de, OpenStreetMap-data).
// Svaren sparas en stund per (avrundad) position. Svarar tjänsten inte används fågelvägen × 1,35.

const cache = new Map();

const straight = (a, b) =>
  Math.hypot((a.lat - b.lat) * 111320, (a.lon - b.lon) * 111320 * Math.cos((a.lat * Math.PI) / 180));

export async function walkMeters(from, stops) {
  const fallback = stops.map((s) => Math.round(straight(from, s) * 1.35));
  if (!stops.length) return fallback;
  const key = `${from.lat.toFixed(4)},${from.lon.toFixed(4)}|` + stops.map((s) => `${(+s.lat).toFixed(5)},${(+s.lon).toFixed(5)}`).join(";");
  const hit = cache.get(key);
  if (hit && Date.now() - hit.t < 10 * 60_000) return hit.v;
  const coords = [from, ...stops].map((p) => `${(+p.lon).toFixed(6)},${(+p.lat).toFixed(6)}`).join(";");
  const url = `https://routing.openstreetmap.de/routed-foot/table/v1/foot/${coords}?sources=0&annotations=distance`;
  try {
    const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 3500);
    const r = await fetch(url, { signal: ctl.signal, headers: { "User-Agent": "hoppa-pa (kollektivtrafikguide)" } });
    clearTimeout(t);
    const j = await r.json();
    const row = j?.distances?.[0];
    if (j.code !== "Ok" || !row) return fallback;
    // orimligt korta vägar (punkten hamnade på fel sida om vägen) ersätts inte, men saknade värden får fågelvägen
    const v = stops.map((s, i) => (row[i + 1] == null ? fallback[i] : Math.max(Math.round(row[i + 1]), Math.round(straight(from, s)))));
    if (cache.size > 500) cache.clear();
    cache.set(key, { t: Date.now(), v });
    return v;
  } catch {
    return fallback;
  }
}

// Blindbiljett: alternativet att gå hela vägen, med gångväg från OSRM (routing.openstreetmap.de), som en "resa" i samma form
// som /api/sl och /api/vt ger för op=trip. Bara upp till 4,5 km fågelvägen. null om tjänsten inte svarar.
const r5 = (x) => Math.round(x * 1e5) / 1e5;
export async function walkOnlyJourney(from, to, at) {
  if (straight(from, to) > 4500) return null;
  try {
    const ctl = new AbortController(); const tm = setTimeout(() => ctl.abort(), 4000);
    const r = await fetch(`https://routing.openstreetmap.de/routed-foot/route/v1/foot/${from.lon.toFixed(6)},${from.lat.toFixed(6)};${to.lon.toFixed(6)},${to.lat.toFixed(6)}?overview=full&geometries=geojson`,
      { signal: ctl.signal, headers: { "User-Agent": "hoppa-pa (kollektivtrafikguide)" } });
    clearTimeout(tm);
    const w = await r.json(), rt = w?.routes?.[0];
    if (w.code !== "Ok" || !rt) return null;
    let cs = rt.geometry.coordinates.map((c) => [r5(c[1]), r5(c[0])]);
    if (cs.length > 120) { const k = cs.length / 120, o = []; for (let i = 0; i < 120; i++) o.push(cs[Math.floor(i * k)]); o.push(cs.at(-1)); cs = o; }
    const m = Math.round(rt.distance), sec = Math.round(m / 1.3), t0 = at ? Date.parse(at) : Date.now();
    return { walkOnly: true, departs: new Date(t0).toISOString(), arrives: new Date(t0 + sec * 1000).toISOString(),
      legs: [{ type: "walk", seconds: sec, meters: m, from, to: { name: "", lat: to.lat, lon: to.lon }, path: cs, departs: new Date(t0).toISOString() }] };
  } catch { return null; }
}
