const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-v050-field-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port',String(port),'--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:930}});
  context.setDefaultTimeout(60000);
  const p=await context.newPage(),q=await context.newPage(),errors=[];
  for(const page of [p,q])page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
  await p.goto(base+'/control');await p.waitForFunction(()=>state?.plan?.tasks.length===16);await p.waitForSelector('#pv-track');console.log('control ready');
  await q.goto(base+'/board');await q.waitForFunction(()=>state?.plan?.tasks.length===16);await q.waitForSelector('#pv-track');console.log('board ready');
  await p.selectOption('#chartMode','team');await q.waitForTimeout(300);assert.equal(await q.evaluate(()=>PulseView.v.layout),'task');
  await p.selectOption('#chartMode','task');
  for(const pg of [p,q])await pg.evaluate(()=>PulseView.set({timeMode:'auto'}));
  const check=await p.evaluate(()=>{const a=document.querySelector('#pv-track').getBoundingClientRect(),b=document.querySelector('.axis .lane').getBoundingClientRect();return [a.x-b.x,a.width-b.width]});
  assert.ok(check.every(x=>Math.abs(x)<1.5),check);
  const t=await p.evaluate(()=>state.plan.tasks.find(t=>t.status===1));assert.ok(t);
  const ok=await p.evaluate(t=>send('taskMeta',{id:t.id,changes:{sequenceState:'running',pinned:true,warning:'synthetic warning',risk:{scope:'all',teams:[],reason:'synthetic risk'}}}),t);assert.equal(ok,true);
  await q.waitForFunction(id=>state.plan.tasks.find(t=>t.id===id).risk?.reason==='synthetic risk',t.id);
  assert.ok(await p.locator('.pv-program-running').count());assert.ok(await q.locator('.pv-risk').count());
  // Place a running task before the server clock, verify the bar reaches the scan line.
  const now=await p.evaluate(()=>PulseView.minute());const start=Math.max(0,Math.min(1439,Math.floor(now)-90));
  assert.ok(now>start+10);
  assert.equal(await p.evaluate(({id,start})=>send('move',{id,start,minutes:10}),{id:t.id,start}),true);
  await p.evaluate(()=>PulseView.set({timeMode:'manual',start:0,end:Math.max(240,Math.ceil(PulseView.minute()+30))}));
  await p.waitForFunction(id=>document.querySelector('[data-pv-id="'+id+'"]')?.classList.contains('pv-extended'),t.id);
  const align=await p.evaluate(id=>{const bar=document.querySelector('[data-pv-id="'+id+'"]').getBoundingClientRect(),line=document.querySelector('.axis .now').getBoundingClientRect(),mark=document.querySelector('#pv-track-now').getBoundingClientRect();return [Math.abs(bar.right-line.left),Math.abs(mark.left-(()=>{const track=document.getElementById('pv-track'),r=track.getBoundingClientRect();return r.left+(PulseView.minute()-track.dataset.lo)/(track.dataset.hi-track.dataset.lo)*r.width})())]},t.id);
  assert.ok(align.every(n=>n<3),align);
  await p.evaluate(id=>send('taskMeta',{id,changes:{externalSequence:'synthetic-program'}}),t.id);
  await p.evaluate(id=>send('sequenceEvent',{id,event:{type:'sequence.started',sequenceId:'synthetic-program',runId:'run-001'}}),t.id);
  assert.equal(await p.evaluate(id=>send('sequenceEvent',{id,event:{type:'sequence.finished',sequenceId:'synthetic-program',runId:'run-001'}}),t.id),true);
  assert.ok(await p.locator('.pv-program-finished').count());
  assert.equal(await p.evaluate(id=>send('status',{id,status:4}),t.id),true);
  assert.ok(await p.evaluate(id=>state.plan.tasks.find(t=>t.id===id).observedEnd,t.id));
  assert.equal(await p.evaluate(()=>fetch('/api/hello',{headers:{'X-Pulse-Protocol':'9.0'}}).then(r=>r.status)),200);
  assert.equal(await p.evaluate(()=>fetch('/api/state',{headers:{'X-Pulse-Protocol':'9.0','X-Pulse':token}}).then(r=>r.status)),400);
  await p.click('#pv-settings');await p.locator('select[data-clock=timeMode]').selectOption('relative');await p.locator('input[data-clock=spanMinutes]').fill('3');await p.click('#pv-done');
  assert.equal(await p.evaluate(()=>zoomMax-zoomMin),180);assert.equal(await q.evaluate(()=>PulseView.v.timeMode),'auto');
  await p.evaluate(()=>PulseView.set({timeMode:'auto'}));
  await p.evaluate(()=>I18n.set('en'));await p.waitForFunction(()=>document.querySelector('#fileMenu').textContent==='File');
  await p.evaluate(()=>I18n.set('zh-CN'));await p.waitForFunction(()=>document.querySelector('#fileMenu').textContent==='文件');
  const modern=await p.evaluate(()=>api('/api/state'));assert.equal(modern.contract.version,'0.5.6');
  const created=await p.evaluate(()=>send('libraryAdd',{items:[{id:'synthetic-1',name:'Synthetic unplanned',team:'Team A',minutes:30,note:''}]}));assert.equal(created,true);
  const added=await p.evaluate(()=>state.plan.tasks.find(t=>t.name==='Synthetic unplanned'));assert.equal(added.status,5);assert.equal(added.start,null);
  await p.evaluate(id=>send('status',{id,status:6}),added.id);
  assert.equal(await p.evaluate(id=>state.plan.tasks.find(t=>t.id===id).status,added.id),6);
  const legacy=await p.evaluate(()=>fetch('/api/state',{headers:{'X-Pulse':token}}).then(r=>r.json()));assert.equal(legacy.plan.tasks.find(t=>t.id===added.id).status,0);
  await p.screenshot({path:path.join(dir,'control.png')});await q.screenshot({path:path.join(dir,'board.png')});
  assert.deepEqual(errors,[]);console.log('FIELD HTTP/UI PASS',dir);
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
