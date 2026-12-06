#!/usr/bin/env python3
"""One-off probe (round 3): DexPaprika launchpad filters + transactions, GeckoTerminal freshness."""
import json, urllib.request, urllib.error, time
UA = {"User-Agent": "LUMEX public-data-research/1.0", "Accept": "application/json"}
def get(u):
    try:
        with urllib.request.urlopen(urllib.request.Request(u, headers=UA), timeout=20) as r: return r.status, json.loads(r.read(3_000_000))
    except urllib.error.HTTPError as e: return e.code, e.read(600)
def p(n, s, x, k=1800): print(f"\n=== {n} {s}"); print(json.dumps(x, ensure_ascii=False)[:k] if not isinstance(x, bytes) else x)
P = "https://api.dexpaprika.com/networks/solana"
s, x = get(P + "/pools/search?limit=1"); p("dp search plain", s, x, 600)
if isinstance(x, bytes): pass
s, x = get(P + "/pools/search?launchpad=pump.fun&launchpad_status=active&launchpad_progress_min=70&limit=10"); p("dp near-grad", s, x, 2500)
if s != 200:
    for lp in ("pumpfun", "pump_fun", "pump-fun"):
        time.sleep(7); s, x = get(P + f"/pools/search?launchpad={lp}&launchpad_status=active&launchpad_progress_min=70&limit=10"); p("dp near-grad " + lp, s, x, 2500)
        if s == 200: break
time.sleep(7)
s, y = get(P + "/pools/search?dex_name=pumpswap&limit=5&detailed=true"); p("dp pumpswap", s, y, 2500)
pid = None
try: pid = (y.get("pools") or y.get("data") or y.get("results"))[0]["id"]
except Exception: pass
time.sleep(7)
if pid:
    s, t = get(P + f"/pools/{pid}/transactions?limit=5"); p("dp tx", s, t, 2500)
