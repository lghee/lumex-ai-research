import urllib.request, urllib.error, json
B = "https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/"
for ua in ("Python-urllib/3.14", "WordPress/6.8; https://lumexbot.com"):
    for p in ("hyperliquid-whales-health", "memecoin-radar"):
        try:
            with urllib.request.urlopen(urllib.request.Request(B + p, headers={"User-Agent": ua, "Accept": "application/json"}), timeout=20) as r:
                raw = r.read(); print("STATUS", ua[:10], p, r.status, len(raw))
                if p == "memecoin-radar": print("SNAPSHOT_BEGIN"); print(raw.decode()); print("SNAPSHOT_END")
        except urllib.error.HTTPError as e: print("STATUS", ua[:10], p, e.code, e.read(200))
