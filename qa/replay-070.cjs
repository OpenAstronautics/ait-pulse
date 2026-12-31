'use strict';
const assert=require('node:assert/strict'),path=require('node:path');
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const script=path.resolve(__dirname,'../app/web/replay.js'),css=path.resolve(__dirname,'../app/web/replay.css');
const make=(rev,name,start,status)=>({
 sid:'synthetic-session',kind:rev<3?'live':'archived',rev,updated:'2030-01-01 23:00:00',
 lifecycle:{phase:rev<3?'running':'ended',startedAt:'2030-01-01T04:00:00Z',endedAt:rev===3?'2030-01-02T03:20:00Z':'',reason:rev===3?'Synthetic finish':''},
 plan:{day:'2030-01-01',model:'Synthetic',place:'Lab',tasks:[{id:'T1',source:1,name,team:'A、B',start,minutes:90,status,actual:'2030-01-01 23:00:00',done:rev===3?'2030-01-02 00:30:00':'',sequenceState:rev===3?'finished':'running',warning:'Avoid C',risk:{scope:'selected',teams:['B'],reason:'Shared bus'},note:'Synthetic note'}]},
 removed:[{kind:'archived',task:{id:'T2',source:2,name:'Removed synthetic',team:'C',start:650,minutes:20,status:4,note:'History'}}]
});
(async()=>{
 console.log('launching isolated Edge');
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 console.log('isolated Edge ready');
 try{
  const page=await browser.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="zh-CN"><body><main id="slot"></main></body></html>');
  await page.addStyleTag({path:css});await page.addScriptTag({path:script});
  const first=make(1,'Early <img src=x onerror="window.injected=true">',600,1),second=make(2,'Second',1400,1),last=make(3,'Final',1400,4);
  await page.evaluate(({first,second,last})=>{
   window.I18n={language:'zh-CN'};window.__frames=[first,second,last];window.__loads=[];
   window.__result={readonly:true,snapshot:last,frames:[{at:'2030-01-01T03:00:00Z',rev:1,actor:'QA',action:'Created'},{at:'2030-01-01T03:00:10Z',rev:2,actor:'QA',action:'Started'},{at:'2030-01-01T03:00:20Z',rev:3,actor:'QA',action:'Ended'}],loadFrame:async index=>{
    __loads.push(index);await new Promise(resolve=>setTimeout(resolve,index===1?300:10));return __frames[index]
   }};
   PulseReplay.mount(document.getElementById('slot'),__result);
  },{first,second,last});
  await page.waitForFunction(()=>document.querySelector('.pr-chart-bar')?.textContent==='Final');
  assert.match(await page.locator('.pr-chart').innerText(),/＋?1d|\+1d/);
  assert.equal(await page.locator('.pr-chart-row').count(),2);
  await page.locator('.pr-modes [data-mode=teams]').click();
  assert.equal(await page.locator('.pr-chart-row').count(),3);
  assert.ok(await page.locator('.pr-chart-risk').count()>=1);
  await page.locator('.pr-modes [data-mode=table]').click();
  assert.match(await page.locator('.pr-table').innerText(),/Removed synthetic/);
  assert.match(await page.locator('.pr-table').innerText(),/2030/);
  assert.match(await page.locator('.pr-table').innerText(),/Shared bus/);
  await page.locator('.pr-slider').evaluate(element=>{element.value='1';element.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.locator('.pr-slider').evaluate(element=>{element.value='0';element.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.waitForFunction(()=>document.querySelector('.pr-table tbody tr:nth-child(1) td:nth-child(2)')?.textContent.startsWith('Early'));
  await page.waitForTimeout(380);
  assert.match(await page.locator('.pr-table tbody tr:first-child td:nth-child(2)').innerText(),/^Early/);
  assert.equal(await page.locator('.pr-table img').count(),0);
  assert.equal(await page.evaluate(()=>window.injected),undefined);
  await page.locator('.pr-next').click();await page.waitForFunction(()=>document.querySelector('.pr-table tbody tr:first-child td:nth-child(2)')?.textContent==='Second');
  await page.locator('.pr-speed select').selectOption('4');await page.locator('.pr-play').click();await page.waitForFunction(()=>document.querySelector('.pr-table tbody tr:first-child td:nth-child(2)')?.textContent==='Final',null,{timeout:4500});
  await page.evaluate(()=>{I18n.language='en';window.dispatchEvent(new Event('pulse-locale'))});
  await page.waitForFunction(()=>document.querySelector('.pr-heading h2')?.textContent==='Test review');
  assert.match(await page.locator('.pr-table').innerText(),/Completed/);
  await page.evaluate(()=>PulseReplay.unmount(document.getElementById('slot')));
  assert.equal(await page.locator('#slot').innerText(),'');
  await page.evaluate(({last})=>PulseReplay.mount(document.getElementById('slot'),{readonly:true,snapshot:last}),{last});
  await page.waitForFunction(()=>document.querySelector('.pr-table')||document.querySelector('.pr-chart'));
  assert.match(await page.locator('.pr-notice').innerText(),/no step-by-step/);
  assert.ok(await page.locator('.pr-play').isDisabled());
  await page.evaluate(()=>PulseReplay.unmount(document.getElementById('slot')));
  assert.deepEqual(errors,[]);
  console.log('PASS replay 0.7.2 old snapshot, lazy frames, stale response, cross-day, 3 views, locale, escaped text, unmount');
 }catch(error){console.error('Replay assertion failed before browser cleanup',error);throw error}
 finally{
  await Promise.all(browser.contexts().map(c=>c.close()));
  let timer;
  const closed=await Promise.race([browser.close().then(()=>true).catch(()=>false),new Promise(resolve=>{timer=setTimeout(()=>resolve(false),180000)})]);
  clearTimeout(timer);
  if(!closed)throw Error('Isolated test browser did not close within 180 seconds');
 }
})().catch(error=>{console.error(error);process.exitCode=1});
