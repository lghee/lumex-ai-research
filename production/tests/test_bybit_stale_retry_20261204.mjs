// 2026-12-04: a refused 5-minute Bybit run is retried from the minute cron only when the last write is stale.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/index.js',import.meta.url),'utf8')
  .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject { constructor(ctx, env) { this.ctx=ctx;this.env=env; } }');
const {bybitStaleRetry}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const now=Date.now();let stockCalls=0,topCalls=0;
const mk=(statusMs,topMs)=>({AUTO_STOCK_HUB:'true',AUTO_TOP50_UNIVERSE:'true',MARKET_DATA:{
  get:async k=>k==='stock-hub/v1/status.json'&&statusMs?{json:async()=>({updated_ms:statusMs})}:null,
  head:async k=>topMs?{uploaded:new Date(topMs)}:null}});
const fns={stock:async()=>{stockCalls++;},top50:async()=>{topCalls++;}};
let r=await bybitStaleRetry(mk(now-60000,now-120000),now,fns);assert.deepEqual([r.stock,r.top50,stockCalls,topCalls],[false,false,0,0],'fresh: nothing reruns');
r=await bybitStaleRetry(mk(now-9*60000,now-11*60000),now,fns);assert.deepEqual([r.stock,r.top50,stockCalls,topCalls],[true,true,1,1],'stale: both rerun once');
r=await bybitStaleRetry(mk(null,null),now,fns);assert.deepEqual([stockCalls,topCalls],[2,2],'never written: rerun');
r=await bybitStaleRetry({...mk(now-9*60000,now-9*60000),AUTO_STOCK_HUB:'false',AUTO_TOP50_UNIVERSE:'false'},now,fns);assert.deepEqual([stockCalls,topCalls],[2,2],'switched off: no rerun');
const sched=source.slice(source.indexOf('async scheduled('));
assert.match(sched,/\[1,3\]\.includes\(new Date\(controller\.scheduledTime\|\|Date\.now\(\)\)\.getUTCMinutes\(\)%5\)\)\s*\n\s*ctx\.waitUntil\(bybitStaleRetry/,'runs in the minute cron at :01/:03 only');
console.log('PASS Bybit stale retry: minute cron :01/:03, only when the 5-minute write is older than 6 minutes');
