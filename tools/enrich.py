"""Lägger till engelska texter, barnversioner och färdiga rundor i de byggda turerna.

Körs efter gtfs_build.py (i den nattliga GitHub Action), och går att köra lokalt:

  python3 tools/enrich.py

Källor:
  tools/en.json      {"svensk text": "English text"}  berättelser, "titta ut" och tips
  tools/kids.json    {"Stad|Hållplats": {"t": text, "q": spana/gissa-fråga}}
  tools/rounds.json  färdiga rundor (tema och dagsturer), se tools/round_legs.py
Resultat: fälten story_en, tips_en, text_en (titta ut) och kids i public/data/tours/*.json,
samt public/data/rounds.json.
"""
import json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gtfs_build import bare_story  # noqa: E402
import kuriosa  # noqa: E402
KURIOSA = kuriosa.load()

HERE = os.path.dirname(os.path.abspath(__file__))
DATA = os.path.join(os.path.dirname(HERE), "public", "data")
TOURS = os.path.join(DATA, "tours")

def jload(name, default):
    p = os.path.join(HERE, name)
    return json.load(open(p, encoding="utf8")) if os.path.exists(p) else default

VEH_EN = {"buss": "bus", "spårvagn": "tram", "båt": "boat", "tåg": "train", "flygbuss": "airport coach"}
WELCOME = re.compile(r"Välkommen ombord på (?:(\S+) (\S+)|(Roslagsbanan|Saltsjöbanan)) mot (.+?)! Resan tar ungefär (\d+) minuter\.(?: (.*))?$", re.S)
_BODY_EN = None

def body_en(body, EN):
    """Engelsk brödtext: direkt ur en.json, annars ur en översatt välkomsttext med samma brödtext
    (t.ex. när linjens namn i välkomstfrasen har ändrats)."""
    global _BODY_EN
    if body in EN: return EN[body]
    if _BODY_EN is None:
        _BODY_EN = {}
        for sv, en in EN.items():
            m = WELCOME.match(sv)
            e = re.match(r"Welcome aboard .+?! The journey takes about \d+ minutes\. (.*)$", en or "", re.S)
            if m and m.group(6) and e: _BODY_EN.setdefault(m.group(6), e.group(1))
    return _BODY_EN.get(body)

def story_en(sv, EN):
    """Engelsk text för en berättelse. Inledningen och avslutningen som gtfs_build lägger på
    översätts med fast mall, så att en rättad brödtext bara behöver översättas en gång."""
    if sv in EN: return EN[sv]
    m = WELCOME.match(sv)
    if m:
        body = m.group(6) or ""
        b = "Sit back, relax and enjoy the view." if body.startswith("Luta dig tillbaka") else (body_en(body, EN) if body else "")
        if b is None: return None
        veh = f"the {m.group(3)} local train" if m.group(3) else f"{VEH_EN.get(m.group(1), m.group(1))} {m.group(2)}"
        return (f"Welcome aboard {veh} towards {m.group(4)}! "
                f"The journey takes about {m.group(5)} minutes. {b}").strip()
    m = re.match(r"Snart är vi framme vid ändhållplatsen (.+?)\.(?: (.*?))? Tack för att du åkte med!$", sv, re.S)
    if m:
        body = m.group(2) or ""
        b = EN.get(body) if body else ""
        if b is None: return None
        return f"We'll soon reach the final stop, {m.group(1)}. {b} Thank you for riding with us!".replace("  ", " ")
    return None

def main():
    EN = jload("en.json", {})
    KIDS = jload("kids.json", {})
    SIGNS = jload("headsigns.json", {})      # text på fordonens skyltar, från tools/headsign_fetch.py
    ROUNDS = jload("rounds.json", [])
    n_en = n_tot = n_kids = n_kur = 0
    stops_by_tour = {}
    index = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    en_share = {}
    for f in sorted(os.listdir(TOURS)):
        path = os.path.join(TOURS, f)
        t = json.load(open(path, encoding="utf8"))
        stops_by_tour[t["id"]] = [s["name"] for s in t["stops"]]
        if SIGNS.get(t["id"]): t["sign"] = SIGNS[t["id"]]
        else: t.pop("sign", None)
        got = tot = 0
        for st in t["stops"]:
            # barnversioner från kids.json; tåg och flygbuss har egna som byggstegen redan lagt in
            if st.get("story"):
                tot += 1
                en = story_en(st["story"], EN)
                if en: st["story_en"] = en; got += 1
                kid = KIDS.get(f"{t['city']}|{st['name']}")
                if kid and kid.get("t") and not bare_story(st["story"]): st["kids"] = {"t": kid["t"], "q": kid.get("q", "")}
                if st.get("kids"): n_kids += 1
            for c in st.get("more", []):
                for f in ("h", "t"):
                    c.pop(f + "_en", None)
                    if c.get(f) in EN: c[f + "_en"] = EN[c[f]]
            if st.get("tips"):
                tr = [EN.get(tp[0]) for tp in st["tips"]]
                if any(tr): st["tips_en"] = [x or tp[0] for x, tp in zip(tr, st["tips"])]
        # "titta ut" som ligger för långt från linjen för att någonsin utlösas tas bort
        from train_build import track_dist
        kuriosa.strip(t)
        t["looks"] = [L for L in t.get("looks", []) if track_dist(t["route"], L["lat"], L["lon"]) <= L.get("r", 0) + 50]
        for L in t.get("looks", []):
            if L["text"] in EN: L["text_en"] = EN[L["text"]]
        n_kur += kuriosa.apply(t, KURIOSA, track_dist)  # smeknamn, skrönor och lokal humor (tools/kuriosa.json)
        n_en += got; n_tot += tot
        en_share[t["id"]] = round(got / tot, 2) if tot else 0
        json.dump(t, open(path, "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    for e in index["tours"]:
        e["en"] = en_share.get(e["id"], 0) >= 0.9
        if SIGNS.get(e["id"]): e["sign"] = SIGNS[e["id"]]
        else: e.pop("sign", None)
    json.dump(index, open(os.path.join(DATA, "index.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    # rundor: behåll bara de vars alla åksteg finns i turerna (linjer kan läggas ner eller byta väg)
    ok = []
    for r in ROUNDS:
        good = True
        for s in r.get("steps", []):
            if s.get("tour"):
                names = stops_by_tour.get(s["tour"])
                if not names or s["from"] not in names or s["to"] not in names or names.index(s["from"]) >= len(names) - 1 - names[::-1].index(s["to"]):
                    good = False; print("  rundan", r["id"], "har ett ogiltigt steg:", s.get("tour"), s.get("from"), "→", s.get("to"))
                    break
        if good:
            for f in ("title", "intro", "time"):
                if r.get(f) in EN: r[f + "_en"] = EN[r[f]]
            for s in r.get("steps", []):
                for f in ("note", "walk"):
                    if s.get(f) in EN: s[f + "_en"] = EN[s[f]]
            ok.append(r)
    json.dump(ok, open(os.path.join(DATA, "rounds.json"), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    print(f"Engelska: {n_en} av {n_tot} berättelser · barnversioner: {n_kids} · kuriosa-instick: {n_kur} · rundor: {len(ok)} av {len(ROUNDS)}")

if __name__ == "__main__":
    main()
