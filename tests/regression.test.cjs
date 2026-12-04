const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const {JSDOM,VirtualConsole}=require('jsdom');
const path=require('node:path');
const sourceHtml=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
// jsdom does not execute relative external scripts without enabling network resource loading.
// Inline only our own checked-in assets in the test fixture, preserving their script order.
const html=sourceHtml.replace(/<script src="(assets\/js\/[^"]+)"><\/script>/g,(_,asset)=>{
  const contents=fs.readFileSync(path.join(__dirname,'..',asset),'utf8');
  return '<script>'+contents+'</script>';
});
const flush=()=>new Promise(resolve=>setImmediate(resolve));
async function boot(t,{icons=true}={}) {
  const calls=[],timers=new Map(),errors=[];let next=1;
  const vc=new VirtualConsole();vc.on('jsdomError',e=>errors.push(e.message));
  const dom=new JSDOM(html,{url:'https://test.invalid/',runScripts:'dangerously',pretendToBeVisual:true,virtualConsole:vc,beforeParse(w){
    Object.defineProperty(w.HTMLElement.prototype,'innerText',{get(){return this.textContent},set(v){this.textContent=v}});
    w.tailwind={};if(icons)w.lucide={createIcons(){}};
    w.fetch=(...args)=>{calls.push(args);return new Promise(()=>{})};
    w.AbortController=AbortController;
    w.setTimeout=(fn,ms)=>{const id=next++;timers.set(id,{fn,ms});return id};w.clearTimeout=id=>timers.delete(id);
    w.setInterval=(fn,ms)=>{const id=next++;timers.set(id,{fn,ms,interval:true});return id};w.clearInterval=w.clearTimeout;
    w.requestAnimationFrame=()=>0;w.HTMLCanvasElement.prototype.getContext=()=>null;
  }});
  t.after(()=>dom.window.close());await flush();
  const w=dom.window,d=w.document;
  const input=(selector,value)=>{const el=d.querySelector(selector);assert.ok(el,selector);el.value=String(value);el.dispatchEvent(new w.Event('input',{bubbles:true}));};
  const select=(selector,value)=>{const el=d.querySelector(selector);el.value=value;el.dispatchEvent(new w.Event('change',{bubbles:true}));};
  const metric=label=>[...d.querySelectorAll('#sc-metrics .sc-tile')].find(e=>e.querySelector('.k').textContent===label)?.querySelector('.v').textContent;
  const calc=()=>{w.WR_SNAPSHOT={spot:100000,ivRows:[{atmIV:45}],basisAnnual:0};d.getElementById('wr-tab-calc').click();};
  return {w,d,calls,timers,errors,input,select,metric,calc};
}
const leg=(i,f)=>`#sc-legs-body [data-leg="${i}"][data-f="${f}"]`;
test('all inline JavaScript parses',()=>{for(const m of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi))if(!/\bsrc=/.test(m[1]))new vm.Script(m[2]);});
test('page initializes and all three market buttons switch their panels',async t=>{const a=await boot(t);assert.deepEqual(a.errors,[]);for(const view of ['tw-stock','us-stock','crypto']){a.d.getElementById('market-tab-'+view).click();for(const other of ['tw-stock','us-stock','crypto'])assert.equal(a.d.getElementById('market-view-'+other).classList.contains('hidden'),other!==view);}});
test('missing icon CDN does not stop initial crypto quote requests',async t=>{const a=await boot(t,{icons:false});assert.deepEqual(a.errors,[]);assert.ok(a.calls.some(([url])=>url.includes('ticker/24hr?symbol=BTCUSDT')));});
test('narrow bull call spread has exact break-even inside strike interval',async t=>{const a=await boot(t);a.calc();a.select('#sc-select','bull-call');a.input(leg(0,'K'),100100);a.input(leg(1,'K'),100200);a.input(leg(0,'prem'),75);a.input(leg(1,'prem'),25);assert.equal(a.metric('損益兩平'),'$100,150');assert.equal(a.metric('最大獲利'),'$50');assert.equal(a.metric('最大虧損'),'-$50');});
test('break-even is not truncated at 2.5 times spot',async t=>{const a=await boot(t);a.calc();a.input(leg(0,'K'),300000);a.input(leg(0,'prem'),1000);assert.equal(a.metric('損益兩平'),'$301,000');});
test('straddle preserves two break-even prices',async t=>{const a=await boot(t);a.calc();a.select('#sc-select','straddle');a.input(leg(0,'prem'),1000);a.input(leg(1,'prem'),1000);assert.equal(a.metric('損益兩平'),'$98,000、$102,000');});
test('invalid strikes and quantities show an error instead of stale metrics',async t=>{const a=await boot(t);a.calc();for(const [field,values] of [['K',[-1,0,'abc','1abc','']],['qty',[0,-1,101,'']],['prem',[-1]]]){for(const v of values){a.input(leg(0,field),v);assert.equal(a.d.querySelector(leg(0,field)).getAttribute('aria-invalid'),'true');assert.ok(a.d.querySelector('#sc-metrics [role=alert]'));assert.equal(a.d.querySelector('#sc-svg'),null);}a.input(leg(0,field),field==='K'?100000:field==='qty'?1:1000);assert.equal(a.d.querySelector('#sc-metrics [role=alert]'),null);}assert.ok(!a.d.querySelector('#sc-metrics').textContent.includes('NaN'));});
test('invalid spot suppresses output; DTE uses an exchange expiry',async t=>{
 const a=await boot(t);a.calc();
 a.input('#sc-spot',0);
 assert.ok(a.d.querySelector('#sc-metrics [role=alert]'));
 a.input('#sc-spot',100000);
 assert.ok(a.metric('最大虧損'));
 assert.equal(a.d.querySelector('#sc-dte').readOnly,true);
 assert.ok(a.d.querySelector('#sc-expiry'));
});
test('fractional BTC option quantity is accepted and invalidated quotes are visibly marked',async t=>{
 const a=await boot(t);a.calc();
 a.input(leg(0,'qty'),0.5);
 assert.equal(a.d.querySelector(leg(0,'qty')).getAttribute('aria-invalid'),'false');
 assert.ok(a.metric('最大虧損'));
 assert.match(a.d.querySelector('#sc-quote-status').textContent,/核對|報價|無效/);
});

test('manual leg edits survive refresh of live parameters',async t=>{const a=await boot(t);a.calc();a.input(leg(0,'K'),110000);a.input(leg(0,'prem'),1234);a.d.getElementById('sc-reload').click();assert.equal(a.d.querySelector(leg(0,'K')).value,'110000');assert.equal(a.d.querySelector(leg(0,'prem')).value,'1234');});
test('adding and removing legs remains functional',async t=>{const a=await boot(t);a.calc();a.d.getElementById('sc-add').click();assert.equal(a.d.querySelectorAll('#sc-legs-body tr').length,2);a.d.querySelector('.sc-rm').click();assert.equal(a.d.querySelectorAll('#sc-legs-body tr').length,1);});
test('pending crypto requests are shared, and settled requests may retry',async t=>{const a=await boot(t);a.w.eval('cryptoQuotePending.clear()');let resolve;let count=0;a.w.fetch=()=>{count++;return new Promise(r=>resolve=r)};const first=a.w.fetchCryptoQuote('BTCUSDT');assert.equal(first,a.w.fetchCryptoQuote('BTCUSDT'));assert.equal(count,1);resolve({ok:true,json:async()=>({lastPrice:'100'})});await first;a.w.fetchCryptoQuote('BTCUSDT');assert.equal(count,2);});
test('manual 0050 holdings refresh accepts text returned by shared proxy helper',async t=>{
 const a=await boot(t);
 const holdings=Array.from({length:12},(_,i)=>({stockId:String(1100+i),stockName:'測試'+i,weight:8}));
 a.w.fetch=async()=>({ok:true,text:async()=>JSON.stringify({data:holdings})});
 a.w.eval('refreshTwTop50FromYuanta(false)');
 await flush();await flush();
 assert.match(a.d.querySelector('#tw-weight-note').textContent,/已於|同步/);
 assert.equal(a.d.querySelector('#tw-weight-tbody tr:first-child td:nth-child(2)').textContent,'1100');
});
test('Yahoo quote broker shares requests, caches verified quotes and cools 429 proxy',async t=>{
 const a=await boot(t),attempts=[];
 a.w.eval('yahooQuoteCache.clear();yahooPending.clear();yahooProxyHealth.forEach(p=>{p.failures=0;p.retryAt=0;})');
 const payload=JSON.stringify({chart:{result:[{meta:{regularMarketPrice:101,previousClose:100,regularMarketTime:Date.now()/1000}}]}});
 a.w.pxFetch=url=>{
  attempts.push(url);
  return attempts.length===1?Promise.reject(Error('quote HTTP 429')):Promise.resolve(payload);
 };
 const p=a.w.fetchYahooQuote('2330.TW');
 assert.equal(a.w.fetchYahooQuote('2330.TW'),p,'same symbol shares the in-flight request');
 assert.equal((await p).price,101);
 assert.equal(attempts.length,2);
 assert.equal((await a.w.fetchYahooQuote('2330.TW')).price,101);
 assert.equal(attempts.length,2,'valid price uses bounded cache');
 assert.equal((await a.w.fetchYahooQuote('2454.TW')).price,101);
 assert.equal(attempts.length,3);
 assert.match(attempts[2],/api\.codetabs\.com/,'the rate-limited provider is skipped');
});
test('opt-in quote gateway is preferred and never bypasses its throttle with public proxies',async t=>{
 const a=await boot(t);
 const tries=[];
 a.w.eval("yahooQuoteCache.clear();yahooPending.clear();quoteGatewayHealth.failures=0;quoteGatewayHealth.retryAt=0");
 a.w.HAKU_QUOTE_API_BASE='https://haku-quotes.example.vercel.app';
 const payload={symbol:'2330.TW',price:100.5,prevClose:99,marketTime:Date.now()/1000,source:'Yahoo Finance (unofficial)'};
 a.w.pxFetch=url=>{tries.push(url);return Promise.resolve(JSON.stringify(payload));};
 const quote=await a.w.fetchYahooQuote('2330.TW');
 assert.equal(quote.price,100.5);
 assert.equal(tries.length,1);
 assert.match(tries[0],/haku-quotes\\.example\\.vercel\\.app\\/api\\/quote/);
 assert.ok(!tries[0].includes('cors.dev'));
 a.w.pxFetch=url=>{tries.push(url);return Promise.reject(Error('quote HTTP 503'))};
 await assert.rejects(a.w.fetchYahooQuote('2454.TW'),/503/);
 await assert.rejects(a.w.fetchYahooQuote('2317.TW'),/cooling down/);
 assert.equal(tries.length,2,'no public proxy must bypass a rate-limited backend');
 assert.ok(a.w.eval('quoteGatewayHealth.retryAt>Date.now()'));
});
test('invalid gateway configuration safely preserves the existing quote fallback',async t=>{
 const a=await boot(t);
 a.w.HAKU_QUOTE_API_BASE='http://insecure.invalid';
 assert.equal(a.w.activeQuoteGateway(),'');
 assert.equal(a.w.eval('Boolean(window.HAKU_QUOTE_API_BASE)'),true);
});
test('Taiwan quote scans do not overlap and previously live data marks offline on failure',async t=>{
 const a=await boot(t);const card=a.d.querySelector('[data-tw-quote]');
 a.w.eval('twQuoteScanPending=null; document.querySelectorAll("[data-tw-quote]").forEach(c=>twCardPending.delete(c))');
 a.w.isTwMarketOpen=()=>true;
 const quote={price:100,prevClose:99,marketTime:Date.now()/1000};
 a.w.updateTwCard(card,quote,true);card.dataset.twHasLiveQuote='1';
 a.w.loadTwClosingSnapshot=async()=>({prices:{},priceDate:'20261113'});
 a.w.fetchYahooQuote=async()=>{throw Error('proxy offline')};
 const first=a.w.fetchTwQuotes();
 assert.equal(a.w.fetchTwQuotes(),first,'a second tick must share the scan');
 await first;
 assert.equal(card.querySelector('[data-tw-status]').textContent,'離線');
 a.w.fetchYahooQuote=async()=>quote;
 await a.w.fetchTwQuotes();
 assert.equal(card.querySelector('[data-tw-status]').textContent,'LIVE');
});
test('TWSE official close fallback never masquerades as a live price',async t=>{
 const a=await boot(t),card=a.d.querySelector('[data-tw-code="2330"]');
 assert.equal(a.w.showTwClosingFallback(card,{prices:{'2330':1234.5},priceDate:'20261113'}),true);
 assert.equal(card.querySelector('[data-tw-price]').textContent,'1,234.50');
 assert.equal(card.querySelector('[data-tw-status]').textContent,'盤後參考');
 assert.match(card.querySelector('[data-tw-status]').title,/非即時報價/);
 assert.equal(a.w.showTwClosingFallback(a.d.querySelector('[data-tw-code="TAIEX"]'),{prices:{TAIEX:123}}),false);
});
test('generic 20-second loading timeout never turns TW closing prices into retry errors',async t=>{
 const a=await boot(t),card=a.d.querySelector('[data-tw-code="2330"]');
 a.w.showTwClosingFallback(card,{prices:{'2330':1234.5},priceDate:'20261113'});
 for(const timer of a.timers.values())if(timer.ms===20000&&!timer.interval)timer.fn();
 assert.equal(card.querySelector('[data-tw-status]').textContent,'盤後參考');
 assert.ok(!card.textContent.includes('暫時無法取得'));
});
for(const provider of ['groq','free'])test(`${provider} AI timeout restores controls and original message`,async t=>{const a=await boot(t);if(provider==='groq')a.w.localStorage.setItem('groq_api_key','fixture-not-a-real-key');let signal;a.w.fetch=(_,options)=>{signal=options.signal;return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Object.assign(new Error('aborted'),{name:'AbortError'}))))};a.input('#ha-input','test question');a.d.getElementById('ha-send').click();await flush();assert.equal(a.d.getElementById('ha-send').disabled,true);assert.ok(signal);for(const timer of [...a.timers.values()])if(timer.ms===30000&&!timer.interval)timer.fn();await flush();assert.equal(a.d.getElementById('ha-send').disabled,false);assert.equal(a.d.getElementById('ha-input').value,'test question');assert.match(a.d.querySelector('#ha-msgs .err').textContent,/逾時/);});
test('AI success renders text and restores controls',async t=>{const a=await boot(t);a.w.localStorage.setItem('groq_api_key','fixture');a.w.fetch=async()=>({ok:true,status:200,json:async()=>({choices:[{message:{content:'test reply'}}]})});a.input('#ha-input','test');a.d.getElementById('ha-send').click();await flush();assert.equal(a.d.getElementById('ha-send').disabled,false);assert.match(a.d.getElementById('ha-msgs').textContent,/test reply/);});

test('crypto table escapes untrusted metadata and rejects unsafe image protocols',async t=>{
  const a=await boot(t);
  a.w.eval(`cryptoDataList=[{id:'unsafe',name:'<img src=x onerror=alert(1)>',symbol:'<svg onload=alert(1)>',image:'javascript:alert(1)',current_price:1,price_change_percentage_24h:0,total_volume:1,market_cap:1,sparkline_in_7d:{price:[]}}];renderCryptoTable()`);
  const row=a.d.querySelector('#crypto-table-body tr');
  assert.ok(row);
  assert.ok(row.textContent.includes('<img src=x onerror=alert(1)>'));
  assert.equal(row.querySelectorAll('img').length,1);
  assert.equal(row.querySelector('svg'),null);
  assert.ok(row.querySelector('img').src.startsWith('https://placehold.co/'));
  assert.equal(a.errors.length,0);
});

test('funding requests share pending work, validate data, and allow retry',async t=>{
  const a=await boot(t);a.w.eval('fundingPending.clear()');
  let resolve;let count=0;
  a.w.fetch=()=>{count++;return new Promise(r=>{resolve=r})};
  const first=a.w.fetchFundingRate('BTCUSDT');
  assert.equal(first,a.w.fetchFundingRate('BTCUSDT'));
  assert.equal(count,1);
  resolve({ok:true,json:async()=>({lastFundingRate:'0.0001'})});
  assert.equal(await first,0.0001);
  a.w.fetchFundingRate('BTCUSDT');
  assert.equal(count,2);
});

test('invalid funding data is rejected and does not display NaN',async t=>{
  const a=await boot(t);a.w.eval('fundingPending.clear()');
  a.w.fetch=async()=>({ok:true,json:async()=>({lastFundingRate:'not-a-number'})});
  await assert.rejects(a.w.fetchFundingRate('BTCUSDT'),/invalid funding/);
  a.w.updateFundingRates();
  await flush();
  assert.ok(!a.d.getElementById('btc-funding').textContent.includes('NaN'));
});

test('perpetual cards display trading status and recover from provider failure',async t=>{
  const a=await boot(t);let ok=true;
  a.w.fetchCryptoQuote=async()=>{if(!ok)throw new Error('offline');return {lastPrice:'123',priceChangePercent:'1.5'}};
  a.w.updatePerpStockCard('mstr-price','mstr-change','mstr-status','MSTRUSDT');
  await flush();
  assert.equal(a.d.getElementById('mstr-status').textContent,'LIVE');
  assert.match(a.d.getElementById('mstr-status').title,/永續合約/);
  ok=false;
  a.w.updatePerpStockCard('mstr-price','mstr-change','mstr-status','MSTRUSDT');
  await flush();
  assert.equal(a.d.getElementById('mstr-status').textContent,'離線');
});

test('dashboard keeps local assets modular and never embeds Coinglass pages directly',()=>{
  assert.match(sourceHtml, /assets\/js\/dashboard\.js/);
  assert.match(sourceHtml, /assets\/css\/layout\.css/);
  assert.doesNotMatch(sourceHtml, /<iframe[^>]+coinglass\.com/i);
  assert.match(html, /embed-widget-advanced-chart\.js/);
  assert.match(sourceHtml, /Farside 原始 ETF 資金流表格/);
  assert.match(sourceHtml, /bitcoin-etf-flows\/email-card/);
  assert.match(sourceHtml, /alternative\.me\/crypto\/fear-and-greed-index\.png/);
});
test('market overview mounts a TradingView widget instead of an iframe to CoinGlass',async t=>{
  const a=await boot(t);
  const el=a.d.getElementById('coinglass-iframe-container');
  assert.ok(el.querySelector('script[src*="embed-widget-advanced-chart.js"]'));
  assert.equal(el.querySelector('iframe[src*="coinglass.com"]'),null);
  a.w.toggleChartSource('local');
  assert.equal(a.d.getElementById('local-chart-container').style.display,'block');
  assert.match(a.d.getElementById('coinglass-source-link').href,/farside\.co\.uk/);
  assert.match(a.d.getElementById('btc-etf-flow-chart').src,/tftc\.io\/bitcoin-etf-flows\/email-card/);
  a.w.toggleChartSource('altcoin');
  assert.match(a.d.getElementById('coinglass-source-link').href,/alternative\.me/);
  assert.match(a.d.getElementById('crypto-fear-greed-chart').src,/fear-and-greed-index\.png/);
  a.w.toggleChartSource('coinglass');
  assert.match(a.d.getElementById('coinglass-source-link').href,/tradingview\.com/);
});

test('0050 scheduled snapshot replaces stale built-in holdings and displays official date',async t=>{
  const a=await boot(t);
  const list=Array.from({length:50},(_,i)=>({r:i+1,code:String(1000+i),name:'上市股'+i,w:2}));
  a.w.applyTw0050Snapshot({fund:'0050',source_trade_date:'2026-11-06',fetched_at:'2026-11-06T12:00:00Z',holdings:list});
  assert.equal(a.d.querySelector('#tw-weight-tbody tr td:nth-child(2)').textContent.trim(),'1000');
  assert.match(a.d.getElementById('tw-weight-note').textContent,/2026-11-06/);
  const bad=list.slice(0,3);
  assert.throws(()=>a.w.applyTw0050Snapshot({fund:'0050',holdings:bad}),/invalid/);
  assert.equal(a.d.querySelector('#tw-weight-tbody tr td:nth-child(2)').textContent.trim(),'1000');
});

test('0050 holding names from snapshots are escaped before rendering',async t=>{
  const a=await boot(t);
  const list=Array.from({length:50},(_,i)=>({r:i+1,code:String(1000+i),name:i===0?'<img src=x onerror=alert(1)>':'上市股'+i,w:2}));
  a.w.applyTw0050Snapshot({fund:'0050',holdings:list});
  assert.match(a.d.getElementById('tw-weight-tbody').textContent,/<img src=x onerror=alert\(1\)>/);
  assert.equal(a.d.querySelector('#tw-weight-tbody img'),null);
});

test('TDCC panel belongs exclusively to Taiwan market and is registered in section navigation',async t=>{
 const a=await boot(t);
 const tdcc=a.d.getElementById('panel-tdcc-0050');
 assert.ok(tdcc);
 assert.equal(tdcc.closest('[id^="market-view-"]')?.id,'market-view-tw-stock');
 assert.equal(a.d.querySelector('#market-view-crypto #panel-tdcc-0050'),null);
 assert.equal(a.d.querySelector('#market-view-us-stock #panel-tdcc-0050'),null);
 assert.equal(tdcc.getAttribute('data-nav'),'集保戶股權分散表');
 a.w.switchMarketView('us-stock');
 assert.equal(tdcc.getBoundingClientRect instanceof Function,true);
 assert.equal(a.d.getElementById('market-view-tw-stock').classList.contains('hidden'),true);
 a.w.switchMarketView('crypto');
 assert.equal(a.d.getElementById('market-view-tw-stock').classList.contains('hidden'),true);
 a.w.switchMarketView('tw-stock');
 assert.equal(a.d.getElementById('market-view-tw-stock').classList.contains('hidden'),false);
 assert.ok(a.d.getElementById('section-nav').textContent.includes('集保戶股權分散表'));
});
test('BTC option decision analysis module loads before Deribit renderer',()=>{
 assert.ok(sourceHtml.indexOf('assets/js/options-decision.js')<sourceHtml.indexOf('assets/js/deribit-options.js'));
 assert.match(sourceHtml,/BTC 選擇權分析/);
});
