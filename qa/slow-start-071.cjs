// A/B test under the same slow storage latency. No real data, only loopback.
'use strict';
const assert=require('node:assert/strict');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const https=require('node:https'),crypto=require('node:crypto');
const {spawn}=require('node:child_process'),readline=require('node:readline');
const {setTimeout:sleep}=require('node:timers/promises');
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {ready}=require('./loopback-ready.cjs');
const delaySeconds=10.5;
const clock=()=>performance.timeOrigin+performance.now();
async function wait(test,timeout,what){
 const end=clock()+timeout;
 do{const x=await test();if(x)return x;await sleep(25)}while(clock()<end);
 throw Error('Timeout: '+what)
}
async function stop(child){
 if(!child||child.exitCode!==null||child.signalCode)return;
 child.stdin.end('\n');
 try{await wait(()=>child.exitCode!==null||child.signalCode,10000,'child shutdown')}
 catch(e){child.kill();await wait(()=>child.exitCode!==null||child.signalCode,10000,'child termination');throw e}
 assert.equal(child.exitCode,0)
}
function health(pair,secureContext){
 return new Promise(resolve=>{
  const req=https.get({hostname:'127.0.0.1',port:pair.port,path:'/health',timeout:850,
   secureContext,agent:false},res=>{
   const cert=res.socket.getPeerCertificate(true).raw;
   if(!cert||crypto.createHash('sha256').update(cert).digest('hex')!==pair.pin){res.resume();resolve(null);return}
   let body='';res.setEncoding('utf8');res.on('data',s=>body+=s);
   res.on('end',()=>{try{
    const x=JSON.parse(body);
    resolve(res.statusCode===200&&x.product==='AIT-Pulse'&&x.run&&x.run!==pair.oldRun?{run:x.run,at:clock()}:null)
   }catch{resolve(null)}})
  });
  req.on('timeout',()=>req.destroy());req.on('error',()=>resolve(null))
 })
}
async function run(root,build){
 const app=path.resolve(root,'app'),children=[],events=[],pageErrors=[];
 for(const f of ['web/shared.js','web/shared.css','server.py'])assert.ok(fs.existsSync(path.join(app,f)),build+' requires '+f);
 const folder=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-slow-start-071-'));
 const script=path.join(__dirname,'slow-start-071.py');
 let browser;
 function host(args){
  const child=spawn('python',['-B','-u','-X','utf8',...args],{cwd:app,windowsHide:true,
   env:{...process.env,LOCALAPPDATA:folder,APPDATA:folder}});
  child.stdin.on('error',()=>{});
  child.stderr.on('data',d=>{for(const l of String(d).split('\n'))if(/^[A-Za-z]+Error:/.test(l))console.log('Child error',l.split(':')[0])});
  children.push(child);return child
 }
 function center(mode){
  const child=host([script,folder,mode,String(delaySeconds)]);
  readline.createInterface({input:child.stdout}).on('line',s=>{if(s.startsWith('QA '))events.push(JSON.parse(s.slice(3)))});
  return child
 }
 function event(name){return events.find(e=>e.name===name)}
 async function client(kind){
  const child=host(['server.py','--no-open','--managed','--role',kind,'--port','0','--data',path.join(folder,kind)]);
  const base=await ready(child);
  const page=await browser.newPage();
  page.on('pageerror',e=>pageErrors.push(e.name));
  await page.addInitScript(()=>{
   window.trace=[];
   window.__pulseTrace=(stage,d)=>{
    if(!document.hidden&&['data','dom','frame2'].includes(stage))
     window.trace.push({stage,run:d.run,rev:d.rev,sid:d.sid,at:performance.timeOrigin+performance.now()})
   };
  });
  await page.goto(base+'/'+kind);
  await page.waitForFunction(()=>typeof state!=='undefined'&&!state&&!document.getElementById('offline').hidden);
  assert.ok(await page.evaluate(async()=>{const c=await api('/api/connection');return c.paired&&c.remote&&!state}));
  return page
 }
 try{
  const setup=center('pair');
  const pair=await wait(()=>{
   assert.ok(!event('failure')&&setup.exitCode===null,'synthetic pairing failed: '+event('failure')?.reason);
   return event('paired')
  },45000,'pairing');
  await stop(setup);
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
  const [control,board]=await Promise.all([client('control'),client('standalone')]);
  await sleep(3200);
  const context=require('./center-tls.cjs')(path.join(folder,'center'),pair.pin);
  const restarted=center('restart');
  const start=await wait(()=>{assert.equal(restarted.exitCode,null);return health(pair,context)},30000,'verified health');
  const target={run:start.run,rev:pair.rev,sid:pair.sid,id:pair.taskId,status:pair.status};
  async function frame(page){
   await page.waitForFunction(t=>state?.run===t.run&&state.sid===t.sid&&state.rev===t.rev&&
    state.plan.tasks.some(x=>x.id===t.id&&x.status===t.status)&&document.getElementById('offline').hidden&&
    (!board||rendered===t.rev)&&window.trace.some(x=>x.stage==='frame2'&&x.run===t.run&&x.rev===t.rev&&x.sid===t.sid),target,{timeout:30000});
   const observed=Math.round(clock()-start.at);
   const marks=await page.evaluate(t=>window.trace.filter(x=>x.run===t.run&&x.rev===t.rev&&x.sid===t.sid),target);
   const timing={observed};
   for(const key of ['data','dom','frame2'])timing[key]=Math.round(marks.find(x=>x.stage===key).at-start.at);
   return timing
  }
  async function ack(){
   // The center must match the real foreground ACK, not just a JS callback.
   const response=await board.waitForResponse(async r=>{
    if(!r.url().endsWith('/api/ack')||!r.ok())return false;
    const p=r.request().postDataJSON();
    if(!p.visible||p.run!==target.run||p.rev!==target.rev)return false;
    const x=await r.json();return x.matched===1&&x.rev===target.rev&&x.run===target.run
   },{timeout:30000});
   assert.ok(response);return Math.round(clock()-start.at)
  }
  const [lead,viewer,ackMs]=await Promise.all([frame(control),frame(board),ack()]);
  const begin=await wait(()=>event('backupStart'),40000,'backup start');
  const done=await wait(()=>event('backupEnd'),35000,'complete backup');
  assert.ok(done.stamp-begin.stamp>=delaySeconds*1000-10);
  assert.deepEqual(pageErrors,[]);
  const result={build,delaySeconds,backupStart:Math.round(begin.stamp-start.at),
   backupEnd:Math.round(done.stamp-start.at),lead,viewer,ackMs,matched:true};
  console.log('SLOW-START',JSON.stringify(result));
  const timings=[lead.observed,viewer.observed,ackMs];
  if(build==='baseline')assert.ok(timings.every(t=>t>=5000),'old delay did not reproduce');
  else assert.ok(timings.every(t=>t<5000&&t>result.backupStart&&t<result.backupEnd),'candidate missed deadline or backup overlap');
  return result
 }finally{
  try{if(browser)await browser.close()}
  finally{
   const results=await Promise.allSettled(children.map(stop));
   if(results.some(r=>r.status==='rejected'))throw Error('one or more disposable hosts failed to stop');
   assert.ok(children.every(c=>c.exitCode===0));
   fs.rmSync(folder,{recursive:true,force:true,maxRetries:5,retryDelay:350});
   console.log('Closed temporary browser and all test hosts',build)
  }
 }
}
(async()=>{
 if(process.argv[2])await run(process.argv[2],'baseline');
 if(process.argv[3]!=='baseline-only')await run(path.resolve(__dirname,'..'),'candidate');
 console.log('PASS automatic backup contention, two cold readers, rendered revision and confirmed foreground acknowledgement')
})().catch(e=>{console.error(e);process.exitCode=1});
