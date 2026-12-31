// Synchronously control the callback queue around the production state machine.
// A timer may request a frame. It must never certify that a frame was shown.
'use strict';
const vm=require('node:vm'),fs=require('node:fs'),assert=require('node:assert/strict');
const src=fs.readFileSync(process.argv[2]||'app/web/app.js','utf8');
const from=src.indexOf('let beatBusy=false;'),to=src.indexOf('async function loadNow(',from);
assert.ok(from>0&&to>from);
const tick=async()=>{for(let i=0;i<6;i++)await Promise.resolve()};
const frames=[],timers=new Map(),acks=[],trace=[],els={};
let now=1740,id=0,throwRender=false,server='a';
const ctx={
 state:null,performance:{now:()=>now},board:true,key:'test',rendered:-1,authorizationLost:false,
 leavingBoard:false,lastStateSeen:0,drag:null,pending:null,lastLive:null,lastSeq:0,page:0,clockSamples:new Map(),
 platform:{tool:false,web:'',initial:{},local:{}},document:{hidden:false},
 window:{__pulseTrace:(stage,meta)=>trace.push([stage,meta.generation,meta.rev])},
 $:x=>els[x]??={textContent:'',hidden:true},offline(){},showLive(){},stamp(){},
 render(){if(throwRender)throw Error('injected DOM failure')},
 api:async(route,d)=>{acks.push(d);return {run:server,rev:d.rev}},
 requestAnimationFrame:f=>frames.push(f),setTimeout:(f,t)=>{timers.set(++id,{f,t});return id},clearTimeout:i=>timers.delete(i)
};
vm.runInNewContext(src.slice(from,to)+';globalThis.probe={accept,resumeDisplay,beat,stale:()=>syncStale}',ctx);
const p=ctx.probe,view=rev=>({run:server,sid:'s',rev,prefs:{}});
function fire(){assert.ok(frames.length);now+=16;for(const f of frames.splice(0))f()}
function watchdog(){let [i,x]=[...timers][0];timers.delete(i);now+=x.t;x.f()}
(async()=>{
 p.accept(view(1));assert.equal(ctx.rendered,-1);
 now=13700;fire();assert.equal(ctx.rendered,-1);assert.ok(p.stale());
 await p.beat();assert.ok(acks.every(x=>x.rev===-1));assert.equal(trace.some(x=>x[0]==='frame2'),false);
 const at=now;p.accept(view(1));const delayed=frames.shift();
 watchdog();assert.equal(ctx.rendered,-1);fire();delayed();assert.equal(ctx.rendered,-1);
 fire();await tick();assert.equal(ctx.rendered,1);assert.equal(acks.at(-1).rev,1);
 console.log('PASS 1740 -> 13700 ms stall, no stale ACK, lost first callback, fresh ACK in',now-at,'virtual ms');
 p.accept(view(2));fire();ctx.document.hidden=true;p.resumeDisplay();fire();await tick();
 assert.equal(ctx.rendered,-1);assert.equal(acks.at(-1).visible,false);
 ctx.document.hidden=false;p.resumeDisplay();fire();p.accept(view(3));fire();assert.equal(ctx.rendered,-1);
 fire();await tick();assert.ok(!acks.some(x=>x.rev===2));assert.equal(ctx.rendered,3);
 p.accept(view(4));fire();server='b';p.accept(view(1));fire();assert.equal(ctx.rendered,-1);fire();await tick();
 assert.equal(acks.at(-1).run,'b');assert.equal(acks.at(-1).rev,1);
 throwRender=true;assert.throws(()=>p.accept(view(2)),/injected DOM failure/);await p.beat();assert.equal(acks.at(-1).rev,-1);
 throwRender=false;p.accept({...view(2),same:true});fire();fire();await tick();assert.equal(ctx.rendered,2);
 p.accept(view(3));fire();ctx.authorizationLost=true;fire();await tick();
 assert.equal(ctx.rendered,-1);
 console.log('PASS hidden, superseded revision, restart, failed DOM commit, revoked before second frame');
})().catch(e=>{console.error(e);process.exitCode=1});
