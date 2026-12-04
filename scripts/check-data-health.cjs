'use strict';
// Data freshness checker for scheduled CI; no exchange quotes are inferred.
const fs=require('node:fs');
const path=require('node:path');
const Health=require('../assets/js/freshness.js');
function audit(root,now=new Date(),readFile=p=>fs.readFileSync(p,'utf8')){
 const snapshots={};
 for(const spec of Health.specs){
  if(Object.prototype.hasOwnProperty.call(snapshots,spec.path))continue;
  try{snapshots[spec.path]=JSON.parse(readFile(path.join(root,spec.path)));}
  catch(e){snapshots[spec.path]=null;}
 }
 return Health.report(snapshots,now);
}
function run(){
 const rows=audit(path.join(__dirname,'..'));
 const good=rows.filter(x=>x.ok).length;
 const header='Market snapshot freshness ('+good+'/'+rows.length+' within limits)';
 console.log(header);
 const lines=['### '+header,'','| Source | Source date | Status | Age / threshold |','|---|---|---|---|'];
 for(const r of rows){
  const status=r.ok?'OK':'STALE / UNVERIFIED';
  const detail=Number.isFinite(r.age)?r.age+' / '+r.limit+' '+r.unit:r.reason;
  console.log(status+' '+r.label+': '+(r.value||'-')+' ('+detail+')');
  lines.push('| '+r.label+' | '+(r.value||'—')+' | '+status+' | '+detail+' |');
  if(!r.ok)console.log('::error title=Stale market snapshot::'+r.label+': '+(r.value||r.reason)+' ('+detail+')');
 }
 if(process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,lines.join('\n')+'\n');
 if(good!==rows.length)process.exitCode=1;
}
if(require.main===module)run();
module.exports={audit};
