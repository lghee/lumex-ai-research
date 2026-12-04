#!/usr/bin/env python3
"""Read-only: count the Worker's own warn/error log lines of the last hours (Workers Observability API).
Prints message counts and a few samples; values that look like tokens are masked."""
import json, os, re, sys, time, urllib.request, collections
A=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''); T=os.environ.get('CLOUDFLARE_API_TOKEN','')
if not A or not T: print('LOG_SKIPPED'); sys.exit(0)
hours=float(sys.argv[1]) if len(sys.argv)>1 else 3
now=int(time.time()*1000)
def query(level,offset=None):
  body={'queryId':'lumex-ops-'+level,'timeframe':{'from':now-int(hours*3600000),'to':now},'view':'events','limit':2000,
        'parameters':{'datasets':['cloudflare-workers'],'filterCombination':'and','filters':[
          {'key':'$metadata.service','operation':'eq','type':'string','value':'lumex-ai-research2'},
          {'key':'$metadata.level','operation':'eq','type':'string','value':level}]}}
  req=urllib.request.Request(f'https://api.cloudflare.com/client/v4/accounts/{A}/workers/observability/telemetry/query',
    data=json.dumps(body).encode(),headers={'Authorization':'Bearer '+T,'Content-Type':'application/json'},method='POST')
  return json.loads(urllib.request.urlopen(req,timeout=60).read())
mask=lambda s:re.sub(r'(?=[A-Za-z0-9_\-]*\d)(?=[A-Za-z0-9_\-]*[A-Za-z])[A-Za-z0-9\-]{40,}','<long>',str(s))[:260]
for level in ('warn','error'):
  try: j=query(level)
  except Exception as e:
    body=getattr(e,'read',lambda:b'')(); print('LOG_ERROR',level,type(e).__name__,mask(body[:400])); continue
  ev=((j.get('result') or {}).get('events') or {}).get('events') or []
  c=collections.Counter(); first={}
  for e in ev:
    m=(e.get('$metadata') or {}).get('message') or json.dumps(e.get('source'))[:120]
    k=re.sub(r'\d+','#',mask(m))[:140]; c[k]+=1; first.setdefault(k,mask(m))
  print('LOG_LEVEL',level,'events',len(ev))
  for k,n in c.most_common(40): print('LOG_COUNT',level,n,json.dumps(first[k],ensure_ascii=False))
