import importlib.util, json, time, pathlib
spec = importlib.util.spec_from_file_location("mr", pathlib.Path(__file__).parent / "memecoin-radar-sidecar.py"); mr = importlib.util.module_from_spec(spec); spec.loader.exec_module(mr)
t = time.time(); p = mr.collect(int(time.time() * 1000))
print("DRY took", round(time.time() - t, 1), "s bytes", len(json.dumps(p)), "sources", p["sources"])
print("GRAD", [(r["symbol"], round(r["vol_h24"]), round(r["reserve_usd"] or 0), r["chg_h24"]) for r in p["graduated"]])
print("BOND", [(r["symbol"], r["progress"], round(r["vol_h24"]), r["fdv_usd"]) for r in p["bonding"]])
print("TRADES", len(p["trades"]), [(t["symbol"], t["side"], round(t["usd"]), t["wallet"][:5]) for t in p["trades"][:25]])
