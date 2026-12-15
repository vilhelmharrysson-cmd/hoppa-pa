#!/usr/bin/env python3
"""Blindbiljett: veckans hemliga mål per stad.

Målen väljs för hand här nedan. Berättelse, ljud och bild hämtas från Utforska-platserna
(public/data/tours/explore-<stad>.json och public/data/explore-<stad>.json), så att avslöjandet
använder samma faktagranskade text som resten av appen. Ledtrådarna skrivs här och får bara bygga
på det som står i platsens berättelse.

Varje vecka har några mål på olika avstånd från stan. Appen väljer det mål som passar den tid
användaren har, räknat från där hen står.

  python3 tools/blind_build.py      skriver public/blind/<stad>.json
"""
import json, os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# week = ISO-vecka ("2026-W51"). explore = namnet på Utforska-platsen som ger berättelse, ljud och bild.
# img = annan Utforska-plats att ta bilden från om målet saknar egen bild.
# park = gångvägarna är dåligt upplysta, så appen varnar om turen slutar efter mörkrets inbrott.
# terrain = bara om berättelsen säger något om terrängen. tested = datum då en människa gått turen (visas på biljetten).
WEEKS = {
    "Stockholm": [
        {"week": "2026-W51", "targets": [
            {"id": "tanto-koloni", "explore": "Tantolundens koloniträdgårdar", "img": "Tantolunden", "stay": 25, "park": True,
             "terrain": "Brant sluttning", "terrain_en": "Steep slope",
             "clues": ["Det du ska till föddes ur nöd, under en tid då det var ont om mat.",
                       "Här har man odlat i över hundra år, i en brant sluttning mot vattnet.",
                       "Håll utkik efter små stugor, stödmurar och terrasser."],
             "clues_en": ["Where you're heading was born out of hardship, at a time when food was scarce.",
                          "People have grown things here for over a hundred years, on a steep slope down to the water.",
                          "Look out for small cottages, retaining walls and terraces."]},
            {"id": "rosendal", "explore": "Rosendals slott", "stay": 30, "park": True,
             "clues": ["Det du ska till byggdes i färdiga delar som fraktades dit och sattes ihop på plats.",
                       "En kung lät bygga det – men inte som hem åt familjen.",
                       "På norra sidan står ett jättelikt kärl i granit som väger omkring 9 ton."],
             "clues_en": ["Where you're heading was built in ready-made sections that were shipped out and put together on site.",
                          "A king had it built – but not as a home for his family.",
                          "On the north side stands a giant granite vessel weighing about 9 tonnes."]},
            {"id": "kaknas", "explore": "Kaknästornet", "stay": 20, "park": False,
             "clues": ["Stommen till det du ska till restes på bara 35 dagar.",
                       "Det syns från stora delar av Stockholm.",
                       "Förr åkte tusentals besökare upp hit. Sedan 2018 är det stängt för allmänheten."],
             "clues_en": ["The frame of the place you're heading to went up in just 35 days.",
                          "It can be seen from large parts of Stockholm.",
                          "Thousands of visitors used to go up here. Since 2018 it has been closed to the public."]},
            {"id": "haga-koppartalt", "explore": "Haga parkmuseum", "stay": 30, "park": True,
             "clues": ["Där du ska finns en modell av ett slott som aldrig blev byggt.",
                       "Bygget stoppades kort efter att kungen mördades. Bara grunden blev klar.",
                       "Leta efter tält – fast av koppar."],
             "clues_en": ["Where you're heading there is a model of a palace that was never built.",
                          "Construction stopped shortly after the king was murdered. Only the foundation was finished.",
                          "Look for tents – made of copper."]},
            {"id": "kina-slott", "explore": "Kina slott", "stay": 30, "park": True,
             "clues": ["Det du ska till började som en födelsedagspresent.",
                       "En ung kronprins, utklädd till prins från ett land långt borta, räckte över en gyllene nyckel.",
                       "Det hör till ett världsarv."],
             "clues_en": ["Where you're heading began as a birthday present.",
                          "A young crown prince, dressed up as a prince from a faraway land, handed over a golden key.",
                          "It is part of a World Heritage Site."]},
        ]},
        {"week": "2026-W52", "targets": [
            {"id": "hammarbytornet", "explore": "Hammarbytornet", "stay": 20, "park": False,
             "clues": ["Under marken där du ska finns en anläggning som delvis är hemligstämplad.",
                       "Stadsmuseet har grönmärkt det – det anses särskilt värdefullt.",
                       "Det blev färdigt 1986 och ser ut som något helt vanligt. Det är det inte."],
             "clues_en": ["Beneath the ground where you're heading is a facility that is partly classified.",
                          "The City Museum has listed it as especially valuable.",
                          "It was finished in 1986 and looks perfectly ordinary. It isn't."]},
            {"id": "waldemarsudde", "explore": "Prins Eugens Waldemarsudde", "stay": 30, "park": False,
             "clues": ["Där du ska finns omkring 7 000 konstverk.",
                       "Allt öppnades för allmänheten sommaren 1948, enligt ett testamente.",
                       "Huset byggdes 1905 åt en prins."],
             "clues_en": ["Where you're heading there are about 7,000 works of art.",
                          "Everything was opened to the public in the summer of 1948, according to a will.",
                          "The house was built in 1905 for a prince."]},
            {"id": "vinterviken", "explore": "Vinterviken", "stay": 30, "park": True,
             "clues": ["Där du ska hade en berömd uppfinnare sina anläggningar.",
                       "Det var allt annat än lugnt här – det fanns industri ända in på 1980-talet.",
                       "Över viken spänner en stor motorvägsbro."],
             "clues_en": ["Where you're heading, a famous inventor had his works.",
                          "It was anything but peaceful here – there was industry until the 1980s.",
                          "A large motorway bridge spans the bay."]},
            {"id": "grand-saltsjobaden", "explore": "Grand Hotel Saltsjöbaden", "stay": 30, "park": False,
             "clues": ["När det du ska till invigdes 1893 lade hela svenska flottan till utanför och sköt salut.",
                       "Förebilden var de stora hotellen på Rivieran.",
                       "En familj som är känd för sina banker låg bakom bygget."],
             "clues_en": ["When the place you're heading to opened in 1893, the entire Swedish navy anchored outside and fired a salute.",
                          "It was modelled on the grand hotels of the Riviera.",
                          "A family famous for its banks was behind it."]},
        ]},
    ],
}


def main():
    os.makedirs(os.path.join(ROOT, "public", "blind"), exist_ok=True)
    for city, weeks in WEEKS.items():
        slug = {"Stockholm": "stockholm", "Göteborg": "goteborg"}[city]
        tour = json.load(open(os.path.join(ROOT, "public", "data", "tours", f"explore-{slug}.json")))
        stops = {s["name"]: s for s in tour["stops"]}
        pts = {p[0]: p for p in json.load(open(os.path.join(ROOT, "public", "data", f"explore-{slug}.json"))) if p[3] == f"explore-{slug}"}
        out = {"city": city, "weeks": []}
        for w in weeks:
            ts = []
            for t in w["targets"]:
                st = stops[t["explore"]]
                p = pts.get(t.get("img") or t["explore"]) or pts.get(t["explore"])
                x = {k: v for k, v in t.items() if k not in ("explore", "img")}
                x.update({"name": st["name"], "lat": st["lat"], "lon": st["lon"],
                          "story": st.get("story", ""), "story_en": st.get("story_en", ""),
                          "audio": st.get("audio"), "audio_en": st.get("audio_en"),
                          "image": p[6] if p and p[6] else None, "credit": p[8] if p and p[6] else None})
                ts.append(x)
            out["weeks"].append({"week": w["week"], "targets": ts})
        path = os.path.join(ROOT, "public", "blind", f"{slug}.json")
        json.dump(out, open(path, "w"), ensure_ascii=False, separators=(",", ":"))
        print(path, sum(len(w["targets"]) for w in out["weeks"]), "mål")


if __name__ == "__main__":
    main()
