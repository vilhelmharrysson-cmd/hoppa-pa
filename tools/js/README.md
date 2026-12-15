# Appens skript

`make_index.py` kopierar filerna hit till `public/js/<namn>.<hash>.js` och lägger in dem i `public/index.html`.

| Fil | Innehåll | Laddas |
|---|---|---|
| `main.js` | Allt som behövs från start: språk, data, turen, kartan, startsidan, flikar, platskortet | direkt (`defer`) |
| `exp.js` | Utforska fritt | vid behov, annars strax efter start |
| `ps.js` | Din berättelse (berätta om en plats, foto, film, röst) | vid behov, annars strax efter start |
| `pl.js` | Mer om platsen (Wikipedia, bildgalleri) | vid behov, annars strax efter start |
| `hl.js` | Tidslinjespelet | vid behov, annars strax efter start |
| `bb.js` | Blindbiljett | vid behov, annars strax efter start |

Alla filer är vanliga skript (inte ES-moduler) som delar samma globala omfång, så en modul kan använda allt som
`main.js` deklarerar (`$`, `tr`, `pick`, `BB` …). Modulerna innehåller bara funktioner. Variabler, översättningar och
det som körs vid start ligger kvar i `main.js`.

Anrop från `main.js` (eller en annan modul) till en funktion i en modul går via en ersättare i `main.js`, t.ex.

```js
function bbOpen(){ return modCall("bb","bbOpen",this,arguments); } bbOpen.stub=1;
```

Första anropet laddar modulen. Sedan skriver modulens riktiga `function bbOpen` över ersättaren och anropet skickas
vidare. Ersättare för stäng/lämna (`bbHide`, `expLeave` …) gör ingenting om modulen aldrig har laddats.

**Lägga till en funktion i en modul som anropas utifrån:** lägg till en ersättare i `main.js` under
"Ersättare för funktionerna i modulerna". En funktion vars returvärde används direkt (synkront) utifrån måste ligga
i `main.js`. En `async` funktion går bra i en modul, eftersom ersättaren också ger ett löfte.

Testet `tests/e2e/share.spec.mjs` kontrollerar att inga moduler laddas vid start och att alla finns strax efter.
