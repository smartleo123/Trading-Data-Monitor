const {test}=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const Fresh=require('../assets/js/freshness.js');
const {audit}=require('../scripts/check-data-health.cjs');
const now=new Date('2026-12-04T05:30:00.000Z'); // Fri 13:30 in Taiwan
const sources={
 'assets/data/tw-market-snapshot.json':{margin:[{date:'20261203'}],institutional:[{date:'20261203'}],priceDate:'20261203'},
 'assets/data/0050-holdings.json':{source_trade_date:'2026-12-03'},
 'assets/data/tdcc/index.json':{date:'2026-11-27'},
 'assets/data/deribit/perpetual-signal.json':{asOf:now.getTime()-12*3600000},
 'assets/data/deribit/source-audit.json':{checkedAt:new Date(now.getTime()-10*3600000).toISOString()}
};

test('freshness report checks source trade dates, not job commit dates',()=>{
 const result=Fresh.report(sources,now);
 assert.equal(result.length,7);
 assert.ok(result.every(x=>x.ok),JSON.stringify(result));
 const stale=structuredClone(sources);
 stale['assets/data/tw-market-snapshot.json'].margin=[{date:'20261127'}];
 const report=Fresh.report(stale,now);
 assert.equal(report.find(x=>x.id==='tw-margin').ok,false);
 assert.equal(report.find(x=>x.id==='tw-inst').ok,true);
});

test('weekends are excluded from trading-day lateness but weekly TDCC uses calendar days',()=>{
 const market=Fresh.specs.find(x=>x.id==='tw-margin');
 const tdcc=Fresh.specs.find(x=>x.id==='tdcc');
 const monday=new Date('2026-12-07T03:00:00Z');
 assert.equal(Fresh.evaluate(market,'20261204',monday).age,1);
 assert.equal(Fresh.evaluate(tdcc,'2026-11-27',monday).age,10);
 assert.equal(Fresh.evaluate(tdcc,'2026-11-20',monday).ok,false);
});

test('stale, missing, invalid, and future timestamps are rejected',()=>{
 const market=Fresh.specs.find(x=>x.id==='tw-margin'),perp=Fresh.specs.find(x=>x.id==='perpetual');
 assert.equal(Fresh.evaluate(market,'2026-12-05',now).ok,false);
 assert.equal(Fresh.evaluate(market,'2026-02-30',now).ok,false);
 assert.equal(Fresh.evaluate(market,null,now).ok,false);
 assert.equal(Fresh.evaluate(perp,now.getTime()-36*3600000,now).ok,false);
 assert.equal(Fresh.evaluate(perp,now.getTime()+3*3600000,now).ok,false);
});

test('CI health reader reports explicit unavailable sources instead of stale success',()=>{
 const reader=fullPath=>{
  const rel=path.relative('/mock-repo',fullPath).split(path.sep).join('/');
  if(!(rel in sources))throw Error('missing');
  return JSON.stringify(sources[rel]);
 };
 const rows=audit('/mock-repo',now,reader);
 assert.equal(rows.length,7);
 assert.ok(rows.every(r=>r.ok));
 const broken=audit('/mock-repo',now,p=>p.endsWith('tdcc/index.json')?'bad json':reader(p));
 assert.equal(broken.find(r=>r.id==='tdcc').reason,'來源無法讀取');
 assert.equal(broken.find(r=>r.id==='tdcc').ok,false);
});
