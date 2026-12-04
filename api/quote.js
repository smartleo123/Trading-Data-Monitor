'use strict';
// Optional server-side quote gateway for Vercel. This is an UNOFFICIAL Yahoo
// source, not a licensed exchange feed. Do not label as guaranteed real-time.
const ALLOWED_SYMBOLS=new Set(['^TWII','0050.TW','009826.TW','2330.TW','2454.TW','2308.TW','2317.TW','MSTR','STRC']);
const ALLOWED_ORIGINS=new Set(['https://smartleo123.github.io']);
function allowedOrigin(origin,env,host=''){
 const extra=String(env.QUOTE_ALLOWED_ORIGINS||'').split(',').map(v=>v.trim()).filter(Boolean);
 // Same-origin Vercel previews can use their own API without explicit config.
 const ownVercel=/^[a-z0-9.-]+\\.vercel\\.app$/i.test(host)?'https://'+host:'';
 return !origin||ALLOWED_ORIGINS.has(origin)||extra.includes(origin)||
  (ownVercel&&origin===ownVercel);
}
function parseQuote(payload,symbol,now){
 const result=payload?.chart?.result?.[0];
 if(payload?.chart?.error||!result?.meta)throw Error('Provider response invalid');
 const meta=result.meta;
 const price=Number(meta.regularMarketPrice),previous=Number(meta.chartPreviousClose??meta.previousClose);
 const marketTime=Number(meta.regularMarketTime);
 if(!Number.isFinite(price)||price<=0||!Number.isFinite(previous)||previous<=0||
    !Number.isFinite(marketTime)||marketTime<1000000000||
    marketTime*1000>now+180000||now-marketTime*1000>10*86400000)
   throw Error('Provider returned missing, future, or stale quote');
 return {symbol,price,prevClose:previous,marketTime,source:'Yahoo Finance (unofficial)',fetchedAt:now};
}
function createHandler({fetchImpl=fetch,clock=Date.now,env=process.env}={}){
 // Isolate state per serverless instance/handler, including test instances.
 const cache=new Map(),pending=new Map();
 let cooldownUntil=0;
 return async function handler(req,res){
  const origin=req.headers?.origin||'';
  res.setHeader('Vary','Origin');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Access-Control-Allow-Methods','GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers','Content-Type');
  if(!allowedOrigin(origin,env,String(req.headers?.host||''))){
   res.statusCode=403;res.end(JSON.stringify({error:'origin_not_allowed'}));return;
  }
  if(origin)res.setHeader('Access-Control-Allow-Origin',origin);
  if(req.method==='OPTIONS'){res.statusCode=204;res.end();return;}
  if(req.method!=='GET'){
   res.setHeader('Allow','GET, OPTIONS');
   res.statusCode=405;res.end(JSON.stringify({error:'method_not_allowed'}));return;
  }
  const url=new URL(req.url,'http://localhost');
  const symbol=url.searchParams.get('symbol');
  if(!symbol||!ALLOWED_SYMBOLS.has(symbol)||url.searchParams.getAll('symbol').length!==1){
   res.statusCode=400;res.setHeader('Content-Type','application/json; charset=utf-8');
   res.end(JSON.stringify({error:'unsupported_symbol'}));return;
  }
  const send=(status,body,ttl=0)=>{
   res.statusCode=status;
   res.setHeader('Content-Type','application/json; charset=utf-8');
   res.setHeader('Cache-Control',status===200?'public, max-age=0, s-maxage='+ttl:'no-store');
   res.end(JSON.stringify(body));
  };
  const now=clock();
  const cached=cache.get(symbol);
  if(cached&&now-cached.at<cached.ttl){send(200,cached.value,Math.max(1,Math.ceil((cached.ttl-(now-cached.at))/1000)));return;}
  if(now<cooldownUntil){
   res.setHeader('Retry-After',String(Math.max(1,Math.ceil((cooldownUntil-now)/1000))));
   send(503,{error:'source_rate_limited'});return;
  }
  try{
   let task=pending.get(symbol);
   if(!task){
    task=(async()=>{
     const controller=new AbortController();
     const timeout=setTimeout(()=>controller.abort(),6000);
     try{
      // Fixed upstream host/path: callers cannot supply arbitrary URLs or headers.
      const providerUrl='https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol)+'?interval=1m&range=1d';
      const response=await fetchImpl(providerUrl,{
       signal:controller.signal,
       headers:{Accept:'application/json'},
       redirect:'error'
      });
      if(response.status===429||response.status===403){
       cooldownUntil=clock()+60000;
       const error=new Error('Upstream rate limited');error.upstreamStatus=response.status;throw error;
      }
      if(!response.ok)throw Error('Provider HTTP '+response.status);
      const contentLength=Number(response.headers?.get?.('content-length')||0);
      if(contentLength>524288)throw Error('Provider response too large');
      const raw=await response.text();
      if(raw.length>524288)throw Error('Provider response too large');
      const value=parseQuote(JSON.parse(raw),symbol,clock());
      // Short TTL, but always let browsers derive freshness from the exchange timestamp.
      const ttl=15000;
      cache.set(symbol,{value,at:clock(),ttl});
      if(cache.size>ALLOWED_SYMBOLS.size)cache.delete(cache.keys().next().value);
      return value;
     }finally{clearTimeout(timeout);}
    })().finally(()=>pending.delete(symbol));
    pending.set(symbol,task);
   }
   const value=await task;
   send(200,value,15);
  }catch(error){
   const isLimit=error.upstreamStatus===429||error.upstreamStatus===403;
   if(isLimit)res.setHeader('Retry-After','60');
   send(isLimit?503:502,{error:isLimit?'source_rate_limited':'quote_unavailable'});
  }
 };
}
const handler=createHandler();
module.exports=handler;
module.exports.createHandler=createHandler;
module.exports.parseQuote=parseQuote;
module.exports.ALLOWED_SYMBOLS=ALLOWED_SYMBOLS;
