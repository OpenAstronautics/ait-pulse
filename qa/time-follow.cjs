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

  const sizes=pg=>pg.evaluate(()=>[zoomMin,zoomMax,...PulseView.overview()]);
  for(const pg of [p,q]){
   await pg.bringToFront();
   const r=await pg.evaluate(()=>{
    // Exercise the live clock independently of the reproducible demo snapshot.
    const saved=clockOffset,sample=state.plan.sample;state.plan.sample=false;
    try{
     clockOffset=Date.parse(state.plan.day+'T14:00:15+08:00')-Date.now();
     PulseView.set({timeMode:'relative',beforeMinutes:480,afterMinutes:240,spanMinutes:180,linked:true});
     const list=()=>[zoomMin,zoomMax,...PulseView.overview()];
     const first=list();clockOffset+=600000;PulseView.tick();const second=list();
     $('pv-prev').click();const paused=list();clockOffset+=3600000;PulseView.tick();const later=list();
     $('pv-now').click();const resumed=list();
     PulseView.set({linked:false,pastMinutes:60,spanMinutes:150});const independent=list();
     return {first,second,paused,later,resumed,independent}
    }finally{state.plan.sample=sample;clockOffset=saved;PulseView.tick()}
   });
   assert.deepEqual(r.first,[721,901,361,1081]);assert.deepEqual(r.second,[731,911,371,1091]);
   assert.deepEqual(r.paused,[671,851,371,1091]);assert.deepEqual(r.later,r.paused);
   assert.deepEqual(r.resumed,[791,971,431,1151]);assert.deepEqual(r.independent,[851,1001,431,1151]);
   const boundaries=await pg.evaluate(()=>{
    // Exercise the live clock independently of the reproducible demo snapshot.
    const saved=clockOffset,sample=state.plan.sample;state.plan.sample=false;
    try{
     const day=Date.parse(state.plan.day+'T00:00:00+08:00');
     const at=minutes=>{clockOffset=day+60000*minutes+15000-Date.now();PulseView.tick();return [zoomMin,zoomMax,...PulseView.overview()]};
     PulseView.set({timeMode:'relative',beforeMinutes:480,afterMinutes:240,spanMinutes:180,linked:true});
     const early=at(14),late=at(1424),away=at(1500);
     PulseView.set({timeMode:'auto'});const fit=[zoomMin,zoomMax,...PulseView.overview()];
     PulseView.set({timeMode:'past',hours:3,overviewHours:12});const legacy=at(799);
     return {early,late,away,fit,legacy}
    }finally{state.plan.sample=sample;clockOffset=saved;PulseView.tick()}
   });
   assert.deepEqual(boundaries.early,[-105,75,-465,255]);assert.deepEqual(boundaries.late,[1305,1485,945,1665]);
   assert.deepEqual(boundaries.away,boundaries.fit);assert.deepEqual(boundaries.legacy,[620,800,80,800]);
   for(const [preset,window,total] of [['review',180,720],['next',120,480],['fine',60,240],['day',1440,1440],['command',180,720]]){
    await pg.selectOption('#pv-horizon',preset);
    const [a,b,c,d]=await sizes(pg);
    if(preset==='day'){
     // Include the full calendar day plus rounded padding when the last task overruns.
     const padded=await pg.evaluate(()=>Math.max(1440,Math.ceil((Math.max(...state.plan.tasks.filter(timed).map(PulseView.end))+60)/30)*30));
     assert.deepEqual([a,b,c,d],[0,padded,0,padded])
    }else assert.deepEqual([b-a,d-c],[window,total],preset)
   }
   const rect=await pg.locator('#pv-selection [data-edge=end]').boundingBox();
   await pg.mouse.move(rect.x+rect.width/2,rect.y+rect.height/2);await pg.mouse.down();
   await pg.mouse.move(rect.x+50,rect.y+rect.height/2,{steps:5});await pg.mouse.up();
   const [a,b]=await sizes(pg);assert.ok(b-a>180);
   assert.equal(await pg.evaluate(()=>PulseView.v.timeMode),'manual');
   await pg.click('#pv-now');const [x,y]=await sizes(pg);assert.equal(y-x,b-a);
   assert.equal(await pg.evaluate(()=>PulseView.v.timeMode),'relative');
   const mode=await pg.evaluate(()=>{
    PulseView.set({autoResume:true,resumeSeconds:60});$('pv-prev').click();
    const fn=Date.now;try{Date.now=()=>fn()+70000;PulseView.tick();return PulseView.v.timeMode}finally{Date.now=fn}
   });assert.equal(mode,pg===q?'relative':'manual')
  }
  console.log('Follow, pause, auto-resume, separate ratios, five presets, resize and restore PASS');
  await p.bringToFront();await p.emulateMedia({colorScheme:'dark'});
  await p.evaluate(()=>{I18n.set('zh-CN');panel('inspector',true);PulseView.set({timeMode:'auto'})});
  await p.click('#pv-newtab');await p.waitForSelector('#pv-find');
  await p.screenshot({path:path.join(shots,'new-tab-zh.png')});
  await p.evaluate(()=>{panel('inspector',false);panel('rail',false)});
  const target=await p.evaluate(()=>state.plan.tasks.find(t=>t.name.includes('D09')));
  assert.ok(target);const id=target.id;
  const snapshot=()=>p.evaluate(id=>{const t=state.plan.tasks.find(t=>t.id===id);return {a:t.start,m:t.minutes,lo:zoomMin,hi:zoomMax,rev:state.rev,mode:PulseView.v.timeMode}},id);
  async function begin(edge='',multi=false){
   await p.evaluate(({id,multi})=>{
    const t=state.plan.tasks.find(t=>t.id===id);
    PulseView.set({timeMode:'manual',start:t.start-60,end:t.start+120,frozenLo:0,frozenHi:1440,edgePan:true,autoPad:true,autoResume:false});
    selection.clear();selection.add(id);if(multi)selection.add(state.plan.tasks.find(t=>t.name.includes('D08')).id);paintSelection()
   },{id,multi});await p.waitForTimeout(280);
   const loc=p.locator('.bar[data-pv-id="'+id+'"]'+(edge?' [data-edge='+edge+']':''));
   await loc.scrollIntoViewIfNeeded();
   const box=await loc.boundingBox(),lane=await p.locator('.axis .lane').boundingBox();
   const x=box.x+box.width/2,y=box.y+box.height/2;
   await p.mouse.move(x,y);await p.mouse.down();assert.deepEqual(await p.evaluate(()=>[drag?.edge,drag?.ids.length]),[edge||'move',multi?2:1]);
   return {x,y,lane}
  }
  async function pan(dir,cancel){
   const {lane,y}=await begin(),old=await snapshot();
   await p.mouse.move(lane.x+(dir===1?lane.width-3:3),y,{steps:6});
   await p.waitForFunction(({lo,dir})=>drag?.moved&&(zoomMin-lo)*dir>8,{lo:old.lo,dir},{timeout:5000});
   if(cancel)await p.keyboard.press('Escape');
   await p.mouse.up();await p.waitForFunction(()=>!drag&&!writing);await p.waitForTimeout(180);
   const next=await snapshot();
   if(cancel)assert.deepEqual(next,old);
   else{
    assert.ok((next.a-old.a)*dir>20,JSON.stringify(next));assert.equal(next.m,old.m);assert.equal(next.mode,'manual');
    assert.ok(next.a-next.lo>=18&&next.hi-next.a-next.m>=18,JSON.stringify(next))
   }
   console.log('Drag',dir,cancel?'cancelled':'committed',JSON.stringify(next))
  }
  await pan(1,true);
  {
   const {lane,y}=await begin(),old=await snapshot();let rejected=false;
   await p.route('**/api/change',async route=>{rejected=true;await route.fulfill({status:409,json:{error:'Synthetic stale edit'}})},{times:1});
   await p.mouse.move(lane.x+lane.width-3,y,{steps:6});
   await p.waitForFunction(lo=>zoomMin>lo+6,old.lo,{timeout:5000});await p.mouse.up();
   await p.waitForFunction(()=>!drag&&!writing);assert.ok(rejected);assert.deepEqual(await snapshot(),old);
   console.log('Rejected edit restores the window and task PASS')
  }
  await pan(1,false);await pan(-1,false);
  for(const edge of ['start','end','']){
   const {x,y,lane}=await begin(edge,!edge),old=await snapshot();
   const other=()=>p.evaluate(()=>state.plan.tasks.find(t=>t.name.includes('D08')).start);
   const orig=await other();
   await p.mouse.move(x+lane.width*.08,y,{steps:5});await p.mouse.up();await p.waitForFunction(()=>!drag&&!writing);
   const next=await snapshot();assert.ok(next.rev>old.rev,JSON.stringify(next));
   if(edge==='start'){assert.ok(next.a>old.a);assert.equal(next.a+next.m,old.a+old.m)}
   else if(edge==='end'){assert.equal(next.a,old.a);assert.ok(next.m>old.m)}
   else{assert.equal(await other()-orig,next.a-old.a);assert.ok(next.a>old.a)}
  }
  assert.deepEqual(errors,[]);console.log('Task edge scrolling, Escape rollback, padding, both resize handles, multi-selection PASS')
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
