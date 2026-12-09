#!/usr/bin/env python3
"""Utforska: kandidater till nya platser – statyer, konstverk, minnesmärken, byggnader med historia och kuriosa.

Hämtar från Wikidata allt inom stadens område som har koordinater och en artikel på svenska Wikipedia:
  konst     – skulpturer, statyer, offentlig konst, minnesmärken, fontäner
  byggnad   – byggnadsminnen och andra skyddade byggnader, kyrkor, slott, herrgårdar, villor, äldre hus
  inspelning – platser där filmer/serier spelats in eller som är handlingsplats (P915, P840)
Platser som redan finns i fritt läge (inom 60 m och med liknande namn, eller samma namn) tas bort.

Resultat: tools/research/poi_candidates.json = {stad: [{q, name, lat, lon, kind, article, extra}]}
Texterna hämtas sedan av tools/poi_research.py (körs i GitHub Actions, där Wikipedia inte begränsar anropen).
"""
import json, math, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "research", "poi_candidates.json")
UA = {"User-Agent": "hoppa-pa-utforska/1.0 (open source travel guide prototype)", "Accept": "application/sparql-results+json"}
# stadens område: centrum, radie i km (samma som fritt läge täcker i praktiken)
CITY = {"Stockholm": (59.3293, 18.0686, 16), "Göteborg": (57.7089, 11.9746, 14)}

def sparql(q):
    url = "https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(q)
    for i in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=180) as r:
                return json.load(r)["results"]["bindings"]
        except Exception as e:
            print("  försöker igen:", e, file=sys.stderr); time.sleep(10 * (i + 1))
    raise SystemExit("Wikidata svarar inte")

def around(lat, lon, km):
    return f'SERVICE wikibase:around {{ ?item wdt:P625 ?coord. bd:serviceParam wikibase:center "Point({lon} {lat})"^^geo:wktLiteral. bd:serviceParam wikibase:radius "{km}". }}'

SV = '?article schema:about ?item; schema:isPartOf <https://sv.wikipedia.org/>; schema:name ?title.'

def q_art(lat, lon, km):
    return f"""SELECT DISTINCT ?item ?title ?coord ?creatorLabel ?year WHERE {{
  {around(lat, lon, km)}
  ?item wdt:P31/wdt:P279* ?c. VALUES ?c {{ wd:Q860861 wd:Q179700 wd:Q557141 wd:Q4989906 wd:Q5003624 wd:Q483453 wd:Q838948 }}
  {SV}
  OPTIONAL {{ ?item wdt:P170 ?creator. }} OPTIONAL {{ ?item wdt:P571 ?d. BIND(YEAR(?d) AS ?year) }}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "sv,en". }} }}"""

def q_building(lat, lon, km):
    # skyddade byggnader (byggnadsminne, kulturreservat …) och byggnader/anläggningar i allmänhet med svensk artikel
    return f"""SELECT DISTINCT ?item ?title ?coord ?heritage ?year WHERE {{
  {around(lat, lon, km)}
  ?item wdt:P31/wdt:P279* wd:Q41176.
  {SV}
  OPTIONAL {{ ?item wdt:P1435 ?h. BIND(1 AS ?heritage) }} OPTIONAL {{ ?item wdt:P571 ?d. BIND(YEAR(?d) AS ?year) }} }}"""

def q_film(lat, lon, km):
    # platser som är inspelningsplats (P915) eller handlingsplats (P840) för ett verk
    return f"""SELECT DISTINCT ?item ?title ?coord ?workLabel ?prop WHERE {{
  {around(lat, lon, km)}
  {{ ?work wdt:P915 ?item. BIND("inspelning" AS ?prop) }} UNION {{ ?work wdt:P840 ?item. BIND("handling" AS ?prop) }}
  {SV}
  SERVICE wikibase:label {{ bd:serviceParam wikibase:language "sv,en". }} }}"""

def pt(c):
    m = re.match(r"Point\(([-\d.]+) ([-\d.]+)\)", c); return float(m.group(2)), float(m.group(1))

def dist(a, b):
    k = math.cos(math.radians(a[0])); return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)

def norm(s): return re.sub(r"[^a-zåäö0-9]", "", re.sub(r"\s*\(.*?\)", "", s.lower()))

def existing(city):
    slug = {"Göteborg": "goteborg", "Stockholm": "stockholm"}[city]
    pts = []
    for p in [os.path.join(HERE, "..", "public", "data", f"explore-{slug}.json")]:
        if os.path.exists(p): pts += [(x[0], x[1], x[2]) for x in json.load(open(p, encoding="utf8"))]
    pl = json.load(open(os.path.join(HERE, "explore_places.json"), encoding="utf8")).get(city, [])
    pts += [(x["name"], x["lat"], x["lon"]) for x in pl]
    return pts

def main():
    res = {}
    for city, (lat, lon, km) in CITY.items():
        print(city, file=sys.stderr)
        got = {}
        for kind, q in (("konst", q_art), ("inspelning", q_film), ("byggnad", q_building)):
            time.sleep(62)   # Wikidata begränsar just nu till ett anrop i minuten
            rows = sparql(q(lat, lon, km)); print(f"  {kind}: {len(rows)} rader", file=sys.stderr)
            for r in rows:
                qid = r["item"]["value"].rsplit("/", 1)[1]
                la, lo = pt(r["coord"]["value"])
                e = got.get(qid)
                if not e:
                    e = got[qid] = {"q": qid, "name": r["title"]["value"], "article": r["title"]["value"], "lat": round(la, 6), "lon": round(lo, 6), "kind": kind, "extra": {}}
                elif kind == "inspelning" or (kind == "konst" and e["kind"] == "byggnad"): e["kind"] = kind if e["kind"] != "inspelning" else e["kind"]
                x = e["extra"]
                if r.get("creatorLabel"): x["konstnär"] = r["creatorLabel"]["value"]
                if r.get("year"): x["år"] = r["year"]["value"]
                if r.get("heritage"): x["skyddad"] = True
                if r.get("workLabel"): x.setdefault("verk", []).append(r["workLabel"]["value"] + (" (inspelning)" if r["prop"]["value"] == "inspelning" else " (handling)"))
        have = existing(city)
        keep = []
        for e in got.values():
            n = norm(e["name"])
            dup = any((norm(h[0]) == n) or (dist((e["lat"], e["lon"]), (h[1], h[2])) < 60 and (n[:6] in norm(h[0]) or norm(h[0])[:6] in n)) for h in have)
            if not dup: keep.append(e)
        # byggnader utan skydd och utan år är oftast vanliga kontorshus; ta bara med dem om de är skyddade eller äldre än 1930
        old = lambda e: (e["extra"].get("år") or "9999")[:4]
        keep = [e for e in keep if e["kind"] != "byggnad" or e["extra"].get("skyddad") or (old(e).isdigit() and int(old(e)) < 1930)]
        keep.sort(key=lambda e: (e["kind"], e["name"]))
        res[city] = keep
        from collections import Counter
        print(f"  nya: {len(keep)}", dict(Counter(e['kind'] for e in keep)), file=sys.stderr)
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    json.dump(res, open(OUT, "w", encoding="utf8"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    main()
