
const {launch,ready,sync,until,errors,shot,sleep}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
 let d=await launch('control',process.argv[2]||'app',14),a=d.page
 async function dialog(role,props={}){
  await a.evaluate(({role,props})=>platform.open(role,props),{role,props});let s=await d.get(role);await s.waitForSelector('#childTitle');return s
 }
 async function close(p){await p.locator('#childTitle [data-win=close]').click();await until(()=>p.isClosed())}
 try{
 await ready(a);await a.click('#firstDemo');await a.waitForFunction(()=>state.plan.tasks.length===16)
 await a.click('#open');let b=await d.get('board');await ready(b);await sync(a,b)
 let s=await dialog('settings',{tab:'appearance'})
 for(const p of [a,b,s]){
  for(const colorScheme of ['dark','light']){
   await p.emulateMedia({colorScheme});await p.waitForFunction(s=>document.documentElement.dataset.skin===s,colorScheme,{timeout:5000})
  }
 }
 assert.deepEqual(await s.evaluate(()=>['controlTheme','boardTheme'].map(name=>document.querySelector('[name='+name+']:checked').value)),['system','system'])
 console.log('automatic system appearance for command, board, settings PASS')
 await s.locator('[name=controlTheme][value=nasa]').check({force:true});await s.locator('[name=boardTheme][value=oled]').check({force:true});await s.click('#apply')
 await a.waitForFunction(()=>document.documentElement.dataset.skin==='nasa')
 await b.waitForFunction(()=>document.documentElement.dataset.skin==='oled')
 assert.equal(await a.evaluate(()=>state.rev),1)
 await shot(a,'nasa04');await shot(b,'oled04');console.log('independent themes + no business revision PASS')
 await s.click('[data-tab=clock]');await s.fill('#elapsedVal','1234:56:07');await s.click('[data-clock=elapsed][data-do=set]')
 await b.waitForFunction(()=>document.getElementById('elapsed').innerText==='1234:56:07');await sync(a,b)
 await s.click('[data-tab=appearance]');await s.uncheck('#boardHoursMode');await s.click('#apply')
 await b.waitForFunction(()=>document.getElementById('elapsed').innerText==='51天 10:56:07')
 assert.equal(await a.evaluate(()=>state.clocks.elapsed.value),4445767)
 await s.click('[data-tab=presets]');await s.fill('#comboName','合成项目');await s.fill('#preset_model','测试型号 1');await s.fill('#preset_workspaceName','模拟工作区');await s.fill('#preset_defaultTeam','样本组D');await s.click('#storeCombo');await s.click('[data-operation=default]');await s.waitForFunction(()=>document.getElementById('presetRows').innerText.includes('默认'));await close(s)
 console.log('total hours and days + preset PASS')
 let p=await dialog('plan');await p.waitForSelector('#combo');assert.equal(await p.inputValue('#newModel'),'测试型号 1');await p.click('#ok')
 await a.waitForFunction(()=>state.kind==='draft'&&state.plan.defaultTeam==='样本组D')
 const draft=await a.evaluate(()=>state.sid)
 await a.evaluate(()=>visit(''));await a.waitForFunction(()=>state.kind==='live')
 const original=await a.evaluate(()=>state.plan.tasks[0].id)
 let c=await dialog('plan',{copy:true});await c.waitForSelector('#combo');await c.click('#ok');await a.waitForFunction(()=>state.kind==='draft'&&state.plan.tasks.length===16)
 assert(await a.evaluate(id=>state.plan.tasks[0].id!==id&&state.plan.sample&&state.sourceRef.tasks[state.plan.tasks[0].id]===id,original))
 for (const k of ['fileTask','restoreTask','delete','restoreTask']){
  assert(await a.evaluate(k=>send(k,{ids:[k==='restoreTask'?state.removed[0].task.id:state.plan.tasks[0].id]}),k),k)
 }
 assert.equal(await a.evaluate(()=>state.plan.tasks.length),16)
 for (const k of ['filePlan','recoverPlan','trashPlan','recoverPlan'])assert(await a.evaluate(k=>send(k),k),k)
 assert.equal(await b.evaluate(()=>state.rev),2)
 await a.evaluate(()=>visit(''));await a.waitForFunction(()=>state.kind==='live')
 assert.equal(await a.evaluate(()=>send('trashPlan')),false)
 console.log('new day, copy lineage, archive+delete+restore tasks and plans, protect live PASS')
 await d.stop();d=null
 d=await launch('control',process.argv[2]||'app',14);a=d.page;await ready(a)
 assert.equal(await a.evaluate(()=>document.documentElement.dataset.skin),'nasa')
 assert.equal(await a.evaluate(()=>state.clocks.elapsed.value),4445767)
 assert(await a.evaluate(id=>state.days.some(x=>x.sid===id),draft))
 console.log('restart persistence PASS');assert.deepEqual(errors,[])
 }catch(e){for(const p of d?.context.pages()||[])console.log('view',await p.evaluate(()=>[location.pathname,document.getElementById('err')?.innerText,document.getElementById('toast')?.innerText,typeof state==='undefined'?'':state?.kind]).catch(()=>null));throw e}
 finally{if(d)await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})

