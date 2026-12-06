import urllib.request, json, time
with urllib.request.urlopen(urllib.request.Request("https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/memecoin-radar", headers={"User-Agent": "WordPress/6.8; https://lumexbot.com"}), timeout=20) as r:
    d = json.load(r)
print("CHECK", json.dumps({"checked_utc": time.strftime("%H:%M:%S", time.gmtime(d["checked_ms"] / 1000)), "age_min": round((time.time() * 1000 - d["checked_ms"]) / 60000, 1),
  "stale": d["stale"], "sources": d.get("sources"), "graduated": len(d["graduated"]), "bonding": len(d["bonding"]), "stats": d["stats"], "removed": d.get("scripted_removed_24h")}))
