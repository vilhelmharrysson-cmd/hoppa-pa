"""Hämtar evenemang till "Händer i närheten" vid hållplatserna och skriver public/data/events-<stad>.json.

Körs varje natt (.github/workflows/events.yml), och går att köra lokalt:

  python3 tools/events_build.py

Källor:
  Stockholm  Visit Stockholms öppna API (Stockholm Business Region AB, CC BY 4.0)
             https://www.visitstockholm.com/api/public-v1/events/
  Göteborg   Visit Swedens nationella API (öppna data), avgränsat till Göteborgsområdet
             https://data.visitsweden.com/store/search

Bara det som pågår i dag eller börjar inom två veckor sparas, med titel, plats, datum och länk.
Misslyckas en källa behålls förra nattens fil, så att appen aldrig blir utan.
"""
import datetime as dt, html, json, os, re, sys, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
UA = {"User-Agent": "HoppaPa/1.0 (kollektivtrafikguide)", "Accept": "application/json"}
TODAY = dt.date.today()
UNTIL = TODAY + dt.timedelta(days=14)
GBG_BOX = (57.55, 11.70, 57.85, 12.20)

def get(url, tries=3):
    for k in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=90) as r:
                return json.load(r)
        except Exception as e:
            if k == tries - 1: raise
            print("  försöker igen:", e); time.sleep(5 * (k + 1))

def clean(s, n=140):
    s = html.unescape(re.sub(r"<[^>]+>", " ", str(s or "")))
    s = re.sub(r"\s+", " ", s).strip()
    return s if len(s) <= n else s[: n - 1].rstrip() + "…"

def day(s):
    try: return dt.date.fromisoformat(str(s)[:10])
    except Exception: return None

def keep(start, end):
    """Pågår i dag eller börjar inom två veckor."""
    start = start or end; end = end or start
    return bool(start) and start <= UNTIL and end >= TODAY

def stockholm():
    out, page = [], 1
    while page:
        j = get(f"https://www.visitstockholm.com/api/public-v1/events/?format=json&page={page}")
        for r in j.get("results", []):
            loc = r.get("location") or {}
            if loc.get("latitude") is None: continue
            s, e = day(r.get("start_date")), day(r.get("end_date"))
            if not keep(s, e): continue
            t = r.get("title") or {}
            out.append({"t": clean(t.get("sv") or t.get("en")), "t_en": clean(t.get("en") or t.get("sv")),
                        "v": clean(r.get("venue_name"), 60), "lat": round(loc["latitude"], 5), "lon": round(loc["longitude"], 5),
                        "s": str(s or e), "e": str(e or s), "h": (r.get("start_time") or "")[:5],
                        "c": [c.get("slug") for c in r.get("categories") or []][:3],
                        "u": r.get("url") or r.get("external_website_url") or ""})
        nxt = j.get("next")   # sidnummer (ibland en hel länk)
        page = int(re.search(r"(\d+)$", str(nxt)).group(1)) if nxt and page < 200 else None
    return out

def one(v): return v[0] if isinstance(v, list) and v else v
def val(v, lang=None):
    if isinstance(v, list) and lang:
        for x in v:
            if isinstance(x, dict) and x.get("@language") == lang: return x.get("@value")
    v = one(v)
    return v.get("@value", v.get("@id")) if isinstance(v, dict) else v

def goteborg():
    out, off = [], 0
    q = "public:true+AND+rdfType:http%5C%3A%2F%2Fschema.org%2FEvent"
    while True:
        j = get(f"https://data.visitsweden.com/store/search?type=solr&query={q}&limit=100&offset={off}&rdfFormat=application/ld+json")
        kids = j.get("resource", {}).get("children", [])
        for c in kids:
            g = {x.get("@id"): x for x in c.get("metadata", {}).get("@graph", [])}
            for x in g.values():
                if x.get("@type") != "schema:Event": continue
                geo = g.get(val(x.get("schema:geo"))) or {}
                try: la, lo = float(val(geo.get("schema:latitude"))), float(val(geo.get("schema:longitude")))
                except Exception: continue
                if not (GBG_BOX[0] < la < GBG_BOX[2] and GBG_BOX[1] < lo < GBG_BOX[3]): continue
                sv_, ev_ = val(x.get("schema:startDate")), val(x.get("schema:endDate"))
                s, e = day(sv_), day(ev_)
                if not keep(s, e): continue
                name = x.get("schema:name")
                adr = g.get(val(x.get("schema:address"))) or {}
                url = val(x.get("schema:url")) or ""
                hh = str(sv_ or "")[11:16] if "T" in str(sv_ or "") else ""
                out.append({"t": clean(val(name, "sv") or val(name)), "t_en": clean(val(name, "en") or val(name, "sv") or val(name)),
                            "v": clean(val(adr.get("schema:streetAddress")) or "", 60), "lat": round(la, 5), "lon": round(lo, 5),
                            "s": str(s or e), "e": str(e or s), "h": hh if hh != "00:00" else "", "c": [], "u": url})
        off += 100
        if off >= j.get("results", 0) or not kids: break
    return out

SOURCES = {
    "stockholm": (stockholm, "Visit Stockholm (Stockholm Business Region AB), CC BY 4.0"),
    "goteborg": (goteborg, "Visit Swedens nationella API"),
}

def main():
    os.makedirs(DATA, exist_ok=True)
    only = sys.argv[1:] or list(SOURCES)
    for city in only:
        fn, src = SOURCES[city]
        path = os.path.join(DATA, f"events-{city}.json")
        try:
            ev = fn()
        except Exception as e:
            print(f"{city}: kunde inte hämta ({e}); behåller förra filen"); continue
        # samma evenemang från två håll eller flera datum: behåll ett per titel och plats
        seen, uniq = set(), []
        for x in sorted(ev, key=lambda x: (x["s"], x["t"])):
            k = (x["t"].lower(), round(x["lat"], 3), round(x["lon"], 3))
            if k in seen or not x["t"]: continue
            seen.add(k); uniq.append(x)
        json.dump({"updated": TODAY.isoformat(), "source": src, "events": uniq},
                  open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print(f"{city}: {len(uniq)} evenemang")

if __name__ == "__main__":
    main()
