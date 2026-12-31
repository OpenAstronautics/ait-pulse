// Isolated startup failure checks. These fixtures never contact an installed center.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const boardSource=fs.readFileSync('app/web/board.js','utf8');
const startup='if(preferences)chooseBoard();else bootBoard();';
assert.ok(boardSource.includes(startup));

function board(failure,permission=false){
 const calls=[],waits=[],messages=[],elements=new Map();
 let watches=0,opened=0,attempt=0;
 const element=id=>{
  if(!elements.has(id))elements.set(id,{hidden:false,click(){opened++},classList:{toggle(){}},textContent:''});
  return elements.get(id)
 };
 const scope={
  AbortSignal,location:{pathname:'/standalone'},$:element,
  I18n:{language:'en'},AIT:{},
  document:{addEventListener(){}},window:{addEventListener(){}},
  platform:{grant:'synthetic',appearance(){},channel:{},run:async()=>''},
  api:async path=>{
   calls.push(path);
   if(path===failure&&attempt++===0)throw Object.assign(Error('temporary failure'),{code:permission?403:503});
   return path==='/api/display'?{theme:'system'}:{paired:true,public:false}
  },
  offline:message=>messages.push(message),
  note(){},
  watch(){watches++},
  delay:ms=>new Promise(resolve=>waits.push({ms,resolve})),
  leavingBoard:false,
  state:null
 };
 vm.createContext(scope);
 vm.runInContext(boardSource.replace(startup,''),scope);
 return {scope,calls,waits,messages,element,get watches(){return watches},get opened(){return opened}}
}

async function flush(){for(let i=0;i<8;i++)await Promise.resolve()}
async function startupRetry(failure){
 const item=board(failure);
 const run=item.scope.bootBoard();
 await flush();
 assert.equal(item.watches,0);
 assert.equal(item.waits.length,1);
 assert.match(item.messages.at(-1),/Retrying/);
 await item.scope.bootBoard();
 assert.equal(item.waits.length,1);
 item.waits.shift().resolve();
 await run;
 assert.equal(item.watches,1);
 await item.scope.bootBoard();
 assert.equal(item.watches,1);
 assert.ok(item.calls.filter(x=>x===failure).length>=2)
}

function view(api){
 const timers=[],messages=[];
 const scope={
  location:{pathname:'/control'},
  window:{addEventListener(){}},
  document:{addEventListener(){}},
  BroadcastChannel:class{postMessage(){}},
  localStorage:{getItem:()=>null,setItem(){}},
  platform:{desktop:true,tool:false},
  I18n:{language:'en',preference:'en',adopt(){}},
  state:null,api,
  setTimeout:fn=>{timers.push(fn);return timers.length},
  clearTimeout(){},
  note:message=>messages.push(message),
  render(){},
  Date,innerWidth:1280,innerHeight:720
 };
 vm.createContext(scope);
 vm.runInContext(fs.readFileSync('app/web/field-view.js','utf8'),scope);
 return {scope,v:vm.runInContext('PulseView',scope),timers,messages}
}

(async()=>{
 await startupRetry('/api/display');
 await startupRetry('/api/connection');
 const denied=board('/api/connection',true);
 await denied.scope.bootBoard();
 assert.equal(denied.watches,0);
 assert.equal(denied.waits.length,0);
 assert.equal(denied.opened,1);
 const cancelled=board('/api/display');
 const pending=cancelled.scope.bootBoard();
 await flush();
 cancelled.scope.leavingBoard=true;
 cancelled.waits[0].resolve();
 await pending;
 assert.equal(cancelled.watches,0);

 let reads=0;
 const prefs=view(async()=>{
  if(++reads===1)throw Error('503');
  return {uiScale:150}
 });
 await prefs.v.load();
 assert.equal(reads,1);
 assert.equal(prefs.timers.length,1);
 await prefs.v.load();
 assert.equal(reads,1);
 prefs.timers.shift()();
 await flush();
 assert.equal(reads,2);
 assert.equal(prefs.v.v.uiScale,150);
 assert.equal(prefs.messages.length,1);

 let complete;
 const delayed=view(()=>new Promise(resolve=>complete=resolve));
 const read=delayed.v.load();
 delayed.v.set({font:130},false);
 complete({font:90,sort:'source'});
 await read;
 assert.equal(delayed.v.v.font,130);
 assert.equal(delayed.v.v.sort,'running');
 console.log('PASS board startup retries, authorization stop, cancellation, one watcher, view preference recovery and local edit protection')
})().catch(e=>{console.error(e);process.exitCode=1});
