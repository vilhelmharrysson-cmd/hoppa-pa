"""Hämtar texten på fordonens skyltar ("Mot Länsmansgården") för varje tur, ur Västtrafiks och SL:s realtid.

Tidtabellsdatan (GTFS) har ibland bara ändhållplatsens namn, medan skylten visar stadsdelen eller ett annat
namn. Skriptet frågar appens egen server (/api/vt och /api/sl, op=nearby) vid några hållplatser längs varje
linje, samlar riktningstexterna och avgör vilken text som hör till vilken riktning. Resultatet sparas i
tools/headsigns.json ({tur-id: skylttext}) och läggs på turerna av enrich.py (fältet "sign").

Körs när trafiken går (dag eller kväll):  python3 tools/headsign_fetch.py [--base URL]
"""
import concurrent.futures as cf, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
BASE = sys.argv[sys.argv.index("--base") + 1] if "--base" in sys.argv else "https://hoppa-pa.vilhelm-harrysson.workers.dev"
OUT = os.path.join(HERE, "headsigns.json")

def norm(s):
    s = unicodedata.normalize("NFKD", s or "").encode("ascii", "ignore").decode().lower()
    return re.sub(r"[^a-z0-9 ]+", " ", s).strip()

def nearby(api, lat, lon):
    url = f"{BASE}/api/{api}?op=nearby&lat={lat}&lon={lon}"
    for k in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "hoppa-pa-skyltar"}), timeout=40) as r:
                return json.load(r).get("lines", [])
        except Exception:
            time.sleep(2 + 3 * k)
    return []

def match_pos(sign, stops):
    """Relativ position (0–1) för den hållplats skylten pekar på, eller None om den inte liknar någon hållplats."""
    s = norm(sign); first = s.split(" ")[0] if s else ""; n = len(stops); pos = None
    for i, st in enumerate(stops):
        nm = norm(st)
        if nm and first and (nm == s or nm.startswith(s) or s.startswith(nm) or (len(first) >= 4 and nm.split(" ")[0] == first)):
            pos = i / max(1, n - 1)
    return pos

def score(sign, stops):
    """Hur väl skylttexten passar en riktning: namn som liknar hållplatser nära slutet ger högt värde."""
    s = norm(sign); first = s.split(" ")[0] if s else ""
    best = 0.0
    n = len(stops)
    for i, st in enumerate(stops):
        nm = norm(st)
        if not nm or not first: continue
        if nm == s or nm.startswith(s) or s.startswith(nm) or (len(first) >= 4 and nm.split(" ")[0] == first):
            best = max(best, 0.2 + 0.8 * i / max(1, n - 1))
    return best

def main():
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))["tours"]
    groups = {}
    for e in index:
        if e.get("mode") in ("train", "flyg", "walk") or e.get("guide"): continue
        groups.setdefault(e["group"], []).append(e)
    old = json.load(open(OUT, encoding="utf8")) if os.path.exists(OUT) and "--fresh" not in sys.argv else {}
    jobs = []
    for g, es in groups.items():
        t = json.load(open(os.path.join(DATA, "tours", es[0]["id"] + ".json"), encoding="utf8"))
        api = "sl" if t.get("operator") == "SL" else "vt"
        n = len(t["stops"])
        for f in (0.3, 0.6):
            st = t["stops"][min(n - 2, max(1, round(f * (n - 1))))]
            jobs.append((g, api, t["line"], st["lat"], st["lon"]))
    RAW = os.path.join(HERE, "headsigns_raw.json")
    seen = {g: set(v) for g, v in json.load(open(RAW, encoding="utf8")).items()} if "--cached" in sys.argv and os.path.exists(RAW) else {}
    if seen: jobs = []
    def run(j):
        g, api, line, lat, lon = j
        return g, {x["direction"] for x in nearby(api, lat, lon) if str(x.get("line")) == str(line) and x.get("direction")}
    with cf.ThreadPoolExecutor(4) as ex:
        for k, (g, dirs) in enumerate(ex.map(run, jobs)):
            seen.setdefault(g, set()).update(dirs)
            if k % 100 == 0: print(f"  {k}/{len(jobs)}", flush=True)
    if jobs: json.dump({g: sorted(v) for g, v in seen.items()}, open(RAW, "w", encoding="utf8"), ensure_ascii=False)
    out, n_ok = dict(old), 0
    for g, es in groups.items():
        signs = sorted(seen.get(g, set()))
        if not signs: continue
        tours = {e["id"]: json.load(open(os.path.join(DATA, "tours", e["id"] + ".json"), encoding="utf8")) for e in es}
        stopnames = {tid: [s["name"] for s in t["stops"]] for tid, t in tours.items()}
        # para ihop: varje skylt till den riktning den passar bäst; med två riktningar och två skyltar får den andra resten
        pairs = sorted(((score(sg, stopnames[tid]), sg, tid) for sg in signs for tid in tours), reverse=True)
        used_s, used_t = set(), set()
        for sc, sg, tid in pairs:
            if sc <= 0 or sg in used_s or tid in used_t: continue
            out[tid] = sg; used_s.add(sg); used_t.add(tid)
        left_s = [s for s in signs if s not in used_s]; left_t = [t for t in tours if t not in used_t]
        if len(left_s) == 1 and len(left_t) == 1 and len(signs) == 2: out[left_t[0]] = left_s[0]
        # kontroll: en skylt som pekar på en hållplats mitt på linjen (vändande kvällsturer) eller i fel ände underkänns
        for tid in tours:
            sg = out.get(tid)
            if not sg: continue
            pos = match_pos(sg, stopnames[tid])
            names = [norm(x) for x in stopnames[tid]]
            exact_mid = norm(sg) in names[:-1] and norm(sg) != names[-1]      # heter exakt som en hållplats före slutet: vändande tur
            if (pos is not None and pos < 0.8) or exact_mid: out.pop(tid); continue
            n_ok += 1
    json.dump(dict(sorted(out.items())), open(OUT, "w", encoding="utf8"), ensure_ascii=False, indent=0)
    print(f"Skyltar: {n_ok} turer fick skylttext nu, {len(out)} totalt i {os.path.relpath(OUT)}")

def apply():
    """Lägg skylttexterna på turerna och i index.json (bara fältet "sign"; inget annat skrivs om)."""
    H = json.load(open(OUT, encoding="utf8")) if os.path.exists(OUT) else {}
    n = 0
    for f in os.listdir(os.path.join(DATA, "tours")):
        path = os.path.join(DATA, "tours", f); t = json.load(open(path, encoding="utf8")); old = t.get("sign")
        if H.get(t["id"]): t["sign"] = H[t["id"]]
        else: t.pop("sign", None)
        if t.get("sign") != old:
            json.dump(t, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":")); n += 1
    ip = os.path.join(DATA, "index.json"); idx = json.load(open(ip, encoding="utf8"))
    for e in idx["tours"]:
        if H.get(e["id"]): e["sign"] = H[e["id"]]
        else: e.pop("sign", None)
    json.dump(idx, open(ip, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Skyltar lagda på {n} ändrade turer")

if __name__ == "__main__":
    if "--apply-only" not in sys.argv: main()
    apply()
