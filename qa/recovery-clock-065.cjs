// Deterministic replay of real app.js functions with a virtual clock.
// This is a state-machine check, not a browser, Windows or LAN measurement.
'use strict';
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),assert=require('node:assert/strict');
const src=fs.readFileSync(path.resolve(process.argv[2]||'app/web/app.js'),'utf8');
const n=Number(process.env.PULSE_CLOCK_SAMPLES||100);
assert.ok(Number.isInteger(n)&&n>=100&&n<=1000);
function part(a,b){const x=src.indexOf(a),y=src.indexOf(b,x+a.length);assert.ok(x>=0&&y>x,'source boundary '+a+' to '+b);return src.slice(x,y)}
const code=[
 part("'use strict';","const labels="),part("const key=","const teams="),
 part("let state=null,","function note("),part("function offline(","async function api("),
 part("async function api(","function clockSeconds("),
 part("function showLive(","async function loadNow("),
 part("async function watch()","async function send("),
 "globalThis.test={watch,beat,markStale,view:()=>({state,rendered,authorizationLost,syncStale,offline:!$('offline').hidden})};"
].join('\n');
const script=new vm.Script(code,'app/web/app.js');
class Clock{
 constructor(){this.t=0;this.i=0;this.q=new Map()}
 set(f,d=0){let i=++this.i;this.q.set(i,{t:this.t+Math.max(0,+d||0),f});return i}
 clear(i){this.q.delete(i)}
 async run(ok,end){
  for(let k=0;k<10000;k++){
   for(let j=0;j<16;j++)await Promise.resolve();
   if(ok())return true;
   const next=[...this.q].sort((a,b)=>a[1].t-b[1].t||a[0]-b[0])[0];
   if(!next||next[1].t>end){this.t=end;for(let j=0;j<16;j++)await Promise.resolve();return !!ok()}
   this.t=next[1].t;this.q.delete(next[0]);next[1].f()
  }
  throw Error('clock did not settle')
 }
}
const full=(s,c,r=s.rev)=>({run:s.run,sid:'',rev:r,pollWait:2,event:r,liveRev:r,kind:'live',
 epoch:1000+c.t/1000,updated:'2026-01-01T00:00:00',prefs:{},clocks:{},screen:{},
 plan:{day:'2026-01-01',tasks:[{id:'task-1',status:r?s.status:1}]}});
function stats(a){a.sort((x,y)=>x-y);const p=q=>a[Math.ceil(a.length*q)-1];return {n:a.length,P50:p(.5),P95:p(.95),P99:p(.99),max:a.at(-1)}}
async function one(kind,seed){
 const c=new Clock(),board=kind.startsWith('board'),first=kind.endsWith('first'),steady=kind.endsWith('steady'),
 stale=kind.endsWith('stale'),auth=kind.endsWith('auth'),beatOnly=kind.endsWith('beat-only'),
 ackDown=kind.endsWith('ack-down'),dual=kind.endsWith('dual');
 const heldIndex=first?1:2,delay=10+seed*37%81,server={run:'r65',rev:0,status:1};
 const els=new Map(),reads=[],acks=[];let held=null,fresh=null,renders=0,firstAck=false,ackAborts=0,reloads=0;
 const el=id=>{if(!els.has(id))els.set(id,{hidden:id==='offline',textContent:'',innerHTML:'',className:'',
  replaceChildren(){},setAttribute(){},removeAttribute(){}});return els.get(id)};
 function answer(init,ms,status,body,ignoreAbort=false){
  return new Promise((resolve,reject)=>{
   let done=false;
   function finish(ok){if(done)return;done=true;init.signal?.removeEventListener('abort',abort);
    if(ok)resolve({ok:status>=200&&status<300,status,json:async()=>body});
    else reject(Object.assign(Error('aborted'),{name:'AbortError'}))}
   function abort(){if(!ignoreAbort)finish(false)}
   if(init.signal?.aborted)abort();else init.signal?.addEventListener('abort',abort,{once:true});
   if(ms!==null)c.set(()=>finish(true),ms)
  })
 }
 function fetch(raw,init){
  const u=new URL(raw,'http://pulse.test'),p=u.pathname;
  if(p==='/api/state'){
   reads.push({at:c.t,query:u.searchParams.toString()});
   if(reads.length===heldIndex){
    held=c.t;
    if(!steady&&!auth&&!beatOnly)c.set(()=>{server.rev=1;server.status=3},45+seed*17%135);
    if(auth)return answer(init,delay,401,{error:'revoked'});
    if(stale)return answer(init,3600+seed%80,200,full(server,c,0),true);
    return answer(init,null,200,{})
   }
   const same=u.searchParams.has('since')&&u.searchParams.get('since')===String(server.rev);
   const wait=same?(u.searchParams.get('wait')==='2'?2000:8000):delay;
   const body=same?{same:true,run:server.run,rev:server.rev,pollWait:2,epoch:1000+c.t/1000,clocks:{}}:full(server,c);
   if(held!==null&&!same)c.set(()=>{fresh=c.t},wait);
   return answer(init,wait,200,body)
  }
  if(p==='/api/live')return answer(init,delay,200,{run:server.run,rev:server.rev,epoch:1000+c.t/1000,count:0,connected:0,matched:0,page:'board'});
  if(p==='/api/ack'){
   const post=JSON.parse(init.body);
   if(ackDown||dual&&!firstAck){firstAck=true;init.signal?.addEventListener('abort',()=>ackAborts++,{once:true});return answer(init,null,200,{})}
   const body={run:server.run,rev:server.rev,epoch:1000+c.t/1000,count:1,connected:1,page:'board',matched:post.visible&&post.rev===server.rev?1:0};
   c.set(()=>acks.push({at:c.t,post,body}),delay);return answer(init,delay,200,body)
  }
  throw Error('unexpected '+p)
 }
 const DateMock=class extends Date{static now(){return Math.floor(c.t)}};
 const document={hidden:false,getElementById:el,querySelector:s=>s.startsWith('meta[')?{content:'synthetic'}:s==='main'?el('main'):null};
 const context={Date:DateMock,performance:{now:()=>c.t},URL,URLSearchParams,AbortController,File:class File{},console,document,
  window:{publicDisplay:false,boardConnected(){},boardAccessLost(){}},
  location:{pathname:board?'/board':'/control',reload(){reloads++},replace(){reloads++}},
  platform:{grant:'synthetic',web:'',tool:false,initial:{sid:''},local:{},appearance(){}},
  fetch,Math:Object.assign(Object.create(Math),{random:()=>((seed*73+29)%997)/997}),
  setTimeout:(f,d)=>c.set(f,d),clearTimeout:i=>c.clear(i),requestAnimationFrame:f=>c.set(f,16),
  render(){renders++},resetSelection(){},selection:new Set(),clocks(){}};
 vm.createContext(context);script.runInContext(context);
 const t=context.test;t.watch();
 function heartbeat(){void t.beat();c.set(heartbeat,1250)}
 c.set(heartbeat,seed*71%1250);
 await c.run(()=>held!==null,5000);assert.ok(held!==null,kind+' no held read');
 if(beatOnly){
  t.markStale();await c.run(()=>c.t>=held+1250,held+1250);
  assert.ok(t.view().offline&&t.view().syncStale,kind+' heartbeat concealed stale data seed '+seed);
  assert.equal(t.view().state.rev,0);return 0
 }
 if(auth){
  await c.run(()=>t.view().authorizationLost,held+5000);
  assert.ok(t.view().authorizationLost,kind+' auth did not stop');
  const authMs=Math.round(c.t-held);const before=reads.length;await c.run(()=>c.t>=held+5000,held+5000);
  assert.equal(reads.length,before);if(board)assert.equal(t.view().state,null);return authMs
 }
 if(ackDown){
  await c.run(()=>c.t>=held+6000,held+6000);
  assert.equal(t.view().state.rev,1);assert.equal(t.view().rendered,1);assert.equal(acks.length,0,'invented ACK');assert.ok(!el('statusLive').innerHTML.includes('服务已连接'),'unconfirmed board reported connected');return Math.round(c.t-held)
 }
 const reached=()=>{const x=t.view(),r=steady?0:1;
  return fresh!==null&&x.state?.run===server.run&&x.state.rev===r&&
   x.state.plan.tasks[0].status===(steady?1:3)&&!x.offline&&!x.syncStale&&
   (!board||x.rendered===r&&acks.some(a=>a.at>=fresh&&a.post.rev===r&&a.body.matched===1))};
 await c.run(reached,held+5000);
 assert.ok(reached(),kind+' seed '+seed+' missed virtual 5s');
 const elapsed=Math.round(c.t-held);assert.ok(elapsed<5000);
 assert.equal(reloads,0);
 if(steady)assert.equal(renders,1,'equal snapshot rerendered task');
 if(dual)assert.ok(ackAborts>=1,'blocked ACK did not time out');
 if(stale){await c.run(()=>c.t>=held+5000,held+5000);assert.equal(t.view().state.rev,1,'old response overwrote new revision')}
 return elapsed
}
(async()=>{
 const kinds=['control-first','board-first','control-steady','board-steady','control-stale','board-stale',
  'control-auth','board-auth','control-beat-only','board-beat-only','board-dual','board-ack-down'];
 for(const kind of kinds){
  const a=[];for(let seed=0;seed<n;seed++)a.push(await one(kind,seed));
  console.log(JSON.stringify({kind,metric:kind.endsWith('ack-down')?'unconfirmed-observation-window':kind.endsWith('beat-only')?'stale-guard-check':kind.endsWith('auth')?'authorization-stop-ms':'recovery-ms',...stats(a)}))
 }
 console.log('PASS virtual-clock replay',n,'seeds per case')
})().catch(e=>{console.error(e);process.exitCode=1});
