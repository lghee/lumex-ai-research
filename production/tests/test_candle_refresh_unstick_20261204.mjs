// 2026-12-04: 1h candle refresh was stuck — an old 15m/1h disagreement (XRP, November) failed every new 1h
// candidate. The cross-frame check now covers the last 9 days (what a refresh adds); recent mismatches still fail.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const src=readFileSync(new URL('../src/index.js',import.meta.url),'utf8');
const start=src.indexOf('function auditCrossFrame(');let depth=0,end=start;
for(let i=src.indexOf('{',start);i<src.length;i++){if(src[i]==='{')depth++;else if(src[i]==='}'&&--depth===0){end=i+1;break;}}
const auditCrossFrame=new Function(src.slice(start,end)+';return auditCrossFrame;')();
const H=3600000,Q=900000,t0=Date.UTC(2026,10,1);
function build(hours,badHour){const l15=['timestamp,open,high,low,close,volume'],l60=['timestamp,open,high,low,close,volume'];
  for(let h=0;h<hours;h++){const ts=t0+h*H,p=100+h*0.01;for(let q=0;q<4;q++)l15.push(`${ts+q*Q},${p},${p+1},${p-1},${p},10`);
    const o=h===badHour?p*1.2:p;l60.push(`${ts},${o},${p+1},${p-1},${p},40`);}
  return [l15.join('\n'),l60.join('\n')];}
let [c15,c60]=build(24*30,24*5);                       // disagreement 25 days ago
assert.doesNotThrow(()=>auditCrossFrame(c60,c15,60,15),'old stored disagreement no longer blocks the refresh');
[c15,c60]=build(24*30,24*30-3);                         // disagreement 3 hours ago
assert.throws(()=>auditCrossFrame(c60,c15,60,15),/cross_frame_15m_60m_mismatch/,'a bad new bar is still refused');
console.log('PASS cross-frame check: recent 9 days only (old disagreement no longer blocks), new mismatches refused');
