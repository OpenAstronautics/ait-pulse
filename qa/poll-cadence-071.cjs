// Deterministic watcher unit test. The virtual timestamps are not performance results.
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('app/web/app.js','utf8');
const watcher=source.slice(source.indexOf('async function watch(){'),source.indexOf('async function send('));
async function scenario(cost,jitter){
 let t=0,busy=0,requests=[],sentinel=0;
 const ctx={
  window:{},board:false,leavingBoard:false,authorizationLost:false,state:null,fetchGen:0,loadingScope:false,
  activePoll:null,scoped:'',drag:null,pending:null,retiredRun:null,awaitingRestart:false,
  platform:{web:''},AbortController,URLSearchParams,performance:{now:()=>t},
  Math:Object.assign(Object.create(Math),{random:()=>jitter}),offline:()=>{},
  delay:async ms=>{assert.ok(ms>0&&ms<=1060);t+=ms},
  api:async (path,body,options)=>{
   assert.ok(path.startsWith('/api/state?')&&!path.includes('since='));
   assert.equal(body,undefined);assert.ok(options.signal&&!options.signal.aborted);
   assert.equal(busy++,0);requests.push(t);
   try{
    if(requests.length===6)return {run:'current',pollWait:2};
    t+=cost;throw Object.assign(Error('simulated'),{code:cost===1500?'TIMEOUT':503})
   }finally{busy--}
  },
  accept:d=>{assert.equal(d.run,'current');sentinel++;ctx.leavingBoard=true}
 };
 await vm.runInNewContext(watcher+'\nwatch()',ctx);
 assert.equal(requests.length,6);assert.equal(sentinel,1);
 for(let i=1;i<requests.length;i++){
  const gap=requests[i]-requests[i-1];
  assert.ok(gap>=Math.max(175,cost+60));
  assert.ok(gap<=Math.max(1050,cost+160));
 }
 assert.equal(ctx.activePoll,null);
 return requests
}
(async()=>{
 for(const jitter of [0,0.99]) for(const cost of [0,650,1350,1500])await scenario(cost,jitter);
 console.log('PASS 8 cold watcher schedules: bounded pacing, jitter, one pending read, fresh snapshot only')
})().catch(e=>{console.error(e);process.exitCode=1})
