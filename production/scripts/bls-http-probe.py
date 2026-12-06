#!/usr/bin/env python3
"""One-off probe: which BLS feed URL / header combo answers from a GitHub runner. Prints status codes only."""
import urllib.request, urllib.error
URLS = ["https://www.bls.gov/feed/cpi.rss","https://www.bls.gov/feed/empsit.rss",
        "https://www.bls.gov/feed/bls_latest.rss","https://www.bls.gov/bls/feeds.htm",
        "https://www.bls.gov/news.release/cpi.toc.htm","https://api.bls.gov/publicAPI/v2/timeseries/data/CUUR0000SA0"]
UAS = {"current":"Mozilla/5.0 (compatible; LUMEX official-public-data-research/1.0)",
       "contact":"LUMEX-research/1.0 (+https://github.com/lghee/lumex-ai-research)",
       "browser":"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"}
for u in URLS:
    for k, ua in UAS.items():
        req = urllib.request.Request(u, headers={"User-Agent": ua, "Accept": "*/*", "Accept-Language": "en-US,en;q=0.8"})
        try:
            with urllib.request.urlopen(req, timeout=15) as r:
                body = r.read(400)
                print("PROBE", r.status, k, u, r.headers.get("Content-Type"), body[:80].replace(b"\n", b" "))
        except urllib.error.HTTPError as e:
            print("PROBE", e.code, k, u, e.headers.get("Server"), e.read(200)[:120].replace(b"\n", b" "))
        except Exception as e:
            print("PROBE ERR", type(e).__name__, k, u)
