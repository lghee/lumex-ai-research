import assert from 'node:assert/strict';
import {PLAN,duePlan,dispatchDue,dispatchHealth} from '../src/github-dispatch-plan.mjs';
import {annotateBinanceCoverage} from '../src/github-dispatch-plan.mjs';
const NOW=Date.parse('2026-12-09T09:00:00Z');
// due: never run → first two only (max 2 per tick)
assert.deepEqual(duePlan({},NOW).map(p=>p.wf),[PLAN[0].wf,PLAN[1].wf]);
const st={};for(const p of PLAN)st[p.wf]={last_ok_ms:NOW-10*60000,last_try_ms:NOW-10*60000};
assert.equal(duePlan(st,NOW).length,0);
st['lumex-order-flow-live-audit.yml']={last_ok_ms:NOW-29*60000,last_try_ms:NOW-29*60000};
assert.deepEqual(duePlan(st,NOW).map(p=>p.wf),['lumex-order-flow-live-audit.yml']);
st['lumex-order-flow-live-audit.yml']={last_ok_ms:NOW-60*60000,last_try_ms:NOW-3*60000};// tried 3 min ago → wait
assert.equal(duePlan(st,NOW).length,0);
// dispatch: token only in the header, never in R2
const map=new Map();const bucket={get:async k=>map.has(k)?{json:async()=>JSON.parse(map.get(k))}:null,put:async(k,v)=>{map.set(k,String(v))}};
const tok='ghs_'+'y'.repeat(40);const seen=[];
const env={MARKET_DATA:bucket,LUMEX_GITHUB_DISPATCH_FALLBACK:'true',LUMEX_GITHUB_DISPATCH_TOKEN:tok};
let r=await dispatchDue(env,NOW,{fetcher:async(u,o)=>{seen.push([u,o.headers.authorization,JSON.parse(o.body).ref]);return new Response(null,{status:204});}});
assert.equal(r.dispatched.length,2);assert.ok(seen.every(([u,a,ref])=>u.startsWith('https://api.github.com/repos/lghee/lumex-ai-research/actions/workflows/')&&a==='Bearer '+tok&&ref==='main'));
assert.ok(![...map.values()].some(v=>v.includes(tok)));
r=await dispatchDue(env,NOW+5*60000,{fetcher:async()=>new Response(null,{status:204})});
assert.deepEqual(r.dispatched.map(d=>d.wf),[PLAN[2].wf,PLAN[3].wf]);
r=await dispatchDue(env,NOW+10*60000,{fetcher:async()=>new Response(null,{status:403})});
assert.equal(r.dispatched[0].status,403);
const h=await dispatchHealth(env,NOW+10*60000);
assert.equal(h.configured,true);assert.equal(h.orders_enabled,false);assert.equal(h.workflows.find(w=>w.workflow===PLAN[4].wf).fails,1);
assert.equal(JSON.stringify(h).includes(tok),false);
assert.equal((await dispatchDue({MARKET_DATA:bucket},NOW)).reason,'dispatch_not_configured');
// Binance coverage label
const body={feeds:{gate:{state:'connected'},binance:{state:'reconnecting',error:'upgrade_http_403'}}};
const gh={schema:'lumex_binance_github_public_sidecar_v1',connected:true,checked_ms:NOW-5*60000};
assert.equal(annotateBinanceCoverage(body,gh,NOW).feeds.binance.state,'covered_by_github_sidecar');
assert.equal(annotateBinanceCoverage(body,{...gh,checked_ms:NOW-3600000},NOW).feeds.binance.state,'blocked_on_cloudflare');
assert.equal(annotateBinanceCoverage({feeds:{binance:{state:'reconnecting',error:'timeout'}}},gh,NOW).feeds.binance.state,'reconnecting');
console.log('P180 dispatch plan (due/limit/backoff, token never stored), health, Binance coverage label PASS');
