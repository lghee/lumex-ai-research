// 20261211 cost fix: MarketEventHub must never full-scan hub_events.
// Durable Object SQLite bills every row a query touches (Nov 11 - Dec 10:
// $619 of "Storage Rows Read"). The 15-30s alarm walked the whole hot table
// twice per run because `archived=0` had no index and `archived=0 OR
// rollup_done=0` forces a table scan. This test runs the hub against a real
// SQLite engine (node:sqlite) and fails if any statement plans a full scan,
// and checks the aggregate endpoints are cached between page views.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {DatabaseSync} from 'node:sqlite';
const raw=(await readFile(new URL('../src/index.js',import.meta.url),'utf8'))
  .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject { constructor(ctx,env){this.ctx=ctx;this.env=env} }');
const {MarketEventHub}=await import('data:text/javascript;base64,'+Buffer.from(raw).toString('base64'));

const db=new DatabaseSync(':memory:');
const log=[],scans=[];
const sql={exec(q,...params){
  const s=q.trim();
  if(/^(SELECT|DELETE|UPDATE)/i.test(s)&&/hub_events\b/.test(s)){
    const plan=db.prepare('EXPLAIN QUERY PLAN '+s).all(...params).map(r=>r.detail);
    for(const line of plan)if(/^SCAN hub_events( USING INDEX hub_events_time)?$/.test(line))scans.push(s+' :: '+line);
  }
  log.push(s);
  const st=db.prepare(s);
  if(/^(SELECT|PRAGMA)/i.test(s)){const rows=st.all(...params);return {toArray:()=>rows,rowsRead:0,rowsWritten:0};}
  const r=st.run(...params);return {toArray:()=>[],rowsRead:0,rowsWritten:Number(r.changes||0)};
}};
const alarms=[];
const ctx={storage:{sql,transactionSync(fn){fn()},getAlarm:async()=>null,setAlarm:async t=>{alarms.push(t)}},getWebSockets:()=>[]};
const r2=[];
const hub=new MarketEventHub(ctx,{MARKET_DATA:{put:async(k,v)=>{r2.push(k)}}});
const idx=db.prepare("SELECT name FROM sqlite_master WHERE type='index' AND name='hub_events_unarchived'").all();
assert.equal(idx.length,1,'partial index on unarchived rows exists');

// QA fixture: 60k old archived+rolled-up rows of every kind, 40 fresh rows.
const now=Date.now(),kinds=['trade','liquidation','whale_transfer','ticker'];
const ins=db.prepare('INSERT INTO hub_events(id,kind,source,ts,payload,archived,rollup_done) VALUES (?,?,?,?,?,?,?)');
db.exec('BEGIN');
for(let i=0;i<120000;i++){const k=kinds[i%4],ts=now-40*86400000+i*50000;ins.run('old'+i,k,'bybit',ts,JSON.stringify({id:'old'+i,kind:k,ts,quantity:1,side:'buy',position_side:'long',price:100,capture:'public_stream'}),1,1);}
for(let i=0;i<40;i++){const ts=now-60000+i*1000;ins.run('new'+i,'liquidation','bybit',ts,JSON.stringify({id:'new'+i,kind:'liquidation',ts,quantity:1,side:'sell',position_side:'long',price:100,capture:'public_stream'}),0,0);}
db.exec('COMMIT');

// alarm: archives the 40 new rows, rolls them up, expires old hot rows by kind.
const before=db.prepare('SELECT COUNT(*) AS n FROM hub_events').get().n;
await hub.alarm();
assert.deepEqual(scans,[],'no full-table scan of hub_events in alarm:\n'+scans.join('\n'));
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_events WHERE archived=0').get().n,0,'new rows archived');
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM hub_events WHERE rollup_done=0').get().n,0,'new rows rolled up');
assert.ok(r2.length>=1,'archive batch written to R2');
const after=db.prepare('SELECT COUNT(*) AS n FROM hub_events').get().n;
assert.ok(after<before,'expired rows removed');
for(let i=0;i<5&&hub.expireHotIndex(Date.now()+i*60000);i++){}   // backlog drains in ~1-minute passes
const keptLiq=db.prepare("SELECT MIN(ts) AS t FROM hub_events WHERE kind='liquidation'").get().t;
const keptTrade=db.prepare("SELECT MIN(ts) AS t FROM hub_events WHERE kind='trade' AND id LIKE 'old%'").get().t;
assert.ok(keptLiq>=now-35*86400000-60000,'liquidations kept 35 days');
assert.ok(keptTrade===null||keptTrade>=now-14*86400000-60000,'trades kept 14 days');
// with no backlog, cleanup runs at most every 10 minutes
hub.lastCleanupMs=Date.now();log.length=0;await hub.alarm();
assert.equal(log.filter(q=>q.startsWith('DELETE')).length,0,'no cleanup within 10 minutes');
assert.equal(log.some(q=>/archived=0 OR rollup_done=0/.test(q)),false,'no OR full-scan probe');
assert.equal(alarms.length,0,'no follow-up alarm once nothing is pending');

// aggregate endpoints are cached: a second page view runs no SQL
for(const path of ['/long-history-readiness','/observed-timeline?days=30&symbol=BTCUSDT','/observed-summary?hours=24&symbol=BTCUSDT']){
  log.length=0;const a=await hub.fetch(new Request('https://hub'+path));assert.equal(a.status,200,path);
  const n1=log.length;log.length=0;const b=await hub.fetch(new Request('https://hub'+path));assert.equal(b.status,200,path);
  assert.ok(n1>0,'first call queries '+path);
  assert.equal(log.filter(q=>/hub_events/.test(q)&&!/hub_meta/.test(q)).length,0,'second call cached '+path);
}
assert.deepEqual(scans,[],'no full-table scan anywhere:\n'+scans.join('\n'));
console.log('PASS DO rows-read: partial index for unarchived rows, no full scans in alarm, per-kind expiry every 10 min, cached aggregates');
