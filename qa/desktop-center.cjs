// Three portable binaries, each under its own synthetic per-user root.
const {launch,root,errors,until}=require('./lab.cjs')
const path=require('node:path'),net=require('node:net'),fs=require('node:fs'),assert=require('node:assert/strict')
;(async()=>{
 const base=path.resolve(process.argv[2])
 const cfg=path.join(root,'term91','AIT-Pulse','UserServer')
 fs.mkdirSync(cfg,{recursive:true})
 const listener=net.createServer()
 await new Promise(r=>listener.listen(0,'127.0.0.1',r))
 const port=listener.address().port
 await new Promise(r=>listener.close(r))
 fs.writeFileSync(path.join(cfg,'service.json'),JSON.stringify({bind:'127.0.0.1',port,interval:60,retention:3}))
 const manager=await launch('manager',path.join(base,'02-AIT-Pulse-Server-User'),91)
 const p=manager.page
 const admin=(op,extra={})=>p.evaluate(([op,extra])=>api('admin',{op,...extra}),[op,extra])
 let c,b
 try{
  await p.waitForFunction(()=>document.querySelector('#pinText')?.value.length===64,null,{timeout:120000})
  const pin=await p.inputValue('#pinText')
  c=await launch('control',path.join(base,'01-AIT-Pulse'),92)
  const main=c.page
  await main.waitForFunction(()=>typeof state!=='undefined'&&!!state,null,{timeout:60000})
  await main.click('#sourcePicker')
  await main.waitForSelector('#workspacePicker')
  if(process.env.PULSE_ARTIFACT)await main.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','workspace.png')})
  await main.click('#workspacePicker [data-action=address]')
  const settings=await c.get('settings')
  const connect=async(page,role)=>{
   page.setDefaultTimeout(40000)
   await page.fill('#centerLink','https://127.0.0.1:'+port+'/#sha256='+pin)
   await page.click('#parseLink')
   assert.equal(await page.inputValue('#finger'),pin)
   if(role==='public')await page.click('#guestHall')
   else{
    const {code}=await admin('issue',{role,person:'QA '+role})
    await page.fill('#terminal','QA '+role)
    await page.fill('#code',code)
    await page.click('#pairNow')
   }
  }
  await connect(settings,'lead')
  await main.waitForFunction(()=>document.querySelector('#linkInfo')?.textContent.includes('QA lead')&&state?.role==='lead',null,{timeout:45000})
  await main.evaluate(()=>send('demo'))
  await main.waitForFunction(()=>typeof state!=='undefined'&&state?.plan.tasks.length===16)
  console.log('PASS Control + user center, isolated workspace, address, pin, pairing, write')
  b=await launch('standalone',path.join(base,'03-AIT-Pulse-Board'),93)
  const failures=[]
  b.context.on('response',r=>{if(r.status()>=500)failures.push([r.status(),new URL(r.url()).pathname])})
  await connect(await b.get('boardprefs'),'viewer')
  await b.page.waitForFunction(()=>typeof state!=='undefined'&&state?.plan?.tasks?.length===16,null,{timeout:45000})
  assert.equal((await admin('summary')).users.length,2)
  await main.click('#open')
  const hall=await c.get('board')
  await hall.waitForFunction(()=>typeof state!=='undefined'&&state?.plan?.tasks?.length===16,null,{timeout:45000})
  console.log('PASS Standalone authorized board and original built-in board')
  await admin('hall',{enabled:true,alias:false})
  const oldSource=await b.page.evaluate(()=>boardSource)
  assert.equal(typeof oldSource,'number')
  await b.page.click('#boardConfig')
  await connect(await b.get('boardprefs'),'public')
  await b.page.waitForFunction(()=>typeof state!=='undefined'&&state?.sid==='public'&&state.plan.tasks[0].name==='项目 01',null,{timeout:45000})
  // Reproduce an old WebView finishing requests after the new source
  // commits. The local bridge must not forward them to either center.
  const probe=await b.page.evaluate(async old=>{
   const codes=[]
   const send=async (path,epoch)=>{
    const headers={'X-Board':'screen','X-Viewer':platform.grant,'X-Pulse-Source':String(epoch)}
    const init={headers,cache:'no-store'}
    if(path==='/api/ack'){init.method='POST';init.body='{}'}
    const r=await fetch(path,init)
    if(r.status===200)assertChanged(await r.json())
    return r.status
   }
   function assertChanged(body){
    if(body.sourceChanged!==true||Object.keys(body).length!==1)throw Error('cross-source reply')
   }
   for(const path of ['/api/ack','/api/live','/api/state'])codes.push(await send(path,old))
   codes.push(await send('/api/ack',boardSource))
   return codes
  },oldSource)
  assert.deepEqual(probe,[200,200,200,403])
  console.log('PASS stale ACK, live and poll discarded, current public ACK forbidden')
  await admin('hall',{enabled:false})
  await b.page.waitForFunction(()=>typeof state!=='undefined'&&state===null&&!document.querySelector('#chart').children.length)
  await admin('hall',{enabled:true})
  await b.page.waitForFunction(()=>typeof state!=='undefined'&&state?.sid==='public')
  console.log('PASS Native public board, close clears data, reopen restores live view')
  const cycles=Number(process.env.PULSE_SWITCH_CYCLES||0)
  for(let n=0;n<cycles;n++){
   for(const role of ['viewer','public']){
    const last=await b.page.evaluate(()=>boardSource)
    await b.page.click('#boardConfig')
    await connect(await b.get('boardprefs'),role)
    await b.page.waitForFunction(({last,role})=>typeof state!=='undefined'&&state?.plan?.tasks?.length===16&&
      boardSource===last+1&&window.publicDisplay===(role==='public')&&
      (role==='public'?state.sid==='public'&&state.plan.tasks[0].name==='项目 01':state.sid!=='public'),
      {last,role},{timeout:45000})
    assert.deepEqual(failures,[])
   }
   console.log('PASS viewer / public cycle',n+1,'no 5xx')
  }
  await p.click('[data-view=summary]')
  await p.click('#refresh')
  await p.waitForSelector('#recent td')
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','connected.png')})
  assert.deepEqual(failures,[])
  assert.deepEqual(errors,[])
 }finally{
  if(b)await b.stop()
  if(c)await c.stop()
  await p.evaluate(()=>api('service',{cmd:'stop'})).catch(()=>{})
  await manager.stop()
 }
})().catch(e=>{console.error(e.message.slice(0,500));process.exitCode=1})
