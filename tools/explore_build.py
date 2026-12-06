#!/usr/bin/env python3
"""Fritt läge ("Utforska"): samlar alla platser med berättelse per stad i en lätt fil.

public/data/explore-<stad>.json = [[namn, lat, lon, tur-id, stoppindex, läge, bild], ...]
Samma plats som finns i flera turer tas bara med en gång (promenad > runda > spårvagn/båt/tåg > buss).
Själva texten och ljudet hämtas från turen när man lyssnar, så filen hålls liten och alltid aktuell.

Turernas texter är skrivna för en bestämd väg ("Strax kör vi upp på Västerbron"). free_text.py gör en fristående
version, som läggs i turens hållplats som "free"/"free_en" när den skiljer sig från berättelsen; google_audio.py och
piper_audio.py spelar in den ("free_audio"/"free_audio_en"). Blir för lite kvar tas platsen inte med i fritt läge.

Bussens och spårvagnens texter handlar ofta om något bredvid hållplatsen ("Kyrkan med de två tornen här bredvid är
Högalidskyrkan"). I fritt läge ska platsen heta det texten handlar om och ligga där: nämns inte hållplatsen i texten,
väljs det ställe som nämns först bland hållplatsens tips, tools/tip_places.json och svenska Wikipedia-artiklar med
koordinater inom 3 km (geosökningen sparas i tools/explore_geo.json). Hittas inget tas platsen inte med.
"""
import hashlib, json, math, os, re, sys, time, urllib.parse, urllib.request
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from free_text import free

DATA = os.path.join(os.path.dirname(__file__), "..", "public", "data")
SLUG = {"Göteborg": "goteborg", "Stockholm": "stockholm"}
GEO_CACHE = os.path.join(os.path.dirname(os.path.abspath(__file__)), "explore_geo.json")
GAZ = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "tip_places.json"), encoding="utf8"))
UA = {"User-Agent": "hoppa-pa-utforska/1.0 (open source travel guide prototype)"}
RANK = {"walk": 0, "round": 1, "tram": 2, "boat": 2, "train": 3, "bus": 4}

def norm(n):
    return re.sub(r"[^a-zåäöé0-9]+", " ", re.sub(r"\(.*?\)", "", (n or "").lower())).strip()

def dist(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)

NEAR = {}
USED = set()
def wiki_near(lat, lon):
    """Svenska Wikipedia-artiklar med koordinater inom 3 km: [[titel, lat, lon], …] (per ~100 m-ruta och körning)."""
    k = f"{lat:.3f},{lon:.3f}"; cache = NEAR
    if k not in cache:
        url = "https://sv.wikipedia.org/w/api.php?" + urllib.parse.urlencode(
            {"action": "query", "list": "geosearch", "gscoord": f"{lat:.4f}|{lon:.4f}", "gsradius": 3000, "gslimit": 500, "format": "json"})
        for n in range(4):
            try:
                j = json.load(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=30))
                cache[k] = [[g["title"], round(g["lat"], 5), round(g["lon"], 5)] for g in j["query"]["geosearch"]]
                time.sleep(0.1); break
            except Exception as e:
                time.sleep(3 * (n + 1))
    return cache.get(k)          # None = uppslagningen misslyckades

def mention(name, text):
    """Var i texten namnet nämns (som egennamn, hela ordet), annars -1."""
    n = re.sub(r"\s*\(.*?\)", "", name.split(",")[0]).strip()
    if len(n) < 4: return -1
    m = re.search(r"(?<![\wåäöÅÄÖé])" + re.escape(n) + r"(?![\wåäöé])", text)
    return m.start() if m else -1

def own_name(name, text):
    ws = [w for w in re.findall(r"[A-Za-zÅÄÖåäöéÉü]+", re.sub(r"\(.*?\)", "", name)) if len(w) >= 4]
    return any(re.search(r"(?<![\wåäö])" + re.escape(w) + r"(?![\wåäö])", text, re.I) for w in ws)

def subject(s, city, text, cache):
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
    best, near = pick(cand), []      # tips och kända platser först; Wikipedia bara när de inte räcker
    if not best:
        near = wiki_near(s["lat"], s["lon"])
        best = pick([tuple(x) for x in near or []])
    res = best and (best[1], round(best[2], 5), round(best[3], 5))
    if near is not None: cache[key] = res and list(res); USED.add(key)   # sparas bara när Wikipedia svarade
    return res

def main():
    cache = json.load(open(GEO_CACHE, encoding="utf8")) if os.path.exists(GEO_CACHE) else {}
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    per = {c: [] for c in SLUG}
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
            if s.get("story"):
                fs = free(s["story"], "sv")
                if fs and fs != s["story"].strip(): s["free"] = fs
                fe = free(s.get("story_en"), "en") if fs else None
                if fe and fe != s["story_en"].strip(): s["free_en"] = fe
            else: fs = None
            if any(s.get(k) != v for k, v in before.items()): changed = True
            if not s.get("free"): s.pop("free_audio", None)
            if not s.get("free_en"): s.pop("free_audio_en", None)
            if not (fs and s.get("lat") and s.get("lon")): continue
            if e.get("mode") == "walk":
                name, la, lo = s["name"], round(s["lat"], 5), round(s["lon"], 5)
            else:
                sub = subject(s, city, fs, cache)
                if not sub: continue
                name, la, lo = sub
            # bilden ska föreställa platsen: hållplatsens bild bara om den heter som platsen (eller platsen är hållplatsen)
            imgs = s.get("images") or []
            img = next((im.get("src", "") for im in imgs if name == s["name"] or own_name(name, im.get("title", "") + " " + im.get("page", ""))), "")
            per[city].append((rank, name, round(la, 5), round(lo, 5), e["id"], i, e.get("mode"), img))
        if changed:
            json.dump(t, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    for city, pts in per.items():
        pts.sort(key=lambda p: (p[0], p[4], p[5]))
        keep, byname = [], {}
        for p in pts:
            k = norm(p[1]); dup = False
            for q in byname.get(k, []):
                if dist(p[2:4], q[2:4]) < 300: dup = True; break
            if dup: continue
            byname.setdefault(k, []).append(p); keep.append(p)
        out = [[p[1], p[2], p[3], p[4], p[5], p[6], p[7]] for p in keep]
        json.dump(out, open(os.path.join(DATA, "explore-" + SLUG[city] + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print("Utforska", city, len(out), "platser av", len(pts))
    cache = {k: v for k, v in cache.items() if k in USED}
    json.dump(cache, open(GEO_CACHE, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))

if __name__ == "__main__":
    main()
