const {launch,root,until,sleep,errors,ready,shot,sync,settled}=require('./lab.cjs'),{spawn}=require('child_process'),assert=require('assert/strict'),path=require('path'),fs=require('fs'),net=require('net');
const env={},data=path.join(root,'term30','AIT-Pulse','UserServer');
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {X509Certificate,createHash}=require('crypto');
async function temporaryBoard(){
 const cert=new X509Certificate(fs.readFileSync(path.join(data,'pulse.pem')));
 const publicPin=createHash('sha256').update(cert.publicKey.export({type:'spki',format:'der'})).digest('base64');
 const edge=await chromium.launch({channel:'msedge',headless:true,args:['--ignore-certificate-errors-spki-list='+publicPin,'--disable-background-networking']});
 try{
  const p=await edge.newPage({viewport:{width:1366,height:768}});p.setDefaultTimeout(7500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',r=>{if(r.status()>=400&&r.url().endsWith('.js'))errors.push('Asset '+r.status())});
  await p.goto('https://127.0.0.1:'+port+'/board');
  await p.fill('#code',await issue('临时大厅','viewer'));await p.click('button');await p.waitForSelector('#chart');
  await p.waitForFunction(()=>typeof state!=='undefined'&&state&&typeof rendered!=='undefined'&&rendered===13);
  assert.equal(await p.evaluate(()=>state.plan.tasks.length),16);
  assert.equal(await p.evaluate(()=>fetch('/api/change',{method:'POST',body:'{}'}).then(r=>r.status)),403);
  await b.selectOption('.gridrow[data-row="8"] select','4');await waitAll(14);
  await p.waitForFunction(()=>rendered===14&&state.plan.tasks[8].status===4);
  await b.selectOption('.gridrow[data-row="8"] select','1');await waitAll(15);
  await p.waitForFunction(()=>rendered===15&&state.plan.tasks[8].status===1);
  await shot(p,'browser');console.log('browser login + viewer denial + rendered 2 changes PASS')
 }finally{await edge.close()}
}

const src=path.resolve(process.argv[2]),ctrl=path.join(src,'01-AIT-Pulse'),center=path.join(src,'02-AIT-Pulse-Server-User'),screen=path.join(src,'03-AIT-Pulse-Board');
let manager,p1,p2,w,gui,a,b,q,v,b2,port;const all=[];
async function launchUserPanel(){
 manager=await open('manager',center,30,env);gui=manager.page;
 await gui.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:45000});
 assert.equal(await gui.locator('#elevate').count(),0);
 assert.match(await gui.innerText('#appName'),/用户模式/);
 assert.equal(await gui.inputValue('#bind'),'127.0.0.1');
 assert.equal(await gui.inputValue('#port'),String(port));
 assert(fs.existsSync(path.join(data,'catalog.sqlite')));
 console.log('normal Tauri user center ready on loopback',port);
}
async function stopWorker(){
 if(!gui||gui.isClosed()||!fs.existsSync(path.join(data,'manager.json')))return;
 await gui.click('[data-view=summary]');await gui.click('#serviceStop');await gui.click('dialog [data-accept]');
 await gui.waitForFunction(()=>document.querySelector('#connection').innerText.includes('已停止'),null,{timeout:18000});
 await until(()=>!fs.existsSync(path.join(data,'manager.json')));
 console.log('user center GUI stop PASS')
}
async function boot(){
 await gui.click('#serviceStart');await gui.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:45000});
 console.log('user center GUI restart PASS')
}
async function open(...args){let d=await launch(...args);all.push(d);return d}
async function issue(person,role){
 await gui.click('[data-view=users]');await gui.fill('#person',person);await gui.selectOption('#role',role);await gui.click('#issue');
 await gui.waitForFunction(()=>!!document.querySelector('#pairCode').value);return gui.inputValue('#pairCode')
}
const {scan}=require('./probe.cjs')
async function autoColor(p,label){
 for(const colorScheme of ['dark','light']){
  await p.emulateMedia({colorScheme});await p.waitForFunction(s=>document.documentElement.dataset.skin===s,colorScheme,{timeout:6000})
 }
 console.log('system theme PASS',label)
}
async function productInfo(d,p,id,title){
 await p.click('#'+id)
 const info=await d.get('about');await info.waitForSelector('#childTitle [data-win=max]')
 await info.waitForFunction(title=>document.body.innerText.includes(title)&&document.body.innerText.includes('0.4.3'),title,{timeout:5000})
 await autoColor(info,title+' about');await scan(info,title+'-about')
 await info.locator('[data-win=close]').click();await until(()=>info.isClosed())
}
async function connect(d,person,role){
 const p=d.page,board=role==='viewer';
 if(!board){await ready(p);await p.click('#linkInfo')}
 const cfg=await d.get(board?'boardprefs':'settings');
 if(board){
  await cfg.waitForSelector('#aboutBoard');await autoColor(cfg,'display preferences')
  assert.equal(await cfg.inputValue('#boardTheme'),'system');await scan(cfg,'boardprefs')
  await productInfo(d,cfg,'aboutBoard','AIT Pulse Board')
 }
 const code=await issue(person,role);await cfg.waitForSelector('#addr');await cfg.fill('#addr','127.0.0.1');await cfg.fill('#port',String(port));await cfg.fill('#terminal',person);await cfg.fill('#finger',await gui.inputValue('#pinText'));await cfg.fill('#code',code);
 await cfg.click('#testConnection');await cfg.waitForFunction(()=>document.querySelector('#testResult').innerText.includes('证书匹配'));
 if(board)await shot(cfg,'displayPrefs');
 await cfg.click('#pairNow');
 await until(()=>cfg.isClosed(),10000);await sleep(600);await ready(p);
 if(!board)await p.waitForFunction(role=>state.role===role&&document.querySelector('#linkInfo').textContent.includes('中心'),role);
 console.log('paired',role)
}
async function waitAll(n){
 await Promise.all([a,b,q,v,b2].filter(Boolean).map(win=>win.waitForFunction(n=>state&&state.rev===n&&(!board||rendered===n),n,{timeout:11000})))
}
async function run(){
 const sampler=net.createServer()
 await new Promise((resolve,reject)=>sampler.once('error',reject).listen(0,'127.0.0.1',resolve))
 port=sampler.address().port
 await new Promise(resolve=>sampler.close(resolve))
 fs.mkdirSync(data,{recursive:true})
 fs.writeFileSync(path.join(data,'service.json'),JSON.stringify({port,bind:'127.0.0.1',interval:60,retention:3}),{flag:'wx'})

 await launchUserPanel();
 await gui.click('#serviceQuery');await gui.waitForFunction(()=>document.querySelector('#serviceState').innerText.includes('正在运行'));
 await autoColor(gui,'manager');await productInfo(manager,gui,'aboutManager','AIT Pulse Server')
 for(const key of ['summary','plans','users','events','backup','summary']){await gui.click('[data-view='+key+']');await scan(gui,'manager-'+key)}
 p1=await open('control',ctrl,1,env);a=p1.page;await connect(p1,'QA 一号','lead');
 await a.click('#firstDemo');await a.waitForFunction(()=>state.plan.tasks.length===16);
 await a.click('#open');q=await p1.get('board');await ready(q);await sync(a,q);
 p2=await open('control',ctrl,2,env);b=p2.page;await connect(p2,'QA 二号','operator');await b.click('#open');b2=await p2.get('board');await ready(b2);
 w=await open('standalone',screen,3,env);v=w.page;await connect(w,'演练大厅','viewer');
 await waitAll(1);await autoColor(v,'standalone');await scan(v,'independent-board');console.log('2 operators / 3 screens ready');
 let row=i=>'.gridrow[data-row="'+i+'"] select';
 await Promise.all([a.selectOption(row(3),'3'),b.selectOption(row(8),'1')]);await waitAll(3);
 for(const page of [a,b,q,b2,v])assert.deepEqual(await page.evaluate(()=>[state.plan.tasks[3].status,state.plan.tasks[8].status]),[3,1]);
 console.log('bidirectional edits and 3 displayed revisions PASS');
 const rt=[];for(let i=0;i<10;i++){let start=Date.now();await b.selectOption(row(7),i%2?'4':'1');await waitAll(4+i);rt.push(Date.now()-start)}console.log('end to end ms',rt.join(','));
 assert.equal(await v.evaluate(async()=>{try{await api('/api/change',{op:'undo'});return false}catch(e){return e.code===403}}),true);
 await temporaryBoard();
 await manager.stop();all.splice(all.indexOf(manager),1);await sleep(600);
 assert.equal(await a.evaluate(()=>state.plan.tasks[4].status),1);
 await a.selectOption(row(4),'3');await waitAll(16);assert.equal(await v.evaluate(()=>state.plan.tasks[4].status),3);
 console.log('management GUI closed, new status on 3 screens PASS');
 await launchUserPanel();
 await shot(v,'independent');await gui.click('[data-view=users]');assert(await gui.isHidden('#issued'));await gui.click('#refresh');await sleep(1200);
 await gui.waitForFunction(()=>document.querySelector('#terminalRows').innerText.includes('R16'));
 await shot(gui,'terminals');
 await gui.click('[data-view=backup]');await gui.click('#backupNow');await gui.waitForFunction(()=>document.querySelector('#files').innerText.includes('manual-'));
 await stopWorker();await v.waitForFunction(()=>!document.querySelector('#offline').hidden,null,{timeout:14000});await shot(v,'offline');
 const result=await a.evaluate(()=>send('status',{id:state.plan.tasks[8].id,status:4}));assert(!result);await boot();
 await sleep(3500);await waitAll(16);await v.waitForFunction(()=>document.querySelector('#offline').hidden);
 assert.equal(await b.evaluate(()=>state.plan.tasks[8].status),1);console.log('offline write blocked, reconnect and persistence PASS');
 await b.selectOption(row(4),'4');await waitAll(17);
 await a.click('#linkInfo');let cfg=await p1.get('settings');await cfg.click('#useLocal');await until(()=>cfg.isClosed());await sleep(1000);
 for(const page of [a,q])await page.waitForFunction(()=>typeof state!=='undefined'&&state?.plan.tasks.length===0,null,{timeout:16000});
 await sync(a,q);assert.equal(await v.evaluate(()=>state.plan.tasks.length),16);
 await gui.click('#refresh');await gui.waitForFunction(()=>document.querySelector('#connection')?.innerText.includes('R17'),null,{timeout:11000});
 console.log('explicit local/remote isolation + recovered manager PASS');
 await p2.stop();all.splice(all.indexOf(p2),1);await p1.stop();all.splice(all.indexOf(p1),1);await gui.click('[data-view=summary]');await gui.click('#refresh');await manager.stop();all.splice(all.indexOf(manager),1);
 await sleep(1300);assert.equal(await v.evaluate(()=>state.rev===17&&document.querySelector('#offline').hidden),true);console.log('server independent PASS');await launchUserPanel();await stopWorker()
}
(async()=>{try{await run()}catch(e){console.error(e.stack);process.exitCode=1;
 for(const d of all)for(const page of d.context.pages()){
  try{const info=await page.evaluate(()=>[location.pathname,document.getElementById('serviceState')?.innerText,document.getElementById('warning')?.innerText,document.getElementById('toast')?.innerText,document.getElementById('offline')?.innerText,document.getElementById('testResult')?.innerText,typeof state==='undefined'?'-':state?.rev]);console.log(info)}catch{}
 }
}finally{
 if(fs.existsSync(path.join(data,'manager.json'))){
  if(gui?.isClosed())await launchUserPanel();
  await stopWorker().catch(e=>{console.error('GUI stop failed',e.message);process.exitCode=1})
 }
 for(const d of all.reverse())await d.stop().catch(()=>{});
}
assert.deepEqual(errors,[]);if(!process.exitCode)console.log('USER SESSION LINKED PASS')})().catch(e=>{console.error(e);process.exitCode=1})
