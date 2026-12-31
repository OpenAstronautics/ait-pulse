'use strict';
const {setTimeout:sleep}=require('node:timers/promises');

// Port 0 keeps reservation and binding atomic. Require /health, not simply a
// printed port or a fixed delay. Only tests creating a private child use this.
async function ready(child,timeoutMs=120000){
 const started=Date.now();
 const deadline=started+timeoutMs;
 let text='',origin='',last='no bound port',attempts=0;
 const data=chunk=>{
  if(origin)return;
  text=(text+String(chunk)).slice(-2048);
  const found=text.match(/AIT Pulse [0-9.]+ (127\.0\.0\.1:\d+)\s/);
  if(found)origin='http://'+found[1]
 };
 child.stdout.on('data',data);
 try{
  while(Date.now()<deadline){
   if(child.exitCode!==null||child.signalCode)throw Error('Pulse child exited before readiness: '+(child.exitCode??child.signalCode));
   if(origin){
    attempts++;
    try{
     const r=await fetch(origin+'/health',{signal:AbortSignal.timeout(Math.max(1,Math.min(3000,deadline-Date.now())))});
     if(r.ok&&(await r.json()).product==='AIT-Pulse'){
      console.log('Health ready in',Date.now()-started,'ms, probes',attempts);
      return origin
     }
     last='unexpected health response '+r.status
    }catch(e){last=e.cause?.code||e.name}
   }
   await sleep(130)
  }
  throw Error('Loopback startup failed, child '+child.pid+', probes '+attempts+', '+last)
 }finally{child.stdout.off('data',data)}
}
module.exports={ready};
