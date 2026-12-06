import urllib.request, json
H = {"User-Agent": "WordPress/6.8; https://lumexbot.com"}
with urllib.request.urlopen(urllib.request.Request("https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/github-binance-health", headers=H), timeout=20) as r:
    d = json.load(r)
print("GHB", json.dumps(d.get("dispatch") or {k: d[k] for k in list(d)[:12]})[:600])
