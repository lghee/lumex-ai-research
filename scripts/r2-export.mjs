// Read-only R2 export via the Cloudflare REST API (list + get). Never writes or deletes in R2.
// usage: node scripts/r2-export.mjs OUTDIR   (env: CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_API_TOKEN, BUCKET, PREFIX, MAX_MB)
import {mkdirSync,writeFileSync} from 'node:fs';
import {dirname,join} from 'node:path';
const out=process.argv[2]||'out',acc=process.env.CLOUDFLARE_ACCOUNT_ID,tok=process.env.CLOUDFLARE_API_TOKEN;
const bucket=process.env.BUCKET||'lumex-ai-data',prefix=process.env.PREFIX||'',max=Number(process.env.MAX_MB||400)*1048576;
if(!acc||!tok){console.error('missing Cloudflare secrets');process.exit(2);}
if(!/^[a-zA-Z0-9/_.\-]*$/.test(prefix)){console.error('bad prefix');process.exit(2);}
const base=`https://api.cloudflare.com/client/v4/accounts/${acc}/r2/buckets/${bucket}/objects`;
const H={authorization:'Bearer '+tok};
const keys=[];let cursor='';
do{const u=new URL(base);u.searchParams.set('prefix',prefix);u.searchParams.set('per_page','1000');if(cursor)u.searchParams.set('cursor',cursor);
  const r=await fetch(u,{headers:H});const j=await r.json().catch(()=>null);
  if(!r.ok||!j?.success){console.error('list failed',r.status,JSON.stringify(j?.errors||[]).slice(0,300));process.exit(3);}
  for(const o of j.result||[])keys.push({key:o.key,size:Number(o.size||0)});
  cursor=j.result_info?.is_truncated?j.result_info.cursor:'';}while(cursor);
let total=0,n=0;const index=[];
for(const {key,size} of keys){
  if(key.includes('..')||key.startsWith('/'))continue;
  if(total+size>max){index.push({key,size,skipped:'max_mb'});continue;}
  const r=await fetch(base+'/'+key.split('/').map(encodeURIComponent).join('/'),{headers:H});
  if(!r.ok){index.push({key,size,error:r.status});continue;}
  const b=Buffer.from(await r.arrayBuffer());const p=join(out,'objects',key);mkdirSync(dirname(p),{recursive:true});writeFileSync(p,b);
  total+=b.length;n++;index.push({key,size:b.length});
}
mkdirSync(out,{recursive:true});writeFileSync(join(out,'index.json'),JSON.stringify({bucket,prefix,objects:keys.length,downloaded:n,bytes:total,items:index},null,1));
console.log(`listed ${keys.length}, downloaded ${n}, ${(total/1048576).toFixed(1)} MB`);
