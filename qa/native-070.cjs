const {launch,root,until,errors}=require('./lab.cjs');
const fs=require('node:fs'),net=require('node:net'),path=require('node:path'),assert=require('node:assert/strict');
const dir=path.resolve(process.argv[2]),cfg=path.join(root,'term91','AIT-Pulse','UserServer');
const running=[];
async function open(role,folder,i){
 const env={APPDATA:path.join(root,'roam'+i)};
 fs.mkdirSync(env.APPDATA,{recursive:true});
 const d=await launch(role,path.join(dir,folder),i,env);running.push(d);return d
}
(async()=>{
 fs.mkdirSync(cfg,{recursive:true});
 const s=net.createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const port=s.address().port;await new Promise(r=>s.close(r));
 fs.writeFileSync(path.join(cfg,'service.json'),JSON.stringify({bind:'127.0.0.1',mode:'mdns',port,interval:60,retention:3}));
 let manager;
 try{
  manager=await open('manager','02-AIT-Pulse-Server-User',91);
  const p=manager.page;
  await p.waitForFunction(()=>activeCenter?.version==='0.7.2',null,{timeout:90000});
  for(const section of ['summary','network','users','currentTest','plans','archive','trash','storage','backup','events','siteTime']){
   await p.click('[data-view='+section+']');
   await p.locator('#'+section).waitFor({state:'visible'});
   assert.equal(await p.locator('[data-view='+section+']').first().getAttribute('aria-current'),'page');
  }
  await p.click('[data-view=archive]');
  await p.waitForSelector('[data-action=tab-current]',{timeout:30000});
  assert.ok(await p.locator('#archive .sa-empty').isVisible());
  await p.click('[data-action=tab-archives]');
  await p.locator('[data-action=import]').waitFor({state:'attached'});
  if(process.env.PULSE_SESSION_FIXTURE){
   await p.locator('[data-action=import]').setInputFiles(process.env.PULSE_SESSION_FIXTURE);
   await p.waitForSelector('[data-action=open]');
   await p.click('[data-action=open]');
   await p.waitForSelector('.sa-replay .pulse-replay[data-readonly=true]');
   await p.waitForSelector('.pr-prev:enabled');
   const current=await p.locator('.pr-step').innerText();
   await p.click('.pr-prev');
   await p.waitForFunction(v=>document.querySelector('.pr-step').innerText!==v,current);
   await p.click('.pr-mode[data-mode=teams]');await p.click('.pr-mode[data-mode=table]');
   await p.waitForSelector('.pulse-replay tbody tr');
   const layout=await p.evaluate(()=>{
    const box=selector=>document.querySelector(selector).getBoundingClientRect();
    document.querySelector('.adminBody main').scrollTop=0;
    return [box('.pr-heading').width,box('.pr-back').width,box('.pr-controls').width,box('.pr-play').width,Math.abs(box('.pr-next').top-box('.pr-prev').top),getComputedStyle(document.querySelector('.pr-table')).color]
   });
   console.log('Review layout',layout);
   assert.ok(layout[0]>230&&layout[1]<layout[2]/2&&layout[3]<layout[2]/3&&layout[4]<2);
   if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'review.png'),scale:'css'});
   const file=await p.evaluate(async()=>{
    const listed=await api('admin',{op:'session-list'});
    const exported=await api('admin',{op:'session-export',id:listed.sessions[0].id});
    return {count:listed.sessions.length,bytes:exported.base64,hash:exported.sha256}
   });
   assert.equal(file.count,1);const bytes=Buffer.from(file.bytes,'base64');
   assert.equal(bytes.toString('ascii',0,15),'SQLite format 3');
   assert.equal(require('node:crypto').createHash('sha256').update(bytes).digest('hex'),file.hash);
   await p.click('[role=tab][data-action=tab-archives]');
   await p.check('[data-action=select]');await p.click('[data-action=delete-selected]');
   await p.click('[data-action=confirm-preview]');
   await p.waitForFunction(()=>!document.querySelector('#archive .sa-row')&&!document.querySelector('#archive .sa-preview'));
   assert.equal(await p.evaluate(async()=>(await api('admin',{op:'session-list'})).sessions.length),0);
   await p.click('[data-action=tab-trash]');await p.waitForSelector('[data-action=recover]');
   await p.click('[data-action=recover]');
   await p.waitForFunction(()=>!document.querySelector('[data-action=recover]')&&document.querySelector('.sa-body .sa-empty'));
   assert.equal(await p.evaluate(async()=>(await api('admin',{op:'session-list'})).sessions.length),1);
   console.log('PASS packaged native recovery and frame navigation');
   console.log('PASS packaged native import, read-only review, export bytes, confirmed deletion in isolated center')
  }
  await p.click('[data-action=tab-review]');
  assert.equal(await p.locator('[data-action=tab-review]').getAttribute('aria-selected'),'true');
  await p.click('[data-action=tab-current]');
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'archive.png')});
  console.log('PASS server archive navigation and empty-state UI');
  await p.click('[data-view=network]');
  for(const [mode,panel] of [['ip','Ip'],['mdns','Mdns'],['dns','Dns'],['router','Router']]){
   await p.click('[data-access-tab='+mode+']');
   await p.locator('#accessPanel'+panel).waitFor({state:'visible'});
   assert.equal(await p.locator('[data-access-tab='+mode+']').getAttribute('aria-selected'),'true');
  }
  await p.click('[data-access-tab=ip]');
  assert.equal(await p.isChecked('#enableIp'),true);
  await p.click('[data-access-tab=mdns]');
  assert.equal(await p.isChecked('#enableMdns'),true);
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'network.png')});
  await p.click('#toggleHall');await p.click('dialog [data-accept]');await p.waitForFunction(()=>activeCenter.hall);
  await p.click('[data-view=backup]');await p.fill('#interval','38');await p.click('#saveBackupPolicy');
  await p.waitForFunction(()=>activeCenter.config.interval===38&&activeCenter.hall);
  await p.click('[data-view=network]');await p.selectOption('#mode','ip');await p.click('#configure');
  await p.waitForFunction(()=>activeCenter.endpoint.mode==='ip'&&activeCenter.config.accessModes.ip.enabled&&activeCenter.config.accessModes.mdns.enabled&&activeCenter.hall&&!activeCenter.pending);
  assert.ok(await p.evaluate(()=>activeCenter.endpoint.state==='local'&&activeCenter.endpoint.entries.every(entry=>entry.name==='127.0.0.1')));
  await p.click('[data-access-tab=dns]');
  await p.check('#enableDns');
  await p.fill('#domains','alpha.example.org\nbeta.example.org');await p.click('#configure');await p.click('dialog [data-accept]');
  await p.waitForFunction(()=>!activeCenter.hall&&activeCenter.pending&&activeCenter.config.accessModes.dns.enabled&&activeCenter.config.accessModes.dns.domains.length===2);
  assert.ok(await p.evaluate(()=>activeCenter.config.accessModes.ip.enabled&&activeCenter.config.accessModes.mdns.enabled));
  console.log('PASS server navigation, parallel IP and mDNS, DNS pending restart, hall boundary');
  await p.click('#manager-language');await p.selectOption('#pulse-lang','en');await p.click('dialog [data-close]');
  for(const section of ['network','currentTest','plans','archive','trash','storage','backup','siteTime']){
   await p.click('[data-view='+section+']');
   if(section==='siteTime')await p.waitForSelector('.timeConfig form',{timeout:30000});
   if(section==='archive')await p.waitForSelector('[data-action=tab-current]',{timeout:30000});
   if(section==='network')for(const mode of ['ip','mdns','dns','router']){
    await p.click('[data-access-tab='+mode+']');
    const visible=await p.evaluate(()=>document.body.innerText.split('\n').filter(line=>/\p{Script=Han}/u.test(line)));
    assert.deepEqual(visible,[],`Untranslated server network mode ${mode}`)
   }
   await p.waitForTimeout(500);
   if(process.env.PULSE_ARTIFACT&&['currentTest','storage'].includes(section))await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,section+'-en.png'),scale:'css'});
   const residual=await p.evaluate(()=>document.body.innerText.split('\n').filter(l=>/\p{Script=Han}/u.test(l)));
   console.log(section,'untranslated',residual.map(l=>l.slice(0,70)));
   assert.deepEqual(residual,[])
  }
  await p.click('[data-view=archive][data-archive-tab=archives]');
  for(const t of ['archives','trash','storage','review','current']){
   await p.click('[data-action=tab-'+t+']');
   await p.waitForTimeout(180);
   const mixed=await p.evaluate(()=>document.querySelector('#archive').innerText.split('\n').filter(l=>/\p{Script=Han}/u.test(l)));
   assert.deepEqual(mixed,[],t)
  }
  await p.click('[data-view=siteTime]');
  await p.selectOption('[data-zone-choice]','Asia/Tokyo');await p.waitForFunction(()=>document.querySelector('.zoneControl small').textContent==='Saved');
  await p.selectOption('[name=basis]','day');await p.click('.timeButtons button');
  await p.waitForFunction(()=>document.querySelector('.timeButtons span').innerText==='Applied');
  console.log('PASS server time settings, English, zone and day basis');
  if(process.env.PULSE_MANAGER_ONLY==='1'){assert.deepEqual(errors,[]);return}
  const control=await open('control','01-AIT-Pulse',92);
  await control.page.waitForFunction(()=>!!state&&!!PulseTime.now());
  await control.page.click('#clockEdit');
  const form=await control.get('settings');await form.waitForSelector('.timeConfig form');
  await form.waitForSelector('#deviceVal');await form.selectOption('[data-zone-choice]','UTC');
  await control.page.waitForFunction(()=>document.getElementById('localTime').previousElementSibling.textContent==='UTC+00:00');
  await form.fill('#elapsedVal','12:34:56');await form.click('[data-clock=elapsed][data-do=start]');
  await control.page.waitForFunction(()=>state.clocks.elapsed?.running);
  await form.click('[data-clock=elapsed][data-do=toggle]');
  await control.page.waitForFunction(()=>state.clocks.elapsed&&!state.clocks.elapsed.running);
  await form.selectOption('[data-zone-choice]','Asia/Kolkata');
  await control.page.waitForFunction(()=>PulseTime.zoneLabel(Date.now())==='UTC+05:30');
  await form.selectOption('#defaultEntryMode','utc');
  await control.page.waitForFunction(()=>PulseTime.entryMode==='utc');
  await form.click('#back');
  await until(()=>form.isClosed(),60000);
  await control.page.waitForFunction(()=>!writing&&!syncStale&&PulseLifecycle.editable(state),null,{timeout:60000});
  await control.page.click('#add');
  const task=await control.get('task');
  await task.waitForSelector('#entryMode');
  assert.equal(await task.inputValue('#entryMode'),'utc');
  await task.fill('#taskName','Synthetic local rehearsal');
  await task.fill('#start','01:15');
  await task.selectOption('#entryMode','zone');
  assert.equal(await task.inputValue('#start'),'06:45');
  await task.click('#ok');
  await control.page.waitForFunction(()=>state.plan.tasks.some(x=>x.name==='Synthetic local rehearsal'&&x.start===555));
  await until(()=>task.isClosed(),60000);
  await control.page.evaluate(()=>editWindow(state.plan.tasks.find(x=>x.name==='Synthetic local rehearsal')));
  const again=await control.get('task');await again.waitForSelector('#entryMode');
  assert.equal(await again.inputValue('#entryMode'),'utc');
  assert.equal(await again.inputValue('#start'),'01:15');
  await again.click('#cancel');
  console.log('PASS native UTC and configured entry, saved minute, reopened task and local default');
  console.log('PASS native control, zone propagation, clock start and pause');
  const cp=control.page;
  const lifecycle=async(op,phase)=>{
   await cp.click('[data-lifecycle-action='+op+']');
   await cp.click('dialog.pulse-lifecycle-dialog [data-action=confirm]');
   await cp.waitForFunction(phase=>state.lifecycle.phase===phase&&!document.querySelector('dialog.pulse-lifecycle-dialog[open]'),phase);
  };
  await lifecycle('pause','paused');assert.ok(await cp.isDisabled('#add'));
  await lifecycle('resume','running');
  await lifecycle('finish','ended');assert.ok(await cp.isDisabled('#add'));
  await cp.click('#pulse-lifecycle button');
  await cp.waitForSelector('.pulse-replay-list button');await cp.click('.pulse-replay-list button');
  await cp.waitForSelector('.pulse-replay-browser .pulse-replay[data-readonly=true]');
  await cp.click('.pulse-replay-browser .pr-prev');await cp.waitForFunction(()=>document.querySelector('.pulse-replay-browser .pr-next:enabled'));
  assert.equal(await cp.evaluate(()=>state.lifecycle.phase),'ended');
  if(process.env.PULSE_ARTIFACT)await cp.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'control-review.png')});
  await cp.keyboard.press('Escape');
  console.log('PASS native pause, resume, end and read-only Control review');
  const board=await open('standalone','03-AIT-Pulse-Board',93);
  const pref=await board.get('boardprefs');
  await pref.waitForSelector('#boardZone select');await pref.selectOption('#boardZone select','America/New_York');
  await pref.waitForFunction(()=>document.querySelector('#boardZone small').textContent.match(/Saved|已保存/));
  await board.page.waitForFunction(()=>document.getElementById('localTime').previousElementSibling.textContent.includes('UTC−0'));
  await Promise.all([pref.waitForEvent('close'),pref.evaluate(()=>{void platform.run('close')}).catch(e=>{if(!pref.isClosed())throw e})]);
  console.log('PASS native standalone preferences and role isolation');
  assert.deepEqual(errors,[])
 }finally{
  for(const d of running.reverse()){
   if(d===manager&&fs.existsSync(path.join(cfg,'manager.json')))await d.page.evaluate(()=>api('service',{cmd:'stop'})).catch(()=>{});
   await d.stop()
  }
 }
})().catch(e=>{console.error(e);process.exitCode=1});
