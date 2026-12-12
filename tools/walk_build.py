"""Bygger promenaderna (guidade promenader till fots) och lägger in dem i public/data.

Körs efter gtfs_build.py (före enrich.py) i den nattliga GitHub Action, och går att köra lokalt:

  python3 tools/walk_build.py

Underlag: tools/walks/<id>.json (format i tools/walks/README.md).
Gångvägen räknas fram med OSRM för fotgängare (routing.openstreetmap.de, OpenStreetMap-data) och bilderna
hämtas från Wikimedia Commons via de Wikipedia-artiklar punkterna bygger på (samma regler som wiki_images.py:
bara fria licenser, med fotograf). Båda sparas i tools/walks/cache.json så att bygget inte frågar igen.
Går en uppslagning inte att göra blir vägen raka linjer mellan punkterna och punkten utan bild.
"""
import json, math, os, re, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
WALKS = os.path.join(HERE, "walks")
CACHE = os.path.join(WALKS, "cache.json")
sys.path.insert(0, HERE)
UA = {"User-Agent": "hoppa-pa-promenader/1.0 (open source travel guide prototype)"}
SPEED_KMH = 4.2            # promenadtakt inklusive små stopp
COLOR = ["#2f6b4f", "#ffffff"]
GHOST_COLOR = ["#3b2f5c", "#ffffff"]
JUL_COLOR = ["#b3262d", "#ffffff"]

def slug(s):
    import unicodedata
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))

def length_m(route):
    return sum(dist(a, b) for a, b in zip(route, route[1:]))

def foot_route(pts):
    coords = ";".join(f"{lon},{lat}" for lat, lon in pts)
    url = f"https://routing.openstreetmap.de/routed-foot/route/v1/foot/{coords}?overview=full&geometries=geojson"
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                j = json.load(r)
            if j.get("code") == "Ok":
                return [[round(la, 6), round(lo, 6)] for lo, la in j["routes"][0]["geometry"]["coordinates"]]
        except Exception as e:
            print("  gångväg: försöker igen:", e); time.sleep(5 * (k + 1))
    return None

def _seg_dist(p, a, b, k):
    ax, ay = a[1] * k, a[0]; bx, by = b[1] * k, b[0]; px, py = p[1] * k, p[0]
    dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, ((px - ax) * dx + (py - ay) * dy) / L))
    return math.hypot(px - ax - t * dx, py - ay - t * dy) * 111320

def near_route(p, route):
    k = math.cos(math.radians(p[0]))
    return min(_seg_dist(p, route[i], route[i + 1], k) for i in range(len(route) - 1)) if len(route) > 1 else 1e9

# punkter man ska gå till, stå på eller gå längs (enligt texten eller namnet) är alltid vägpunkter
GO_HERE = re.compile(r"\b(gå (in|upp|ner|ut|fram|längs|över|runt|till|genom|uppför|nedför)|ta trappan|ta hissen|ställ dig|stanna (vid|på|här)|nu står (du|vi)|du står|klättra|kliv (upp|in|ut)|sätt dig|följ (stigen|gången|kajen|vägen)|längs (stigen|gången|kajen|promenad))", re.I)
GO_NAME = re.compile(r"(gatan|gata|vägen|gränd|gången|stigen|backen|trappan|terrass|berget|bergen|kullen|utsikt|udde|udden|bron|kajen|strand|bryggan|holmen|lunden|parken|torget|torg|platsen|plan)\b", re.I)

def must_visit(p):
    return bool(GO_NAME.search(p.get("name", "")) or GO_HERE.search(p.get("story", "")[:260]))

def smart_route(ll, cache, tag="", via=None, near=80, gain=40):
    """Gångväg genom punkterna – men utan onödiga vändningar.
    En sevärdhets koordinat ligger ofta mitt i ett hus eller på en gård; att tvinga vägen exakt dit ger
    "fram och tillbaka"-stumpar. Passerar vägen förbi utan punkten ändå inom `near` meter och sparar minst
    `gain` meter, så släpps den som vägpunkt (guiden berättar ändå när man är närmast).
    via = {index: True (alltid via) | False (aldrig via)} från promenadfilen."""
    via = via or {}
    def R(pts):
        key = tag + "|" + "|".join(f"{a:.5f},{b:.5f}" for a, b in pts)
        r = cache["routes"].get(key)
        if not r:
            r = foot_route(pts)
            if r: cache["routes"][key] = r; time.sleep(0.15)
        return r
    keep = list(range(len(ll)))
    i = 1
    while i < len(keep) - 1:
        a, k, b = keep[i - 1], keep[i], keep[i + 1]
        if via.get(k) is True: i += 1; continue
        if via.get(k) is False: keep.pop(i); continue
        byp, thr = R([ll[a], ll[b]]), R([ll[a], ll[k], ll[b]])
        if byp and thr and near_route(ll[k], byp) <= near and length_m(thr) - length_m(byp) >= gain:
            keep.pop(i); continue
        i += 1
    return R([ll[j] for j in keep]), keep

def walk_route(pts, cache):
    """Promenadens gångväg: (route, vägpunkter, namn på punkter som passeras på avstånd)."""
    ll = [(p["lat"], p["lon"]) for p in pts]
    # "through": [[lat, lon], …] på en punkt = gatupunkter vägen ska gå via på väg dit (för att slippa gå samma väg tillbaka)
    rl, via, own = [], {}, []
    for i, p in enumerate(pts):
        for q in p.get("through", []):
            via[len(rl)] = True; rl.append(tuple(q)); own.append(None)
        if "via" in p or must_visit(p): via[len(rl)] = p["via"] if "via" in p else True
        rl.append(ll[i]); own.append(i)
    route, kept = smart_route(rl, cache, "w", via)
    return route, [list(rl[j]) for j in kept], [pts[own[j]]["name"] for j in range(len(rl)) if own[j] is not None and j not in kept]

def images_for(titles, cache):
    """Wikipedia-titel → [bild] (Commons, fri licens). Bara titlar som inte redan slagits upp frågas efter."""
    todo = [] if os.environ.get("WALK_NO_IMAGES") else [t for t in titles if t not in cache]
    if todo:
        try:
            from wiki_images import wikidata_images, commons, clean, FREE
            page = wikidata_images(todo)
            info = {}
            files = sorted(set(page.values()))
            for i in range(0, len(files), 50):
                q = commons({"action": "query", "prop": "imageinfo", "iiprop": "url|extmetadata|size", "iiurlwidth": "1280",
                             "titles": "|".join("File:" + f for f in files[i:i + 50])})
                nm = {n["to"]: n["from"] for n in q.get("query", {}).get("normalized", [])}
                for p in q.get("query", {}).get("pages", []):
                    ii = (p.get("imageinfo") or [{}])[0]; m = ii.get("extmetadata", {})
                    lic = clean(m.get("LicenseShortName", {}).get("value", ""))
                    if not lic or not FREE.match(lic) or (ii.get("width") or 0) < 700: continue
                    name = nm.get(p["title"], p["title"]).split(":", 1)[1]
                    info[name] = {"src": ii.get("thumburl") or ii.get("url"), "credit": (clean(m.get("Artist", {}).get("value", "")) or "Okänd")[:80],
                                  "license": lic, "page": ii.get("descriptionurl", ""), "title": clean(m.get("ObjectName", {}).get("value", ""))[:100]}
            for t in todo:
                f = page.get(t)
                if f in info: cache[t] = [info[f]]
                elif page: cache[t] = []        # uppslaget lyckades men artikeln saknar fri bild; tomt svar = strypt, försök igen nästa gång
        except Exception as e:
            print("  bilder: kunde inte hämta:", e)
    return cache

def stop_lines(city, name):
    """Linjer (turer) som stannar vid hållplatsen, för "Promenad härifrån" och sökningen."""
    p = os.path.join(DATA, f"lines-{slug(city)}.json")
    if not os.path.exists(p): return []
    lines = json.load(open(p, encoding="utf8"))
    return sorted(k for k, v in lines.items() if name in v.get("n", []))

MORE = None
def more_cards(city, name):
    global MORE
    if MORE is None:
        mp = os.path.join(HERE, "more.json")
        MORE = json.load(open(mp, encoding="utf8")) if os.path.exists(mp) else {}
    return MORE.get(f"{city}|{name}", [])

# Utforska-platser som ligger precis vid gångvägen läses upp på vägen mellan punkterna, så att promenaden inte blir tyst
# i flera hundra meter. Bara platser nära vägen och en bit från punkter och andra titta-ut, högst en per 150 m.
PLACES = None
def _dm(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))
def _seg(p, a, b):
    kx = 111320 * math.cos(math.radians(p[0])); ky = 110540
    ax, ay = (a[1] - p[1]) * kx, (a[0] - p[0]) * ky; bx, by = (b[1] - p[1]) * kx, (b[0] - p[0]) * ky
    dx, dy = bx - ax, by - ay; L = dx * dx + dy * dy
    t = 0 if L == 0 else max(0, min(1, -(ax * dx + ay * dy) / L))
    return math.hypot(ax + t * dx, ay + t * dy)
def bonus_looks(w, route, stops, looks, near=50, gap=110, maxn=14):
    global PLACES
    if PLACES is None:
        pp = os.path.join(HERE, "explore_places.json")
        PLACES = json.load(open(pp, encoding="utf8")) if os.path.exists(pp) else {}
    have = [(x["lat"], x["lon"]) for x in stops] + [(x["lat"], x["lon"]) for x in looks]
    names = {re.sub(r"\W", "", x["name"].lower()) for x in stops}
    cand = []
    for p in PLACES.get(w["city"], []):
        q = (p["lat"], p["lon"])
        if not p.get("story") or re.sub(r"\W", "", p["name"].lower()) in names: continue
        if any(_dm(q, h) < 70 for h in have): continue
        d = min(_seg(q, route[i], route[i + 1]) for i in range(len(route) - 1))
        if d <= near: cand.append((d, p))
    cand.sort(key=lambda x: x[0])
    out = []
    for d, p in cand:
        q = (p["lat"], p["lon"])
        if any(_dm(q, (o["lat"], o["lon"])) < gap for o in out): continue
        x = {"id": w["id"] + "-x-" + re.sub(r"\W+", "-", p["name"].lower()).strip("-")[:40], "lat": p["lat"], "lon": p["lon"], "r": 50,
             "title": p["name"], "bonus": True, "text": p["name"] + ". " + p["story"].strip(), "dur": round((len(p["name"]) + len(p["story"])) / 14, 1)}
        if p.get("story_en"): x["text_en"] = p["name"] + ". " + p["story_en"].strip()
        out.append(x)
        if len(out) >= maxn: break
    return out

def build(w, cache):
    pts = w["points"]
    ll = [(p["lat"], p["lon"]) for p in pts]
    route, wps, passed = walk_route(pts, cache)
    if not route: route = [[round(a, 6), round(b, 6)] for a, b in ll]; wps = [list(p) for p in ll]; print("  raka linjer för", w["id"])
    elif passed: print("  ", w["id"], "– vägen passerar förbi i stället för exakt till:", passed)
    titles = sorted({t for p in pts + w.get("looks", []) for t in p.get("src", []) if not t.startswith("http")})
    images_for(titles, cache["images"])
    km = length_m(route) / 1000
    talk = sum(len(p.get("story", "")) for p in pts) / 14 / 60            # minuter uppläsning
    minutes = round(km / SPEED_KMH * 60 + talk * 0.5 + len(pts) * 1.5)
    stops = []
    for p in pts:
        st = {"name": p["name"], "lat": p["lat"], "lon": p["lon"], "story": p["story"].strip(), "dur": round(len(p["story"]) / 14, 1), "tips": []}
        if p.get("story_en"): st["story_en"] = p["story_en"].strip()
        if p.get("kids"): st["kids"] = {"t": p["kids"].get("t", ""), "q": ""}
        if p.get("kids", {}).get("t_en"): st["kids"]["t_en"] = p["kids"]["t_en"]
        if p.get("quiz"): st["quiz"] = p["quiz"]                                  # skattjakt-fråga
        imgs = []
        for t in p.get("src", []):
            for im in cache["images"].get(t, []):
                if im["src"] not in {x["src"] for x in imgs}: imgs.append(im)
        if imgs: st["images"] = imgs[:2]
        if p.get("src"): st["src"] = p["src"]
        more = p.get("more") or more_cards(w["city"], p["name"])       # egna Läs mer-kort, annars hållplatsens
        if more: st["more"] = more
        stops.append(st)
    # titta ut längs vägen: korta saker att spana efter mellan punkterna (samma funktion som på bussen)
    looks = []
    for k, L in enumerate(w.get("looks", [])):
        x = {"id": L.get("id") or f"{w['id']}-{k}", "lat": L["lat"], "lon": L["lon"], "r": L.get("r", 60),
             "text": L["text"].strip(), "dur": round(len(L["text"]) / 14, 1)}
        if L.get("text_en"): x["text_en"] = L["text_en"].strip()
        if L.get("title"): x["title"] = L["title"]
        imgs = [im for t_ in L.get("src", []) for im in cache["images"].get(t_, [])]
        if imgs: x["images"] = imgs[:1]
        looks.append(x)
    if not w.get("ghost") and not w.get("season"): looks += bonus_looks(w, route, stops, looks)
    color = JUL_COLOR if w.get("season") == "jul" else GHOST_COLOR if w.get("ghost") else COLOR
    # start och mål: en hållplats om promenaden börjar vid en, annars första och sista punkten
    start = w.get("start", {}).get("stop") or w.get("start", {}).get("name") or pts[0]["name"]
    end = w.get("end", {}).get("stop") or w.get("end", {}).get("name") or pts[-1]["name"]
    t = {"id": w["id"], "group": w["id"], "city": w["city"], "mode": "walk", "line": "", "badge": "🎄" if w.get("season") == "jul" else "👻" if w.get("ghost") else "🚶", "season": w.get("season", ""),
         "label": w["title"], "title": w["title"], "title_en": w.get("title_en", w["title"]),
         "teaser": w.get("teaser", ""), "teaser_en": w.get("teaser_en", ""),
         "pitch": w.get("pitch", w.get("teaser", "")), "pitch_en": w.get("pitch_en", w.get("teaser_en", "")),
         "highlights": w.get("highlights", []), "highlights_en": w.get("highlights_en", []),
         "themes": w.get("themes", []), "tones": w.get("tones", []), "ghost": bool(w.get("ghost")), "kidsOk": bool(w.get("kids")),
         "best_time": w.get("best_time", ""), "best_time_en": w.get("best_time_en", ""),
         "vehicle": "promenad", "vehicleLong": "promenad", "operator": "", "tab": "Promenader", "guide": None,
         "speedKmh": SPEED_KMH, "dwellSec": 25, "route": route, "wps": wps, "stops": stops, "looks": looks,
         "from": start, "to": end, "startNote": w.get("start", {}).get("note", ""), "endNote": w.get("end", {}).get("note", ""),
         "startLines": stop_lines(w["city"], w.get("start", {}).get("stop", "")), "endLines": stop_lines(w["city"], w.get("end", {}).get("stop", "")),
         "km": round(km, 1), "minutes": minutes, "variant": "", "color": color, "access": w.get("access"),
         "source": "Fakta: svenska Wikipedia och Hoppa på:s kunskapsbank. Gångvägen: © OpenStreetMaps bidragsgivare (ODbL), OSRM. Bilder: Wikimedia Commons."}
    return t

def main():
    if not os.path.isdir(WALKS): print("Inga promenader"); return
    cache = json.load(open(CACHE, encoding="utf8")) if os.path.exists(CACHE) else {}
    cache.setdefault("routes", {}); cache.setdefault("images", {})
    walks = []
    for f in sorted(os.listdir(WALKS)):
        if not f.endswith(".json") or f == "cache.json": continue
        w = json.load(open(os.path.join(WALKS, f), encoding="utf8"))
        if len(w.get("points", [])) < 2 or (w.get("draft") and not os.environ.get("WALK_DRAFTS")): continue   # utkast publiceras inte
        walks.append(build(w, cache))
    json.dump(cache, open(CACHE, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    ip = os.path.join(DATA, "index.json"); index = json.load(open(ip, encoding="utf8"))
    index["tours"] = [e for e in index["tours"] if e.get("mode") != "walk"]
    for t in walks:
        json.dump(t, open(os.path.join(DATA, "tours", t["id"] + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        src = next((json.load(open(os.path.join(WALKS, f), encoding="utf8")) for f in os.listdir(WALKS) if f == t["id"] + ".json"), {})
        img = src.get("cover") or next((s["images"][0]["src"] for s in t["stops"] if s.get("images")), "")   # eget omslag går före första bilden
        index["tours"].append({k: t.get(k) for k in ("id", "group", "city", "mode", "line", "badge", "label", "title", "title_en", "teaser", "teaser_en", "pitch", "pitch_en",
                                                     "themes", "tones", "ghost", "kidsOk", "best_time", "best_time_en", "vehicleLong", "from", "to",
                                                     "variant", "color", "tab", "guide", "operator", "km", "minutes", "startLines", "endLines", "access", "season")}
                              | {"guided": len(t["stops"]), "img": img})
    json.dump(index, open(ip, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print("Promenader:", [(t["id"], len(t["stops"]), t["km"], t["minutes"]) for t in walks])

if __name__ == "__main__":
    main()
