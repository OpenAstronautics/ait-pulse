// Run only against isolated native profiles and the loopback listener we create here.
const {launch,root,until,errors,sleep}=require('./lab.cjs');
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
const programs=path.join(process.env.LOCALAPPDATA,'Programs');
const layout=process.argv[2]&&fs.existsSync(path.join(process.argv[2],'02-AIT-Pulse-Server-User'))?
 ['02-AIT-Pulse-Server-User','01-AIT-Pulse','03-AIT-Pulse-Board']:['user','control','standalone'];
const folders=process.argv[2]?layout.map(r=>path.join(process.argv[2],r)):
 ['AIT Pulse Server (User)','AIT Pulse','AIT Pulse Board'].map(f=>path.join(programs,f));
const data=path.join(root,'term91','AIT-Pulse','UserServer');
const published=()=>fs.existsSync(path.join(data,'manager.json'));
const busy=process.env.PULSE_BUSY_PORT==='1';
const active=new Set();
let manager,gui,port,control,board;
async function start(kind,index) {
 const d=await launch(kind,folders[index],91+index);active.add(d);
 d.page.setDefaultTimeout(35000);return d;
}
async function close(d){if(d&&active.delete(d))await d.stop()}
async function live(d,role){
 await d.page.waitForFunction(role=>typeof state!=='undefined'&&state&&(board?role==='viewer':state.role===role)&&document.getElementById('offline').hidden&&(!board||rendered===state.rev),role,{timeout:65000})
}
async function startCenter(first){
 const since=await gui.evaluate(()=>performance.now());
 if(!first)await gui.click('#serviceStart');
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
async function verifyRoundTrip(label,op){
 const v=await control.page.evaluate(async op=>{
  const t=state.plan.tasks[0];
  const x=await api('/api/change',{op,...(op==='status'?{id:t.id,status:t.status===3?1:3}:{}),rev:state.rev,run:state.run,sid:state.sid,kind:state.kind,request:crypto.randomUUID().replaceAll('-','')});
  return {rev:x.rev,run:x.run,status:x.plan.tasks[0].status}
 },op);
 for(const d of [control,board]){
  await d.page.waitForFunction(v=>typeof state!=='undefined'&&state&&state.run===v.run&&state.rev===v.rev&&state.plan.tasks[0]?.status===v.status&&(!board||rendered===v.rev),v,{timeout:45000})
 }
 await control.page.waitForFunction(()=>lastLive?.matched>0&&lastLive.rev===state.liveRev,null,{timeout:35000});
 console.log(label,'snapshot, write, rendered and acknowledged',v.rev)
}
async function reconnect(previous){
 for(const [d,role] of [[control,'lead'],[board,'viewer']]){
  await d.page.waitForFunction(old=>typeof state!=='undefined'&&state&&state.run!==old,previous,{timeout:65000});
  await live(d,role)
 }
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
  if(process.env.PULSE_COLD_ONLY==='1'){await stopCenter();await close(manager);assert.deepEqual(errors,[]);console.log('COLD START PASS');return}
  control=await start('control',1);await pair(control,'lead');
  board=await start('standalone',2);await pair(board,'viewer');
  await verifyRoundTrip('Paired','demo');
  let before=await control.page.evaluate(()=>state.run);
  await stopCenter();
  for(const d of [control,board])await d.page.waitForFunction(()=>!document.getElementById('offline').hidden,null,{timeout:30000});
  const blocked=await control.page.evaluate(async()=>{
   try{await api('/api/change',{op:'demo',run:state.run,sid:state.sid,rev:state.rev,kind:state.kind,request:crypto.randomUUID().replaceAll('-','')});return false}
   catch(e){return e.code===503}
  });
  assert.ok(blocked);console.log('Offline write rejected, no local fallback');
  await startCenter(false);await reconnect(before);await verifyRoundTrip('After restart','status');
  before=await control.page.evaluate(()=>state.run);
  await close(board);await close(control);await stopCenter();
  control=await start('control',1);board=await start('standalone',2);
  for(const d of [control,board]){
   await d.page.waitForFunction(()=>!document.getElementById('offline').hidden,null,{timeout:30000});
   assert.ok(await d.page.evaluate(async()=>{const c=await api('/api/connection');return c.remote&&c.paired&&!state}))
  }
  await sleep(1600);await startCenter(false);await reconnect(before);await verifyRoundTrip('Clients first','status')
 }finally{
  if(socket.listening)socket.close();
  for(const d of [...active].reverse())if(d!==manager)await close(d);
  try{if(gui&&published()){await gui.evaluate(()=>api('service',{cmd:'stop'}));await until(()=>!published(),30000)}}finally{await close(manager)}
 }
 assert.deepEqual(errors,[]);console.log('NATIVE RECOVERY PASS')
})().catch(e=>{console.error(e);process.exitCode=1})
