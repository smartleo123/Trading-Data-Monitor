const {test}=require('node:test');
const assert=require('node:assert/strict');
const {fetchRpc}=require('../scripts/record-deribit.cjs');

test('Deribit retries explicit 429 with Retry-After and returns verified official JSON-RPC',async()=>{
 let calls=0;const delays=[];
 const response=await fetchRpc('get_order_book',{instrument_name:'BTC-TEST'},{
  fetch:async(url,options)=>{
   calls++;
   assert.match(String(url),/public\/get_order_book/);
   assert.equal(options.signal.aborted,false);
   return calls===1
    ? {ok:false,status:429,headers:{get:()=> '2'}}
    : {ok:true,status:200,json:async()=>({jsonrpc:'2.0',result:{best_bid_price:0.1}})};
  },
  sleep:async(ms)=>{delays.push(ms);}
 });
 assert.equal(calls,2);
 assert.deepEqual(delays,[2000]);
 assert.deepEqual(response,{best_bid_price:0.1});
});

test('Deribit 429 retries are strictly bounded, never loop indefinitely',async()=>{
 let calls=0,delays=[];
 await assert.rejects(
  fetchRpc('get_order_book',{},{
   fetch:async()=>{calls++;return {ok:false,status:429,headers:{get:()=>null}};},
   sleep:async ms=>{delays.push(ms);}
  }),/HTTP 429 after 4 attempts/
 );
 assert.equal(calls,4);
 assert.deepEqual(delays,[1500,3000,6000]);
});

test('Deribit does not retry ordinary 5xx or malformed order-book replies',async()=>{
 let calls=0;
 await assert.rejects(fetchRpc('ticker',{},{
  fetch:async()=>{calls++;return {ok:false,status:503};},
  sleep:async()=>{throw Error('unexpected sleep')}
 }),/HTTP 503/);
 assert.equal(calls,1);
 await assert.rejects(fetchRpc('ticker',{},{
  fetch:async()=>({ok:true,status:200,json:async()=>({error:{message:'bad instrument'}})}),
  sleep:async()=>{throw Error('unexpected sleep')}
 }),/bad instrument/);
});
