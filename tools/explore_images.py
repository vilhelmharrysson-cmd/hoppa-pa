#!/usr/bin/env python3
"""Bilder till Utforska-punkter som saknar bild (körs efter explore_build.py).

Varje punkt utan bild i public/data/explore-<stad>.json slås upp mot Wikidata: ett objekt med foto (P18)
som ligger nära punkten och heter som den (eller vars namn är början på punktens namn, t.ex.
"Capitol" / "Capitol vid Skanstorget"). Då vet man vilket hus eller vilken staty berättelsen handlar om.

Raden får bilden på plats 6 och fotograf/licens på plats 8 (plats 7 är områdets polygon eller null):
  [namn, lat, lon, tur-id, stoppindex, läge, bild, polygon|null, "Fotograf · CC BY-SA 4.0"]

Träffarna sparas i tools/explore_images.json, så bygget klarar sig även när Wikidata eller Commons
inte svarar. Fotograf och licens hämtas från Commons en gång per bild.
"""
import json, math, os, re, sys, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(ROOT, "..", "public", "data")
CACHE = os.path.join(ROOT, "explore_images.json")
UA = {"User-Agent": "hoppa-pa-build/1.0 (audio guide data build)"}
BOX = {"goteborg": (11.70, 57.55, 12.25, 57.90), "stockholm": (17.70, 59.15, 18.45, 59.50)}
NEAR_EXACT, NEAR_PREFIX = 300, 150   # meter

SPARQL = """SELECT ?item ?label ?alt ?coord ?img WHERE {
 SERVICE wikibase:box { ?item wdt:P625 ?coord .
   bd:serviceParam wikibase:cornerSouthWest "Point(%s %s)"^^geo:wktLiteral .
   bd:serviceParam wikibase:cornerNorthEast "Point(%s %s)"^^geo:wktLiteral . }
 ?item wdt:P18 ?img .
 OPTIONAL { ?item rdfs:label ?label FILTER(lang(?label)="sv") }
 OPTIONAL { ?item skos:altLabel ?alt FILTER(lang(?alt)="sv") }
}"""


def norm(n):
    return re.sub(r"\s+", " ", re.sub(r"[^a-zåäöéü0-9]+", " ", re.sub(r"\(.*?\)", "", (n or "").lower()))).strip()


def dist(a, b, c, d):
    return math.hypot((a - c) * 111320, (b - d) * 111320 * math.cos(math.radians(a)))


def get_json(url, timeout=120):
    for k in range(5):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={**UA, "Accept": "application/json"}), timeout=timeout) as r:
                return json.load(r)
        except Exception as e:
            print("  försöker igen:", e); time.sleep((30 if "429" in str(e) else 5) * (k + 1))
    return None


def wikidata_items(slug):
    w, s, e, n = BOX[slug]
    j = get_json("https://query.wikidata.org/sparql?format=json&query=" + urllib.parse.quote(SPARQL % (w, s, e, n)), 300)
    if not j: return None
    items = {}
    for b in j["results"]["bindings"]:
        q = b["item"]["value"].rsplit("/", 1)[1]
        lo, la = map(float, re.findall(r"[-\d.]+", b["coord"]["value"])[:2])
        it = items.setdefault(q, {"q": q, "lat": la, "lon": lo, "img": b["img"]["value"], "names": set()})
        for k in ("label", "alt"):
            if k in b: it["names"].add(norm(b[k]["value"]))
    return list(items.values())


def match(p, items):
    n, best = norm(p[0]), None
    if len(n) < 3: return None
    for it in items:
        d = dist(p[1], p[2], it["lat"], it["lon"])
        if d > NEAR_EXACT: continue
        m = None
        for x in it["names"]:
            if x == n: m = 0
            elif m is None and d <= NEAR_PREFIX and len(x) >= 6 and (n.startswith(x + " ") or x.startswith(n + " ")): m = 1
        if m is not None and (best is None or (m, d) < best[0]): best = ((m, d), it)
    return best[1] if best else None


def plain(html):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", "", html or "")).strip()


def save(cache):
    json.dump(cache, open(CACHE, "w", encoding="utf8"), ensure_ascii=False, indent=0, sort_keys=True)


def commons_info(files, done=None):
    """filnamn → {src, credit, license, page} (tumnagel 800 px bred)."""
    out = {}
    for i in range(0, len(files), 40):
        part = files[i:i + 40]
        q = {"action": "query", "format": "json", "prop": "imageinfo", "iiprop": "url|extmetadata|mime",
             "iiurlwidth": "800", "iiextmetadatafilter": "Artist|LicenseShortName", "titles": "|".join("File:" + f for f in part)}
        j = get_json("https://commons.wikimedia.org/w/api.php?" + urllib.parse.urlencode(q))
        if not j: continue
        norm_map = {x["to"]: x["from"] for x in (j.get("query", {}).get("normalized") or [])}
        for pg in (j.get("query", {}).get("pages") or {}).values():
            ii = (pg.get("imageinfo") or [None])[0]
            if not ii or not re.match(r"image/(jpeg|png|webp)", ii.get("mime", "")): continue
            md = ii.get("extmetadata") or {}
            lic = plain((md.get("LicenseShortName") or {}).get("value"))
            if re.search(r"non-free|fair use", lic, re.I): continue
            artist = plain((md.get("Artist") or {}).get("value"))[:80]
            if re.match(r"(okänd|unknown|anonym)", artist, re.I): artist = ""
            title = norm_map.get(pg["title"], pg["title"])
            out[title.split(":", 1)[1]] = {"src": ii.get("thumburl") or ii["url"], "credit": " · ".join(x for x in (artist, lic) if x),
                                           "page": ii.get("descriptionurl", "")}
        if done: done(out)
        time.sleep(3)
    return out


def main():
    cache = json.load(open(CACHE, encoding="utf8")) if os.path.exists(CACHE) else {}
    total = 0
    for slug in BOX:
        fp = os.path.join(DATA, "explore-" + slug + ".json")
        if not os.path.exists(fp): continue
        pts = json.load(open(fp, encoding="utf8"))
        c = cache.setdefault(slug, {})
        items = wikidata_items(slug)
        if items is None: print(slug, ": Wikidata svarar inte – använder sparade träffar")
        want = {}
        for p in pts:
            if p[6]: continue
            key = p[0] + "|" + str(round(p[1], 3)) + "|" + str(round(p[2], 3))
            if items is not None:
                it = match(p, items)
                if not it:
                    c.pop(key, None); continue
                f = urllib.parse.unquote(it["img"].rsplit("/", 1)[1])
                if not c.get(key) or c[key].get("file") != f or not c[key].get("src"):
                    c[key] = {"q": it["q"], "file": f}; want[f] = key
        if want:
            def keep(info):   # spara efter varje omgång, så ett avbrutet bygge inte börjar om
                for f, key in want.items():
                    if f in info: c[key].update(info[f])
                save(cache)
            info = commons_info(list(want), keep)
            for f, key in want.items():
                if f in info: c[key].update(info[f])
                else: c.pop(key, None)
        n = 0
        for p in pts:
            if p[6]: continue
            hit = c.get(p[0] + "|" + str(round(p[1], 3)) + "|" + str(round(p[2], 3)))
            if not hit or not hit.get("src"): continue
            while len(p) < 8: p.append(None)
            p[6] = hit["src"]
            if len(p) < 9: p.append(hit.get("credit", ""))
            else: p[8] = hit.get("credit", "")
            n += 1
        total += n
        print(f"{slug}: {n} punkter fick bild, {sum(1 for p in pts if not p[6])} saknar fortfarande")
        json.dump(pts, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    save(cache)
    print("totalt", total)


if __name__ == "__main__":
    main()
