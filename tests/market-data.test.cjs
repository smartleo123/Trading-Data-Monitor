const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../assets/js/market-data.js'),'utf8');
function boot(fetcher){
 const window={};
 vm.runInNewContext(source,{window,fetch:fetcher,setTimeout,clearTimeout,AbortController,Map,Date,Promise,Error,Number,Object,Array});
 return window.HakuMarketData;
}
test('same-origin snapshots are single-flight and reused only before TTL expires',async()=>{
 let calls=0,resolve;
 const api=boot(()=>{calls++;return new Promise(r=>{resolve=r;});});
 const url='assets/data/tw-market-snapshot.json';
 const first=api.getJson(url,{ttlMs:30000});
 const second=api.getJson(url,{ttlMs:30000});
 assert.equal(first,second);
 assert.equal(calls,1);
 resolve({ok:true,json:async()=>({prices:{'2330':123}})});
 const result=await first;
 assert.equal(result.prices['2330'],123);
 const cached=await api.getJson(url,{ttlMs:30000});
 assert.equal(result,cached);
 assert.equal(calls,1);
 api.invalidate(url);
 const again=api.getJson(url);
 assert.equal(calls,2);
 resolve({ok:true,json:async()=>({prices:{'2330':125}})});
 assert.equal((await again).prices['2330'],125);
});
test('manual force rechecks shared snapshots; TTL zero never serves old data',async()=>{
 let count=0;
 const api=boot(async()=>({ok:true,json:async()=>({version:++count})}));
 const p='assets/data/0050-holdings.json';
 assert.equal((await api.getJson(p,{ttlMs:60000})).version,1);
 assert.equal((await api.getJson(p,{ttlMs:60000})).version,1);
 assert.equal((await api.getJson(p,{force:true})).version,2);
 assert.equal((await api.getJson(p,{ttlMs:0,force:true})).version,3);
 assert.equal((await api.getJson(p,{ttlMs:0})).version,4);
});
test('invalid or failed responses do not poison retry cache',async()=>{
 let count=0;
 const api=boot(async()=>++count===1?{ok:false,status:503}:{ok:true,json:async()=>({good:1})});
 const url='assets/data/tdcc/index.json';
 await assert.rejects(api.getJson(url),/503/);
 assert.equal((await api.getJson(url)).good,1);
 assert.equal(count,2);
 await assert.rejects(api.getJson('https://evil.invalid/data.json'),/same-origin/);
 assert.equal(count,2);
});
