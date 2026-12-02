# Promenader

En fil per promenad: `tools/walks/<id>.json`. `tools/walk_build.py` gör om dem till turer i public/data.

```json
{
  "id": "goteborg-walk-haga",            // stad-walk-kortnamn, a–z och bindestreck
  "draft": true,                          // valfritt: utkast byggs inte in i appen
  "city": "Göteborg",                     // Göteborg | Stockholm
  "title": "Haga och Skansen Kronan",  "title_en": "Haga and Skansen Kronan",
  "teaser": "En sida",                    // en mening, visas på kortet
  "teaser_en": "…",
  "themes": ["historia", "arkitektur"],   // historia, arkitektur, mat, natur, musik, film, konst, spöken, skärgård, personer
  "tones": ["upplysande"],                // rolig, personlig, upplysande, mystisk, läskig, barnvänlig
  "ghost": false,                         // spökvandring
  "kids": true,                           // passar barn
  "best_time": "",                        // t.ex. "Efter mörkrets inbrott"
  "best_time_en": "",
  // tillgänglighet, handskriven (trappor från practical.steps i turen, som tools/walk_practical.py räknar fram ur OSM)
  "access": {"pram": "ja|delvis|nej", "wheelchair": "ja|delvis|nej", "hilly": true,
             "note": "Kort om trappor, backar, gatsten, grus, färja …", "note_en": "…"},
  // start och end är valfria. Börjar eller slutar promenaden nära en hållplats anges den, så visar appen
  // "Promenad härifrån" där och "Hit kommer du med …" i promenaden. stop = exakt namn ur public/data/lines-<stad>.json.
  "start": {"stop": "Järntorget", "note": "Spårvagn 1, 3, 6, 9, 11"},
  "end":   {"stop": "Linnéplatsen", "note": "Spårvagn 1, 2, 6, 7, 8"},
  "points": [                             // i gångordning
    {"name": "Järntorget", "lat": 57.69967, "lon": 11.95270,
     "story": "Svensk text, 350–700 tecken, skriven för att läsas upp …",
     "story_en": "Idiomatic English, not a literal translation …",
     "src": ["Järntorget, Göteborg"],      // svenska Wikipedia-titlar (eller annan källa som URL)
     "kids": {"t": "Kort barnversion, 1–3 meningar", "t_en": "…"}   // valfri
    }
  ]
}
```
