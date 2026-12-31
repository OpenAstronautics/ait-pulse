// Simultaneous Windows launch, independent synthetic profiles, no LAN listener.
const {launch,root,errors}=require('./lab.cjs')
const path=require('node:path'),net=require('node:net'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const base=path.resolve(process.argv[2])
 const cfg=path.join(root,'term72','AIT-Pulse','UserServer')
 fs.mkdirSync(cfg,{recursive:true})
 const socket=net.createServer()
 await new Promise(r=>socket.listen(0,'127.0.0.1',r))
 const port=socket.address().port
 await new Promise(r=>socket.close(r))
 fs.writeFileSync(path.join(cfg,'service.json'),JSON.stringify({bind:'127.0.0.1',port,interval:60,retention:3}))
 const roles=[['control','01-AIT-Pulse'],['standalone','03-AIT-Pulse-Board'],['manager','02-AIT-Pulse-Server-User']]
 const procs=await Promise.allSettled(roles.map(([role,dir],i)=>launch(role,path.join(base,dir),70+i)))
 const [control,board,manager]=procs.map(p=>p.value)
 try{
  for(const p of procs)if(p.status==='rejected')throw p.reason
  await control.page.waitForFunction(()=>typeof state!=='undefined'&&!!state,null,{timeout:90000})
  const prefs=await board.get('boardprefs')
  await prefs.waitForSelector('#addr')
  await manager.page.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:180000})
  assert.equal(await manager.page.innerText('#centerUrl'),'https://127.0.0.1:'+port)
  const p=manager.page
  await p.click('[data-view=siteTime]',{timeout:40000})
  await p.waitForSelector('#siteTime .timeConfig form',{timeout:40000})
  await p.selectOption('#siteTime [name=basis]','day')
  await p.click('#siteTime .timeConfig button[type=submit]')
  await p.waitForFunction(()=>['已应用','Applied'].includes(document.querySelector('.timeButtons span').textContent))
  assert.equal(await p.evaluate(async()=>(await api('admin',{op:'site-time'})).basis),'day')
  await p.selectOption('#siteTime [name=mode]','sync')
  await p.waitForSelector('#siteTime [name=primary]')
  assert.match(await p.innerText('.timeButtons span'),/尚未保存|Unsaved changes/)
  if(process.env.PULSE_TIME_SCREENSHOT)await p.locator('#siteTime').screenshot({path:process.env.PULSE_TIME_SCREENSHOT,timeout:30000})
  await control.page.waitForFunction(()=>Number(document.getElementById('utcValue')?.textContent)>1000000000)
  await control.page.click('#siteSeconds')
  assert.ok(Number(await control.page.innerText('#utcValue'))<86400)
  console.log('PASS real user server clock, settings save and control clock')
  for(const {value:d} of procs){
   const failed=await d.page.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('/api/')&&r.responseStatus>=500).length)
   assert.equal(failed,0)
  }
  console.log('PASS simultaneous native startup, center ready, local workspace, unpaired board, no 5xx')
 }finally{
  if(manager)await manager.page.evaluate(()=>api('service',{cmd:'stop'})).catch(()=>{})
  for(const {value:d} of procs)if(d)await d.stop()
 }
 assert.deepEqual(errors,[])
})().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1})
