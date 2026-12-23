const {scan}=require('./probe.cjs'),{launch,ready,settled,sleep,sync,until,errors}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
 const d=await launch('control',process.argv[2]||'app',41),p=d.page
 try{
  await ready(p);await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16)
  await p.evaluate(()=>platform.savePrefs({controlTheme:'light',boardTheme:'light'}))
  await p.click('#open');const b=await d.get('board');await ready(b);await sync(p,b)
  await p.evaluate(()=>{panel('rail',false);panel('inspector',false)});await sleep(450)
  await p.evaluate(()=>platform.open('settings',{tab:'presets'}));const cfg=await d.get('settings');await cfg.waitForSelector('#storeCombo');await scan(cfg,'settings-presets')
  await cfg.click('[data-tab=removed]');await scan(cfg,'settings-removed')
  await cfg.locator('#childTitle [data-win=close]').click();await until(()=>cfg.isClosed())
  for(const theme of ['light','dark']){
   await p.evaluate(t=>platform.savePrefs({controlTheme:t,boardTheme:t}),theme)
   await b.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
   for(const layout of ['task','group','team']){
    await p.evaluate(layout=>send('screen',{layout}),layout);await sync(p,b)
    for(const index of [0,4,5,7,8]){
     const status=await p.evaluate(i=>{const t=state.plan.tasks[i];selectAll(false);changePick(t.id,false,false);return t.status},index)
     await scan(p,layout+'-single-'+status)
    }
    await p.evaluate(()=>selectAll(true));await scan(p,layout+'-all');await scan(b,layout+'-display')
    assert(await p.evaluate(()=>selection.size>=15))
   }
  }
  await p.evaluate(()=>send('screen',{layout:'task'}));await sync(p,b)
  await p.evaluate(()=>{selectAll(false);for(const i of [8,9])changePick(state.plan.tasks[i].id,true,false)})
  const read=()=>p.evaluate(()=>state.plan.tasks.slice(8,10).map(t=>t.start))
  const before=await read()
  const bar=p.locator('.gridrow[data-row="8"] .bar').first();await bar.scrollIntoViewIfNeeded()
  const r=await bar.boundingBox();await p.mouse.move(r.x+r.width/2,r.y+r.height/2);await p.mouse.down()
  await p.mouse.move(r.x+r.width/2+38,r.y+r.height/2,{steps:6});await p.mouse.up();await sleep(600);await settled(p);await sync(p,b)
  const after=await read()
  assert.notEqual(before[0],after[0]);assert.equal(before[1]-before[0],after[1]-after[0]);console.log('multi-drag PASS',before,after)
  const draft=await p.evaluate(async()=>{await send('new',{copy:true,model:'QA',place:'A',day:'2026-12-23'});return state.sid})
  await p.evaluate(()=>visit(''));await p.waitForFunction(()=>state.kind==='live'&&!navBusy)
  const saved=await p.evaluate(()=>{selectAll(false);changePick(state.plan.tasks[8].id,true,false);$('zoom').selectedIndex=1;render();$('chart').scrollTop=280;return viewPrefs()})
  await p.evaluate(d=>visit(d),draft);await p.waitForFunction(()=>state.kind==='draft'&&!navBusy)
  assert.equal(await b.evaluate(()=>state.kind),'live')
  await p.evaluate(()=>visit(''));await p.waitForFunction(()=>state.kind==='live'&&!navBusy);const again=await p.evaluate(()=>viewPrefs())
  assert.deepEqual(again.ids,saved.ids);assert.equal(again.zoom,saved.zoom);assert.equal(again.y,saved.y)
  console.log('return selection, zoom and scroll PASS');assert.deepEqual(errors,[])
 }finally{await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
