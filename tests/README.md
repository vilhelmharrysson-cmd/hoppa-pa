# Tester

Automatiska tester av Hoppa på. De körs i GitHub Actions vid varje push som rör appen (`.github/workflows/test.yml`)
och kan köras lokalt:

```bash
cd tests
npm ci
npx playwright install chromium
npx playwright test        # huvudflöden + tillgänglighet (axe), ca 30 s
node lighthouse.mjs        # Lighthouse med gränsvärden
```

| Fil | Vad den testar |
|---|---|
| `e2e/start.spec.mjs` | Startsidan, flikarna, byta stad, att sidan inte hoppar vid start, att kartbiblioteket inte laddas i onödan |
| `e2e/tour.spec.mjs` | Öppna en linje, berättelsen, kartan, Mer om platsen, tillbaka |
| `e2e/explore.spec.mjs` | Utforska fritt: plats nära dig, lista och karta, Mer om platsen |
| `e2e/blind.spec.mjs` | Hela Blindbiljetten (biljett, steg, åktur, avslöjande, hemväg, sammanfattning) och en bortgiven biljett |
| `e2e/game.spec.mjs` | Tidslinjespelet öppnas |
| `e2e/lang.spec.mjs` | Engelska |
| `e2e/a11y.spec.mjs` | axe (WCAG 2.2 AA + god praxis) i alla huvudvyer, ljust och mörkt läge |
| `e2e/data.spec.mjs` | Blindbiljettens veckor, turindex, att `public/index.html` är byggd |
| `lighthouse.mjs` | Lighthouse mobil och dator. Gränser: tillgänglighet och SEO 100, god praxis ≥ 90, layoutskift ≤ 0,1, blockerad tid ≤ 600 ms |

`serve.mjs` serverar `public/` lokalt och svarar på `/api/*` med tomma eller påhittade svar (en påhittad resa för
Blindbiljetten), så att testerna aldrig rör riktiga trafik-API:er eller appens statistik. Bilder från Wikimedia,
kartbilder och väder blockeras i testerna.
