"""Hämtar artikeltext från svenska Wikipedia för nya Utforska-kandidater (statyer, konstverk,
kulturhus, inspelningsplatser) i tools/research/poi_candidates.json, plus kuriosa-sökningar
(nearcoord) efter film- och romanmiljöer.

Sparar tools/research/poi_research.json: {"articles": {titel: {"text","lat","lon"}}, "trivia": {stad: [[nyckelord, titel]]}}
Körs av .github/workflows/poi_research.yml (Wikipedia stryper molnsandlådan).
"""
import json, os, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "research")
MAX_MIN = float(os.environ.get("MAX_MIN", "90"))
UA = {"User-Agent": "hoppa-pa-research/1.1 (open source travel guide prototype)"}
CITY = {"Stockholm": (59.3293, 18.0686, 16), "Göteborg": (57.7089, 11.9746, 14)}
KEYS = ["Martin Beck", "Beckfilm", "Sjöwall Wahlöö", "Millennium Larsson", "Lisbeth Salander", "inspelningsplats",
        "spelades in", "filmades", "roman utspelar", "bodde här", "Astrid Lindgren", "Bellman", "Strindberg bodde",
        "Greta Garbo", "Evert Taube", "Ingmar Bergman", "Fröken Julie", "ABBA", "spöke", "sägen", "Gösta Berling",
        "Wallander", "Van Veeteren", "Hammarby", "Anderssonskans", "Kalle Blomkvist", "Pippi", "Fanny och Alexander"]
ANCHORS = ["Martin Beck", "Roman om ett brott", "Millenniumserien", "Bergsundsstrand", "Kvarteret Skolan",
           "Polis, polis, potatismos!", "Mannen på taket", "Hemsöborna", "Röda rummet", "Sällskapsresan"]

def get(params, tries=6):
    params = dict(params, format="json", formatversion="2", maxlag="5")
    url = "https://sv.wikipedia.org/w/api.php?" + urllib.parse.urlencode(params)
    for a in range(tries):
        try:
            return json.loads(urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60).read())
        except Exception as e:
            print("  väntar:", e, flush=True); time.sleep(20 * (a + 1))
    return {}

def fetch(titles, arts, save):
    titles = [t for t in titles if t not in arts]
    t0 = time.time()
    for i, t in enumerate(titles):
        r = get({"action": "query", "prop": "extracts|coordinates", "explaintext": 1, "redirects": 1, "titles": t})
        for p in r.get("query", {}).get("pages", []):
            c = (p.get("coordinates") or [{}])[0]
            arts[t] = {"text": (p.get("extract") or "")[:9000], "lat": c.get("lat"), "lon": c.get("lon")}
        if i % 50 == 0: print(" ", i, "/", len(titles), flush=True); save()
        if time.time() - t0 > MAX_MIN * 60: print("Tidsgräns – kör igen för att fortsätta"); break
        time.sleep(1.0)

def main():
    cand = json.load(open(os.path.join(OUT, "poi_candidates.json"), encoding="utf8"))
    path = os.path.join(OUT, "poi_research.json")
    res = json.load(open(path, encoding="utf8")) if os.path.exists(path) else {"articles": {}, "trivia": {}}
    arts = res["articles"]
    trivia = res.get("trivia") or {}
    for city, (la, lo, km) in CITY.items():
        if trivia.get(city): continue
        hits = []
        for k in KEYS:
            r = get({"action": "query", "list": "search", "srlimit": 50, "srnamespace": 0,
                     "srsearch": f'nearcoord:{km}km,{la},{lo} "{k}"'})
            for h in r.get("query", {}).get("search", []): hits.append([k, h["title"]])
            time.sleep(0.5)
        trivia[city] = hits
        print(city, len(hits), "kuriosaträffar", flush=True)
    res["trivia"] = trivia
    titles = [c["article"] for cs in cand.values() for c in cs] + [t for hs in trivia.values() for _, t in hs] + ANCHORS
    save = lambda: json.dump(res, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    save()
    fetch(list(dict.fromkeys(titles)), arts, save)
    save()
    print(len(arts), "artiklar sparade")

if __name__ == "__main__":
    main()
