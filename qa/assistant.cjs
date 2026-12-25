const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-workspace-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port',String(port),'--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  for(let i=0;i<Math.max(100,Number(process.env.PULSE_QA_STARTUP_MS||0)/150);i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:930}});
  const p=await context.newPage(),q=await context.newPage(),errors=[];
  for(const page of [p,q])page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.stack)});
  for(const pg of [p,q]){
   pg.setDefaultTimeout(60000);
   pg.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText)});
  }
  await p.goto(base+'/control');await p.waitForFunction(()=>state?.plan?.tasks.length===16);await p.waitForSelector('#pv-track');console.log('control ready');
  await q.goto(base+'/board');await q.waitForFunction(()=>state?.plan?.tasks.length===16);await q.waitForSelector('#pv-track');console.log('board ready');
  const shots=path.resolve(process.env.PULSE_ARTIFACT||dir,'evidence');fs.mkdirSync(shots,{recursive:true});

  // Only synthetic messages. Intercept at the Control boundary before any outbound transport.
  const sent=[];
  await p.route('**/api/assistant',async route=>{
   sent.push(route.request().postDataJSON());
   await route.fulfill({json:{answer:'simulated reply '+sent.length}});
  });
  await p.emulateMedia({colorScheme:'dark'});
  await p.evaluate(()=>{PulseView.set({timeMode:'auto',motion:true});PulseTools.open('ai')});
  await p.waitForSelector('#pv-provider');
  const ask=async question=>{await p.fill('#pv-question',question);await p.click('#pv-ask')};
  await ask('哪些任务存在干涉风险？');await p.waitForFunction(()=>document.querySelector('#pv-chat-history').textContent.includes('D03'));
  assert.equal(sent.length,0);
  await p.selectOption('#pv-provider','deepseek-lan');
  await p.fill('#pv-endpoint','http://127.0.0.1:8000/v1');
  await p.fill('#pv-model','demo-lan');
  await ask('One');await p.waitForSelector('#pv-chat-history .ait-message.assistant:nth-child(4)');
  assert.equal(sent[0].endpoint,'http://127.0.0.1:8000/v1/chat/completions');
  assert.deepEqual(sent[0].history,[]);assert.equal(sent[0].context,'');
  await p.check('#pv-context');await ask('Two');
  await p.waitForFunction(()=>document.querySelector('#pv-chat-history').textContent.includes('simulated reply 2'));
  assert.equal(sent[1].history.length,2);assert.match(sent[1].context,/并行/);assert.doesNotMatch(sent[1].context,/D0[1-9]|DEMO/);
  await p.locator('#inspector').screenshot({path:path.join(shots,'dialog-lan.png')});
  for(const [i,key] of ['deepseek','openai','compatible'].entries()){
   await p.selectOption('#pv-provider',key);
   assert.equal(await p.inputValue('#pv-key'),'');assert.equal(await p.isChecked('#pv-context'),false);
   if(key==='compatible'){
    await p.fill('#pv-endpoint','https://example.invalid/v1');await p.fill('#pv-model','example');
   }else{
    assert.ok(await p.locator('#pv-endpoint').evaluate(e=>e.readOnly));
    await ask('Missing');await p.waitForSelector('.ait-assistant [role=alert]');assert.equal(sent.length,i+2)
   }
   await p.fill('#pv-key','example-credential');await ask('Next');
   await p.waitForFunction(n=>document.querySelector('#pv-chat-history').textContent.includes('simulated reply '+n),i+3);
   const last=sent[i+2];assert.equal(last.provider,key);assert.deepEqual(last.history,[]);assert.equal(last.context,'');
   assert.equal(last.endpoint,['https://api.deepseek.com/chat/completions','https://api.openai.com/v1/responses','https://example.invalid/v1/chat/completions'][i])
  }
  await p.click('.ait-assistant-actions button:first-child');
  assert.equal(await p.inputValue('#pv-key'),'');assert.equal(await p.locator('.ait-message').count(),0);
  assert.ok(await p.evaluate(()=>![...Object.values(localStorage),...Object.values(sessionStorage)].join().includes('example-credential')));
  await p.evaluate(()=>I18n.set('en'));await p.waitForFunction(()=>document.querySelector('#pv-provider').innerText.includes('DeepSeek LAN'));
  await p.selectOption('#pv-provider','openai');
  await p.locator('#inspector').screenshot({path:path.join(shots,'dialog-openai.png')});
  assert.equal(await q.locator('#pv-provider,.ait-assistant').count(),0);
  for(const pg of [p,q]){
   await pg.evaluate(()=>PulseView.set({timeMode:'auto',sort:'running',motion:true}));
   await pg.waitForSelector('.pv-program-running');await pg.waitForSelector('.pv-program-finished');
   await pg.evaluate(()=>{for(const a of document.getAnimations())if(['pv-charge','pv-pulse'].includes(a.animationName)){a.pause();a.currentTime=730}});
   const region=await pg.evaluate(()=>{
    const a=document.querySelector('.pv-program-running').getBoundingClientRect(),b=document.querySelector('.pv-program-finished').getBoundingClientRect();
    const x=Math.max(0,Math.min(a.x,b.x)-28),y=Math.max(0,Math.min(a.y,b.y)-20);
    return {x,y,width:Math.min(innerWidth-x,Math.max(a.right,b.right)-x+80),height:Math.min(innerHeight-y,Math.max(a.bottom,b.bottom)-y+20)}
   });
   await pg.screenshot({path:path.join(shots,'motion-'+(pg===p?'control':'board')+'.png'),clip:region})
  }
  await p.unrouteAll({behavior:'wait'});
  await context.close();
  assert.deepEqual(errors,[]);console.log('Local and four configured modes, context consent, history isolation, clear, motion PASS');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
