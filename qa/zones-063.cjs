const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-zones-')),errors=[];
 const worker=spawn(process.env.PULSE_PYTHON||'python',['-u','-B','app/server.py','--no-open','--data',dir,'--port','0','--demo'],{windowsHide:true});
 let browser;
 try{
  const base=await require('./loopback-ready.cjs').ready(worker);
  browser=await chromium.launch({channel:'msedge',headless:true});
  const ctx=await browser.newContext({timezoneId:'Asia/Kolkata',locale:'en-US',viewport:{width:1200,height:740}});
  ctx.on('page',p=>p.on('pageerror',e=>{errors.push(e.message);console.log('page error',e.stack?.slice(0,340))}));
  const main=await ctx.newPage(),settings=await ctx.newPage(),board=await ctx.newPage();
  let fail=true;
  await main.route('**/api/time',r=>fail?r.fulfill({status:503,json:{error:'simulated'}}):r.continue());
  await main.goto(base+'/control');
  await main.waitForFunction(()=>document.querySelector('#siteSeconds.timeWarn')?.title.includes('host estimate'));
  fail=false;await main.waitForFunction(()=>PulseTime.now()&&!document.querySelector('#siteSeconds.timeWarn'));
  // A status notice must not detach an active pointer target on the controller.
  await main.waitForSelector('#chart .bar[data-pv-id]');
  const retained=await main.evaluate(async()=>{
   const frames=()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
   await frames();
   const bar=$('chart').querySelector('.bar[data-pv-id]'),notice=$('offline'),height=$('chart').clientHeight;
   notice.style.cssText='display:block!important;min-height:36px';offline('notice-height');
   await frames();const smaller=$('chart').clientHeight<height;
   notice.removeAttribute('style');offline('');await frames();
   return [smaller,bar.isConnected]
  });
  assert.deepEqual(retained,[true,true]);
  console.log('PASS status banner height preserves the active task bar');
  await board.goto(base+'/board');await board.waitForFunction(()=>!!state);
  await settings.goto(base+'/settings#'+encodeURIComponent(JSON.stringify({tab:'siteTime'})));
  await settings.waitForSelector('.timeConfig form');
  assert.equal(await settings.locator('button[data-tab=siteTime]').count(),0);
  assert.equal(await settings.locator('[data-zone-choice]').inputValue(),'system');
  assert.equal(await main.evaluate(()=>PulseTime.zoneLabel(Date.now())),'UTC+05:30');
  assert.equal(await settings.locator('.onboardSettings [data-clock]').count(),8);
  const before=await main.evaluate(()=>JSON.stringify(state.plan));
  await settings.selectOption('[data-zone-choice]','America/New_York');
  await main.waitForFunction(()=>PulseTime.zoneLabel(Date.parse('2026-07-01T00:00:00Z'))==='UTC−04:00');
  assert.equal(await board.evaluate(()=>PulseTime.zoneLabel(Date.now())),'UTC+05:30');
  const at=await main.evaluate(()=>['2026-03-08T06:59:00Z','2026-03-08T07:00:00Z','2026-11-01T05:00:00Z','2026-11-01T06:00:00Z'].map(d=>PulseTime.localDate(Date.parse(d)).toISOString().slice(11,16)));
  assert.deepEqual(at,['01:59','03:00','01:00','01:00']);
  assert.match(await main.evaluate(()=>PulseView.hhmm(10)),/^-1d /);
  await settings.selectOption('[data-zone-choice]','UTC');
  await main.waitForFunction(()=>PulseView.hhmm(480)==='00:00');
  assert.equal(await main.evaluate(()=>PulseView.planHH(480)),'08:00');
  assert.equal(await main.evaluate(()=>JSON.stringify(state.plan)),before);
  const id=await main.evaluate(()=>state.plan.tasks.find(t=>t.start===480||t.start>0).id);
  const task=await ctx.newPage();await task.goto(base+'/task#'+encodeURIComponent(JSON.stringify({id})));
  await task.waitForSelector('#start');
  const [start,original]=await task.evaluate(id=>[$('start').value,PulseView.hhmm(state.plan.tasks.find(t=>t.id===id).start).slice(-5)],id);
  assert.equal(start,original);
  assert.equal(await task.inputValue('#entryMode'),'zone');
  const dateCases=await task.evaluate(()=>{
   const march=PulseEntry.scale('2026-03-08','America/New_York'),nov=PulseEntry.scale('2026-11-01','America/New_York');
   const test=[];
   for(const [name,day] of [['UTC','2026-01-01'],['Asia/Shanghai','2026-01-01'],['Asia/Kathmandu','2026-01-01'],['Pacific/Kiritimati','2026-02-28'],['Pacific/Honolulu','2026-03-01'],['Australia/Lord_Howe','2026-10-04'],['America/New_York','2026-03-08'],['America/New_York','2026-11-01']]){
    const scale=PulseEntry.scale(day,name);
    for(let n=0;n<1440;n++){
     const p=scale.point(n);
     if(!scale.matches(p.date,p.time).includes(n))throw Error(name+' '+n)
    }
    test.push(name)
   }
   return [march.matches('2026-03-08','02:30'),nov.matches('2026-11-01','01:30'),nov.point(870).offset,test.length]
  });
  assert.deepEqual(dateCases,[[],[810,870],'UTC−05:00',8]);
  console.log('PASS 11520 minute projections, DST gaps and folds, 45 minute zone and opposite date boundaries');
  await settings.selectOption('#defaultEntryMode','utc');
  await task.waitForFunction(()=>PulseTime.entryMode==='utc');
  assert.equal(await task.inputValue('#entryMode'),'zone');
  await task.reload();await task.waitForSelector('#entryMode');
  assert.equal(await task.inputValue('#entryMode'),'utc');
  await settings.selectOption('#defaultEntryMode','zone');
  await settings.selectOption('[data-zone-choice]','America/New_York');
  await task.waitForFunction(()=>PulseTime.entryMode==='zone'&&PulseTime.zoneName==='America/New_York');
  await task.evaluate(()=>{state.plan.day='2026-11-01';edit(null,810)});
  assert.equal(await task.inputValue('#entryFold'),'810');
  assert.equal(await task.inputValue('#end'),'01:00');
  await task.selectOption('#entryFold','870');
  await task.selectOption('#entryMode','utc');
  assert.equal(await task.inputValue('#start'),'06:30');
  await task.selectOption('#entryMode','zone');
  assert.equal(await task.inputValue('#entryFold'),'870');
  await task.fill('#start','01:31');
  assert.equal(await task.inputValue('#entryFold'),'');
  await task.fill('#taskName','Synthetic');
  await task.click('#ok');assert.match(await task.innerText('#err'),/occurrence/);
  await task.evaluate(()=>{state.plan.day='2026-03-08';edit(null,870)});
  assert.equal(await task.inputValue('#start'),'01:30');
  assert.equal(await task.inputValue('#end'),'03:00');
  await task.fill('#start','02:12');await task.fill('#taskName','Synthetic');await task.click('#ok');
  assert.match(await task.innerText('#err'),/daylight saving/);
  await task.evaluate(()=>edit(null,870));await task.fill('#taskName','Integration rehearsal');
  if(process.env.PULSE_ARTIFACT){
   fs.mkdirSync(process.env.PULSE_ARTIFACT,{recursive:true});
   await task.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'task-en.png')});
   await task.evaluate(()=>{I18n.set('zh-CN');edit(null,870)});await task.fill('#taskName','合成演示 · 灯光联排');
   await task.waitForTimeout(350);await task.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'task-zh.png')});
   await task.evaluate(()=>I18n.set('en'))
  }
  await settings.selectOption('[data-zone-choice]','UTC');
  console.log('PASS dialog switches preserve fold, invalid times blocked, end instant, default persistence');

  await settings.reload();await settings.waitForSelector('[data-zone-choice]');
  assert.equal(await settings.locator('[data-zone-choice]').inputValue(),'UTC');
  await settings.selectOption('[data-zone-choice]','system');
  await main.waitForFunction(()=>PulseTime.zoneLabel(Date.now())==='UTC+05:30');
  await settings.click('[data-tab=appearance]');await settings.click('[data-tab=clock]');
  await settings.waitForSelector('.timeConfig form');
  await settings.locator('.onboardSettings summary').click();
  assert.equal(await settings.locator('#deviceVal').isVisible(),true);
  if(process.env.PULSE_ARTIFACT){fs.mkdirSync(process.env.PULSE_ARTIFACT,{recursive:true});await settings.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'settings.png')})}
  assert.deepEqual(errors,[]);
  console.log('PASS cold time error and recovery, combined settings, system zone, half-hour, DST, cross-day, task input, persistence, isolation')
 }finally{worker.kill();await browser?.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
