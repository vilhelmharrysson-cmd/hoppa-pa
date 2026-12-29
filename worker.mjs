// Cloudflare Worker: /api/vt och /api/sl (realtid), /api/trv (tåg, Trafiklab Realtime) samt resenärernas bidrag och statistik (lib/ugc.mjs)
// och inspelade promenader med bilder (lib/walks_ugc.mjs) och egna platsberättelser med röst/foto/film (lib/place_stories.mjs)
// hanteras av lib/, allt annat serveras från public/.
import * as vt from "./lib/vt.mjs";
import * as sl from "./lib/sl.mjs";
import * as ugc from "./lib/ugc.mjs";
import * as trv from "./lib/trv.mjs";
import * as rt from "./lib/rt.mjs";
import * as walks from "./lib/walks_ugc.mjs";
import * as ps from "./lib/place_stories.mjs";

export default {
  async fetch(request, env, ctx) {
    const { pathname } = new URL(request.url);
    if (pathname === "/api/vt") return vt.handle(request, env);
    if (pathname === "/api/sl") return sl.handle(request, env);
    if (pathname === "/api/trv") return trv.handle(request, env);
    if (pathname === "/api/rt") return rt.handle(request, env);
    if (pathname === "/api/walk" || pathname === "/api/walk/photo" || pathname === "/api/walk/route" || pathname.startsWith("/api/admin/walk")) return walks.handle(request, env, ctx);
    if (pathname === "/api/ps" || pathname.startsWith("/api/ps/") || pathname === "/api/admin/ps") return ps.handle(request, env, ctx);
    if (["/api/feedback", "/api/ugc", "/api/stories", "/api/hit", "/api/rate", "/api/ratings", "/api/listen", "/api/admin", "/api/hl", "/api/vote", "/api/feedback/audio", "/api/admin/fbaudio"].includes(pathname)) return ugc.handle(request, env, ctx);
    return env.ASSETS.fetch(request);
  },
};
