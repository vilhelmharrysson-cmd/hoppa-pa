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

### Gångvägen: via och through

Vägen räknas fram genom punkterna (OSRM, fotgängare), men `walk_build.py` undviker onödiga "fram och tillbaka"-stumpar:
en punkt som vägen ändå passerar inom 80 meter släpps som vägpunkt när det sparar minst 40 meter (guiden berättar ändå
när man är närmast). Punkter där texten säger att man ska gå dit ("Gå in på …", "ställ dig", "Nu står du …") eller vars
namn är en gata, ett torg, en bro, ett berg osv. är alltid vägpunkter. Det går att styra per punkt:

```json
{"name": "Kronhuset", "via": false, …}                         // syns från gatan: gå förbi, inte in på gården
{"name": "Värtaverket", "via": true, …}                        // gå alltid ända fram
{"name": "Linnéplatsen", "through": [[57.69185, 11.9545]], …}  // gå via de här gatupunkterna på väg hit
```

`through` används när den kortaste vägen till nästa punkt är samma väg som man just kom, så att promenaden blir en slinga.
Vägpunkterna som faktiskt användes sparas i turen som `wps`; `walk_turns.py` räknar svängarna genom samma punkter.

## Vägbeskrivning sväng för sväng

`tools/walk_turns.py` (körs efter `walk_practical.py` och `rounds_build.py`) lägger svängarna i varje tur med
`mode: "walk"`, både promenaderna och rundornas minipromenader (`round-*`). OSRM:s råa svar sparas i
`tools/walks/turns_cache.json` (nyckel `<id>|<hash av punkterna>`, och `_incline` = OSM-trappornas incline-tagg).

```json
"turns_v": 1,
"turns": [
  {"m": 994,                      // meter längs turens "route" där manövern görs (appen mäter själv hur långt man gått)
   "lat": 57.698385, "lon": 11.958409,  // punkten på "route"
   "type": "left",                // left right slight_left slight_right sharp_left sharp_right straight uturn
                                  // stairs_up stairs_down stairs arrive
   "turn": "left",                // bara på stairs_*: svängen precis före trappan ("Sväng vänster och ta trappan upp.")
   "name": "Haga Nygata",         // gatans namn eller ""
   "bearing_in": 272, "bearing_out": 184,   // kompassriktning in mot och ut från manövern
   "text": "Sväng vänster in på Haga Nygata.", "text_en": "Turn left onto Haga Nygata.",  // utan avstånd
   "near": "Vänster · Haga Nygata", "near_en": "Left · Haga Nygata",                     // kort, för en banner
   "audio": "audio/google/….mp3", "audio_en": "audio/piper-en/….mp3"}                    // när klippet finns
]
```

Listan är sorterad efter `m` och slutar alltid med `arrive` vid vägens slut. Avståndet ("Om 30 meter: …") lägger
appen till själv. Trappor kommer från `practical.steps`; upp/ner bara när OSM-taggen `incline` finns och säger
samma sak för hela trappan, annars `stairs`. Rundornas minipromenader har inga trappor (de saknar `practical`).

Allmänna klipp för vägbeskrivningen finns i `public/data/nav_audio.json` (skrivs av `google_audio.py` och
`piper_audio.py`):

```json
{"offroute": {"text": "Du verkar ha gått av vägen.", "text_en": "You seem to have left the route.",
              "sv": "audio/google/….mp3", "en": "audio/piper-en/….mp3"},
 "back":     {"text": "Nu är du på rätt väg igen.", "text_en": "You're back on the route.", "sv": "…", "en": "…"}}
```
