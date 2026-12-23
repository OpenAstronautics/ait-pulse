const {scan}=require('./probe.cjs'),{launch,ready,settled,sleep,sync,until,errors,shot}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
const d=await launch('control','app'),p=d.page
try{
 await ready(p);await p.emulateMedia({colorScheme:'light'});await scan(p,'home')
 await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16);
 await p.evaluate(()=>send('prefs',{prefs:{...state.prefs,controlTheme:'light',boardTheme:'light'}}));await settled(p)
 const results=[]
 for(const role of ['guide','detail','position','audit','period','settings','task','importer','exporter','plan']){
  await p.evaluate(role=>{let id=state.plan.tasks[6].id;platform.open(role,{id,ids:[id],tab:'plan',about:true,start:null})},role)
  let u=await d.get(role);await sleep(1000)
  let hit=await u.evaluate(()=>document.getElementById('toast')?.innerText.includes('该窗口无权操作')??false)
  const bar=u.locator('#childTitle')
  await bar.waitFor({state:'visible'});assert.equal(await bar.locator('[data-win]').count(),3)
  await bar.locator('[data-win=max]').click()
  await u.waitForFunction(()=>document.querySelector('#childTitle [data-win=max]').title.includes('还原'))
  await bar.locator('[data-win=max]').click()
  await u.waitForFunction(()=>document.querySelector('#childTitle [data-win=max]').title.includes('最大化'))
  await sleep(150)
  if(['guide','plan','task','settings'].includes(role))await shot(u,role+'-native')
  assert(!hit);results.push({role,hit});console.log(role,hit)
  await bar.locator('[data-win=close]').click();await until(()=>u.isClosed())
 }
 require('fs').writeFileSync('qa/tool-result.json',JSON.stringify(results))
 console.log('COMPLETE',errors)
}finally{await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
