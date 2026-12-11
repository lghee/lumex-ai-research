// 20261211: LUMEX_PAUSED stops every Cloudflare cost (cron, queue, DO alarms, sockets, containers).
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const raw=(await readFile(new URL('../src/index.js',import.meta.url),'utf8'))
  .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject { constructor(ctx,env){this.ctx=ctx;this.env=env} }');
const mod=await import('data:text/javascript;base64,'+Buffer.from(raw).toString('base64'));
const worker=mod.default,env={LUMEX_PAUSED:'true'};
const h=await worker.fetch(new Request('https://w/health'),env);assert.equal(h.status,200);const hb=await h.json();assert.equal(hb.paused,true);assert.equal(hb.version,'1.3.1');
const r=await worker.fetch(new Request('https://w/market-hub/v1/candles?symbol=BTCUSDT'),env);assert.equal(r.status,503);assert.equal((await r.json()).error,'paused');
let waited=0;await worker.scheduled({cron:'* * * * *'},env,{waitUntil(){waited++}});assert.equal(waited,0,'cron does nothing');
const acks=[];await worker.queue({messages:[{body:{kind:'orchestrate'},ack(){acks.push(1)},retry(){throw Error('no retry')}}]},env);assert.equal(acks.length,1,'queue drained without work');
let deleted=0,closed=0,setAlarm=0;
const ctx={storage:{sql:{exec:()=>({toArray:()=>[]})},deleteAlarm:async()=>{deleted++},setAlarm:async()=>{setAlarm++},getAlarm:async()=>null,get:async()=>null,put:async()=>{},transactionSync:f=>f()},
  getWebSockets:()=>[{close(){closed++}}],acceptWebSocket(){},blockConcurrencyWhile:f=>f()};
for(const C of ['MarketEventHub','MarketLiveCollector','BtcReserveCollector','OrderFlowLiveCollector']){
  const o=new mod[C](ctx,env);
  if(typeof o.alarm==='function'){await o.alarm();}
  const f=await o.fetch(new Request('https://do/status'));assert.equal(f.status,503,C);
}
assert.ok(deleted>=4,'alarms deleted');assert.ok(closed>=4,'sockets closed');assert.equal(setAlarm,0,'no alarm rescheduled');
const cfg=await readFile(new URL('../wrangler.jsonc',import.meta.url),'utf8');
assert.match(cfg,/"crons": \[\]/);assert.match(cfg,/"LUMEX_PAUSED": "true"/);
console.log('PASS pause: no cron/queue work, DOs drop alarms and sockets, routes 503 paused, /health ok');
