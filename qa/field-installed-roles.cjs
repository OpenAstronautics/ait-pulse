const {launch,root,until,errors}=require('./lab.cjs'),fs=require('node:fs'),path=require('node:path'),net=require('node:net'),assert=require('node:assert/strict');
(async()=>{
 const index=73,dir=path.join(root,'term'+index),data=path.join(dir,'AIT-Pulse','UserServer');
 fs.mkdirSync(data,{recursive:true});
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 fs.writeFileSync(path.join(data,'service.json'),JSON.stringify({port,bind:'127.0.0.1',interval:60,retention:3}));
 let d;try{
  const installed=process.argv[2]||path.join(process.env.LOCALAPPDATA,'Programs','AIT Pulse Server (User)');
  d=await launch('manager',installed,index);const p=d.page;
  await p.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:45000});
  const state=await p.evaluate(()=>api('admin',{op:'summary'}));assert.equal(state.version,'0.5.7');assert.equal(state.bind,'127.0.0.1');
  console.log('INSTALLED USER CENTER READY 0.5.7 (isolated localhost)');
  const scan=async(page,name)=>{
    await page.waitForTimeout(180);
    const residual=await page.evaluate(()=>document.body.innerText.split('\n').filter(x=>/\p{Script=Han}/u.test(x)));
    console.log('Locale',name,'residual',residual.map(x=>x.slice(0,100)));
    if(process.env.PULSE_ARTIFACT&&['standalone','boardprefs','about'].includes(name))await page.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-'+name+'.png')});
    return residual
  };
  const residuals=[];
  await p.click('#manager-language');await p.selectOption('#pulse-lang','en');await p.click('dialog [data-close]');
  for(const view of ['summary','users','plans','backup','events']){
    await p.click('[data-view='+view+']');residuals.push(...await scan(p,view))
  }
  await p.click('#aboutManager');const about=await d.get('about');await about.waitForSelector('.meridian-about');residuals.push(...await scan(about,'about'));
  await about.click('.about-actions button');residuals.push(...await scan(about,'about-detail'));
  await about.click('[data-win=close]').catch(()=>{});
  const bs=process.argv[3]||path.join(process.env.LOCALAPPDATA,'Programs','AIT Pulse Board');
  const b=await launch('standalone',bs,index+1);
  try{await b.page.waitForFunction(()=>document.body.textContent.includes('AIT Pulse Board'));await b.page.waitForSelector('#boardConfig',{state:'visible'});const x=await b.page.evaluate(()=>({hasAI:!!document.querySelector('[data-open-tab=ai],[data-tool=ai],#pv-tabs,[data-open=ai]'),hasMCP:!!document.querySelector('#mcpBtn')}));assert.equal(x.hasAI,false);assert.equal(x.hasMCP,false);const prefs=await b.get('boardprefs');await prefs.waitForSelector('#boardLanguage');await prefs.selectOption('#boardLanguage','en');
   residuals.push(...await scan(prefs,'boardprefs'));residuals.push(...await scan(b.page,'standalone'));
   console.log('INSTALLED BOARD UI READY')}finally{await b.stop()}
  await p.click('[data-view=summary]');await p.click('#serviceStop');await p.click('dialog [data-close]');
  assert.ok(fs.existsSync(path.join(data,'manager.json')));
  await p.click('#serviceStop');await p.click('dialog [data-accept]');await until(()=>!fs.existsSync(path.join(data,'manager.json')),15000);
  console.log('USER CENTER STOP PASS');assert.deepEqual(errors,[]);assert.deepEqual(residuals,[])
 }finally{if(d){
   if(fs.existsSync(path.join(data,'manager.json')))await d.page.evaluate(()=>api('service',{cmd:'stop'})).catch(()=>{});
   await d.stop()
 }}
})().catch(e=>{console.error(e);process.exitCode=1});
