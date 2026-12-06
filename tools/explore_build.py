#!/usr/bin/env python3
"""Fritt läge ("Utforska"): samlar alla platser med berättelse per stad i en lätt fil.

public/data/explore-<stad>.json = [[namn, lat, lon, tur-id, stoppindex, läge, bild], ...]
Samma plats som finns i flera turer tas bara med en gång (promenad > runda > spårvagn/båt/tåg > buss).
Själva texten och ljudet hämtas från turen när man lyssnar, så filen hålls liten och alltid aktuell.

Turernas texter är skrivna för en bestämd väg ("Strax kör vi upp på Västerbron"). free_text.py gör en fristående
version, som läggs i turens hållplats som "free"/"free_en" när den skiljer sig från berättelsen; google_audio.py och
piper_audio.py spelar in den ("free_audio"/"free_audio_en"). Blir för lite kvar tas platsen inte med i fritt läge.
"""
import json, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from free_text import free

DATA = os.path.join(os.path.dirname(__file__), "..", "public", "data")
SLUG = {"Göteborg": "goteborg", "Stockholm": "stockholm"}
RANK = {"walk": 0, "round": 1, "tram": 2, "boat": 2, "train": 3, "bus": 4}

def norm(n):
    return re.sub(r"[^a-zåäöé0-9]+", " ", re.sub(r"\(.*?\)", "", (n or "").lower())).strip()

def dist(a, b):
    k = math.cos(math.radians(a[0]))
    return math.hypot((a[0] - b[0]) * 111320, (a[1] - b[1]) * 111320 * k)

def main():
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    per = {c: [] for c in SLUG}
    for e in index["tours"]:
        city = e.get("city")
        if city not in per or e.get("mode") == "flyg": continue
        fp = os.path.join(DATA, "tours", e["id"] + ".json")
        if not os.path.exists(fp): continue
        t = json.load(open(fp, encoding="utf8"))
        rank = RANK["round"] if e.get("round") or e["id"].startswith("round-") else RANK.get(e.get("mode"), 5)
        changed = False
        for i, s in enumerate(t.get("stops", [])):
            before = {k: s.get(k) for k in ("free", "free_en")}
            for k in ("free", "free_en"): s.pop(k, None)
            if s.get("story"):
                fs = free(s["story"], "sv")
                if fs and fs != s["story"].strip(): s["free"] = fs
                fe = free(s.get("story_en"), "en") if fs else None
                if fe and fe != s["story_en"].strip(): s["free_en"] = fe
            else: fs = None
            if any(s.get(k) != v for k, v in before.items()): changed = True
            if not s.get("free"): s.pop("free_audio", None)
            if not s.get("free_en"): s.pop("free_audio_en", None)
            if not (fs and s.get("lat") and s.get("lon")): continue
            img = (s.get("images") or [{}])[0].get("src", "")
            per[city].append((rank, s["name"], round(s["lat"], 5), round(s["lon"], 5), e["id"], i, e.get("mode"), img))
        if changed:
            json.dump(t, open(fp, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    for city, pts in per.items():
        pts.sort(key=lambda p: (p[0], p[4], p[5]))
        keep, byname = [], {}
        for p in pts:
            k = norm(p[1]); dup = False
            for q in byname.get(k, []):
                if dist(p[2:4], q[2:4]) < 300: dup = True; break
            if dup: continue
            byname.setdefault(k, []).append(p); keep.append(p)
        out = [[p[1], p[2], p[3], p[4], p[5], p[6], p[7]] for p in keep]
        json.dump(out, open(os.path.join(DATA, "explore-" + SLUG[city] + ".json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
        print("Utforska", city, len(out), "platser av", len(pts))

if __name__ == "__main__":
    main()
