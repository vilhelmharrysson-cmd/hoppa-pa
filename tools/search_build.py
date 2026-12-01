"""Bygger sökindexet public/data/search.json för startsidans sökruta.

Körs efter enrich.py (i den nattliga GitHub Action) och går att köra lokalt:

  python3 tools/search_build.py

Indexet innehåller platser man kan söka på – hållplatser, sevärdheter ("titta ut") och tips nära
hållplatserna – och vilka turer som går dit, med hållplatsen där man kliver av:

  {"v": 1, "tours": [tur-id, ...], "cities": [stad, ...],
   "p": [[namn, sort, stad-index, [[tur-index, hållplats-index], ...]], ...]}

sort: 0 = hållplats, 1 = sevärdhet/tips. Engelska namn på sevärdheter läggs i "en" (namn → engelskt namn).
"""
import json, math, os, re

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
VERB = re.compile(r"^(se|gå till|gå|besök|titta på|ta en paus i|ta en paus vid|fika på|ät på|promenera (till|längs|runt|i)|"
                  r"bada (i|vid)|upplev|kika på|ta båten till|åk till)\s+", re.I)
MAX_REFS = 10
LEAD = re.compile(r"^(hitta|leta upp|spana in|titta (in|upp) (på|i)|hälsa på|klättra upp (till|på)|promenera( (på|genom|upp till|längs|runt))?|"
                  r"prova \w+ (i|på)|fynda på|strosa (runt|genom|längs)|kika (in )?på|kolla \w+ i|bada (på|i|vid)|på bio på|en match på|"
                  r"ner (till|mot)|nerför|runt i|förbi|genom|in i|ut på|upp till|besök)\s+", re.I)
PREP = re.compile(r"\s+(från|sedd från|vid|i|på|med|längs|under|kring|över|mot|bakom)\s+(?=[a-zåäö0-9])")   # svans som börjar med gemen
TAIL = re.compile(r"\s+(från|sedd från)\s+.*$")
KEEP = {"till en annan värld", "flicka med fruktkorg", "mitt hjärta i världen", "colour by numbers", "himmelen av kub i tunnelbanan",
        "trähästen havre och betong", "plaskis och badbollen", "bysis och bysistorget", "clas på hörnet", "de tre vingarna"}
FIX = json.load(open(os.path.join(HERE, "search_names.json"), encoding="utf8")) if os.path.exists(os.path.join(HERE, "search_names.json")) else {}

def place_names(raw):
    """Beskrivande namn från tips och "titta ut" → ett eller flera rena platsnamn."""
    raw = raw.strip()
    if raw in FIX: return [x for x in FIX[raw] if x]
    if raw.lower() in KEEP: return [raw]
    n = LEAD.sub("", raw)
    n = TAIL.sub("", n)
    m = PREP.search(n)
    if m: n = n[:m.start()]
    # "Götaplatsen och Poseidon" → två platser; "sim- och ishall" och "och bad" (gemen) delas inte
    parts = re.split(r"(?<!-)\s+och\s+", n)
    out = [parts[0]] + [x for x in parts[1:] if x[:1].isupper()]
    res = []
    for x in out:
        x = x.strip(" ,.")
        if len(x) < 3: continue
        res.append(x[0].upper() + x[1:])
    return res

def dist(a, b):
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))

def clean_tip(what):
    name = VERB.sub("", what.strip())
    name = re.split(r"[,(–—:]", name)[0].strip()        # "Strandvägen, promenad längs vattnet" → "Strandvägen"
    if not name or len(name) > 40 or len(name.split()) > 5: return None
    if re.match(r"^(promenad|båtar|bussar|utsikt|bad|fika|lunch|middag)\b", name, re.I): return None
    return name[0].upper() + name[1:]

def main():
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    tours = [e for e in index["tours"] if not e.get("round")]      # rundornas gångdelar söks inte
    ids = [e["id"] for e in tours]; tix = {t: i for i, t in enumerate(ids)}
    cities = sorted({e["city"] for e in tours}); cix = {c: i for i, c in enumerate(cities)}
    places = {}          # (namn i gemener, stad) → [namn, sort, stad, refs]
    en = {}

    def add(name, kind, city, tid, si, guided, n):
        k = (name.lower(), city)
        p = places.setdefault(k, [name, kind, cix[city], []])
        if kind == 0: p[1] = 0                          # en hållplats med samma namn vinner
        # guidade turer först, sedan den riktning där platsen ligger längst fram (man vill åka dit)
        p[3].append((not guided, si == 0, -round(si / max(1, n - 1), 2), tix[tid], si))

    for e in tours:
        path = os.path.join(DATA, "tours", e["id"] + ".json")
        if not os.path.exists(path): continue
        t = json.load(open(path, encoding="utf8"))
        guided = bool(t.get("guide") or t.get("tts"))
        stops = t["stops"]
        pts = [(s["lat"], s["lon"]) for s in stops]
        walk = t.get("mode") == "walk"
        for i, s in enumerate(stops):
            add(s["name"], 1 if walk else 0, t["city"], t["id"], i, guided or walk, len(stops))
            for tp in s.get("tips") or []:
                nm = clean_tip(tp[0])
                for x in (place_names(nm) if nm else []):
                    if x.lower() != s["name"].lower(): add(x, 1, t["city"], t["id"], i, guided, len(stops))
        for L in t.get("looks") or []:
            title = re.sub(r"\s*\(.*?\)", "", L.get("title") or "").split(",")[0].strip()
            if not title or len(title) > 40: continue
            # kliv av vid hållplatsen närmast sevärdheten, men inte vid första hållplatsen
            si = min(range(1, len(stops)) or [0], key=lambda i: dist(pts[i], (L["lat"], L["lon"])))
            if dist(pts[si], (L["lat"], L["lon"])) > 2500: continue
            for x in place_names(title): add(x, 1, t["city"], t["id"], si, guided, len(stops))

    out = []
    for name, kind, city, refs in places.values():
        refs.sort()
        seen, keep = set(), []
        for _, _, _, ti, si in refs:
            if ti in seen: continue
            seen.add(ti); keep.append([ti, si])
            if len(keep) >= MAX_REFS: break
        out.append([name, kind, city, keep])
    out.sort(key=lambda p: (p[2], p[0].lower()))
    json.dump({"v": 1, "tours": ids, "cities": cities, "p": out},
              open(os.path.join(DATA, "search.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Sökindex: {len(out)} platser, {sum(1 for p in out if p[1] == 1)} sevärdheter/tips, {len(ids)} turer")

if __name__ == "__main__":
    main()
