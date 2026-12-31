// Real browser, real Pulse server and real timeouts. Faults affect this
// test's isolated contexts only. Never use preconfigured sites or accounts.
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('node:child_process');
const {ready}=require('./loopback-ready.cjs');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-recover-'));
const dir=path.resolve(process.argv[2]||'app');
const child=spawn(path.join(dir,'runtime','python.exe'),['-B','-u','-X','utf8','server.py','--no-open','--data',data,'--port','0','--demo'],
 {cwd:dir,env:{...process.env,LOCALAPPDATA:data,APPDATA:data},windowsHide:true});
let browser;
(async()=>{
 const base=await ready(child);
 browser=await chromium.launch({channel:'msedge',headless:true});
 const context=await browser.newContext({locale:'zh-CN'});
 const errors=[];
 context.on('page',p=>p.on('pageerror',e=>errors.push(String(e))));
 const task=await context.newPage();
 let css=0,reads=0;
 await task.route('**/time.css*',r=>++css===1?r.abort('timedout'):r.continue());
 await task.route('**/api/state?*',r=>++reads<3?r.fulfill({status:503,json:{error:'transient'}}):r.continue());
 await task.goto(base+'/task');
 await task.waitForSelector('#taskEditor',{timeout:50000});
 await task.waitForSelector('#entryMode');
 assert.equal(css,2);assert.ok(reads>=3);
 console.log('PASS initial resource failure and two lost task reads recovered',css,reads);
 await task.close();
 async function stalled(role){
  const page=await context.newPage();
  let snapshots=0,heartbeats=0,startedAt=0;
  const hold=role==='board'?1:2;
  let unblock;
  const blocked=new Promise(resolve=>{unblock=resolve});
  await page.route('**/api/state?*',async route=>{
   if(++snapshots===hold){
    startedAt=Date.now();await blocked;
    await route.abort('aborted').catch(()=>{});
    return
   }
   return route.continue()
  });
  page.on('request',r=>{if(['/api/live','/api/ack'].includes(new URL(r.url()).pathname))heartbeats++});
  try{
   await page.goto(base+'/'+role);
   if(hold===2){
    await page.waitForFunction(()=>typeof state!=='undefined'&&state?.plan?.tasks.length===16&&$('offline').hidden);
    await page.waitForFunction(()=>!$('offline').hidden&&$('offline').innerText.includes('重连'),null,{timeout:43000});
    assert.ok(heartbeats>1,'healthy heartbeats must not conceal a stalled state poll')
   }else{
    await page.waitForFunction(()=>typeof state!=='undefined'&&!state&&!$('offline').hidden);
   }
   await page.waitForFunction(()=>state?.plan?.tasks.length===16&&$('offline').hidden&&(!board||rendered===state.rev),null,{timeout:65000});
   assert.ok(snapshots>hold&&startedAt>0);
   console.log('PASS',role,'recovered without reload, elapsedMs',Date.now()-startedAt,'requests',snapshots,'heartbeats',heartbeats)
  }finally{unblock();await page.close()}
 }
 await Promise.all([stalled('control'),stalled('board')]);
 assert.deepEqual(errors,[]);
 console.log('PASS real-time UI fault recovery')
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{child.kill();await browser?.close()})
