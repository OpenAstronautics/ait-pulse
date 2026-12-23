const {scan}=require('./probe.cjs'),{launch,ready,settled,sleep,sync,until,errors,shot}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
const d=await launch('control','app'),p=d.page
try{
 await ready(p);await p.emulateMedia({colorScheme:'light'});await scan(p,'home')
 await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16);
 await p.evaluate(()=>platform.savePrefs({controlTheme:'light',boardTheme:'light'}));await settled(p)
 await p.click('#open');let b=await d.get('board');await ready(b);await sync(p,b)
 await p.evaluate(()=>{panel('rail',false);panel('inspector',false)});await sleep(380);
 await scan(b,'hall',true);await scan(p,'tasks',true)
 await p.locator('.gridrow[data-row="6"] .namecell').click();await scan(p,'task-selected',true)
 await p.click('#fileMenu');await scan(p,'file-menu');await p.hover('#editMenu');await scan(p,'edit-menu');await p.hover('#helpMenu');await p.click('[data-go=about]');let g=await d.get('guide');await g.waitForSelector('#body');await scan(g,'about',true);await g.evaluate(()=>{setTimeout(()=>platform.run('close'),100)});await until(()=>g.isClosed())
 await p.click('#appName');let s=await d.get('settings');await s.waitForSelector('#imodel')
 for(let key of ['plan','appearance','screen','clock','data','connect']){
  if(key!=='plan')await s.click('[data-tab="'+key+'"]')
  await scan(s,'settings-'+key,key==='clock')
 }
 await s.evaluate(()=>{setTimeout(()=>platform.run('close'),100)});await until(()=>s.isClosed())
 await p.click('#add');let w=await d.get('task');await w.waitForSelector('#taskName');await scan(w,'edit-task');await w.evaluate(()=>{setTimeout(()=>platform.run('close'),100)});await until(()=>w.isClosed())
 for(let [id,role] of [['save','exporter'],['load','importer'],['newDay','plan']]){
  await p.evaluate(id=>document.getElementById(id).click(),id);let u=await d.get(role);await sleep(600);await scan(u,role);await u.evaluate(()=>{setTimeout(()=>platform.run('close'),100)});await until(()=>u.isClosed())
 }
 for(const layout of ['group','team']){
  await p.evaluate(layout=>send('screen',{layout}),layout);await sync(p,b);await sleep(250)
  await p.evaluate(()=>selectAll(false));await scan(p,layout+'-normal',true)
  if(layout==='team'){
   const target=p.locator('.teamrow .bar').filter({hasText:/[0-9]/}).first();
   await target.click();await scan(p,'swim-click',true);console.log('click state',await p.evaluate(()=>[...document.querySelectorAll('.bar.picked')].map(b=>[b.className,b.innerText,getComputedStyle(b).backgroundColor,getComputedStyle(b).color])))
  }
  await p.evaluate(()=>selectAll(true));
  await scan(p,layout+'-multi',true);await scan(b,layout+'-hall')
 }
 await p.evaluate(()=>platform.savePrefs({controlTheme:'dark',boardTheme:'dark'}));await sync(p,b);await scan(p,'dark-team',true);await scan(b,'dark-hall')
 await p.evaluate(()=>platform.savePrefs({controlTheme:'light',boardTheme:'light'}));await sync(p,b)
 await p.evaluate(()=>selectAll(false));await p.locator('.teamrow .bar').filter({hasText:/[0-9]/}).first().click()
 console.log('COMPLETE',errors)
}finally{await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})



