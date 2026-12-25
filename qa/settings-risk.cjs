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

  for(const page of [p,q]){
   await page.bringToFront();await page.evaluate(()=>{I18n.set('zh-CN');PulseView.set({timeMode:'auto',rotate:false,showRisk:true,riskWaves:true})});
   await page.setViewportSize({width:1560,height:1100});await page.waitForTimeout(300);
   for(const layout of ['task','group','team']){
    await page.evaluate(layout=>PulseView.set({layout}),layout);
    const count=await page.evaluate(()=>{
     const n=s=>document.querySelectorAll(s).length;
     return [n('.pv-risk-source'),n('.pv-emitter'),n('.pv-moving'),n('#pv-track .pv-moving,.axis .pv-moving'),n('.pv-emitter-label'),n('.risk-key')]
    });
    assert.ok(count[0]>0&&count[1]===count[0]&&count[2]>0&&count[3]===0&&count[4]===count[0]&&count[5]===2,layout+JSON.stringify(count))
   }
   await page.evaluate(()=>PulseView.set({layout:'task'}));
   assert.ok(await page.locator('.pv-up').count()&&await page.locator('.pv-down').count());
   const selector='.pv-moving.pv-risk-all';
   assert.equal(await page.locator(selector).first().evaluate(el=>getComputedStyle(el,'::after').animationName),'pv-propagate');
   const v=await page.evaluate(()=>{
    const items=[...document.querySelectorAll('#chart > .gridrow > .lane > .pv-risk-all')];
    const start=items.findIndex(q=>q.classList.contains('pv-risk-source'));
    return items.every((el,i)=>i===start||parseFloat(el.style.getPropertyValue('--wave-from'))===(start-i)*100)
   });assert.ok(v);
   await page.click('.risk-key.selected');assert.ok(await page.locator('.pv-risk-selected.pv-risk-focus').count());
   assert.equal(await page.locator('.pv-risk-all:not(.pv-risk-muted)').count(),0);
   await page.click('.risk-key.selected');
   await page.emulateMedia({reducedMotion:'reduce'});
   assert.equal(await page.locator(selector).first().evaluate(el=>getComputedStyle(el,'::after').animationName),'none');
   assert.ok(await page.locator('.pv-risk-source').count());
   await page.emulateMedia({reducedMotion:'no-preference'});
   await page.evaluate(()=>PulseView.set({riskWaves:false}));
   assert.equal(await page.locator('.pv-moving').count(),0);assert.ok(await page.locator('.pv-emitter').count());
   await page.evaluate(()=>PulseView.set({riskWaves:true}));
   if(page===p){
    await page.evaluate(()=>{panel('inspector',false);panel('rail',false)});
    await page.waitForTimeout(400);
    for(const ms of [180,520,940]){
     await page.evaluate(ms=>{for(const a of document.getAnimations())if(a.animationName==='pv-propagate'){a.pause();a.currentTime=ms}},ms);
     await page.screenshot({path:path.join(shots,'wave-'+ms+'.png')})
    }
    await page.fill('#search','D01');await page.waitForFunction(()=>!document.querySelector('.pv-emitter'));
    assert.equal(await page.locator('.pv-moving').count(),0);assert.equal(await page.locator('#chart > .gridrow > .lane > .pv-risk-all').count(),1);
    await page.fill('#search','')
   }
  }
  console.log('Both roles: three views, directions, scope, source, focus and reduced motion PASS');
  const s=await context.newPage();s.on('pageerror',e=>{errors.push(e.message);console.log('settings error',e.stack)});
  await s.goto(base+'/settings#'+encodeURIComponent(JSON.stringify({tab:'screen'})));await s.waitForSelector('#hall-save');
  await s.evaluate(()=>I18n.set('zh-CN'));
  const control=await p.evaluate(()=>[PulseView.v.layout,PulseView.v.period,PulseView.v.timeMode,PulseView.v.beforeMinutes]);
  await s.selectOption('[data-hall=layout]','team');await s.check('[data-hall=rotate]');await s.fill('[data-hall=period]','37');
  await s.click('[data-hall-tab=timeline]');await s.selectOption('#pv-preset','next');
  await s.click('[data-hall-tab=order]');await s.uncheck('[data-hall=riskWaves]');
  assert.equal(await q.evaluate(()=>PulseView.v.layout),'task');
  await s.click('#hall-save');await s.waitForSelector('#hall-save:disabled');
  await q.waitForFunction(()=>PulseView.v.layout==='team'&&PulseView.v.period===37&&!PulseView.v.riskWaves&&PulseView.v.beforeMinutes===120,null,{timeout:6500});
  assert.deepEqual(await p.evaluate(()=>[PulseView.v.layout,PulseView.v.period,PulseView.v.timeMode,PulseView.v.beforeMinutes]),control);
  await q.reload();await q.waitForFunction(()=>state&&PulseView.v.period===37);
  assert.equal(await s.evaluate(()=>dirty),false);
  console.log('Explicit Apply, hall-only persistence and controller isolation PASS');
  const matrix=[];
  async function check(name){
   await s.waitForTimeout(135);
   const r=await s.evaluate(()=>{
    const root=document.querySelector('.ait-settings'),a=document.querySelector('#configPage article');
    const layout=[];
    for(const e of root.querySelectorAll('button,input:not([type=checkbox],[type=file],[type=range]),select:not([size]),textarea')){
     if(!e.getClientRects().length)continue;
     const rect=e.getBoundingClientRect();
     if(rect.width<=0||rect.height<31||rect.right>innerWidth+1||rect.left<a.getBoundingClientRect().left-1)layout.push([e.id||e.textContent.slice(0,20),rect.width,rect.height])
    }
    const cn=I18n.language==='en'?root.innerText.split('\n').filter(x=>/\p{Script=Han}/u.test(x)):[];
    return {overflow:a.scrollWidth-a.clientWidth,layout,cn}
   });
   matrix.push({name,...r});if(r.overflow>1||r.layout.length||r.cn.length)console.log('FAIL',name,JSON.stringify(r).slice(0,530))
  }
  for(const lang of ['zh-CN','en']){
   await s.evaluate(lang=>I18n.set(lang),lang);
   for(const [width,height] of [[620,410],[900,685],[1070,805],[1320,780]]){
    await s.setViewportSize({width,height});
    await s.click('[data-tab=screen]');await s.waitForSelector('#hall-save');
    for(const k of ['display','timeline','size','order']){
     await s.click('[data-hall-tab='+k+']');await check(lang+width+k);
     if(width===900)await s.screenshot({path:path.join(shots,'hall-'+k+'-'+lang+'.png')})
    }
    await s.click('[data-tab=presets]');await check(lang+width+'profiles');
    if(width===1070){
     const layout=await s.evaluate(()=>{
      const rect=id=>document.getElementById(id).getBoundingClientRect();
      const buttons=[...document.querySelectorAll('.pv-profile-toolbar button')];
      return [rect('comboName').top===rect('preset_workspaceName').top,
       rect('storeCombo').bottom<=innerHeight,rect('presetRows').right<=rect('comboName').left,
       buttons.every(b=>buttons.some(c=>c!==b&&c.offsetTop===b.offsetTop))]
     });
     assert.ok(layout.every(Boolean),lang+': default profile layout '+JSON.stringify(layout))
    }
    if(lang==='zh-CN'&&width===1320){
     for(const name of ['Canvas A','Canvas B','Canvas C']){
      await s.click('#pv-profile-add');await s.fill('#comboName',name);await s.fill('#preset_model','SYNTH-01');
      await s.click('#storeCombo');await s.waitForSelector('#pv-profile-export:enabled')
     }
     await s.click('#pv-profile-all');assert.equal(await s.locator('.pv-profile-list tbody input:checked').count(),3);
     assert.ok(await s.isDisabled('#pv-profile-edit'));assert.ok(await s.isDisabled('#pv-profile-activate'));
     await s.click('#pv-profile-all');await s.locator('.pv-profile-list tbody tr').first().dblclick();
     await s.click('#pv-profile-activate');await s.waitForSelector('.pv-default');
    }
    await s.screenshot({path:path.join(shots,'profiles-'+width+'-'+lang+'.png')});
   }
  }
  fs.writeFileSync(path.join(shots,'settings-layout.json'),JSON.stringify(matrix,null,2));
  assert.ok(matrix.every(x=>!x.layout.length&&x.overflow<=1&&!x.cn.length));assert.deepEqual(errors,[]);
  console.log('Settings matrix PASS',matrix.length)
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
