// Lokal server för testerna: serverar public/ komprimerat (som Cloudflare) och svarar på /api/* med
// tomma eller påhittade svar, så att testerna aldrig rör riktiga trafik-API:er eller statistiken.
//   node tests/serve.mjs [port]
import http from "node:http"; import fs from "node:fs"; import path from "node:path"; import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "public");
const port = +(process.argv[2] || process.env.PORT || 8790);
const types = { ".html": "text/html; charset=utf-8", ".json": "application/json", ".js": "text/javascript", ".mjs": "text/javascript",
  ".css": "text/css", ".png": "image/png", ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml", ".mp3": "audio/mpeg",
  ".woff2": "font/woff2", ".webmanifest": "application/manifest+json" };
const api = {
  "/api/ratings": {}, "/api/hit": {}, "/api/listen": {}, "/api/vote": {},
};
// Påhittad resa för Blindbiljett (op=trip): gå en bit, åk fem hållplatser, gå sista biten.
// Samma format som lib/sl.mjs och lib/vt.mjs ger, så att appens planering och steg kan testas utan riktiga API:er.
function fakeTrip(q) {
  const a = { lat: +q.get("fromLat"), lon: +q.get("fromLon") }, b = { lat: +q.get("toLat"), lon: +q.get("toLon") };
  const at = (f) => ({ lat: a.lat + (b.lat - a.lat) * f, lon: a.lon + (b.lon - a.lon) * f });
  const m = (p, r) => Math.hypot((p.lat - r.lat) * 111320, (p.lon - r.lon) * 111320 * Math.cos(p.lat * Math.PI / 180));
  const p1 = at(0.15), p2 = at(0.85), now = Date.now(), iso = (t) => new Date(t).toISOString();
  const w1 = Math.round(m(a, p1)), w2 = Math.round(m(p2, b)), rideS = Math.round(m(p1, p2) / 8);
  const dep = now + Math.max(4, w1 / 78 + 2) * 60000, arr = dep + rideS * 1000;
  const seq = [0, 0.2, 0.4, 0.6, 0.8, 1].map((f, i) => ({ name: i === 0 ? "Teststart" : i === 5 ? "Testslut" : "Hållplats " + i,
    lat: p1.lat + (p2.lat - p1.lat) * f, lon: p1.lon + (p2.lon - p1.lon) * f }));
  const line = (x, y) => [0, 0.25, 0.5, 0.75, 1].map((f) => [x.lat + (y.lat - x.lat) * f, x.lon + (y.lon - x.lon) * f]);
  return { journeys: [{ departs: iso(now), arrives: iso(arr + (w2 / 1.3) * 1000), legs: [
    { type: "walk", seconds: Math.round(w1 / 1.3), meters: w1, from: { name: "", ...a }, to: { name: "Teststart", ...p1 }, path: line(a, p1), departs: iso(now) },
    { type: "ride", mode: "bus", product: "Buss", line: "99", direction: "Testslut", from: { name: "Teststart", ...p1, platform: "A" },
      to: { name: "Testslut", ...p2 }, departs: iso(dep), plannedDeparts: iso(dep), arrives: iso(arr), stops: 5, seq, path: line(p1, p2), cancelled: false },
    { type: "walk", seconds: Math.round(w2 / 1.3), meters: w2, from: { name: "Testslut", ...p2 }, to: { name: "", ...b }, path: line(p2, b), departs: iso(arr) },
  ] }] };
}
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    const trip = /^\/api\/(sl|vt)$/.test(u.pathname) && u.searchParams.get("op") === "trip";
    res.end(JSON.stringify(trip ? fakeTrip(u.searchParams) : api[u.pathname] ?? {})); return;
  }
  let f = path.join(root, decodeURIComponent(u.pathname));
  if (!f.startsWith(root)) { res.writeHead(403); res.end(); return; }
  if (f.endsWith("/") || f === root) f = path.join(f, "index.html");
  fs.readFile(f, (e, d) => {
    if (e) { res.writeHead(404); res.end(); return; }
    const type = types[path.extname(f)] || "application/octet-stream";
    const zip = /text|json|javascript|svg|manifest/.test(type) && /gzip/.test(req.headers["accept-encoding"] || "");
    res.writeHead(200, { "content-type": type, ...(zip ? { "content-encoding": "gzip" } : {}) });
    res.end(zip ? zlib.gzipSync(d) : d);
  });
}).listen(port, () => console.log("http://localhost:" + port));
