#!/usr/bin/env python3
"""LUMEX 밈코인 고래 레이더 sidecar (read-only).

Reads GeckoTerminal's public on-chain API (PumpSwap and Pump.fun bonding-curve pools, US$1,000+ trades)
and Solana RPC bonding-curve accounts (graduation progress), then sends one signed (GitHub OIDC) payload
to the LUMEX Worker. No keys, no wallets, no orders. Rate limits are respected by spacing calls.
"""
from __future__ import annotations

import base64
import datetime as dt
import json
import os
import re
import struct
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter
from typing import Any

GT = "https://api.geckoterminal.com/api/v2/networks/solana"
RPC = "https://api.mainnet-beta.solana.com"
INGEST = "https://lumex-ai-research2.kpiplus195.workers.dev/market-hub/v1/memecoin-radar-ingest"
AUDIENCE = "lumex-memecoin-radar-v1"
PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P"
INITIAL_REAL_TOKEN = 793_100_000_000_000  # Pump.fun bonding curve: tokens sold before graduation (6 decimals)
QUOTES = {"So11111111111111111111111111111111111111112": "SOL", "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": "USDC"}
B58 = re.compile(r"^[1-9A-HJ-NP-Za-km-z]{32,44}$")
MIN_TRADE_USD = 1000
UA = {"User-Agent": "LUMEX public-data-research/1.0 (+https://github.com/lghee/lumex-ai-research)", "Accept": "application/json"}
GAP = 2.6  # seconds between GeckoTerminal calls (free public API)
_last_call = [0.0]
STATUS = {"geckoterminal": "ok", "solana_rpc": "ok"}


def gt(path: str) -> dict | None:
    for attempt in range(3):
        wait = _last_call[0] + GAP - time.time()
        if wait > 0:
            time.sleep(wait)
        _last_call[0] = time.time()
        try:
            with urllib.request.urlopen(urllib.request.Request(GT + path, headers=UA), timeout=20) as r:
                return json.loads(r.read(4_000_000))
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(9 * (attempt + 1))
                continue
            print("MEMECOIN_GT_UNAVAILABLE " + json.dumps({"path": path.split("?")[0][-40:], "code": e.code}))
        except Exception as e:  # noqa: BLE001
            print("MEMECOIN_GT_UNAVAILABLE " + json.dumps({"path": path.split("?")[0][-40:], "reason": type(e).__name__}))
        STATUS["geckoterminal"] = "partial"
        return None
    return None


def f(v: Any) -> float | None:
    try:
        n = float(v)
    except (TypeError, ValueError):
        return None
    return n if n == n and abs(n) != float("inf") else None


def ms(iso: Any) -> int | None:
    try:
        return int(dt.datetime.fromisoformat(str(iso).replace("Z", "+00:00")).timestamp() * 1000)
    except ValueError:
        return None


def pool_rows(body: dict | None, dexes: set[str]) -> list[dict]:
    if not body:
        return []
    tokens = {t["id"]: t.get("attributes", {}) for t in body.get("included", []) if t.get("type") == "token"}
    out = []
    for d in body.get("data", []):
        rel = d.get("relationships", {})
        dex = (rel.get("dex", {}).get("data") or {}).get("id")
        if dex not in dexes:
            continue
        a = d.get("attributes", {})
        base_id = (rel.get("base_token", {}).get("data") or {}).get("id", "")
        quote_id = (rel.get("quote_token", {}).get("data") or {}).get("id", "")
        mint = base_id.removeprefix("solana_")
        tok = tokens.get(base_id, {})
        tx = (a.get("transactions") or {}).get("h24") or {}
        vol = a.get("volume_usd") or {}
        chg = a.get("price_change_percentage") or {}
        row = dict(pool=a.get("address"), mint=mint, dex=dex, symbol=tok.get("symbol") or (a.get("name") or "").split(" / ")[0],
                   name=tok.get("name") or "", quote=QUOTES.get(quote_id.removeprefix("solana_"), "기타"),
                   price_usd=f(a.get("base_token_price_usd")), fdv_usd=f(a.get("fdv_usd")), reserve_usd=f(a.get("reserve_in_usd")),
                   vol_h1=f(vol.get("h1")), vol_h6=f(vol.get("h6")), vol_h24=f(vol.get("h24")),
                   chg_h1=f(chg.get("h1")), chg_h24=f(chg.get("h24")),
                   buys_h24=tx.get("buys"), sells_h24=tx.get("sells"), buyers_h24=tx.get("buyers"), sellers_h24=tx.get("sellers"),
                   created_ms=ms(a.get("pool_created_at")))
        if B58.match(str(row["pool"])) and B58.match(mint) and row["vol_h24"] is not None and row["price_usd"] is not None:
            out.append(row)
    return out


def looks_alive(r: dict, bonding: bool) -> bool:
    """Drop dead or wash-traded pools: no recent volume, no liquidity, or almost nobody selling."""
    if (r["vol_h6"] or 0) < 300:
        return False
    sellers, buyers = r["sellers_h24"] or 0, r["buyers_h24"] or 0
    if sellers < 10 or buyers > 15 * sellers:
        return False
    return bonding or (r["reserve_usd"] or 0) >= 20_000


def bonding_progress(rows: list[dict]) -> None:
    """Graduation progress straight from each bonding-curve account (owner must be the Pump program)."""
    if not rows:
        return
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": "getMultipleAccounts",
                       "params": [[r["pool"] for r in rows], {"encoding": "base64"}]}).encode()
    try:
        req = urllib.request.Request(RPC, body, method="POST", headers={**UA, "Content-Type": "application/json"})
        with urllib.request.urlopen(req, timeout=20) as resp:
            values = json.loads(resp.read(2_000_000))["result"]["value"]
    except Exception as e:  # noqa: BLE001
        STATUS["solana_rpc"] = "partial"
        print("MEMECOIN_RPC_UNAVAILABLE " + json.dumps({"reason": type(e).__name__}))
        return
    for r, v in zip(rows, values):
        r["progress"], r["complete"] = None, None
        if not v or v.get("owner") != PUMP_PROGRAM:
            continue
        raw = base64.b64decode(v["data"][0])
        if len(raw) < 49:
            continue
        real_token = struct.unpack_from("<Q", raw, 24)[0]
        r["complete"] = bool(raw[48])
        r["progress"] = max(0.0, min(100.0, (1 - real_token / INITIAL_REAL_TOKEN) * 100))


def trades_for(pool: dict, now_ms: int) -> list[dict]:
    body = gt(f"/pools/{pool['pool']}/trades?trade_volume_in_usd_greater_than={MIN_TRADE_USD}")
    if not body:
        return []
    rows = []
    for t in body.get("data", []):
        a = t.get("attributes", {})
        usd, ts = f(a.get("volume_in_usd")), ms(a.get("block_timestamp"))
        if a.get("is_anomalous") or usd is None or usd < MIN_TRADE_USD or ts is None or now_ms - ts > 24 * 3600_000:
            continue
        if a.get("kind") not in ("buy", "sell") or not B58.match(str(a.get("tx_from_address"))):
            continue
        rows.append(dict(tx=a.get("tx_hash"), wallet=a["tx_from_address"], pool=pool["pool"], mint=pool["mint"],
                         symbol=pool["symbol"], dex=pool["dex"], side=a["kind"], usd=round(usd, 2), ts_ms=ts))
    return drop_bots(rows)


def drop_bots(rows: list[dict]) -> list[dict]:
    """Scripted volume, not whales: sizes seen 4+ times, wallets with 8+ trades, and 4+ same-side trades from
    3+ wallets within 0.6% of one size (bot farms). The Worker applies the same cluster rule to the 24h set."""
    sizes = Counter(round(r["usd"]) for r in rows)
    wallets = Counter(r["wallet"] for r in rows)
    farm = set()
    for side in ("buy", "sell"):
        g = sorted((r for r in rows if r["side"] == side), key=lambda r: r["usd"])
        j = 0
        for i in range(len(g)):
            while g[i]["usd"] > g[j]["usd"] * 1.006:
                j += 1
            win = g[j:i + 1]
            if len(win) >= 4 and len({r["wallet"] for r in win}) >= 3:
                farm.update(id(r) for r in win)
    return [r for r in rows if sizes[round(r["usd"])] < 4 and wallets[r["wallet"]] < 8 and id(r) not in farm]


def collect(now_ms: int) -> dict:
    trending = gt("/trending_pools?duration=1h&page=1&include=base_token")
    swap = pool_rows(gt("/dexes/pumpswap/pools?sort=h24_volume_usd_desc&page=1&include=base_token"), {"pumpswap"})
    swap += pool_rows(trending, {"pumpswap"})
    curve = pool_rows(gt("/dexes/pump-fun/pools?sort=h24_volume_usd_desc&page=1&include=base_token"), {"pump-fun"})
    curve += pool_rows(gt("/dexes/pump-fun/pools?sort=h24_volume_usd_desc&page=2&include=base_token"), {"pump-fun"})
    curve += pool_rows(trending, {"pump-fun"})

    def uniq(rows):
        seen, out = set(), []
        for r in rows:
            if r["pool"] not in seen:
                seen.add(r["pool"]); out.append(r)
        return out

    graduated = sorted([r for r in uniq(swap) if looks_alive(r, False)], key=lambda r: -(r["vol_h24"] or 0))[:20]
    curve = [r for r in uniq(curve) if looks_alive(r, True)][:60]
    bonding_progress(curve)
    bonding = sorted([r for r in curve if r.get("complete") is False and r.get("progress") is not None],
                     key=lambda r: -r["progress"])[:20]
    # Large trades from the busiest live pools (graduated and on the curve), one call each.
    busiest = sorted(graduated[:12] + bonding[:10], key=lambda r: -((r["vol_h1"] or 0) * 6 + (r["vol_h6"] or 0)))[:8]
    trades = []
    for p in busiest:
        trades += trades_for(p, now_ms)
    trades = sorted({t["tx"] + t["wallet"] + t["side"]: t for t in trades}.values(), key=lambda t: -t["ts_ms"])[:220]
    keep = ("pool", "mint", "symbol", "name", "quote", "price_usd", "fdv_usd", "reserve_usd", "vol_h1", "vol_h24",
            "chg_h1", "chg_h24", "buys_h24", "sells_h24", "buyers_h24", "sellers_h24", "created_ms")
    return {
        "schema": "lumex_memecoin_radar_oidc_v1", "run_id": os.environ.get("GITHUB_RUN_ID", "0"), "checked_ms": now_ms,
        "graduated": [{k: r[k] for k in keep} for r in graduated],
        "bonding": [{**{k: r[k] for k in keep}, "progress": round(r["progress"], 2), "complete": False} for r in bonding],
        "trades": trades, "sources": dict(STATUS),
    }


def github_oidc() -> str:
    base = os.environ["ACTIONS_ID_TOKEN_REQUEST_URL"]
    secret = os.environ["ACTIONS_ID_TOKEN_REQUEST_TOKEN"]
    url = base + ("&" if "?" in base else "?") + urllib.parse.urlencode({"audience": AUDIENCE})
    req = urllib.request.Request(url, headers={"Authorization": "Bearer " + secret})
    with urllib.request.urlopen(req, timeout=15) as r:
        return json.load(r)["value"]


def main() -> None:
    now_ms = int(time.time() * 1000)
    payload = collect(now_ms)
    raw = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode()
    if len(raw) > 150_000:
        raise ValueError("payload_oversized")
    if not payload["graduated"] and not payload["bonding"]:
        raise RuntimeError("MEMECOIN_NO_POOLS")
    token = github_oidc()
    result = None
    for attempt in range(3):
        try:
            req = urllib.request.Request(INGEST, raw, method="POST", headers={
                "Authorization": "Bearer " + token, "Content-Type": "application/json", "Accept": "application/json",
                "User-Agent": "LUMEX-Memecoin-Radar-OIDC/1.0"})
            with urllib.request.urlopen(req, timeout=25) as r:
                result = json.load(r)
            if result.get("ok") is not True:
                raise ValueError("not_acknowledged")
            break
        except urllib.error.HTTPError as e:
            reason = "edge_or_unclassified"
            try:
                name = str(json.loads(e.read(2048)).get("error", ""))
                if re.fullmatch(r"[a-zA-Z0-9_-]{1,80}", name):
                    reason = name
            except (ValueError, TypeError):
                pass
            if e.code in (400, 401, 403, 413):
                raise RuntimeError(f"MEMECOIN_OIDC_REJECT_{e.code}_{reason}") from None
            if attempt == 2:
                raise RuntimeError(f"MEMECOIN_OIDC_HTTP_{e.code}") from None
        except Exception as e:  # noqa: BLE001
            if attempt == 2:
                raise RuntimeError("MEMECOIN_OIDC_UNAVAILABLE") from e
        time.sleep(4 * (attempt + 1))
    print("LUMEX_MEMECOIN_RADAR_PROOF " + json.dumps({
        "run_id": payload["run_id"], "graduated": len(payload["graduated"]), "bonding": len(payload["bonding"]),
        "trades_sent": len(payload["trades"]), "worker": {k: (result or {}).get(k) for k in ("received", "kept_24h")},
        "sources": payload["sources"], "no_orders": True}))


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001
        print("LUMEX_MEMECOIN_ERROR " + re.sub("[^a-zA-Z0-9_-]", "_", str(exc))[:90], file=sys.stderr)
        raise SystemExit(1)
