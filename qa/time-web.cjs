const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core')
const {spawn}=require('node:child_process'),fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
 const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-site-')),errors=[];
 const server=spawn(process.env.PULSE_PYTHON||'python',['-u','-B','app/server.py','--no-open','--data',tmp,'--port','0','--demo'],{windowsHide:true})
 let browser
 try{
 server.stderr.on('data',d=>console.log(String(d).slice(0,300)));
 const origin=await new Promise((resolve,reject)=>{server.on('exit',()=>reject(Error('Stopped')));server.stdout.on('data',d=>{let match=String(d).match(/127\.0\.0\.1:\d+/);if(match)resolve('http://'+match[0])})});
 browser=await chromium.launch({executablePath:process.env.PULSE_EDGE||'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true});
 const ctx=await browser.newContext({viewport:{width:1260,height:810}});
 ctx.on('page',page=>page.on('pageerror',e=>errors.push(e.stack.slice(0,400))))
 const p=await ctx.newPage(),b=await ctx.newPage()
 await p.goto(origin+'/control'); await b.goto(origin+'/board');await p.waitForFunction(()=>!!state&&!!PulseTime.now(),null,{timeout:15000})
 await b.waitForFunction(()=>!!state&&!!PulseTime.now(),null,{timeout:15000});
 console.log('times',await p.locator('#siteSeconds').innerText(),await b.locator('#siteSeconds').innerText())
 const checks=await p.evaluate(async()=>{
 let t=Date.parse('2026-01-01T00:00:05Z')
 let [a,b,c]=[PulseTime.seconds(t,'unix'),PulseTime.seconds(t,'day'),PulseTime.seconds(t,'mission','2026-01-01T00:00:02')];
 const raw=await api('/api/time')
 return [a,b,c,raw.mode,raw.config.basis,PulseTime.seconds(t-6000,'day')]
 })
 assert.deepEqual(checks,[1767225605,5,3,'host','unix',86399])
 assert.equal((await b.evaluate(()=>api('/api/time'))).config,undefined)
 const s=await ctx.newPage();await s.goto(origin+'/settings#'+encodeURIComponent(JSON.stringify({tab:'siteTime'})))
 await s.waitForSelector('.timeConfig form',{timeout:12000})
 await s.selectOption('select[name=basis]','day');await s.click('.timeConfig button[type=submit]')
 await s.waitForFunction(()=>document.querySelector('.timeButtons span')?.textContent==='已应用')
 assert.equal(await s.locator('.timeStatus').innerText(),'当前使用 跟随主机')
 await s.selectOption('select[name=mode]','sync');assert.equal(await s.locator('.timeButtons span').innerText(),'尚未保存')
 console.log('settings',await s.locator('.timeConfig').innerText())
 await b.waitForFunction(()=>document.querySelector('#utcLabel').innerText.includes('日内'),null,{timeout:13000})
 await p.evaluate(()=>I18n.set('en'));await p.waitForFunction(()=>document.querySelector('#utcLabel').innerText.includes('day'),null,{timeout:6000});
 await s.evaluate(()=>I18n.set('en'));await s.reload();await s.waitForSelector('.timeConfig form',{timeout:8000});
 console.log('english',await s.locator('.timeConfig').innerText())
 assert.match(await s.locator('.timeConfig').innerText(),/Save & apply/)
 for (const page of [p,b]){await page.setViewportSize({width:1024,height:700});await page.waitForTimeout(350);assert.ok(await page.locator('#siteSeconds').evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1))}
 assert.deepEqual(errors,[]);console.log('PASS site time UTC rollover, local settings, board privacy, bilingual and compact UI')
 }finally{console.log(errors);server.kill();await browser?.close()}
})().catch(e=>{console.error(e.stack);process.exitCode=1})
