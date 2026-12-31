// Verify recovery against a real isolated Pulse UI and demo server.
// Time is measured at app.js DOM commit and two visible frames. A separate
// center response proves Board ACK. Synthetic data and profiles only.
'use strict';
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('node:child_process');
const {performance}=require('node:perf_hooks');
const {setTimeout:sleep}=require('node:timers/promises');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const assert=require('node:assert/strict');
const {ready}=require('./loopback-ready.cjs');

const app=path.resolve(process.argv[2]||'app');
const repeats=Number(process.env.PULSE_RECOVERY_REPEATS||3);
assert.ok(Number.isInteger(repeats)&&repeats>=1&&repeats<=100,'PULSE_RECOVERY_REPEATS must be 1..100');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-recovery-066-'));
const child=spawn(path.join(app,'runtime','python.exe'),
 ['-B','-u','-X','utf8','server.py','--no-open','--data',data,'--port','0','--demo'],
 {cwd:app,env:{...process.env,LOCALAPPDATA:data,APPDATA:data},windowsHide:true});
let browser;

const now=()=>performance.timeOrigin+performance.now();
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
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server',...(process.env.PULSE_SOFTWARE_RENDER==='1'?['--disable-gpu']:[])]});
 const context=await browser.newContext({locale:'zh-CN'});
 const pageErrors=[];
 context.on('page',page=>{
  page.on('pageerror',error=>{
   console.error('Page error',new URL(page.url()).pathname,error.stack||String(error));
   pageErrors.push(String(error));
  });
  page.on('requestfailed',req=>{
   if(['script','stylesheet','document'].includes(req.resourceType()))
    console.error('Asset failure',new URL(req.url()).pathname,req.failure()?.errorText);
  });
 });
 const writer=await context.newPage();
 await writer.goto(base+'/control',{waitUntil:'domcontentloaded',timeout:30000});
 await writer.waitForFunction(()=>typeof state!=='undefined'&&state?.plan?.tasks?.length===16,null,{timeout:30000});
 const results=[],failures=[],nodeGaps=[];
 let lastNode=now();
 const timer=setInterval(()=>{const t=now();if(t-lastNode>250)nodeGaps.push([t,Math.round(t-lastNode)]);lastNode=t},100);
 timer.unref();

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
   accept(result,true);
   return {
    run:result.run,sid:result.sid,rev:result.rev,id:task.id,
    status:result.plan.tasks.find(item=>item.id===task.id).status
   };
  });
  await writer.waitForFunction(value=>state?.run===value.run&&state.rev===value.rev,value,{timeout:10000});
  return value;
 }
 async function caseRun(role,heldRead,withChange,blockFirstAck,stress){
  const page=await context.newPage();
  await page.bringToFront();
  const traces=[];
  await page.exposeBinding('__pulseReport',(_source,event)=>{traces.push(event)});
  await page.addInitScript(()=>{
   const ev=window.pulseEvidence={gaps:[],longTasks:[],
    visibility:[[performance.timeOrigin+performance.now(),document.visibilityState]]};
   window.__pulseTrace=(stage,identity={})=>{
    const current=typeof state==='undefined'?null:state;
    const event={stage,at:performance.timeOrigin+performance.now(),
     run:identity.run,sid:identity.sid,rev:identity.rev,generation:identity.generation,
     visibility:document.visibilityState,hidden:document.hidden,
     offline:document.getElementById('offline')?.hidden,
     chartChildren:document.getElementById('chart')?.childElementCount??0,
     stateRun:current?.run,stateSid:current?.sid,stateRev:current?.rev};
    window.__pulseReport(event).catch(()=>{});
   };
   document.addEventListener('visibilitychange',()=>
    ev.visibility.push([performance.timeOrigin+performance.now(),document.visibilityState]));
   let tick=performance.now();
   setInterval(()=>{
    const t=performance.now(),gap=t-tick;
    if(gap>250)ev.gaps.push(Math.round(gap));
    tick=t
   },100);
   try{
    new PerformanceObserver(list=>{
     for(const entry of list.getEntries())
      if(entry.duration>=100)ev.longTasks.push(Math.round(entry.duration))
    }).observe({entryTypes:['longtask']})
   }catch{}
  });
  let reads=0,heldAt=0,retryAt=0,firstAckAt=0;
  const snapshots=[],acks=[];
  let release;
  const blocked=new Promise(resolve=>{release=resolve});
  await page.route('**/api/state?*',async route=>{
   reads++;
   if(reads===heldRead){
    if(role==='board'&&heldRead===2&&!blockFirstAck)
     await until(()=>acks.some(x=>x.post?.visible===true&&x.data?.matched>0),
      7000,'initial Board ACK');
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
   const at=now(),url=response.url();
   if(statePath(url)&&response.ok()){
    try{snapshots.push({at,data:await response.json(),url})}catch{}
   }
   if(ackPath(url)&&response.ok()){
    try{acks.push({at,post:response.request().postDataJSON(),data:await response.json()})}catch{}
   }
  });
  const name=[role,'read'+heldRead,withChange?'change':'steady',blockFirstAck?'held-ack':'normal-ack',stress].join('/');
  try{
   await page.goto(base+'/'+role,{waitUntil:'domcontentloaded',timeout:30000});
   await page.bringToFront();
   await until(()=>heldAt>0,12000,name+' intercepted read');
   if(heldRead===2){
    assert.ok(await page.evaluate(()=>Boolean(state?.plan?.tasks?.length===16)));
   }
   if(blockFirstAck)await until(()=>firstAckAt>0,5000,name+' intercepted ACK');
   if(stress==='long-task'){
    await page.evaluate(()=>{
     const start=performance.now();
     while(performance.now()-start<240){}
    })
   }
   if(stress==='injected-visibility'){
    // Headless Edge keeps separate pages visible even after bringToFront.
    // Inject just the visibility input, never a frame or an ACK.
    await page.evaluate(()=>{
     Object.defineProperties(document,{
      hidden:{configurable:true,get:()=>true},
      visibilityState:{configurable:true,get:()=>'hidden'}
     });
     document.dispatchEvent(new Event('visibilitychange'))
    });
    await sleep(300);
    assert.equal(await page.evaluate(()=>rendered),-1);
    await page.evaluate(()=>{
     delete document.hidden;delete document.visibilityState;
     document.dispatchEvent(new Event('visibilitychange'))
    })
   }
   const target=withChange?await change():await latest();
   await page.bringToFront();
   const changedAt=now();
   const full=()=>snapshots.find(item=>{
    if(item.at<heldAt)return false;
    const d=item.data;
    return d?.run===target.run&&d.sid===target.sid&&d.rev===target.rev&&
     d.plan?.tasks?.find(task=>task.id===target.id)?.status===target.status;
   });
   await until(full,8500,name+' authoritative full snapshot');
   const matching=stage=>traces.filter(x=>x.stage===stage&&x.run===target.run&&
    x.sid===target.sid&&x.rev===target.rev&&x.at>=heldAt);
   const sequence=()=>{
    for(const data of matching('data')){
    const dom=matching('dom').find(x=>x.at>=data.at&&
     x.generation===data.generation&&x.chartChildren>0);
    const frame1=matching('frame1').find(x=>dom&&x.at>=dom.at&&
     x.generation===dom.generation&&x.visibility==='visible'&&!x.hidden&&x.offline===true);
    const frame2=matching('frame2').find(x=>frame1&&x.at>frame1.at&&
     x.generation===frame1.generation&&x.visibility==='visible'&&!x.hidden&&x.offline===true);
    if(frame2)return {data,dom,frame1,frame2}
    }
    return null
   };
   await until(sequence,8500,name+' committed DOM and two visible frames');
   await page.waitForFunction(value=>{
    const task=state?.plan?.tasks?.find(x=>x.id===value.id);
    return state?.run===value.run&&state.sid===value.sid&&state.rev===value.rev&&
     task?.status===value.status&&$('offline').hidden&&(!board||rendered===value.rev);
   },target,{timeout:8500,polling:15});
   const uiObservedAt=now(),seq=sequence();
   const ack=()=>acks.find(x=>{
    const trace=matching('ack').find(t=>t.at>=seq.frame2.at&&
     t.generation===seq.frame2.generation);
    return trace&&x.at>=trace.at&&x.post?.run===target.run&&
     x.post.rev===target.rev&&x.post.visible===true&&
     x.data?.run===target.run&&x.data.rev===target.rev&&x.data.matched>0
   });
   if(role==='board')await until(ack,8500,name+' center-confirmed Board display');
   if(role==='board'&&!withChange)
    assert.ok(acks.some(x=>x.at<=heldAt&&x.post.rev===target.rev&&x.data.matched>0),
     'steady Board lacked pre-fault confirmation');
   const finishedAt=role==='board'?ack().at:seq.frame2.at;
   const elapsed=Math.round(finishedAt-heldAt);
   const ev=await page.evaluate(()=>window.pulseEvidence);
   const item={
    case:name,elapsedMs:elapsed,readBodyMs:Math.round(full().at-heldAt),
    dataMs:Math.round(seq.data.at-heldAt),
    domMs:Math.round(seq.dom.at-heldAt),
    frame1Ms:Math.round(seq.frame1.at-heldAt),
    frame2Ms:Math.round(seq.frame2.at-heldAt),
    ackMs:role==='board'?Math.round(ack().at-heldAt):null,
    changedMs:Math.round(changedAt-heldAt),
    retryMs:Math.round(retryAt-heldAt),uiObserverMs:Math.round(uiObservedAt-heldAt),
    hostGapsMs:nodeGaps.filter(([t])=>t>=heldAt&&t<=finishedAt).map(x=>x[1]),longTasksMs:ev.longTasks,gapsMs:ev.gaps,visibility:ev.visibility,
    rev:target.rev,reads
   };
   results.push(item);
   assert.ok(elapsed<5000,name+' exceeded 5000 ms from blocked read: '+elapsed);
   if(!withChange){
    await until(()=>matching('same').some(x=>x.at>seq.frame2.at),6500,name+' idle same-state response');
    const same=matching('same').find(x=>x.at>seq.frame2.at);
    await sleep(80);
    assert.ok(!traces.some(x=>x.at>same.at&&x.generation===same.generation&&
     ['dom','frame1','frame2'].includes(x.stage)),
     'same-state response fabricated a new frame');
    item.idleSameMs=Math.round(same.at-heldAt)
   }
   console.log(JSON.stringify(item));
   if(stress==='long-task')
    assert.ok(ev.longTasks.some(ms=>ms>=200)||ev.gaps.some(ms=>ms>=200),
     'long-task scenario did not actually delay the page');
   if(stress==='injected-visibility')
    assert.ok(ev.visibility.some(x=>x[1]==='hidden')&&
     ev.visibility.some(x=>x[1]==='visible'),'visibility lifecycle was not exercised');
  }catch(error){
   console.error('FAILED',name,error.message);
   console.error('trace',JSON.stringify(traces.map(t=>[t.stage,Math.round(t.at-heldAt),t.generation,t.rev,t.visibility,t.offline,t.chartChildren])),JSON.stringify(await page.evaluate(()=>window.pulseEvidence).catch(()=>null)));
   failures.push(name)
  }finally{
   release();
   await page.close();
  }
 }
 for(let round=0;round<repeats;round++){
  for(const role of ['control','board'])
   for(const heldRead of [1,2])await caseRun(role,heldRead,true,false,'foreground');
  for(const role of ['control','board'])
   await caseRun(role,2,false,false,'foreground');
  await caseRun('board',2,true,true,'foreground');
  if(round===0){
   await caseRun('control',2,true,false,'long-task');
   await caseRun('board',2,true,false,'injected-visibility')
  }
 }
 assert.deepEqual(failures,[]);
 assert.deepEqual(pageErrors,[]);
 console.log('PASS Pulse 0.7.2 visible-frame recovery',JSON.stringify({
  cases:results.length,maxMs:Math.max(...results.map(item=>item.elapsedMs)),
  medianMs:results.map(item=>item.elapsedMs).sort((a,b)=>a-b)[Math.floor(results.length/2)]
 }));
})().catch(error=>{console.error(error);process.exitCode=1})
 .finally(async()=>{child.kill();await browser?.close()});
