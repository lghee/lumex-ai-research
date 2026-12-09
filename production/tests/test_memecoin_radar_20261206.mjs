import assert from 'node:assert/strict';
import {parseMemecoinSidecar,mergeTrades,walletBoard,publicView,ingestMemecoinOidc,memecoinPublicRoute,cleanLabel} from '../src/memecoin-radar.mjs';
const NOW=Date.parse('2026-12-06T09:00:00Z');
const POOL='mD6c5bLKQpe6gQknpgSsB84WsVDbe6QbcSS865KPpts',MINT='7xjxNgbmnwqZEH7QTvmBUYBSraiBC23NesXdebHs7QyM';
const W1='BMMvwdb1Qn5E3j3Bx9gUWHDBMoH4hoviZEU9epEjE5vG',W2='HsycdM2AK3QKLpmJj84DY2adgwVQrgMaeyn6UMKGsnWS';
const TX='4SCf8v61UwHSdeac1c7qJnfgvEynvi99UpTS38ethxuw6mZxS4r7Np7mqxSyHdmcbmiCYeLNza9shEAz88cVDciH';
const pool=(x={})=>({pool:POOL,mint:MINT,symbol:'HEDGE',name:'Hedge',quote:'USDC',price_usd:0.0000044,fdv_usd:4451,reserve_usd:3535,
  vol_h1:50,vol_h24:189731,chg_h1:1,chg_h24:1.4,buys_h24:3268,sells_h24:2391,buyers_h24:90,sellers_h24:40,created_ms:NOW-86400000,...x});
const trade=(x={})=>({tx:TX,wallet:W1,pool:POOL,mint:MINT,symbol:'HEDGE',dex:'pump-fun',side:'buy',usd:2500,ts_ms:NOW-60000,...x});
const body=(x={})=>({schema:'lumex_memecoin_radar_oidc_v1',run_id:'47610000001',checked_ms:NOW,graduated:[pool()],
  bonding:[pool({progress:92.4,complete:false}),pool({progress:97.1,complete:false,symbol:'BEAR'})],trades:[trade()],sources:{geckoterminal:'ok',solana_rpc:'ok'},...x});
// parse + sanitising
const c=parseMemecoinSidecar(body(),NOW);
assert.equal(c.bonding[0].progress,97.1);assert.equal(c.bonding[0].dex,'pump-fun');assert.equal(c.graduated[0].dex,'pumpswap');
assert.equal(cleanLabel('<script>alert(1)</script>PEPE',16),'scriptalert1scri');
assert.equal(cleanLabel('\u0000DOGE‮',16),'DOGE');
for(const bad of [body({schema:'x'}),body({checked_ms:NOW-3600000}),body({trades:Array(241).fill(trade())}),
  body({graduated:[pool({pool:'x'})],bonding:[pool({progress:120,complete:false}),pool({progress:50,complete:true})],trades:[trade({side:'long'})]})])
  assert.throws(()=>parseMemecoinSidecar(bad,NOW));
// a single bad row is dropped, the rest is kept (2026-12-09: one emoji-only symbol blocked every run)
for(const [x,k] of [[{trades:[trade(),trade({usd:999})]},'trades'],[{trades:[trade(),trade({wallet:'0xabc'})]},'trades'],
  [{bonding:[pool({progress:92,complete:false}),pool({progress:120,complete:false})]},'bonding'],[{graduated:[pool(),pool(),pool({pool:'not-base58!'})]},'graduated']]){
  const r=parseMemecoinSidecar(body(x),NOW);assert.equal(r.dropped_rows,1);assert.equal(r[k].length,x[k].length-1);
}
const emo=parseMemecoinSidecar(body({graduated:[pool({symbol:'🐸🚀',name:'🐸'})],trades:[trade({symbol:'💎'})]}),NOW);
assert.equal(emo.graduated[0].symbol,'7xjx…7QyM');assert.equal(emo.trades[0].symbol,'7xjx…7QyM');assert.equal(emo.dropped_rows,0);
// rolling 24h
const t1=c.trades;const old=[{...t1[0],id:'old',ts_ms:NOW-25*3600000}];
const merged=mergeTrades([...old,...t1],t1,NOW);assert.equal(merged.length,1);
// wallet board
const many=[...t1,{...t1[0],id:'b',wallet:W2,usd:9000,side:'sell',symbol:'BEAR'},{...t1[0],id:'c',usd:1500}];
const wb=walletBoard(many);assert.equal(wb[0].wallet,W2);assert.equal(wb[1].buy_usd,4000);assert.equal(wb[1].trades,2);
const view=publicView({checked_ms:NOW,graduated:c.graduated,bonding:c.bonding,trades:many,sources:c.sources},NOW);
assert.equal(view.orders_enabled,false);assert.equal(view.keys_accepted,false);assert.equal(view.stats.trades_24h,3);assert.equal(view.stale,false);
assert.equal(publicView({...view,trades:many},NOW+41*60000).stale,true);
// end to end
const map=new Map();
const bucket={get:async k=>map.has(k)?{json:async()=>JSON.parse(map.get(k))}:null,put:async(k,v)=>{map.set(k,String(v))}};
const env={MARKET_DATA:bucket};
const req=b=>new Request('https://w/market-hub/v1/memecoin-radar-ingest',{method:'POST',headers:{authorization:'Bearer t'},body:JSON.stringify(b)});
const ok=async()=>({run_id:'47610000001'});
assert.equal((await memecoinPublicRoute(new Request('https://w/x'),env,NOW)).status,503);
assert.equal((await ingestMemecoinOidc(req(body()),env,async()=>null,NOW)).status,401);
assert.equal((await ingestMemecoinOidc(req(body({run_id:'47610000002'})),env,ok,NOW)).status,401);
let r=await (await ingestMemecoinOidc(req(body()),env,ok,NOW)).json();assert.equal(r.ok,true);assert.equal(r.kept_24h,1);
r=await (await ingestMemecoinOidc(req(body({checked_ms:NOW-60000})),env,ok,NOW)).json();assert.equal(r.ignored,'older_replay');
const pub=await (await memecoinPublicRoute(new Request('https://w/x'),env,NOW+60000)).json();
assert.equal(pub.schema,'lumex_memecoin_radar_v1');assert.equal(pub.trades.length,1);assert.equal(pub.bonding[0].symbol,'BEAR');
assert.equal((await ingestMemecoinOidc(new Request('https://w/x',{method:'POST',headers:{authorization:'Bearer t'},body:'x'.repeat(160001)}),env,ok,NOW)).status,413);
// bot clusters: 4 wallets buying ~US$7,06x in one pool are removed; a lone big buy stays
const {clusterIds}=await import('../src/memecoin-radar.mjs');
const farm=['A','B','C','D'].map((x,i)=>({...t1[0],id:'f'+i,wallet:W1.slice(0,-1)+x,usd:7060+i*3}));
const lone={...t1[0],id:'lone',usd:9000};
assert.deepEqual([...clusterIds([...farm,lone])].sort(),['f0','f1','f2','f3']);
assert.equal(clusterIds([farm[0],farm[1],farm[2],lone]).size,0); // 3 is not a cluster
assert.equal(clusterIds(farm.map(t=>({...t,wallet:W1}))).size,0); // one wallet repeating is handled by the sidecar
const pv=publicView({checked_ms:NOW,graduated:[],bonding:[],trades:[...farm,lone],sources:{}},NOW);
assert.equal(pv.trades.length,1);assert.equal(pv.scripted_removed_24h,4);assert.equal(pv.wallets.length,1);
// farms that split one total into different-size trades
const {farmWallets}=await import('../src/memecoin-radar.mjs');
const split=[['A',[3000,6381]],['B',[5000,4381]],['C',[2381,7000]]].flatMap(([x,us],k)=>us.map((u,i)=>({...t1[0],id:'s'+k+i,wallet:W1.slice(0,-1)+x,usd:u})));
assert.equal(farmWallets([...split,lone]).size,3);
assert.equal(farmWallets([...split.slice(0,4),lone]).size,0);
const pv2=publicView({checked_ms:NOW,graduated:[],bonding:[],trades:[...split,lone],sources:{}},NOW);
assert.equal(pv2.wallets.length,1);assert.equal(pv2.scripted_removed_24h,6);
console.log('memecoin radar: sanitising, 24h roll, wallet board, OIDC/run match, replay, R2 public view PASS');
