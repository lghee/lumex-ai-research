import urllib.request, json
B = "https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/memecoin-radar"
with urllib.request.urlopen(urllib.request.Request(B, headers={"User-Agent": "WordPress/6.8; https://lumexbot.com"}), timeout=20) as r:
    raw = r.read().decode()
for i in range(0, len(raw), 8000): print("SNAPCHUNK " + raw[i:i + 8000])
# refresh 1796549023
