"""Spelar in berättelser som saknar ljud med Piper (lokal, gratis talsyntes).

Körs i den nattliga GitHub Action efter gtfs_build.py. Turer med inläst röst (ElevenLabs) rörs inte.
Varje klipp namnges efter en hash av röst + text, så samma platsberättelse delas av alla linjer
och bara nya eller ändrade texter spelas in. Klipp som inte längre används tas bort.

  python3 tools/piper_audio.py <röstmodell.onnx> [--workers 4] [--lang en]

Med --lang en spelas de engelska texterna (story_en, text_en) in till public/audio/piper-en/ och
fälten audio_en/dur_en sätts, även för turer med inläst svensk röst. Barnversionerna (kids) spelas
in på svenska.
"""
import hashlib, json, multiprocessing as mp, os, re, subprocess, sys, tempfile, wave
from walk_turns import NAV, save_nav  # vägbeskrivningens allmänna klipp ("Du verkar ha gått av vägen.")

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
TOURS = os.path.join(ROOT, "public", "data", "tours")
LANG = sys.argv[sys.argv.index("--lang") + 1] if "--lang" in sys.argv else "sv"
SUB = "piper" if LANG == "sv" else "piper-" + LANG
ADIR = os.path.join(ROOT, "public", "audio", SUB)
LOOK = {"sv": "Titta ut. ", "en": "Look out. "}[LANG]
WALK_LOOK = {"sv": "Se dig om. ", "en": "Look around. "}[LANG]  # promenader: inget fönster
def pre(t): return WALK_LOOK if t.get("mode") == "walk" else LOOK
def pre_l(t, L): return "" if L.get("kind") == "kuriosa" else pre(t)  # kuriosa läses utan "Look out."
SFX = "" if LANG == "sv" else "_" + LANG
MODEL = sys.argv[1]
VOICE_ID = os.path.basename(MODEL).replace(".onnx", "")
WORKERS = int(sys.argv[sys.argv.index("--workers") + 1]) if "--workers" in sys.argv else max(1, mp.cpu_count())

def key(text):
    return hashlib.sha1(f"{VOICE_ID}|{text}".encode()).hexdigest()[:16]

_voice = None
def synth(item):
    global _voice
    k, text = item
    out = os.path.join(ADIR, k + ".mp3")
    if os.path.exists(out):
        return k, None
    from piper import PiperVoice
    from piper.config import SynthesisConfig
    if _voice is None:
        _voice = PiperVoice.load(MODEL, config_path=MODEL + ".json")
    cfg = SynthesisConfig(length_scale=1.05, noise_scale=0.6, noise_w_scale=0.8)
    with tempfile.NamedTemporaryFile(suffix=".wav") as tmp:
        with wave.open(tmp.name, "wb") as w:
            _voice.synthesize_wav(text, w, syn_config=cfg)
        with wave.open(tmp.name, "rb") as w:
            dur = w.getnframes() / float(w.getframerate())
        subprocess.run(["ffmpeg", "-loglevel", "error", "-y", "-i", tmp.name, "-ac", "1", "-ar", "22050",
                        "-b:a", "32k", out], check=True)
    return k, round(dur, 1)

def main():
    os.makedirs(ADIR, exist_ok=True)
    tours = {}
    for f in sorted(os.listdir(TOURS)):
        tours[f] = json.load(open(os.path.join(TOURS, f), encoding="utf8"))
    # svenska: turer med inläst röst (ElevenLabs) behåller sitt ljud, men barnversionerna spelas in för alla
    own = lambda t: LANG != "sv" or not t.get("guide")
    story = lambda st: st.get("story" + SFX)
    look = lambda L: L.get("text" + SFX)
    turn = lambda T: T.get("text" + SFX)  # promenadernas svängar (walk_turns.py), utan prefix
    # barnversion: texten plus ett "spana"-uppdrag (gissa-frågor läses inte upp)
    spana = lambda q: q if q and not re.match(r"\s*(gissa|guess)\b", q, re.I) else ""
    kids = lambda st: (st["kids"]["t"] + " " + spana(st["kids"].get("q", ""))).strip() if LANG == "sv" and st.get("kids") else None
    jobs = {}
    for t in tours.values():
        for st in t["stops"]:
            if own(t) and story(st): jobs.setdefault(key(story(st)), story(st))
            if LANG != "sv" and st.get("free" + SFX): jobs.setdefault(key(st["free" + SFX]), st["free" + SFX])  # Utforska
            if LANG != "sv" and st.get("deep" + SFX): jobs.setdefault(key(st["deep" + SFX]), st["deep" + SFX])  # Utforska, Berätta mer
            if kids(st): jobs.setdefault(key(kids(st)), kids(st))
        for L in t.get("looks", []):
            if kids(L): jobs.setdefault(key(kids(L)), kids(L))
        if own(t):
            for L in t.get("looks", []):
                if look(L): jobs.setdefault(key(pre_l(t, L) + look(L)), pre_l(t, L) + look(L))
            for T in t.get("turns", []):
                if turn(T): jobs.setdefault(key(turn(T)), turn(T))
    for v in NAV.values():
        if v.get(LANG): jobs.setdefault(key(v[LANG]), v[LANG])
    missing = [(k, v) for k, v in jobs.items() if not os.path.exists(os.path.join(ADIR, k + ".mp3"))]
    print(f"{len(jobs)} unika texter, {len(missing)} att spela in med {WORKERS} processer", flush=True)
    durs = {}
    with mp.Pool(WORKERS) as pool:
        for n, (k, dur) in enumerate(pool.imap_unordered(synth, missing, chunksize=4)):
            if dur: durs[k] = dur
            if n % 200 == 0: print(" ", n, flush=True)
    # längder för klipp som fanns sedan tidigare sparas i en liten katalog
    cat_path = os.path.join(ADIR, "index.json")
    cat = json.load(open(cat_path)) if os.path.exists(cat_path) else {}
    cat.update(durs)
    for f, t in tours.items():
        for st in t["stops"]:
            if own(t) and story(st):
                k = key(story(st)); st["audio" + SFX] = f"audio/{SUB}/{k}.mp3"
                if k in cat: st["dur" + SFX] = cat[k]
            if LANG != "sv" and st.get("free" + SFX): st["free_audio" + SFX] = f"audio/{SUB}/{key(st['free' + SFX])}.mp3"
            if LANG != "sv" and st.get("deep" + SFX): st["deep_audio" + SFX] = f"audio/{SUB}/{key(st['deep' + SFX])}.mp3"
            if kids(st):
                k = key(kids(st)); st["kids"]["audio"] = f"audio/{SUB}/{k}.mp3"
        for L in t.get("looks", []):
            if kids(L): L["kids"]["audio"] = f"audio/{SUB}/{key(kids(L))}.mp3"
        if own(t):
            for L in t.get("looks", []):
                if look(L):
                    k = key(pre_l(t, L) + look(L)); L["audio" + SFX] = f"audio/{SUB}/{k}.mp3"
                    if k in cat: L["dur" + SFX] = cat[k]
            for T in t.get("turns", []):
                if turn(T): T["audio" + SFX] = f"audio/{SUB}/{key(turn(T))}.mp3"
            if LANG == "sv": t["tts"] = "Piper"
        json.dump(t, open(os.path.join(TOURS, f), "w", encoding="utf8"), ensure_ascii=False, separators=(",", ":"))
    if LANG in ("sv", "en"): save_nav(LANG, lambda s: f"audio/{SUB}/{key(s)}.mp3")
    # städa bort klipp som inte används längre
    used = set(jobs)
    removed = 0
    for f in os.listdir(ADIR):
        if f.endswith(".mp3") and f[:-4] not in used:
            os.remove(os.path.join(ADIR, f)); removed += 1
    cat = {k: v for k, v in cat.items() if k in used}
    json.dump(cat, open(cat_path, "w"), separators=(",", ":"))
    size = sum(os.path.getsize(os.path.join(ADIR, f)) for f in os.listdir(ADIR)) // (1024 * 1024)
    print(f"Klart: {len(durs)} nya klipp, {removed} borttagna, {size} MB ljud totalt")

if __name__ == "__main__":
    main()
