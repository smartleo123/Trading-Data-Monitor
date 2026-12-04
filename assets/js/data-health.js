/* On-demand public data health viewer; never implies real-time exchange licensing. */
(function(){
 'use strict';
 function init(){
  const button=document.getElementById('data-health-toggle');
  const panel=document.getElementById('data-health-panel');
  const results=document.getElementById('data-health-results');
  const refresh=document.getElementById('data-health-refresh');
  if(!button||!panel||!results||!window.HakuFreshness||!window.HakuMarketData)return;
  let inFlight=null,loaded=false;
  async function check(force=false){
   if(inFlight)return inFlight;
   results.textContent='正在確認各資料來源的基準日期…';
   inFlight=(async()=>{
    const paths=[...new Set(window.HakuFreshness.specs.map(s=>s.path))];
    const settled=await Promise.allSettled(paths.map(p=>window.HakuMarketData.getJson(p,{ttlMs:120000,timeoutMs:10000,force})));
    const snapshots={};
    paths.forEach((p,i)=>{if(settled[i].status==='fulfilled')snapshots[p]=settled[i].value;});
    const checks=window.HakuFreshness.report(snapshots,new Date());
    results.replaceChildren();
    const good=checks.filter(c=>c.ok).length;
    const summary=document.createElement('p');
    summary.className='mb-2 font-bold '+(good===checks.length?'text-emerald-400':'text-amber-400');
    summary.textContent=good+'/'+checks.length+' 項資料在監控門檻內（非即時報價驗證）';
    results.appendChild(summary);
    checks.forEach(c=>{
     const row=document.createElement('div');
     row.className='flex items-start justify-between gap-2 border-t border-zinc-800 pt-2';
     const label=document.createElement('span');
     label.className='text-zinc-300';
     label.textContent=c.label;
     const value=document.createElement('span');
     value.className='text-right '+(c.ok?'text-emerald-400':'text-amber-400');
     value.textContent=(c.ok?'正常':'需確認')+' · '+(c.value||c.reason);
     value.title=c.reason+(Number.isFinite(c.age)?'；相隔 '+c.age+' '+c.unit+'，門檻 '+c.limit+' '+c.unit:'');
     row.append(label,value);
     results.appendChild(row);
    });
    loaded=true;
   })().catch(e=>{results.textContent='來源狀態檢查失敗：'+String(e.message||e);})
     .finally(()=>{inFlight=null;});
   return inFlight;
  }
  button.addEventListener('click',()=>{
   panel.hidden=!panel.hidden;
   button.setAttribute('aria-expanded',String(!panel.hidden));
   if(!panel.hidden&&!loaded)check();
  });
  refresh.addEventListener('click',()=>check(true));
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden){panel.hidden=true;button.setAttribute('aria-expanded','false');}});
  document.addEventListener('click',e=>{if(!panel.hidden&&!panel.contains(e.target)&&!button.contains(e.target)){panel.hidden=true;button.setAttribute('aria-expanded','false');}});
 }
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();