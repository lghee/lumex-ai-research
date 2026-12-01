// 주식 예약 작업 구동 + 주식 감시 (2026-12-01): call cadence, 404 back-off, bearer, record; stock data / jobs judges; emoji messages.
import assert from 'node:assert/strict';
import {stockJobsTick,shouldCall,LAST_KEY,ROUTE} from '../src/stock-jobs.mjs';
import {judgeStockData,judgeStockJobs,evaluate,siteMonitorTick,STATE_KEY} from '../src/site-monitor.mjs';
const MIN=60000,T0=Date.parse('2026-12-01T12:00:00Z');
const mk=()=>{const store=new Map();return {store,bucket:{get:async k=>store.has(k)?{json:async()=>JSON.parse(store.get(k))}:null,put:async(k,v)=>{store.set(k,String(v));}}};};

// cadence
assert.equal(shouldCall(null,T0),true);
assert.equal(shouldCall({at_ms:T0-30000,status:200},T0),false,'not twice in the same minute');
assert.equal(shouldCall({at_ms:T0-55000,status:200},T0),true);
assert.equal(shouldCall({at_ms:T0-5*MIN,status:404},T0),false,'old Core: wait 10 minutes');
assert.equal(shouldCall({at_ms:T0-5*MIN,status:401},T0),false,'old Core login gate: wait 10 minutes');
assert.equal(shouldCall({at_ms:T0-11*MIN,status:404},T0),true);

// tick: POST + bearer + record
const {store,bucket}=mk();const TOK='t'.repeat(64);const env={MARKET_DATA:bucket,LUMEX_AI_LAB_WORKER_TOKEN:TOK,LUMEX_SITE_URL:'https://example.test/'};
const calls=[];let reply={status:200,body:{ok:true,schema:'lumex_stock_jobs_v1',busy:false,ran:[{job:'fundamentals',ok:true,ms:812},{job:'ir',ok:false,ms:40}]}};
const f=async(url,init)=>{calls.push({url,init});if(reply==='timeout'){const e=new Error('t');e.name='TimeoutError';throw e;}return {status:reply.status,text:async()=>JSON.stringify(reply.body)};};
assert.deepEqual(await stockJobsTick({MARKET_DATA:bucket},T0,f),{ok:false,reason:'token_missing'});
let r=await stockJobsTick(env,T0,f);
assert.equal(r.ok,true);assert.equal(r.ran,2);
assert.equal(calls[0].url,'https://example.test'+ROUTE);assert.equal(calls[0].init.method,'POST');
assert.equal(calls[0].init.headers.authorization,'Bearer '+TOK);assert.equal(calls[0].init.headers['x-lumex-ops'],'Bearer '+TOK);
let last=JSON.parse(store.get(LAST_KEY));assert.equal(last.last_ok_ms,T0);assert.equal(last.fails,0);assert.deepEqual(last.ran[1],{job:'ir',ok:false,ms:40});
assert.equal((await stockJobsTick(env,T0+20000,f)).skipped,'recent_call');assert.equal(calls.length,1);
reply='timeout';r=await stockJobsTick(env,T0+MIN,f);assert.equal(r.ok,false);assert.equal(r.error,'timeout');
last=JSON.parse(store.get(LAST_KEY));assert.equal(last.last_ok_ms,T0,'a failed call keeps the last good time');assert.equal(last.fails,1);
reply={status:404,body:{code:'rest_no_route'}};r=await stockJobsTick(env,T0+2*MIN,f);assert.equal(r.status,404);
assert.equal((await stockJobsTick(env,T0+5*MIN,f)).skipped,'route_missing');

// judges
const N=T0;
assert.deepEqual(judgeStockData({updated_ms:N-4*MIN,radar:{ok:true}},{last_ok_ms:N-10*MIN},{at_ms:N-3*MIN,ok:true},N),{ok:true,detail:''});
let j=judgeStockData({updated_ms:N-40*MIN,radar:{ok:true}},{last_ok_ms:N-90*MIN},{at_ms:N-3*MIN,ok:false,reason:'no_basket'},N);
assert.equal(j.ok,false);assert.equal(j.detail,'시세 레이더 40분째 갱신 없음 · 신호 스캐너 1시간 30분째 계산 없음 · AI 봇 주식 계좌 멈춤(no_basket)');
assert.equal(judgeStockData(null,null,null,N).detail,'시세 레이더 기록 없음');
assert.equal(judgeStockJobs(null,null,N),null,'old Core + never called → unknown');
assert.equal(judgeStockJobs(null,{status:401,at_ms:N,last_ok_ms:null},N),null,'old Core never alerts');
assert.deepEqual(judgeStockJobs({stocks:{problems:[]}},{status:200,last_ok_ms:N-MIN},N),{ok:true,detail:''});
j=judgeStockJobs({stocks:{problems:['SEC 재무·공시 1시간째 멈춤']}},{status:0,error:'timeout',last_ok_ms:N-15*MIN},N);
assert.equal(j.detail,'Worker → 사이트 작업 호출 실패(응답 없음) · SEC 재무·공시 1시간째 멈춤');

// evaluate: two bad checks in a row → one emoji message; site check down → no pile-on
let e=evaluate({},{stock_data:{ok:false,detail:'시세 레이더 20분째 갱신 없음'}},N);assert.equal(e.messages.length,0,'first miss waits');
e=evaluate(e.state,{stock_data:{ok:false,detail:'시세 레이더 25분째 갱신 없음'}},N+5*MIN);
assert.match(e.messages[0],/^🚨 \[LUMEX 감시\] 주식 데이터 갱신 문제\n시세 레이더 25분째 갱신 없음/);
e=evaluate(e.state,{stock_data:{ok:true}},N+10*MIN);assert.match(e.messages[0],/^✅ \[LUMEX 감시\] 복구: 주식 데이터 갱신 정상/);
e=evaluate({},{api:{ok:false,detail:'HTTP 500'},stock_jobs:{ok:false,detail:'x'}},N);e=evaluate(e.state,{api:{ok:false,detail:'HTTP 500'},stock_jobs:{ok:false,detail:'x'}},N+5*MIN);
assert.deepEqual(Object.keys(e.state.incidents),['api'],'stock jobs not reported while the site check is down');

// full tick with the stock statuses in R2
{const {store,bucket}=mk();
  store.set('stock-hub/v1/status.json',JSON.stringify({updated_ms:N-50*MIN,radar:{ok:true,count:280}}));
  store.set('stock-scan/v1/status.json',JSON.stringify({updated_ms:N-MIN,last_ok_ms:N-MIN}));
  store.set('stock-league/v1/status.json',JSON.stringify({at_ms:N-2*MIN,ok:true}));
  store.set(LAST_KEY,JSON.stringify({at_ms:N-MIN,status:200,ok:true,last_ok_ms:N-MIN}));
  const health={ok:true,schema:'lumex_ops_health_v1',db_ok:true,scheduler:{state:'ok',age_s:30},accounts:{total:0,running:0,blocked:0,stale:0},
    stocks:{problems:['회사 IR 실적 일정 오류']},notify:{telegram:{bot_token:'bot1:AAA',chat_ids:['777']}}};
  const sent=[];const fx=async(url,init)=>{
    if(url.startsWith('https://api.telegram.org/')){sent.push(JSON.parse(init.body));return {status:200,text:async()=>'{"ok":true}'};}
    if(url.includes('/ops/health'))return {status:200,text:async()=>JSON.stringify(health)};
    return {status:200,text:async()=>'<html>'+'x'.repeat(1200)+'</html>'};};
  const E={MARKET_DATA:bucket,LUMEX_AI_LAB_WORKER_TOKEN:TOK,AUTO_STOCK_HUB:'true',AUTO_STOCK_LEAGUE:'true',AUTO_STOCK_JOBS:'true'};
  let x=await siteMonitorTick(E,N,fx);assert.deepEqual(x.open.sort(),['stock_data','stock_jobs']);assert.equal(sent.length,0);
  x=await siteMonitorTick(E,N+5*MIN,fx);assert.equal(sent.length,2);
  assert.match(sent.map(m=>m.text).join('\n'),/🚨 \[LUMEX 감시\] 주식 데이터 갱신 문제\n시세 레이더 55분째 갱신 없음/);
  assert.match(sent.map(m=>m.text).join('\n'),/🚨 \[LUMEX 감시\] 주식 예약 작업 문제\n회사 IR 실적 일정 오류/);
  assert.equal(sent[0].chat_id,'777');
  const st=JSON.parse(store.get(STATE_KEY));assert.ok(st.incidents.stock_data&&st.incidents.stock_jobs);}
console.log('stock jobs driver + stock monitor 20261201: all checks passed');
