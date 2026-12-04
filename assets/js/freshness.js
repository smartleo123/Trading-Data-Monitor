/* Shared freshness rules for browser status and scheduled CI audits. */
(function(root){
 'use strict';
 const specs=[
  {id:'tw-margin',label:'台股融資融券',path:'assets/data/tw-market-snapshot.json',kind:'trading',max:3,date:d=>d.margin?.at(-1)?.date},
  {id:'tw-inst',label:'三大法人',path:'assets/data/tw-market-snapshot.json',kind:'trading',max:3,date:d=>d.institutional?.at(-1)?.date},
  {id:'tw-closes',label:'台股盤後價格',path:'assets/data/tw-market-snapshot.json',kind:'trading',max:3,date:d=>d.priceDate},
  {id:'holdings',label:'0050 持股',path:'assets/data/0050-holdings.json',kind:'trading',max:4,date:d=>d.source_trade_date},
  {id:'tdcc',label:'TDCC 集保',path:'assets/data/tdcc/index.json',kind:'calendar',max:12,date:d=>d.date},
  {id:'perpetual',label:'Deribit 永續',path:'assets/data/deribit/perpetual-signal.json',kind:'hours',max:30,date:d=>d.asOf},
  {id:'options',label:'Deribit 選擇權稽核',path:'assets/data/deribit/source-audit.json',kind:'hours',max:36,date:d=>d.checkedAt}
 ];
 function parseDay(value){
  const raw=String(value??'').replace(/-/g,'');
  if(!/^20\d{6}$/.test(raw))return null;
  const iso=raw.slice(0,4)+'-'+raw.slice(4,6)+'-'+raw.slice(6);
  const d=new Date(iso+'T00:00:00.000Z');
  return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===iso?d:null;
 }
 function taipeiDay(now){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Taipei',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const get=t=>parts.find(v=>v.type===t).value;
  return parseDay(get('year')+get('month')+get('day'));
 }
 function evaluate(spec,value,now=new Date()){
  if(value==null||value==='')return {ok:false,label:spec.label,reason:'資料日期缺失',value:null};
  if(spec.kind==='hours'){
   const ms=typeof value==='number'?value:Date.parse(value);
   if(!Number.isFinite(ms))return {ok:false,label:spec.label,reason:'時間戳無效',value:null};
   const age=(now.getTime()-ms)/3600000;
   if(age< -1)return {ok:false,label:spec.label,reason:'來源時間晚於現在',value:String(value)};
   return {ok:age<=spec.max,label:spec.label,value:new Date(ms).toISOString(),age:+age.toFixed(1),unit:'小時',limit:spec.max,reason:age>spec.max?'超過時效門檻':'有效'};
  }
  const d=parseDay(value),today=taipeiDay(now);
  if(!d||!today)return {ok:false,label:spec.label,reason:'交易日期無效',value:String(value)};
  const diff=Math.round((today.getTime()-d.getTime())/86400000);
  if(diff<0)return {ok:false,label:spec.label,reason:'交易日期晚於今天',value:String(value)};
  let age=diff;
  if(spec.kind==='trading'){
   age=0;
   for(let i=1;i<=diff;i++){const day=new Date(d.getTime()+i*86400000).getUTCDay();if(day!==0&&day!==6)age++;}
  }
  return {ok:age<=spec.max,label:spec.label,value:d.toISOString().slice(0,10),age,unit:spec.kind==='trading'?'平日':'天',limit:spec.max,reason:age>spec.max?'超過時效門檻':'有效'};
 }
 function report(snapshots,now=new Date()){
  return specs.map(spec=>{
   try{
    const value=spec.date(snapshots[spec.path]);
    return {...evaluate(spec,value,now),path:spec.path,id:spec.id};
   }catch(e){return {ok:false,label:spec.label,path:spec.path,id:spec.id,value:null,reason:'來源無法讀取'};}
  });
 }
 const api=Object.freeze({specs,parseDay,taipeiDay,evaluate,report});
 if(typeof module==='object'&&module.exports)module.exports=api;
 if(root)root.HakuFreshness=api;
})(typeof window==='object'?window:null);
