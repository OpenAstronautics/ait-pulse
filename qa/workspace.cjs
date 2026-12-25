const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-workspace-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port',String(port),'--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:930}});
  const p=await context.newPage(),q=await context.newPage(),errors=[];
  for(const page of [p,q])page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.stack)});
  for(const pg of [p,q]){
   pg.setDefaultTimeout(60000);
   pg.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText)});
  }
  await p.goto(base+'/control');await p.waitForFunction(()=>state?.plan?.tasks.length===16);await p.waitForSelector('#pv-track');console.log('control ready');
  await q.goto(base+'/board');await q.waitForFunction(()=>state?.plan?.tasks.length===16);await q.waitForSelector('#pv-track');console.log('board ready');
  const shots=path.resolve(process.env.PULSE_ARTIFACT||dir,'evidence');fs.mkdirSync(shots,{recursive:true});

  const size=async page=>page.evaluate(()=>{
   const r=k=>document.querySelector(k).getBoundingClientRect(),axis=r('.axis .lane'),bar=r('#pv-track');
   const chart=document.getElementById('pv-curve');
   return {start:zoomMin,end:zoomMax,delta:[Math.abs(bar.x-axis.x),Math.abs(bar.right-axis.right)],chart:chart?chart.closest('.axis')!==null:false,curve:chart?[r('#pv-curve').x-axis.x,r('#pv-curve').right-axis.right,r('#pv-curve').bottom-r('.axis .tick').top]:null}
  });
  const shot=async(page,key)=>page.screenshot({path:path.join(shots,key+'.png')});
  const clickDrag=async(page,selector,ratio)=>{
   const r=await page.locator(selector).boundingBox();
   const w=(await page.locator('#pv-track').boundingBox()).width;
   await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();
   await page.mouse.move(r.x+r.width/2+ratio*w,r.y+r.height/2,{steps:6});await page.mouse.up();await page.waitForTimeout(180);
  };
  for(const pg of [p,q]){
   await pg.bringToFront();await pg.evaluate(()=>I18n.set('zh-CN'));await pg.waitForTimeout(420);
   const prefix=pg===p?'cmd':'hall';
   let info=await size(pg);
   assert.ok(!info.chart&&info.delta.every(x=>x<1),JSON.stringify(info));
   assert.equal(await pg.locator('#pv-track .pv-risk').count(),2);
   await shot(pg,prefix+'-plain');
   await pg.click('#pv-curve-toggle');await pg.waitForSelector('.axis #pv-curve');
   info=await size(pg);assert.ok(info.chart&&info.curve.every(n=>Math.abs(n)<1.5),JSON.stringify(info));
   assert.equal(await pg.locator('#pv-track canvas').count(),0);
   assert.equal(await pg.locator('#pv-curve').getAttribute('data-peak'),'5');
   if(pg===p)assert.equal((await size(q)).chart,false);
   await shot(pg,prefix+'-curve');
   await pg.click('#pv-next');let moved=await size(pg);
   assert.equal(moved.start-info.start,60);assert.equal(moved.end-info.end,60);
   await pg.click('#pv-prev');await clickDrag(pg,'#pv-track',0.1);moved=await size(pg);
   assert.ok(Math.abs(moved.start-info.start-(info.end-info.start)*.1)<3,JSON.stringify(moved));
   assert.equal(moved.end-moved.start,info.end-info.start);
   await clickDrag(pg,'.axis .lane',.1);const back=await size(pg);
   assert.ok(Math.abs(back.start-info.start)<3);
   await clickDrag(pg,'.pv-start',.1);const left=await size(pg);
   assert.ok(left.start>back.start&&left.end===back.end);
   await clickDrag(pg,'.pv-end',-.1);const right=await size(pg);
   assert.ok(right.start===left.start&&right.end<left.end);
   await pg.dblclick('#pv-track');assert.equal(await pg.inputValue('#pv-mode'),'auto');
   await pg.click('#pv-settings');await pg.uncheck('[data-pv=showCurve]');await pg.click('#pv-done');
   assert.equal((await size(pg)).chart,false);
   await pg.click('#pv-curve-toggle');await pg.waitForTimeout(500);
   await pg.reload();await pg.waitForSelector('.axis #pv-curve');await pg.waitForTimeout(250);
   for(const mode of ['task','team','group']){
    await pg.evaluate(layout=>PulseView.set({layout}),mode);
    const r=await size(pg);assert.ok(r.delta.every(n=>n<1)&&r.curve.every(n=>Math.abs(n)<1.5));
   }
   await pg.evaluate(()=>PulseView.set({layout:'task'}));
   console.log(prefix,'pan, edges, reset, curve, persistence, 3 views PASS')
  }
  await p.bringToFront();await p.waitForTimeout(400);
  assert.equal(await p.locator('#pv-tabs,#pv-newtab,.ait-tabs').count(),0);
  assert.equal(await p.locator('#pv-tools button').count(),5);
  assert.equal(await q.locator('#pv-tools').count(),0);
  for(const key of ['summary','history','library','ai']){
   await p.click('[data-tool='+key+']');await p.waitForSelector('#pv-pane-'+key);
   if(key==='library')await p.fill('#pv-lib-search','D03');
   if(key==='ai'){await p.fill('#pv-question','干涉');await p.click('#pv-ask');await p.waitForSelector('.ait-message.assistant')}
   await p.waitForTimeout(270);await shot(p,'pane-'+key)
  }
  await p.click('#pv-create');await p.fill('.pv-assistant:not([hidden]) textarea','draft');
  await p.click('[data-tool=library]');assert.equal(await p.inputValue('#pv-lib-search'),'D03');
  await p.click('[data-tool=ai]');assert.equal(await p.inputValue('.pv-assistant:not([hidden]) textarea'),'draft');
  await p.selectOption('#pv-session','1');assert.match(await p.innerText('#pv-chat-history'),/D03/);
  await p.click('[data-tool=ai]');await p.waitForSelector('#inspector.fold',{state:'attached'});
  await p.click('[data-tool=details]');await p.waitForSelector('#details');await p.waitForTimeout(350);
  await p.setViewportSize({width:960,height:600});await p.waitForTimeout(400);await p.click('[data-tool=summary]');await p.waitForTimeout(350);
  await shot(p,'compact');assert.ok(await p.isVisible('#pv-pane-summary'));
  assert.deepEqual(errors,[]);console.log('Persistent tools, sessions, compact pane PASS');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
