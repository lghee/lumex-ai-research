#!/usr/bin/env python3
"""LUMEX live data freshness sweep (read only). Calls every public Worker feed the WordPress site reads and
reports HTTP status, ok flag, the newest timestamp found in the JSON (age), sizes of the main lists and any
error/warning fields. Never sends credentials; paid routes are expected to answer 401/403."""
import json, re, sys, time, urllib.request, urllib.error, datetime, concurrent.futures as cf
W='https://lumex-ai-research2.kpiplus195.workers.dev/'
S='symbol=BTCUSDT&coin=BTC&interval=240&tf=4h&limit=50'
M=['health','live-health','oi-health','derivatives-health','whale-health','archive-health','public-pulse-health','order-flow-live-health',
   'order-flow-continuity-health','exchange-compare-health','chart-snapshot-health','historical-liquidation-health','hyperliquid-whales-health','memecoin-radar-health','github-dispatch-health',
   'lyra-paper-health','legacy-backfill-health','github-binance-health','binance-cloudflare-health','binance-external-health','binance-egress-health',
   'public-pulse','public-heatmap?'+S,'radar','terminal?'+S,'insights?'+S,'liquidity?'+S,'derivatives?'+S,'derivatives-history?'+S,'oi-history?'+S,
   'exchange-compare?'+S,'observed-summary?'+S,'observed-pressure?'+S,'chart-fresh?'+S,'candles?'+S,'news','official-news','events','btc-onchain',
   'native-whales-30d','whale-cases','whale-liquidation-cross','hyperliquid-whales','hyperliquid-whales?rows=250','paper-league','pro-top50','pro50-scanner',
   'pro-regime50','regime-research-report','quality-history','release-readiness']
SH=['universe','scan','radar','whales','bots','daily-index','gaps','tradfi-symbols','candles?symbol=NVDAUSDT&interval=240']
TS=re.compile(r'(_ms|_at|^ts$|^t$|time|updated|generated|checked|as_of|asof|date)$',re.I)
def when(v):
  try:
    if isinstance(v,(int,float)) and not isinstance(v,bool):
      if 1.5e12<v<2.2e12: return v/1000
      if 1.5e9<v<2.2e9: return float(v)
    if isinstance(v,str) and re.match(r'^20\d\d-\d\d-\d\d[T ]\d\d:\d\d',v):
      d=datetime.datetime.fromisoformat(v.replace('Z','+00:00').replace(' UTC',''))
      if d.tzinfo is None: d=d.replace(tzinfo=datetime.timezone.utc)
      return d.timestamp()
  except Exception: return None
  return None
def walk(o,now,acc,depth=0,path=''):
  if acc['n']>40000: return
  acc['n']+=1
  if isinstance(o,dict):
    for k,v in o.items():
      p=(path+'.'+k).lstrip('.')
      if TS.search(k):
        t=when(v)
        if t and t<=now+300:
          if acc['new'] is None or t>acc['new'][0]: acc['new']=(t,p)
      if k in ('error','errors','errors_24h','active_error_count','issues','warning','warnings','reason','state','status','stale','degraded','delivery_delayed','covered_by') and depth<=2 and not isinstance(v,(dict,list)) or (k in ('issues','errors','warnings') and isinstance(v,list) and v and depth<=2):
        acc['flags'][p]=v if not isinstance(v,list) else v[:6]
      if isinstance(v,list) and depth<=2: acc['lists'][p]=len(v)
      walk(v,now,acc,depth+1,p)
  elif isinstance(o,list):
    for x in o[:400]: walk(x,now,acc,depth+1,path+'[]')
def get(base,path):
  url=base+path; beg=time.time()
  req=urllib.request.Request(url,headers={'User-Agent':'LUMEX-freshness-sweep/1','Accept':'application/json'})
  try:
    with urllib.request.urlopen(req,timeout=25) as r: code=r.status; body=r.read(3_000_000)
  except urllib.error.HTTPError as e: code=e.code; body=e.read(200000)
  except Exception as e: return {'path':path,'http':0,'err':type(e).__name__}
  out={'path':path,'http':code,'bytes':len(body),'sec':round(time.time()-beg,1)}
  try: j=json.loads(body)
  except Exception: out['err']='not_json'; return out
  now=time.time(); acc={'n':0,'new':None,'flags':{},'lists':{}}; walk(j,now,acc)
  if isinstance(j,dict): out['ok']=j.get('ok')
  if acc['new']: out['newest_age_min']=round((now-acc['new'][0])/60,1); out['newest_field']=acc['new'][1]
  out['lists']=dict(sorted(acc['lists'].items(),key=lambda x:-x[1])[:5]); out['flags']=dict(list(acc['flags'].items())[:12])
  return out
jobs=[(W+'market-hub/v1/',p) for p in M]+[(W+'stock-hub/v1/',p) for p in SH]
with cf.ThreadPoolExecutor(6) as ex: res=list(ex.map(lambda a:get(*a),jobs))
for r in res: print('SWEEP',json.dumps(r,ensure_ascii=False))
json.dump(res,open('data-freshness-sweep.json','w'),ensure_ascii=False,indent=1)
