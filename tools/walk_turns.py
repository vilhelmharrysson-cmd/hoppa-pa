"""Vägbeskrivning sväng för sväng för promenaderna (och rundornas minipromenader).

Körs efter walk_practical.py och rounds_build.py i den nattliga GitHub Action, och går att köra lokalt:

  python3 tools/walk_turns.py            # bara promenader vars punkter ändrats frågar OSRM
  python3 tools/walk_turns.py --offline  # använd bara cachen

För varje tur i public/data/tours med mode "walk" frågas OSRM för fotgängare (samma server och samma punkter
som walk_build.py/rounds_build.py ritade gångvägen med) efter svängarna, steps=true. Svaret sparas i
tools/walks/turns_cache.json, nyckel <id>|<hash av punkterna>. Svarar OSRM inte används senast sparade svar för
turen. Trappornas riktning (incline=up/down på OSM-vägen) hämtas från OpenStreetMaps API och sparas i samma cache.
Skriptet misslyckas aldrig bygget.

Resultatet läggs i turens JSON:
  "turns_v": 1,
  "turns": [{"m": meter längs turens "route" där manövern görs,
             "lat", "lon": punkten på "route",
             "type": "left"|"right"|"slight_left"|"slight_right"|"sharp_left"|"sharp_right"|"straight"|"uturn"
                     |"stairs_up"|"stairs_down"|"stairs"|"arrive",
             "turn"?: samma värden som type för svängar; bara på trappor som börjar direkt efter en sväng,
             "name": gatans/vägens namn eller "",
             "bearing_in", "bearing_out": kompassriktning (grader) in mot och ut från manövern,
             "text", "text_en": hel mening att läsa upp, utan avstånd ("Sväng vänster in på Haga Nygata."),
             "near", "near_en": kort form för en banner ("Vänster · Haga Nygata"),
             "audio"?, "audio_en"?: inspelat klipp (google_audio.py / piper_audio.py)}]
Listan är sorterad efter m och slutar alltid med "arrive". Appen mäter själv hur långt man gått längs "route"
och säger avståndet ("Om 30 meter: …"). Raka "fortsätt"-instruktioner tas bara med när man går över ett torg
eller in i en park eller byter till en ny gata värd att nämna; svängar närmare än MERGE m slås ihop (gatukorsningar),
svängar under MIN_ANGLE grader tas bort om inte OSRM kallar dem en gaffel.

Två allmänna klipp ("Du verkar ha gått av vägen.", "Nu är du på rätt väg igen.") finns i NAV och spelas in av
ljudskripten till public/data/nav_audio.json.
"""
import hashlib, json, math, os, re, sys, time, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
TOURS = os.path.join(DATA, "tours")
CACHE = os.path.join(HERE, "walks", "turns_cache.json")
PCACHE = os.path.join(HERE, "walks", "practical_cache.json")
sys.path.insert(0, HERE)
from walk_practical import Line, xy, route_hash

OSRM = "https://routing.openstreetmap.de/routed-foot/route/v1/foot/"
OSM_API = "https://api.openstreetmap.org/api/0.6/ways.json?ways="
UA = {"User-Agent": "hoppa-pa-build"}
VERSION = 1

MERGE = 18          # manövrer närmare än så här (m) blir en (t.ex. vänster–höger när man går över en gata)
JOG = 30            # en sväng och en sväng åt andra hållet inom så här många meter som tar ut varandra: nämns inte
MIN_ANGLE = 25      # mindre svängar än så här (grader) nämns inte, om inte OSRM säger gaffel
SNAP = 30           # manövrer längre än så här från turens väg (annan väg i OSRM i natt) hoppas över
STRAIGHT_GAP = 60   # "fortsätt rakt fram" bara om närmaste andra instruktion ligger minst så här långt bort
VIA_ANGLE = 60      # vid en hållplats (där man stått still och lyssnat) bara tydliga svängar

# allmänna klipp för appen, spelas in av google_audio.py och piper_audio.py → public/data/nav_audio.json
NAV = {"offroute": {"sv": "Du verkar ha gått av vägen.", "en": "You seem to have left the route."},
       "back": {"sv": "Nu är du på rätt väg igen.", "en": "You're back on the route."}}
NAV_JSON = os.path.join(DATA, "nav_audio.json")

def save_nav(lang, path_of):
    """Skriv ljudskriptets klipp för språket lang ("sv"/"en") till nav_audio.json. path_of(text) → sökväg eller None."""
    nav = json.load(open(NAV_JSON, encoding="utf8")) if os.path.exists(NAV_JSON) else {}
    for k, v in NAV.items():
        e = nav.setdefault(k, {})
        e["text"], e["text_en"] = v["sv"], v["en"]
        p = path_of(v[lang])
        if p: e[lang] = p
    json.dump(nav, open(NAV_JSON, "w", encoding="utf8"), ensure_ascii=False, indent=1)

# ---------- OSRM ----------

def wp_hash(wps):
    return hashlib.sha1(json.dumps([[round(a, 5), round(b, 5)] for a, b in wps]).encode()).hexdigest()[:12]

def waypoints(t):
    """Samma punkter som gångvägen ritades med: promenader = punkterna (walk_build.py), rundornas minipromenader =
    start + punkterna + mål (rounds_build.py; start och mål är vägens ändar, som OSRM redan lagt på närmaste väg)."""
    if t.get("wps"): return [tuple(p) for p in t["wps"]]       # vägpunkterna smart_route faktiskt använde
    ll = [(s["lat"], s["lon"]) for s in t["stops"]]
    if t.get("round"):
        ll = [tuple(t["route"][0])] + ll + [tuple(t["route"][-1])]
        ll = [p for i, p in enumerate(ll) if i == 0 or math.dist(xy(*p, p[0]), xy(*ll[i - 1], p[0])) > 15]
    return ll

def fetch_steps(wps):
    coords = ";".join(f"{lon},{lat}" for lat, lon in wps)
    url = f"{OSRM}{coords}?overview=false&steps=true"
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=60) as r:
                j = json.load(r)
            if j.get("code") != "Ok": print("  osrm:", j.get("code")); return None
            out = []
            for li, leg in enumerate(j["routes"][0]["legs"]):
                for s in leg["steps"]:
                    m = s["maneuver"]
                    x = {"leg": li, "type": m["type"], "mod": m.get("modifier", ""), "b0": m.get("bearing_before", 0),
                         "b1": m.get("bearing_after", 0), "lat": round(m["location"][1], 6), "lon": round(m["location"][0], 6),
                         "name": s.get("name", ""), "d": round(s["distance"], 1)}
                    if s.get("ref"): x["ref"] = s["ref"]
                    out.append(x)
            return out
        except Exception as e:
            print("  osrm: försöker igen:", str(e)[:120]); time.sleep(5 * (k + 1))
    return None

def fetch_inclines(ids):
    """OSM-väg-id → incline-taggen ("" om den saknas). None om API:t inte svarar."""
    out = {}
    ids = sorted(ids)
    for i in range(0, len(ids), 100):
        part = ids[i:i + 100]
        try:
            with urllib.request.urlopen(urllib.request.Request(OSM_API + ",".join(map(str, part)), headers=UA), timeout=60) as r:
                for e in json.load(r).get("elements", []): out[str(e["id"])] = e.get("tags", {}).get("incline", "")
        except Exception as e:
            print("  osm api:", str(e)[:120])
            if len(part) > 1 and getattr(e, "code", 0) in (404, 410):   # en borttagen väg fäller hela frågan
                for w in part:
                    r = fetch_inclines([w])
                    if r: out.update(r)
            else: return out or None
        time.sleep(1)
    return out

# ---------- geometri ----------

def project_near(line, pt, guess, window):
    """Som Line.project men bara inom ±window m från guess, så att en väg som går fram och tillbaka på samma gata
    får rätt varv. → (meter längs linjen, avstånd)"""
    best = (guess, 1e18)
    px, py = pt
    for i in range(len(line.P) - 1):
        if line.cum[i + 1] < guess - window or line.cum[i] > guess + window: continue
        (x1, y1), (x2, y2) = line.P[i], line.P[i + 1]
        dx, dy = x2 - x1, y2 - y1; L2 = dx * dx + dy * dy
        t = 0 if L2 == 0 else max(0.0, min(1.0, ((px - x1) * dx + (py - y1) * dy) / L2))
        d = math.hypot(px - (x1 + t * dx), py - (y1 + t * dy))
        if d < best[1]: best = (line.cum[i] + t * math.sqrt(L2), d)
    return best

def point_at(line, s, lat0):
    import bisect
    i = max(0, min(len(line.P) - 2, bisect.bisect_right(line.cum, s) - 1))
    L = line.cum[i + 1] - line.cum[i]
    f = 0 if L == 0 else max(0.0, min(1.0, (s - line.cum[i]) / L))
    x = line.P[i][0] + f * (line.P[i + 1][0] - line.P[i][0]); y = line.P[i][1] + f * (line.P[i + 1][1] - line.P[i][1])
    return round(y / 111320.0, 6), round(x / (111320.0 * math.cos(math.radians(lat0))), 6)

def retrace(line, s, lat0, cap=60):
    """Hur många meter vägen går tillbaka samma väg från s (en återvändsgränd till en hållplats)."""
    P = lambda u: xy(*point_at(line, u, lat0), lat0)
    k = 0
    while k < cap and s - k - 5 >= 0 and s + k + 5 <= line.cum[-1] and math.dist(P(s - k - 5), P(s + k + 5)) < 12: k += 5
    return k

def delta(b0, b1):
    """Svängvinkel i grader, positiv åt höger."""
    return (b1 - b0 + 540) % 360 - 180

def kind(d, fork_mod="", uturn=False):
    a = abs(d); side = "right" if d > 0 else "left"
    if a < MIN_ANGLE:
        if fork_mod: return "slight_" + ("right" if "right" in fork_mod else "left")
        return "straight"
    if a < 60: return "slight_" + side
    if a < 120: return side
    if a < 160 or not uturn: return "sharp_" + side
    return "uturn"

# ---------- namn och texter ----------

GENERIC = {"gångväg", "gångstig", "stig", "gång- och cykelväg", "gång och cykelväg", "gc-väg", "cykelväg", "cykelbana",
           "trottoar", "trappa", "trappor", "trappan", "gångbro", "gångtunnel", "promenadstråk", "footway", "path",
           "sidewalk", "steps", "cycleway", "pedestrian"}
PARK = re.compile(r"(park|parken|skog|skogen|lund|lunden|trädgård|trädgården|gården|hage|hagen)$", re.I)
UPTO = re.compile(r"(trappor|trappa|trappan|trapporna|stege)$", re.I)   # "mot Jakobs stege"
SQUARE = re.compile(r"(torg|torget|plats|platsen|plan|planen|kaj|kajen|bro|bron|brygga|bryggan|strand|stranden|piren)$", re.I)

def clean_name(n, ref=""):
    n = (n or "").strip()
    if not n or n == ref or len(n) <= 2 or n.lower() in GENERIC or not re.search(r"[A-Za-zÅÄÖåäö]{3}", n): return ""
    return n

def worth(old, new, after):
    """Är namnbytet värt en "fortsätt rakt fram"? Torg och parker alltid, annars en ny gata man går en bit på."""
    if not new or new == old: return False
    if PARK.search(new) or SQUARE.search(new): return True
    if old and (old in new or new in old): return False          # Linnégatan → Linnégatan norra, t.ex.
    return after >= 80 and (bool(old) or after >= 150)

SV = {"left": "vänster", "right": "höger"}
EN = {"left": "left", "right": "right"}

def texts(typ, name, fork=False, turn=None, final_to=""):
    """→ (text, text_en, near, near_en)"""
    side = typ.split("_")[-1]
    if typ.startswith("stairs"):
        ud = {"stairs_up": (" upp", " up", "Trappa upp", "Stairs up"), "stairs_down": (" ner", " down", "Trappa ner", "Stairs down"),
              "stairs": ("", "", "Trappa", "Stairs")}[typ]
        if turn and turn not in ("straight",):
            t0, e0, n0, ne0 = texts(turn, "")
            sv = t0.rstrip(".") + " och ta trappan" + ud[0] + "."
            en = e0.rstrip(".") + " and take the stairs" + ud[1] + "."
            return sv, en, n0 + " · " + ud[2].lower(), ne0 + " · " + ud[3].lower()
        return "Ta trappan" + ud[0] + ".", "Take the stairs" + ud[1] + ".", ud[2], ud[3]
    if typ == "arrive":
        if final_to: return f"Du är framme vid {final_to}.", f"You have arrived at {final_to}.", "Framme", "Arrived"
        return "Du är framme vid målet.", "You have arrived at the finish.", "Framme", "Arrived"
    if typ == "uturn":
        return "Vänd och gå tillbaka.", "Turn around and go back.", "Vänd", "Turn around"
    park, square = bool(name and PARK.search(name)), bool(name and SQUARE.search(name))
    if typ == "straight":
        if park: return f"Fortsätt rakt fram genom {name}.", f"Continue straight through {name}.", "Rakt fram · " + name, "Straight · " + name
        if square: return f"Fortsätt rakt fram över {name}.", f"Continue straight across {name}.", "Rakt fram · " + name, "Straight · " + name
        if name: return f"Fortsätt rakt fram in på {name}.", f"Continue straight onto {name}.", "Rakt fram · " + name, "Straight · " + name
        return "Fortsätt rakt fram.", "Continue straight ahead.", "Rakt fram", "Straight"
    on_sv = (" in i " if park else " ut på " if square else " mot " if UPTO.search(name) else " in på ") + name if name else ""
    on_en = (" into " if park else " onto ") + name if name else ""
    if typ.startswith("slight"):
        sv = f"Håll {SV[side]}" + (" vid gaffeln" if fork and not name else "") + on_sv + "."
        en = f"Keep {EN[side]}" + (" at the fork" if fork and not name else "") + on_en + "."
        n_sv, n_en = f"Håll {SV[side]}", f"Keep {EN[side]}"
    elif typ.startswith("sharp"):
        sv, en = f"Sväng skarpt {SV[side]}{on_sv}.", f"Make a sharp {EN[side]}{on_en}."
        n_sv, n_en = f"Skarpt {SV[side]}", f"Sharp {EN[side]}"
    else:
        sv, en = f"Sväng {SV[side]}{on_sv}.", f"Turn {EN[side]}{on_en}."
        n_sv, n_en = SV[side].capitalize(), EN[side].capitalize()
    if name: n_sv, n_en = n_sv + " · " + name, n_en + " · " + name
    return sv, en, n_sv, n_en

# ---------- trappor ----------

def stair_flights(t, pels, inclines):
    """practical.steps → [(m där trappan börjar, "stairs_up"|"stairs_down"|"stairs")]. Upp eller ner bara när alla
    OSM-vägar i trappan som har incline=up/down (riktningen räknas längs vägens nodordning) säger samma sak."""
    steps = (t.get("practical") or {}).get("steps") or []
    if not steps: return []
    lat0 = sum(p[0] for p in t["route"]) / len(t["route"])
    line = Line(t["route"], lat0)
    ways = []
    for e in pels or []:
        if e["tags"].get("highway") != "steps" or len(e.get("g", [])) < 2: continue
        P = [xy(a, b, lat0) for a, b in e["g"]]
        pr = [line.project(p) for p in P]
        if sum(d for _, d, _ in pr) / len(pr) > 8: continue
        ways.append((min(s for s, _, _ in pr), max(s for s, _, _ in pr), pr[0][0] < pr[-1][0], str(e["id"]), e["tags"]))
    out = []
    for f in steps:
        half = f.get("len", 0) / 2
        lo, hi = f["m"] - half - 10, f["m"] + half + 10
        mine = [w for w in ways if w[1] >= lo and w[0] <= hi]
        start = min([w[0] for w in mine if w[0] >= lo - 5] or [f["m"] - half])
        dirs = set()
        for s0, s1, forward, wid, tags in mine:
            inc = (tags.get("incline") or inclines.get(wid) or "").strip().lower()
            if inc in ("up", "down"): up = inc == "up"
            elif re.match(r"^[+-]?\d+(\.\d+)?\s*(%|°)$", inc): up = not inc.startswith("-")
            else: continue
            dirs.add(up == forward)
        typ = "stairs" if len(dirs) != 1 else ("stairs_up" if dirs.pop() else "stairs_down")
        out.append((max(0.0, start), typ))
    return out

# ---------- svängarna ----------

def build_turns(t, steps, flights):
    route = t["route"]
    lat0 = sum(p[0] for p in route) / len(route)
    line = Line(route, lat0); total = line.cum[-1]
    osrm_total = sum(s["d"] for s in steps) or total
    scale = total / osrm_total
    cands, acc, prev_name, skipped = [], 0.0, "", 0
    for i, st in enumerate(steps):
        here = acc; acc += st["d"]
        name = clean_name(st["name"], st.get("ref", ""))
        if st["type"] == "arrive": continue
        if st["type"] == "depart":
            if st["leg"] == 0 or i == 0 or steps[i - 1]["type"] != "arrive": prev_name = name; continue
            c = {"via": True, "b0": steps[i - 1]["b0"], "b1": st["b1"]}       # vid en hållplats: kom in – gå vidare
        else:
            c = {"via": False, "b0": st["b0"], "b1": st["b1"]}
        m, d = project_near(line, xy(st["lat"], st["lon"], lat0), here * scale, 150)
        if d > SNAP: skipped += 1; prev_name = name; continue
        c.update(m=m, name=name, prev=prev_name, after=st["d"],
                 fork=st["mod"] if st["type"] == "fork" and st["mod"] not in ("straight", "") else "", uturn=st["mod"] == "uturn")
        cands.append(c); prev_name = name
    # slå ihop manövrer som ligger tätt (gatukorsningar, små hack i trottoaren)
    groups = []
    for c in sorted(cands, key=lambda c: c["m"]):
        if groups and c["m"] - groups[-1][-1]["m"] < MERGE: groups[-1].append(c)
        else: groups.append([c])
    # vänster och strax efter höger (eller tvärtom) tillbaka åt samma håll: ett hack över gatan, inte en sväng
    net = lambda g: delta(g[0]["b0"], g[-1]["b1"])
    via = lambda g: any(c["via"] for c in g)
    i, calm = 0, []
    while i < len(groups):
        g, h = groups[i], groups[i + 1] if i + 1 < len(groups) else None
        if (h and not via(g) and not via(h) and h[0]["m"] - g[0]["m"] < JOG and abs(net(g)) >= MIN_ANGLE and abs(net(h)) >= MIN_ANGLE
                and net(g) * net(h) < 0 and abs(delta(g[0]["b0"], h[-1]["b1"])) < MIN_ANGLE):
            i += 2; continue
        calm.append(g); i += 1
    out = []
    for g in calm:
        a, z = g[0], g[-1]
        d = net(g)
        # två högersvängar tätt (en hårnål upp för en backe) är en skarp högersväng, inte "vänd": sidan tas från
        # summan av svängarna; "vänd" bara när OSRM säger det eller vid en hållplats där vägen går tillbaka
        turned = sum(delta(c["b0"], c["b1"]) for c in g)
        if abs(d) >= 160 and abs(turned) > 90: d = math.copysign(abs(d), turned)
        fork = next((c["fork"] for c in g if c["fork"]), "")
        typ = kind(d, fork if len(g) == 1 else "", via(g) or any(c["uturn"] for c in g))
        name = next((c["name"] for c in reversed(g) if c["name"]), "")
        if via(g) and abs(d) < VIA_ANGLE: continue
        # "vänd" vid en hållplats bara om vägen verkligen går tillbaka en bit, inte för en snutt på några meter
        # som OSRM ritat ut till punkten (dit man inte går, uppläsningen startar ändå)
        if typ == "uturn" and retrace(line, a["m"], lat0) < 25: continue
        if typ == "straight" and not worth(a["prev"], z["name"], z["after"]): continue
        out.append({"m": a["m"], "type": typ, "name": name, "bearing_in": round(a["b0"]) % 360, "bearing_out": round(z["b1"]) % 360,
                    "_fork": bool(fork)})
    # trappor: en egen manöver vid trappans början; ligger en sväng precis före slås de ihop
    for m, typ in flights:
        near_turn = [x for x in out if not x["type"].startswith("stairs") and m - 20 <= x["m"] <= m + 5]
        x = {"m": m, "type": typ, "name": "", "bearing_in": None, "bearing_out": None}
        if near_turn:
            tr = near_turn[0]; out.remove(tr)
            x.update(m=min(m, tr["m"]), bearing_in=tr["bearing_in"], bearing_out=tr["bearing_out"])
            if tr["type"] != "straight": x["turn"] = tr["type"]
        out.append(x)
    out.sort(key=lambda x: x["m"])
    # "fortsätt rakt fram" bara där det är lugnt omkring, och inte två gånger i rad på samma namn
    keep = []
    for i, x in enumerate(out):
        if x["type"] == "straight":
            nb = [y["m"] for j, y in enumerate(out) if j != i and y["type"] != "straight"] + [total]
            if min(abs(y - x["m"]) for y in nb) < STRAIGHT_GAP: continue
            if keep and keep[-1]["type"] == "straight" and keep[-1]["name"] == x["name"]: continue
        keep.append(x)
    keep = [x for x in keep if total - x["m"] > 10 or x["type"].startswith("stairs")]
    keep.append({"m": total, "type": "arrive", "name": "", "bearing_in": None, "bearing_out": None})
    res = []
    for x in keep:
        lat, lon = point_at(line, x["m"], lat0)
        bi, bo = x["bearing_in"], x["bearing_out"]
        if bi is None:                                  # trappor och målet: riktningen längs vägen
            i0, i1 = point_at(line, max(0, x["m"] - 10), lat0), point_at(line, min(total, x["m"] + 10), lat0)
            b = round(math.degrees(math.atan2((i1[1] - i0[1]) * math.cos(math.radians(lat0)), i1[0] - i0[0]))) % 360
            bi = bo = b
        sv, en, nsv, nen = texts(x["type"], x["name"], x.get("_fork"), x.get("turn"),
                                 t.get("to", "") if t.get("round") and x["type"] == "arrive" else "")
        y = {"m": round(x["m"]), "lat": lat, "lon": lon, "type": x["type"]}
        if x.get("turn"): y["turn"] = x["turn"]
        y.update(name=x["name"], bearing_in=bi, bearing_out=bo, text=sv, text_en=en, near=nsv, near_en=nen)
        res.append(y)
    return res, skipped

# ---------- huvudprogram ----------

def walk_tours():
    for f in sorted(os.listdir(TOURS)):
        if not f.endswith(".json"): continue
        p = os.path.join(TOURS, f)
        t = json.load(open(p, encoding="utf8"))
        if t.get("mode") == "walk" and len(t.get("route", [])) >= 2 and t.get("stops"): yield p, t

def save(cache):
    """En rad per nyckel, som practical_cache.json, så att git-diffen bara visar det som ändrats."""
    with open(CACHE, "w", encoding="utf8") as f:
        f.write("{\n" + ",\n".join(json.dumps(k, ensure_ascii=False) + ":" + json.dumps(cache[k], ensure_ascii=False, separators=(",", ":"))
                                    for k in sorted(cache)) + "\n}\n")

def main():
    offline = "--offline" in sys.argv
    cache = json.load(open(CACHE, encoding="utf8")) if os.path.exists(CACHE) else {}
    pcache = json.load(open(PCACHE, encoding="utf8")) if os.path.exists(PCACHE) else {}
    inclines = cache.get("_incline", {})
    used, ids, changed, stats = set(), set(), False, []
    tours = list(walk_tours())
    # trappornas riktning: hämta incline för OSM-trappor som inte slagits upp än
    def pels_for(t):
        key = f"{t['id']}|{route_hash(t['route'])}"
        if key in pcache: return pcache[key]
        old = [k for k in pcache if k.split("|")[0] == t["id"]]
        return pcache[old[-1]] if old else []
    step_ids = {str(e["id"]) for _, t in tours if (t.get("practical") or {}).get("steps")
                for e in pels_for(t) if e["tags"].get("highway") == "steps" and "incline" not in e["tags"]}
    todo = step_ids - set(inclines)
    if todo and not offline:
        print("OSM: incline för", len(todo), "trappor")
        got = fetch_inclines(todo)
        if got: inclines.update(got); changed = True
    for path, t in tours:
        ids.add(t["id"])
        wps = waypoints(t)
        key = f"{t['id']}|{wp_hash(wps)}"
        steps = cache.get(key)
        if steps is None and not offline:
            print("OSRM:", t["id"])
            steps = fetch_steps(wps)
            if steps is not None:
                cache[key] = steps; changed = True; save(cache)
            time.sleep(1)
        if steps is None:
            old = [k for k in cache if k.split("|")[0] == t["id"]]
            if old: key = old[-1]; steps = cache[key]; print("  använder äldre svängar för", t["id"])
        if steps is None:
            print("  inga svängar för", t["id"]); continue
        used.add(key)
        turns, skipped = build_turns(t, steps, stair_flights(t, pels_for(t), inclines))
        t["turns"], t["turns_v"] = turns, VERSION
        json.dump(t, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        km = t["route"] and Line(t["route"], t["route"][0][0]).cum[-1]
        stats.append((t["id"], len(turns), km))
        print(f"  {t['id']}: {len(turns)} instruktioner, {round(km / max(1, len(turns)))} m mellan"
              + (f", {skipped} manövrer utanför vägen" if skipped else ""))
    # rensa bort svar för gamla punkter och borttagna turer
    if ids:
        for k in [k for k in cache if not k.startswith("_") and k not in used and (k.split("|")[0] in {u.split("|")[0] for u in used} or k.split("|")[0] not in ids)]:
            del cache[k]; changed = True
        keep = {str(e["id"]) for _, t in tours for e in pels_for(t) if e["tags"].get("highway") == "steps"}
        if any(w not in keep for w in inclines): inclines = {w: v for w, v in inclines.items() if w in keep}; changed = True
    if inclines: cache["_incline"] = inclines
    if changed: save(cache)
    print("Svängar:", len(stats), "turer")

if __name__ == "__main__":
    try: main()
    except Exception as e:           # får aldrig stoppa bygget
        import traceback; traceback.print_exc()
        print("::warning::walk_turns misslyckades:", e)
