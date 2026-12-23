const {root,launch,errors,until}=require('./lab.cjs'),assert=require('assert/strict')
;(async()=>{
 const d=await launch('manager',process.argv[2],70,{PROGRAMDATA:root})
 try{
  const p=d.page;await p.waitForFunction(()=>document.getElementById('connection').innerText.includes('等待中心服务就绪'),null,{timeout:8000})
  await p.waitForFunction(()=>document.getElementById('connection').innerText.includes('未就绪'),null,{timeout:21000})
  await p.click('[data-view=events]')
  const data=await p.innerText('#diagnose')
  assert(data.includes('0.4.2')&&data.includes('未就绪')&&!data.includes(':\\')&&!data.includes('https://'))
  assert.equal(await p.inputValue('#pinText'),'')
  console.log('server timeout, no false ready, sanitized diagnostic PASS')
  const win=()=>JSON.parse(require('child_process').execFileSync('python',['qa/windows.py',String(d.child.pid)],{windowsHide:true,encoding:'utf8'}))
  const before=win();console.log('manager',before);assert(before.some(x=>x[1]))
  await p.locator('#native [data-win=close]').click()
  await new Promise(r=>setTimeout(r,900));const after=win();console.log('hidden',after)
  assert(after.some(x=>!x[1]&&before.some(y=>y[0]===x[0]&&y[1])));assert.equal(d.child.exitCode,null)
  console.log('close to tray PASS');assert.deepEqual(errors,[])
 }finally{await d.stop()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})

