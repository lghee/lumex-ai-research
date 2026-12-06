/** 밈코인 고래 레이더 — read-only Pump.fun · PumpSwap observations.
 * A GitHub-hosted sidecar (OIDC, exact workflow) reads GeckoTerminal's public on-chain API and Solana RPC
 * bonding-curve accounts every ~10 minutes. The Worker validates, keeps a rolling 24h set of large trades,
 * and serves one public JSON. No wallets, keys or orders: nothing here can trade. */
const PREFIX='market-hub/memecoin-radar/v1/';
const LATEST=PREFIX+'latest.json';
const TRADES=PREFIX+'trades-24h.json';
const DAY=86400000;
const B58=/^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const SIG=/^[1-9A-HJ-NP-Za-km-z]{64,90}$/;
const reply=(value,status=200,cache='no-store')=>Response.json(value,{status,headers:{'cache-control':cache,'x-content-type-options':'nosniff','access-control-allow-origin':'*'}});

/** Memecoin names are user-made: keep letters, digits and a few marks, never markup or control characters. */
export function cleanLabel(v,max){
  if(typeof v!=='string')return '';
  const s=v.normalize('NFKC').replace(/[^\p{L}\p{N} $._+&'-]/gu,'').replace(/\s+/g,' ').trim();
  return s.slice(0,max);
}
const num=(v,lo=0,hi=1e13)=>{const n=typeof v==='string'&&v.trim()!==''?Number(v):v;return typeof n==='number'&&Number.isFinite(n)&&n>=lo&&n<=hi?n:null;};
const sig=n=>n===null?null:Number(n.toPrecision(6));

function cleanPool(p,kind,now){
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('memecoin_pool_invalid');
  if(!B58.test(String(p.pool))||!B58.test(String(p.mint)))throw Error('memecoin_address_invalid');
  const symbol=cleanLabel(p.symbol,16);if(!symbol)throw Error('memecoin_symbol_invalid');
  const out={pool:p.pool,mint:p.mint,symbol,name:cleanLabel(p.name,40)||symbol,
    dex:kind==='bonding'?'pump-fun':'pumpswap',quote:['SOL','USDC'].includes(p.quote)?p.quote:'기타',
    price_usd:sig(num(p.price_usd,0,1e7)),fdv_usd:sig(num(p.fdv_usd,0,1e12)),reserve_usd:sig(num(p.reserve_usd,0,1e11)),
    vol_h1:sig(num(p.vol_h1)),vol_h24:sig(num(p.vol_h24)),chg_h1:sig(num(p.chg_h1,-100,1e6)),chg_h24:sig(num(p.chg_h24,-100,1e7)),
    buys_h24:num(p.buys_h24,0,1e8),sells_h24:num(p.sells_h24,0,1e8),buyers_h24:num(p.buyers_h24,0,1e8),sellers_h24:num(p.sellers_h24,0,1e8),
    created_ms:num(p.created_ms,1.6e12,now+60000)};
  if(out.vol_h24===null||out.price_usd===null)throw Error('memecoin_pool_numbers_invalid');
  if(kind==='bonding'){
    const pr=num(p.progress,0,100);if(pr===null||p.complete!==false)throw Error('memecoin_progress_invalid');
    out.progress=Math.round(pr*10)/10;
  }
  return out;
}
function cleanTrade(t,now){
  if(!t||typeof t!=='object'||Array.isArray(t))throw Error('memecoin_trade_invalid');
  const usd=num(t.usd,1000,5e7),ts=num(t.ts_ms,now-26*3600000,now+120000);
  if(!SIG.test(String(t.tx))||!B58.test(String(t.wallet))||!B58.test(String(t.pool))||!B58.test(String(t.mint))||
     !['buy','sell'].includes(t.side)||usd===null||ts===null)throw Error('memecoin_trade_fields_invalid');
  const symbol=cleanLabel(t.symbol,16);if(!symbol)throw Error('memecoin_trade_symbol_invalid');
  return {id:t.tx+':'+t.wallet+':'+t.side+':'+Math.round(usd),tx:t.tx,wallet:t.wallet,pool:t.pool,mint:t.mint,symbol,
    dex:t.dex==='pump-fun'?'pump-fun':'pumpswap',side:t.side,usd:Math.round(usd),ts_ms:ts};
}
export function parseMemecoinSidecar(body,now=Date.now()){
  if(!body||body.schema!=='lumex_memecoin_radar_oidc_v1')throw Error('memecoin_schema_invalid');
  if(!/^\d{5,16}$/.test(String(body.run_id)))throw Error('memecoin_run_invalid');
  const checked=num(body.checked_ms,now-15*60000,now+60000);if(checked===null)throw Error('memecoin_checked_invalid');
  if(!Array.isArray(body.graduated)||!Array.isArray(body.bonding)||!Array.isArray(body.trades)||
     body.graduated.length>24||body.bonding.length>24||body.trades.length>240)throw Error('memecoin_sizes_invalid');
  const sources=body.sources&&typeof body.sources==='object'?body.sources:{};
  return {run_id:String(body.run_id),checked_ms:checked,
    graduated:body.graduated.map(p=>cleanPool(p,'graduated',now)),
    bonding:body.bonding.map(p=>cleanPool(p,'bonding',now)).sort((a,b)=>b.progress-a.progress),
    trades:body.trades.map(t=>cleanTrade(t,now)),
    sources:{geckoterminal:sources.geckoterminal==='ok'?'ok':'partial',solana_rpc:sources.solana_rpc==='ok'?'ok':'partial'}};
}
/** Rolling 24h: dedupe, newest first, cap. */
export function mergeTrades(old,fresh,now){
  const map=new Map();
  for(const t of [...(Array.isArray(old)?old:[]),...fresh])if(t&&typeof t.id==='string'&&now-t.ts_ms<=DAY&&t.ts_ms<=now+120000)map.set(t.id,t);
  return [...map.values()].sort((a,b)=>b.ts_ms-a.ts_ms).slice(0,900);
}
/** Scripted volume: in one pool and side, 4+ trades from 3+ wallets within 0.6% of the same size.
 * Real buyers rarely line up like that; bot farms do (e.g. a dozen wallets each buying ~US$7,06x). */
export function clusterIds(trades){
  const out=new Set(),groups=new Map();
  for(const t of trades){const k=t.pool+'|'+t.side;(groups.get(k)||groups.set(k,[]).get(k)).push(t);}
  for(const g of groups.values()){
    g.sort((a,b)=>a.usd-b.usd);
    for(let i=0,j=0;i<g.length;i++){
      while(g[i].usd>g[j].usd*1.006)j++;
      const win=g.slice(j,i+1);
      if(win.length>=4&&new Set(win.map(t=>t.wallet)).size>=3)for(const t of win)out.add(t.id);
    }
  }
  return out;
}
/** Farms also split one size into several trades: 3+ wallets on the same token whose 24h buy (or sell) totals
 * sit within 0.6% of each other are one operator, not separate whales. */
export function farmWallets(trades){
  const tot=new Map();
  for(const t of trades){const k=t.wallet+'|'+t.mint;const r=tot.get(k)||{wallet:t.wallet,mint:t.mint,buy:0,sell:0};r[t.side]+=t.usd;tot.set(k,r);}
  const out=new Set();
  for(const side of ['buy','sell']){
    const by=new Map();
    for(const r of tot.values())if(r[side]>=1000)(by.get(r.mint)||by.set(r.mint,[]).get(r.mint)).push(r);
    for(const g of by.values()){
      g.sort((a,b)=>a[side]-b[side]);
      for(let i=0,j=0;i<g.length;i++){
        while(g[i][side]>g[j][side]*1.006)j++;
        if(i-j+1>=3)for(const r of g.slice(j,i+1))out.add(r.wallet);
      }
    }
  }
  return out;
}
/** Wallets LUMEX saw making US$1,000+ trades in the last 24h. Only what was observed, never a full portfolio. */
export function walletBoard(trades){
  const w=new Map();
  for(const t of trades){
    const r=w.get(t.wallet)||{wallet:t.wallet,buy_usd:0,sell_usd:0,trades:0,symbols:[],last_ms:0};
    r[t.side==='buy'?'buy_usd':'sell_usd']+=t.usd;r.trades++;r.last_ms=Math.max(r.last_ms,t.ts_ms);
    if(!r.symbols.includes(t.symbol)&&r.symbols.length<4)r.symbols.push(t.symbol);
    w.set(t.wallet,r);
  }
  return [...w.values()].sort((a,b)=>(b.buy_usd+b.sell_usd)-(a.buy_usd+a.sell_usd)).slice(0,20);
}
export function publicView(state,now=Date.now()){
  const recent=state.trades.filter(t=>now-t.ts_ms<=DAY),bots=clusterIds(recent);
  const kept=recent.filter(t=>!bots.has(t.id)),farms=farmWallets(kept);
  const trades=kept.filter(t=>!farms.has(t.wallet));
  const buy=trades.filter(t=>t.side==='buy').reduce((s,t)=>s+t.usd,0),sell=trades.filter(t=>t.side==='sell').reduce((s,t)=>s+t.usd,0);
  return {ok:true,schema:'lumex_memecoin_radar_v1',source:'GeckoTerminal on-chain API · Solana RPC',
    checked_ms:state.checked_ms,stale:now-state.checked_ms>40*60000,
    graduated:state.graduated,bonding:state.bonding,trades:trades.slice(0,150),wallets:walletBoard(trades),
    stats:{trades_24h:trades.length,buy_usd_24h:buy,sell_usd_24h:sell,wallets_24h:new Set(trades.map(t=>t.wallet)).size},
    min_trade_usd:1000,scripted_removed_24h:recent.length-trades.length,sources:state.sources,orders_enabled:false,keys_accepted:false};
}
export async function ingestMemecoinOidc(request,env,verifyOidc,now=Date.now()){
  if(request.method!=='POST')return reply({ok:false,error:'method_not_allowed'},405);
  if(!env.MARKET_DATA)return reply({ok:false,error:'r2_unavailable'},503);
  const auth=request.headers.get('authorization')||'';
  if(!auth.startsWith('Bearer ')||auth.length>16000)return reply({ok:false,error:'unauthorized'},401);
  const claim=await verifyOidc(auth.slice(7),now);
  if(!claim)return reply({ok:false,error:'github_oidc_not_authorized'},401);
  const text=await request.text();
  if(text.length>160000)return reply({ok:false,error:'request_oversize'},413);
  let body;try{body=JSON.parse(text)}catch{return reply({ok:false,error:'bad_json'},400)}
  if(String(body?.run_id)!==claim.run_id)return reply({ok:false,error:'oidc_run_mismatch'},401);
  let clean;try{clean=parseMemecoinSidecar(body,now)}catch(e){return reply({ok:false,error:String(e?.message||'memecoin_payload_invalid').slice(0,55)},400)}
  const bucket=env.MARKET_DATA;
  let prev=null,old=[];
  try{prev=await (await bucket.get(LATEST))?.json()}catch{prev=null}
  if(prev&&prev.checked_ms>clean.checked_ms)return reply({ok:true,ignored:'older_replay',received:0});
  try{old=(await (await bucket.get(TRADES))?.json())?.trades||[]}catch{old=[]}
  const trades=mergeTrades(old,clean.trades,now);
  const state={checked_ms:clean.checked_ms,run_id:clean.run_id,graduated:clean.graduated,bonding:clean.bonding,sources:clean.sources,trades};
  try{
    await bucket.put(TRADES,JSON.stringify({trades}),{httpMetadata:{contentType:'application/json'}});
    await bucket.put(LATEST,JSON.stringify(publicView(state,now)),{httpMetadata:{contentType:'application/json'}});
    const back=await (await bucket.get(LATEST))?.json();
    if(back?.checked_ms!==clean.checked_ms)throw Error('readback');
  }catch{return reply({ok:false,error:'r2_write_or_readback_unavailable'},503)}
  return reply({ok:true,received:clean.trades.length,kept_24h:trades.length,graduated:clean.graduated.length,bonding:clean.bonding.length,orders_enabled:false});
}
export async function memecoinPublicRoute(request,env,now=Date.now()){
  if(request.method!=='GET')return reply({ok:false,error:'method_not_allowed'},405);
  let d=null;try{d=await (await env.MARKET_DATA?.get(LATEST))?.json()}catch{d=null}
  if(!d||d.schema!=='lumex_memecoin_radar_v1')return reply({ok:false,error:'memecoin_radar_warming_up'},503);
  d.stale=now-d.checked_ms>40*60000;
  return reply(d,200,'public, max-age=30');
}
