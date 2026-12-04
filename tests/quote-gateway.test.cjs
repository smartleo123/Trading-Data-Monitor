const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHandler,parseQuote,ALLOWED_SYMBOLS}=require('../api/quote.js');
const NOW=Date.parse('2026-12-04T05:00:00Z');
const chart=(ts=NOW)=>JSON.stringify({chart:{result:[{meta:{regularMarketPrice:100.5,previousClose:98.6,regularMarketTime:Math.floor(ts/1000)}}]}});
function res(){
 const headers={};
 return {statusCode:200,headers,body:'',setHeader(k,v){headers[k.toLowerCase()]=v;},end(v=''){this.body=v;}};
}
async function request(handler,{url='/api/quote?symbol=2330.TW',origin='https://smartleo123.github.io',method='GET',host=''}={}){
 const response=res();
 await handler({method,url,headers:{origin,host}},response);
 return {...response,json:response.body?JSON.parse(response.body):null};
}
test('gateway serves validated prices with source, exchange timestamp and explicit CORS',async()=>{
 let upstreamCalls=0;
 const h=createHandler({clock:()=>NOW,fetchImpl:async(url,opt)=>{
  upstreamCalls++;
  assert.equal(new URL(url).hostname,'query1.finance.yahoo.com');
  assert.match(url,/2330.TW/);
  assert.ok(opt.signal);
  return {ok:true,status:200,headers:{get:()=>null},text:async()=>chart()};
 }});
 const one=await request(h);
 assert.equal(one.statusCode,200);
 assert.equal(one.json.price,100.5);
 assert.equal(one.json.prevClose,98.6);
 assert.equal(one.json.marketTime,Math.floor(NOW/1000));
 assert.match(one.json.source,/unofficial/);
 assert.equal(one.headers['access-control-allow-origin'],'https://smartleo123.github.io');
 assert.match(one.headers['cache-control'],/s-maxage=15/);
 const two=await request(h);
 assert.equal(two.json.price,100.5);
 assert.equal(upstreamCalls,1,'cache reduces requests from multiple visitors');
});
test('gateway rejects unapproved symbols, origins and methods without fetching arbitrary URLs',async()=>{
 let calls=0;
 const h=createHandler({clock:()=>NOW,fetchImpl:async()=>{calls++;throw Error('unexpected network');}});
 assert.equal((await request(h,{url:'/api/quote?symbol=../../secret'})).statusCode,400);
 assert.equal((await request(h,{url:'/api/quote?symbol=BTCUSDT'})).statusCode,400);
 assert.equal((await request(h,{url:'/api/quote?symbol=2330.TW&symbol=0050.TW'})).statusCode,400);
 assert.equal((await request(h,{origin:'https://evil.example'})).statusCode,403);
 assert.equal((await request(h,{method:'POST'})).statusCode,405);
 assert.equal((await request(h,{method:'OPTIONS'})).statusCode,204);
 assert.equal(calls,0);
 assert.ok(ALLOWED_SYMBOLS.has('^TWII'));
});
test('gateway refuses missing timestamps or future prices',()=>{
 assert.throws(()=>parseQuote(JSON.parse(chart(NOW+86400000)),'2330.TW',NOW),/stale quote/);
 assert.throws(()=>parseQuote(JSON.parse(chart(NOW-11*86400000)),'2330.TW',NOW),/stale quote/);
 assert.throws(()=>parseQuote({chart:{result:[{meta:{regularMarketPrice:100,previousClose:99}}]}},'2330.TW',NOW),/stale quote/);
});
test('gateway cools down on 429 and never serves fabricated quotes',async()=>{
 let calls=0;
 const h=createHandler({clock:()=>NOW,fetchImpl:async()=>{calls++;return {ok:false,status:429};}});
 const first=await request(h);
 assert.equal(first.statusCode,503);
 assert.equal(first.json.error,'source_rate_limited');
 assert.equal(first.headers['retry-after'],'60');
 const second=await request(h,{url:'/api/quote?symbol=2454.TW'});
 assert.equal(second.statusCode,503);
 assert.equal(second.json.error,'source_rate_limited');
 assert.equal(calls,1);
});
test('gateway bounds concurrent requests for one symbol',async()=>{
 let fetchCalls=0,resolve;
 const h=createHandler({clock:()=>NOW,fetchImpl:async()=>{fetchCalls++;return new Promise(r=>{resolve=r;});}});
 const a=request(h),b=request(h);
 await new Promise(r=>setImmediate(r));
 assert.equal(fetchCalls,1);
 resolve({ok:true,status:200,headers:{get:()=>null},text:async()=>chart()});
 const [ar,br]=await Promise.all([a,b]);
 assert.equal(ar.json.price,100.5);
 assert.equal(br.json.price,100.5);
});

test('Vercel preview permits only its exact HTTPS origin',async()=>{
 const h=createHandler({clock:()=>NOW,fetchImpl:async()=>({ok:true,status:200,headers:{get:()=>null},text:async()=>chart()})});
 const good=await request(h,{origin:'https://haku-preview.vercel.app',host:'haku-preview.vercel.app'});
 assert.equal(good.statusCode,200);
 assert.equal(good.headers['access-control-allow-origin'],'https://haku-preview.vercel.app');
 assert.equal((await request(h,{origin:'https://evil.example',host:'haku-preview.vercel.app'})).statusCode,403);
 assert.equal((await request(h,{origin:'http://haku-preview.vercel.app',host:'haku-preview.vercel.app'})).statusCode,403);
});
