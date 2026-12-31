const {chromium}=require(process.env.PULSE_PLAYWRIGHT)
const assert=require('node:assert/strict'), path=require('node:path')
const [origin,lead,viewer]=JSON.parse(process.env.PULSE_BROWSER_QA)
delete process.env.PULSE_BROWSER_QA
;(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,timeout:100000,args:['--no-proxy-server']})
 try{
  const ctx=await browser.newContext({ignoreHTTPSErrors:true,locale:'zh-CN',colorScheme:'dark',viewport:{width:1500,height:900}})
  // Optional diagnostic path for hosts where Edge cannot connect to loopback.
  // Route unmodified requests through Playwright's HTTP stack to the same live
  // synthetic HTTPS server, without mocks or browser profile changes.
  if(process.env.PULSE_QA_HTTP_RELAY==='1'){
   console.log('Using Playwright HTTPS transport for this run')
   await ctx.route(origin+'/**',async route=>{
    try{
     const res=await route.fetch({timeout:40000,maxRedirects:0})
     await route.fulfill({response:res})
    }catch(e){await route.abort().catch(()=>{})}
   })
  }
  const errors=[]
  ctx.on('page',p=>{
   p.setDefaultTimeout(60000)
   p.on('pageerror',e=>{errors.push(e.message);console.log('UI error',e.message.slice(0,150))})
   p.on('response',r=>{if(r.status()>=400)console.log('HTTP',r.status(),new URL(r.url()).pathname)})
  })
  const shot=async(p,n)=>{if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence',n+'.png')})}
  async function visit(route,code){
   console.log('Checking',route)
   const p=await ctx.newPage()
   await p.goto(origin+route,{waitUntil:'domcontentloaded'})
   if(code){
    await p.fill('#code',code)
    await p.click('form button')
   }
   await p.waitForSelector('#chart .namecell')
   await shot(p,'web-'+route.slice(1))
   return p
  }
  const control=await visit('/control',lead)
  assert.ok(await control.evaluate(()=>{
    const first=document.querySelector('#sourcePicker').getBoundingClientRect(),last=document.querySelector('#webSession').getBoundingClientRect()
    return first.right<=last.left&&last.right<=innerWidth
  }))
  const board=await visit('/board',viewer)
  const guest=await visit('/hall')
  assert.equal(await guest.evaluate(()=>state.plan.tasks.length),17)
  assert.equal(await guest.evaluate(()=>JSON.stringify(state).includes('Synthetic private')),false)
  const [edit]=await Promise.all([control.waitForEvent('popup'),control.click('#add')])
  await edit.fill('#taskName','Web synthetic addition')
  await edit.fill('#shortName','Public test')
  await edit.click('#ok')
  await board.waitForFunction(()=>state.plan.tasks.length===18)
  await guest.waitForFunction(()=>state.plan.tasks.length===18)
  const [display]=await Promise.all([control.waitForEvent('popup'),control.click('#open')])
  await display.waitForSelector('#chart .namecell')
  assert.equal(await display.evaluate(()=>platform.web),'display')
  assert.equal(await board.evaluate(()=>platform.web),'board')
  assert.equal(await control.evaluate(()=>platform.web),'control')
  console.log('PASS Edge Web control editor, authorized board, projection, live updates, built-in board')
  assert.deepEqual(errors,[])
 }finally{await browser.close()}
})().catch(e=>{console.error(e.message.slice(0,600));process.exitCode=1})
