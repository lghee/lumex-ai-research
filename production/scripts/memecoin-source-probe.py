import urllib.request, json
with urllib.request.urlopen("https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/memecoin-radar", timeout=20) as r:
    d = json.load(r)
print("SNAPSHOT_BEGIN"); print(json.dumps(d, separators=(",", ":"))); print("SNAPSHOT_END")
