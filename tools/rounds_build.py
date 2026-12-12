"""Syr ihop rundorna (tema och dagsturer): karta, gångvägar och guidade minipromenader.

Körs efter enrich.py (som skriver public/data/rounds.json) i den nattliga GitHub Action, och går att köra lokalt:

  python3 tools/rounds_build.py

För varje runda:
  - åkdelarna får sin bit av linjens väg (förenklad) så att appen kan rita hela rundan på en karta
  - gångdelarna får gångväg, längd och tid (OSRM för fotgängare, samma som promenaderna)
  - har gångdelen punkter i tools/round_walks/<stad>.json blir den en egen liten promenad
    (public/data/tours/round-<runda>-<steg>.json, mode "walk", "round": rundans id) med uppläsning och GPS,
    precis som de vanliga promenaderna – men den listas inte bland promenaderna, bara i rundan
  - vanliga promenader som börjar nära gångdelen föreslås ("near")
  - varje steg får "min": åkdelens egen restid (inte hela linjens) eller gångdelens gångtid; korta gångdelar
    (under 400 m, eller bara en punkt och under 700 m) får "short": true så att appen kan kalla dem "Kort promenad"
  - minuter i gångtexten, t.ex. "(10 min)", tas bort när de inte stämmer med den beräknade gångtiden
  - rundan får "move_min" (åk- och gångtid sammanlagt, utan besök och väntan) och "ticket"/"ticket_en" om
    tools/rounds.json inte redan anger biljettinfo
"""
import json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
sys.path.insert(0, HERE)
from walk_build import foot_route, smart_route, must_visit, length_m, dist, SPEED_KMH, COLOR, CACHE, images_for

RW = os.path.join(HERE, "round_walks")

def load_tour(tid, memo={}):
    if tid not in memo:
        p = os.path.join(DATA, "tours", tid + ".json")
        memo[tid] = json.load(open(p, encoding="utf8")) if os.path.exists(p) else None
    return memo[tid]

def nearest(route, lat, lon, lo=0):
    best, bi = 1e18, lo
    for i in range(lo, len(route)):
        d = dist(route[i], (lat, lon))
        if d < best: best, bi = d, i
    return bi

def simplify(pts, tol=12.0):
    """Ramer–Douglas–Peucker i meter, räcker för en översiktskarta."""
    if len(pts) < 3: return pts
    a, b = pts[0], pts[-1]
    L = dist(a, b)
    def off(p):
        if L < 1: return dist(p, a)
        # avstånd från p till linjen a–b (platt approximation)
        ax, ay = 0, 0
        bx, by = (b[1] - a[1]) * 111320 * math.cos(math.radians(a[0])), (b[0] - a[0]) * 111320
        px, py = (p[1] - a[1]) * 111320 * math.cos(math.radians(a[0])), (p[0] - a[0]) * 111320
        return abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / L
    i, dmax = 0, 0
    for k in range(1, len(pts) - 1):
        d = off(pts[k])
        if d > dmax: i, dmax = k, d
    if dmax < tol: return [a, b]
    return simplify(pts[:i + 1], tol)[:-1] + simplify(pts[i:], tol)

def leg_line(t, frm, to):
    names = [s["name"] for s in t["stops"]]
    if frm not in names or to not in names: return None
    fi = names.index(frm); ti = len(names) - 1 - names[::-1].index(to)
    a, b = t["stops"][fi], t["stops"][ti]
    i = nearest(t["route"], a["lat"], a["lon"])
    j = i      # hållplats för hållplats framåt längs linjen, så att ringlinjer (Saltholmen → Saltholmen) blir rätt
    for st in t["stops"][fi + 1:ti + 1]: j = nearest(t["route"], st["lat"], st["lon"], j)
    seg = t["route"][i:j + 1] or [[a["lat"], a["lon"]], [b["lat"], b["lon"]]]
    # restid för just den här biten, på samma sätt som turens egen tid (gtfs_build: fart + uppehåll per hållplats)
    mins = max(1, round(length_m(seg) / (t.get("speedKmh", 20) / 3.6) / 60 + (ti - fi) * t.get("dwellSec", 15) / 60))
    return [[round(p[0], 5), round(p[1], 5)] for p in simplify(seg)], (a["lat"], a["lon"]), (b["lat"], b["lon"]), mins

MIN_PAREN = re.compile(r"\s*\(((?:ca |about )?(\d+) min(?:uter|utes)?( totalt| in total)?)(?:, ([^)]*))?\)")

def fix_walk_minutes(s):
    """Minuterna i gångtexten ("(2 min)", "(ca 10 min)") ska inte säga emot gångdelens beräknade tid ("min").
    Blir de sammanlagt mer än den (eller en "totalt"-uppgift mer), tas minuterna bort ur texten på båda språken;
    tillägg som "brant men kort" står kvar."""
    sv = s.get("walk", "")
    ms = MIN_PAREN.findall(sv)
    if not ms or "min" not in s: return
    tot = [int(m[1]) for m in ms if m[2]]
    total = max(tot) if tot else sum(int(m[1]) for m in ms)
    if total <= s["min"] + 1: return
    for f in ("walk", "walk_en"):
        if s.get(f):
            s[f] = MIN_PAREN.sub(lambda m: f" ({m.group(4)})" if m.group(4) else "", s[f])

def ticket(r):
    """Biljettinfo för rundan (om tools/rounds.json inte redan har en egen)."""
    modes = {load_tour(s["tour"])["mode"] for s in r["steps"] if s.get("tour") and load_tour(s["tour"])}
    if r["city"] == "Göteborg":
        return ("Västtrafiks biljett gäller på alla spårvagnar, bussar och båtar i rundan.",
                "A Västtrafik ticket is valid on all the trams, buses and boats in this round.")
    sv = "SL-biljett gäller på alla bussar och spårvagnar i rundan." if "tram" in modes else "SL-biljett gäller på alla bussar i rundan."
    en = "An SL ticket is valid on all the buses and trams in this round." if "tram" in modes else "An SL ticket is valid on all the buses in this round."
    if "boat" in modes:   # pendelbåtarna (80, 82 Djurgårdsfärjan) – osäkert om SL-biljetten alltid gäller, så hellre en uppmaning
        sv += " Kontrollera biljett för båten."; en += " Check which ticket is valid on the boat."
    if modes == {"boat"}: sv, en = "Kontrollera biljett för båten.", "Check which ticket is valid on the boat."
    return sv, en

def stop_ll(city, name, tours):
    """Koordinater för en hållplats: först i rundans egna turer, sedan i alla turer i staden."""
    for t in tours:
        for s in t["stops"]:
            if s["name"] == name: return (s["lat"], s["lon"])
    idx = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))["tours"]
    for e in idx:
        if e["city"] != city or e.get("mode") == "walk": continue
        t = load_tour(e["id"])
        for s in (t or {}).get("stops", []):
            if s["name"] == name: return (s["lat"], s["lon"])
    return None

# omslagsbild per runda: en plats (stoppnamn) längs rundan. Saknas den väljs första bilden från rundans egna
# utflyktsmål som ingen annan runda i staden redan har.
COVER = {
    "gbg-varv": "Eriksbergskranen", "gbg-industri": "Krokslätts fabriker", "gbg-fastning": "Skansen Kronan",
    "gbg-scen": "Ullevi", "gbg-forort": "Rymdtorget", "gbg-natur": "Botaniska trädgårdens entré",
    "gbg-dag-klassiker": "Haga Nygata och Café Husaren", "gbg-dag-familj": "Sjöfartsmuseet Akvariet",
    "gbg-dag-hisingen": "Keillers park", "gbg-dag-skargard": "Brännö brygga i Husvik",
    "sthlm-arkitektur": "Stadshustornet", "sthlm-musik-film": "Gamla Filmstaden", "sthlm-kungligt": "Koppartälten",
    "sthlm-dag-djurgarden-barn": "Gröna Lund", "sthlm-dag-malarstrand": "Skinnarviksberget",
    "sthlm-dag-drottningholm": "wiki:Drottningholms slott",   # wiki: = huvudbilden i den svenska Wikipedia-artikeln
}

def pick_covers(rounds, minis, images=None):
    used = {}
    for r in rounds:
        taken = used.setdefault(r["city"], set())
        cand = list(minis.get(r["id"], []))
        for s in r["steps"]:
            t = load_tour(s["tour"]) if s.get("tour") else None
            if t: cand += [(x["name"], x["images"][0]["src"]) for x in t["stops"] if x.get("images")]
        want = COVER.get(r["id"])
        if want and want.startswith("wiki:") and images is not None:
            title = want[5:]
            try: images_for([title], images)
            except Exception as e: print("Omslag:", title, e)
            cand = [(want, im["src"]) for im in images.get(title, [])[:1]] + cand
        pick = next((src for n, src in cand if n == want and src not in taken), None) if want else None
        pick = pick or next((src for n, src in cand if src not in taken), None)
        if pick: r["img"] = pick; taken.add(pick)
        else: r.pop("img", None)

def main():
    rp = os.path.join(DATA, "rounds.json")
    rounds = json.load(open(rp, encoding="utf8"))
    authored = {}
    if os.path.isdir(RW):
        for f in sorted(os.listdir(RW)):
            if f.endswith(".json"): authored.update(json.load(open(os.path.join(RW, f), encoding="utf8")))
    cache = json.load(open(CACHE, encoding="utf8")) if os.path.exists(CACHE) else {}
    cache.setdefault("routes", {}); cache.setdefault("images", {})
    ip = os.path.join(DATA, "index.json"); index = json.load(open(ip, encoding="utf8"))
    walks = [e for e in index["tours"] if e.get("mode") == "walk" and not e.get("round")]
    for e in walks:
        t = load_tour(e["id"]); e["_ll"] = (t["stops"][0]["lat"], t["stops"][0]["lon"]) if t else None
    index["tours"] = [e for e in index["tours"] if not e.get("round")]
    old = [f for f in os.listdir(os.path.join(DATA, "tours")) if f.startswith("round-")]
    for f in old: os.remove(os.path.join(DATA, "tours", f))
    n_w = n_mini = 0
    minis = {}
    for r in rounds:
        steps = r["steps"]
        used = [load_tour(s["tour"]) for s in steps if s.get("tour")]
        used = [t for t in used if t]
        extra = authored.get(r["id"], {})
        # ändpunkter för varje steg
        ends = []
        for s in steps:
            if s.get("tour"):
                t = load_tour(s["tour"]); L = leg_line(t, s["from"], s["to"]) if t else None
                if L: s["line"] = L[0]; s["min"] = L[3]; ends.append((L[1], L[2]))
                else: ends.append((None, None))
            else:
                ll = stop_ll(r["city"], s.get("at", ""), used)
                ends.append((ll, None))
        for k, s in enumerate(steps):
            if s.get("tour"): continue
            ex = extra.get(str(k), {})
            for f in ("walk", "walk_en"):
                if ex.get(f): s[f] = ex[f]
            # man börjar gå där förra åkningen slutade (samma namn kan vara flera lägen, t.ex. Södra station)
            a = ends[k - 1][1] if k and steps[k - 1].get("tour") and ends[k - 1][1] else ends[k][0]
            nxt = steps[k + 1] if k + 1 < len(steps) else None
            b = (ends[k + 1][0] if nxt else None) or a
            end_name = (nxt.get("from") or nxt.get("at")) if nxt else s.get("at")
            if not a: continue
            pts = ex.get("pts", [])
            ll = [a] + [(p["lat"], p["lon"]) for p in pts] + [b]
            ll = [p for i, p in enumerate(ll) if i == 0 or dist(p, ll[i - 1]) > 15]
            if len(ll) < 2: ll = [a, a]
            rkey = "round|" + "|".join(f"{x:.5f},{y:.5f}" for x, y in ll)
            route, wps = None, [list(p) for p in ll]
            if len(ll) > 2 or ll[0] != ll[-1]:
                pv = {}
                for p in pts:
                    for j, q in enumerate(ll):
                        if dist(q, (p["lat"], p["lon"])) < 1 and ("via" in p or must_visit(p)): pv[j] = p["via"] if "via" in p else True
                route, kept = smart_route(ll, cache, "round", pv)
                if route: wps = [list(ll[j]) for j in kept]
            if not route: route = [[round(x, 6), round(y, 6)] for x, y in ll]
            m = length_m(route)
            s["m"] = int(round(m / 10) * 10)
            s["min"] = max(1, round(m / 1000 / SPEED_KMH * 60))
            s["line"] = [[round(p[0], 5), round(p[1], 5)] for p in simplify(route, 6)]
            s["end"] = end_name
            if m < 400 or (len(pts) < 2 and m < 700): s["short"] = True
            else: s.pop("short", None)
            fix_walk_minutes(s)
            s["near"] = [e["id"] for e in walks if e["city"] == r["city"] and e["_ll"] and min(dist(e["_ll"], p) for p in route[::3] + [route[-1]]) < 350][:2]
            n_w += 1
            if not pts: continue
            # en egen liten promenad med punkterna
            wid = f"round-{r['id']}-{k}"
            titles = sorted({x for p in pts for x in p.get("src", []) if not x.startswith("http")})
            images_for(titles, cache["images"])
            stops = []
            for p in pts:
                st = {"name": p["name"], "lat": p["lat"], "lon": p["lon"], "story": p["story"].strip(), "dur": round(len(p["story"]) / 14, 1), "tips": []}
                if p.get("story_en"): st["story_en"] = p["story_en"].strip()
                if p.get("kids"): st["kids"] = {"t": p["kids"].get("t", ""), "q": ""}
                if p.get("kids", {}).get("t_en"): st["kids"]["t_en"] = p["kids"]["t_en"]
                imgs = []
                for x in p.get("src", []):
                    for im in cache["images"].get(x, []):
                        if im["src"] not in {y["src"] for y in imgs}: imgs.append(im)
                if imgs: st["images"] = imgs[:2]; minis.setdefault(r["id"], []).append((p["name"], imgs[0]["src"]))
                if p.get("src"): st["src"] = p["src"]
                if p.get("more"): st["more"] = p["more"]
                stops.append(st)
            title = r["title"] + ": " + (s.get("at") or pts[0]["name"])
            title_en = (r.get("title_en") or r["title"]) + ": " + (s.get("at") or pts[0]["name"])
            talk = sum(len(p.get("story", "")) for p in pts) / 14 / 60
            t = {"id": wid, "group": wid, "city": r["city"], "mode": "walk", "line": "", "badge": "🚶", "round": r["id"], "step": k,
                 "label": title, "title": title, "title_en": title_en,
                 "pitch": s.get("walk", ""), "pitch_en": s.get("walk_en", ""),
                 "vehicle": "promenad", "vehicleLong": "promenad", "operator": "", "tab": "Promenader", "guide": None,
                 "speedKmh": SPEED_KMH, "dwellSec": 25, "route": route, "wps": wps, "stops": stops, "looks": [],
                 "from": s.get("at", ""), "to": end_name, "startNote": "", "endNote": "",
                 "km": round(m / 1000, 1), "minutes": round(m / 1000 / SPEED_KMH * 60 + talk * 0.5 + len(pts)), "variant": "", "color": COLOR,
                 "source": "Fakta: svenska Wikipedia och Hoppa på:s kunskapsbank. Gångvägen: © OpenStreetMaps bidragsgivare (ODbL), OSRM. Bilder: Wikimedia Commons."}
            json.dump(t, open(os.path.join(DATA, "tours", wid + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
            index["tours"].append({x: t.get(x) for x in ("id", "group", "city", "mode", "line", "badge", "label", "title", "title_en", "pitch", "pitch_en",
                                                         "vehicleLong", "from", "to", "variant", "color", "tab", "guide", "operator", "km", "minutes", "round", "step")}
                                  | {"guided": len(stops), "img": next((x["images"][0]["src"] for x in stops if x.get("images")), "")})
            s["wid"] = wid; s["pts"] = [p["name"] for p in pts]
            n_mini += 1
    for r in rounds:
        r["move_min"] = sum(s.get("min", 0) for s in r["steps"])
        if not r.get("ticket"): r["ticket"], r["ticket_en"] = ticket(r)
    for e in walks: e.pop("_ll", None)
    pick_covers(rounds, minis, cache["images"])
    json.dump(cache, open(CACHE, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(index, open(ip, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    json.dump(rounds, open(rp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Rundor: {len(rounds)}, gångdelar: {n_w}, guidade minipromenader: {n_mini}")

if __name__ == "__main__":
    main()
