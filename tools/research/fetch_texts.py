"""Engångsjobb: hämtar Wikipedia-text (explaintext) för titlarna i teaser_want.json, som underlag för handskrivna rubriker."""
import json, time, urllib.parse, urllib.request
UA = {"User-Agent": "hoppa-pa-research/1.2 (open source travel guide prototype)"}
out = {}
for t in json.load(open("tools/research/teaser_want.json")):
    u = "https://sv.wikipedia.org/w/api.php?" + urllib.parse.urlencode(dict(action="query", titles=t, prop="extracts", explaintext=1, exsectionformat="wiki", redirects=1, format="json", formatversion=2))
    for a in range(5):
        try:
            p = json.loads(urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=60).read())["query"]["pages"][0]; break
        except Exception as e:
            print(t, e, flush=True); time.sleep(10 * (a + 1)); p = {}
    out[t] = {"title": p.get("title", t), "text": p.get("extract", "")}
    time.sleep(0.5)
json.dump(out, open("teaser_texts.json", "w"), ensure_ascii=False)
print(len(out), sum(1 for v in out.values() if v["text"]))
