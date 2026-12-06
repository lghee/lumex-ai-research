import assert from 'node:assert/strict';
import {parseVerifiedBlsSidecar,applyFirstSeen,ingestBlsOidc,loadBlsSidecar} from '../src/bls-official-sidecar.mjs';
const NOW=Date.parse('2026-12-06T03:00:00Z');
const cpi=(period,t=NOW)=>({source_id:'bls_cpi',kind:'api',period,source_url:'https://data.bls.gov/timeseries/CUUR0000SA0',
  title:'CPI-U all items, October 2026: +0.3% from prior month (seasonally adjusted)',published_ms:t});
const body=(items,t=NOW)=>({schema:'lumex_bls_official_atom_oidc_v1',run_id:'47603136328',checked_ms:t,
  feeds:[{id:'bls_cpi',status:'verified_api'},{id:'bls_jobs',status:'unavailable'}],items});
// validation
assert.equal(parseVerifiedBlsSidecar(body([cpi('2026-10')]),NOW).items[0].via,'bls_api');
for(const bad of [{...cpi('2026-10'),source_url:'https://data.bls.gov/timeseries/CES0000000001'},
  {...cpi('2026-10'),source_url:'https://evil.example/timeseries/CUUR0000SA0'},{...cpi('2026-13')},{...cpi('x')}])
  assert.throws(()=>parseVerifiedBlsSidecar(body([bad]),NOW));
const atomUnderApi={source_id:'bls_cpi',title:'CPI for all items increases 0.4% in October',
  source_url:'https://www.bls.gov/news.release/archives/cpi_11102026.htm',published_ms:NOW-3600000};
assert.throws(()=>parseVerifiedBlsSidecar(body([atomUnderApi]),NOW));
// first period after switching is recorded, not published
let c=parseVerifiedBlsSidecar(body([cpi('2026-10')]),NOW);
let seen=applyFirstSeen(c,{});
assert.equal(c.items.length,0);assert.equal(seen.bls_cpi.bootstrap,true);
assert.equal(c.feeds.find(f=>f.id==='bls_cpi').status,'waiting_next_release');
c=parseVerifiedBlsSidecar(body([cpi('2026-10',NOW+7200000)],NOW+7200000),NOW+7200000);
assert.equal(applyFirstSeen(c,seen),null);assert.equal(c.items.length,0);
// new period appears -> published at first sighting, then the time is kept
const T1=NOW+5*86400000;
c=parseVerifiedBlsSidecar(body([cpi('2026-11',T1)],T1),T1);
seen=applyFirstSeen(c,seen);
assert.equal(c.items.length,1);assert.equal(c.items[0].published_ms,T1);assert.equal(seen.bls_cpi.period,'2026-11');
assert.equal(c.feeds.find(f=>f.id==='bls_cpi').status,'verified_via_github');
const T2=T1+7200000;
c=parseVerifiedBlsSidecar(body([cpi('2026-11',T2)],T2),T2);
assert.equal(applyFirstSeen(c,seen),null);assert.equal(c.items[0].published_ms,T1);
// older period never goes back on the list
c=parseVerifiedBlsSidecar(body([cpi('2026-10',T2)],T2),T2);applyFirstSeen(c,seen);assert.equal(c.items.length,0);
// end to end through R2
const map=new Map();
const bucket={get:async k=>map.has(k)?{json:async()=>JSON.parse(map.get(k))}:null,put:async(k,v)=>{map.set(k,String(v))}};
const env={MARKET_DATA:bucket};
const req=b=>new Request('https://worker/market-hub/v1/bls-oidc-ingest',{method:'POST',headers:{authorization:'Bearer t'},body:JSON.stringify(b)});
const ok=async()=>({run_id:'47603136328'});
let r=await (await ingestBlsOidc(req(body([cpi('2026-10')])),env,ok,NOW)).json();
assert.equal(r.ok,true);assert.equal(r.received,0);
assert.equal(JSON.parse(map.get('market-hub/official-news/bls-oidc/v1/api-seen.json')).bls_cpi.period,'2026-10');
r=await (await ingestBlsOidc(req(body([cpi('2026-11',T1)],T1)),env,ok,T1)).json();
assert.equal(r.received,1);
assert.equal((await loadBlsSidecar(bucket,T1)).items[0].time_basis,'lumex_first_seen');
console.log('BLS API fallback: url/period checks, bootstrap hold, first-seen time kept, stale period dropped, R2 PASS');
