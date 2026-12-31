// Exercise the board's first-request recovery and revoked-access boundary.
// No installed service, actual plan, or user profile is accessed.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

function harness(pathname){
 const elements=new Map(),timers=[],messages=[];
 let settingsOpened=0;
 function element(id){
  if(!elements.has(id))elements.set(id,{
   hidden:false,textContent:'',innerHTML:'',onclick:null,children:[],
   classList:{add(){},toggle(){},contains(){return false}},
   click(){settingsOpened++;this.onclick?.()},
   replaceChildren(){this.children=[]},append(...nodes){this.children.push(...nodes)},
   setAttribute(k,v){this[k]=v}
  });
  return elements.get(id)
 }
 const context={
  location:{pathname},$:element,state:{rev:7},rendered:7,lastSeen:123,
  leavingBoard:false,
  I18n:{language:'en'},AIT:{},
  document:{body:{classList:{add(){}}},querySelector:s=>element(s),createElement:tag=>({tagName:tag,textContent:'',setAttribute(){},onclick:null}),addEventListener(){}},
  window:{addEventListener(){}},
  platform:{channel:{},run:async()=>''},
  connectionPanel:async()=>{},
  offline:message=>messages.push(message),
  setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout(){},
  watch(){},note(){},delay:async()=>{}
 };
 vm.createContext(context);
 const source=fs.readFileSync('app/web/board.js','utf8');
 vm.runInContext(source.replace('if(preferences)chooseBoard();else bootBoard();',''),context);
 return {context,element,timers,messages,get settingsOpened(){return settingsOpened}}
}

async function flush(){for(let i=0;i<10;i++)await Promise.resolve()}

(async()=>{
 const prefs=harness('/boardprefs');
 let reads=0,displays=0;
 prefs.context.connectionPanel=async()=>{
  if(++reads===1)throw Error('503');
  prefs.element('boardConnection').textContent='Connected'
 };
 prefs.context.displaySettings=async()=>{
  if(++displays===1)throw Error('temporary outage');
  prefs.element('displayForm').textContent='Display settings'
 };
 prefs.context.chooseBoard();await flush();
 assert.match(prefs.element('boardConnection').children[0].textContent,/Retrying/);
 assert.match(prefs.element('displayForm').children[0].textContent,/Retrying/);
 assert.equal(prefs.timers.length,2);
 for(const timer of prefs.timers.splice(0))timer();
 await flush();
 assert.equal(reads,2);assert.equal(displays,2);
 assert.equal(prefs.element('boardConnection').textContent,'Connected');
 assert.equal(prefs.element('displayForm').textContent,'Display settings');
 assert.equal(prefs.timers.length,0);

 const board=harness('/standalone');
 board.context.window.boardAccessLost();
 board.context.window.boardAccessLost();
 assert.equal(board.context.state,null);
 assert.equal(board.context.rendered,-1);
 assert.equal(board.context.lastSeen,0);
 assert.equal(board.element('main').hidden,'');
 assert.equal(board.settingsOpened,1);
 assert.match(board.messages.at(-1),/expired/);
 console.log('PASS independent display/connection retry, access revocation clears stale board, registration opens once')
})().catch(e=>{console.error(e);process.exitCode=1});
