import urllib.request, json, re, subprocess, tempfile, os
H = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"}
def get(u):
    with urllib.request.urlopen(urllib.request.Request(u, headers=H), timeout=25) as r: return r.read()
seen = {}
for page in ("https://lumexbot.com/", "https://lumexbot.com/news/", "https://lumexbot.com/liquidations/", "https://lumexbot.com/en/"):
    try: html = get(page).decode("utf-8", "replace")
    except Exception as e: print("PAGE", page, type(e).__name__); continue
    m = re.search(r'<script type="application/json" id="lx-ads-data">(.*?)</script>', html, re.S)
    slots = re.findall(r'data-lx-ad-slot="([^"]+)"', html)
    print("PAGE", page, "slots", slots, "has_data", bool(m))
    if not m: continue
    d = json.loads(m.group(1))
    print("CFG", json.dumps({k: d[k] for k in d if k != "ads"}, ensure_ascii=False)[:300])
    for a in d.get("ads", []):
        for k in ("pc", "m"):
            u = a.get(k)
            if not u or u in seen: continue
            try:
                b = get(u); import struct
                if b[:8] == b"\x89PNG\r\n\x1a\n": dim = "%d %d" % struct.unpack(">II", b[16:24])
                elif b[:4] == b"RIFF" and b[8:12] == b"WEBP": dim = "webp " + str(len(b))
                else:
                    i, dim = 2, "jpeg?"
                    while i < len(b) - 9:
                        if b[i] != 0xFF: break
                        mk, ln = b[i + 1], struct.unpack(">H", b[i + 2:i + 4])[0]
                        if mk in (0xC0, 0xC1, 0xC2): hh, ww = struct.unpack(">HH", b[i + 5:i + 9]); dim = "%d %d" % (ww, hh); break
                        i += 2 + ln
            except Exception as e: dim = type(e).__name__
            seen[u] = dim
            w, h = (dim.split() + ["0", "0"])[:2] if dim and dim[0].isdigit() else ("0", "0")
            print("AD", a.get("id"), k, a.get("slots"), dim, ("ratio %.2f" % (int(w) / int(h))) if int(h) else "", u.rsplit("/", 1)[-1][:50])
