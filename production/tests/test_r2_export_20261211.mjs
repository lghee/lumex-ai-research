// R2 export route: token required, read-only, works while paused, rejects bad keys.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
const raw=(await readFile(new URL('../src/index.js',import.meta.url),'utf8')).replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject { constructor(ctx,env){this.ctx=ctx;this.env=env} }');
const tmp=new URL('../src/.test-index-r2export.mjs',import.meta.url);await writeFile(tmp,raw);
let worker;try{worker=(await import(tmp.href)).default;}finally{await unlink(tmp);}
import {validKey} from '../src/r2-export.mjs';
const TOK='t'.repeat(64);const store=new Map([['paper-league/v1/state.json','{"a":1}'],['paper-league/v1/signals.json','{"b":2}'],['market/BTCUSDT_60.csv','x']]);
const writes=[];
const R2={async list({prefix='',cursor,limit}){const keys=[...store.keys()].filter(k=>k.startsWith(prefix)).sort();return {objects:keys.map(k=>({key:k,size:store.get(k).length,uploaded:new Date(0)})),truncated:false};},
  async get(k){if(!store.has(k))return null;const v=store.get(k);return {body:v,size:v.length,httpMetadata:{contentType:'application/json'}};},
  async put(){writes.push('put')},async delete(){writes.push('delete')}};
const env={LUMEX_PAUSED:'true',LUMEX_AI_LAB_WORKER_TOKEN:TOK,MARKET_DATA:R2};
const call=(p,h={})=>worker.fetch(new Request('https://w.example'+p,{headers:h}),env);
let r=await call('/export/v1/list?prefix=paper-league/');assert.equal(r.status,401,'no token → 401');
r=await call('/export/v1/list?prefix=paper-league/',{authorization:'Bearer '+'x'.repeat(64)});assert.equal(r.status,401,'wrong token → 401');
r=await call('/export/v1/list?prefix=paper-league/',{authorization:'Bearer '+TOK});assert.equal(r.status,200);
let j=await r.json();assert.deepEqual(j.objects.map(o=>o.key),['paper-league/v1/signals.json','paper-league/v1/state.json']);assert.equal(j.cursor,null);
r=await call('/export/v1/object?key=paper-league/v1/state.json',{authorization:'Bearer '+TOK});assert.equal(r.status,200);assert.equal(await r.text(),'{"a":1}');
r=await call('/export/v1/object?key=../x',{authorization:'Bearer '+TOK});assert.equal(r.status,400);
r=await call('/export/v1/object?key=nope.json',{authorization:'Bearer '+TOK});assert.equal(r.status,404);
r=await call('/market-hub/v1/paper-league',{authorization:'Bearer '+TOK});assert.equal(r.status,503,'everything else stays paused');
r=await worker.fetch(new Request('https://w.example/export/v1/list',{method:'POST',headers:{authorization:'Bearer '+TOK}}),env);assert.equal(r.status,405);
assert.deepEqual(writes,[],'never writes or deletes');
assert.ok(!validKey('/abs')&&!validKey('a/../b')&&validKey('market-hub/pro50/rolling-v1.json'));
console.log('r2 export: 11 checks passed');
