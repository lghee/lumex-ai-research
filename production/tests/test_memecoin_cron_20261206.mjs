import assert from 'node:assert/strict';
import {collectMemecoin,memecoinCron,curveProgress,poolRows,looksAlive,dropBots} from '../src/memecoin-radar.mjs';
const NOW=Date.parse('2026-12-06T10:15:00Z');
const MINT='7xjxNgbmnwqZEH7QTvmBUYBSraiBC23NesXdebHs7QyM',CURVE='mD6c5bLKQpe6gQknpgSsB84WsVDbe6QbcSS865KPpts',SWAPP='3QEjh8vMM5ohiKvoZ4zTuk3XXxxGT6dGYRwznktzENuM';
const W='BMMvwdb1Qn5E3j3Bx9gUWHDBMoH4hoviZEU9epEjE5v',TX='4SCf8v61UwHSdeac1c7qJnfgvEynvi99UpTS38ethxuw6mZxS4r7Np7mqxSyHdmcbmiCYeLNza9shEAz88cVDci';
const pool=(addr,dex,x={})=>({attributes:{address:addr,name:'HEDGE / SOL',base_token_price_usd:'0.0000044',fdv_usd:'4451',reserve_in_usd:x.res??'50000',
  volume_usd:{h1:'50',h6:x.h6??'900',h24:'189731'},price_change_percentage:{h1:'1',h24:'1.4'},pool_created_at:'2026-12-05T14:38:39Z',
  transactions:{h24:{buys:3268,sells:2391,buyers:x.buyers??90,sellers:x.sellers??40}}},
  relationships:{base_token:{data:{id:'solana_'+MINT}},quote_token:{data:{id:'solana_So11111111111111111111111111111111111111112'}},dex:{data:{id:dex}}}});
const page=rows=>({data:rows,included:[{id:'solana_'+MINT,type:'token',attributes:{symbol:'HEDGE',name:'Hedge'}}]});
// bonding account: real token 737144807082183 → 7.06%
const acc=new Uint8Array(206);const dv=new DataView(acc.buffer);dv.setBigUint64(24,737144807082183n,true);acc[48]=0;
const b64=Buffer.from(acc).toString('base64');
assert.equal(Math.round(curveProgress({owner:'6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',data:[b64,'base64']}).progress*100)/100,7.06);
assert.equal(curveProgress({owner:'11111111111111111111111111111111',data:[b64,'base64']}),null);
assert.equal(looksAlive(poolRows(page([pool(CURVE,'pump-fun',{buyers:1977,sellers:29})]),['pump-fun'])[0],true),false);
const trade=(i,usd,side='buy',wal=W+'ABCDEFGHJK'[i])=>({attributes:{tx_hash:TX+'ABCDEFGHJK'[i],tx_from_address:wal,kind:side,volume_in_usd:String(usd),block_timestamp:new Date(NOW-60000*(i+1)).toISOString(),is_anomalous:false}});
assert.equal(dropBots([1,2,3,4].map(i=>({usd:7060+i,wallet:'w'+i,side:'buy'}))).length,0);
let calls=[];
const fetcher=async(url,opt)=>{
  calls.push(url);
  const j=b=>new Response(JSON.stringify(b),{status:200});
  if(url.startsWith('https://api.mainnet-beta.solana.com'))return j({result:{value:[{owner:'6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P',data:[b64,'base64']}]}});
  if(url.includes('/trending_pools'))return new Response('{}',{status:429});
  if(url.includes('/dexes/pumpswap/'))return j(page([pool(SWAPP,'pumpswap')]));
  if(url.includes('/dexes/pump-fun/')&&url.includes('page=1'))return j(page([pool(CURVE,'pump-fun',{res:'3000'})]));
  if(url.includes('/dexes/pump-fun/'))return j(page([]));
  if(url.includes('/trades'))return j({data:[trade(0,2500),trade(1,9000,'sell'),trade(2,500),{attributes:{...trade(3,3000).attributes,is_anomalous:true}}]});
  return new Response('',{status:404});
};
const body=await collectMemecoin(NOW,{fetcher,sleep:async()=>{},gap:0});
assert.equal(body.graduated.length,1);assert.equal(body.bonding.length,1);assert.equal(body.bonding[0].progress,7.06);
assert.equal(body.sources.geckoterminal,'partial');// trending 429 three times
assert.ok(body.trades.every(t=>t.usd>=1000));assert.equal(new Set(body.trades.map(t=>t.tx)).size,body.trades.length);
assert.ok(calls.every(u=>u.startsWith('https://api.geckoterminal.com/')||u==='https://api.mainnet-beta.solana.com'));
// cron: stores, then skips while fresh
const map=new Map();
const bucket={get:async k=>map.has(k)?{json:async()=>JSON.parse(map.get(k))}:null,put:async(k,v)=>{map.set(k,String(v))}};
const env={MARKET_DATA:bucket};
const d1=await memecoinCron(env,Date.now(),{fetcher,sleep:async()=>{},gap:0});
assert.equal(d1.ok,true,JSON.stringify(d1));
const pub=JSON.parse(map.get('market-hub/memecoin-radar/v1/latest.json'));assert.equal(pub.schema,'lumex_memecoin_radar_v1');assert.equal(pub.orders_enabled,false);
assert.equal((await memecoinCron(env,Date.now()+60000,{fetcher})).skipped,'fresh_snapshot');
// outage is recorded, nothing overwritten
const m2=new Map();const b2={get:async k=>m2.has(k)?{json:async()=>JSON.parse(m2.get(k))}:null,put:async(k,v)=>{m2.set(k,String(v))}};
const d2=await memecoinCron({MARKET_DATA:b2},Date.now(),{fetcher:async()=>new Response('',{status:503}),sleep:async()=>{},gap:0});
assert.equal(d2.ok,false);assert.equal(d2.error,'memecoin_no_pools');assert.equal(m2.has('market-hub/memecoin-radar/v1/latest.json'),false);
// dispatch first when the repository token is configured; token never stored
const m3=new Map();const b3={get:async k=>m3.has(k)?{json:async()=>JSON.parse(m3.get(k))}:null,put:async(k,v)=>{m3.set(k,String(v))}};
let seen=null;const disp=async(u,o)=>{seen={u,auth:o.headers.authorization,body:o.body};return new Response(null,{status:204});};
const tok='ghs_'+'x'.repeat(40);
const d3=await memecoinCron({MARKET_DATA:b3,LUMEX_GITHUB_DISPATCH_FALLBACK:'true',LUMEX_GITHUB_DISPATCH_TOKEN:tok},Date.now(),{fetcher:disp});
assert.equal(d3.mode,'github_dispatch');assert.equal(d3.ok,true);
assert.equal(seen.u,'https://api.github.com/repos/lghee/lumex-ai-research/actions/workflows/lumex-memecoin-radar-sidecar.yml/dispatches');
assert.equal(JSON.parse(seen.body).ref,'main');assert.ok(![...m3.values()].some(v=>v.includes(tok)));
// dispatch refused → Worker collects itself
const d4=await memecoinCron({MARKET_DATA:b3,LUMEX_GITHUB_DISPATCH_FALLBACK:'true',LUMEX_GITHUB_DISPATCH_TOKEN:tok},Date.now(),
  {fetcher:async(u,o)=>u.startsWith('https://api.github.com')?new Response(null,{status:403}):fetcher(u,o),sleep:async()=>{},gap:0});
assert.equal(d4.mode,'worker_direct');assert.equal(d4.ok,true,JSON.stringify(d4));
console.log('memecoin Worker cron: parsers, curve bytes, bot farms, 429 partial, fixed hosts only, store/skip, outage PASS');
