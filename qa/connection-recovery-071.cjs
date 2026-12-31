// AIT Pulse 0.7.2, including 0.7.0 baseline. Only isolated native profiles and a synthetic loopback center.
const {launch,root,until,errors,sleep}=require('./lab.cjs');
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),https=require('node:https'),crypto=require('node:crypto'),assert=require('node:assert/strict');
const {performance}=require('node:perf_hooks');
const programs=path.join(process.env.LOCALAPPDATA,'Programs');
const layout=process.argv[2]&&fs.existsSync(path.join(process.argv[2],'02-AIT-Pulse-Server-User'))?
 ['02-AIT-Pulse-Server-User','01-AIT-Pulse','03-AIT-Pulse-Board']:['user','control','standalone'];
const folders=process.argv[2]?layout.map(r=>path.join(process.argv[2],r)):
 ['AIT Pulse Server (User)','AIT Pulse','AIT Pulse Board'].map(f=>path.join(programs,f));
const data=path.join(root,'term91','AIT-Pulse','UserServer');
const published=()=>fs.existsSync(path.join(data,'manager.json'));
const busy=process.env.PULSE_BUSY_PORT==='1';
const active=new Set();
const deadlineMisses=[];
const expected=process.env.PULSE_QA_EXPECTED||'0.7.2';
const rounds=Number(process.env.PULSE_QA_CLIENT_FIRST_ROUNDS||1);
assert.ok(Number.isSafeInteger(rounds)&&rounds>=1&&rounds<=30);
let round=0,startRequestedAt;
async function armTrace(){
 // Only sample relative timings, response codes and allowed stage names. No
 // URLs, headers, response contents, session IDs or credentials leave the page.
 await Promise.all([control,board].map(d=>d.page.evaluate(()=>{
  const clock=()=>performance.timeOrigin+performance.now();
  const events=window.__connectionTrace=[];
  const append=e=>{if(events.length>=120)events.shift();events.push(e)};
  const original=window.fetch;
  window.fetch=function(input,options){
   const url=new URL(input instanceof Request?input.url:input,location.href);
   if(!['/api/state','/public/state','/api/ack','/api/live'].includes(url.pathname))
    return original.apply(this,arguments);
   const event={stage:url.pathname.endsWith('/state')?url.searchParams.has('since')?'poll':'snapshot':url.pathname.slice(5),start:clock(),cold:!state};
   append(event);
   const pending=original.apply(this,arguments);
   pending.then(r=>{event.code=r.status;event.end=clock()},e=>{
    event.error=['AbortError','TimeoutError','TypeError'].includes(e.name)?e.name:'Other';
    event.end=clock()
   });
   return pending
  };
  window.__pulseTrace=(stage,d)=>{
   if(stage==='frame2'&&!document.hidden)window.__lastVisible=d;
   if(['data','dom','frame1','frame2','ack','same'].includes(stage))
    append({stage:stage==='ack'?'visibleAck':stage,start:clock(),id:d.generation,visible:!document.hidden});
  }
 })))
}
async function dumpTrace(ready,label,probes){
 const epoch=performance.timeOrigin+ready.at;
 for(const [role,d] of [['control',control],['board',board]]){
  const events=await d.page.evaluate(base=>window.__connectionTrace.map(e=>{
   const {start,end,...rest}=e;
   return {...rest,atMs:Math.round(start-base),...(end===undefined?{}:{endMs:Math.round(end-base),durationMs:Math.round(end-start)})}
  }).filter(e=>e.atMs>=-5000||e.endMs>=-5000),epoch);
  console.log('TRACE',JSON.stringify({label,round,role,events}));
 }
 console.log('TRACE',JSON.stringify({label,round,role:'manager',events:probes}))
}
let manager,gui,port,control,board;
async function start(kind,index) {
 const d=await launch(kind,folders[index],91+index);active.add(d);
 d.page.setDefaultTimeout(35000);return d;
}
async function close(d){if(d&&active.delete(d))await d.stop()}
async function live(d,role){
 await d.page.waitForFunction(role=>typeof state!=='undefined'&&state&&(board?role==='viewer':state.role===role)&&document.getElementById('offline').hidden&&(!board||rendered===state.rev),role,{timeout:65000})
}
// Probe the isolated center itself. The manager UI may finish its own refresh
// after the center has already become available, so it is not a timing anchor.
async function health(pin){
 return new Promise((resolve,reject)=>{
  const request=https.get({hostname:'127.0.0.1',port,path:'/health',agent:false,secureContext:require('./center-tls.cjs')(data,pin),timeout:1000},response=>{
   const certificate=response.socket.getPeerCertificate(true).raw;
   if(!certificate||crypto.createHash('sha256').update(certificate).digest('hex')!==pin.toLowerCase()){
    response.resume();reject(Error('isolated center certificate fingerprint changed'));return
   }
   let body='';response.setEncoding('utf8');response.on('data',chunk=>body+=chunk);
   response.on('end',()=>{try{const data=JSON.parse(body);if(response.statusCode!==200||data.product!=='AIT-Pulse'||!data.run)throw Error('invalid health');resolve(data)}catch(error){reject(error)}})
  });
  request.on('timeout',()=>request.destroy(Error('health timeout')));request.on('error',reject)
 })
}
async function centerReadyAt(pin){
 const limit=performance.now()+65000;
 while(performance.now()<limit){
  try{const result=await health(pin);return {...result,at:performance.now()}}
  catch(error){if(error.message==='isolated center certificate fingerprint changed')throw error}
  await sleep(80)
 }
 throw Error('isolated center did not become readable')
}
async function startCenter(first){
 // A single manager WebView stays open over every round. Keep each round's
 // resource timing entries separate so a full buffer cannot hide /api/admin.
 const since=await gui.evaluate(first=>{
  performance.setResourceTimingBufferSize(4096);
  if(!first)performance.clearResourceTimings();
  return performance.now()
 },first);
 if(!first){
  startRequestedAt=performance.now();
  await gui.click('#serviceStart');
 }
 await gui.waitForFunction(()=>document.getElementById('pinText')?.value.length===64,null,{timeout:65000});
 const requests=await gui.evaluate(after=>performance.getEntriesByType('resource').filter(r=>r.startTime>after&&r.name.includes('/api/')).map(r=>[new URL(r.name).pathname,Math.round(r.startTime),r.responseStatus]),first?0:since);
 console.log('Center readiness [route,ms,status]',JSON.stringify(requests));
 assert.ok(published());assert.ok(requests.some(([p,t,s])=>p==='/api/admin'&&s===200));
 assert.ok(!requests.some(([p,t,s])=>s>=400),'Unexpected manager error during normal startup');
}
async function stopCenter(){
 await gui.click('#serviceStop');await gui.click('dialog [data-accept]');
 await gui.waitForFunction(()=>!document.getElementById('serviceStart').disabled&&!document.getElementById('pinText').value,null,{timeout:35000});
 assert.ok(!published());
}
async function pair(d,role){
 const params=await gui.evaluate(async role=>{
  const x=await api('admin',{op:'issue',person:'Synthetic '+role,role});
  return {op:'pair',host:'127.0.0.1',port:x.port,terminal:'QA '+role,role,pin:x.pin,code:x.code,remember:true}
 },role);
 assert.equal(params.port,port);
 if(role==='viewer'){
  const prefs=await d.get('boardprefs');
  await prefs.waitForSelector('#addr');await prefs.evaluate(()=>platform.run('close')).catch(()=>{});await until(()=>prefs.isClosed(),20000);
 }
 await d.page.waitForFunction(()=>typeof api==='function');
 const ok=await d.page.evaluate(async params=>{const x=await api('/api/connection',params);return x.remote&&x.paired&&x.remember&&x.role===params.role},params);
 assert.ok(ok);await d.page.reload();await live(d,role)
}
async function beginSyntheticSession(){
 const started=await control.page.evaluate(async()=>{
  const current=state;
  const command=(session,op,extra={})=>api('/api/change',{
    op,run:session.run,rev:session.rev,sid:session.sid,kind:session.kind,
    request:crypto.randomUUID().replaceAll('-',''),...extra
  });
  const draft=await command(current,'new',{
    copy:false,day:'2030-01-02',model:'Synthetic recovery',place:'QA bay',
    stage:'QA',serial:'SYN-001',workspaceName:'Synthetic'
  });
  const created=await command(draft,'create',{
    name:'Synthetic recovery task',short:'QA',team:'QA',
    note:'Synthetic only',start:570,minutes:30
  });
  const published=await command(created,'publish',{
    liveRev:current.rev,liveId:current.sid
  });
  return {sid:published.sid,run:published.run,rev:published.rev,
    status:published.plan.tasks[0].status,phase:published.lifecycle?.phase};
 });
 assert.equal(started.phase,'running');
 assert.ok(started.sid && started.sid.length===32);
 for(const d of [control,board]){
  await d.page.waitForFunction(v=>state?.run===v.run&&state?.sid===v.sid&&
    state?.rev===v.rev&&state?.lifecycle?.phase===v.phase&&
    (!board||rendered===v.rev),started,{timeout:45000})
 }
 console.log('Synthetic session published and rendered');
}
async function verifyRoundTrip(label,op){
 const v=await control.page.evaluate(async op=>{
  const t=state.plan.tasks[0];
  const x=await api('/api/change',{op,...(op==='status'?{id:t.id,status:t.status===3?1:3}:{}),rev:state.rev,run:state.run,sid:state.sid,kind:state.kind,request:crypto.randomUUID().replaceAll('-','')});
  return {rev:x.rev,run:x.run,status:x.plan.tasks[0].status,phase:x.lifecycle?.phase}
 },op);
 for(const d of [control,board]){
  await d.page.waitForFunction(v=>typeof state!=='undefined'&&state&&state.run===v.run&&
    state.rev===v.rev&&state.plan.tasks[0]?.status===v.status&&
    state.lifecycle?.phase===v.phase&&(!board||rendered===v.rev),v,{timeout:45000})
 }
 await control.page.waitForFunction(()=>lastLive?.matched>0&&lastLive.rev===state.liveRev,null,{timeout:35000});
 console.log(label,'snapshot, write, rendered and acknowledged',v.rev)
}
async function reconnectWithinFiveSeconds(ready,previous,label){
 assert.notEqual(ready.run,previous.run,'center restart must create a new run');
 const target={run:ready.run,sid:previous.sid,rev:previous.rev,
   status:previous.status,phase:previous.phase};
 // Keep the SLA assertion below independent of the diagnostics deadline.
 const budget=15000;
 const mark=part=>{const t=performance.now(); console.log(label,part,Math.round(t-ready.at),'ms');return t};
 let probes=0,successes=0,latest='no observation';
 const samples=[];
 const controlAt=control.page.waitForFunction(v=>window.__lastVisible?.run===v.run&&
   window.__lastVisible.sid===v.sid&&window.__lastVisible.rev===v.rev&&
   state?.run===v.run&&state.sid===v.sid&&state.rev===v.rev&&
   state.plan.tasks[0]?.status===v.status&&state.lifecycle?.phase===v.phase&&
   $('offline').hidden,target,{timeout:budget}).then(()=>mark('control'));
 const boardAt=board.page.waitForFunction(v=>state?.run===v.run&&state.sid===v.sid&&
   state.rev===v.rev&&state.plan.tasks[0]?.status===v.status&&
   state.lifecycle?.phase===v.phase&&rendered===v.rev&&
   $('offline').hidden,target,{timeout:budget}).then(()=>mark('board'));
 const ackAt=until(async()=>{
  const sample={atMs:Math.round(performance.now()-ready.at)};
  samples.push(sample);
  try{
   probes++;
   const report=await gui.evaluate(async()=>{
    const response=await fetch('/api/admin',{method:'POST',cache:'no-store',signal:AbortSignal.timeout(1900),headers:{'X-Pulse':platform.grant,'Content-Type':'application/json'},body:JSON.stringify({op:'summary'})});
    return response.ok?await response.json():null
   });
   if(report)successes++;
   sample.ok=!!report;
   const viewer=report?.users?.find(u=>u.terminal==='QA viewer'&&u.role==='viewer');
   latest=viewer?JSON.stringify(viewer.screens.map(s=>[s.rev,s.visible])):report?'no viewer':'no response';
   return viewer?.screens?.some(screen=>screen.visible&&screen.rev===target.rev)
  }catch(e){sample.error=['AbortError','TimeoutError','TypeError'].includes(e.name)?e.name:'Other';return false}
  finally{sample.endMs=Math.round(performance.now()-ready.at)}
 },budget).then(()=>mark('center confirmation'));
 const outcomes=await Promise.allSettled([controlAt,boardAt,ackAt]);
 console.log(label,'summary requests',probes,'responses',successes,'screens',latest);
 await dumpTrace(ready,label,samples);
 const times=outcomes.map(o=>{if(o.status==='rejected')throw o.reason;return o.value});
 const durations=times.map(t=>Math.round(t-ready.at));
 // Record service-start cost separately. Use the same observation clocks
 // for the whole wait and the established post-readiness bound.
 assert.ok(ready.at>=startRequestedAt);
 const [controlMs,boardMs,centerAckMs]=times.map(t=>Math.round(t-startRequestedAt));
 console.log('START-TO-VISIBLE',JSON.stringify({label,round,readyMs:Math.round(ready.at-startRequestedAt),
   controlMs,boardMs,centerAckMs}));
 console.log(label,'round',round,'controlMs',durations[0],'boardRenderMs',durations[1],'centerAckMs',durations[2]);
 // Still fail the run on any miss, but preserve downstream functional checks.
 if(!durations.every(t=>t>=0&&t<5000))deadlineMisses.push(label+' exceeded 5 seconds after center was readable');
}
(async()=>{
 const socket=net.createServer();await new Promise(r=>socket.listen(0,'127.0.0.1',r));port=socket.address().port;
 if(!busy)await new Promise(r=>socket.close(r));
 fs.mkdirSync(data,{recursive:true});
 fs.writeFileSync(path.join(data,'service.json'),JSON.stringify({bind:'127.0.0.1',port,interval:60,retention:3}),{flag:'wx'});
 try{
  manager=await start('manager',0);gui=manager.page;
  if(busy){
   await gui.waitForFunction(()=>!starting&&!serviceReady&&!document.getElementById('serviceStart').disabled,null,{timeout:65000});
   assert.ok(!published());
   assert.ok(await gui.evaluate(()=>!document.getElementById('pinText').value&&document.getElementById('issue').disabled&&
      !performance.getEntriesByType('resource').some(r=>r.name.endsWith('/api/admin'))));
   await new Promise(r=>socket.close(r));await startCenter(false);
   console.log('Busy port reported, no false ready, retry PASS')
  }else await startCenter(true);
  assert.equal(await gui.evaluate(()=>activeCenter?.version),expected,'center version mismatch');
  if(process.env.PULSE_COLD_ONLY==='1'){await stopCenter();await close(manager);assert.deepEqual(errors,[]);console.log('COLD START PASS');return}
  control=await start('control',1);await pair(control,'lead');
  board=await start('standalone',2);await pair(board,'viewer');
  await beginSyntheticSession();
  await verifyRoundTrip('Paired','status');
  let before=await control.page.evaluate(()=>({run:state.run,sid:state.sid,rev:state.rev,
    status:state.plan.tasks[0].status,phase:state.lifecycle?.phase}));
  let pin=await gui.inputValue('#pinText');
  await stopCenter();
  for(const d of [control,board])await d.page.waitForFunction(()=>!document.getElementById('offline').hidden,null,{timeout:30000});
  const blocked=await control.page.evaluate(async()=>{
   try{await api('/api/change',{op:'demo',run:state.run,sid:state.sid,rev:state.rev,kind:state.kind,request:crypto.randomUUID().replaceAll('-','')});return false}
   catch(e){return e.code===503}
  });
  assert.ok(blocked);console.log('Offline write rejected, no local fallback');
  await armTrace();
  let readyWatch=centerReadyAt(pin),startup=startCenter(false);
  startup.catch(()=>{});
  let ready=await readyWatch;
  await reconnectWithinFiveSeconds(ready,before,'After restart');
  await startup;await verifyRoundTrip('After restart','status');
  for(round=1;round<=rounds;round++){
   before=await control.page.evaluate(()=>({run:state.run,sid:state.sid,rev:state.rev,
     status:state.plan.tasks[0].status,phase:state.lifecycle?.phase}));
   pin=await gui.inputValue('#pinText');
   await close(board);await close(control);await stopCenter();
   control=await start('control',1);board=await start('standalone',2);await armTrace();
   for(const d of [control,board]){
    await d.page.waitForFunction(()=>!document.getElementById('offline').hidden,null,{timeout:30000});
    assert.ok(await d.page.evaluate(async()=>{const c=await api('/api/connection');return c.remote&&c.paired&&!state}))
   }
   await sleep(1600);
   readyWatch=centerReadyAt(pin);startup=startCenter(false);startup.catch(()=>{});
   ready=await readyWatch;
   await reconnectWithinFiveSeconds(ready,before,'Clients first');
   await startup;await verifyRoundTrip('Clients first','status');
  }
  const closed=await control.page.evaluate(async()=>{
   const command=(current,op,extra={})=>api('/api/change',{
    op,run:current.run,rev:current.rev,sid:current.sid,kind:current.kind,
    request:crypto.randomUUID().replaceAll('-',''),...extra
   });
   const current=state;
   const paused=await command(current,'pause',{reason:'Synthetic pause'});
   let blocked=false;
   try{await command(paused,'status',{id:paused.plan.tasks[0].id,status:4})}
   catch(e){blocked=e.code===400||e.code===409}
   if(!blocked)throw Error('paused session accepted a task write');
   const resumed=await command(paused,'resume');
   const done=await command(resumed,'status',{id:resumed.plan.tasks[0].id,status:4});
   const ended=await command(done,'finish',{reason:'Synthetic completion'});
   let late=false;
   try{await command(ended,'status',{id:ended.plan.tasks[0].id,status:3})}
   catch(e){late=e.code===400||e.code===409}
   if(!late)throw Error('finished session accepted a task write');
   return {sid:ended.sid,rev:ended.rev,run:ended.run,phase:ended.lifecycle?.phase};
  });
  assert.equal(closed.phase,'ended');
  for(const d of [control,board])await d.page.waitForFunction(v=>state?.sid===v.sid&&
   state?.rev===v.rev&&state.lifecycle?.phase==='ended'&&
   (!board||rendered===v.rev),closed,{timeout:45000});
  const protectedArchive=await gui.evaluate(async id=>{
   const listed=await api('admin',{op:'session-list'});
   return listed.sessions.find(item=>item.id===id)?.protected
  },closed.sid);
  assert.equal(protectedArchive,true);
  console.log('Lifecycle pause/resume/finish, protected live, no stale writes PASS');
  const viewerId=await gui.evaluate(async()=>{
   const response=await api('admin',{op:'summary'});
   return response.users.find(user=>user.terminal==='QA viewer'&&user.role==='viewer')?.id
  });
  assert.ok(viewerId,'synthetic board identity missing');
  await gui.evaluate(id=>api('admin',{op:'revoke',id}),viewerId);
  await board.page.waitForFunction(()=>authorizationLost&&state===null&&document.querySelector('main')?.hidden,null,{timeout:18000});
  await control.page.waitForFunction(()=>state?.role==='lead'&&$('offline').hidden,null,{timeout:10000});
  console.log('Revoked board denied; paired control still connected')
 }finally{
  if(socket.listening)socket.close();
  for(const d of [...active].reverse())if(d!==manager)await close(d).catch(()=>errors.push('client cleanup failed'));
  try{if(gui&&!gui.isClosed()&&published()){await gui.evaluate(()=>api('service',{cmd:'stop'}));await until(()=>!published(),30000)}}finally{await close(manager)}
 }
 assert.deepEqual(errors,[]);console.log('Native functional checks PASS');
 assert.deepEqual(deadlineMisses,[]);console.log('NATIVE RECOVERY PASS')
})().catch(e=>{console.error(e);process.exitCode=1})
