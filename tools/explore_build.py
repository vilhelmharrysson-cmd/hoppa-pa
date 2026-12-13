#!/usr/bin/env python3
"""Fritt läge ("Utforska"): samlar alla platser med berättelse per stad i en lätt fil.

public/data/explore-<stad>.json = [[namn, lat, lon, tur-id, stoppindex, läge, bild, områdespolygon|null, fotograf · licens], ...]
(de två sista bara när de finns; bilder till punkter som saknar bild läggs till av explore_images.py)
Samma plats som finns i flera turer tas bara med en gång (promenad > runda > spårvagn/båt/tåg > buss).
Själva texten och ljudet hämtas från turen när man lyssnar, så filen hålls liten och alltid aktuell.

Turernas texter är skrivna för en bestämd väg ("Strax kör vi upp på Västerbron"). tools/free_overrides.json har
handgranskade fristående versioner; för övriga gör free_text.py en fristående
version, som läggs i turens hållplats som "free"/"free_en" när den skiljer sig från berättelsen; google_audio.py och
piper_audio.py spelar in den ("free_audio"/"free_audio_en"). Blir för lite kvar tas platsen inte med i fritt läge.

Fristående platser som inte berättas på någon tur (tools/explore_places.json) läggs i en egen turfil per stad,
public/data/tours/explore-<stad>.json (finns inte i index.json, så den syns inte bland linjerna). Där spelar
google_audio.py och piper_audio.py in dem som vanliga berättelser, och Utforska hämtar texten därifrån.

Bussens och spårvagnens texter handlar ofta om något bredvid hållplatsen ("Kyrkan med de två tornen här bredvid är
Högalidskyrkan"). I fritt läge ska platsen heta det texten handlar om och ligga där: nämns inte hållplatsen i texten,
väljs det ställe som nämns först bland hållplatsens tips, tools/tip_places.json och svenska Wikipedia-artiklar med
koordinater inom 3 km (geosökningen sparas i tools/explore_geo.json). Hittas inget tas platsen inte med.
"""
import hashlib, json, math, os, re, sys, time, urllib.error, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from free_text import free

DATA = os.path.join(os.path.dirname(__file__), "..", "public", "data")
SLUG = {"Göteborg": "goteborg", "Stockholm": "stockholm"}
GEO_CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "explore_geo.json")
GAZ = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "tip_places.json"), encoding="utf8"))
UA = {"User-Agent": "hoppa-pa-utforska/1.0 (open source travel guide prototype)"}
RANK = {"walk": 0, "round": 1, "tram": 2, "boat": 2, "train": 3, "bus": 4, "place": 6}
PLACES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "explore_places.json")
# handgranskade fristående texter: {sha1(story)[:12]: {"sv": text|None, "en": text}} – går före free_text.py,
# och "sv": None betyder att berättelsen inte går att göra fristående (platsen visas då inte i fritt läge)
OVERRIDES = os.path.join(os.path.dirname(os.path.abspath(__file__)), "free_overrides.json")
OV = json.load(open(OVERRIDES, encoding="utf8")) if os.path.exists(OVERRIDES) else {}
# områden (ö, stadsdel, park …) med gräns från OpenStreetMap: {stad: {namn: {"poly": [[lat, lon], …], "osm": "way/1"}}}
# – i appen är man "vid" ett område så fort man är innanför gränsen (tools/explore_areas.json)
_load = lambda f: json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), f), encoding="utf8")) \
    if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), f)) else {}
AREAS = _load("explore_areas.json")
# längre berättelser: {stad: {namn: {"sv", "en", "main"}}} – "deep"/"deep_en" på hållplatsen (Berätta mer i appen);
# med "main": true blir den långa texten platsens huvudberättelse (för områden: allt om ön när man kliver iland)
DEEP = _load("explore_deep.json")
# rättade positioner (kontroll mot OpenStreetMap): {stad: {namn: [lat, lon]}}
FIX = _load("explore_fix.json")

def inside(poly, la, lo):
    c = False
    for i in range(len(poly)):
        (ya, xa), (yb, xb) = poly[i], poly[i - 1]
        if (ya > la) != (yb > la) and lo < (xb - xa) * (la - ya) / (yb - ya) + xa: c = not c
    return c

def near_poly(poly, la, lo, m=400):
    return inside(poly, la, lo) or min(dist((la, lo), q) for q in poly) <= m

def apply_deep(keep, city):
    """Lägger "deep"/"deep_en" (och för "main" även "free"/"free_en") på de hållplatser som blev kvar i fritt läge,
    och tar bort gamla från hållplatser som inte längre har någon."""
    want = {}
    for p in keep:
        d = DEEP.get(city, {}).get(p[1])
        if d and d.get("sv"): want[(p[4], p[5])] = d
    for f in os.listdir(os.path.join(DATA, "tours")):
        fp = os.path.join(DATA, "tours", f)
        t = json.load(open(fp, encoding="utf8"))
        if t.get("city") != city: continue
        changed = False
        for i, st in enumerate(t.get("stops", [])):
            d = want.get((t["id"], i))
            new = {"deep": None, "deep_en": None}
            if d:
                if d.get("main"):
                    for k, v in (("free", d["sv"]), ("free_en", d.get("en"))):
                        if v and st.get(k) != v:
                            st[k] = v; st.pop(k.replace("free", "free_audio"), None); changed = True
                else:
                    new = {"deep": d["sv"], "deep_en": d.get("en")}
            for k, v in new.items():
                if st.get(k) != v:
                    if v: st[k] = v
                    else: st.pop(k, None)
                    st.pop(k.replace("deep", "deep_audio"), None); changed = True
        if changed: json.dump(t, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))

def own_places(items):
    """tools/explore_places.json → en turfil per stad med en "hållplats" per plats (sist i rangordningen)."""
    src = json.load(open(PLACES, encoding="utf8")) if os.path.exists(PLACES) else {}
    for city, slug in SLUG.items():
        tid = "explore-" + slug
        fp = os.path.join(DATA, "tours", tid + ".json")
        stops = []
        for pl in src.get(city, []):
            st = {"name": pl["name"], "lat": round(pl["lat"], 6), "lon": round(pl["lon"], 6), "story": pl["story"],
                  "dur": round(len(pl["story"]) / 14, 1)}
            if pl.get("story_en"): st["story_en"] = pl["story_en"]
            if pl.get("images"): st["images"] = pl["images"]
            stops.append(st)
        if not stops:
            if os.path.exists(fp): os.remove(fp)
            continue
        t = {"id": tid, "group": tid, "city": city, "mode": "place", "guide": None, "route": [], "stops": stops, "looks": []}
        json.dump(t, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        for i, st in enumerate(stops):
            items.append((city, RANK["place"], tid, i, "place", {k: st.get(k) for k in ("name", "lat", "lon", "tips", "images")}, st["story"]))

def norm(n):
    return re.sub(r"[^a-zåäöé0-9]+", " ", re.sub(r"\(.*?\)", "", (n or "").lower())).strip()

def dist(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)

NEAR = {}
USED = set()
WANT = set()
def _geosearch(cell):
    lat, lon = (float(x) for x in cell.split(","))
    url = "https://sv.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
        {"action": "query", "list": "geosearch", "gscoord": f"{lat:.3f}|{lon:.3f}", "gsradius": 4000, "gslimit": 500, "format": "json"})
    for n in range(5):
        try:
            j = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
            time.sleep(1)                                   # en fråga i taget, Wikimedias riktlinjer för API-anrop
            return cell, [[g["title"], round(g["lat"], 5), round(g["lon"], 5)] for g in j["query"]["geosearch"]]
        except urllib.error.HTTPError as e:
            if e.code != 429: time.sleep(3 * (n + 1)); continue
            time.sleep(min(120, int(e.headers.get("Retry-After") or 30)))
        except Exception:
            time.sleep(3 * (n + 1))
    return cell, None

def cell_of(lat, lon):
    return f"{round(lat * 100) / 100:.2f},{round(lon * 50) / 50:.2f}"     # ~1 km-rutor; sökradien 4 km täcker 3 km från hållplatsen

def wiki_prefetch(cells):
    """Svenska Wikipedia-artiklar med koordinater runt varje ruta, en fråga i taget (högst 20 minuter per körning)."""
    todo = sorted(set(cells) - set(NEAR))
    if not todo: return
    print("  Wikipedia: slår upp", len(todo), "rutor", flush=True)
    t0, fails = time.time(), 0
    for cell in todo:
        if time.time() - t0 > 1200 or fails >= 10: break      # resten tas nästa natt (platserna väntar så länge)
        NEAR[cell] = _geosearch(cell)[1]
        fails = fails + 1 if NEAR[cell] is None else 0

def wiki_near(lat, lon):
    return NEAR.get(cell_of(lat, lon))          # None = uppslagningen misslyckades eller är inte gjord

def mention(name, text):
    """Var i texten namnet nämns (som egennamn, hela ordet), annars -1."""
    n = re.sub(r"\s*\(.*?\)", "", name.split(",")[0]).strip()
    if len(n) < 4 or n not in text: return -1        # snabb koll först; regexen bara när namnet finns i texten
    m = re.search(r"(?<![\wåäöÅÄÖé])" + re.escape(n) + r"(?![\wåäöé])", text)
    return m.start() if m else -1

def own_name(name, text):
    ws = [w for w in re.findall(r"[A-Za-zÅÄÖåäöéÉü]+", re.sub(r"\(.*?\)", "", name)) if len(w) >= 4]
    return any(re.search(r"(?<![\wåäö])" + re.escape(w) + r"(?![\wåäö])", text, re.I) for w in ws)

def subject(s, city, text, cache, wiki=True):
    """(namn, lat, lon) för det texten handlar om; hållplatsen själv om den nämns, None om inget hittas."""
    here = (s["lat"], s["lon"])
    if own_name(s["name"], text): return s["name"], s["lat"], s["lon"]
    cand = [(tp[0], tp[2], tp[3]) for tp in s.get("tips", []) if len(tp) >= 4 and isinstance(tp[2], (int, float))]
    cand += [(k.split("|", 1)[1], v[0], v[1]) for k, v in GAZ.items() if k.startswith(city + "|")]
    key = f"{s['lat']:.4f},{s['lon']:.4f}|" + hashlib.sha1(text.encode()).hexdigest()[:10]
    if key in cache:
        USED.add(key); return cache[key] and tuple(cache[key])
    def pick(cand):
        best = None
        for n, la, lo in cand:
            i = mention(n, text)
            if i < 0 or dist(here, (la, lo)) > 3000: continue
            clean = re.sub(r"\s*\(.*?\)", "", n.split(",")[0]).strip()
            if best is None or i < best[0] or (i == best[0] and len(clean) > len(best[1])): best = (i, clean, la, lo)
        return best
    # tips och kända platser först; nämns ingen av dem redan i första meningen frågas även Wikipedia (tidigast nämnt vinner)
    best, near = pick(cand), []
    first = len(re.split(r"(?<=[.!?])\s", text, 1)[0])
    if not best or best[0] >= first:
        if not wiki: WANT.add(cell_of(s["lat"], s["lon"])); return "?"
        near = wiki_near(s["lat"], s["lon"])
        best = pick(cand + [tuple(x) for x in near or []])
    res = best and (best[1], round(best[2], 5), round(best[3], 5))
    if near is not None: cache[key] = res and list(res); USED.add(key)   # sparas bara när Wikipedia svarade
    return res

def _starts(a, b):
    """Namnet b börjar med hela namnet a ("capitol" / "capitol vid skanstorget", "röda sten" / "röda sten konsthall")."""
    return len(a) >= 4 and a != b and b.startswith(a + " ")

def drop_contained(keep, m=25):
    """Samma plats från olika turer under olika namn: ligger två platser inom 25 m, är minst den ena från en promenad
    eller runda (handskriven punkt) och den andra inte fristående, och börjar det ena namnet med det andra, behålls
    bara den högst rankade (promenad före runda före spårvagn …). Fristående platser (tools/explore_places.json)
    jämförs inte här – dubbletter där rensas i filen för hand."""
    out = []
    for p in keep:
        a = norm(p[1])
        if any(dist(p[2:4], q[2:4]) < m and "place" not in (p[6], q[6]) and "walk" in (p[6], q[6])
               and (_starts(a, norm(q[1])) or _starts(norm(q[1]), a)) for q in out): continue
        out.append(p)
    return out

def spread(keep, near=3.0, r=8.0):
    """Olika platser på exakt samma punkt (t.ex. två saker i samma hus) flyttas isär några meter i en liten ring,
    så att nålarna på kartan inte hamnar ovanpå varandra. Ger [lat, lon] per plats."""
    pos = [[p[2], p[3]] for p in keep]
    done = set()
    for i in range(len(keep)):
        if i in done: continue
        grp = [i] + [j for j in range(i + 1, len(keep)) if j not in done and dist(keep[i][2:4], keep[j][2:4]) < near]
        if len(grp) < 2: continue
        la0, lo0 = keep[i][2], keep[i][3]
        for k, j in enumerate(grp):
            ang = 2 * math.pi * k / len(grp)
            pos[j] = [round(la0 + r * math.cos(ang) / 111320, 5),
                      round(lo0 + r * math.sin(ang) / (111320 * math.cos(math.radians(la0))), 5)]
            done.add(j)
    return pos

def main():
    cache = json.load(open(GEO_CACHE, encoding="utf8")) if os.path.exists(GEO_CACHE) else {}
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    per = {c: [] for c in SLUG}
    items = []
    for e in index["tours"]:
        city = e.get("city")
        if city not in per or e.get("mode") == "flyg": continue
        fp = os.path.join(DATA, "tours", e["id"] + ".json")
        if not os.path.exists(fp): continue
        t = json.load(open(fp, encoding="utf8"))
        rank = RANK["round"] if e.get("round") or e["id"].startswith("round-") else RANK.get(e.get("mode"), 5)
        changed = False
        for i, s in enumerate(t.get("stops", [])):
            before = {k: s.get(k) for k in ("free", "free_en")}
            for k in ("free", "free_en"): s.pop(k, None)
            ov = s.get("story") and OV.get(hashlib.sha1(s["story"].encode()).hexdigest()[:12])
            if ov:
                fs = ov.get("sv")
                if fs and fs != s["story"].strip(): s["free"] = fs
                if fs and ov.get("en") and ov["en"] != (s.get("story_en") or "").strip(): s["free_en"] = ov["en"]
            elif s.get("story"):
                fs = free(s["story"], "sv")
                if fs and fs != s["story"].strip(): s["free"] = fs
                fe = free(s.get("story_en"), "en") if fs else None
                if fe and fe != s["story_en"].strip(): s["free_en"] = fe
            else: fs = None
            if any(s.get(k) != v for k, v in before.items()): changed = True
            if not s.get("free"): s.pop("free_audio", None)
            if not s.get("free_en"): s.pop("free_audio_en", None)
            if not (fs and s.get("lat") and s.get("lon")): continue
            st = {k: s.get(k) for k in ("name", "lat", "lon", "tips", "images")}
            items.append((city, rank, e["id"], i, e.get("mode"), st, fs))
        if changed:
            json.dump(t, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    own_places(items)
    # vad handlar texten om? först utan Wikipedia, sedan slås de rutor upp som behövs, och sist resten
    for it in items:
        if it[4] not in ("walk", "place"): subject(it[5], it[0], it[6], cache, wiki=False)
    wiki_prefetch(WANT)
    for city, rank, tid, i, mode, s, fs in items:
        if mode in ("walk", "place"):
            name, la, lo = s["name"], round(s["lat"], 5), round(s["lon"], 5)
        else:
            sub = subject(s, city, fs, cache)
            if not sub: continue
            name, la, lo = sub
        # bilden ska föreställa platsen: hållplatsens bild bara om den heter som platsen (eller platsen är hållplatsen)
        imgs = s.get("images") or []
        im = next((im for im in imgs if im.get("src") and (name == s["name"] or own_name(name, im.get("title", "") + " " + im.get("page", "")))), None)
        img = im["src"] if im else ""
        credit = " · ".join(x for x in ((im or {}).get("credit", ""), (im or {}).get("license", "")) if x)[:120]
        per[city].append((rank, name, round(la, 5), round(lo, 5), tid, i, mode, img, credit))
    for city, pts in per.items():
        fix, areas = FIX.get(city, {}), AREAS.get(city, {})
        pts = [(p[0], p[1], *fix[p[1]], *p[4:]) if p[1] in fix and dist(p[2:4], fix[p[1]]) < 3000 else p for p in pts]
        pts.sort(key=lambda p: (p[0], p[4], p[5]))
        keep, byname = [], {}
        for p in pts:
            k = norm(p[1]); dup = False
            a = areas.get(p[1])
            for q in byname.get(k, []):
                # samma namn: samma plats om de ligger nära varandra, eller båda i samma område
                if dist(p[2:4], q[2:4]) < 300 or (a and inside(a["poly"], *p[2:4]) and inside(a["poly"], *q[2:4])): dup = True; break
            if dup: continue
            byname.setdefault(k, []).append(p); keep.append(p)
        keep = drop_contained(keep)
        apply_deep(keep, city)
        out = []
        for p, (la, lo) in zip(keep, spread(keep)):
            a = areas.get(p[1])
            row = [p[1], la, lo, p[4], p[5], p[6], p[7]]
            poly = a["poly"] if a and near_poly(a["poly"], p[2], p[3]) else None
            if poly or p[8]: row.append(poly)
            if p[8]: row.append(p[8])   # fotograf · licens
            out.append(row)
        json.dump(out, open(os.path.join(DATA, "explore-" + SLUG[city] + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print("Utforska", city, len(out), "platser av", len(pts))
    cache = {k: v for k, v in cache.items() if k in USED}
    json.dump(cache, open(GEO_CACHE, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__":
    main()
