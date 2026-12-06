import urllib.request, json, time
H = {"User-Agent": "WordPress/6.8; https://lumexbot.com"}
B = "https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/"
for p in ("memecoin-radar-health", "memecoin-radar"):
    with urllib.request.urlopen(urllib.request.Request(B + p, headers=H), timeout=20) as r:
        d = json.load(r)
    if p.endswith("health"): print("HEALTH", json.dumps(d))
    else: print("CHECK", json.dumps({"checked_utc": time.strftime("%H:%M:%S", time.gmtime(d["checked_ms"] / 1000)), "stale": d["stale"], "sources": d.get("sources"), "g": len(d["graduated"]), "b": len(d["bonding"]), "stats": d["stats"]}))
