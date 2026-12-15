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
http.createServer((req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname.startsWith("/api/")) {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify(api[u.pathname] ?? {})); return;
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
