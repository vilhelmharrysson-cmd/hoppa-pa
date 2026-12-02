"""Bygger delningssidor för turerna: public/t/<tur-id>.html, plus public/sitemap.xml och public/robots.txt.

Körs efter search_build.py (i den nattliga GitHub Action) och går att köra lokalt:

  python3 tools/share_build.py [--base https://exempel.se]

Varje sida är en liten statisk HTML-sida utan JavaScript: titel, beskrivning, Open Graph/Twitter-taggar,
JSON-LD (schema.org TouristTrip), en SVG-karta över sträckan, de guidade hållplatserna och en knapp som
öppnar turen i appen (/#<tur-id>). Länkar ser då bra ut när de delas i sociala medier och kan indexeras.

Cloudflare (html_handling "auto-trailing-slash") serverar public/t/<id>.html som /t/<id>, så det är
sidans adress. Rundornas korta promenader ("round" i index.json) får ingen sida.

Varje linje har oftast två riktningar (samma "group"). Båda får en sida, så att appens delningsknapp kan
länka till exakt den tur man åker, men den andra riktningen pekar ut gruppens första tur som canonical
och bara den första står i sitemap.xml, så att sökmotorerna inte ser två nästan likadana sidor.
"""
import html, json, math, os, re, sys

HERE = os.path.dirname(os.path.abspath(__file__))
PUBLIC = os.path.join(os.path.dirname(HERE), "public")
DATA = os.path.join(PUBLIC, "data")
OUT = os.path.join(PUBLIC, "t")
BASE = (sys.argv[sys.argv.index("--base") + 1] if "--base" in sys.argv
        else os.environ.get("HOPPA_BASE", "https://hoppa-pa.vilhelm-harrysson.workers.dev")).rstrip("/")

MODE_SV = {"tram": "Spårvagn", "bus": "Buss", "boat": "Båt", "train": "Tåg", "flyg": "Flygbuss", "walk": "Promenad"}
MODE_EN = {"tram": "Tram", "bus": "Bus", "boat": "Boat", "train": "Train", "flyg": "Airport coach", "walk": "Walk"}
CITY_EN = {"Göteborg": "Gothenburg", "Stockholm": "Stockholm"}
ABBR = {"ca", "bl.a", "t.ex", "s.k", "f.d", "d.v.s", "dvs", "m.m", "o.s.v", "osv", "kl", "nr", "st", "s:t", "jfr", "resp",
        "ev", "inkl", "exkl", "dr", "mr", "e.kr", "f.kr", "mm", "cm", "km", "m", "fr.o.m", "t.o.m", "p.g.a", "pga", "dåv"}

esc = lambda s: html.escape(str(s or ""), quote=True)


def num_sv(x):
    return (("%.1f" % x).rstrip("0").rstrip(".") if isinstance(x, float) else str(x)).replace(".", ",")


def first_sentence(text, limit=230):
    text = " ".join((text or "").split())
    for m in re.finditer(r"[.!?…](?=[\s”\"»)]+[A-ZÅÄÖÉ0-9”\"«„(])", text):
        word = re.split(r"\s", text[:m.start()])[-1].lower().lstrip("(\"”«„")
        if word in ABBR or len(word) == 1:
            continue
        text = text[:m.end()]
        break
    return clip(text, limit)


def clip(text, limit):
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    cut = text[:limit - 1].rsplit(" ", 1)[0].rstrip(",;:–- ")
    return cut + "…"


def clip_sentence(text, limit):
    """Hela meningar om de ryms (minst 80 tecken), annars avkortat vid ett ord."""
    text = " ".join((text or "").split())
    if len(text) <= limit:
        return text
    ends = [m.end() for m in re.finditer(r"[.!?](?=\s)", text[:limit + 1]) if m.end() >= 80]
    return text[:ends[-1]] if ends else clip(text, limit)


def haversine(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 12742.0 * math.asin(math.sqrt(h))


def simplify(pts, tol):
    """Douglas–Peucker på redan projicerade punkter."""
    if len(pts) < 3:
        return pts
    keep = [False] * len(pts)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        (x1, y1), (x2, y2) = pts[i], pts[j]
        dx, dy = x2 - x1, y2 - y1
        L = math.hypot(dx, dy) or 1e-9
        best, bi = 0, None
        for k in range(i + 1, j):
            d = abs(dy * (pts[k][0] - x1) - dx * (pts[k][1] - y1)) / L
            if d > best:
                best, bi = d, k
        if bi is not None and best > tol:
            keep[bi] = True
            stack += [(i, bi), (bi, j)]
    return [p for p, k in zip(pts, keep) if k]


def mini_map(tour, guided, title):
    route = [p for p in tour.get("route") or [] if p and len(p) >= 2] or [[s["lat"], s["lon"]] for s in tour["stops"]]
    lats = [p[0] for p in route] + [s["lat"] for s in guided]
    lons = [p[1] for p in route] + [s["lon"] for s in guided]
    lat0 = (min(lats) + max(lats)) / 2
    k = math.cos(math.radians(lat0))
    xs, ys = [lo * k for lo in lons], [-la for la in lats]
    w0, h0 = max(max(xs) - min(xs), 1e-6), max(max(ys) - min(ys), 1e-6)
    W, PAD = 600.0, 22.0
    H = max(W * 0.5, min(W * 1.05, (W - 2 * PAD) * h0 / w0 + 2 * PAD))
    s = min((W - 2 * PAD) / w0, (H - 2 * PAD) / h0)
    ox = (W - w0 * s) / 2 - min(xs) * s
    oy = (H - h0 * s) / 2 - min(ys) * s
    P = lambda la, lo: (lo * k * s + ox, -la * s + oy)
    line = simplify([P(la, lo) for la, lo in route], 0.8)
    d = "M" + " L".join("%.1f %.1f" % p for p in line)
    dots = []
    for i, st in enumerate(guided):
        x, y = P(st["lat"], st["lon"])
        end = i in (0, len(guided) - 1)
        dots.append('<circle class="%s" cx="%.1f" cy="%.1f" r="%s"/>' % ("end" if end else "dot", x, y, "7" if end else "4.5"))
    return ('<svg class="map" viewBox="0 0 %d %d" role="img" aria-label="Karta över %s">'
            '<rect class="bg" width="100%%" height="100%%" rx="14"/>'
            '<path class="halo" d="%s"/><path class="rt" d="%s"/>%s</svg>') % (W, round(H), esc(title), d, d, "".join(dots))


def pick_image(entry, tour, guided):
    """Första bilden: turens omslag (promenader), annars första nutida bilden vid en guidad hållplats."""
    imgs = [i for st in guided for i in (st.get("images") or []) if i.get("src", "").startswith("http")]
    if entry.get("img"):
        hit = next((i for i in imgs if i["src"] == entry["img"]), None)
        return hit or {"src": entry["img"]}
    return next((i for i in imgs if not i.get("old")), imgs[0] if imgs else None)


def names(entry):
    """(svensk titel, engelsk titel, kort typ, kort typ på engelska)"""
    m = entry["mode"]
    if m == "walk":
        kind = "Spökvandring" if entry.get("ghost") else "Promenad"
        kind_en = "Ghost walk" if entry.get("ghost") else "Walk"
        t = entry.get("title") or entry.get("label") or "Promenad"
        return t, entry.get("title_en") or t, kind, kind_en
    to = entry.get("to") or ""
    if m == "flyg":
        t = "Flygbussarna %s mot %s" % (entry.get("line", ""), to)
        return t, "Flygbussarna %s to %s" % (entry.get("line", ""), to), "Flygbuss", "Airport coach"
    if m == "train":
        return "Tåg mot %s" % to, "Train to %s" % to, "Tåg", "Train"
    return ("%s %s mot %s" % (MODE_SV[m], entry["line"], to), "%s %s to %s" % (MODE_EN[m], entry["line"], to),
            MODE_SV[m], MODE_EN[m])


CSS = """
:root{--bg:#f5f6f7;--surface:#fff;--ink:#111b1f;--muted:#66757b;--faint:#eef0f2;--line:#e3e7ea;--accent:#ffcc33;
--accent-ink:#2b2100;--brand:#0d2a33;--land:#f6f8f6;--water:#e4eff3;--route:#111b1f;
--shadow:0 1px 2px rgba(16,24,28,.06),0 4px 16px rgba(16,24,28,.06);color-scheme:light}
@media (prefers-color-scheme:dark){:root{--bg:#0c1214;--surface:#151d20;--ink:#e9eef0;--muted:#93a3a9;--faint:#1f2a2e;
--line:#26333a;--brand:#e9eef0;--land:#11191c;--water:#16313b;--route:#e9eef0;
--shadow:0 1px 2px rgba(0,0,0,.3),0 4px 16px rgba(0,0,0,.25);color-scheme:dark}}
*{box-sizing:border-box}
html,body{margin:0}
body{background:var(--bg);color:var(--ink);font:15px/1.5 Inter,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit}
.wrap{max-width:640px;margin:0 auto;padding:0 16px 40px}
header{display:flex;align-items:center;gap:10px;padding:14px 0}
header a{display:flex;align-items:center;gap:9px;text-decoration:none;font-weight:800;font-size:17px;letter-spacing:-.01em}
header img{width:30px;height:30px;border-radius:8px}
.hero{margin:0 0 14px;border-radius:18px;overflow:hidden;background:var(--faint);box-shadow:var(--shadow)}
.hero img{display:block;width:100%;height:auto;aspect-ratio:16/9;object-fit:cover;background:var(--faint)}
.hero figcaption{font-size:11.5px;color:var(--muted);padding:6px 12px 8px;background:var(--surface)}
.kicker{display:flex;flex-wrap:wrap;gap:6px;margin:0 0 8px}
.chip{display:inline-block;font-size:12.5px;font-weight:600;padding:3px 10px;border-radius:999px;background:var(--faint);color:var(--ink)}
.chip.line{font-weight:800}
h1{font-size:27px;line-height:1.15;letter-spacing:-.02em;margin:0 0 6px;text-wrap:balance}
h2{font-size:18px;margin:26px 0 10px;letter-spacing:-.01em}
.meta{color:var(--muted);margin:0 0 12px}
.pitch{margin:0 0 16px;font-size:16px}
.cta{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;padding:15px 18px;border-radius:999px;
background:var(--accent);color:var(--accent-ink);font-weight:800;font-size:17px;text-decoration:none;box-shadow:var(--shadow)}
.cta:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.map{display:block;width:100%;height:auto;margin:0 0 4px}
.map .bg{fill:var(--land);stroke:var(--line)}
.map .halo{fill:none;stroke:var(--accent);stroke-width:9;stroke-linejoin:round;stroke-linecap:round;opacity:.55}
.map .rt{fill:none;stroke:var(--route);stroke-width:3.5;stroke-linejoin:round;stroke-linecap:round}
.map .dot{fill:var(--surface);stroke:var(--route);stroke-width:2.5}
.map .end{fill:var(--accent);stroke:var(--route);stroke-width:3}
.cap{font-size:13px;color:var(--muted);margin:0 0 4px}
ol.stops{list-style:none;margin:0;padding:0;counter-reset:s}
ol.stops li{counter-increment:s;position:relative;padding:10px 12px 10px 48px;margin:0 0 8px;background:var(--surface);border-radius:14px;box-shadow:var(--shadow)}
ol.stops li::before{content:counter(s);position:absolute;left:12px;top:11px;width:26px;height:26px;border-radius:50%;
display:grid;place-items:center;font-size:12.5px;font-weight:800;background:var(--brand);color:var(--bg)}
ol.stops b{display:block;font-size:15px}
ol.stops p{margin:2px 0 0;color:var(--muted);font-size:14px}
.en{margin:26px 0 0;padding:12px 14px;border-radius:14px;background:var(--faint);font-size:14px}
.en a{font-weight:700}
footer{margin-top:28px;font-size:12.5px;color:var(--muted)}
.bottom{margin-top:22px}
@media (min-width:700px){h1{font-size:34px}}
"""


def page(entry, tour, primary_id, generated):
    tid = entry["id"]
    stops = tour.get("stops") or []
    guided = [s for s in stops if s.get("story")]
    title, title_en, kind, kind_en = names(entry)
    city = " – ".join(entry["cities"]) if entry.get("cities") else entry.get("city", "")
    city_en = " – ".join(CITY_EN.get(c, c) for c in entry.get("cities") or [entry.get("city", "")])
    mode = entry["mode"]
    url = "%s/t/%s" % (BASE, tid)
    canonical = "%s/t/%s" % (BASE, primary_id)
    app_url = "/#" + tid

    if mode == "walk" and entry.get("km"):
        km, minutes = float(entry["km"]), int(entry.get("minutes") or 0)
    else:
        route = tour.get("route") or [[s["lat"], s["lon"]] for s in stops]
        km = sum(haversine(route[i - 1], route[i]) for i in range(1, len(route)))
        v = (tour.get("speedKmh") or (4.5 if mode == "walk" else 20)) / 60.0
        minutes = round(km / v + max(len(stops) - 1, 0) * (tour.get("dwellSec") or 0) / 60.0)
    km = round(km, 1) if km < 100 else round(km)
    dur = ("%d h %d min" % divmod(minutes, 60)).replace(" 0 min", "") if minutes >= 60 else "%d min" % minutes

    frm, to = entry.get("from") or (stops[0]["name"] if stops else ""), entry.get("to") or (stops[-1]["name"] if stops else "")
    route_sv = ("runda från och till %s" % frm) if frm == to else ("från %s till %s" % (frm, to))
    pitch = entry.get("pitch") or tour.get("pitch")
    desc = clip_sentence(pitch, 155) if pitch else None
    if not pitch:
        mid = [s["name"] for s in guided[1:-1] if s["name"] not in (frm, to)]
        pick = [mid[int(i * len(mid) / 3)] for i in range(3)] if len(mid) >= 3 else mid
        veh = "flygbussen" if mode == "flyg" else "tåget" if mode == "train" else "%s %s" % ((entry.get("vehicleLong") or kind.lower()), entry.get("line", ""))
        for n in range(len(pick), -1, -1):
            about = (", bland annat om %s" % (", ".join(pick[:n - 1]) + " och " + pick[n - 1] if n > 1 else pick[0])) if n else ""
            pitch = "Guidad tur med %s %s%s. %d berättelser längs vägen%s." % (veh.strip(), route_sv, "" if entry.get("cities") else " i " + city, len(guided), about)
            if len(pitch) <= 155 or n == 0:
                break
        desc = clip(pitch, 155)
        if n < len(pick):   # sidans ingress får gärna nämna alla tre
            about = ", bland annat om %s" % (", ".join(pick[:-1]) + " och " + pick[-1] if len(pick) > 1 else pick[0])
            pitch = "Guidad tur med %s %s%s. %d berättelser längs vägen%s." % (veh.strip(), route_sv, "" if entry.get("cities") else " i " + city, len(guided), about)

    img = pick_image(entry, tour, guided)
    has_en = sum(1 for s in guided if s.get("story_en")) >= max(1, len(guided) // 2)

    line_chip = ""
    if mode not in ("walk",) and entry.get("line") and entry["line"] != "🚆":
        bg, fg = (entry.get("color") or ["#0d2a33", "#ffffff"])[:2]
        if not re.fullmatch(r"#[0-9a-fA-F]{3,8}", bg or ""): bg = "#0d2a33"
        if not re.fullmatch(r"#[0-9a-fA-F]{3,8}", fg or ""): fg = "#ffffff"
        line_chip = '<span class="chip line" style="background:%s;color:%s;box-shadow:inset 0 0 0 1px rgba(127,127,127,.35)">%s</span>' % (bg, fg, esc(entry["line"]))

    ld = {
        "@context": "https://schema.org", "@type": "TouristTrip", "name": title, "description": desc, "url": url,
        "inLanguage": "sv", "touristType": kind,
        "provider": {"@type": "Organization", "name": "Hoppa på", "url": BASE + "/"},
        "itinerary": {"@type": "ItemList", "numberOfItems": len(guided), "itemListElement": [
            {"@type": "ListItem", "position": i + 1, "item": {"@type": "Place", "name": s["name"],
             "geo": {"@type": "GeoCoordinates", "latitude": s["lat"], "longitude": s["lon"]}}} for i, s in enumerate(guided)]},
    }
    if img: ld["image"] = img["src"]
    ld_txt = json.dumps(ld, ensure_ascii=False, separators=(",", ":")).replace("<", "\\u003c").replace(">", "\\u003e").replace("&", "\\u0026")

    full_title = "%s – guidad %s i %s | Hoppa på" % (title, "promenad" if mode == "walk" else "tur", city)
    h = []
    h.append('<!doctype html>\n<html lang="sv">\n<head>\n<meta charset="utf-8">\n'
             '<meta name="viewport" content="width=device-width,initial-scale=1">\n')
    h.append("<title>%s</title>\n" % esc(full_title))
    h.append('<meta name="description" content="%s">\n' % esc(desc))
    h.append('<link rel="canonical" href="%s">\n' % esc(canonical))
    h.append('<meta name="theme-color" content="#0d2a33">\n<link rel="icon" href="/icons/icon-192.png">\n'
             '<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">\n')
    og = [("og:type", "website"), ("og:site_name", "Hoppa på"), ("og:locale", "sv_SE"), ("og:title", title),
          ("og:description", desc), ("og:url", url)]
    if img:
        og += [("og:image", img["src"]), ("og:image:alt", img.get("title") or title)]
    h += ['<meta property="%s" content="%s">\n' % (k, esc(v)) for k, v in og]
    tw = [("twitter:card", "summary_large_image" if img else "summary"), ("twitter:title", title), ("twitter:description", desc)]
    if img: tw.append(("twitter:image", img["src"]))
    h += ['<meta name="%s" content="%s">\n' % (k, esc(v)) for k, v in tw]
    h.append('<script type="application/ld+json">%s</script>\n' % ld_txt)
    h.append("<style>%s</style>\n</head>\n<body>\n<div class=\"wrap\">\n" % re.sub(r"\n", "", CSS))
    h.append('<header><a href="/"><img src="/icons/icon-192.png" alt="" width="30" height="30">Hoppa på</a></header>\n<main>\n')
    if img:
        h.append('<figure class="hero"><img src="%s" alt="%s" width="1280" height="720" decoding="async">' % (esc(img["src"]), esc(img.get("title") or title)))
        credit = " · ".join(x for x in (img.get("title"), ("Foto: " + img["credit"]) if img.get("credit") else "", img.get("license")) if x)
        if img.get("page"):
            h.append('<figcaption><a href="%s" rel="noopener">%s</a></figcaption>' % (esc(img["page"]), esc(credit or "Bildkälla")))
        elif credit:
            h.append("<figcaption>%s</figcaption>" % esc(credit))
        h.append("</figure>\n")
    h.append('<div class="kicker">%s<span class="chip">%s</span><span class="chip">%s</span></div>\n' % (line_chip, esc(kind), esc(city)))
    h.append("<h1>%s</h1>\n" % esc(title))
    h.append('<p class="meta">%s</p>\n' % esc("%s · %s km · ca %s · %d berättelser" % (route_sv[0].upper() + route_sv[1:], num_sv(km), dur, len(guided))))
    h.append('<p class="pitch">%s</p>\n' % esc(pitch))
    h.append('<a class="cta" href="%s">Starta turen i Hoppa på ›</a>\n' % esc(app_url))
    h.append("<h2>Sträckan</h2>\n%s\n" % mini_map(tour, guided, title))
    h.append('<p class="cap">%s · %s km</p>\n' % (esc(route_sv[0].upper() + route_sv[1:]), num_sv(km)))
    h.append("<h2>%s</h2>\n<ol class=\"stops\">\n" % ("Punkter på promenaden" if mode == "walk" else "Guidade hållplatser"))
    for s in guided:
        h.append("<li><b>%s</b><p>%s</p></li>\n" % (esc(s["name"]), esc(first_sentence(s.get("story")))))
    h.append("</ol>\n")
    h.append('<div class="bottom"><a class="cta" href="%s">Starta turen i Hoppa på ›</a></div>\n' % esc(app_url))
    en_note = "" if has_en else " (stories in Swedish only)"
    h.append('<p class="en" lang="en"><b>In English:</b> %s – a guided %s in %s, %s km, about %s, %d stories%s. '
             '<a href="%s">Open the tour in Hoppa på</a>. The app follows your phone&#39;s language.</p>\n'
             % (esc(title_en), "walk" if mode == "walk" else "tour", esc(city_en), esc(str(km)), esc(dur), len(guided), en_note, esc(app_url)))
    h.append("</main>\n<footer><p>Hoppa på är en gratis guide för vanlig kollektivtrafik i Göteborg och Stockholm: kliv på, "
             'lyssna och kliv av där du vill. <a href="/">Alla turer</a></p>')
    # inget datum här: då skulle alla sidor ändras (och checkas in) varje natt
    h.append("<p>Karta och hållplatser: © OpenStreetMaps bidragsgivare (ODbL) och trafikbolagens öppna data.</p></footer>\n")
    h.append("</div>\n</body>\n</html>\n")
    return "".join(h)


def main():
    idx = json.load(open(os.path.join(DATA, "index.json"), encoding="utf8"))
    generated = idx.get("generated") or ""
    entries = [e for e in idx["tours"] if not e.get("round")]
    primary = {}
    for e in entries:
        primary.setdefault(e.get("group") or e["id"], e["id"])
    os.makedirs(OUT, exist_ok=True)
    written, total, skipped = set(), 0, []
    for e in entries:
        p = os.path.join(DATA, "tours", e["id"] + ".json")
        if not re.fullmatch(r"[a-z0-9][a-z0-9-]*", e["id"]) or not os.path.exists(p):
            skipped.append(e["id"]); continue
        tour = json.load(open(p, encoding="utf8"))
        if not any(s.get("story") for s in tour.get("stops") or []):
            skipped.append(e["id"]); continue
        doc = page(e, tour, primary[e.get("group") or e["id"]], generated)
        fn = os.path.join(OUT, e["id"] + ".html")
        old = open(fn, encoding="utf8").read() if os.path.exists(fn) else None
        if old != doc:
            with open(fn, "w", encoding="utf8") as f:
                f.write(doc)
        written.add(e["id"] + ".html")
        total += len(doc.encode("utf8"))
    for fn in os.listdir(OUT):          # turer som försvunnit
        if fn.endswith(".html") and fn not in written:
            os.remove(os.path.join(OUT, fn))

    day = generated[:10]
    urls = [(BASE + "/", "daily", "1.0")]
    urls += [("%s/t/%s" % (BASE, pid), "weekly", "0.8") for pid in primary.values() if pid + ".html" in written]
    sm = ['<?xml version="1.0" encoding="UTF-8"?>', '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">']
    for u, freq, prio in urls:
        sm.append("  <url><loc>%s</loc>%s<changefreq>%s</changefreq><priority>%s</priority></url>"
                  % (html.escape(u), "<lastmod>%s</lastmod>" % day if day else "", freq, prio))
    sm.append("</urlset>\n")
    with open(os.path.join(PUBLIC, "sitemap.xml"), "w", encoding="utf8") as f:
        f.write("\n".join(sm))
    with open(os.path.join(PUBLIC, "robots.txt"), "w", encoding="utf8") as f:
        f.write("User-agent: *\nAllow: /\n\nSitemap: %s/sitemap.xml\n" % BASE)
    print("share_build: %d sidor i public/t (%.1f MB), %d adresser i sitemap.xml%s"
          % (len(written), total / 1e6, len(urls), (", hoppade över: " + ", ".join(skipped)) if skipped else ""))


if __name__ == "__main__":
    main()
