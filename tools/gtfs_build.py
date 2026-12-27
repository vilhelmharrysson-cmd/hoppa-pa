"""Bygger alla turer från SL:s och Västtrafiks officiella tidtabellsdata (GTFS Regional, Trafiklab).

Körs varje natt av .github/workflows/data.yml. Kräver miljövariabeln TRAFIKLAB_KEY
(nyckel för "GTFS Regional Static" på trafiklab.se).

Utdata:
  public/data/index.json          lista över alla turer (för linjeväljaren)
  public/data/tours/<id>.json     en fil per tur: linjeform, hållplatser, berättelser, "titta ut"

För varje linje och riktning väljs det vanligaste körmönstret (flest turer). Berättelser och
"titta ut" kommer från platsbiblioteken i content_gbg.py och content_sthlm.py.

Lokalt:  TRAFIKLAB_KEY=... python3 tools/gtfs_build.py [--cache katalog]
"""
import collections, csv, io, json, math, os, re, sys, unicodedata, urllib.request, zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "public", "data")
sys.path.insert(0, HERE)
from content_sthlm import PLACES as _STH, LOOKS as STH_LOOKS, LINE_NAMES as STH_LINE_NAMES  # noqa: E402

_G = json.load(open(os.path.join(HERE, "places_gbg.json"), encoding="utf8"))
GBG_LOOKS = _G["looks"]

def _normlib(lib):
    return {norm(k): v for k, v in lib.items()}

FEEDS = {
  "vt": {"city": "Göteborg", "operator": "Västtrafik", "bbox": (57.58, 11.60, 57.86, 12.20), "api": "vt"},
  "sl": {"city": "Stockholm", "operator": "SL", "bbox": (59.22, 17.78, 59.44, 18.22), "api": "sl"},
}
# GTFS route_type -> färdmedel. Tunnelbana och tåg är inte med (inte sightseeing från fönstret).
MODES = {0: "tram", 900: "tram", 901: "tram", 902: "tram", 3: "bus", 700: "bus", 701: "bus", 702: "bus",
         704: "bus", 705: "bus", 711: "bus", 712: "bus", 715: "bus", 717: "bus", 4: "boat", 1000: "boat",
         1200: "boat"}
MODE_SV = {"tram": ("spårvagn", "vagn"), "bus": ("buss", "buss"), "boat": ("båt", "båt")}
# Roslagsbanan och Saltsjöbanan är lokaltåg, men SL:s data klassar dem som spårväg (läget "tram" behålls för
# id:n och filter). I titeln ("Roslagsbanan 29") och välkomstfrasen används banans namn i stället för "spårvagn".
SL_RAIL_NAMES = {"25": "Saltsjöbanan", "26": "Saltsjöbanan", "27": "Roslagsbanan", "28": "Roslagsbanan", "29": "Roslagsbanan"}
SPEED = {"tram": 22, "bus": 18, "boat": 20}   # km/h i rörelse
DWELL = {"tram": 15, "bus": 15, "boat": 60}   # sekunder per hållplats
# Västtrafiks linjefärger (spårvagnar och stombussar, linjekartan juni 2026). [bakgrund, text]
VT_COLORS = {"1": ["#ffffff", "#231f20"], "2": ["#fddd04", "#0f3549"], "3": ["#1476c6", "#ffffff"],
             "4": ["#00a363", "#ffffff"], "5": ["#ee293d", "#ffffff"], "6": ["#f68b1a", "#0f3549"],
             "7": ["#994b0b", "#ffffff"], "8": ["#a32b9b", "#ffffff"], "9": ["#bfe8fa", "#0f3549"],
             "10": ["#c2e577", "#0f3549"], "11": ["#231f20", "#ffffff"], "12": ["#61c9b1", "#0f3549"]}
VT_BUS_COLORS = {"16": ["#0f3549", "#ffffff"], "17": ["#1d2a6b", "#fddd04"], "18": ["#231f20", "#fddd04"],
                 "19": ["#e4007d", "#ffffff"], "21": ["#a32b9b", "#ffffff"], "25": ["#1476c6", "#ffffff"]}
DEFAULT_COLORS = {("vt", "bus"): ["#0071b9", "#ffffff"], ("vt", "boat"): ["#61c9b1", "#0f3549"],
                  ("vt", "tram"): ["#0f3549", "#ffffff"], ("sl", "bus"): ["#d71d24", "#ffffff"],
                  ("sl", "boat"): ["#0089ca", "#ffffff"], ("sl", "tram"): ["#7b8086", "#ffffff"]}
SL_BLUE = ["#0089ca", "#ffffff"]   # SL:s blåbussar (stomlinjer)
SL_TRAM_COLORS = {"7": ["#7b8086", "#ffffff"], "12": ["#7b8086", "#ffffff"], "21": ["#7b8086", "#ffffff"],
                  "30": ["#d77d00", "#ffffff"], "31": ["#d77d00", "#ffffff"]}

def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "", s)

def slug(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9]+", "-", s).strip("-")

def fetch(op, cache):
    path = os.path.join(cache, f"{op}.zip") if cache else None
    if path and os.path.exists(path):
        return open(path, "rb").read()
    key = os.environ.get("TRAFIKLAB_KEY")
    if not key:
        sys.exit("TRAFIKLAB_KEY saknas")
    url = f"https://opendata.samtrafiken.se/gtfs/{op}/{op}.zip?key={key}"
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", "User-Agent": "hoppa-pa-databygge"})
    data = urllib.request.urlopen(req, timeout=600).read()
    if path:
        os.makedirs(cache, exist_ok=True); open(path, "wb").write(data)
    return data

def rows(z, name):
    with z.open(name) as f:
        yield from csv.DictReader(io.TextIOWrapper(f, encoding="utf-8-sig"))

def xy(lat, lon, lat0):
    return (lon * 111320.0 * math.cos(math.radians(lat0)), lat * 111320.0)

def rdp(pts, eps):
    if len(pts) < 3: return pts
    (x1, y1), (x2, y2) = pts[0][2:], pts[-1][2:]
    dx, dy = x2 - x1, y2 - y1; L = math.hypot(dx, dy) or 1e-9
    dmax, idx = 0, 0
    for i in range(1, len(pts) - 1):
        x, y = pts[i][2:]
        # ringlinje (start = slut): mät mot punkten, annars blir alla avstånd noll och linjen försvinner
        d = abs(dy * x - dx * y + x2 * y1 - y2 * x1) / L if L > 1 else math.hypot(x - x1, y - y1)
        if d > dmax: dmax, idx = d, i
    if dmax > eps: return rdp(pts[: idx + 1], eps)[:-1] + rdp(pts[idx:], eps)
    return [pts[0], pts[-1]]

def project(pt, P, cum, s_min=-1e18):
    best = (0, 1e18, 0)
    for i in range(len(P) - 1):
        if cum[i + 1] < s_min - 1: continue
        (x1, y1), (x2, y2) = P[i], P[i + 1]
        dx, dy = x2 - x1, y2 - y1; L2 = dx * dx + dy * dy or 1e-9
        t = max(0, min(1, ((pt[0] - x1) * dx + (pt[1] - y1) * dy) / L2))
        d = math.hypot(pt[0] - (x1 + t * dx), pt[1] - (y1 + t * dy))
        s = cum[i] + t * math.sqrt(L2)
        if s < s_min - 1: continue
        if d < best[1]: best = (s, d, i)
    return best

def inside(b, lat, lon):
    return b[0] <= lat <= b[2] and b[1] <= lon <= b[3]

def color_for(op, mode, line, group):
    if op == "vt":
        if mode == "tram" and line in VT_COLORS: return VT_COLORS[line]
        if mode == "bus" and line in VT_BUS_COLORS: return VT_BUS_COLORS[line]
    if op == "sl":
        if mode == "tram" and line in SL_TRAM_COLORS: return SL_TRAM_COLORS[line]
        if mode == "bus" and (group or "").lower().startswith("blåbuss"): return SL_BLUE
    return DEFAULT_COLORS.get((op, mode), ["#0f3549", "#ffffff"])

def place_story(lib, name, nxt, first):
    p = lib.get(norm(name))
    if not p: return None
    imgs = p.get("images", [])
    src = (p.get("sources") or [None])[0]   # vad texten främst handlar om (kunskapsbanken), för dubblettkollen
    if first and p.get("asFirst"): return {"story": p["asFirst"], "tips": p.get("tips", []), "images": imgs}
    for v in p.get("variants", []):
        if nxt in v["ifNext"]:
            return {"story": v["story"], "tips": p.get("tips", []), "images": imgs}
    if "story" not in p: return None
    return {"story": p["story"], "tips": p.get("tips", []), "images": imgs, "src": src}

# --- samma ämne bara en gång per tur -------------------------------------------------------------
# Platsbiblioteket har en text per hållplatsnamn, och närliggande hållplatser har ofta fått texter om samma sak
# (Lövgärdets kyrka vid tre hållplatser i rad). På ringlinjer kommer dessutom samma hållplats två gånger.
# Två texter räknas som samma ämne om kunskapsbanken anger samma huvudkälla, eller om de delar mer än 15 % av
# sina ordfyrlingar (räknat på den kortare texten). Texten behålls vid den hållplats som ligger närmast ämnet
# (tools/tip_places.json, annars hållplatsen som texten själv nämner), vid lika avstånd den första; övriga
# hållplatser blir tysta. Välkomst- och slutfraserna läggs på efteråt och påverkas inte.
_TIP_POS = None
def tip_pos():
    global _TIP_POS
    if _TIP_POS is None:
        p = os.path.join(HERE, "tip_places.json")
        _TIP_POS = json.load(open(p, encoding="utf8")) if os.path.exists(p) else {}
    return _TIP_POS

def grams4(text):
    w = re.findall(r"\w+", (text or "").lower())
    return {tuple(w[i:i + 4]) for i in range(len(w) - 3)}

def same_subject(a, b):
    if a["story"] == b["story"]: return True
    if a.get("src") and b.get("src") and norm(a["src"]) == norm(b["src"]): return True
    ga, gb = a["_g"], b["_g"]
    return bool(ga and gb) and len(ga & gb) / min(len(ga), len(gb)) > 0.15

def _m(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)

def subject_pos(city, pl):
    """Var ämnet ligger: huvudkällan eller första tipset i tools/tip_places.json."""
    tp = tip_pos()
    for n in [pl.get("src")] + [t[0] for t in pl.get("tips", [])[:1]]:
        if n and f"{city}|{n}" in tp: return tp[f"{city}|{n}"][:2]
    return None

def mentions(name, text):
    ws = [w for w in re.findall(r"[A-Za-zÅÄÖåäöéÉü]+", re.sub(r"\(.*?\)", "", name)) if len(w) >= 4]
    return any(re.search(r"(?<![\wåäö])" + re.escape(w) + r"(?![\wåäö])", text, re.I) for w in ws)

def dedupe_subjects(pls, stops, city):
    """pls[k] = place_story för hållplats k (eller None), stops[k] = (namn, lat, lon). Sätter dubbletter till None.
    Grupperna byggs så att alla texter i en grupp handlar om samma sak parvis (ingen kedja A~B~C där A och C
    handlar om olika saker); överlapp som ändå blir kvar mellan grupperna rensas efteråt. Returnerar antalet borttagna."""
    idx = [k for k, pl in enumerate(pls) if pl]
    for k in idx: pls[k]["_g"] = grams4(pls[k]["story"])
    groups = []
    for k in idx:
        g = next((g for g in groups if all(same_subject(pls[k], pls[j]) for j in g)), None)
        if g is None: groups.append([k])
        else: g.append(k)
    def best(g):
        pos = next((p for p in (subject_pos(city, pls[k]) for k in g) if p), None)
        def cost(k):
            if pos: return (round(_m(stops[k][1:3], pos) / 50), k)      # 50 m-steg: nästan lika nära = första
            return (0 if mentions(stops[k][0], pls[k]["story"]) else 1, k)
        return min(g, key=cost)
    keep = sorted(best(g) for g in groups)
    while True:
        pair = next(((a, b) for i, a in enumerate(keep) for b in keep[i + 1:] if same_subject(pls[a], pls[b])), None)
        if not pair: break
        keep.remove(next(k for k in pair if k != best(list(pair))))
    dropped = 0
    for k in idx:
        pls[k].pop("_g", None)
        if k not in keep: pls[k] = None; dropped += 1
    return dropped

def sl_line_groups():
    """SL:s linjelista (öppet API, ingen nyckel): linjegrupp per linjenummer, t.ex. Blåbuss."""
    try:
        d = json.load(urllib.request.urlopen("https://transport.integration.sl.se/v1/lines?transport_authority_id=1", timeout=60))
        return {(m, l["designation"]): (l.get("group_of_lines") or l.get("name") or "")
                for m, ls in d.items() if isinstance(ls, list) for l in ls}
    except Exception as e:
        print("SL:s linjelista gick inte att hämta:", e); return {}

def build_feed(op, z):
    F = FEEDS[op]
    routes = {}
    for r in rows(z, "routes.txt"):
        mode = MODES.get(int(r.get("route_type") or -1))
        if mode: routes[r["route_id"]] = {"line": (r.get("route_short_name") or "").strip(), "long": r.get("route_long_name") or "",
                                          "mode": mode, "desc": r.get("route_desc") or ""}
    # vanligaste körmönster per linje och riktning
    pat = collections.Counter(); heads = collections.defaultdict(collections.Counter); rep = {}
    for t in rows(z, "trips.txt"):
        if t["route_id"] not in routes: continue
        k = (t["route_id"], t.get("direction_id") or "0", t.get("shape_id") or "")
        pat[k] += 1; heads[k][t.get("trip_headsign") or ""] += 1; rep.setdefault(k, t["trip_id"])
    best = {}
    for (rid, d, sh), n in pat.items():
        if (rid, d) not in best or n > pat[best[(rid, d)]]: best[(rid, d)] = (rid, d, sh)
    want_trips = {rep[k]: k for k in best.values()}
    seq = collections.defaultdict(list); shead = {}
    for st in rows(z, "stop_times.txt"):
        k = want_trips.get(st["trip_id"])
        if k:
            seq[k].append((int(st["stop_sequence"]), st["stop_id"]))
            # skyltens text: vissa trafikföretag anger den per hållplats (stop_headsign) i stället för per tur
            h = (st.get("stop_headsign") or "").strip(); sq = int(st["stop_sequence"])
            if h and (k not in shead or sq < shead[k][0]): shead[k] = (sq, h)
    stops = {}
    for s in rows(z, "stops.txt"):
        stops[s["stop_id"]] = (s["stop_name"], float(s["stop_lat"]), float(s["stop_lon"]), s.get("parent_station") or "")
    want_shapes = {k[2] for k in best.values() if k[2]}
    shp = collections.defaultdict(list)
    if "shapes.txt" in z.namelist():
        for s in rows(z, "shapes.txt"):
            if s["shape_id"] in want_shapes:
                shp[s["shape_id"]].append((int(s["shape_pt_sequence"]), float(s["shape_pt_lat"]), float(s["shape_pt_lon"])))
    out = []
    for k in best.values():
        rid, d, sh = k
        R = routes[rid]
        if not R["line"] or k not in seq: continue
        if not re.search(r"\d", R["line"]): continue   # t.ex. Västtrafiks extravagnar "X" och "BÅT"
        st = [stops[sid] for _, sid in sorted(seq[k]) if sid in stops]
        names = []
        for nm, la, lo, par in st:
            nm = re.sub(r"\s*\(.*?\)$", "", nm).strip()
            if not names or names[-1][0] != nm: names.append((nm, la, lo))
        if len(names) < 2: continue
        share = sum(inside(F["bbox"], la, lo) for _, la, lo in names) / len(names)
        if share < 0.6: continue
        geo = [(la, lo) for _, la, lo in sorted(shp[sh])] if sh in shp else [(la, lo) for _, la, lo in names]
        out.append({"op": op, "route_id": rid, "dir": d, "line": R["line"], "mode": R["mode"], "desc": R["desc"],
                    "head": heads[k].most_common(1)[0][0] or (shead[k][1] if k in shead else ""), "trips": pat[k], "stops": names, "geo": geo})
    return out

def welcome(long_, line, to, mins, named=None):
    veh = named if named else f"{long_} {line}"
    return f"Välkommen ombord på {veh} mot {to}! Resan tar ungefär {mins} minuter."

def bare_story(story):
    """Bara välkomst- eller slutfrasen, utan berättelse om platsen (t.ex. när texten redan berättats tidigare på turen)."""
    return bool(re.fullmatch(r"Välkommen ombord på .+? Resan tar ungefär \d+ minuter\. Luta dig tillbaka och titta ut genom fönstret\."
                             r"|Snart är vi framme vid ändhållplatsen [^.]+\. Tack för att du åkte med!", story or ""))

def make_tour(p):
    op, F = p["op"], FEEDS[p["op"]]
    mode, line = p["mode"], p["line"]
    long_, short_ = MODE_SV[mode]
    named = SL_RAIL_NAMES.get(line) if op == "sl" and mode == "tram" else None
    if named: long_, short_ = named, "tåg"
    lib = GBG_PLACES if op == "vt" else STH_PLACES
    looks = GBG_LOOKS if op == "vt" else STH_LOOKS
    geo = p["geo"]; lat0 = geo[0][0]
    P = [xy(a, b, lat0) for a, b in geo]
    cum = [0.0]
    for i in range(1, len(P)): cum.append(cum[-1] + math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]))
    proj, s_prev = [], -1e18
    for nm, la, lo in p["stops"]:
        s, dd, _ = project(xy(la, lo, lat0), P, cum, s_prev); proj.append((nm, la, lo, s)); s_prev = s
    first, last = proj[0][0], proj[-1][0]
    to = p["head"] or last
    length = max(1, proj[-1][3] - proj[0][3])
    mins = round(length / (SPEED[mode] / 3.6) / 60 + len(proj) * DWELL[mode] / 60)
    pls = [place_story(lib, nm, proj[k + 1][0] if k + 1 < len(proj) else None, k == 0) for k, (nm, *_) in enumerate(proj)]
    dedupe_subjects(pls, [q[:3] for q in proj], F["city"])
    stops_out = []
    for k, (nm, la, lo, s) in enumerate(proj):
        st = {"name": nm, "lat": round(la, 6), "lon": round(lo, 6)}
        pl = pls[k]
        if k == 0:
            intro = welcome(long_, line, to, mins, named)
            pl = {"story": intro + (" " + pl["story"] if pl else " Luta dig tillbaka och titta ut genom fönstret."),
                  "tips": pl["tips"] if pl else [], "images": pl.get("images", []) if pl else []}
        elif k == len(proj) - 1:
            body = pl["story"] if pl else ""
            story = body if body.startswith(("Ändhållplats", "Snart är vi framme")) else \
                f"Snart är vi framme vid ändhållplatsen {nm}." + (" " + body if body else "")
            if not story.endswith("Tack för att du åkte med!"): story += " Tack för att du åkte med!"
            pl = {"story": story, "tips": pl["tips"] if pl else [], "images": pl.get("images", []) if pl else []}
        if pl:
            st.update({"story": pl["story"], "tips": pl["tips"], "dur": round(len(pl["story"]) / 14, 1)})
            if pl.get("images"): st["images"] = pl["images"][:4]
        stops_out.append(st)
    looks_out = []
    for L in looks:
        if L.get("modes") and mode not in L["modes"]: continue
        s, d, i = project(xy(L["lat"], L["lon"], lat0), P, cum)
        if d > L["r"] or i >= len(P) - 1: continue
        text = L["text"]
        if "{side}" in text:
            (x1, y1), (x2, y2) = P[i], P[i + 1]; sx, sy = xy(L["lat"], L["lon"], lat0)
            fx, fy = x2 - x1, y2 - y1; fl = math.hypot(fx, fy) or 1
            cross = (fx * (sy - y1) - fy * (sx - x1)) / fl
            text = text.replace("{side}", "Rakt fram" if abs(cross) < 35 else ("Till vänster" if cross > 0 else "Till höger"))
        looks_out.append({"id": L["id"], "lat": L["lat"], "lon": L["lon"], "r": L["r"], "text": text, "dur": round(len(text) / 14, 1)})
    pts = [(geo[i][0], geo[i][1], P[i][0], P[i][1]) for i in range(len(geo)) if proj[0][3] - 30 <= cum[i] <= proj[-1][3] + 30]
    route = [[round(a, 6), round(b, 6)] for a, b, _, _ in rdp(pts, 6)] or [[p["stops"][0][1], p["stops"][0][2]]]
    city = F["city"]
    group = f"{slug(city)}-{mode}-{slug(line)}"
    return {
        "id": f"{group}-{slug(to)}", "group": group, "city": city, "mode": mode, "line": line,
        "vehicle": short_, "vehicleLong": long_, "operator": F["operator"], "api": F["api"],
        "tab": STH_LINE_NAMES.get(line, "") if op == "sl" and mode != "bus" else "",
        "guide": None, "speedKmh": SPEED[mode], "dwellSec": DWELL[mode], "route": route, "stops": stops_out,
        "looks": looks_out, "from": first, "to": to, "variant": f"Mot {to}",
        "color": color_for(op, mode, line, p["desc"]), "trips": p["trips"],
        "source": f"{F['operator']} via Trafiklab (GTFS Regional)",
    }

def main():
    cache = sys.argv[sys.argv.index("--cache") + 1] if "--cache" in sys.argv else None
    global GBG_PLACES, STH_PLACES
    # Kunskapsbanken (places_extra.json) fylls på med research; handskrivna texter går före.
    extra_path = os.path.join(HERE, "places_extra.json")
    extra = json.load(open(extra_path, encoding="utf8")) if os.path.exists(extra_path) else {}
    # Färdigskrivna texter som väntar på ett datum (places_pending.json, {"from": "ÅÅÅÅ-MM-DD", stad: {...}}):
    # tas med först från och med det datumet, så att inläsningen hamnar i en ny månads gratiskvot hos Google.
    pend_path = os.path.join(HERE, "places_pending.json")
    if os.path.exists(pend_path):
        import datetime
        pend = json.load(open(pend_path, encoding="utf8"))
        if datetime.date.today().isoformat() >= pend.get("from", "9999"):
            for city in ("Göteborg", "Stockholm"):
                for k, v in pend.get(city, {}).items():
                    extra.setdefault(city, {}).setdefault(k, v)
            print("places_pending.json: tar med", sum(len(pend.get(c, {})) for c in ("Göteborg", "Stockholm")), "väntande texter")
        else:
            print("places_pending.json: väntar till", pend.get("from"))
    GBG_PLACES = _normlib(extra.get("Göteborg", {})) | _normlib(_G["places"])
    STH_PLACES = _normlib(extra.get("Stockholm", {})) | _normlib(_STH)
    for city, lib in (("Göteborg", GBG_PLACES), ("Stockholm", STH_PLACES)):
        for k, v in extra.get(city, {}).items():   # bilder läggs även på handskrivna platser
            if v.get("images") and not lib[norm(k)].get("images"):
                lib[norm(k)] = dict(lib[norm(k)], images=v["images"])
            if v.get("historic"):   # historiska foton (K-samsök) varvas efter de moderna
                lib[norm(k)] = dict(lib[norm(k)], images=lib[norm(k)].get("images", [])[:2] + v["historic"][:2])
    groups = sl_line_groups()
    tours = []
    for op in FEEDS:
        z = zipfile.ZipFile(io.BytesIO(fetch(op, cache)))
        pats = build_feed(op, z)
        print(f"{op}: {len(pats)} linje-riktningar", flush=True)
        for p in pats:
            if op == "sl":
                g = groups.get(({"bus": "bus", "tram": "tram", "boat": "ship"}[p["mode"]], p["line"]), "")
                p["desc"] = g or p["desc"]
        tours += [make_tour(p) for p in pats]
    # unika id:n (samma linje kan ha flera riktningar med samma ändhållplats)
    seen = collections.Counter()
    for t in tours:
        seen[t["id"]] += 1
        if seen[t["id"]] > 1: t["id"] += f"-{seen[t['id']]}"
    # inspelade turer (med röst) behålls från voiced.json
    voiced = json.load(open(os.path.join(HERE, "voiced.json"), encoding="utf8"))
    for t in voiced:   # bilder från kunskapsbanken även på de inlästa turerna
        lib = GBG_PLACES if t["city"] == "Göteborg" else STH_PLACES
        for st in t["stops"]:
            p = lib.get(norm(st["name"]))
            if st.get("story") and p and p.get("images"): st["images"] = p["images"][:4]
    tours += voiced
    # tipsen får koordinater (tools/tip_places.py), så att appen kan visa vägen i kartappen
    # "Läs mer": fördjupningskort per plats (tools/more.json)
    more_path = os.path.join(HERE, "more.json")
    more = json.load(open(more_path, encoding="utf8")) if os.path.exists(more_path) else {}
    for t in tours:
        for st in t["stops"]:
            m = more.get(f"{t['city']}|{st['name']}")
            if st.get("story") and m and not bare_story(st["story"]): st["more"] = m
    tp_path = os.path.join(HERE, "tip_places.json")
    tip_pos = json.load(open(tp_path, encoding="utf8")) if os.path.exists(tp_path) else {}
    for t in tours:
        for st in t["stops"]:
            if st.get("tips"):
                st["tips"] = [list(tp[:2]) + tip_pos.get(f"{t['city']}|{tp[0]}", [])[:2] for tp in st["tips"]]
    for t in tours:    # samma bild ska inte dyka upp på flera hållplatser under en tur
        used = set()
        for st in t["stops"]:
            if st.get("images"):
                st["images"] = [im for im in st["images"] if im["src"] not in used]
                used |= {im["src"] for im in st["images"]}
                if not st["images"]: del st["images"]
    os.makedirs(os.path.join(OUT, "tours"), exist_ok=True)
    for f in os.listdir(os.path.join(OUT, "tours")):
        os.remove(os.path.join(OUT, "tours", f))
    index = []
    for t in tours:
        json.dump(t, open(os.path.join(OUT, "tours", t["id"] + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        index.append({k: t.get(k) for k in ("id", "group", "city", "mode", "line", "vehicleLong", "from", "to", "variant",
                                             "color", "tab", "guide", "operator")} |
                     {"guided": sum(1 for s in t["stops"] if s.get("story"))})
    def sortkey(e):
        m = re.match(r"(\d+)(.*)", e["line"] or "")
        return (e["city"] != "Göteborg", ["tram", "bus", "boat"].index(e["mode"]), int(m.group(1)) if m else 9999,
                m.group(2) if m else e["line"], e["guide"] is not None, e["to"] or "")
    index.sort(key=sortkey)
    json.dump({"generated": __import__("datetime").datetime.now(__import__("datetime").timezone.utc).strftime("%Y-%m-%dT%H:%MZ"), "tours": index},
              open(os.path.join(OUT, "index.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    by = collections.Counter((e["city"], e["mode"]) for e in index)
    print("Klart:", len(index), "turer", dict(by))

if __name__ == "__main__":
    main()
