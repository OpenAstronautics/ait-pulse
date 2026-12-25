const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-workspace-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port',String(port),'--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  for(let i=0;i<Math.max(100,Number(process.env.PULSE_QA_STARTUP_MS||0)/150);i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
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

  const modal='dialog.pulse-pop[open]';
  const check=async(pg,kind)=>{
   await pg.waitForSelector(modal+'[data-kind='+kind+']');
   const result=await pg.locator(modal).evaluate(d=>{
    const box=d.getBoundingClientRect(),footer=d.querySelector('.pv-dialog-actions').getBoundingClientRect(),body=d.querySelector('.pulse-pop-body');
    return {overflow:body.scrollWidth-body.clientWidth,left:box.left,top:box.top,right:innerWidth-box.right,bottom:innerHeight-footer.bottom,actions:footer.height}
   });
   console.log(kind,JSON.stringify(result));
   assert.ok(result.overflow<3&&result.left>=-1&&result.right>=-1&&result.top>=-1&&result.bottom>=-1&&result.actions>=28)
  };
  const shot=async(pg,name)=>pg.locator(modal).screenshot({path:path.join(shots,'dialog-'+name+'.png')});
  const edit=()=>p.evaluate(()=>PulseTools.meta(state.plan.tasks[0]));
  await p.emulateMedia({colorScheme:'dark'});
  await edit();await p.selectOption('#pv-scope','selected');
  await check(p,'sequence');await p.click(modal+' [data-save]');
  assert.match(await p.innerText(modal+' [role=alert]'),/请选择/);
  await p.check('#pv-teams input[value=B]');await p.check('#pv-teams input[value=C]');
  await p.fill('#pv-reason','演示区共用同一画布，切换前请确认。');
  await p.selectOption('#pv-sequence','running');await p.check('#pv-pin');
  await p.fill('#pv-external','DEMO-01');await p.fill('#pv-warning','同步检查后确认。');
  await shot(p,'sequence-zh');await p.click(modal+' [data-save]');
  await p.waitForSelector(modal,{state:'detached',timeout:5000});
  await p.waitForFunction(()=>state.plan.tasks.some(t=>t.externalSequence==='DEMO-01'&&t.pinned&&t.risk.teams.join(',')==='B,C'));
  await edit();assert.equal(await p.inputValue('#pv-external'),'DEMO-01');
  await p.selectOption('#pv-scope','all');assert.equal(await p.isVisible('#pv-targets'),false);
  await p.selectOption('#pv-scope','none');assert.equal(await p.isVisible('#pv-reason'),false);
  await p.keyboard.press('Escape');await p.waitForSelector(modal,{state:'detached'});
  await p.evaluate(()=>I18n.set('en'));await edit();
  await p.setViewportSize({width:485,height:490});await check(p,'sequence');await shot(p,'sequence-en');
  assert.equal(await p.inputValue('#pv-scope'),'selected');
  await p.click(modal+' [data-close]');
  await p.evaluate(()=>PulseTools.open('library'));await p.fill('#pv-lib-search','D03');
  await p.evaluate(()=>PulseTools.openLibrary());await check(p,'picker');
  await p.fill('#pv-picker-lib-search','different');console.log('picker search typed');assert.equal(await p.inputValue('#pv-lib-search'),'D03');
  await p.keyboard.press('Escape');await p.waitForSelector(modal,{state:'detached'});
  console.log('picker dismissed');await p.evaluate(()=>{window.answer=null;I18n.confirm('删除这项工作？').then(value=>window.answer=value)});
  await check(p,'confirm');await p.keyboard.press('Escape');await p.waitForFunction(()=>window.answer===false);
  await p.evaluate(()=>{I18n.confirm('删除这项工作？').then(value=>window.answer=value)});
  await p.click(modal+' [data-accept]');await p.waitForFunction(()=>window.answer===true);
  for(const pg of [p,q]){
   for(const [width,height,scale] of [[1280,800,100],[640,550,125],[480,490,150]]){
    await pg.setViewportSize({width,height});await pg.evaluate(uiScale=>PulseView.set({uiScale}),scale);
    await pg.evaluate(()=>PulseView.settings());
    for(const page of ['clock','view','sizes']){
     await pg.click(modal+' [data-page='+page+']');await check(pg,'display');
     assert(await pg.isVisible(modal+' [data-pane='+page+']'));
     if(width===1280&&pg===q)await shot(pg,page+'-zh')
    }
    await pg.click('#pv-done');await pg.waitForSelector(modal,{state:'detached'})
   }
  }
  assert.deepEqual(errors,[]);console.log('Dialog checks passed');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
