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
   const selection=r('#pv-selection'),{lo,hi}=document.getElementById('pv-track').dataset;
   const x=t=>bar.x+(t-lo)/(hi-lo)*bar.width;
   return {start:zoomMin,end:zoomMax,delta:[Math.abs(bar.x-axis.x),Math.abs(bar.right-axis.right),
     Math.abs(x(zoomMin)-selection.x),Math.abs(x(zoomMax)-selection.right)],span:hi-lo,ratio:selection.width/bar.width}
  });
  const shot=async(page,key)=>page.screenshot({path:path.join(shots,key+'.png')});
  const clickDrag=async(page,selector,ratio)=>{
   const r=await page.locator(selector).boundingBox();
   const w=(await page.locator('#pv-track').boundingBox()).width;
   await page.mouse.move(r.x+r.width/2,r.y+r.height/2);await page.mouse.down();
   await page.mouse.move(r.x+r.width/2+ratio*w,r.y+r.height/2,{steps:6});await page.mouse.up();await page.waitForTimeout(180);
  };
  for(const pg of [p,q]){
   await pg.bringToFront();await pg.evaluate(()=>{I18n.set('zh-CN');PulseView.set({timeMode:'auto'})});await pg.waitForTimeout(420);
   const prefix=pg===p?'cmd':'hall';
   let info=await size(pg);
   assert.ok(info.ratio<1&&info.delta.every(x=>x<1),JSON.stringify(info));
   assert.equal(await pg.locator('#pv-track .pv-risk').count(),2);
   await shot(pg,prefix+'-plain');
   assert.equal(await pg.locator('.axis canvas,#pv-curve-toggle,.axis #pv-peak').count(),0);
   assert.equal(await pg.locator('#pv-track #pv-load').count(),1);
   assert.ok(+await pg.locator('#pv-load').getAttribute('data-peak')>=5);
   const motion=()=>pg.evaluate(()=>getComputedStyle(document.querySelector('.pv-program-running'),'::after').animationName);
   assert.equal(await motion(),'pv-charge');
   const visual=await pg.evaluate(()=>{
    const running=document.querySelector('.pv-program-running'),waiting=document.querySelector('.pv-program-finished');
    return [getComputedStyle(running,'::after').backgroundImage,getComputedStyle(waiting).outlineColor]
   });
   assert.ok(!visual[0].includes('255, 255, 255'));assert.equal(visual[1],'rgb(237, 151, 26)');
   assert.equal(await pg.evaluate(()=>getComputedStyle(document.querySelector('.pv-program-finished')).animationName),'pv-pulse');
   await pg.emulateMedia({reducedMotion:'reduce'});assert.equal(await motion(),'none');
   await pg.emulateMedia({reducedMotion:'no-preference'});
   // Fit can already reach midnight when running tasks overrun. Pan from a known interior window.
   await pg.evaluate(()=>PulseView.set({timeMode:'manual',start:420,end:1050,frozenLo:0,frozenHi:1440}));
   info=await size(pg);
   await pg.click('#pv-next');let moved=await size(pg);
   assert.equal(moved.start-info.start,60);assert.equal(moved.end-info.end,60);
   await pg.click('#pv-prev');await clickDrag(pg,'#pv-selection',0.1);moved=await size(pg);
   assert.ok(Math.abs(moved.start-info.start-info.span*.1)<3,JSON.stringify(moved));
   assert.equal(moved.end-moved.start,info.end-info.start);
   await clickDrag(pg,'.axis .lane',.1*info.span/(info.end-info.start));const back=await size(pg);
   assert.ok(Math.abs(back.start-info.start)<3);
   await clickDrag(pg,'.pv-start',.1);const left=await size(pg);
   assert.ok(left.start>back.start&&left.end===back.end);
   await clickDrag(pg,'.pv-end',-.1);const right=await size(pg);
   assert.ok(right.start===left.start&&right.end<left.end);
   await pg.dblclick('#pv-track');assert.equal(await pg.inputValue('#pv-mode'),'auto');
   await pg.selectOption('#pv-horizon','command');
   await pg.click('#pv-settings');await pg.fill('[data-clock=spanMinutes]','3');await pg.click('#pv-done');
   const past=await size(pg);assert.equal(past.span,720);assert.ok(Math.abs(past.ratio-.25)<.002,JSON.stringify(past));
   if(pg===p)assert.notEqual(await q.inputValue('#pv-mode'),'manual');
   await pg.waitForTimeout(550);await pg.reload();await pg.waitForSelector('#pv-selection');await pg.waitForTimeout(350);
   assert.ok(Math.abs((await size(pg)).ratio-.25)<.002);
   await shot(pg,prefix+'-past');
   await clickDrag(pg,'#pv-selection',-.12);
   const history=await size(pg);
   assert.ok(Math.abs(history.start-past.start+86)<4&&history.delta.every(n=>n<1),JSON.stringify(history));
   await shot(pg,prefix+'-history');
   for(const mode of ['task','team','group']){
    await pg.evaluate(layout=>PulseView.set({layout}),mode);
    const r=await size(pg);assert.ok(r.delta.every(n=>n<1)&&Math.abs(r.ratio-.25)<.002);
   }
   await pg.evaluate(()=>PulseView.set({layout:'task',timeMode:'auto'}));
   console.log(prefix,'pan, edges, reset, overview, charging, persistence, 3 views PASS')
  }
  await p.bringToFront();await p.waitForTimeout(400);
  assert.equal(await p.locator('#pv-tabs,#pv-newtab').count(),2);
  assert.equal(await p.locator('#pv-tools').count(),0);
  assert.equal(await q.locator('#pv-tools,#pv-tabs').count(),0);
  for(const key of ['summary','history','library','ai']){
   await p.click('#pv-newtab');await p.click('[data-open='+key+']');await p.waitForSelector('#pv-pane-'+key);
   if(key==='library')await p.fill('#pv-lib-search','D03');
   if(key==='ai'){await p.fill('#pv-question','干涉');await p.click('#pv-ask');await p.waitForSelector('.ait-message.assistant')}
   await p.waitForTimeout(270);await shot(p,'pane-'+key)
  }
  await p.click('#pv-newtab');await p.click('[data-open=ai]');await p.fill('.pv-assistant:not([hidden]) textarea','draft');
  await p.click('[data-tool=library]');assert.equal(await p.inputValue('#pv-lib-search'),'D03');
  await p.locator('[data-tool=ai]').last().click();assert.equal(await p.inputValue('.pv-assistant:not([hidden]) textarea'),'draft');
  await p.locator('[data-tool=ai]').first().click();assert.match(await p.innerText('#pv-chat-history'),/D03/);
  await p.click('#inspectorClose');await p.waitForSelector('#inspector.fold',{state:'attached'});
  await p.click('#detailsToggle');await p.click('[data-tool=details]');await p.waitForSelector('#details');await p.waitForTimeout(350);
  await p.setViewportSize({width:960,height:600});await p.waitForTimeout(400);await p.click('#detailsToggle');await p.click('[data-tool=summary]');await p.waitForTimeout(350);
  await shot(p,'compact');assert.ok(await p.isVisible('#pv-pane-summary'));
  assert.deepEqual(errors,[]);console.log('Persistent tools, sessions, compact pane PASS');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
