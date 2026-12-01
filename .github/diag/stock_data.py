"""Temporary probe (2026-12-01): SEC SIC codes for the live stock universe, Bybit funding raw values, NVDA latest SEC filings."""
import json,urllib.request,time,os
UA={'User-Agent':'LUMEX research admin@lumexbot.com','Accept':'application/json'}
def get(u,h=UA,t=30):
  r=urllib.request.urlopen(urllib.request.Request(u,headers=h),timeout=t);return json.loads(r.read().decode())
os.makedirs('out',exist_ok=True)
HUB='https://lumex-ai-research2.kpiplus195.workers.dev/stock-hub/v1'
uni=get(HUB+'/universe',{'User-Agent':'Mozilla/5.0'});json.dump(uni,open('out/universe.json','w'))
radar=get(HUB+'/radar',{'User-Agent':'Mozilla/5.0'});json.dump(radar,open('out/radar.json','w'))
stocks=[s for s in uni['stocks']]
print('universe',len(stocks),'radar items',len(radar.get('items',[])))
tick=get('https://www.sec.gov/files/company_tickers.json')
cik={v['ticker'].upper():str(v['cik_str']).zfill(10) for v in tick.values()}
out={}
for s in stocks:
  t=s['ticker'].upper();c=cik.get(t) or cik.get(t.replace('.','-'))
  row={'ticker':t,'type':s.get('type'),'name':s.get('name'),'cik':c}
  if c:
    try:
      j=get(f'https://data.sec.gov/submissions/CIK{c}.json');row.update(sic=j.get('sic'),sicDescription=j.get('sicDescription'),secName=j.get('name'),category=j.get('category'))
      if t=='NVDA':
        rec=j['filings']['recent'];row['recent']=[{'form':rec['form'][i],'filed':rec['filingDate'][i],'report':rec['reportDate'][i]} for i in range(min(15,len(rec['form'])))]
    except Exception as e:row['err']=str(e)[:80]
    time.sleep(0.12)
  out[t]=row
json.dump(out,open('out/sic.json','w'),ensure_ascii=False,indent=0)
print('with sic',sum(1 for r in out.values() if r.get('sic')),'of',len(out))
try:
  f=get('https://data.sec.gov/api/xbrl/companyfacts/CIK0001045810.json')
  rev=f['facts']['us-gaap'].get('Revenues',{}).get('units',{}).get('USD',[])
  json.dump({'last_rev':sorted(rev,key=lambda x:x.get('end',''))[-6:]},open('out/nvda_facts.json','w'),indent=0)
except Exception as e:print('facts err',e)
# Bybit raw funding for the radar symbols
fund={}
for host in ['https://api.bybit.com','https://api.bytick.com']:
  try:
    j=get(host+'/v5/market/tickers?category=linear',{'User-Agent':'Mozilla/5.0'});break
  except Exception as e:print('bybit',host,e);j=None
syms={s['symbol'] for s in stocks}
if j:
  for x in j['result']['list']:
    if x['symbol'] in syms:fund[x['symbol']]={k:x.get(k) for k in ('fundingRate','nextFundingTime','fundingIntervalHour','fundingCap','lastPrice','turnover24h')}
json.dump(fund,open('out/funding.json','w'),indent=0)
z=sum(1 for v in fund.values() if str(v.get('fundingRate')) in ('0','0.0','','None'))
print('funding rows',len(fund),'zero/empty',z)
try:
  ins=get('https://api.bybit.com/v5/market/instruments-info?category=linear&symbol=AAPLUSDT',{'User-Agent':'Mozilla/5.0'});json.dump(ins,open('out/aapl_instrument.json','w'),indent=0)
except Exception as e:print('ins err',e)
