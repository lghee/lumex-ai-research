import base64, importlib.util, io, json, struct, unittest, pathlib
spec = importlib.util.spec_from_file_location("mr", pathlib.Path(__file__).parents[1] / "scripts" / "memecoin-radar-sidecar.py")
mr = importlib.util.module_from_spec(spec); spec.loader.exec_module(mr)
POOL = "mD6c5bLKQpe6gQknpgSsB84WsVDbe6QbcSS865KPpts"; MINT = "7xjxNgbmnwqZEH7QTvmBUYBSraiBC23NesXdebHs7QyM"
def gt_body(dex="pump-fun", sellers=40, buyers=90, h6="900", reserve="3535"):
    return {"data": [{"attributes": {"address": POOL, "name": "HEDGE / USDC", "base_token_price_usd": "0.0000044", "fdv_usd": "4451",
        "reserve_in_usd": reserve, "volume_usd": {"h1": "50", "h6": h6, "h24": "189731"}, "price_change_percentage": {"h1": "1", "h24": "1.4"},
        "pool_created_at": "2026-12-05T14:38:39Z", "transactions": {"h24": {"buys": 3268, "sells": 2391, "buyers": buyers, "sellers": sellers}}},
        "relationships": {"base_token": {"data": {"id": "solana_" + MINT}}, "quote_token": {"data": {"id": "solana_EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"}}, "dex": {"data": {"id": dex}}}}],
        "included": [{"id": "solana_" + MINT, "type": "token", "attributes": {"symbol": "HEDGE", "name": "Hedge"}}]}
class T(unittest.TestCase):
    def test_pool_rows_and_filters(self):
        r = mr.pool_rows(gt_body(), {"pump-fun"})[0]
        self.assertEqual((r["symbol"], r["quote"], r["mint"]), ("HEDGE", "USDC", MINT))
        self.assertTrue(mr.looks_alive(r, True))
        self.assertFalse(mr.looks_alive(r, False))  # graduated pools need US$20k liquidity
        self.assertEqual(mr.pool_rows(gt_body(dex="raydium"), {"pump-fun"}), [])
        wash = mr.pool_rows(gt_body(sellers=29, buyers=1977), {"pump-fun"})[0]; self.assertFalse(mr.looks_alive(wash, True))
        dead = mr.pool_rows(gt_body(h6="0"), {"pump-fun"})[0]; self.assertFalse(mr.looks_alive(dead, True))
    def test_bonding_progress_from_account(self):
        raw = bytes(8) + struct.pack("<QQQQQ", 1017044807082183, 4528136879, 737144807082183, 236136879, 10**15) + b"\x00" + bytes(157)
        rows = [{"pool": POOL}]
        class R(io.BytesIO):
            def __enter__(s): return s
            def __exit__(s, *a): pass
        orig = mr.urllib.request.urlopen
        try:
            mr.urllib.request.urlopen = lambda *a, **k: R(json.dumps({"result": {"value": [{"owner": mr.PUMP_PROGRAM, "data": [base64.b64encode(raw).decode(), "base64"]}]}}).encode())
            mr.bonding_progress(rows)
        finally:
            mr.urllib.request.urlopen = orig
        self.assertAlmostEqual(rows[0]["progress"], 7.06, places=2); self.assertIs(rows[0]["complete"], False)
    def test_wrong_owner_ignored(self):
        rows = [{"pool": POOL}]
        class R(io.BytesIO):
            def __enter__(s): return s
            def __exit__(s, *a): pass
        orig = mr.urllib.request.urlopen
        try:
            mr.urllib.request.urlopen = lambda *a, **k: R(json.dumps({"result": {"value": [{"owner": "11111111111111111111111111111111", "data": ["AA==", "base64"]}]}}).encode())
            mr.bonding_progress(rows)
        finally:
            mr.urllib.request.urlopen = orig
        self.assertIsNone(rows[0]["progress"])
    def test_drop_bots(self):
        w = lambda i: "BMMvwdb1Qn5E3j3Bx9gUWHDBMoH4hoviZEU9epEjE5v" + "ABCDEFGHJ"[i]
        same = [{"usd": 674.0 + 1000, "wallet": w(i), "side": "buy"} for i in range(4)]
        real = [{"usd": 2500.0, "wallet": w(5), "side": "buy"}, {"usd": 1200.0, "wallet": w(6), "side": "sell"}]
        self.assertEqual(mr.drop_bots(same + real), real)
        farm = [{"usd": 7060.0 + i * 3, "wallet": w(i), "side": "buy"} for i in range(4)]
        self.assertEqual(mr.drop_bots(farm + real), real)
        three = farm[:3]
        self.assertEqual(len(mr.drop_bots(three + real)), 5)
if __name__ == "__main__": unittest.main()
