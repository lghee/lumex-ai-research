/* Temporary research (2026-12-01): LUMEX stock virtual-trade rule — baseline vs variants on Bybit perp bars served by our
 * Worker (/stock-hub/v1/candles, 500 bars). Costs per fill: fee 0.055% + slippage 0.05%. In-sample = first 2/3 of each
 * symbol's bars, out-of-sample = last 1/3. Nothing here is shown to users. */
import fs from 'node:fs';
const HUB='https://lumex-ai-research2.kpiplus195.workers.dev/stock-hub/v1';
const COST=0.00105; // per fill (fee 0.055% + slip 0.05%)
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function getJ(u){for(let k=0;k<2;k++){try{const r=await fetch(u,{headers:{'user-agent':'lumex-research'},signal:AbortSignal.timeout(30000)});const j=await r.json().catch(()=>null);if(r.ok&&j)return j;if(r.status===503){await sleep(3000);continue}return j}catch(e){await sleep(2000)}}return null}
const fin=Number.isFinite;
/* exact copies of the chart's indicator math (stock-studies-0830.js) */
const ema=(v,n)=>{const k=2/(n+1);let e=null;const o=[];for(let i=0;i<v.length;i++){if(i<n-1){o.push(null);continue}
   if(e===null){let s=0;for(let j=i-n+1;j<=i;j++)s+=v[j];e=s/n}else e+=k*(v[i]-e);o.push(e)}return o};
function rsi(c,n=14){const o=Array(c.length).fill(null);if(c.length<=n)return o;let up=0,dn=0;
  for(let i=1;i<=n;i++){const d=c[i]-c[i-1];up+=Math.max(d,0);dn+=Math.max(-d,0)}up/=n;dn/=n;const v=()=>dn===0?(up===0?50:100):100-100/(1+up/dn);o[n]=v();
  for(let i=n+1;i<c.length;i++){const d=c[i]-c[i-1];up=(up*(n-1)+Math.max(d,0))/n;dn=(dn*(n-1)+Math.max(-d,0))/n;o[i]=v()}return o}
function atr(b,n=14){const o=Array(b.length).fill(null);if(b.length<n+1)return o;const tr=i=>Math.max(b[i].high-b[i].low,Math.abs(b[i].high-b[i-1].close),Math.abs(b[i].low-b[i-1].close));
  let v=0;for(let i=1;i<=n;i++)v+=tr(i);v/=n;o[n]=v;for(let i=n+1;i<b.length;i++){v=(v*(n-1)+tr(i))/n;o[i]=v}return o}
/* Same engine as the chart (stock-studies-0830.js virtualTrades) with knobs. p: {sl,tp1,tpPart,rsiGate,trend200,volMult,session,longOnly,htf}
 * Returns closed trades with gross/net return and entry time. */
function replay(bars,p,ctx={}){
  const c=bars.map(b=>b.close),fast=ema(c,20),slow=ema(c,50),s200=ema(c,200),strength=rsi(c),risk=atr(bars);
  const vavg=bars.map((_,i)=>i<20?null:bars.slice(i-20,i).reduce((a,b)=>a+b.volume,0)/20);
  const trades=[];let pos=null,pending=null;const last=bars.length-1;
  const cross=i=>fin(fast[i-1])&&fin(slow[i-1])&&fin(fast[i])&&fin(slow[i])?(fast[i-1]<=slow[i-1]&&fast[i]>slow[i]?1:fast[i-1]>=slow[i-1]&&fast[i]<slow[i]?-1:0):0;
  const close=(bar,price,type)=>{pos.acc+=pos.d*(price/pos.entry-1)*pos.rem;pos.cost+=COST*pos.rem;trades.push({t:pos.t,d:pos.d,gross:pos.acc,net:pos.acc-pos.cost,type,bars:bar.i-pos.i});pos=null};
  for(let i=51;i<=last;i++){
    const bar={...bars[i],i};let closedNow=false;
    if(pending){const q=pending;pending=null;
      if(q.exit&&pos)close(bar,bar.open,'exit');
      if(q.enter){const e=bar.open;pos={d:q.enter,entry:e,sl:e-q.enter*q.unit*p.sl,tp1:e+q.enter*q.unit*p.tp1,t1:false,rem:1,acc:0,cost:COST,t:bars[i].time,i}}}
    if(pos){const d=pos.d;
      if(d>0?bar.low<=pos.sl:bar.high>=pos.sl){close(bar,pos.sl,pos.t1?'be':'sl');closedNow=true}
      else if(!pos.t1&&(d>0?bar.high>=pos.tp1:bar.low<=pos.tp1)){const part=p.tpPart;pos.acc+=d*(pos.tp1/pos.entry-1)*part;pos.cost+=COST*part;pos.rem=1-part;pos.t1=true;pos.sl=p.be?pos.entry:pos.sl;if(pos.rem<=0){trades.push({t:pos.t,d,gross:pos.acc,net:pos.acc-pos.cost,type:'tp',bars:i-pos.i});pos=null;closedNow=true}}}
    const x=cross(i);if(!x||closedNow||i===last)continue;
    let ok=fin(risk[i])&&risk[i]>0&&(x>0?fin(strength[i])&&strength[i]>=p.rsiGate:fin(strength[i])&&strength[i]<=100-p.rsiGate);
    if(ok&&p.trend200)ok=fin(s200[i])&&(x>0?c[i]>s200[i]:c[i]<s200[i]);
    if(ok&&p.volMult)ok=fin(vavg[i])&&vavg[i]>0&&bars[i].volume>=p.volMult*vavg[i];
    if(ok&&p.session&&ctx.inSession)ok=ctx.inSession(bars[i+1]?.time??0);
    if(ok&&p.longOnly)ok=x>0;
    if(ok&&p.htf&&ctx.htfDir)ok=ctx.htfDir(bars[i].time)===x;
    if(pos&&x===-pos.d){pending={exit:true,enter:ok?x:0,unit:risk[i]};continue}
    if(!pos&&ok)pending={exit:false,enter:x,unit:risk[i]};
  }
  return trades;
}
function stats(tr){const n=tr.length;if(!n)return {n:0};const w=tr.filter(t=>t.net>0);const gp=w.reduce((a,t)=>a+t.net,0),gl=-tr.filter(t=>t.net<=0).reduce((a,t)=>a+t.net,0);
  let eq=0,peak=0,dd=0;for(const t of [...tr].sort((a,b)=>a.t-b.t)){eq+=t.net;peak=Math.max(peak,eq);dd=Math.max(dd,peak-eq)}
  return {n,win:+(w.length/n*100).toFixed(1),avg:+(tr.reduce((a,t)=>a+t.net,0)/n*100).toFixed(3),sum:+(tr.reduce((a,t)=>a+t.net,0)*100).toFixed(1),pf:gl>0?+(gp/gl).toFixed(2):null,gross_avg:+(tr.reduce((a,t)=>a+t.gross,0)/n*100).toFixed(3),dd_sum:+(dd*100).toFixed(1)}}
const BASE={sl:1,tp1:1,tpPart:.5,be:true,rsiGate:50,trend200:false,volMult:0,session:false,longOnly:false,htf:false};
const V={
  base:{},
  trend200:{trend200:true},
  htf4h:{htf:true},
  sl15_tp15:{sl:1.5,tp1:1.5},
  sl1_tp2:{tp1:2},
  sl15_tp2:{sl:1.5,tp1:2},
  sl2_tp3:{sl:2,tp1:3},
  vol12:{volMult:1.2},
  rsi55:{rsiGate:55},
  session:{session:true},
  long_only:{longOnly:true},
  trend_sl15_tp2:{trend200:true,sl:1.5,tp1:2},
  htf_sl15_tp2:{htf:true,sl:1.5,tp1:2},
  htf_trend_sl15_tp2:{htf:true,trend200:true,sl:1.5,tp1:2},
  trend_vol_sl15_tp2:{trend200:true,volMult:1.2,sl:1.5,tp1:2},
  htf_sl2_tp3:{htf:true,sl:2,tp1:3},
  no_partial:{tp1:99},
  htf_no_partial_sl2:{htf:true,tp1:99,sl:2},
  trend_no_partial_sl2:{trend200:true,tp1:99,sl:2},
  htf_trend_sl2_tp3:{htf:true,trend200:true,sl:2,tp1:3},
  trend_sl2_tp3:{trend200:true,sl:2,tp1:3},
};
const radar=await getJ(HUB+'/radar');
const items=(radar?.items||[]).filter(x=>x.ranked&&(x.turnover_24h_usd||0)>=Number(process.env.MINTURN||3e5)).sort((a,b)=>(b.turnover_24h_usd||0)-(a.turnover_24h_usd||0)).slice(0,Number(process.env.MAXSYM||140));
console.log('symbols',items.length);
const data={};let miss=[];
async function load(sym,iv){const j=await getJ(`${HUB}/candles?symbol=${sym}&interval=${iv}&prefer=store`);if(!j?.ok||!Array.isArray(j.bars))return null;
  return {bars:j.bars.filter(b=>b.closed!==false).map(b=>({time:Math.floor(b.t/1000),open:b.o,high:b.h,low:b.l,close:b.c,volume:b.v})),sessions:j.regular_sessions||[]}}
for(let k=0;k<items.length;k+=6){
  await Promise.all(items.slice(k,k+6).map(async x=>{const [h4,h1]=await Promise.all([load(x.symbol,'240'),load(x.symbol,'60')]);
    if(!h4||!h1)miss.push(x.symbol);data[x.symbol]={ticker:x.ticker,type:x.type,turn:x.turnover_24h_usd,h4,h1};}));
  console.log('loaded',Math.min(k+6,items.length),'missing',miss.length);
}
// second pass for warming symbols
for(const s of miss){await sleep(1500);const [h4,h1]=await Promise.all([load(s,'240'),load(s,'60')]);if(h4)data[s].h4=h4;if(h1)data[s].h1=h1}
const out={generated:new Date().toISOString(),cost_per_fill_pct:COST*100,symbols:0,bars:{},variants:{}};
for(const iv of ['h4','h1']){
  out.loaded={symbols:Object.keys(data).length,missing:miss.length};out.variants[iv]={};let nsym=0,first=Infinity,lastT=0;
  const per={};
  for(const [sym,d] of Object.entries(data)){
    const B=d[iv];if(!B||B.bars.length<120)continue;nsym++;first=Math.min(first,B.bars[0].time);lastT=Math.max(lastT,B.bars.at(-1).time);
    const sess=B.sessions.map(([a,b])=>[a/1000,b/1000]);const inSession=t=>sess.some(([a,b])=>t>=a&&t<b);
    // higher timeframe direction: for h1 use 4H EMA20 vs EMA50 of the last CLOSED 4H bar; for h4 use daily proxy = EMA50 vs EMA200 on 4H
    let htfDir=null;
    if(iv==='h1'&&d.h4){const c4=d.h4.bars.map(b=>b.close),f4=ema(c4,20),s4=ema(c4,50);htfDir=t=>{let j=-1;for(let k=0;k<d.h4.bars.length;k++){if(d.h4.bars[k].time+14400<=t)j=k;else break}return j>=0&&fin(f4[j])&&fin(s4[j])?(f4[j]>s4[j]?1:-1):0}}
    if(iv==='h4'){const c=B.bars.map(b=>b.close),f=ema(c,50),s=ema(c,200);const idx=new Map(B.bars.map((b,k)=>[b.time,k]));htfDir=t=>{const k=idx.get(t);return k!==undefined&&fin(f[k])&&fin(s[k])?(f[k]>s[k]?1:-1):0}}
    const cut=B.bars[Math.floor(B.bars.length*2/3)].time;
    for(const [name,v] of Object.entries(V)){const p={...BASE,...v};const tr=replay(B.bars,p,{inSession,htfDir});
      (per[name]??={is:[],oos:[],all:[]});for(const t of tr){per[name].all.push({...t,sym});(t.t<cut?per[name].is:per[name].oos).push({...t,sym})}}
  }
  out.bars[iv]={symbols:nsym,from:new Date(first*1000).toISOString(),to:new Date(lastT*1000).toISOString()};
  for(const [name,x] of Object.entries(per)){out.variants[iv][name]={all:stats(x.all),in_sample:stats(x.is),out_of_sample:stats(x.oos),
    by_type:{stock:stats(x.all.filter(t=>data[t.sym].type!=='ETF')),etf:stats(x.all.filter(t=>data[t.sym].type==='ETF'))},
    exits:Object.fromEntries(['tp','sl','be','exit'].map(k=>[k,x.all.filter(t=>t.type===k).length])),
    symbols_positive:(()=>{const m={};for(const t of x.all)m[t.sym]=(m[t.sym]||0)+t.net;const v=Object.values(m);return v.length?+(v.filter(z=>z>0).length/v.length*100).toFixed(0):null})()}}
  out.symbols=Math.max(out.symbols,nsym);
}
fs.mkdirSync('out',{recursive:true});fs.writeFileSync('out/rule_research.json',JSON.stringify(out,null,1));
const lines=[];for(const iv of ['h4','h1']){lines.push(`## ${iv} ${JSON.stringify(out.bars[iv])}`);lines.push('variant | n | win% | avg net% | PF | IS PF | OOS PF | OOS n | OOS avg% | sym+%');
  for(const [k,v] of Object.entries(out.variants[iv]))lines.push(`${k} | ${v.all.n} | ${v.all.win} | ${v.all.avg} | ${v.all.pf} | ${v.in_sample.pf} | ${v.out_of_sample.pf} | ${v.out_of_sample.n} | ${v.out_of_sample.avg} | ${v.symbols_positive}`)}
fs.writeFileSync('out/rule_research.md',lines.join('\n'));console.log(lines.join('\n'));
