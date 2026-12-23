const {scan}=require('./probe.cjs'),{launch,ready,settled,sleep,sync,until,errors,shot}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
const d=await launch('control','app'),p=d.page
try{
 await ready(p);await p.emulateMedia({colorScheme:'light'});await scan(p,'home')
 await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16);
 await p.evaluate(()=>send('prefs',{prefs:{...state.prefs,controlTheme:'light',boardTheme:'light'}}));await settled(p)
 await p.click('#open');let b=await d.get('board');await ready(b);await sync(p,b)
 await p.evaluate(()=>{panel('rail',false);panel('inspector',false)});await sleep(380);
 await scan(b,'hall',true);await scan(p,'tasks',true)
 await p.locator('.gridrow[data-row="6"] .namecell').click();await scan(p,'task-selected',true)
 await p.evaluate(()=>{panel('rail',true);panel('inspector',true)});await sleep(450);await scan(p,'inspector')
 await p.locator('.gridrow[data-row="6"] .namecell').click({button:'right'});await scan(p,'row-menu');await p.keyboard.press('Escape')
 await p.evaluate(()=>{panel('rail',false);panel('inspector',false)});await sleep(450);
 for(let role of ['detail','audit','period','position']){
  await p.evaluate(role=>{let id=state.plan.tasks[6].id;platform.open(role,{id,ids:[id],start:null})},role)
  let u=await d.get(role);await sleep(550);await u.emulateMedia({colorScheme:'light'});await scan(u,role);await u.evaluate(()=>{setTimeout(()=>platform.run('close'),100)});await until(()=>u.isClosed())
 }
 await p.click('#fileMenu');await p.hover('#viewMenu');await scan(p,'view-menu');await p.hover('#helpMenu');await scan(p,'help-menu');await p.keyboard.press('Escape')
 await p.evaluate(()=>selectAll(true));await p.click('#setStatus');await scan(p,'batch-menu');await p.keyboard.press('Escape')
 console.log('COMPLETE',errors)
}finally{await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
