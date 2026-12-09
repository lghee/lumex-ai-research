import urllib.request, json, time
H = {"User-Agent": "WordPress/6.8; https://lumexbot.com"}
B = "https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/"
for p in ("data-freshness", "hyperliquid-whales-health", "github-binance-health", "memecoin-radar-health", "binance-external-health"):
    try:
        with urllib.request.urlopen(urllib.request.Request(B + p, headers=H), timeout=20) as r: d = json.load(r)
        print("H", p, json.dumps(d)[:700])
    except Exception as e: print("H", p, "ERR", getattr(e, "code", type(e).__name__))
