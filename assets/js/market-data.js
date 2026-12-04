/* Shared same-origin snapshot transport. Data is never served past its TTL as a live quote. */
(function(root){
 'use strict';
 const entries=new Map();
 const DEFAULT_TTL=120000, DEFAULT_TIMEOUT=10000;
 function getJson(url,{ttlMs=DEFAULT_TTL,timeoutMs=DEFAULT_TIMEOUT,force=false}={}){
  if(typeof url!=='string'||!/^assets\/data\/[a-zA-Z0-9/_-]+\.json$/.test(url))
   return Promise.reject(new Error('Only versioned same-origin market snapshots are supported'));
  const now=Date.now(),existing=entries.get(url);
  if(existing?.pending)return existing.pending;
  if(!force&&existing&&existing.value!==undefined&&now<existing.expiresAt)
   return Promise.resolve(existing.value);
  const c=new AbortController(),timer=setTimeout(()=>c.abort(),timeoutMs);
  const task=fetch(url,{cache:'no-store',credentials:'same-origin',signal:c.signal})
   .then(async r=>{if(!r.ok)throw Error('Snapshot HTTP '+r.status+': '+url);return r.json();})
   .then(value=>{
    if(!value||typeof value!=='object'||Array.isArray(value))throw Error('Invalid snapshot JSON: '+url);
    entries.set(url,{value,expiresAt:Date.now()+Math.max(0,ttlMs),pending:null});
    return value;
   })
   .catch(err=>{entries.delete(url);throw err;})
   .finally(()=>clearTimeout(timer));
  entries.set(url,{pending:task});
  return task;
 }
 function invalidate(url){if(url)entries.delete(url);else entries.clear();}
 const api=Object.freeze({getJson,invalidate});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.HakuMarketData=api;
})(typeof window==='object'?window:null);
