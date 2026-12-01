// 주식 예약 작업 구동 (2026-12-01) — every minute from the Worker cron (AUTO_STOCK_JOBS).
// WordPress WP-Cron only runs when someone visits the site, so the stock jobs (SEC 재무·공시, 회사 IR 일정, 시장 체력 관측,
// 가상 신호 기록, 스캐너 보완 …) stopped for hours at night. The Worker now calls ONE exact POST route on the site with the
// shared Worker bearer; Core 0.7.80 runs only the jobs that are due and records who ran them. While the Worker keeps
// calling, WP-Cron skips the same jobs; if the Worker stops for 10 minutes, WP-Cron takes over again.
// No order, member or key data is sent or read. The last result is kept in R2 for the site monitor.
export const LAST_KEY='ops/stock-jobs/v1/last.json';
export const ROUTE='/wp-json/lumex/v1/ops/stock-jobs';
const MIN=60000, BACKOFF_MS=10*MIN, TIMEOUT_MS=55000;
// Core < 0.7.80 answers 404 (no route) or 401 (its login gate does not know the route yet): ask again in 10 minutes
const NOT_INSTALLED=new Set([401,403,404]);

/** Pure: should this minute call the site? */
export function shouldCall(last,now){
  if(!last)return true;
  if(NOT_INSTALLED.has(last.status)&&now-(last.at_ms||0)<BACKOFF_MS)return false;
  return now-(last.at_ms||0)>=50000;
}

export async function stockJobsTick(env,now=Date.now(),fetchImpl=fetch){
  if(!env?.MARKET_DATA)return {ok:false,reason:'r2_missing'};
  const token=typeof env.LUMEX_AI_LAB_WORKER_TOKEN==='string'&&env.LUMEX_AI_LAB_WORKER_TOKEN.length>=48?env.LUMEX_AI_LAB_WORKER_TOKEN:'';
  if(!token)return {ok:false,reason:'token_missing'};
  let last=null;try{const o=await env.MARKET_DATA.get(LAST_KEY);last=o?await o.json():null;}catch{last=null;}
  if(!shouldCall(last,now))return {ok:true,skipped:NOT_INSTALLED.has(last?.status)?'route_missing':'recent_call'};
  const site=String(env.LUMEX_SITE_URL||'https://lumexbot.com').replace(/\/+$/,'');
  const auth=`Bearer ${token}`,t0=Date.now();
  let status=0,body=null,error=null;
  try{
    const r=await fetchImpl(site+ROUTE,{method:'POST',headers:{authorization:auth,'x-lumex-ops':auth,accept:'application/json','content-type':'application/json','cache-control':'no-cache','user-agent':'LUMEX-StockJobs/1.0'},
      body:'{}',signal:AbortSignal.timeout(TIMEOUT_MS)});
    status=r.status;const text=await r.text();try{body=JSON.parse(text);}catch{body=null;}
  }catch(e){error=e?.name==='TimeoutError'||e?.name==='AbortError'?'timeout':'connect';}
  const ok=status===200&&body?.schema==='lumex_stock_jobs_v1';
  const ran=ok&&Array.isArray(body.ran)?body.ran.slice(0,12).map(x=>({job:String(x.job||'').slice(0,24),ok:x.ok===true,ms:Number(x.ms)||0})):[];
  const rec={at_ms:now,status,ok,error,ms:Date.now()-t0,busy:ok?!!body.busy:false,ran,
    last_ok_ms:ok?now:(last?.last_ok_ms||null),fails:ok?0:(Number(last?.fails)||0)+1};
  await env.MARKET_DATA.put(LAST_KEY,JSON.stringify(rec),{httpMetadata:{contentType:'application/json'}});
  return {ok,status,ran:ran.length,error};
}
