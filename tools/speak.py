"""Text som ska läsas upp, skriven för örat i stället för ögat.

Googles svenska röst läser annars ut tecken som "tankstreck" och tappar tråden vid mellanslag i tal.
  1888–1890        -> 1888 till 1890
  45–48 meter      -> 45 till 48 meter
  banan – som …    -> banan, som …
  Danderyd–Ullna   -> Danderyd Ullna
  2 140 meter      -> 2140 meter
  48,9 meter       -> 48 komma 9 meter
Texter utan sådana tecken blir oförändrade, så deras inspelningar behöver inte göras om.
"""
import re

_NUM_RANGE = re.compile(r"(\d)\s*[–—]\s*(\d)")
_SPACED = re.compile(r"\s+[–—]\s+")
_LEAD = re.compile(r"(^|[”\"'!?.:])\s*[–—]\s+")
_REST = re.compile(r"\s*[–—]\s*")
_THOUSANDS = re.compile(r"(?<![\d,.])\d{1,3}(?:[ \u00a0\u202f]\d{3})+(?!\d)")

def say_sv(text):
    if not text: return text
    t = _NUM_RANGE.sub(r"\1 till \2", text)
    t = _LEAD.sub(r"\1 ", t)
    t = _SPACED.sub(", ", t)
    t = _REST.sub(" ", t)
    t = _THOUSANDS.sub(lambda m: re.sub(r"\D", "", m.group()), t)
    t = re.sub(r"(\d),(\d)", r"\1 komma \2", t)  # decimalkomma, annars "fyrtioåttanio"
    t = re.sub(r",\s*([,.!?])", r"\1", t)
    t = re.sub(r"  +", " ", t).strip()
    return t

if __name__ == "__main__":
    for s in ["Den byggdes 1888–1890 av Holm.", "Västra stambanan – banan som binder ihop – genom Sörmland.", "Stockholm Syd–Flemingsberg, 2 140 meter lång.", "runt 45–48 meter.", "48,9 meter hög och 2,5 km lång.", "”Kom hit” – sa han.", "Det kostade 1 000 000 kronor – mycket pengar."]:
        print(say_sv(s))
