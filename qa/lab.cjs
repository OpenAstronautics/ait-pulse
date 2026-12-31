const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),fs=require('fs'),assert=require('assert/strict'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const root=path.resolve('qa/case'+Date.now());fs.mkdirSync(root,{recursive:true});
async function until(fn,t=11000){let start=Date.now();do{let x=await fn();if(x)return x;await sleep(90)}while(Date.now()<start+t);throw Error('timeout '+String(fn).slice(0,100))}
const errors=[];
async function launch(kind='control',folder='app',index=0,env={}){
 const sampler=require('net').createServer();
 await new Promise((resolve,reject)=>sampler.once('error',reject).listen(0,'127.0.0.1',resolve));
 let dir=path.join(root,'term'+index),cwd=path.resolve(folder),port=sampler.address().port;
 await new Promise(resolve=>sampler.close(resolve));
 fs.mkdirSync(dir,{recursive:true});const file={control:'AIT-Pulse',standalone:'AIT-Pulse-Board',manager:'AIT-Pulse-Server'}[kind]+'.exe';
 const started=Date.now()
 const deadline=Math.max(1000,Number(process.env.PULSE_QA_STARTUP_MS||360000))
 const remaining=()=>Math.max(1,deadline-(Date.now()-started))
 const trace=path.join(dir,'AIT-Pulse','Diagnostics','startup-'+kind+'.log')
 function timings(){
  const stages=fs.existsSync(trace)?fs.readFileSync(trace,'utf8').split(/\r?\n/).filter(x=>/^\d+ms [a-z ]+$/.test(x)).join(', '):'no stages'
  console.log('startup',kind,stages,'elapsed',Date.now()-started,'ms')
 }
 const child=spawn(path.join(cwd,file),[],{windowsHide:true,cwd,env:{...process.env,LOCALAPPDATA:dir,WEBVIEW2_USER_DATA_FOLDER:path.join(dir,'view'),WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS:'--remote-debugging-port='+port,...env}});
 console.log('start',file,child.pid,port);
 const base='http://127.0.0.1:'+port;
 let browser,context
 try{
  await until(async()=>{
   if(child.exitCode!==null)throw Error('early exit '+child.exitCode)
   try{
    const r=await fetch(base+'/json/list',{signal:AbortSignal.timeout(Math.min(4000,remaining()))})
    return (await r.json()).some(x=>x.url.endsWith('/'+kind))
   }catch{}
  },remaining())
  // Keep the deadline for startup separate from the recovery SLA. A WebView
  // target can appear just before its browser debugging socket starts accepting.
  browser=await until(async()=>{
   if(child.exitCode!==null)throw Error('exit during WebView attachment');
   try{
    const r=await fetch(base+'/json/version',{signal:AbortSignal.timeout(Math.min(8000,remaining()))});
    const endpoint=(await r.json()).webSocketDebuggerUrl;
    if(!endpoint||new URL(endpoint).host!=='127.0.0.1:'+port)return null;
    return await chromium.connectOverCDP(endpoint,{timeout:Math.min(30000,remaining())});
   }catch(e){console.log('Test attachment retry',e.name);return null}
  },remaining())
  context=browser.contexts()[0]
 }catch(e){timings();child.kill();throw e}
 function bind(p){p.setDefaultTimeout(Number(process.env.PULSE_QA_INTERACTION_MS||13500));p.on('pageerror',e=>{console.log('ERROR',e.message);errors.push(e.message)});p.on('console',m=>{if(m.type()==='error')console.log('console',m.text().slice(0,130))});p.on('dialog',d=>d.accept())}
 context.on('page',bind);context.pages().forEach(bind);
 async function get(role){
  const start=Date.now();
  const p=await until(()=>context.pages().find(page=>page.url().endsWith('/'+role)&&!page.isClosed()),Math.max(24000,Number(process.env.PULSE_QA_TOOL_MS||24000)));
  console.log('Tool target',role,Date.now()-start,'ms');
  return p
 }
 let page
 try{
  page=await until(()=>context.pages().find(p=>p.url().endsWith('/'+kind)&&!p.isClosed()),remaining())
  await page.waitForLoadState('domcontentloaded',{timeout:remaining()})
  timings()
 }catch(e){timings();child.kill();await browser.close().catch(()=>{});throw e}
 async function stop(){
  try{if(kind==='manager')await page.evaluate(()=>platform.run('quitmanager'));else await page.locator('[data-win="close"]').click({timeout:1800})}catch{await page.evaluate(()=>platform.run('close')).catch(()=>{})}
  await until(()=>child.exitCode!==null,12000).catch(()=>{child.kill();errors.push('forced exit')});await browser.close().catch(()=>{});console.log('exit',child.exitCode);await sleep(340)
 }
 return {page,get,child,stop,context,dir}
}
async function shot(p,file){await p.screenshot({path:'qa/'+file+'.png',timeout:6000})}
const settled=async p=>p.waitForFunction(()=>state&&!writing&&!drag);
async function sync(p,q){
 await settled(p);let v=await p.evaluate(()=>({rev:state.liveRev,sid:state.days[0].sid}));
 await q.waitForFunction(v=>state&&state.rev===v.rev&&state.sid===v.sid&&rendered===v.rev,v,{timeout:7500});return v.rev
}
async function ready(p){await p.waitForFunction(()=>typeof state!=='undefined'&&state!==null)}
module.exports={root,errors,sleep,launch,shot,settled,sync,until,ready}

