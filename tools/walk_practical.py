"""Praktisk info för promenaderna: trappor, toaletter, kaféer längs vägen och ställen att äta vid målet.

Körs efter walk_build.py (före rounds_build.py) i den nattliga GitHub Action, och går att köra lokalt:

  python3 tools/walk_practical.py            # bara promenader vars gångväg ändrats hämtas från Overpass
  python3 tools/walk_practical.py --offline  # använd bara cachen

För varje promenad i public/data/tours (mode "walk", utan "round") hämtas OpenStreetMap-data inom gångvägens
omgivning med en Overpass-fråga. Svaret sparas i tools/walks/practical_cache.json, nyckel <id>|<hash av vägen>,
så att bygget bara frågar igen när en gångväg ändras. Svarar Overpass inte används senast sparade data för
promenaden (även om vägen ändrats), annars hoppas den över. Skriptet misslyckas aldrig bygget.

Resultatet läggs i turens JSON som "practical":
  {"steps":   [{"lat", "lon", "n": antal steg eller null, "m": meter längs vägen, "len": trappans längd i meter,
                "ramp": true om trappan har barnvagnsskena/ramp (OSM ramp, ramp:stroller, ramp:wheelchair)}],
   "toilets": [{"name"?, "lat", "lon", "fee"?: bool, "wheelchair"?: "yes"|"no"|"limited", "m"}],
   "cafes":   [{"name", "lat", "lon", "kind": "cafe"|"bakery"|"ice_cream", "m"}],
   "end":     [{"name", "lat", "lon", "kind": "cafe"|"restaurant"|"ice_cream", "d": meter från målet}],
   "src": "© OpenStreetMaps bidragsgivare (ODbL)"}
"""
import hashlib, json, math, os, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
TOURS = os.path.join(DATA, "tours")
CACHE = os.path.join(HERE, "walks", "practical_cache.json")
UA = {"User-Agent": "hoppa-pa-build"}
MIRRORS = [u for u in [os.environ.get("OVERPASS_URL"), "https://overpass.private.coffee/api/interpreter",
                       "https://overpass-api.de/api/interpreter"] if u]

STEP_R = 8          # trappan ska ligga högst så här nära vägen …
STEP_MEAN = 3      # … och i snitt ligga högst så här långt från den (m); gångvägen följer OSM men inte alltid exakt
STEP_ANGLE = 35     # … och gå åt samma håll (grader), så att trappor under broar och tvärs över vägen inte räknas
TOILET_R = 120
TOILET_MAX = 8
CAFE_R = 60
CAFE_MAX = 8
END_R = 250
MARGIN = 300        # bbox-marginal (m), täcker END_R

# ---------- geometri (lokalt plan, meter) ----------

def xy(lat, lon, lat0):
    return (lon * 111320.0 * math.cos(math.radians(lat0)), lat * 111320.0)

class Line:
    def __init__(self, ll, lat0):
        self.P = [xy(a, b, lat0) for a, b in ll]
        self.cum = [0.0]
        for p, q in zip(self.P, self.P[1:]): self.cum.append(self.cum[-1] + math.dist(p, q))

    def project(self, pt):
        """→ (meter längs linjen, avstånd, segmentindex)"""
        best = (0.0, 1e18, 0)
        px, py = pt
        for i in range(len(self.P) - 1):
            (x1, y1), (x2, y2) = self.P[i], self.P[i + 1]
            if max(x1, x2) < px - best[1] or min(x1, x2) > px + best[1] or max(y1, y2) < py - best[1] or min(y1, y2) > py + best[1]:
                continue
            dx, dy = x2 - x1, y2 - y1; L2 = dx * dx + dy * dy
            t = 0 if L2 == 0 else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / L2))
            d = math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
            if d < best[1]: best = (self.cum[i] + t * math.sqrt(L2), d, i)
        return best

    def heading(self, i):
        (x1, y1), (x2, y2) = self.P[i], self.P[min(i + 1, len(self.P) - 1)]
        return math.atan2(y2 - y1, x2 - x1)

def angle_diff(a, b):
    d = abs(a - b) % math.pi            # riktningen spelar ingen roll (uppför eller nerför)
    return math.degrees(min(d, math.pi - d))

# ---------- Overpass ----------

def route_hash(route):
    return hashlib.sha1(json.dumps([[round(a, 5), round(b, 5)] for a, b in route]).encode()).hexdigest()[:12]

def bbox(route, margin):
    la = [p[0] for p in route]; lo = [p[1] for p in route]
    dla = margin / 111320.0; dlo = margin / (111320.0 * math.cos(math.radians(sum(la) / len(la))))
    return f"{min(la) - dla:.5f},{min(lo) - dlo:.5f},{max(la) + dla:.5f},{max(lo) + dlo:.5f}"

def query(bb):
    return (f"[out:json][timeout:120][bbox:{bb}];"
            "way[highway=steps];out tags geom;"
            '(nwr[amenity~"^(toilets|cafe|restaurant|ice_cream)$"];nwr[shop=bakery];);out tags center;')

KEEP = {"highway", "step_count", "ramp", "ramp:stroller", "ramp:wheelchair", "amenity", "shop", "name", "fee", "wheelchair", "access", "toilets:access", "disused", "opening_hours"}

def slim(j):
    out = []
    for e in j.get("elements", []):
        x = {"type": e["type"], "id": e["id"], "tags": {k: v for k, v in e.get("tags", {}).items() if k in KEEP}}
        if "geometry" in e: x["g"] = [[round(p["lat"], 6), round(p["lon"], 6)] for p in e["geometry"] if p]
        if "lat" in e: x["lat"], x["lon"] = round(e["lat"], 6), round(e["lon"], 6)
        elif "center" in e: x["lat"], x["lon"] = round(e["center"]["lat"], 6), round(e["center"]["lon"], 6)
        out.append(x)
    return out

def fetch(bb):
    q = urllib.parse.urlencode({"data": query(bb)})
    tries = int(os.environ.get("OVERPASS_TRIES", "2"))
    for url in MIRRORS:
        for k in range(tries):
            try:   # GET: överbelastade speglar svarar ofta inte alls på POST men ger ett snabbt fel på GET
                with urllib.request.urlopen(urllib.request.Request(url + "?" + q, headers=UA), timeout=180) as r:
                    j = json.load(r)
                if j.get("remark") and ("error" in j["remark"].lower() or "timed out" in j["remark"].lower()):
                    raise RuntimeError(j["remark"][:120])
                return slim(j)
            except Exception as e:
                print(f"  overpass {url.split('/')[2]}: {str(e)[:120]}")
                time.sleep(min(60, 10 * (k + 1)))
    return None

# ---------- urval ----------

def find_steps(els, line, lat0):
    found = []
    for e in els:
        if e["tags"].get("highway") != "steps" or len(e.get("g", [])) < 2: continue
        W = [xy(a, b, lat0) for a, b in e["g"]]
        wlen = sum(math.dist(p, q) for p, q in zip(W, W[1:]))
        # gå längs trappan meter för meter: hur mycket av den följer gångvägen (nära och åt samma håll)?
        cov, hits = 0.0, []
        for p, q in zip(W, W[1:]):
            L = math.dist(p, q)
            if L == 0: continue
            h = math.atan2(q[1] - p[1], q[0] - p[0]); n = max(1, int(L))
            for k in range(n):
                t = (k + 0.5) / n; pt = (p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1]))
                s, d, i = line.project(pt)
                if d <= STEP_R and angle_diff(h, line.heading(i)) <= STEP_ANGLE:
                    cov += L / n; hits.append((s, pt, d))
        # gångvägen följer OSM:s noder, så en trappa som används täcks nästan helt; korta trappor (1–2 m) räknas också
        if cov < 0.5 or cov < min(0.6 * wlen, 20): continue
        # … och ligger mitt på den: en trappa bredvid trottoaren (t.ex. två trappor på var sin sida om en gata) ligger
        # 3–8 m ut, medan en trappa som gångvägen går i oftast ligger på 0–2 m
        if sum(h[2] for h in hits) / len(hits) > STEP_MEAN: continue
        s, pt, _ = hits[len(hits) // 2]
        lon = pt[0] / (111320.0 * math.cos(math.radians(lat0))); lat = pt[1] / 111320.0
        n = e["tags"].get("step_count", "")
        ramp = any(e["tags"].get(k) == "yes" for k in ("ramp", "ramp:stroller", "ramp:wheelchair"))
        found.append({"lat": round(lat, 6), "lon": round(lon, 6), "n": int(n) if n.isdigit() else None, "m": round(s),
                      "len": max(1, round(cov)), "ramp": ramp, "_s0": min(h[0] for h in hits), "_s1": max(h[0] for h in hits)})
    # en trappa som delats i flera OSM-vägar (vilplan, olika material) blir en; två parallella trappor
    # på samma sträcka (överlappar längs vägen) räknas som en, med den största
    found.sort(key=lambda x: x["_s0"])
    merged = []
    for f in found:
        if merged and f["_s0"] - merged[-1]["_s1"] < 15:
            m = merged[-1]
            if f["_s0"] < m["_s1"] - 1:
                m["n"] = max(m["n"], f["n"]) if m["n"] is not None and f["n"] is not None else (m["n"] or f["n"])
                m["len"] = max(m["len"], f["len"]); m["ramp"] = m["ramp"] or f["ramp"]
            else:
                m["n"] = m["n"] + f["n"] if m["n"] is not None and f["n"] is not None else None
                m["len"] += f["len"]; m["ramp"] = m["ramp"] and f["ramp"]
            m["_s1"] = max(m["_s1"], f["_s1"])
        else: merged.append(f)
    return [{k: v for k, v in f.items() if not k.startswith("_")} for f in merged]

def poi(e):
    t = e["tags"]
    if "lat" not in e or t.get("disused") == "yes": return None
    if t.get("access") in ("private", "no", "customers") or t.get("toilets:access") in ("private", "no", "customers"): return None
    return t

def spread(items, total, cap):
    """Högst cap ställen, jämnt utspridda längs vägen: det närmaste i varje del av vägen först."""
    if len(items) <= cap: return items
    bins = {}
    for it in sorted(items, key=lambda x: x["_d"]):
        bins.setdefault(min(cap - 1, int(it["m"] / (total / cap or 1))), it)
    pick = list(bins.values())
    for it in sorted(items, key=lambda x: x["_d"]):
        if len(pick) >= cap: break
        if it not in pick: pick.append(it)
    return pick

def practical(route, els):
    lat0 = sum(p[0] for p in route) / len(route)
    line = Line(route, lat0)
    total = line.cum[-1]
    toilets, cafes, end = [], [], []
    ex, ey = line.P[-1]
    for e in els:
        t = poi(e)
        if t is None: continue
        am = t.get("amenity") or ("bakery" if t.get("shop") == "bakery" else None)
        if not am or am == "steps": continue
        p = xy(e["lat"], e["lon"], lat0)
        name = (t.get("name") or "").strip()
        if am in ("cafe", "restaurant", "ice_cream", "bakery") and name:
            dend = math.hypot(p[0] - ex, p[1] - ey)
            if dend <= END_R and am != "bakery":
                end.append({"name": name, "lat": e["lat"], "lon": e["lon"], "kind": am, "d": round(dend)})
        if am == "toilets":
            s, d, _ = line.project(p)
            if d > TOILET_R: continue
            x = {"lat": e["lat"], "lon": e["lon"], "m": round(s), "_d": d}
            if name: x = {"name": name} | x
            if t.get("fee") in ("yes", "no"): x["fee"] = t["fee"] == "yes"
            if t.get("wheelchair") in ("yes", "no", "limited"): x["wheelchair"] = t["wheelchair"]
            toilets.append(x)
        elif am in ("cafe", "ice_cream", "bakery") and name:
            s, d, _ = line.project(p)
            if d <= CAFE_R: cafes.append({"name": name, "lat": e["lat"], "lon": e["lon"], "kind": am, "m": round(s), "_d": d})
    # samma toalett inlagd två gånger (nod + byggnad) eller flera bås bredvid varandra: behåll en
    tl = []
    for x in sorted(toilets, key=lambda x: x["_d"]):
        if all(math.hypot((x["lat"] - y["lat"]) * 111320, (x["lon"] - y["lon"]) * 111320 * math.cos(math.radians(lat0))) > 25 for y in tl):
            tl.append(x)
    tl = spread(tl, total, TOILET_MAX)
    seen, cl = set(), []
    for x in sorted(cafes, key=lambda x: x["_d"]):
        if x["name"].lower() not in seen: seen.add(x["name"].lower()); cl.append(x)
    cl = spread(cl, total, CAFE_MAX)
    seen, el = set(), []
    for x in sorted(end, key=lambda x: x["d"]):
        if x["name"].lower() not in seen and len(el) < 3: seen.add(x["name"].lower()); el.append(x)
    clean = lambda L: [{k: v for k, v in x.items() if not k.startswith("_")} for x in sorted(L, key=lambda x: x["m"])]
    return {"steps": find_steps(els, line, lat0), "toilets": clean(tl), "cafes": clean(cl), "end": el,
            "src": "© OpenStreetMaps bidragsgivare (ODbL)"}

# ---------- huvudprogram ----------

def dist_m(a, b):
    lat0 = math.radians((a[0] + b[0]) / 2)
    return math.hypot((b[1] - a[1]) * 111320 * math.cos(lat0), (b[0] - a[0]) * 111320)

def walk_tours():
    ip = os.path.join(DATA, "index.json")
    ids = []
    if os.path.exists(ip):
        ids = [e["id"] for e in json.load(open(ip, encoding="utf8")).get("tours", []) if e.get("mode") == "walk" and not e.get("round")]
    for i in ids:
        p = os.path.join(TOURS, i + ".json")
        if not os.path.exists(p): continue
        t = json.load(open(p, encoding="utf8"))
        if t.get("mode") == "walk" and not t.get("round") and len(t.get("route", [])) >= 2: yield p, t

def near(els, route):
    """Släng det som ligger långt från vägen (bboxen kan vara stor för diagonala vägar), så blir cachen mindre."""
    lat0 = route[0][0]; line = Line(route, lat0)
    out = []
    end = xy(route[-1][0], route[-1][1], lat0)
    for e in els:
        if e["tags"].get("amenity") == "restaurant":       # restauranger visas bara vid målet
            if "lat" in e and math.dist(xy(e["lat"], e["lon"], lat0), end) <= END_R + 30: out.append(e)
            continue
        pts = e.get("g") or [[e["lat"], e["lon"]]] if ("g" in e or "lat" in e) else []
        r = 40 if e["tags"].get("highway") == "steps" else max(TOILET_R, END_R) + 10
        if any(line.project(xy(a, b, lat0))[1] <= r for a, b in pts): out.append(e)
    return out

def save(cache):
    """En rad per promenad, så att git-diffen bara visar de promenader som ändrats."""
    with open(CACHE, "w", encoding="utf8") as f:
        f.write("{\n" + ",\n".join(json.dumps(k, ensure_ascii=False) + ":" + json.dumps(cache[k], ensure_ascii=False, separators=(",", ":"))
                                    for k in sorted(cache)) + "\n}\n")

def main():
    offline = "--offline" in sys.argv
    cache = json.load(open(CACHE, encoding="utf8")) if os.path.exists(CACHE) else {}
    used, changed, n, walk_ids = set(), False, 0, set()
    # promenader som börjar nära målet, för "Orka mer?" när man är framme
    starts = [(t["id"], t["city"], (t["stops"][0]["lat"], t["stops"][0]["lon"])) for _, t in walk_tours()]
    for path, t in walk_tours():
        walk_ids.add(t["id"])
        end = (t["stops"][-1]["lat"], t["stops"][-1]["lon"])
        nxt = sorted((round(dist_m(end, ll)), wid) for wid, city, ll in starts if wid != t["id"] and city == t["city"])
        t["next_walks"] = [{"id": wid, "d": d} for d, wid in nxt if d <= 900][:2]
        key = f"{t['id']}|{route_hash(t['route'])}"
        els = cache.get(key)
        if els is None and not offline:
            print("Overpass:", t["id"])
            els = fetch(bbox(t["route"], MARGIN))
            if els is not None: els = near(els, t["route"])
            if els is not None:
                cache[key] = els; changed = True
                save(cache)          # efter varje svar, så att ett avbrutet bygge inte behöver fråga om
            time.sleep(2)
        if els is None:          # inget svar: senast sparade data för promenaden, om någon finns
            old = [k for k in cache if k.split("|")[0] == t["id"]]
            if old: key = old[-1]; els = cache[key]; print("  använder äldre data för", t["id"])
        if els is None:
            print("  ingen praktisk info för", t["id"])
            json.dump(t, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":")); continue
        used.add(key)
        t["practical"] = practical(t["route"], els)
        json.dump(t, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        n += 1
        pr = t["practical"]
        print(f"  {t['id']}: trappor {len(pr['steps'])}, toaletter {len(pr['toilets'])}, kaféer {len(pr['cafes'])}, vid målet {len(pr['end'])}")
    # rensa bort svar för gamla gångvägar och borttagna promenader
    ids = {k.split("|")[0] for k in used}
    stale = [k for k in cache if k not in used and (k.split("|")[0] in ids or k.split("|")[0] not in walk_ids)]
    if walk_ids:
        for k in stale: del cache[k]; changed = True
    if changed: save(cache)
    print("Praktisk info:", n, "promenader")

if __name__ == "__main__":
    try: main()
    except Exception as e:           # får aldrig stoppa bygget
        print("::warning::walk_practical misslyckades:", e)
