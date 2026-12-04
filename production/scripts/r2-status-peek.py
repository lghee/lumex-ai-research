#!/usr/bin/env python3
"""Read-only: print small operational status files from R2 (collector status/attempt files only).
Fields whose name looks like a secret, token, chat id or account are removed before printing."""
import json, os, re, sys, urllib.request, urllib.parse
A=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''); T=os.environ.get('CLOUDFLARE_API_TOKEN',''); B='lumex-ai-data'
KEYS=['stock-hub/v1/status.json','ops/stock-jobs/v1/last.json','market-hub/ops/v1/latest.json','market-hub/free-heatmap/v1/last-attempt.json',
 'market-hub/onchain/btc/v1/daily-price-attempt.json','market-hub/official-news/v1/attempt.json','research/regime-meta/v1/attempt.json',
 'market-hub/diagnostics/binance-cloudflare-capture-v1.json','market-hub/diagnostics/binance-cloudflare-dispatch-v1.json','market-hub/diagnostics/binance-container-egress-v1.json','market-hub/diagnostics/binance-github-sidecar-v1.json','market-hub/order-flow/v1/current.json',
 'stock-scan/v1/status.json','stock-league/v1/status.json','market-hub/hyperliquid-whales/v1/health.json','market-hub/free-heatmap/v1/health.json']
BAD=re.compile(r'(token|secret|chat|password|api_?key|account_id|authorization|cookie)',re.I)
def clean(o,d=0):
  if isinstance(o,dict): return {k:('[removed]' if BAD.search(k) else clean(v,d+1)) for k,v in list(o.items())[:60]}
  if isinstance(o,list): return [clean(x,d+1) for x in o[:12]]
  if isinstance(o,str): return o[:200]
  return o
if not A or not T: print('PEEK_SKIPPED'); sys.exit(0)
for k in sys.argv[1:] or KEYS:
  u=f'https://api.cloudflare.com/client/v4/accounts/{A}/r2/buckets/{B}/objects/'+urllib.parse.quote(k,safe='')
  try:
    r=urllib.request.urlopen(urllib.request.Request(u,headers={'Authorization':'Bearer '+T}),timeout=30); body=r.read(400000)
    print('R2_PEEK',k,json.dumps(clean(json.loads(body)),ensure_ascii=False)[:3000])
  except Exception as e: print('R2_PEEK_ERROR',k,type(e).__name__,str(e)[:120])
