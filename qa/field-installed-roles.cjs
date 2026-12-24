const {launch,root,until,errors}=require('./lab.cjs'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
(async()=>{
 const index=73,dir=path.join(root,'term'+index),data=path.join(dir,'AIT-Pulse','UserServer');
 fs.mkdirSync(data,{recursive:true});
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 fs.writeFileSync(path.join(data,'service.json'),JSON.stringify({port,bind:'127.0.0.1',interval:60,retention:3}));
 let d;try{
  const installed=path.join(process.env.LOCALAPPDATA,'Programs','AIT Pulse Server (User)');
  d=await launch('manager',installed,index);const p=d.page;
  await p.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:45000});
  const state=await p.evaluate(()=>api('admin',{op:'summary'}));assert.equal(state.version,'0.5.0');assert.equal(state.bind,'127.0.0.1');
  console.log('INSTALLED USER CENTER READY 0.5.0 (isolated localhost)');
  const bs=path.join(process.env.LOCALAPPDATA,'Programs','AIT Pulse Board');
  const b=await launch('standalone',bs,index+1);
  try{await b.page.waitForFunction(()=>document.body.textContent.includes('AIT Pulse Board'));await b.page.waitForSelector('#boardConfig',{state:'visible'});const x=await b.page.evaluate(()=>({hasAI:!!document.querySelector('[data-open-tab=ai]'),hasMCP:!!document.querySelector('#mcpBtn')}));assert.equal(x.hasAI,false);assert.equal(x.hasMCP,false);console.log('INSTALLED BOARD UI READY')}finally{await b.stop()}
  await p.click('#serviceStop');await until(()=>!fs.existsSync(path.join(data,'manager.json')),15000);
  console.log('USER CENTER STOP PASS');assert.deepEqual(errors,[])
 }finally{if(d)await d.stop()}
})().catch(e=>{console.error(e);process.exitCode=1});
