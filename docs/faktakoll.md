# Faktakoll av guidetexterna

Datum: 2026-12-02

## Vad som granskades

- **Promenader** (`tools/walks/*.json`, 25 st): alla `story`, `kids`, `looks[].text`, `pitch` och `highlights` lästes igenom.
- **Rundpromenader** (`tools/round_walks/goteborg.json`, `stockholm.json`): alla `pts[].story`, `kids` och `walk` lästes igenom.
- **Linjetexter**: `tools/content_gbg.py`, `tools/content_sthlm.py` och `tools/content.py` lästes igenom.
- **Övrigt, mer översiktligt**: i `tools/kids.json`, `tools/train_content.json` och `tools/flyg_content.json` granskades bara meningar med superlativ ("äldsta", "största", "första", "enda" och så vidare).

Metod: konkreta och kontrollerbara påståenden som årtal, mått, namn, attributioner och superlativ ställdes mot svenska Wikipedia (wikitext via API:t). Vag prosa och uppenbara sägner som redan presenteras som sägner kontrollerades inte.

Omfattning: ungefär 1 000 konkreta påståenden lästes, och omkring 160 av dem kontrollerades mot källa (cirka 85 Wikipedia-artiklar). Promenaderna höll mycket hög kvalitet, och nästan alla kontrollerade uppgifter stämde.

## Rättat direkt

| Fil | Före | Efter | Källa |
|---|---|---|---|
| `tools/content_gbg.py` (Hjalmar Brantingsplatsen), `tools/places_gbg.json`, `tools/kids.json` | Hisingen är Sveriges **fjärde** största ö | Hisingen är Sveriges **femte** största ö (efter Gotland, Öland, Södertörn och Orust) | [sv.wikipedia: Hisingen](https://sv.wikipedia.org/wiki/Hisingen) |
| `tools/content_gbg.py` (Chapmans torg) | Chapmans torg är uppkallat efter Fredrik Henrik af Chapman, som föddes i Göteborg 1721 … | Chapmans torg fick sitt namn 1939 efter den legendariska sjökaptenen Charles Chapman, som var verksam här i Majorna på 1700-talet … (samma text som redan fanns i `places_gbg.json`) | [sv.wikipedia: Chapmans torg](https://sv.wikipedia.org/wiki/Chapmans_torg) |
| `tools/round_walks/goteborg.json` (Karlatornet, story och kids) | 246 meter högt och har **74** våningar | 246 meter högt och har **73** våningar | [sv.wikipedia: Karlatornet](https://sv.wikipedia.org/wiki/Karlatornet) |
| `tools/round_walks/goteborg.json` (Keillers park) | James Keiller var direktör för Götaverken när han 1906 skänkte marken … | James Keiller ledde verkstaden, som senare fick namnet Götaverken, när han 1906 sålde den och skänkte marken … (namnet Götaverken kom först senare) | [sv.wikipedia: Ramberget, Hisingen](https://sv.wikipedia.org/wiki/Ramberget,_Hisingen) |
| `tools/kids.json` (Stockholm, Nybroplan), *mjukat* | Här sattes också Stockholms allra första trafikljus upp, i december 1924! | Här sattes i december 1924 upp en "trafikfyr" med gult blinkljus, som ibland kallas Stockholms första trafikljus. (Den första riktiga signalanläggningen kom i januari 1925 vid Vasagatan/Kungsgatan.) | [sv.wikipedia: Trafiksignaler i Stockholm](https://sv.wikipedia.org/wiki/Trafiksignaler_i_Stockholm) |

Engelska översättningar: nycklarna i `tools/en.json` som innehöll de ändrade svenska meningarna har bytts till den nya texten, och de engelska värdena har rättats ("fourth-largest" blev "fifth-largest", "74 floors" blev "73 floors" och Keiller-meningen skrevs om). Sex nycklar berördes, bland annat sammansatta välkomsttexter för busslinjerna 47, 99, 135 och 137. Fälten `story_en` och `t_en` i rundpromenaderna har också uppdaterats.

## Föreslaget för promenaderna (inte ändrat)

Andra agenter skriver just nu i `tools/walks/*.json`, så de här ändringarna ligger som förslag i `walk_fixes.json` (i scratchpad-katalogen) i stället för att föras in direkt:

1. **stockholm-walk-gamla-stan, punkt 1 (Evert Taubes terrass).** Före: "granit från Vinga, där Taube föddes". Efter: "där Taube växte upp". Taube föddes i Göteborg och växte upp på Vinga. Källa: [Evert Taube](https://sv.wikipedia.org/wiki/Evert_Taube).
2. **stockholm-walk-gamla-stan, punkt 0 (Riddarhustorget).** Före: "Riddarhuset, byggt 1661 till 1674". Efter: "byggt 1641 till 1674". Källa: [Riddarhuspalatset](https://sv.wikipedia.org/wiki/Riddarhuspalatset).
3. **stockholm-walk-gamla-stan, punkt 8 (Slottsbacken).** Före: "Obelisken där lät Gustav III resa …". Efter: "… beslöt Gustav III att resa … Den invigdes först år 1800, efter hans död." Det här är en precisering, inget grovt fel. Källa: [Obelisken i Stockholm](https://sv.wikipedia.org/wiki/Obelisken_i_Stockholm).
4. **stockholm-walk-skeppsholmen, punkt 5 (Moderna museet och ArkDes).** Före: "ArkDes … Museet öppnade 1958 i flottans gamla exercishus". Efter: "ArkDes … med utställningar i flottans gamla exercishus. Där öppnade Moderna museet redan 1958." Arkitekturmuseet bildades 1962 och flyttade in 1998. Källa: [Statens centrum för arkitektur och design](https://sv.wikipedia.org/wiki/Statens_centrum_f%C3%B6r_arkitektur_och_design).

## Kontrollerat och korrekt (urval)

Följande uppgifter stämde mot källan:

- **Göteborg:**
  - Eriksbergskranen (1969, 450 ton, byggnadsminne 2012, Nohab, ljuspris 2010)
  - Lindholmens varv (1848–1976, cirka 1 100 fartyg, 1 426 anställda 1890, sista nybygget 1974)
  - Slottsberget och borgen Lindholmen (1333, drottning Blanka, förfallen 1410)
  - Skansen Kronan (1687–1689, sju meter tjocka murar, 33 meter, kronorna 1697 och 1899, fängelse 1854)
  - Skansen Lejonet (Gullbergs hus 1303)
  - Sjömanstornet (44 meter, 1933, statyn 1934, 192 trappsteg)
  - Hagakyrkan (1859, 49 meter, sandsten från Edinburgh, citatet av Viktor Rydberg)
  - Stora Teatern (premiären 1859, Stjernström, Strindbergs provspelning 1872)
  - Masthuggskyrkan (60 meter, tuppen 127 meter över havet)
  - Göteborgs Auktionsverk (1681, världens näst äldsta)
  - Slottsskogen (staden fick marken 1868, park 1874)
  - Slottsskogsobservatoriet (Sveriges numera enda folkobservatorium)
  - Järntorgets järnvåg (1785–1892)
  - Kungsladugårds kyrka (1960, Giertz, syföreningen)
  - Landshövdingehus (Ehrensvärds dispens 1875)
  - Gathenhielmska huset och reservatet (1717, 1936, ett av de fem äldsta profana husen)
  - Styrsö kyrka (1751–1759, invigd 1754, kalken från 1603)
  - Liseberg (Björling 1931, Piaf 1947)
  - Scandinavium (1971)
  - Stjärnbåten (Janne Jacobsson 1913)
  - Långedragsjullen
  - Såningskvinnan (1883)
  - Ostindiska huset (1750 och 1762, 937 000 tegelstenar)
  - Kronhuset
  - Domkyrkan (den fjärde kyrkan på platsen)
  - Taubehuset
  - Kustens hus
  - Carl Johans kyrka
  - Lasse Dahlquist
  - Brännö lotsvillor
- **Stockholm:**
  - Djurgårdsbron (1745)
  - Djurgårdsstaden (1646)
  - Skeppsholmsbron
  - Skeppsholmskyrkan
  - Kungsholms kyrka
  - Mälarbadet
  - Monteliusvägen
  - Mariahissen
  - Mäster Mikaels gata
  - Katarina kyrka (Sveriges första centralkyrka)
  - Sofia kyrka (grundstenen 1903)
  - Värtagasverket och Värtaverket (1893, 1900, 1903, nedlagt 2011)
  - Karl XI:s fiskarstuga (Djurgårdens äldsta byggnad)
  - Lyells ek
  - Göta Lejon (AC/DC, Metallica, R.E.M.)
  - Söderbio
  - Sabbatsbergs kyrka
  - Stortorget (apoteket 1575, kanonkulan 1795)
  - Tyska kyrkan
  - Storkyrkan
  - Stadsbiblioteket (stängt för renovering sedan juni 2024)
  - Hammarbyslussen (1930)
  - Skridskopaviljongen
- **Tåg och flyg:**
  - Igelstabron
  - Victoria Tower (Nordeuropas högsta hotell enligt Wikipedia)
  - Ekebyhovseken
  - Göteborgs centralstation (invigd 1858)

## Okontrollerat eller osäkert

- **Promenaderna:** uppgifter som inte gick att slå upp inom tidsramen, till exempel:
  - Oscar II:s fort (första sprängskottet den 24 augusti 1899)
  - Gröna Lunds antal berg- och dalbanor
  - Bellman och Gröna Lund ("fyra epistlar")
  - Folkoperan (1 002 platser)
  - Rival (1 218 platser)
  - Ingridstudion och Dancing Queen
  - Soundtrade och The Final Countdown (redan formulerat med "enligt tidskriften Studio")
  - Raoul Wallenberg-monumentet i Göteborg (Kofi Annan 2007)
  - Klippans värdshus med värden "James Carnegie" 1769
  - John Ericsson-statyn (Ingel Fallstedt 1899)
  - Flickan och sjötrollen (Ivar Johnsson 1919)
  - Garbos fars dödsorsak
  - Stomatolskylten (1909 och 1933, 1 361 lampor)
  - Västerlånggatans gjutjärnsfasader
  - de exakta åren för flera hus och föreningar
- **Tidsbundna uppgifter** som kan bli inaktuella:
  - Stadshustornet stängt till 2029
  - Riddarholmskyrkans spira under restaurering
  - Haga parkmuseum stängt
  - Scandinavium som ska ersättas
- **Filer som bara granskades översiktligt:** `tools/kids.json`, `tools/train_content.json` och `tools/flyg_content.json` (bara superlativen). `tools/old_tours.json` och `tools/places_extra.json` granskades inte alls.
- **Engelska texter:** granskades inte separat, utöver de meningar som ändrades.
