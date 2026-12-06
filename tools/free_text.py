"""Fristående berättelser för "Utforska fritt".

Turernas texter är skrivna för en bestämd väg: "Strax kör vi upp på Västerbron", "Till vänster ser du …",
"Nu går vi över Norrbro". I fritt läge kan man stå var som helst och komma från vilket håll som helst, så
explore_build.py gör en fristående version av varje text:

1. vanliga vägfraser skrivs om ("Till vänster ser du X" → "Här ser du X", "Gå fram till fontänen" → "Titta på fontänen",
   "Nu går vi över Norrbro, …" → "Det här är Norrbro, …"),
2. meningar som ändå bara handlar om resan tas bort (fordonet, nästa hållplats, "strax", "tack för att du åkte med" …).

free(text, lang) ger den fristående texten, eller None om för lite blir kvar (då visas platsen inte i fritt läge).
"""
import re

SPLIT = re.compile(r'(?<=[.!?])\s+(?=[A-ZÅÄÖÉ0-9”"])')

REWRITE = {
    "sv": [
        (re.compile(r"^(?:Till|På|Åt) (?:vänster|höger)(?: sida| hand)?,? (ser du|syns|ligger|står|reser sig|har du|finns)\b"), r"Här \1"),
        (re.compile(r"^(?:Nu |Här )?(?:går|kör|åker|passerar|korsar|rullar) (?:vi|du) (?:över|längs|förbi|genom|in på|upp på|ut på|på|under) (?=[A-ZÅÄÖ])"), "Det här är "),
        (re.compile(r"^(?:Nu )?(?:(?:har|är) (?:du|vi)|(?:[Dd]u|[Vv]i) (?:har|är)) (?:nu )?(?:kommit|klättrat|gått|kommit fram|framme|kommit upp|kommit ner)(?: upp| ner| ut| fram| in)? (?:till|på|i|vid) (?=[A-ZÅÄÖ])"), "Det här är "),
        (re.compile(r"^Gå (?:\w+ ){0,2}?(?:fram till|närmare|in bland|bort till|fram mot|till|mot) "), "Titta på "),
        (re.compile(r"(?<=\w) (?:till|på|åt) (?:vänster|höger)(?: sida| hand)?(?=[,.!?]| (?:är|ligger|står|heter|syns|reser)\b)"), ""),
        (re.compile(r",? (?:som|när) (?:vi|du) (?:kör|åker|går|passerar) (?:förbi|över|längs)(?= *[,.!?])"), ""),
    ],
    "en": [
        (re.compile(r"^(?:On|To) (?:your|the) (?:left|right),? (you(?:'ll| can)? see|is|stands|lies|rises|there's|there is)\b"), r"Here \1"),
        (re.compile(r"^(?:Now )?(?:we|you)(?:'re| are)? (?:(?:walk|walking|drive|driving|ride|riding|head|heading) (?:over|along|past|through|across|onto|up|under)|(?:cross|crossing|pass|passing)(?: over| along| by)?) (?=[A-Z])"), "This is "),
        (re.compile(r"^(?:Now )?(?:[Ww]e|[Yy]ou)(?:'ve| have| are|'re) (?:now )?(?:climbed|come|walked|arrived|made it|reached|at)(?: up| down| out| back)?(?: to| onto| at| into| on| in)?(?: the top of)? (?=[A-Z])"), "This is "),
        (re.compile(r"^(?:Walk|Head|Go|Step) (?:\w+ ){0,2}?(?:up to|over to|closer to|towards|into|to) "), "Look at "),
        (re.compile(r"(?<=\w),? (?:on|to) (?:your|the) (?:left|right)(?=[,.!?])"), ""),
    ],
}

ROUTE = {
    "sv": re.compile(r"""\b(
        (vi|du|ni)\s+(kör|åker|rullar|svänger|passerar|korsar|lämnar|närmar|fortsätter|går|gick|promenerar|följer|klättrar|tar\s+(av|oss)|
            har\s+(kört|åkt|gått|kommit|passerat|lämnat|korsat|klättrat|följt|tagit)|kommer\s+(snart|strax|nu|till|fram|att\s+(köra|åka|passera|gå|se)))|
        (kör|åker|svänger|går|rullar|passerar|fortsätter|korsar|lämnar)\s+(vi|du|bussen|spårvagnen|vagnen|tåget|båten|färjan)|
        bussen|spårvagnen|vagnen|tåget|pendeltåget|båten|färjan|nästa\s+(stopp|hållplats|punkt)|stig\s+av|kliv\s+av|hoppa\s+av|
        till\s+(vänster|höger)(?!\s+om)|på\s+(vänster|höger)\s+(sida|hand)|åt\s+(vänster|höger)|genom\s+fönstret|framför\s+oss|bakom\s+oss|
        (strax|snart)\s+(kör|åker|kommer|är|når|svänger|passerar|ser|dyker|rullar|går|möter|väntar|korsar|tar)|om\s+en\s+(stund|liten\s+stund|minut)|
        efter\s+nästa|håll\s+utkik|längre\s+fram|härnäst|väntar\s+(nu|sedan|härnäst)|(längre\s+bort|sedan|därefter)\s+väntar|
        tack\s+för\s+att\s+du|(som|där)\s+(du|vi)\s+(nyss|just|tidigare)|nyss\s+(gick|åkte|passerade|kom|var)|(vår|den\s+här|denna)\s+(runda|promenad|vandring|tur|resa)n?\s+(är|tar|slutar|börjar|slut)|(runda|promenad|vandring|tur|resa)n?\s+(är\s+)?slut\b|(har|är)\s+(vi|du)\s+(nu\s+)?(kommit|gått|klättrat|åkt|kört|passerat|framme|tillbaka)|minns\s+du|som\s+vi\s+(såg|passerade|hörde|pratade)|tidigare\s+(på|under)\s+(turen|resan|promenaden|vandringen)|
        förra\s+(stoppet|hållplatsen)|välkommen\s+ombord|resan\s+tar|luta\s+dig\s+tillbaka|
        sista\s+(stoppet|punkten)|vi\s+(börjar|startar|slutar|avslutar)|där\s+vi\s+(började|startade)|
        välkommen\s+(på|till)\s+(en\s+)?(promenad|vandring|turen|rundan|spökvandring|julvandring|resan)|härifrån\s+(går|tar|åker|kör)|
        ^(gå|fortsätt|sväng|följ|ta\s+(trappan|hissen)|vänd\s+(om|tillbaka))\b|^tillbaka\s+(vid|på|till)|(är|kommit|gått|går|gick|vänder)\s+(\w+\s+)?tillbaka
    )""", re.I | re.X),
    "en": re.compile(r"""\b(
        (we|you)('ll|\s+will|'re|\s+are)?\s+(now\s+)?(drive|driving|ride|riding|pass|passing|turn|turning|walk|walking|head|heading|continue|continuing|cross|crossing|leave|leaving|reach|follow|following|climb|climbing|approach|approaching)|
        (we|you)('ve|\s+have)\s+(walked|come|passed|driven|ridden|crossed|left|climbed|followed|reached|taken)|
        (the|this)\s+(bus|tram|train|boat|ferry)\b|next\s+(stop|point)|last\s+stop|final\s+stop|get\s+off|hop\s+off|
        (on|to)\s+(your|the)\s+(left|right)|through\s+the\s+window|ahead\s+of\s+us|behind\s+us|
        soon|in\s+a\s+(moment|minute|little\s+while)|shortly|keep\s+an\s+eye\s+out|coming\s+up|further\s+(on|ahead)|
        thanks?\s+(you\s+)?for\s+(riding|walking|joining|coming|travelling|traveling)|remember\s+the|as\s+we\s+(saw|passed|heard)|
        welcome\s+aboard|(that|which)\s+(we|you)('ve|\s+have)?\s+(just|earlier)|end\s+of\s+(our|the|this)\s+(walk|tour|ride|loop|route)|(our|this)\s+(walk|tour|ride|loop|route)\s+(is|ends|takes|starts)|let's\s+(head|go|walk|move|continue|carry\s+on|get|take)|(we're|we\s+are|you're|you\s+are)\s+back\b|the\s+(ride|journey|trip)\s+takes|sit\s+back|
        we\s+(start|begin|end|finish)|where\s+we\s+(started|began)|welcome\s+to\s+(this|our|the|a)\s+(walk|tour|ride|ghost\s+walk|christmas\s+walk)|from\s+here\s+(we|you)|
        ^(walk|head|continue|turn|follow|take\s+the\s+(stairs|lift|elevator)|go\s+back)\b|back\s+(at|on|to)\s+the
    )""", re.I | re.X),
}

ANAPHOR = {"sv": re.compile(r"^(Den|De|Dess|Han|Hon|Hans|Hennes|Deras|Denna|Dessa)\b"),
           "en": re.compile(r"^(It|They|Its|Their|He|She|His|Her)\b")}

MIN_LEN, MIN_SHARE = 60, 0.3

def free(text, lang="sv"):
    """Fristående version av text (samma text om inget behövde ändras), eller None om för lite blir kvar."""
    text = (text or "").strip()
    if not text: return None
    out, dropped = [], False
    for s in SPLIT.split(text):
        for rx, rep in REWRITE[lang]:
            s = rx.sub(rep, s)
        if not s or ROUTE[lang].search(s) or (dropped and ANAPHOR[lang].match(s)):
            dropped = True; continue        # en mening som syftar på en borttagen ("Den stängdes 1976.") får följa med
        dropped = False
        out.append(s[0].upper() + s[1:])
    res = " ".join(out)
    if res == text: return text
    if len(res) < MIN_LEN or len(res) < MIN_SHARE * len(text): return None
    return res
