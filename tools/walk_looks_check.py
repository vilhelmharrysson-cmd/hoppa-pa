"""Kontroll av "titta ut" på promenaderna: var längs gångvägen de ligger, på vilken sida och var det är glest.

  python3 tools/walk_looks_check.py goteborg-walk-haga [fler id ...]

Läser gångvägen ur public/data/tours/<id>.json (byggd av walk_build.py) och punkterna och "looks" ur
tools/walks/<id>.json, så att nya titta ut kan kontrolleras innan bygget. För varje titta ut visas
avstånd till gångvägen, meter från start och åt vilket håll den ligger sett i gångriktningen
(vänster/höger/rakt fram). Sist listas sträckor längre än 350 m utan punkt eller titta ut.
"""
import json, math, os, sys

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data", "tours")

def xy(p, lat0):
    return ((p[1]) * 111320 * math.cos(math.radians(lat0)), p[0] * 111320)

def project(route, p):
    lat0 = route[0][0]; P = xy(p, lat0)
    best = (1e18, 0, 0, None)
    s = 0.0
    for a, b in zip(route, route[1:]):
        A, B = xy(a, lat0), xy(b, lat0)
        dx, dy = B[0] - A[0], B[1] - A[1]; L2 = dx * dx + dy * dy or 1e-9
        t = max(0, min(1, ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / L2))
        q = (A[0] + t * dx, A[1] + t * dy)
        d = math.hypot(P[0] - q[0], P[1] - q[1])
        if d < best[0]:
            cross = dx * (P[1] - A[1]) - dy * (P[0] - A[0])
            along = ((P[0] - A[0]) * dx + (P[1] - A[1]) * dy) / math.sqrt(L2)
            side = "rakt fram" if d < 12 else ("vänster" if cross > 0 else "höger")
            best = (d, s + t * math.sqrt(L2), side, None)
        s += math.sqrt(L2)
    return best[0], best[1], best[2], s

def main():
    for wid in sys.argv[1:]:
        t = json.load(open(os.path.join(DATA, wid + ".json"), encoding="utf8"))
        w = json.load(open(os.path.join(HERE, "walks", wid + ".json"), encoding="utf8"))
        R = t["route"]
        marks = []
        for p in w["points"]:
            d, s, side, tot = project(R, (p["lat"], p["lon"])); marks.append((s, "PUNKT", p["name"], d, side))
        for L in w.get("looks", []):
            d, s, side, tot = project(R, (L["lat"], L["lon"])); marks.append((s, "titta", L.get("id", ""), d, side))
        total = project(R, R[-1])[3]
        print(f"\n{wid}: {total:.0f} m")
        marks.sort()
        prev = 0
        for s, kind, name, d, side in marks:
            gap = s - prev
            warn = "  <-- glest" if gap > 350 else ""
            far = "  <-- långt från vägen" if d > 45 else ""
            print(f"  {s:6.0f} m  {kind:5}  {name[:40]:40}  {d:4.0f} m till vägen, {side}{warn}{far}")
            prev = s
        if total - prev > 350: print(f"  {total:6.0f} m  MÅL  <-- glest sista biten")

if __name__ == "__main__":
    main()
