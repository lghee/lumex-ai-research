"""2026-12-04: Gate revised an already stored 1h bar -> rebuild the 1h history fresh from Gate (was: refuse forever).
The accumulated 5m archive still fails closed."""
import pathlib, sys, tempfile, time, unittest
sys.path.insert(0,str(pathlib.Path(__file__).parents[1]))
from engine import lumex_ai_worker as w
import numpy as np
class T(unittest.TestCase):
    def run_case(self,interval):
        step=interval*60000;latest=(int(time.time()*1000)//step-1)*step
        n=(180*24+300) if interval==60 else 14*288+300
        rows=[[latest-(n-1-i)*step-2*step,100,101,99,100,10] for i in range(n)]
        calls={'full':0}
        def window(sym,iv,a,b):
            pts={};t=a
            while t<=b:pts[t]=[t,100.5 if t<=rows[-1][0] else 100,101,99,100,10];t+=step
            return pts
        def full(sym,iv,out):calls['full']+=1;return 1
        saved=(w.gate_window,w.fetch_gate_futures_candles,w.load_csv)
        w.gate_window=window;w.fetch_gate_futures_candles=full;w.load_csv=lambda *a,**k:np.asarray(rows,dtype=np.float64)
        try:
            with tempfile.TemporaryDirectory() as d:
                prev=pathlib.Path(d)/'p.csv';prev.write_text('x');out=pathlib.Path(d)/'o.csv'
                return w.refresh_gate_futures_candles('BTCUSDT',interval,out,prev),calls
        finally:w.gate_window,w.fetch_gate_futures_candles,w.load_csv=saved
    def test_hour_rebuilds_from_gate(self):
        _,c=self.run_case(60);self.assertEqual(c['full'],1)
    def test_5m_archive_fails_closed(self):
        with self.assertRaises(w.ResearchError):self.run_case(5)
if __name__=='__main__':unittest.main()
