'use strict';
// All data and browser state belong to this disposable synthetic server.
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {ready}=require('./loopback-ready.cjs'), {spawn}=require('node:child_process');
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'),assert=require('node:assert/strict');
const root=path.resolve(process.argv[2]||'app'),data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-070-lifecycle-'));
const child=spawn(path.join(root,'runtime','python.exe'),['-B','-u','-X','utf8','server.py','--data',data,'--port','0','--no-open','--demo'],{cwd:root,windowsHide:true,env:{...process.env,LOCALAPPDATA:data,APPDATA:data}});
let browser;
(async()=>{
 const base=await ready(child),errors=[];
 browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 const c=await browser.newContext({locale:'en-US',viewport:{width:1440,height:900}}),p=await c.newPage(),q=await c.newPage();
 for(const page of [p,q])page.on('pageerror',e=>{console.log(e.message);errors.push(e.message)});
 await Promise.all([p.goto(base+'/control'),q.goto(base+'/board')]);
 async function verify(phase){
  for(const page of [p,q])await page.waitForFunction(v=>state?.lifecycle?.phase===v&&document.querySelector('.pulse-lifecycle-phase')?.dataset.phase===v,phase);
  console.log('Control & Board',phase);
 }
 try{
 await verify('running');
 const pop='dialog.pulse-lifecycle-dialog[open] ',ok=pop+'[data-action=confirm]';
 async function choose(op){await p.click('[data-lifecycle-action='+op+']');await p.waitForSelector(ok)}
 await choose('finish');await p.click(ok);await p.waitForFunction(()=>document.querySelector('.pulse-lifecycle-error')?.textContent.length>0);
 await p.click(pop+'[data-action=cancel]');
 await choose('pause');await p.click(ok);await verify('paused');
 assert.ok(await p.isDisabled('#add'));assert.equal(await q.locator('.pv-program-running').count(),0);
 await choose('resume');await p.click(ok);await verify('running');
 await choose('abort');await p.click(ok);await p.waitForFunction(()=>document.querySelector('.pulse-lifecycle-error')?.textContent.length>0);
 await p.fill(pop+'textarea','Synthetic cancellation');await p.click(ok);await verify('aborted');
 assert.ok(await p.isDisabled('#add'));
 await p.click('#pulse-lifecycle button');await p.waitForSelector('.pulse-replay-list button');await p.click('.pulse-replay-list button');
 await p.waitForSelector('.pr-prev:enabled');await p.click('.pr-prev');await p.waitForSelector('.pr-next:enabled');
 await p.click('[data-mode="teams"].pr-mode');await p.waitForSelector('.pr-chart-bar');
 await p.click('[data-mode="table"].pr-mode');await p.waitForSelector('.pr-table tbody tr');
 assert.equal(await p.locator('.pr-table tbody tr').count(),16);
 assert.equal(await p.evaluate(()=>state.lifecycle.phase),'aborted');
 assert.ok(await p.evaluate(()=>!/[\u4E00-\u9FFF]/.test(document.querySelector('.pr-controls').innerText)));
 if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'review-en.png')});
 assert.deepEqual(errors,[]);
 console.log('PASS running/finish guard/paused/resumed/abort reason/terminated, Control + Board, 16-task read-only history and 3 views');
 }catch(e){console.log(await p.evaluate(()=>[document.querySelector('#pulse-lifecycle')?.innerText,document.querySelector('.pulse-replay-browser')?.innerText?.slice(0,320),document.querySelector('.pulse-lifecycle-error')?.innerText]).catch(()=>[]));throw e}
})().catch(e=>{console.error(e);process.exitCode=1}).finally(async()=>{
 try{if(browser)await browser.close()}finally{child.kill()}
});
