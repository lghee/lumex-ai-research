#!/usr/bin/env python3
"""One-off probe of public memecoin data endpoints. Prints status and a trimmed shape only."""
import json, urllib.request, urllib.error, time
UA = {"User-Agent": "LUMEX public-data-research/1.0", "Accept": "application/json"}
def get(u, method="GET", body=None):
    req = urllib.request.Request(u, data=body, method=method, headers={**UA, **({"Content-Type": "application/json"} if body else {})})
    t = time.time()
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            raw = r.read(3_000_000); return r.status, raw, round(time.time() - t, 2), dict(r.headers)
    except urllib.error.HTTPError as e:
        return e.code, e.read(300), round(time.time() - t, 2), dict(e.headers)
    except Exception as e:
        return "ERR " + type(e).__name__, b"", 0, {}
def trim(x, d=0):
    if d > 3: return "…"
    if isinstance(x, dict): return {k: trim(v, d + 1) for k, v in list(x.items())[:28]}
    if isinstance(x, list): return [trim(v, d + 1) for v in x[:2]] + ([f"…{len(x)} items"] if len(x) > 2 else [])
    if isinstance(x, str) and len(x) > 70: return x[:70] + "…"
    return x
def show(name, u, **kw):
    s, raw, dt, h = get(u, **kw)
    rl = {k: v for k, v in h.items() if "limit" in k.lower() or k.lower() in ("server", "cf-ray")}
    print(f"\n=== {name} {s} {dt}s {len(raw)}B {rl}")
    try: print(json.dumps(trim(json.loads(raw)), ensure_ascii=False)[:2600])
    except Exception: print(raw[:300])
    try: return json.loads(raw)
    except Exception: return None
G = "https://api.geckoterminal.com/api/v2"
d = show("gt dexes", G + "/networks/solana/dexes?page=1")
if d:
    ids = [x["id"] for x in d.get("data", [])]
    print("PUMP_DEX_IDS", [i for i in ids if "pump" in i])
    for p in (2, 3):
        dd = get(G + f"/networks/solana/dexes?page={p}")[1]
        try: print("PUMP_DEX_IDS p", p, [x["id"] for x in json.loads(dd)["data"] if "pump" in x["id"]])
        except Exception: pass
for dex in ("pumpswap", "pump-fun", "pump_fun", "pumpfun"):
    r = show(f"gt pools {dex}", G + f"/networks/solana/dexes/{dex}/pools?sort=h24_volume_usd_desc&page=1")
    if r and r.get("data"):
        pool = r["data"][0]["attributes"]["address"]
        show(f"gt trades {dex}", G + f"/networks/solana/pools/{pool}/trades?trade_volume_in_usd_greater_than=2000")
show("gt new_pools", G + "/networks/solana/new_pools?page=1")
P = "https://api.dexpaprika.com"
show("dp dexes", P + "/networks/solana/dexes?limit=50")
for dex in ("pumpswap", "pump-fun", "pumpfun"):
    r = show(f"dp pools {dex}", P + f"/networks/solana/dexes/{dex}/pools?limit=5&order_by=volume_usd&sort=desc")
    try:
        pid = r["pools"][0]["id"]; show(f"dp tx {dex}", P + f"/networks/solana/pools/{pid}/transactions?limit=5")
    except Exception: pass
for u in ("https://frontend-api-v3.pump.fun/coins?offset=0&limit=3&sort=market_cap&order=DESC&includeNsfw=false",
          "https://frontend-api-v3.pump.fun/coins/king-of-the-hill?includeNsfw=false",
          "https://frontend-api-v3.pump.fun/coins/currently-live?limit=3&offset=0&includeNsfw=false",
          "https://advanced-api-v2.pump.fun/coins/list?sortBy=creationTime&limit=3",
          "https://docs.pump.fun", "https://api.pump.fun/"):
    show("pump " + u.split("//")[1][:60], u)
show("solana rpc", "https://api.mainnet-beta.solana.com", method="POST", body=json.dumps({"jsonrpc":"2.0","id":1,"method":"getSlot"}).encode())
