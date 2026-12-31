// Exercise the real browser UI and isolated Pulse server. Every case measures
// from the intercepted request to a fresh authoritative state and, for Board,
// a confirmed display ACK. No existing profile, account or schedule is used.
'use strict';
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {ready}=require('./loopback-ready.cjs');

const app=path.resolve(process.argv[2]||'app');
const repeats=Number(process.env.PULSE_RECOVERY_REPEATS||1);
assert.ok(Number.isInteger(repeats)&&repeats>=1&&repeats<=100,'PULSE_RECOVERY_REPEATS must be 1..100');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-recovery-065-'));
const child=spawn(path.join(app,'runtime','python.exe'),
 ['-B','-u','-X','utf8','server.py','--no-open','--data',data,'--port','0','--demo'],
 {cwd:app,env:{...process.env,LOCALAPPDATA:data,APPDATA:data},windowsHide:true});
let browser;

const now=()=>performance.now();
async function until(check,timeout,label){
 const deadline=now()+timeout;
 while(!check()){
  if(now()>deadline)throw Error('Timed out waiting for '+label);
  await sleep(10);
 }
}
function statePath(url){
 try{return new URL(url).pathname==='/api/state'}catch{return false}
}
function ackPath(url){
 try{return new URL(url).pathname==='/api/ack'}catch{return false}
}

(async()=>{
 const base=await ready(child);
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 const context=await browser.newContext({locale:'zh-CN'});
 const pageErrors=[];
 context.on('page',page=>page.on('pageerror',error=>pageErrors.push(String(error))));
 const writer=await context.newPage();
 await writer.goto(base+'/control',{waitUntil:'domcontentloaded',timeout:30000});
 await writer.waitForFunction(()=>typeof state!=='undefined'&&state?.plan?.tasks?.length===16,null,{timeout:30000});
 const results=[],failures=[];

 async function latest(){
  return writer.evaluate(()=>{
   const task=state.plan.tasks[0];
   return {run:state.run,sid:state.sid,rev:state.rev,id:task.id,status:task.status}
  });
 }
 async function change(){
  const value=await writer.evaluate(async()=>{
   const task=state.plan.tasks[0];
   const result=await api('/api/change',{
    op:'status',id:task.id,status:task.status===3?1:3,
    rev:state.rev,run:state.run,sid:state.sid,kind:state.kind,
    request:crypto.randomUUID().replaceAll('-','')
   });
   return {
    run:result.run,sid:result.sid,rev:result.rev,id:task.id,
    status:result.plan.tasks.find(item=>item.id===task.id).status
   };
  });
  await writer.waitForFunction(value=>state?.run===value.run&&state.rev===value.rev,value,{timeout:10000});
  return value;
 }
 async function caseRun(role,heldRead,withChange,blockFirstAck){
  const page=await context.newPage();
  await page.bringToFront();
  // Observe actual state acceptance and the next two frames in-page.
  // Keep the external completion check and its strict 5 s budget as well.
  await page.addInitScript(()=>{
    window.pulseEvidence={tasks:[],reads:[],frames:[],visibility:[[performance.now(),document.visibilityState]],gaps:[]};
    const ev=window.pulseEvidence;
    document.addEventListener('visibilitychange',()=>ev.visibility.push([performance.now(),document.visibilityState]));
    let tick=performance.now();setInterval(()=>{const t=performance.now();if(t-tick>300)ev.gaps.push([Math.round(tick),Math.round(t-tick)]);tick=t},100);
    new PerformanceObserver(list=>{for(const t of list.getEntries())if(t.duration>100)ev.tasks.push(Math.round(t.duration))}).observe({entryTypes:['longtask']});
    const original=window.fetch;
    window.fetch=async(...args)=>{
     if(!String(args[0]).startsWith('/api/state?'))return original(...args);
     const entry={start:performance.now()};ev.reads.push(entry);
     try{
      const response=await original(...args);
      const json=response.json.bind(response);
      response.json=async()=>{
       const data=await json();
       entry.json=performance.now();
       if(!data.same)requestAnimationFrame(()=>requestAnimationFrame(()=>{
        ev.frames.push({at:performance.now(),rev:state?.rev,hidden:document.getElementById('offline').hidden})
       }));
       return data
      };
      return response
     }finally{entry.end=performance.now()}
    }
  });
  let reads=0,heldAt=0,retryAt=0,firstAckAt=0;
  const snapshots=[],acknowledgments=[];
  let release;
  const blocked=new Promise(resolve=>{release=resolve});
  await page.route('**/api/state?*',async route=>{
   reads++;
   if(reads===heldRead){
    heldAt=now();
    await blocked;
    await route.abort('aborted').catch(()=>{});
    return;
   }
   if(heldAt&&!retryAt)retryAt=now();
   return route.continue();
  });
  if(blockFirstAck){
   await page.route('**/api/ack',async route=>{
    if(!firstAckAt){
     firstAckAt=now();
     await blocked;
     await route.abort('aborted').catch(()=>{});
     return;
    }
    return route.continue();
   });
  }
  page.on('response',async response=>{
   const time=now(),url=response.url();
   if(statePath(url)&&response.ok()&&time>=heldAt&&heldAt){
    try{snapshots.push({at:time,data:await response.json(),url})}catch{}
   }
   if(ackPath(url)&&response.ok()&&time>=heldAt&&heldAt){
    try{
     acknowledgments.push({
      at:time,post:response.request().postDataJSON(),
      data:await response.json()
     });
    }catch{}
   }
  });
  const name=[role,'read'+heldRead,withChange?'change':'steady',blockFirstAck?'held-ack':'normal-ack'].join('/');
  try{
   await page.goto(base+'/'+role,{waitUntil:'domcontentloaded',timeout:30000});
   await page.bringToFront();
   await until(()=>heldAt>0,12000,name+' intercepted read');
   if(heldRead===2){
    assert.ok(await page.evaluate(()=>Boolean(state?.plan?.tasks?.length===16)));
   }
   if(blockFirstAck)await until(()=>firstAckAt>0,5000,name+' intercepted ACK');
   const target=withChange?await change():await latest();
   const changedAt=now();
   const full=()=>snapshots.find(item=>{
    const d=item.data;
    return d?.run===target.run&&d.sid===target.sid&&d.rev===target.rev&&
     d.plan?.tasks?.find(task=>task.id===target.id)?.status===target.status;
   });
   await until(full,8500,name+' authoritative snapshot');
   await page.waitForFunction(([value,index])=>{
    const {frames,reads}=window.pulseEvidence;
    if(!frames.some(f=>f.rev===value.rev&&f.hidden&&f.at>=reads[index]?.json))return false;
    const task=state?.plan?.tasks?.find(item=>item.id===value.id);
    return state?.run===value.run&&state.sid===value.sid&&state.rev===value.rev&&
     task?.status===value.status&&$('offline').hidden&&(!board||rendered===value.rev);
   },[target,heldRead],{timeout:8500,polling:15}).catch(async err=>{
    console.log('state trace',JSON.stringify(await page.evaluate(()=>({rev:state?.rev,stale:syncStale,rendered,hidden:$('offline').hidden,p:window.pulseEvidence}))),pageErrors);throw err
   });
   const uiAt=now();
   const ack=()=>acknowledgments.find(item=>{
    const post=item.post,d=item.data;
    return item.at>=full().at&&post?.run===target.run&&post.rev===target.rev&&
     post.visible===true&&d?.run===target.run&&d.rev===target.rev&&d.matched>0;
   });
   if(role==='board')await until(ack,8500,name+' confirmed Board display');
   const endAt=role==='board'?Math.max(ack().at,uiAt):uiAt;
   const elapsed=Math.round(endAt-heldAt);
   const evidence=await page.evaluate(([index,rev])=>{
    const {reads,frames,tasks,gaps,visibility}=window.pulseEvidence;
    const baseline=reads[index-1].start;
    const received=reads[index]?.json;
    const painted=frames.find(x=>x.at>=received&&x.rev===rev&&x.hidden);
    return {bodyMs:Math.round(received-baseline),twoFramesMs:painted?Math.round(painted.at-baseline):null,longTasksMs:tasks,gaps,visibility}
   },[heldRead,target.rev]);
   assert.ok(Number.isFinite(evidence.twoFramesMs),'missing frame evidence');
   const item={...evidence,
    case:name,elapsedMs:elapsed,changedMs:Math.round(changedAt-heldAt),
    retryMs:Math.round(retryAt-heldAt),
    snapshotMs:Math.round(full().at-heldAt),
    uiMs:Math.round(uiAt-heldAt),
    ackMs:role==='board'?Math.round(ack().at-heldAt):null,
    rev:target.rev,reads
   };
   results.push(item);
   console.log(JSON.stringify(item));
   assert.ok(elapsed<5000&&evidence.twoFramesMs<5000,name+' recovery exceeded 5000 ms: '+elapsed);
  }catch(error){
   console.error('FAILED',name,error.message);
   failures.push(name)
  }finally{
   release();
   await page.close();
  }
 }
 for(let iteration=0;iteration<repeats;iteration++){
  for(const role of ['control','board'])
   for(const heldRead of [1,2])await caseRun(role,heldRead,true,false);
  for(const role of ['control','board'])
   await caseRun(role,2,false,false);
  await caseRun('board',2,true,true);
 }
 assert.deepEqual(failures,[]);
 assert.deepEqual(pageErrors,[]);
 console.log('PASS Pulse 0.6.5 fast recovery',JSON.stringify({
  cases:results.length,maxMs:Math.max(...results.map(item=>item.elapsedMs)),
  medianMs:results.map(item=>item.elapsedMs).sort((a,b)=>a-b)[Math.floor(results.length/2)]
 }));
})().catch(error=>{console.error(error);process.exitCode=1})
 .finally(async()=>{child.kill();await browser?.close()});
