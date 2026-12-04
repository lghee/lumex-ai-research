"""Order-flow archive: a month archive not yet published falls back to daily files; yesterday's file
not yet published is skipped; any older missing day still fails (no gaps, no filling)."""
import datetime as dt, importlib.util, io, json, pathlib, sys, tempfile, urllib.error, zipfile
spec=importlib.util.spec_from_file_location('arc',pathlib.Path(__file__).parents[1]/'scripts'/'order-flow-official-archive.py')
arc=importlib.util.module_from_spec(spec);spec.loader.exec_module(arc)
UTC=dt.timezone.utc;H=3600000
def zipfor(start,end):
    rows=[];t=start
    while t<=end:rows.append(f'{t},1,1,1,100,1,{t+H-1},5000,10,2500,0,0');t+=H
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as z:z.writestr('x.csv','\n'.join(rows))
    return b.getvalue()
def ms(d):return int(dt.datetime.combine(d,dt.time.min,tzinfo=UTC).timestamp()*1000)
class Resp:
    def __init__(s,d):s.d=d;s.headers={'Content-Length':str(len(d))}
    def __enter__(s):return s
    def __exit__(s,*a):pass
    def read(s,n=-1):return s.d
def run(missing_month,missing_days):
    def fake(req,timeout=0):
        u=req.full_url;tail=u.rsplit('-1h-',1)[1][:-4]
        if '/monthly/' in u:
            if tail==missing_month:raise urllib.error.HTTPError(u,404,'nf',{},None)
            y,m=int(tail[:4]),int(tail[5:7]);a=dt.date(y,m,1);b=(dt.date(y+1,1,1) if m==12 else dt.date(y,m+1,1))
            return Resp(zipfor(ms(a),ms(b)-H))
        d=dt.date.fromisoformat(tail)
        if d in missing_days:raise urllib.error.HTTPError(u,404,'nf',{},None)
        return Resp(zipfor(ms(d),ms(d)+23*H))
    saved=arc.urllib.request.urlopen;arc.urllib.request.urlopen=fake
    try:
      return _build()
    finally:
      arc.urllib.request.urlopen=saved
def _build():
    now=dt.datetime(2026,12,4,4,17,tzinfo=UTC);last=now.date()-dt.timedelta(days=1);first=now.date()-dt.timedelta(days=93)
    with tempfile.TemporaryDirectory() as o:
        return arc.build('BTC','spot',first,last,now,pathlib.Path(o))
import unittest
class T(unittest.TestCase):
    def test_unpublished(self):
        r=run('2026-11',{dt.date(2026,12,3)})
        self.assertGreaterEqual(r['hours'],2160);self.assertEqual(r['latest_ms'],ms(dt.date(2026,12,2))+23*H)
        with self.assertRaises(ValueError):run('2026-11',{dt.date(2026,11,20)})
        r=run(None,set());self.assertEqual(r['latest_ms'],ms(dt.date(2026,12,3))+23*H)
if __name__=='__main__':
    unittest.main()
