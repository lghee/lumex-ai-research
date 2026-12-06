#!/usr/bin/env python3
"""One-off probe (round 2): exact shapes, spaced to respect free rate limits."""
import json, urllib.request, urllib.error, time, base64, struct
UA = {"User-Agent": "LUMEX public-data-research/1.0", "Accept": "application/json"}
def get(u, body=None):
    req = urllib.request.Request(u, data=body, method="POST" if body else "GET", headers={**UA, **({"Content-Type": "application/json"} if body else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return r.status, json.loads(r.read(3_000_000))
    except urllib.error.HTTPError as e: return e.code, e.read(300)
    except Exception as e: return "ERR " + type(e).__name__, None
def p(name, s, x, n=2200):
    print(f"\n=== {name} {s}"); print(json.dumps(x, ensure_ascii=False)[:n] if not isinstance(x, bytes) else x)
G = "https://api.geckoterminal.com/api/v2/networks/solana"
s, sw = get(G + "/dexes/pumpswap/pools?sort=h24_volume_usd_desc&page=1&include=base_token"); p("gt pumpswap pool[0]", s, sw["data"][0] if s == 200 else sw)
if s == 200:
    print("INCLUDED[0]", json.dumps((sw.get("included") or [None])[0])[:700])
    print("POOLS", [(d["attributes"]["name"], round(float(d["attributes"]["volume_usd"]["h24"] or 0))) for d in sw["data"][:20]])
time.sleep(4)
s, pf = get(G + "/dexes/pump-fun/pools?sort=h24_volume_usd_desc&page=1"); p("gt pump-fun pool[0]", s, pf["data"][0] if s == 200 else pf)
if s == 200: print("PF POOLS", [(d["attributes"]["name"], d["attributes"]["address"], round(float(d["attributes"]["volume_usd"]["h24"] or 0)), d["attributes"].get("market_cap_usd"), d["attributes"]["fdv_usd"]) for d in pf["data"][:8]])
time.sleep(4)
if s == 200:
    # several pools to see trade sizes
    for d in pf["data"][:1] + (sw["data"][2:3] if isinstance(sw, dict) else []):
        a = d["attributes"]["address"]
        st, tr = get(G + f"/pools/{a}/trades"); 
        if st == 200:
            print(f"\n=== trades {d['attributes']['name']} n={len(tr['data'])}")
            print(json.dumps(tr["data"][0])[:1200])
            vols = sorted((float(t["attributes"]["volume_in_usd"]) for t in tr["data"]), reverse=True)[:8]; print("TOP_USD", [round(v) for v in vols])
            ts = [t["attributes"]["block_timestamp"] for t in tr["data"]]; print("SPAN", ts[-1], ts[0])
        else: p("trades err", st, tr)
        time.sleep(4)
    st, tr = get(G + f"/pools/{sw['data'][2]['attributes']['address']}/trades?trade_volume_in_usd_greater_than=1000"); print("FILTERED n", st, len(tr["data"]) if st == 200 else tr)
    time.sleep(3)
    # bonding curve account decode
    addrs = [d["attributes"]["address"] for d in pf["data"][:5]]
    st, acc = get("https://api.mainnet-beta.solana.com", json.dumps({"jsonrpc": "2.0", "id": 1, "method": "getMultipleAccounts", "params": [addrs, {"encoding": "base64"}]}).encode())
    for a, v in zip(addrs, (acc or {}).get("result", {}).get("value", [])):
        if not v: print("ACC none", a); continue
        raw = base64.b64decode(v["data"][0]); print("ACC", a, v["owner"], len(raw))
        vt, vs, rt, rs, sup = struct.unpack_from("<QQQQQ", raw, 8); done = raw[48]
        print("  vtok", vt, "vsol", vs, "rtok", rt, "rsol", rs, "supply", sup, "complete", done, "progress%", round((1 - rt / 793_100_000_000_000) * 100, 2))
P = "https://api.dexpaprika.com"
s, x = get(P + "/networks/solana/pools/search?dex=pumpswap&limit=3&order_by=volume_usd&sort=desc"); p("dp search", s, x, 1500)
