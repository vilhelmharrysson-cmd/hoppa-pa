"""Kuriosa: korta instick om smeknamn, skrönor, traditioner och lokal humor.

Källan är tools/kuriosa.json (en post per plats och stad). enrich.py lägger in posterna som
"titta ut"-punkter (looks) på varje tur vars väg passerar inom postens radie. Ljudet spelas in
av google_audio.py och piper_audio.py samma natt, utan "Titta ut."-prefix.

Handlar en vanlig "titta ut" redan om samma plats (namnet nämns, inom 350 m) läggs kuriosan till
efter den texten i stället, så att guiden inte säger två saker i rad om samma byggnad. Turer med inläst
guide (ElevenLabs) får alltid kuriosan som ett eget instick, så att guidens röst inte byts mitt i.
Allt är idempotent: tidigare tillagd kuriosa tas bort först.

Fälten i kuriosa.json:
  id, city, place, lat, lon, r (meter), kind (smeknamn|skröna|tradition|humor|fakta),
  certainty (fakta|folkmun|hörsägen), text, text_en, sources, modes (valfritt: ["walk","bus",...]),
  keys (valfritt: ord som visar att turen redan berättar samma sak, t.ex. ["Gylfen"]),
  add/add_en (valfritt: kortare text när den läggs efter en befintlig "titta ut" om samma plats)
"""
import json, math, os

HERE = os.path.dirname(os.path.abspath(__file__))
MERGE = 90  # meter

def load():
    p = os.path.join(HERE, "kuriosa.json")
    return json.load(open(p, encoding="utf8")) if os.path.exists(p) else []

def _names(K):
    """Namnen på platsen, t.ex. "Läppstiftet (Skanskaskrapan)" -> {"läppstiftet", "skanskaskrapan"}.
    Det som står efter kommatecken är bara ett läge ("Skatteskrapan, Götgatan") och räknas inte.
    merge: false i posten = slå aldrig ihop (t.ex. hela stadsdelar, som nämns i många texter)."""
    import re
    if K.get("merge") is False: return set()
    return {w.lower() for w in re.split(r"[()/]| förr ", K.get("place", "").split(",")[0]) for w in [w.strip()] if len(w) > 4}

def _same(L, K):
    """Handlar en befintlig "titta ut" om samma sak? Samma namn i texten, inom 350 m."""
    return _m(L["lat"], L["lon"], K["lat"], K["lon"]) <= 350 and any(n in L["text"].lower() for n in _names(K))

def _m(a, b, c, d):
    k = math.cos(math.radians((a + c) / 2))
    return math.hypot((a - c) * 111320, (b - d) * 111320 * k)

def strip(t):
    """Tar bort kuriosa som lagts in tidigare (egna instick och tillägg till andra texter)."""
    out = []
    for L in t.get("looks", []):
        if L.get("kind") == "kuriosa": continue
        if "k_base" in L:
            L["text"] = L.pop("k_base")
            if "k_base_en" in L:
                be = L.pop("k_base_en")
                if be is None: L.pop("text_en", None)
                else: L["text_en"] = be
            L.pop("k", None)
            for f in ("audio", "dur", "audio_en", "dur_en"): L.pop(f, None)  # spelas in på nytt för den nya texten
        out.append(L)
    t["looks"] = out

def apply(t, items, dist):
    """dist(route, lat, lon) -> meter från turens väg."""
    strip(t)
    # fjärrtåget går i tunnel genom städerna och för fort för korta instick, så inga där
    if t.get("mode") in ("place", "train") or not t.get("route"): return 0
    n = 0
    told = " ".join([st.get("story", "") for st in t.get("stops", [])] + [L.get("text", "") for L in t["looks"]]).lower()
    for K in items:
        if K.get("city") != t.get("city"): continue
        if K.get("modes") and t.get("mode") not in K["modes"]: continue
        if dist(t["route"], K["lat"], K["lon"]) > K["r"]: continue
        # turen berättar redan samma sak någonstans (t.ex. "Gylfen" i en hållplatsberättelse): hoppa över
        if K.get("keys") and any(w.lower() in told for w in K["keys"]): continue
        # två kuriosa på samma ställe: bara den första (ordningen i kuriosa.json avgör)
        if any(L.get("kind") == "kuriosa" and _m(L["lat"], L["lon"], K["lat"], K["lon"]) <= MERGE for L in t["looks"]): continue
        near = None if t.get("guide") else min(
            (L for L in t["looks"] if L.get("kind") != "kuriosa" and _same(L, K)),
            key=lambda L: _m(L["lat"], L["lon"], K["lat"], K["lon"]), default=None)
        if near is not None and "k" not in near:
            near["k_base"] = near["text"]; near["k_base_en"] = near.get("text_en")
            near["text"] = near["text"].rstrip() + " " + K.get("add", K["text"])  # add: kortare text när platsen redan presenterats
            ke = K.get("add_en", K.get("text_en"))
            if near.get("text_en") and ke: near["text_en"] = near["text_en"].rstrip() + " " + ke
            else: near.pop("text_en", None)
            for f in ("audio", "dur", "audio_en", "dur_en"): near.pop(f, None)
            near["k"] = K["id"]; n += 1
            continue
        L = {"id": "k-" + K["id"], "lat": K["lat"], "lon": K["lon"], "r": K["r"], "kind": "kuriosa",
             "title": K["place"], "text": K["text"], "dur": round(len(K["text"]) / 14, 1)}
        if K.get("text_en"): L["text_en"] = K["text_en"]
        t["looks"].append(L); n += 1
    return n
