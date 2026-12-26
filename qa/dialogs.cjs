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

  const modal='dialog.pulse-pop[open]';
  const check=async(pg,kind)=>{
   await pg.waitForSelector(modal+'[data-kind='+kind+']');
   const result=await pg.locator(modal).evaluate(d=>{
    const box=d.getBoundingClientRect(),footer=d.querySelector('.pv-dialog-actions').getBoundingClientRect(),body=d.querySelector('.pulse-pop-body');
    return {overflow:body.scrollWidth-body.clientWidth,left:box.left,top:box.top,right:innerWidth-box.right,bottom:innerHeight-footer.bottom,actions:footer.height}
   });
   console.log(kind,JSON.stringify(result));
   assert.ok(result.overflow<3&&result.left>=-1&&result.right>=-1&&result.top>=-1&&result.bottom>=-1&&result.actions>=28)
  };
  const shot=async(pg,name)=>pg.locator(modal).screenshot({path:path.join(shots,'dialog-'+name+'.png')});
  const target=await p.evaluate(()=>state.plan.tasks[0]);
  const saved=await p.evaluate(async()=>{
   const snapshot=await api('/api/state'),item=snapshot.plan.tasks[0];
   const {id,short,team,start,minutes,note}=item;
   const payload={id,name:'Uncommitted task',short,team,start,minutes,note,taskFields:{risk:{scope:'selected',reason:'',teams:[]}}};
   const accepted=await send('edit',payload);
   const after=await api('/api/state');
   return {accepted,unchanged:snapshot.rev===after.rev&&JSON.stringify(snapshot.plan)===JSON.stringify(after.plan)}
  });
  assert.deepEqual(saved,{accepted:false,unchanged:true});
  console.log('Rejected interference edit left plan and revision unchanged');

  const openEditor=async(id=target.id)=>{
   const ready=context.waitForEvent('page');
   await p.evaluate(id=>editWindow(id?task(id):null),id);
   const editor=await ready;
   editor.on('pageerror',e=>errors.push(e.message));
   editor.setDefaultTimeout(10000);
   await editor.waitForSelector('#taskEditor');
   return editor
  };
  const save=async(editor)=>{
   const closed=editor.waitForEvent('close');
   editor.on('response',async r=>{if(r.url().endsWith('/api/change'))console.log('Task save HTTP',r.status())});
   await editor.click('#ok');
   await Promise.race([closed,editor.waitForFunction(()=>!$('ok').disabled&&!!$('err').textContent).then(async()=>{throw Error(await editor.innerText('#err'))})]);
   await p.evaluate(()=>loadNow())
  };
  const geometry=async(editor)=>{
   const dims=await editor.evaluate(()=>({inner:$('body').scrollWidth-$('body').clientWidth,
    footer:$('buttons').getBoundingClientRect().bottom-innerHeight,
    out:[...document.querySelectorAll('#taskEditor input,#taskEditor select,#taskEditor textarea')].some(e=>e.getBoundingClientRect().right>innerWidth+1)}));
   assert.ok(dims.inner<=2&&dims.footer<=1&&!dims.out,JSON.stringify(dims))
  };
  let w=await openEditor();
  await w.setViewportSize({width:1090,height:790});await w.emulateMedia({colorScheme:'dark'});
  const rev=await w.evaluate(()=>state.rev);
  await w.fill('#taskName','合成联调');await w.selectOption('#pv-scope','selected');
  await w.click('#ok');await w.waitForFunction(()=>$('err').textContent.includes('请选择'));
  assert.equal(await w.evaluate(()=>state.rev),rev);
  await w.check('#pv-teams input[value=B]');await w.check('#pv-teams input[value=C]');
  await w.fill('#pv-reason','演示区共用同一画布，切换前请确认。');
  await w.selectOption('#pv-sequence','running');await w.check('#pv-pin');await w.selectOption('#pv-highlight','verify');
  await w.fill('#pv-external','DEMO-01');await w.fill('#pv-warning','同步检查后确认。');
  await geometry(w);await w.screenshot({path:path.join(shots,'unified-edit-zh.png')});
  await save(w);
  const updated=await p.evaluate(id=>({item:task(id),rev:state.rev}),target.id);
  assert.equal(updated.rev,rev+1);assert.equal(updated.item.name,'合成联调');
  assert.equal(updated.item.externalSequence,'DEMO-01');assert.equal(updated.item.sequenceState,'running');
  assert.equal(updated.item.highlight,'verify');assert.equal(updated.item.pinned,true);
  assert.deepEqual(updated.item.risk.teams,['B','C']);
  w=await openEditor();
  assert.equal(await w.inputValue('#pv-external'),'DEMO-01');
  await w.selectOption('#pv-scope','all');assert.equal(await w.isVisible('#pv-targets'),false);
  await w.selectOption('#pv-scope','none');assert.equal(await w.isVisible('#pv-reason'),false);
  await w.fill('#taskName','Cancelled');await w.click('#cancel');await p.evaluate(()=>loadNow());
  assert.equal(await p.evaluate(()=>state.rev),rev+1);
  w=await openEditor();await w.evaluate(()=>I18n.set('en'));await w.setViewportSize({width:485,height:490});
  await w.click('[data-section=program]');await geometry(w);assert.equal(await w.inputValue('#pv-scope'),'selected');
  await w.fill('#pv-warning','Example warning');await w.click('[data-section=plan]');await w.fill('#shortName','Example');
  await w.click('[data-section=program]');assert.equal(await w.inputValue('#pv-warning'),'Example warning');
  await w.screenshot({path:path.join(shots,'unified-edit-en.png')});await w.click('#cancel');
  assert.ok(await p.evaluate(()=>send('undo')));
  const undone=await p.evaluate(id=>task(id),target.id);
  for(const key of ['name','risk','externalSequence','warning','highlight','sequenceState','pinned'])assert.deepEqual(undone[key],target[key],key);
  const group=await p.evaluate(()=>state.plan.tasks.filter(t=>t.group));
  const shared=group[0],peer=group.find(t=>t.group===shared.group&&t.id!==shared.id);
  assert.ok(peer);
  w=await openEditor(shared.id);await w.setViewportSize({width:1090,height:790});
  await w.fill('#minutes','75');await w.fill('#pv-warning','Source only');await save(w);
  const result=await p.evaluate(ids=>ids.map(id=>task(id)),[shared.id,peer.id]);
  assert.equal(result[0].minutes,75);assert.equal(result[1].minutes,75);
  assert.equal(result[0].warning,'Source only');assert.equal(result[1].warning,peer.warning);
  assert.ok(await p.evaluate(()=>send('undo')));
  console.log('Shared schedule updated as a group, warnings stayed on source task');
  w=await openEditor(null);await w.setViewportSize({width:1090,height:790});
  await w.fill('#taskName','Synthetic task');await w.fill('#pv-warning','Check signal');await save(w);
  const created=await p.evaluate(()=>state.plan.tasks.at(-1));
  assert.equal(created.warning,'Check signal');assert.equal(created.sequenceState,'unplanned');
  w=await openEditor(created.id);await w.setViewportSize({width:1090,height:790});
  await w.evaluate(()=>state.contract.capabilities.splice(state.contract.capabilities.indexOf('task-edit-v2'),1));
  await w.evaluate(()=>edit(task(state.plan.tasks.at(-1).id)));
  await w.fill('#pv-warning','Legacy center');await w.fill('#taskName','Legacy change');await w.click('#ok');
  await w.waitForFunction(()=>!!$('err').textContent);await w.fill('#taskName','Synthetic task');await save(w);
  assert.equal(await p.evaluate(()=>state.plan.tasks.at(-1).warning),'Legacy center');
  w=await openEditor(created.id);await w.setViewportSize({width:1090,height:790});
  await w.fill('#taskName','Concurrent draft');await w.fill('#pv-warning','Do not overwrite');
  assert.ok(await p.evaluate(id=>send('taskMeta',{id,changes:{warning:'Newer record'}}),created.id));
  await w.click('#ok');await w.waitForFunction(()=>!!$('err').textContent);
  await w.click('#cancel');await p.evaluate(()=>loadNow());
  const newer=await p.evaluate(()=>state.plan.tasks.at(-1));
  assert.equal(newer.warning,'Newer record');assert.equal(newer.name,'Synthetic task');
  console.log('Concurrent update protected');
  console.log('Unified editor: required scope, atomic update/undo, cancel, narrow English, create and legacy center PASS');
  await p.evaluate(()=>I18n.set('en'));
  await p.evaluate(()=>PulseTools.open('library'));await p.fill('#pv-lib-search','D03');
  await p.evaluate(()=>PulseTools.openLibrary());await check(p,'picker');
  await p.fill('#pv-picker-lib-search','different');console.log('picker search typed');assert.equal(await p.inputValue('#pv-lib-search'),'D03');
  await p.keyboard.press('Escape');await p.waitForSelector(modal,{state:'detached'});
  console.log('picker dismissed');await p.evaluate(()=>{window.answer=null;I18n.confirm('删除这项工作？').then(value=>window.answer=value)});
  await check(p,'confirm');await p.keyboard.press('Escape');await p.waitForFunction(()=>window.answer===false);
  await p.evaluate(()=>{I18n.confirm('删除这项工作？').then(value=>window.answer=value)});
  await p.click(modal+' [data-accept]');await p.waitForFunction(()=>window.answer===true);
  for(const pg of [p,q]){
   for(const [width,height,scale] of [[1280,800,100],[640,550,125],[480,490,150]]){
    await pg.setViewportSize({width,height});await pg.evaluate(uiScale=>PulseView.set({uiScale}),scale);
    await pg.evaluate(()=>PulseView.settings());
    for(const page of ['clock','view','sizes']){
     await pg.click(modal+' [data-page='+page+']');await check(pg,'display');
     assert(await pg.isVisible(modal+' [data-pane='+page+']'));
     if(width===1280&&pg===q)await shot(pg,page+'-zh')
    }
    await pg.click('#pv-done');await pg.waitForSelector(modal,{state:'detached'})
   }
  }
  assert.deepEqual(errors,[]);console.log('Dialog checks passed');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
