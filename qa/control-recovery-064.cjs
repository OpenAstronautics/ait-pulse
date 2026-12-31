// Bounded UI requests and reconnect behavior with synthetic endpoints only.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app/web/app.js','utf8');
const between=(start,end)=>source.slice(source.indexOf(start),source.indexOf(end));
const apiCode=between('async function api(path,body,extra={}){','const clockSamples=');
const beatCode=between('let beatBusy=false;','function accept(');
const watchCode=beatCode+between('async function watch(){','async function send(');
assert.ok(apiCode.includes('AbortController')&&beatCode.includes('beatBusy')&&watchCode.includes('window.boardAccessLost'));

function sandbox(vars={}){
 const callbacks=[],elements=new Map(),ctx={
  performance,lastStateSeen:performance.now(),AbortController,File:class{},URLSearchParams,Error,Date,
  setTimeout(fn){callbacks.push(fn);return callbacks.length},
  clearTimeout(){},
  document:{querySelector(){return {setAttribute(){}}},hidden:false},
  window:{},
  location:{pathname:'/control'},
  platform:{grant:'synthetic',web:'',tool:false,initial:{}},
  token:'synthetic',board:false,boardSource:null,leavingBoard:false,authorizationLost:false,
  state:{run:'r1',sid:'s1',rev:3,event:1,updated:'2026-12-30T00:00:00',plan:{}},
  rendered:3,key:'fixture',fetchGen:0,scoped:'',lastSeen:0,drag:null,pending:null,
  offline(){},note(){},showLive(){},stamp(){},accept(){},delay:async()=>{},
  $:id=>{if(!elements.has(id))elements.set(id,{textContent:'',replaceChildren(){},hidden:false});return elements.get(id)},
  fetch:async()=>({ok:true,json:async()=>({run:'r1',epoch:1})}),
  ...vars
 };
 vm.createContext(ctx);
 return {ctx,callbacks,elements,run:code=>vm.runInContext(code,ctx)}
}
async function tick(){for(let i=0;i<8;i++)await Promise.resolve()}

(async()=>{
 console.log('checking bounded request');
 const hung=sandbox({fetch:(url,init)=>new Promise((_,reject)=>{
  init.signal.addEventListener('abort',()=>reject(Object.assign(Error('aborted'),{name:'AbortError'})),{once:true})
 })});
 hung.run(apiCode);
 const request=hung.run('api("/api/state?sid=s1")');
 await tick();
 assert.equal(hung.callbacks.length,1);
 hung.callbacks.shift()();
 await assert.rejects(request,e=>e.code==='TIMEOUT');

 console.log('checking heartbeat');
 let calls=0,finish;
 const heartbeat=sandbox({api:()=>{calls++;return new Promise(resolve=>finish=resolve)}});
 heartbeat.run(beatCode);
 const first=heartbeat.run('beat()');
 const second=heartbeat.run('beat()');
 assert.equal(calls,1);
 finish({run:'r1',epoch:1});
 await Promise.all([first,second]);
 await tick(); // queued beat runs as soon as the previous one settles
 assert.equal(calls,2);
 finish({run:'r1',epoch:2});
 await tick();

 console.log('checking state watch');
 let tries=0,warnings=[],accepted=0;
 const recovered=sandbox({
  state:null,
  api:async()=>{if(++tries===1)throw Object.assign(Error('temporary'),{code:'TIMEOUT'});if(tries>4)throw Error('Unexpected additional read');return {run:'r1',epoch:3}},
  accept(){accepted++;recovered.ctx.leavingBoard=true;console.log('accepted',accepted)},
  offline:message=>{warnings.push(message)}
 });
 recovered.run(watchCode);
 await recovered.run('watch()');
 assert.equal(tries,2);
 assert.equal(accepted,1);
 assert.ok(warnings.some(message=>message.includes('正在重连')));

 const stale=sandbox({
  api:async()=>{if(!stale.run('fetchGen')){stale.run('fetchGen++');throw Object.assign(Error('stale'),{code:403})}
    return {run:'r2',epoch:5}},
  accept(){stale.ctx.leavingBoard=true}
 });
 stale.run(watchCode);
 await stale.run('watch()');
 assert.equal(stale.ctx.authorizationLost,false);
 assert.equal(stale.ctx.leavingBoard,true);
 console.log('checking authorization');
 let lost=0,reads=0;
 const denied=sandbox({board:true,location:{pathname:'/standalone'},api:async()=>{reads++;throw Object.assign(Error('denied'),{code:403})}});
 denied.ctx.window.boardAccessLost=()=>lost++;
 denied.run(watchCode);
 await denied.run('watch()');
 assert.equal(lost,1);
 assert.equal(reads,1);
 console.log('PASS bounded state requests, serial heartbeat, reconnect and board authorization stop');
})().catch(e=>{console.error(e);process.exitCode=1});
