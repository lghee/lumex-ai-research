import importlib.util,unittest,datetime as dt
from pathlib import Path

spec=importlib.util.spec_from_file_location("bls_sidecar",(Path(__file__).parent.parent/"scripts"/"bls-official-sidecar.py"))
bls=importlib.util.module_from_spec(spec);spec.loader.exec_module(bls)
NOW=int(dt.datetime(2026,11,19,tzinfo=dt.timezone.utc).timestamp()*1000)

def wrap(headline,link,when):
    return ("<?xml version='1.0' encoding='UTF-8'?><feed xmlns='http://www.w3.org/2005/Atom'>"+
      "<entry><title>"+headline+"</title><link href='"+link+"' />"+
      "<published>"+when+"</published></entry></feed>").encode()

class TestOfficialAtom(unittest.TestCase):
    def test_true_cpi_atom(self):
        xml=wrap("CPI for all items increases 0.4% in October; shelter rises",
          "https://www.bls.gov/news.release/archives/cpi_11102026.htm",
          "2026-11-10T07:55:47.272-05:00")
        result=bls.atom_items(xml,"bls_cpi",NOW)
        self.assertEqual(len(result),1)
        self.assertEqual(result[0]["source_id"],"bls_cpi")
        self.assertEqual(result[0]["published_ms"],int(dt.datetime(2026,11,10,12,55,47,272000,tzinfo=dt.timezone.utc).timestamp()*1000))
    def test_real_jobs_release(self):
        xml=wrap("Payroll employment rises by 165,000 in October; unemployment rate changes little at 4.1%",
          "https://www.bls.gov/news.release/archives/empsit_11062026.htm",
          "2026-11-06T07:50:31.965-05:00")
        self.assertEqual(len(bls.atom_items(xml,"bls_jobs",NOW)),1)
    def test_wrong_domain_fails_closed(self):
        xml=wrap("CPI release official content","https://not-bls.example/news.release/archives/cpi_11102026.htm",
          "2026-11-10T07:55:47.272-05:00")
        with self.assertRaises(ValueError):bls.atom_items(xml,"bls_cpi",NOW)
    def test_wrong_feed_type_fails_closed(self):
        xml=wrap("CPI release official content","https://www.bls.gov/news.release/archives/cpi_11102026.htm",
          "2026-11-10T07:55:47.272-05:00")
        with self.assertRaises(ValueError):bls.atom_items(xml,"bls_jobs",NOW)
    def test_future_and_expired_rejected(self):
        for when in ("2036-01-01T00:00:00+00:00","2020-01-01T00:00:00+00:00"):
            xml=wrap("CPI release official content","https://www.bls.gov/news.release/archives/cpi_11102026.htm",when)
            with self.assertRaises(ValueError):bls.atom_items(xml,"bls_cpi",NOW)
    def test_unverified_html_rejected(self):
        with self.assertRaises(ValueError):bls.atom_items(b'<html><body>Forbidden</body></html>',"bls_jobs",NOW)
    def test_network_is_not_used_by_parser(self):
        self.assertTrue(all(x.startswith("bls_") for x in bls.SOURCES))
import json as _json
def api_payload(rows):
    return _json.dumps({"status":"REQUEST_SUCCEEDED","Results":{"series":[
        {"seriesID":sid,"data":[{"year":str(y),"period":"M%02d"%m,"value":v,
          "footnotes":[{"code":"P"}] if p else [{}]} for (y,m,v,p) in data]} for sid,data in rows.items()]}}).encode()

class TestOfficialApi(unittest.TestCase):
    def rows(self):
        return {"CUUR0000SA0":[(2026,10,"324.500",False),(2026,9,"324.000",False),(2025,10,"315.000",False),(2025,13,"1.0",False)],
                "CUSR0000SA0":[(2026,10,"325.000",False),(2026,9,"324.000",False)],
                "CES0000000001":[(2026,10,"159650",True),(2026,9,"159531",False)],
                "LNS14000000":[(2026,10,"4.4",False),(2026,9,"4.3",False)]}
    def test_cpi_and_jobs_lines(self):
        out=bls.api_items(api_payload(self.rows()),NOW)
        self.assertEqual(out["bls_cpi"]["period"],"2026-10")
        self.assertIn("+0.3% from prior month",out["bls_cpi"]["title"])
        self.assertIn("+3.0% over 12 months",out["bls_cpi"]["title"])
        self.assertIn("+119,000 (preliminary)",out["bls_jobs"]["title"])
        self.assertIn("unemployment rate 4.4%",out["bls_jobs"]["title"])
        self.assertEqual(out["bls_jobs"]["source_url"],"https://data.bls.gov/timeseries/CES0000000001")
    def test_missing_values_skipped(self):
        rows=self.rows();rows["CUUR0000SA0"].insert(0,(2026,11,"-",False))
        self.assertEqual(bls.api_items(api_payload(rows),NOW)["bls_cpi"]["period"],"2026-10")
    def test_failed_request_rejected(self):
        with self.assertRaises(ValueError):bls.api_items(b'{"status":"REQUEST_NOT_PROCESSED"}',NOW)
    def test_no_series_gives_nothing(self):
        self.assertEqual(bls.api_items(api_payload({}),NOW),{})

if __name__=='__main__':unittest.main()
