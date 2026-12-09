/** P180 — GitHub's `schedule` trigger is best effort: in 24h (12/08–09) the BLS sidecar ran 2 of 12 times,
 * the chart-continuity monitor 3 of 96, the order-flow audit 3 of 288. The Worker's 5-minute cron now asks
 * GitHub to run these workflows when they are due, using the repository-scoped Actions token that already
 * dispatches the Binance and memecoin sidecars. The token is never stored, logged or returned. Read-only jobs only. */
const KEY='market-hub/diagnostics/github-dispatch-plan-v1.json';
export const PLAN=Object.freeze([
  {wf:'lumex-official-bls-sidecar.yml',every_min:120,why:'BLS 물가·고용 공식 자료'},
  {wf:'lumex-four-coin-chart-continuity.yml',every_min:60,why:'4개 코인 캔들 연속성 점검'},
  {wf:'lumex-order-flow-live-audit.yml',every_min:30,why:'체결 데이터 신선도 점검'},
  {wf:'lumex-data-freshness-sweep.yml',every_min:180,why:'전체 데이터 신선도 점검'},
  {wf:'lumex-public-data-audit.yml',every_min:360,why:'공개 데이터 점검'}
]);
const MAX_PER_TICK=2;
export function duePlan(state,now){
  return PLAN.filter(p=>{const last=Number(state?.[p.wf]?.last_ok_ms||0),tried=Number(state?.[p.wf]?.last_try_ms||0);
    return now-last>=(p.every_min-2)*60000&&now-tried>=10*60000;}).slice(0,MAX_PER_TICK);
}
export async function dispatchDue(env,now=Date.now(),{fetcher=fetch}={}){
  const token=env.LUMEX_GITHUB_DISPATCH_TOKEN;
  if(env.LUMEX_GITHUB_DISPATCH_FALLBACK!=='true'||typeof token!=='string'||token.length<30||!env.MARKET_DATA)
    return {ok:false,reason:'dispatch_not_configured'};
  let state={};try{state=(await (await env.MARKET_DATA.get(KEY))?.json())?.workflows||{}}catch{state={}}
  const due=duePlan(state,now),done=[];
  for(const p of due){
    let code=null;
    try{
      const res=await fetcher('https://api.github.com/repos/lghee/lumex-ai-research/actions/workflows/'+p.wf+'/dispatches',{
        method:'POST',headers:{authorization:'Bearer '+token,accept:'application/vnd.github+json','content-type':'application/json','user-agent':'LUMEX-Public-Collector/1.0'},
        body:JSON.stringify({ref:'main'}),signal:AbortSignal.timeout(10000)});
      code=res.status;
    }catch{code='transport_error'}
    const prev=state[p.wf]||{};
    state[p.wf]={...prev,last_try_ms:now,last_status:code,...(code===204?{last_ok_ms:now}:{}),fails:code===204?0:Number(prev.fails||0)+1};
    done.push({wf:p.wf,status:code});
  }
  if(done.length)try{await env.MARKET_DATA.put(KEY,JSON.stringify({schema:'lumex_github_dispatch_plan_v1',updated_ms:now,workflows:state}),{httpMetadata:{contentType:'application/json'}})}catch{}
  return {ok:true,dispatched:done};
}
export async function dispatchHealth(env,now=Date.now()){
  let d=null;try{d=await (await env.MARKET_DATA?.get(KEY))?.json()}catch{d=null}
  const configured=env.LUMEX_GITHUB_DISPATCH_FALLBACK==='true'&&typeof env.LUMEX_GITHUB_DISPATCH_TOKEN==='string'&&env.LUMEX_GITHUB_DISPATCH_TOKEN.length>=30;
  const rows=PLAN.map(p=>{const s=d?.workflows?.[p.wf]||{};const last=Number(s.last_ok_ms||0);
    return {workflow:p.wf,why:p.why,every_min:p.every_min,last_ok_ms:last||null,last_status:s.last_status??null,fails:Number(s.fails||0),
      late:!last||now-last>(p.every_min*2+10)*60000};});
  return {ok:configured&&rows.every(r=>!r.late),configured,workflows:rows,orders_enabled:false};
}

/** Phase 180: Cloudflare egress gets 403/451 from Binance's WebSocket; Binance events then come from the signed
 * GitHub sidecar. Say so instead of showing an endless "reconnecting" (the 30–60 min backoff is unchanged). */
export function annotateBinanceCoverage(body,gh,now){
  const b=body?.feeds?.binance;
  if(!b||!/^upgrade_http_(403|451)$/.test(String(b.error||'')))return body;
  const fresh=gh?.schema==='lumex_binance_github_public_sidecar_v1'&&gh.connected===true&&now-Number(gh.checked_ms||0)<=20*60000;
  return {...body,feeds:{...body.feeds,binance:{...b,state:fresh?'covered_by_github_sidecar':'blocked_on_cloudflare',
    covered_by:fresh?'github_actions_public_ws':null,covered_checked_ms:fresh?Number(gh.checked_ms):null}}};
}
