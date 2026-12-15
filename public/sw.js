// Offline-stöd: sidan och turdatan hämtas från nätet i första hand (så att ändringar syns),
// ljudfiler och ikoner sparas i telefonen när de spelats en gång. Realtid (/api) cachas aldrig.
const CACHE = "hoppa-pa-v4";
const OFFLINE = "hoppa-pa-offline";   // turer som sparats med "Spara offline" (rensas inte vid uppdatering)
const CORE = ["./", "index.html", "data/index.json", "manifest.webmanifest", "icons/icon-192.png"];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(CORE)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== OFFLINE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});
async function rangeResponse(req, res) {
  const range = req.headers.get("range");
  if (!range) return res;
  const buf = await res.clone().arrayBuffer(), size = buf.byteLength;
  const m = /bytes=(\d*)-(\d*)/.exec(range);
  let start = m && m[1] ? +m[1] : 0, end = m && m[2] ? +m[2] : size - 1;
  if (m && !m[1] && m[2]) { start = Math.max(0, size - +m[2]); end = size - 1; }
  end = Math.min(end, size - 1);
  if (start > end) return new Response(null, { status: 416, headers: { "Content-Range": `bytes */${size}` } });
  return new Response(buf.slice(start, end + 1), { status: 206, headers: {
    "Content-Type": res.headers.get("Content-Type") || "audio/mpeg", "Content-Length": String(end - start + 1),
    "Content-Range": `bytes ${start}-${end}/${size}`, "Accept-Ranges": "bytes" } });
}

self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.pathname.startsWith("/api/")) return;
  if (url.origin !== location.origin) {
    // bilder från Wikimedia m.fl.: från telefonen om turen är sparad offline, annars nätet
    if (e.request.destination === "image" || /\.(jpe?g|png|webp)$/i.test(url.pathname))
      e.respondWith(caches.match(e.request.url).then((hit) => hit || fetch(e.request)));
    return;
  }
  if (/\.(mp3|png|woff2)$/.test(url.pathname)) {
    // ljud och ikoner: från telefonen om de finns, annars nätet (hela filen sparas, inte bara en bit).
    // Ljudspelare frågar efter delar av filen (Range); iPhone kräver då svar 206 med rätt del.
    e.respondWith((async () => {
      let hit = await caches.match(e.request.url);
      if (!hit) {
        try {
          const full = await fetch(e.request.url);
          if (full.ok && full.status === 200) { const c = await caches.open(CACHE); await c.put(e.request.url, full.clone()); hit = full; }
          else return fetch(e.request);
        } catch (err) { return fetch(e.request); }
      }
      return rangeResponse(e.request, hit);
    })());
    return;
  }
  // sidan och turdata: nätet först, telefonens kopia om du är offline (eller nätet är segt, t.ex. i en tunnel)
  e.respondWith((async () => {
    const net = fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    });
    const cached = await caches.match(e.request, { ignoreSearch: true });
    if (!cached) return net;
    return Promise.race([net, new Promise((r) => setTimeout(() => r(cached), 5000))]).catch(() => cached);
  })());
});
