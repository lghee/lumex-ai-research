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
const shortMint=m=>String(m).slice(0,4)+'…'+String(m).slice(-4);
const num=(v,lo=0,hi=1e13)=>{const n=typeof v==='string'&&v.trim()!==''?Number(v):v;return typeof n==='number'&&Number.isFinite(n)&&n>=lo&&n<=hi?n:null;};
const sig=n=>n===null?null:Number(n.toPrecision(6));

function cleanPool(p,kind,now){
  if(!p||typeof p!=='object'||Array.isArray(p))throw Error('memecoin_pool_invalid');
  if(!B58.test(String(p.pool))||!B58.test(String(p.mint)))throw Error('memecoin_address_invalid');
  // Emoji-only or symbol-only names leave nothing after cleaning: show the token address instead of dropping data.
  const symbol=cleanLabel(p.symbol,16)||shortMint(p.mint);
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
  const symbol=cleanLabel(t.symbol,16)||shortMint(t.mint);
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
  // One malformed row is dropped and counted; it never blocks the rest of the batch.
  let dropped=0;const keep=(rows,fn)=>rows.flatMap(r=>{try{return [fn(r)]}catch{dropped++;return []}});
  const graduated=keep(body.graduated,p=>cleanPool(p,'graduated',now)),bonding=keep(body.bonding,p=>cleanPool(p,'bonding',now)),trades=keep(body.trades,t=>cleanTrade(t,now));
  const total=body.graduated.length+body.bonding.length+body.trades.length;
  if(total&&dropped>total/2)throw Error('memecoin_rows_mostly_invalid');
  return {run_id:String(body.run_id),checked_ms:checked,dropped_rows:dropped,
    graduated,bonding:bonding.sort((a,b)=>b.progress-a.progress),trades,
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
  const r=await storeClean(env.MARKET_DATA,clean,now);
  return r.ok?reply(r):reply(r,503);
}
/** Shared by the OIDC sidecar and the Worker's own cron. Older snapshots never overwrite newer ones. */
export async function storeClean(bucket,clean,now=Date.now()){
  let prev=null,old=[];
  try{prev=await (await bucket.get(LATEST))?.json()}catch{prev=null}
  if(prev&&prev.checked_ms>clean.checked_ms)return {ok:true,ignored:'older_replay',received:0};
  try{old=(await (await bucket.get(TRADES))?.json())?.trades||[]}catch{old=[]}
  const trades=mergeTrades(old,clean.trades,now);
  const state={checked_ms:clean.checked_ms,run_id:clean.run_id,graduated:clean.graduated,bonding:clean.bonding,sources:clean.sources,trades};
  try{
    await bucket.put(TRADES,JSON.stringify({trades}),{httpMetadata:{contentType:'application/json'}});
    await bucket.put(LATEST,JSON.stringify(publicView(state,now)),{httpMetadata:{contentType:'application/json'}});
    const back=await (await bucket.get(LATEST))?.json();
    if(back?.checked_ms!==clean.checked_ms)throw Error('readback');
  }catch{return {ok:false,error:'r2_write_or_readback_unavailable'}}
  return {ok:true,received:clean.trades.length,kept_24h:trades.length,graduated:clean.graduated.length,bonding:clean.bonding.length,orders_enabled:false};
}
/** Ops: last Worker cron result (status codes and counts only). */
export async function memecoinHealthRoute(request,env){
  let d=null;try{d=await (await env.MARKET_DATA?.get(PREFIX+'cron-status.json'))?.json()}catch{d=null}
  return reply({ok:true,cron:d||null},200);
}
export async function memecoinPublicRoute(request,env,now=Date.now()){
  if(request.method!=='GET')return reply({ok:false,error:'method_not_allowed'},405);
  let d=null;try{d=await (await env.MARKET_DATA?.get(LATEST))?.json()}catch{d=null}
  if(!d||d.schema!=='lumex_memecoin_radar_v1')return reply({ok:false,error:'memecoin_radar_warming_up'},503);
  d.stale=now-d.checked_ms>40*60000;
  return reply(d,200,'public, max-age=30');
}

/* ───────── Worker-native collector (GitHub's schedule is best effort: in this repo a 2-hourly job ran twice a day) ─────────
 * Same sources and filters as scripts/memecoin-radar-sidecar.py. Runs from the 5-minute cron every 10 minutes and skips when a
 * fresh snapshot (sidecar or earlier cron) is already stored. Every result still goes through parseMemecoinSidecar. */
const GT='https://api.geckoterminal.com/api/v2/networks/solana';
const RPC='https://api.mainnet-beta.solana.com';
const PUMP_PROGRAM='6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P';
const INITIAL_REAL_TOKEN=793100000000000n;
const QUOTES={So11111111111111111111111111111111111111112:'SOL',EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v:'USDC'};
const UA={'user-agent':'LUMEX public-data-research/1.0 (+https://github.com/lghee/lumex-ai-research)',accept:'application/json'};
const fnum=v=>{const n=Number(v);return v!==null&&v!==''&&Number.isFinite(n)?n:null;};
const isoMs=v=>{const t=Date.parse(String(v||''));return Number.isFinite(t)?t:null;};

export function poolRows(body,dexes){
  if(!body||!Array.isArray(body.data))return [];
  const tokens=new Map((body.included||[]).filter(t=>t?.type==='token').map(t=>[t.id,t.attributes||{}]));
  const out=[];
  for(const d of body.data){
    const rel=d?.relationships||{},dex=rel.dex?.data?.id;if(!dexes.includes(dex))continue;
    const a=d.attributes||{},baseId=rel.base_token?.data?.id||'',quoteId=rel.quote_token?.data?.id||'';
    const mint=baseId.replace(/^solana_/,''),tok=tokens.get(baseId)||{},tx=a.transactions?.h24||{},vol=a.volume_usd||{},chg=a.price_change_percentage||{};
    const r={pool:a.address,mint,dex,symbol:tok.symbol||String(a.name||'').split(' / ')[0],name:tok.name||'',quote:QUOTES[quoteId.replace(/^solana_/,'')]||'기타',
      price_usd:fnum(a.base_token_price_usd),fdv_usd:fnum(a.fdv_usd),reserve_usd:fnum(a.reserve_in_usd),vol_h1:fnum(vol.h1),vol_h6:fnum(vol.h6),vol_h24:fnum(vol.h24),
      chg_h1:fnum(chg.h1),chg_h24:fnum(chg.h24),buys_h24:tx.buys??null,sells_h24:tx.sells??null,buyers_h24:tx.buyers??null,sellers_h24:tx.sellers??null,created_ms:isoMs(a.pool_created_at)};
    if(B58.test(String(r.pool))&&B58.test(mint)&&r.vol_h24!==null&&r.price_usd!==null)out.push(r);
  }
  return out;
}
export function looksAlive(r,bonding){
  if((r.vol_h6||0)<300)return false;
  const sellers=r.sellers_h24||0,buyers=r.buyers_h24||0;
  if(sellers<10||buyers>15*sellers)return false;
  return bonding||(r.reserve_usd||0)>=20000;
}
/** Graduation progress from the bonding-curve account bytes (owner must be the Pump program). */
export function curveProgress(account){
  if(!account||account.owner!==PUMP_PROGRAM||!Array.isArray(account.data))return null;
  let raw;try{raw=Uint8Array.from(atob(account.data[0]),c=>c.charCodeAt(0))}catch{return null}
  if(raw.length<49)return null;
  const realToken=new DataView(raw.buffer).getBigUint64(24,true);
  const pct=100-Number(realToken*1000000n/INITIAL_REAL_TOKEN)/10000;
  return {progress:Math.max(0,Math.min(100,pct)),complete:raw[48]!==0};
}
export function dropBots(rows){
  const size=new Map(),wal=new Map(),farm=new Set();
  for(const r of rows){const k=Math.round(r.usd);size.set(k,(size.get(k)||0)+1);wal.set(r.wallet,(wal.get(r.wallet)||0)+1);}
  for(const side of ['buy','sell']){
    const g=rows.filter(r=>r.side===side).sort((a,b)=>a.usd-b.usd);
    for(let i=0,j=0;i<g.length;i++){while(g[i].usd>g[j].usd*1.006)j++;const w=g.slice(j,i+1);if(w.length>=4&&new Set(w.map(r=>r.wallet)).size>=3)w.forEach(r=>farm.add(r));}
  }
  return rows.filter(r=>size.get(Math.round(r.usd))<4&&wal.get(r.wallet)<8&&!farm.has(r));
}
export async function collectMemecoin(now=Date.now(),{fetcher=fetch,sleep=ms=>new Promise(r=>setTimeout(r,ms)),gap=2600}={}){
  const sources={geckoterminal:'ok',solana_rpc:'ok'},codes=[];let last=0;
  const gt=async path=>{
    for(let a=0;a<3;a++){
      const wait=last+gap-Date.now();if(wait>0)await sleep(wait);last=Date.now();
      try{
        const res=await fetcher(GT+path,{headers:UA,signal:AbortSignal.timeout(15000)});
        if(codes.length<16)codes.push(res.status);
        if(res.status===429&&a<2){await sleep(9000*(a+1));continue;}
        if(!res.ok)break;
        return await res.json();
      }catch(e){if(codes.length<16)codes.push(String(e?.name||'err').slice(0,20));break}
    }
    sources.geckoterminal='partial';return null;
  };
  const trending=await gt('/trending_pools?duration=1h&page=1&include=base_token');
  const uniq=rows=>{const seen=new Set();return rows.filter(r=>!seen.has(r.pool)&&seen.add(r.pool));};
  const swap=uniq([...poolRows(await gt('/dexes/pumpswap/pools?sort=h24_volume_usd_desc&page=1&include=base_token'),['pumpswap']),...poolRows(trending,['pumpswap'])]);
  let curve=uniq([...poolRows(await gt('/dexes/pump-fun/pools?sort=h24_volume_usd_desc&page=1&include=base_token'),['pump-fun']),
    ...poolRows(await gt('/dexes/pump-fun/pools?sort=h24_volume_usd_desc&page=2&include=base_token'),['pump-fun']),...poolRows(trending,['pump-fun'])]);
  const graduated=swap.filter(r=>looksAlive(r,false)).sort((a,b)=>(b.vol_h24||0)-(a.vol_h24||0)).slice(0,20);
  curve=curve.filter(r=>looksAlive(r,true)).slice(0,60);
  if(curve.length){
    try{
      const res=await fetcher(RPC,{method:'POST',headers:{...UA,'content-type':'application/json'},signal:AbortSignal.timeout(15000),
        body:JSON.stringify({jsonrpc:'2.0',id:1,method:'getMultipleAccounts',params:[curve.map(r=>r.pool),{encoding:'base64'}]})});
      const values=(await res.json())?.result?.value||[];
      curve.forEach((r,i)=>Object.assign(r,curveProgress(values[i])||{progress:null,complete:null}));
    }catch{sources.solana_rpc='partial';curve.forEach(r=>Object.assign(r,{progress:null,complete:null}));}
  }
  const bonding=curve.filter(r=>r.complete===false&&r.progress!==null).sort((a,b)=>b.progress-a.progress).slice(0,20);
  const busiest=[...graduated.slice(0,12),...bonding.slice(0,10)].sort((a,b)=>((b.vol_h1||0)*6+(b.vol_h6||0))-((a.vol_h1||0)*6+(a.vol_h6||0))).slice(0,8);
  let trades=[];
  for(const p of busiest){
    const body=await gt('/pools/'+p.pool+'/trades?trade_volume_in_usd_greater_than=1000');
    const rows=[];
    for(const t of body?.data||[]){
      const a=t?.attributes||{},usd=fnum(a.volume_in_usd),ts=isoMs(a.block_timestamp);
      if(a.is_anomalous||usd===null||usd<1000||ts===null||now-ts>DAY||!['buy','sell'].includes(a.kind)||!B58.test(String(a.tx_from_address))||!SIG.test(String(a.tx_hash)))continue;
      rows.push({tx:a.tx_hash,wallet:a.tx_from_address,pool:p.pool,mint:p.mint,symbol:p.symbol,dex:p.dex,side:a.kind,usd:Math.round(usd*100)/100,ts_ms:ts});
    }
    trades.push(...dropBots(rows));
  }
  const seen=new Set();trades=trades.filter(t=>{const k=t.tx+t.wallet+t.side;return !seen.has(k)&&seen.add(k);}).sort((a,b)=>b.ts_ms-a.ts_ms).slice(0,220);
  const keep=r=>({pool:r.pool,mint:r.mint,symbol:r.symbol,name:r.name,quote:r.quote,price_usd:r.price_usd,fdv_usd:r.fdv_usd,reserve_usd:r.reserve_usd,
    vol_h1:r.vol_h1,vol_h24:r.vol_h24,chg_h1:r.chg_h1,chg_h24:r.chg_h24,buys_h24:r.buys_h24,sells_h24:r.sells_h24,buyers_h24:r.buyers_h24,sellers_h24:r.sellers_h24,created_ms:r.created_ms});
  return {schema:'lumex_memecoin_radar_oidc_v1',run_id:String(now).slice(0,16),checked_ms:now,
    graduated:graduated.map(keep),bonding:bonding.map(r=>({...keep(r),progress:Math.round(r.progress*100)/100,complete:false})),trades,sources,
    _diag:{gt_codes:codes,swap_rows:swap.length,curve_rows:curve.length}};
}
/** Cron entry: every 10 minutes unless a snapshot newer than 8 minutes is already stored.
 * First choice: dispatch the GitHub sidecar (its runner IP is not shared, so GeckoTerminal answers; Cloudflare's shared
 * egress got 429 on 7 of 10 calls). Uses the existing repository-scoped Actions token; nothing about it is stored or logged.
 * Only when dispatch is not configured or fails does the Worker collect itself. Status kept for ops. */
export async function memecoinCron(env,now=Date.now(),opts={}){
  if(!env.MARKET_DATA)return {ok:false,reason:'r2_missing'};
  let prev=null;try{prev=await (await env.MARKET_DATA.get(LATEST))?.json()}catch{prev=null}
  if(prev?.checked_ms&&now-prev.checked_ms<8*60000)return {ok:true,skipped:'fresh_snapshot'};
  const token=env.LUMEX_GITHUB_DISPATCH_TOKEN,fetcher=opts.fetcher||fetch;
  if(env.LUMEX_GITHUB_DISPATCH_FALLBACK==='true'&&typeof token==='string'&&token.length>=30&&opts.direct!==true){
    let code=null;
    try{
      const res=await fetcher('https://api.github.com/repos/lghee/lumex-ai-research/actions/workflows/lumex-memecoin-radar-sidecar.yml/dispatches',{
        method:'POST',headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','user-agent':'LUMEX-Public-Collector/1.0'},
        body:JSON.stringify({ref:'main'}),signal:AbortSignal.timeout(10000)});
      code=res.status;
    }catch{code='transport_error'}
    const diag={schema:'lumex_memecoin_cron_v1',at_ms:now,ok:code===204,mode:'github_dispatch',dispatch_status:code,snapshot_age_min:prev?.checked_ms?Math.round((now-prev.checked_ms)/60000):null};
    try{await env.MARKET_DATA.put(PREFIX+'cron-status.json',JSON.stringify(diag),{httpMetadata:{contentType:'application/json'}})}catch{}
    if(code===204)return diag;
  }
  let body,status;const t0=Date.now();
  try{
    body=await collectMemecoin(now,opts);
    if(!body.graduated.length&&!body.bonding.length)throw Error('memecoin_no_pools');
    status=await storeClean(env.MARKET_DATA,parseMemecoinSidecar(body,Date.now()),Date.now());
  }catch(e){status={ok:false,error:String(e?.message||e).slice(0,60)}}
  const diag={schema:'lumex_memecoin_cron_v1',at_ms:now,mode:'worker_direct',ok:!!status?.ok,error:status?.error||null,received:status?.received??null,sources:body?.sources||null,
    took_ms:Date.now()-t0,gt_codes:body?._diag?.gt_codes||null,swap_rows:body?._diag?.swap_rows??null,curve_rows:body?._diag?.curve_rows??null};
  try{await env.MARKET_DATA.put(PREFIX+'cron-status.json',JSON.stringify(diag),{httpMetadata:{contentType:'application/json'}})}catch{}
  return diag;
}
