# App-skal för iPhone och Android (Capacitor)

Ett tunt app-skal runt webbappen. Det finns för två saker som webbläsare inte klarar bra:

1. **GPS med skärmen släckt.** En webbsida i Safari eller Chrome får inga positioner när telefonen ligger i fickan.
   Skalet använder `@capacitor-community/background-geolocation`. På Android är det en förgrundstjänst som visar avisering ("Hoppa på guidar dig"). På iPhone används bakgrundsläget för plats.
2. **Ljud i bakgrunden, ovanpå din musik.** Med bakgrundsläget `audio` på iPhone, och en levande process på Android, fortsätter guiden att prata när skärmen är släckt.

Själva appen är samma webbapp. Skalet laddar `https://hoppa-pa.vilhelm-harrysson.workers.dev/` (se `capacitor.config.json`).
Varje push till `main` når därför också appen, utan ny version i App Store eller Google Play.
`www/offline.html` visas om telefonen saknar uppkoppling vid start.

I webbappen ligger bryggan i `tools/js/main.js` (`geoWatch` och `geoClear`). Den väljer bakgrunds-GPS när `window.Capacitor` finns, och annars vanliga `navigator.geolocation`. Webbversionen påverkas inte.

## Krav

- Node 24 eller senare (Capacitor 9).
- **iPhone:** en Mac med Xcode 26 eller senare, och ett Apple Developer-konto (99 USD per år).
- **Android:** Android Studio, och ett Google Play Console-konto (25 USD en gång).

## Komma igång

```bash
cd native
npm install
```

### Android (projektet finns redan i `android/`)

```bash
npx cap sync android
npx cap open android
```

Kör på en telefon från Android Studio. Behörigheterna för plats, förgrundstjänst och aviseringar ligger redan i `android/app/src/main/AndroidManifest.xml`.

### iPhone (skapas på en Mac)

```bash
npx cap add ios
npx cap open ios
```

Lägg sedan till i `ios/App/App/Info.plist`:

```xml
<key>NSLocationWhenInUseUsageDescription</key>
<string>Hoppa på använder din position för att berätta om platser när du kommer fram till dem.</string>
<key>NSLocationAlwaysAndWhenInUseUsageDescription</key>
<string>Så att guiden kan fortsätta berätta när telefonen ligger i fickan.</string>
<key>UIBackgroundModes</key>
<array>
  <string>location</string>
  <string>audio</string>
</array>
```

Kopiera sedan de två filerna i `ios-src/` till `ios/App/App/` (dra in dem i Xcode, målet App).
Öppna `Main.storyboard`, markera vykontrollern och sätt **Custom Class** till `HoppaViewController`.
Det registrerar ljudmixningen (se nedan).

Committa `ios/` när det fungerar.

## Ljudmixning med Spotify och annan musik

I webbläsaren pausar guiden musik från andra appar, och musiken startar inte igen av sig själv.
I app-skalet spelar musiken vidare. Den sänks medan guiden pratar och höjs igen efteråt.

- **Android:** `android/app/src/main/java/se/hoppapa/app/AudioMixPlugin.java`, registrerad i `MainActivity`.
  Den ber om tillfällig ljudfokus som andra appar får sänka sig för (`AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK`).
- **iPhone:** `ios-src/AudioMixPlugin.swift`.
  Ljudsessionen är `.playback` med `.mixWithOthers`, så att appen aldrig pausar musiken.
  Medan guiden pratar används `.duckOthers`. En podcast pausas i stället för att sänkas, eftersom tal ovanpå tal blir svårt att höra.
- **Webbappen:** bryggan överst i `tools/js/main.js` kopplar in allt ljud (`<audio>` och talsyntes).
  När något börjar spela anropas `AudioMix.duck()`. När det varit tyst i 0,9 sekunder anropas `AudioMix.release()`, så att musiken inte hoppar upp och ner mellan två klipp.
  Utan app-skalet händer ingenting.

**Testa på telefon:**
1. Starta Spotify.
2. Öppna appen och starta en tur i simulering.
3. Musiken ska fortsätta, sänkas när guiden pratar och gå upp igen efteråt.
4. Prova också med skärmen släckt.

**Avvägning på iPhone:** en app som mixar med andra visas inte som "spelas nu" på låsskärmen.
Där styr man i stället musikappen, och guiden går på av sig själv. Fungerar det dåligt i praktiken kan `.mixWithOthers` tas bort i `load()`.
Då får guiden låsskärmskontrollerna tillbaka, men musiken pausas igen.

## Ikoner och startskärm

Använd `public/icons/icon-512.png` som källa:

```bash
npx @capacitor/assets generate --iconBackgroundColor '#0d2a33' --splashBackgroundColor '#0d2a33'
```

## Att tänka på inför granskningen i butikerna

- **Apple, riktlinje 4.2 (minsta funktion).** Appar som bara visar en webbsida kan nekas.
  Ange tydligt att appen har bakgrunds-GPS, ljudguide med låst skärm och offline-turer, så att den gör mer än webben.
- **Bakgrundsplats:** båda butikerna kräver en motivering och ibland en kort video som visar funktionen (Google: "Location permissions declaration").
  Skalet ber inte om "alltid"-behörighet på Android. Det använder en förgrundstjänst, och det är lättare att få godkänt.
- **Integritetspolicy:** en länk till en sida som beskriver vad som samlas in krävs. Appen sparar ingen position på servern, bara anonym statistik.
- Skärmdumpar för 6,9" iPhone och för Android-telefon.

## Testa bryggan utan telefon

I webbläsaren går inget via skalet. Om `window.Capacitor` saknas används vanlig GPS, och det är det Playwright-testerna i `tests/` kör.
