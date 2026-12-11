/** Read-only R2 export for the WordPress migration (operator decision 2026-12-11).
 * Works while the Worker is paused. Bearer = the same shared token WordPress already holds.
 * GET /export/v1/list?prefix=&cursor=   → {ok, objects:[{key,size,uploaded_ms}], cursor|null}
 * GET /export/v1/object?key=            → the object's bytes (no transformation)
 * Nothing here writes, deletes or changes R2. Keys are never logged. */
const json=(d,s=200)=>new Response(JSON.stringify(d),{status:s,headers:{'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}});
function same(a,b){if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false;let x=0;for(let i=0;i<a.length;i++)x|=a.charCodeAt(i)^b.charCodeAt(i);return x===0;}
export function exportAuthorized(request,env){
  const tok=env?.LUMEX_AI_LAB_WORKER_TOKEN;if(typeof tok!=='string'||tok.length<48)return false;
  const h=request.headers.get('authorization')||'';return h.startsWith('Bearer ')&&same(h.slice(7),tok);
}
export const validKey=k=>typeof k==='string'&&k.length>0&&k.length<=512&&/^[A-Za-z0-9/_.\-:=]+$/.test(k)&&!k.includes('..')&&!k.startsWith('/');
export async function serveExport(request,env){
  if(request.method!=='GET')return json({ok:false,error:'method'},405);
  if(!exportAuthorized(request,env))return json({ok:false,error:'unauthorized'},401);
  if(!env?.MARKET_DATA)return json({ok:false,error:'r2_missing'},503);
  const u=new URL(request.url);
  if(u.pathname==='/export/v1/list'){
    const prefix=u.searchParams.get('prefix')||'',cursor=u.searchParams.get('cursor')||undefined;
    if(prefix&&!validKey(prefix))return json({ok:false,error:'bad_prefix'},400);
    const r=await env.MARKET_DATA.list({prefix,cursor,limit:1000});
    return json({ok:true,prefix,objects:r.objects.map(o=>({key:o.key,size:o.size,uploaded_ms:o.uploaded?.getTime?.()??null})),cursor:r.truncated?r.cursor:null});
  }
  if(u.pathname==='/export/v1/object'){
    const key=u.searchParams.get('key')||'';if(!validKey(key))return json({ok:false,error:'bad_key'},400);
    const o=await env.MARKET_DATA.get(key);if(!o)return json({ok:false,error:'not_found'},404);
    return new Response(o.body,{status:200,headers:{'content-type':o.httpMetadata?.contentType||'application/octet-stream','cache-control':'no-store','x-lumex-size':String(o.size)}});
  }
  return json({ok:false,error:'not_found'},404);
}
