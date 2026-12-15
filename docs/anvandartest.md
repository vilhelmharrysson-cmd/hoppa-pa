# Användartest med 5–10 personer

Målet är att se om nya användare förstår vad Hoppa på är, kommer igång och vill använda appen igen.
Automatiska tester (Playwright, axe och Lighthouse) visar att saker *fungerar*. De visar inte om saker *begrips*. Det här testet visar det.

## Vilka ska testa

Fem personer hittar ungefär 80 % av de stora problemen. Tio personer ger bredd. Försök få med:

| Antal | Profil |
|---|---|
| 2 | turister eller nyinflyttade som inte känner staden (gärna en som talar engelska) |
| 2 | invånare som åker kollektivt varje dag |
| 1–2 | personer över 65 |
| 1 | förälder med barn (testar barnläget) |
| 1 | person som använder skärmläsare (VoiceOver eller TalkBack) eller förstoring |
| 1–2 | valfria, gärna någon med Android och någon med iPhone |

**Rekrytering:** fråga vänner till vänner (inte närmaste kretsen), lägg ut en lapp i ett lokalt Facebook- eller Discord-forum, eller fråga personer vid en hållplats.
Ge en liten tack-gåva, till exempel ett presentkort på 100 kr eller en fika. Ta med SL- eller Västtrafik-biljett åt deltagaren vid fältpass.

## Upplägg

Varje pass tar cirka 45 minuter, på deltagarens egen telefon.

1. **5 min:** samtycke och bakgrund. Hur åker du? Använder du ljudguider?
2. **15 min:** uppgifter inomhus, med tänka-högt-metoden.
3. **20 min (minst tre av deltagarna):** fältpass. Åk tre hållplatser och gå en kort bit med appen i fickan.
4. **5 min:** avslutande frågor och SUS-enkät.

Ha en testledare som pratar och en antecknare om det går. Spela in skärmen bara om deltagaren godkänner det skriftligt.
Spara inga namn i anteckningarna. Använd koder: D1, D2 och så vidare.

## Instruktion till deltagaren (läs upp)

> "Det är appen vi testar, inte dig. Du kan inte göra fel. Säg gärna högt vad du tänker, vad du letar efter och vad som förvånar dig. Jag kommer inte att hjälpa till, för vi vill se var det är svårt. Du kan avbryta när du vill."

## Uppgifter

Ge en uppgift i taget, gärna på en lapp. Säg aldrig knappnamn som "Åk" eller "Utforska".

| # | Uppgift | Det här mäter vi | Lyckat när |
|---|---|---|---|
| 1 | Titta på startsidan i 10 sekunder och lägg undan telefonen. Vad är det här för app? | förstår man appen direkt | säger "ljudguide" eller "berättar om det man åker förbi" |
| 2 | Du ska ta en spårvagn eller buss en bit. Få appen att berätta om det du åker förbi. | Åk-flödet | en tur är startad inom 2 min |
| 3 | Du vill promenera en timme i närheten. Hitta något som passar. | Gå-flödet | en promenad är vald |
| 4 | Lyssna på dagens berättelse. Pausa den sedan. | ljudkontroller | båda delarna klaras utan hjälp |
| 5 | Du står vid en intressant byggnad. Ta reda på mer om den. | Utforska och Mer om platsen | ett platskort är öppnat |
| 6 | Spela dagens spel en runda. | Headlines | en runda är klar |
| 7 | Vad är veckans blindbiljett? Skulle du göra den? | förståelse av Blindbiljett | kan förklara idén med egna ord |
| 8 | Byt till engelska och sedan tillbaka. | inställningar | inom 1 min |
| 9 | *(Fält)* Starta en tur, lås telefonen och stoppa den i fickan. | bakgrundsljud och GPS | berättelser kommer på rätt plats med skärmen släckt |
| 10 | *(Fält)* Gå av vid rätt hållplats med hjälp av appen. | avstigningsvarning | går av rätt och hör varningen i tid |

Anteckna för varje uppgift: klarade / klarade med svårighet / klarade inte, tid, och citat ordagrant.

## Avslutande frågor

1. Vad var bäst? Vad var mest irriterande?
2. När skulle du använda det här? Med vem?
3. Vad skulle du kalla appen när du berättar om den för en vän?
4. Är det något du saknade eller förväntade dig att hitta?
5. Hur sannolikt är det att du använder den igen nästa vecka? (0–10)

**SUS (System Usability Scale):** tio påståenden, skala 1–5. Använd en svensk version.
Ett snitt över 68 är godkänt, och över 80 är bra.

## Sammanställning

Gör ett ark med en rad per problem. Kolumnerna är: problem, vilka deltagare (D1…), uppgift, allvar, förslag.

| Allvar | Betyder |
|---|---|
| 4 Kritisk | hindrar uppgiften, ska fixas före lansering |
| 3 Stor | stor fördröjning eller frustration |
| 2 Liten | märks men går runt |
| 1 Kosmetisk | ett estetiskt störmoment |

Ett problem som tre eller fler deltagare stöter på är ett mönster, inte en åsikt.
Prioritera efter allvar gånger antal deltagare.

## Mätpunkter att följa upp efter ändringar

- Hur stor andel klarar uppgift 1, 2 och 9 utan hjälp? Målet är minst 80 %.
- Hur lång tid tar det att starta en tur? Målet är under 60 sekunder.
- SUS-snitt. Målet är minst 75.
