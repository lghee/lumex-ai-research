// 2026-12-04: frames left in the container buffer after a stall (older than 10 minutes) are skipped and the
// checkpoint moves past them; before, the poll threw on the same old frame forever and Binance capture stopped.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../src/index.js',import.meta.url),'utf8')
  .replace("import { DurableObject } from 'cloudflare:workers';",'class DurableObject { constructor(ctx, env) { this.ctx=ctx;this.env=env; } }');
const {pollCloudflareBinanceCapture}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const now=Date.now(),map=new Map(),received=[];
map.set('market-hub/diagnostics/binance-container-egress-v1.json',JSON.stringify({schema:'lumex_binance_egress_proof_v1',ok:true,status:'upgrade_accepted',handshake_http_status:101,checked_ms:now}));
const mk=ts=>({stream:'!forceOrder@arr',data:{e:'forceOrder',E:ts,st:1,o:{s:'BTCUSDT',S:'SELL',X:'FILLED',T:ts,ap:'80000.25',z:'0.09'}}});
const sid='22222222-2222-4222-a222-222222222222';
const all=[{seq:1,frame:mk(now-3600000)},{seq:2,frame:mk(now-1800000)},{seq:3,frame:mk(now-1000)}];
const r2={get:async k=>map.has(k)?{size:1,json:async()=>JSON.parse(map.get(k)),text:async()=>map.get(k)}:null,put:async(k,v)=>{map.set(k,String(v));}};
const env={AUTO_BINANCE_CLOUDFLARE_CAPTURE:'true',LUMEX_CONTAINER_KEY:'k'.repeat(48),MARKET_DATA:r2,
  RESEARCH_CONTAINER:{getByName:()=>({fetch:async(url,req)=>{const a=JSON.parse(req.body);const after=a.cursor_session===sid?a.after_seq:0;
    return new Response(JSON.stringify({schema:'lumex_cloudflare_binance_container_v1',session_id:sid,connected:true,last_frame_ms:now,next_retry_ms:0,error_code:null,
      dropped_events:0,latest_seq:3,frames:all.filter(f=>f.seq>after),cursor_gap:false,session_changed:a.cursor_session!==sid}),{status:200});}})},
  MARKET_EVENT_HUB:{getByName:()=>({fetch:async r=>{const p=await r.json();received.push(...p.events);return new Response(JSON.stringify({accepted:p.events.length}),{status:200});}})}};
const r=await pollCloudflareBinanceCapture(env,now);
assert.equal(r.ok,true,'stale frames no longer stop the poll: '+JSON.stringify(r));
const st=JSON.parse(map.get('market-hub/diagnostics/binance-cloudflare-capture-v1.json'));
assert.equal(st.checkpoint_seq,3,'checkpoint moved past the old frames');assert.equal(st.skipped_frames,2);
assert.equal(received.length,1,'only the fresh liquidation is stored');assert.equal(st.gap_detected,true,'skipped frames are reported as a gap');
console.log('PASS Binance capture skips frames older than 10 minutes instead of stalling');
