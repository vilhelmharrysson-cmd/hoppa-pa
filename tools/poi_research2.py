"""Andra varvet för Utforska-platser: (1) Wikipedias listor över offentlig konst (rådata, även verk utan egen
artikel, t.ex. Segel på Reimersholme) och (2) en tät geosökning efter alla svenska Wikipedia-artiklar i
stadskärnorna som ännu inte finns i fritt läge, oavsett typ (malmgårdar, portaler, industriminnen …).

Sparar tools/research/poi_research2.json:
  {"lists": {titel: wikitext}, "geo": {stad: [[titel, lat, lon]]}, "articles": {titel: {"text","lat","lon"}}}
Körs av .github/workflows/poi_research2.yml; sparar efter hand och kan köras igen för att fortsätta.
"""
import json, os, sys, time, math, urllib.parse, urllib.request
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
from poi_candidates import existing, norm, dist
OUT = os.path.join(HERE, "research")
UA = {"User-Agent": "hoppa-pa-research/1.1 (open source travel guide prototype)"}
MAX_MIN = float(os.environ.get("MAX_MIN", "100"))
# stadskärnor: (lat, lon, halv bredd km, halv höjd km)
CORE = {"Stockholm": (59.325, 18.06, 6.0, 4.5), "Göteborg": (57.705, 11.965, 5.0, 3.5)}
SKIP = ("Lista över", "socken", "församling", "kommun", "valkrets", "distrikt", "(tunnelbanestation)", "station)", "hållplats")

def get(params, tries=6):
    params = dict(params, format="json", formatversion="2", maxlag="5")
    url = "https://sv.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    for a in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read())
        except Exception as e:
            print("  väntar:", e, flush=True); time.sleep(20 * (a + 1))
    return {}

def main():
    t0 = time.time()
    path = os.path.join(OUT, "poi_research2.json")
    res = json.load(open(path, encoding="utf8")) if os.path.exists(path) else {}
    res.setdefault("lists", {}); res.setdefault("geo", {}); res.setdefault("articles", {})
    save = lambda: json.dump(res, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    # 1. konstlistor
    if not res["lists"]:
        titles, cont = [], {}
        while True:
            r = get(dict({"action": "query", "list": "allpages", "apprefix": "Lista över offentlig konst", "aplimit": 500}, **cont))
            titles += [p["title"] for p in r.get("query", {}).get("allpages", [])]
            if "continue" not in r: break
            cont = r["continue"]
        print(len(titles), "konstlistor", flush=True)
        for t in titles:
            r = get({"action": "parse", "page": t, "prop": "wikitext", "redirects": 1})
            res["lists"][t] = r.get("parse", {}).get("wikitext", "")
            time.sleep(0.5)
        save()
    # 2. geosökning i rutnät (radie 1 km, steg 1,4 km)
    known = set()
    for f in ("poi_research.json",):
        p = os.path.join(OUT, f)
        if os.path.exists(p): known |= set(json.load(open(p, encoding="utf8"))["articles"])
    for city, (la, lo, w, h) in CORE.items():
        if res["geo"].get(city): continue
        hits = {}
        dy, dx = 1.4 / 111.32, 1.4 / (111.32 * math.cos(math.radians(la)))
        for i in range(-int(h / 1.4) - 1, int(h / 1.4) + 2):
            for j in range(-int(w / 1.4) - 1, int(w / 1.4) + 2):
                r = get({"action": "query", "list": "geosearch", "gscoord": f"{la + i * dy}|{lo + j * dx}", "gsradius": 1000, "gslimit": 500})
                for g in r.get("query", {}).get("geosearch", []): hits[g["title"]] = (g["lat"], g["lon"])
                time.sleep(0.5)
        have = existing(city)
        new = []
        for t, (a, b) in hits.items():
            if any(s in t for s in SKIP) or t in known: continue
            n = norm(t)
            if any(norm(x[0]) == n and dist((a, b), (x[1], x[2])) < 1500 for x in have): continue
            new.append([t, a, b])
        res["geo"][city] = new
        print(city, len(hits), "artiklar,", len(new), "nya", flush=True)
        save()
    # 3. text för nya artiklar
    todo = [t for c in res["geo"].values() for t, _, _ in c if t not in res["articles"]]
    print(len(todo), "artiklar kvar att hämta", flush=True)
    # inledningar i klump om 20 (fulltext går bara en åt gången)
    for i in range(0, len(todo), 20):
        chunk = todo[i:i + 20]
        r = get({"action": "query", "prop": "extracts", "explaintext": 1, "exintro": 1, "exlimit": 20, "redirects": 1, "titles": "|".join(chunk)})
        q = r.get("query", {})
        back = {x["to"]: x["from"] for x in q.get("normalized", []) + q.get("redirects", [])}
        for p in q.get("pages", []):
            t = p.get("title"); t = back.get(t, t); t = back.get(t, t)
            res["articles"][t] = {"text": (p.get("extract") or "")[:6000]}
        for t in chunk: res["articles"].setdefault(t, {"text": ""})
        if i % 200 == 0: print(" ", i, "/", len(todo), flush=True); save()
        if time.time() - t0 > MAX_MIN * 60: print("Tidsgräns – kör igen för att fortsätta"); break
        time.sleep(1.0)
    save()

if __name__ == "__main__":
    main()
