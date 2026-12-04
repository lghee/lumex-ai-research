#!/usr/bin/env python3
"""Read-only: list LUMEX R2 objects (keys + last-modified only, no contents) and report how long ago each
collector last wrote its health/state/latest files. Uses the Cloudflare REST API with the existing token."""
import json, os, re, sys, time, urllib.request, urllib.parse, datetime
A=os.environ.get('CLOUDFLARE_ACCOUNT_ID',''); T=os.environ.get('CLOUDFLARE_API_TOKEN',''); B=os.environ.get('R2_BUCKET','lumex-ai-data')
if not A or not T: print('R2_SWEEP_SKIPPED missing credentials'); sys.exit(0)
def page(prefix,cursor,delim=True):
  q={'per_page':'1000','prefix':prefix}
  if delim:q['delimiter']='/'
  if cursor:q['cursor']=cursor
  u=f'https://api.cloudflare.com/client/v4/accounts/{A}/r2/buckets/{B}/objects?'+urllib.parse.urlencode(q)
  r=urllib.request.urlopen(urllib.request.Request(u,headers={'Authorization':'Bearer '+T}),timeout=30); return json.loads(r.read())
# Walk folders with delimiter='/', newest-state style files only; skip dated/archive folders (they hold millions of rows).
SKIP=re.compile(r'(^|/)(\d{4}(-\d\d)*|\d{8}|archive|archives|history|raw|hourly|daily|events|ticks|trades|candles|bars|profiles|days|cases|items|replay|snapshots|jsonl|by-day|by-hour)/$')
now=time.time(); rows=[]; seen=0; folders=0; deadline=now+330
queue=[(p,0) for p in (sys.argv[1:] or [''])]
while queue and time.time()<deadline:
  prefix,depth=queue.pop(0); cur=None; folders+=1
  for _ in range(5):
    try: j=page(prefix,cur)
    except Exception as e: print('R2_SWEEP_ERROR',prefix,type(e).__name__,str(e)[:160]); break
    res=j.get('result') or []
    objs=res if isinstance(res,list) else res.get('objects',[])
    dirs=(j.get('result_info') or {}).get('delimited') or (res.get('delimited_prefixes',[]) if isinstance(res,dict) else [])
    for o in objs:
      seen+=1; k=o.get('key',''); lm=o.get('last_modified') or o.get('uploaded')
      if not k.endswith(('.json','.csv')): continue
      try: t=datetime.datetime.fromisoformat(lm.replace('Z','+00:00')).timestamp()
      except Exception: continue
      rows.append((round((now-t)/60,1),k,o.get('size')))
    for d in dirs:
      if depth<5 and not SKIP.search(d): queue.append((d,depth+1))
    info=j.get('result_info') or {}; cur=info.get('cursor')
    if not info.get('is_truncated') or not cur: break
print('R2_SWEEP_FOLDERS',folders,'left',len(queue))
groups={}
for age,k,s in rows:
  g='/'.join(k.split('/')[:3]); groups.setdefault(g,[]).append((age,k,s))
print('R2_SWEEP_TOTAL',json.dumps({'objects_scanned':seen,'tracked':len(rows),'groups':len(groups)}))
for g,v in sorted(groups.items()):
  v.sort(); newest=v[0]
  print('R2_GROUP',json.dumps({'group':g,'newest_age_min':newest[0],'newest_key':newest[1],'files':len(v),'oldest_age_min':v[-1][0]}))
for age,k,s in sorted(rows):
  print('R2_KEY',json.dumps({'age_min':age,'key':k,'bytes':s}))
