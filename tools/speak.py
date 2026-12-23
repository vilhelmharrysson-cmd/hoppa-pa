"""Text som ska läsas upp, skriven för örat i stället för ögat.

Googles svenska röst läser annars ut tecken som "tankstreck" och tappar tråden vid mellanslag i tal.
  1888–1890        -> 1888 till 1890
  45–48 meter      -> 45 till 48 meter
  banan – som …    -> banan, som …
  Danderyd–Ullna   -> Danderyd Ullna
  2 140 meter      -> 2140 meter
  48,9 meter       -> 48 komma 9 meter
  Gustav III       -> Gustav den tredje   (regentnamn med romerska siffror)
  S:t Eriksgatan   -> Sankt Eriksgatan
  M/S Götheborg    -> M S Götheborg
  Bergh & Ström    -> Bergh och Ström
Texter utan sådana tecken blir oförändrade, så deras inspelningar behöver inte göras om.
"""
import re

_NUM_RANGE = re.compile(r"(\d)\s*[–—]\s*(\d)")
_SPACED = re.compile(r"\s+[–—]\s+")
_LEAD = re.compile(r"(^|[”\"'!?.:])\s*[–—]\s+")
_REST = re.compile(r"\s*[–—]\s*")
_THOUSANDS = re.compile(r"(?<![\d,.])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)")

_ORD = {"I": "förste", "II": "andre", "III": "tredje", "IV": "fjärde", "V": "femte", "VI": "sjätte", "VII": "sjunde",
        "VIII": "åttonde", "IX": "nionde", "X": "tionde", "XI": "elfte", "XII": "tolfte", "XIII": "trettonde",
        "XIV": "fjortonde", "XV": "femtonde", "XVI": "sextonde"}
_REGENT = re.compile(r"\b(Karl|Carl|Gustav|Gustaf|Erik|Johan|Kristian|Christian|Fredrik|Frederik|Oscar|Oskar|Magnus|Sigismund|"
                     r"Valdemar|Birger|Sverker|Knut|Haakon|Håkan|Olof|Ludvig|Henrik|Vilhelm|Wilhelm|Leopold|Pius|Johannes|Benedictus)"
                     r" (XVI|XV|XIV|XIII|XII|XI|X|IX|VIII|VII|VI|V|IV|III|II|I)(:s)?\b")

def say_sv(text):
    if not text: return text
    t = _NUM_RANGE.sub(r"\1 till \2", text)
    t = _LEAD.sub(r"\1 ", t)
    t = _SPACED.sub(", ", t)
    t = _REST.sub(" ", t)
    t = _THOUSANDS.sub(lambda m: re.sub(r"\D", "", m.group()), t)
    t = re.sub(r"(\d),(\d)", r"\1 komma \2", t)  # decimalkomma, annars "fyrtioåttanio"
    t = _REGENT.sub(lambda m: m.group(1) + " den " + _ORD[m.group(2)] + ("s" if m.group(3) else ""), t)
    t = re.sub(r"\bS:t\b", "Sankt", t)
    t = re.sub(r"\b([MS])/S\b", r"\1 S", t)
    t = re.sub(r"\s*&\s*", " och ", t)
    t = re.sub(r"\bf\.\s?Kr\.?", "före Kristus", t)
    t = re.sub(r"\be\.\s?Kr\.?", "efter Kristus", t)
    t = re.sub(r",\s*([,.!?])", r"\1", t)
    t = re.sub(r"  +", " ", t).strip()
    return t

if __name__ == "__main__":
    for s in ["Den byggdes 1888–1890 av Holm.", "Västra stambanan – banan som binder ihop – genom Sörmland.", "Stockholm Syd–Flemingsberg, 2 140 meter lång.", "runt 45–48 meter.", "48,9 meter hög och 2,5 km lång.", "Gustav II Adolf och Karl XII. Gustav III:s teater.", "S:t Eriksgatan och M/S Götheborg, Bergh & Ström, 500 f.Kr.", "”Kom hit” – sa han.", "Det kostade 1 000 000 kronor – mycket pengar."]:
        print(say_sv(s))
