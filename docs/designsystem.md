# Designsystem för Hoppa på

All stil ligger i `tools/head.css.html`. Bygg om med `python3 tools/make_index.py`.
Det här dokumentet beskriver de gemensamma variablerna (tokens) och komponenterna.
Det innehåller också en designgenomgång av startsidan.

**Grundregel:** skriv aldrig en färg, ett avstånd eller en radie direkt i ny CSS. Använd variablerna nedan.
Saknas det en variabel du behöver, lägg till den här och i `:root`. Hitta inte på ett nytt värde på ett enda ställe.

## Färger

Ytor och text byter värde i mörkt läge. Det styrs av `prefers-color-scheme`, eller av `data-theme="dark"`/`"light"` på `<html>`.

| Variabel | Ljust | Mörkt | Används till |
|---|---|---|---|
| `--bg` | #f5f6f7 | #0c1214 | sidans bakgrund |
| `--surface` | #ffffff | #151d20 | kort, paneler |
| `--raised` | #ffffff | #1b2427 | upphöjda ytor (blad, menyer) |
| `--ink` | #111b1f | #e9eef0 | brödtext, rubriker |
| `--muted` | #5f6e74 | #93a3a9 | sekundär text (minst 4,5:1 mot `--bg` och `--surface`) |
| `--faint` | #eef0f2 | #1f2a2e | knappbakgrund, segment, chips |
| `--line` | #e3e7ea | #26333a | avdelare, ramar |
| `--brand` | #0d2a33 | #e9eef0 | logotyp, mörka kort |
| `--accent` / `--accent-ink` | #ffcc33 / #2b2100 | samma | huvudknapp, fokusring, Blindbiljett |
| `--danger` / `--ok` | #e5484d / #2f9e5b | samma | fel / klart |
| `--sea`, `--water`, `--land`, `--route` | – | – | kartan |

### Upplevelsefärger

Varje del av appen har en egen färg, så att man känner igen den överallt: i kort, flikar, ikoner och kartmarkörer.

| Variabel | Värde | Del |
|---|---|---|
| `--c-ride` | #2f6bf2 | Åk med guide |
| `--c-walk` | #d6336c | Gå en promenad, Utforska fritt |
| `--c-game` | #6b4fbb | Headlines (spelet) |
| `--c-story` | #7048e8 | Din berättelse (besökarnas inlägg) |
| `--c-love` | #e03131 | hjärtan, inspelning |
| `--c-gps` | #2f7de1 | din position på kartan |
| `--pink` | #c2255c (mörkt #f06595) | rosa *text* som måste klara 4,5:1 |

Vit text på `--c-walk` och `--c-game` klarar kontrastkraven. Använd `--pink` när rosa ska vara text på ljus eller mörk yta. Använd inte `--c-walk` till text.

## Typografi

- **Inter** (variabel, 100–900) för allt. Ligger i `public/fonts/` och förladdas.
- **Caveat 700** bara för handskrivna utrop, som "Spela ett spel!". Högst ett per vy.

| Variabel | Storlek | Till |
|---|---|---|
| `--fs-xs` | 12px | etiketter, chips, metadata |
| `--fs-sm` | 13.5px | sekundär text, knappar i listor |
| `--fs-md` | 15px | brödtext (bodyns storlek) |
| `--fs-lg` | 18px | korttitlar |
| `--fs-xl` | 22px | sektionsrubriker i vyer |
| `--fs-2xl` | 30px | hjältetitlar |

| Variabel | Vikt | Till |
|---|---|---|
| `--fw-text` | 500 | betonad brödtext |
| `--fw-ui` | 600 | knappar, flikar |
| `--fw-title` | 700 | korttitlar |
| `--fw-heavy` | 800 | rubriker, siffror |

Etiketter ovanför en titel ("DAGENS BERÄTTELSE", "HEADLINES") skrivs med versaler, 12px, vikt 800 och `letter-spacing:.06em`.

## Avstånd, radier och skuggor

| Variabel | Värde |
|---|---|
| `--s-1` … `--s-6` | 4, 8, 12, 16, 24, 32px |
| `--sec-gap` | 28px, avståndet mellan blocken på startsidan och i flikarna |
| `--r-xs` / `--r-sm` / `--r-md` | 6 / 10 / 14px: små knappar, fält, bilder i listor |
| `--r-lg` (= `--radius`) | 20px: alla kort |
| `--r-xl` | 24px: hjältebilden |
| `--r-pill` | 999px: knappar, chips, segment |
| `--shadow` | kort som ligger på `--bg` |
| `--shadow-up` | blad som skjuts upp nerifrån |

Rörelse görs med `--ease`, `--dur-fast` (.15s, tryck) och `--dur` (.25s, in och ut).
Allt som rör sig ska respektera `prefers-reduced-motion`.

## Komponenter

| Klass | Beskrivning |
|---|---|
| `.btn`, `.btn.primary` | pillerknapp. Primär är gul. Högst en primär per vy. |
| `.iconbtn` | rund 40px ikonknapp. Måste ha `aria-label`. |
| `.seg` | segmentväljare (stad, språk) med `aria-pressed` |
| `.chip`, `.chip.live` | liten etikett |
| `.badge` | linjenummer. Färgen räknas om i JS (`paintNum`) så att kontrasten blir minst 4,5:1. |
| `.go-card` | stora ingångar på startsidan (Åk/Gå) |
| `.fcard` | fotokort i vågrät lista ("Förslag just nu") |
| `.near-card` + `.near-list` | vitt kort med en lista |
| `.panel` / `details.panel` | hopfällbar sektion |
| `.sec` + `.sec-head h2` | sektion med rubrik |

**Ikoner:** de ligger som `<symbol>` i `tools/body.html` och används med `<svg class="ic" aria-hidden="true"><use href="#i-namn"/></svg>`.
Linjebredden är 1.8 och linjerna har runda ändar.

## Tillgänglighet

- Minsta klickyta är 24×24px. Sikta på 44×44px.
- Fokus visas med `:focus-visible`, en gul ring på 3px. Ta inte bort den.
- Rubriker kommer i ordning. Varje vy har en `h1`, och den kan vara `.sr-only`.
- `tests/e2e/a11y.spec.mjs` kör axe på alla huvudvyer i ljust och mörkt läge. Nya vyer ska läggas till där.

## Designgenomgång av startsidan (december 2026)

### Det som fungerar

- Den tydliga huvudvägen: två stora kort, **Åk** (blått) och **Gå** (rosa). Färgerna går igen i flikarna.
- Hjältebilden ändras efter tid, väder och säsong ("God natt! Mörkt och juligt i Stockholm"). Det gör att appen känns levande.
- "Dagens berättelse" ger en anledning att öppna appen varje dag.

### Problem som hittades

1. **Ojämn rytm.** Avståndet mellan blocken var 26–80px, och Blindbiljett låg 46px under Headlines utan att något hörde ihop.
2. **Fyra olika radier** (18, 20, 22, 24px) på kort som står bredvid varandra.
3. **Hårdkodade färger.** CSS:en hade 115 olika hexvärden. Samma lila och rosa fanns på 20–30 ställen var.
4. **Många starka färgfält tävlar om uppmärksamheten:** mörk hjälte, blått, rosa, lila, gult och mörka fotokort, allt utan rangordning.
5. **Långt flöde.** Om man räknar med introtexten är startsidan cirka 2 000px på en telefon. "Sitter du på…?" är en nyckelfunktion men ligger sist.
6. **37 textstorlekar och 9 vikter** i CSS:en. Det gör att text som borde se likadan ut skiljer sig lite åt.

### Åtgärdat nu

- Variabler för upplevelsefärger, avstånd, radier, textstorlekar och rörelse finns i `:root`.
  Alla 68 förekomster av upplevelsefärgerna är utbytta mot variabler.
- Startsidan har en rytm: `--sec-gap` (28px) mellan alla block.
- Headlines och Blindbiljett ligger 12px isär under rubriken "Spela ett spel!", så att de läses som en grupp.
- Alla kort har radien `--r-lg` (20px). Hjälten har `--r-xl`.
- Introtexten visas bara tills man har startat sin första tur. Det var redan så, och nu sätts det innan sidan ritas.

### Rekommenderat härnäst

1. **Lyft "Sitter du på…?"** till en liten rad direkt under Åk/Gå när GPS är på och användaren rör sig i fordonsfart. Nu ligger den sist.
2. **Låt hjälten bära en handling.** Gör "God natt!"-kortet klickbart till dagens förslag, i stället för att det bara är stämning. Då blir det första man ser också det första man kan göra.
3. **Ett starkt färgfält per skärmhöjd.** Låt Headlines och Blindbiljett dela en gemensam ram, till exempel ett vitt kort med två rader, så tävlar de inte med Åk/Gå.
4. **Minska till sex textstorlekar.** Byt successivt `font-size:13px`, `12.5px` och så vidare mot `--fs-*` när du ändrar en komponent ändå. Gör det inte i en stor smäll, eftersom det riskerar att små detaljer går sönder.
5. **Bildlös reserv.** När Wikimedia-bilder inte laddar visas tomma grå ytor. Lägg in en illustrerad reserv per kategori.

## Var detta kan leva vidare

Tokens kan också läggas upp som ett Design System-artefakt i claude.ai, om ni vill dela dem med fler eller använda dem i skisser.
