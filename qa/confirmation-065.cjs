'use strict';
// All data and browser state belong to this disposable synthetic server.
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {ready}=require('./loopback-ready.cjs'), {spawn}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'app'),data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-065-race-'));
const child=spawn(path.join(root,'runtime','python.exe'),['-B','-u','-X','utf8','server.py','--data',data,'--port','0','--no-open','--demo'],{cwd:root,windowsHide:true,env:{...process.env,LOCALAPPDATA:data,APPDATA:data}});
let browser;
(async()=>{
 const base=await ready(child),errors=[];
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 const context=await browser.newContext({locale:'en-US'});
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(e.message));
 await page.goto(base+'/control');
 await page.waitForFunction(()=>state?.plan?.tasks?.length===16);
 const posted=[];
 await page.route('**/api/change',async route=>{
   posted.push(route.request().postDataJSON().request);
   if(posted.length===1){
     const result=await route.fetch({maxRetries:0});
     assert.equal(result.status(),200);
     await route.abort('failed')
   }else await route.continue();
 });
 const original=await page.evaluate(()=>state.rev);
 const create=()=>page.evaluate(()=>send('create',{name:'Synthetic confirmation check',short:'Alias',team:'Test',note:'',start:600,minutes:30}));
 assert.equal(await create(),false);
 await page.waitForFunction(rev=>state.rev===rev+1,original);
 assert.equal(posted.length,1,'unconfirmed write was replayed automatically');
 assert.equal(await create(),true);
 assert.equal(posted.length,2);
 const observed=await page.evaluate(async()=>{const x=await api('/api/state');return {revDelta:x.rev,tasks:x.plan.tasks.filter(t=>t.name==='Synthetic confirmation check').length}});
 observed.revDelta-=original;
 console.log('RETRY',JSON.stringify({...observed,sameId:posted[0]===posted[1]}));
 if(process.argv.includes('--baseline')){
   assert.deepEqual(observed,{revDelta:2,tasks:2});assert.notEqual(posted[0],posted[1]);return
 }
 assert.equal(posted[0],posted[1]);
 assert.deepEqual(await page.evaluate(async()=>{const x=await api('/api/state');return [x.rev,x.plan.tasks.filter(t=>t.name==='Synthetic confirmation check').length]}),[original+1,1]);
 console.log('PASS lost receipt, explicit same request and only one task created');
 const checks=await page.evaluate(async()=>{
   const old=state;
   const real=api;
   activePoll?.abort();fetchGen++;
   loadingScope=true;
   while(beatBusy)await delay(10);
   api=async()=>({run:'next-synthetic-run',rev:old.rev});
   await beat();
   accept({run:old.run,rev:old.rev,same:true,epoch:1});
   const denied=syncStale&&!$('offline').hidden;
   const editor=$('shade');editor.hidden=false;
   const current={...old,run:'next-synthetic-run'};
   accept(current);
   const held=awaitingRestart&&state.run===old.run;
   const noSave=!await send('status',{id:old.plan.tasks[0].id,status:2});
   await delay(30);
   const english=!/\p{Script=Han}/u.test($('offline').textContent);
   editor.hidden=true;
   accept(current);accept(old);
   const restored=!syncStale&&state.run===current.run&&$('offline').hidden;
   api=real;return {denied,held,noSave,english,restored}
 });
 assert.deepEqual(checks,{denied:true,held:true,noSave:true,english:true,restored:true});
 console.log('PASS heartbeat restart fences old data, keeps editor, blocks stale writes, recovers on close, English status');
 assert.deepEqual(errors,[]);
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{child.kill();await browser?.close()})
