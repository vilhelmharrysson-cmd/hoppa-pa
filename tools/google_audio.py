"""Spelar in de svenska berättelserna med Googles talsyntes (Chirp 3 HD, rösten Aoede).

Ersätter Piper för svenska. Körs i den nattliga GitHub Action efter gtfs_build.py. Turer med
inläst röst (ElevenLabs) behåller sitt ljud, men barnversionerna spelas in för alla turer.
Varje klipp namnges efter en hash av röst + text, så samma platsberättelse delas av alla linjer
och bara nya eller ändrade texter spelas in. Klipp som inte längre används tas bort.

  GOOGLE_TTS_KEY=... python3 tools/google_audio.py [--workers 6] [--dry-run]

Gratiskvoten för Chirp 3 HD är 1 miljon tecken per månad. --dry-run räknar bara tecknen.
"""
import base64, hashlib, json, os, re, subprocess, sys, tempfile, time, urllib.error, urllib.request, wave
from concurrent.futures import ThreadPoolExecutor, as_completed
from walk_turns import NAV, save_nav  # vägbeskrivningens allmänna klipp ("Du verkar ha gått av vägen.")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TOURS = os.path.join(ROOT, "public", "data", "tours")
SUB = "google"
ADIR = os.path.join(ROOT, "public", "audio", SUB)
VOICE = "sv-SE-Chirp3-HD-Aoede"
LOOK = "Titta ut. "
WALK_LOOK = "Se dig om. "  # på promenader tittar man inte ut genom ett fönster
def pre(t): return WALK_LOOK if t.get("mode") == "walk" else LOOK
def look_say(t, L):
    """Det som läses upp för en "titta ut": kuriosa (tools/kuriosa.py) utan prefix och även på turer med inläst guide."""
    if not L.get("text"): return None
    if L.get("kind") == "kuriosa": return L["text"]
    return pre(t) + L["text"] if not t.get("guide") else None
URL = "https://texttospeech.googleapis.com/v1/text:synthesize"
KEY = os.environ.get("GOOGLE_TTS_KEY", "proxy")  # i molnsessionen lägger proxyn till nyckeln
WORKERS = int(sys.argv[sys.argv.index("--workers") + 1]) if "--workers" in sys.argv else 6
DRY = "--dry-run" in sys.argv

from speak import say_sv  # tankstreck, intervall och tusental skrivna för örat (se speak.py)

def key(text):
    return hashlib.sha1(f"{VOICE}|{say_sv(text)}".encode()).hexdigest()[:16]

def request(text):
    body = json.dumps({"input": {"text": text},
                       "voice": {"languageCode": "sv-SE", "name": VOICE},
                       "audioConfig": {"audioEncoding": "LINEAR16"}}).encode()
    for attempt in range(8):
        req = urllib.request.Request(URL, data=body, headers={"Content-Type": "application/json",
                                                              "x-goog-api-key": KEY})
        try:
            with urllib.request.urlopen(req, timeout=120) as r:
                return base64.b64decode(json.load(r)["audioContent"])
        except urllib.error.HTTPError as e:
            if e.code in (429, 500, 502, 503, 504) and attempt < 7:
                time.sleep(min(60, 2 ** attempt)); continue
            raise RuntimeError(f"HTTP {e.code}: {e.read()[:300]!r}")
        except (urllib.error.URLError, TimeoutError):
            if attempt < 7:
                time.sleep(min(60, 2 ** attempt)); continue
            raise

def synth(item):
    k, text = item
    out = os.path.join(ADIR, k + ".mp3")
    if os.path.exists(out):
        return k, None
    wav = request(say_sv(text))
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        tmp.write(wav); tmp.flush()
        with wave.open(tmp.name, "rb") as w:
            dur = w.getnframes() / float(w.getframerate())
        part = out + ".part"
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", tmp.name, "-ac", "1", "-ar", "24000",
                        "-b:a", "40k", "-f", "mp3", part], check=True)
        os.replace(part, out)
    return k, round(dur, 1)

def main():
    os.makedirs(ADIR, exist_ok=True)
    tours = {}
    for f in sorted(os.listdir(TOURS)):
        tours[f] = json.load(open(os.path.join(TOURS, f), encoding="utf8"))
    own = lambda t: not t.get("guide")
    # barnversion: texten plus ett "spana"-uppdrag (gissa-frågor läses inte upp)
    spana = lambda q: q if q and not re.match(r"\s*(gissa|guess)\b", q, re.I) else ""
    kids = lambda st: (st["kids"]["t"] + " " + spana(st["kids"].get("q", ""))).strip() if st.get("kids") else None
    jobs = {}
    for t in tours.values():
        for st in t["stops"]:
            if own(t) and st.get("story"): jobs.setdefault(key(st["story"]), st["story"])
            if st.get("free"): jobs.setdefault(key(st["free"]), st["free"])  # fristående version för Utforska (explore_build.py)
            if st.get("deep"): jobs.setdefault(key(st["deep"]), st["deep"])  # Utforskas "Berätta mer" (explore_build.py)
            if kids(st): jobs.setdefault(key(kids(st)), kids(st))
        for L in t.get("looks", []):
            if kids(L): jobs.setdefault(key(kids(L)), kids(L))
            if look_say(t, L): jobs.setdefault(key(look_say(t, L)), look_say(t, L))
        for T in t.get("turns", []):  # promenadernas svängar (walk_turns.py), utan prefix
            if own(t) and T.get("text"): jobs.setdefault(key(T["text"]), T["text"])
    for v in NAV.values(): jobs.setdefault(key(v["sv"]), v["sv"])
    missing = [(k, v) for k, v in jobs.items() if not os.path.exists(os.path.join(ADIR, k + ".mp3"))]
    chars = sum(len(v) for _, v in missing)
    too_long = [k for k, v in missing if len(v.encode()) > 4900]
    print(f"{len(jobs)} unika texter, {len(missing)} att spela in ({chars} tecken) med {WORKERS} trådar", flush=True)
    if too_long:
        print(f"::warning::{len(too_long)} texter är för långa för Google och hoppas över", flush=True)
        missing = [(k, v) for k, v in missing if k not in too_long]
    if DRY:
        return
    cat_path = os.path.join(ADIR, "index.json")
    cat = json.load(open(cat_path)) if os.path.exists(cat_path) else {}
    failed = 0
    with ThreadPoolExecutor(WORKERS) as pool:
        futs = [pool.submit(synth, m) for m in missing]
        for n, fut in enumerate(as_completed(futs)):
            try:
                k, dur = fut.result()
                if dur: cat[k] = dur
            except Exception as e:
                failed += 1
                print("  fel:", e, flush=True)
                if failed >= 20:
                    pool.shutdown(cancel_futures=True); break
            if n % 200 == 0:
                print(" ", n, flush=True)
                json.dump(cat, open(cat_path, "w"), separators=(",", ":"))
    have = lambda k: os.path.exists(os.path.join(ADIR, k + ".mp3"))
    path = lambda k: f"audio/{SUB}/{k}.mp3"
    # bara klipp som finns kopplas in; saknas ett klipp behåller hållplatsen sitt tidigare ljud
    for f, t in tours.items():
        for st in t["stops"]:
            if own(t) and st.get("story"):
                k = key(st["story"])
                if have(k):
                    st["audio"] = path(k)
                    if k in cat: st["dur"] = cat[k]
            if st.get("free") and have(key(st["free"])): st["free_audio"] = path(key(st["free"]))
            if st.get("deep") and have(key(st["deep"])): st["deep_audio"] = path(key(st["deep"]))
            if kids(st) and have(key(kids(st))): st["kids"]["audio"] = path(key(kids(st)))
        for L in t.get("looks", []):
            if kids(L) and have(key(kids(L))): L["kids"]["audio"] = path(key(kids(L)))
            if look_say(t, L):
                k = key(look_say(t, L))
                if have(k):
                    L["audio"] = path(k)
                    if k in cat: L["dur"] = cat[k]
        for T in t.get("turns", []):
            if own(t) and T.get("text") and have(key(T["text"])): T["audio"] = path(key(T["text"]))
        if own(t): t["tts"] = "Google"
        json.dump(t, open(os.path.join(TOURS, f), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    save_nav("sv", lambda s: path(key(s)) if have(key(s)) else None)
    # städa bort klipp som inte används längre (bara när allt gick bra)
    removed = 0
    if not failed:
        for f in os.listdir(ADIR):
            if f.endswith(".mp3") and f[:-4] not in jobs:
                os.remove(os.path.join(ADIR, f)); removed += 1
        cat = {k: v for k, v in cat.items() if k in jobs}
    json.dump(cat, open(cat_path, "w"), separators=(",", ":"))
    size = sum(os.path.getsize(os.path.join(ADIR, f)) for f in os.listdir(ADIR)) // (1024 * 1024)
    print(f"Klart: {len(missing) - failed} inspelade, {failed} fel, {removed} borttagna, {size} MB ljud totalt")
    if failed:
        sys.exit(1)

if __name__ == "__main__":
    main()
