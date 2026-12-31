const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-v050-field-'));
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port','0','--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  const base=await require('./loopback-ready.cjs').ready(child);
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:930}});
  context.setDefaultTimeout(60000);
  const p=await context.newPage(),q=await context.newPage(),errors=[];
  for(const page of [p,q])page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.message)});
  await p.goto(base+'/control');await p.waitForFunction(()=>state?.plan?.tasks.length===16);await p.waitForSelector('#pv-track');console.log('control ready');
  await q.goto(base+'/board');await q.waitForFunction(()=>state?.plan?.tasks.length===16);await q.waitForSelector('#pv-track');console.log('board ready');
  const shots=path.resolve(process.env.PULSE_ARTIFACT||dir,'evidence');fs.mkdirSync(shots,{recursive:true});
  const report=[];
  async function inspect(page,name,screen=false){
   await page.waitForTimeout(190);
   const data=await page.evaluate(()=>{
    const visible=el=>!el.closest('[inert],.fold,[hidden]')&&el.getClientRects().length&&getComputedStyle(el).visibility!=='hidden';
    const cn=[],clipped=[],out=[];
    for(const el of document.body.querySelectorAll('*')){
     if(!visible(el))continue;
     for(const n of el.childNodes)if(n.nodeType===3&&/\p{Script=Han}/u.test(n.data))cn.push(n.data.trim().slice(0,200));
     for(const k of ['title','aria-label','placeholder'])if(/\p{Script=Han}/u.test(el.getAttribute(k)||''))cn.push(el.getAttribute(k).slice(0,130));
     const r=el.getBoundingClientRect(),cs=getComputedStyle(el);
     if(el.matches('button, .metric, #mainBar, #workbar, #overview, #configPage, #dialog, .pv-navigator, .pv-nav-right, .pv-nav-left, #options, #buttons, .item, .ops, #inspector, #childTitle, #boardPage, .settingsInner, .clocks, .ait-assistant-actions, .canvas')&&el.clientWidth&&
       (el.scrollWidth>el.clientWidth+3||el.scrollHeight>el.clientHeight+4)&&cs.overflow!=='auto'&&cs.textOverflow!=='ellipsis')clipped.push((el.id||el.className||el.innerText.slice(0,20))+':'+[el.clientWidth,el.scrollWidth,el.clientHeight,el.scrollHeight]);
     if(el.matches('#buttons, #mainBar, #childTitle, #workbar, #configPage, #boardPage, #workspace, #native, #chart, #dialog, #pv-ask, .pv-dialog-actions')&&(r.left < -2||r.right>innerWidth+2||r.bottom>innerHeight+2))out.push(el.id||el.className);
    }
    return {cn:[...new Set(cn)],clipped:[...new Set(clipped)].slice(0,9),out};
   });
   if(screen)await page.screenshot({path:path.join(shots,name+'.png')});
   report.push({name,...data});if(data.cn.length||data.out.length||data.clipped.length)console.log(name,JSON.stringify(data).slice(0,650));
  }
  for(const pg of [p,q]){
   await pg.bringToFront();await pg.evaluate(()=>I18n.set('zh-CN'));await pg.waitForTimeout(370);
   const role=pg===p?'control':'board';
   await pg.screenshot({path:path.join(shots,role+'-zh.png')});
   await pg.evaluate(()=>PulseView.set({timeMode:'auto'})); // Both synthetic warnings are in the full plan.
   for(const layout of ['team','group','task']){
    await pg.evaluate(layout=>PulseView.set({layout}),layout);await pg.waitForTimeout(180);
    const n=await pg.evaluate(()=>[...document.querySelectorAll('.gridrow:not(.axis):not(.pv-navigator) .lane')].map(el=>[!!el.querySelector('.pv-risk-all'),!!el.querySelector('.pv-risk-selected')]));
    assert.ok(n.length>1&&n.every(row=>row[0])&&n.some(row=>row[1])&&n.some(row=>!row[1]),JSON.stringify({role,layout,n}));
   }
   await pg.evaluate(()=>I18n.set('en'));
   for(const [width,height] of [[1600,930],[1280,720],[960,600],[800,510]]){
    await pg.setViewportSize({width,height});await pg.waitForTimeout(230);await inspect(pg,role+'-en-'+width,true)
   }
   await pg.setViewportSize({width:1480,height:880});
  }
  for(const pg of [p,q]){
   await pg.bringToFront();await pg.setViewportSize({width:1280,height:720});
   for(const scale of [70,125,150,100]){
    await pg.evaluate(uiScale=>PulseView.set({uiScale}),scale);await pg.waitForTimeout(220);
    const r=await pg.evaluate(()=>{
     const rect=selector=>document.querySelector(selector).getBoundingClientRect();
     const axis=rect('.axis .lane'),track=rect('#pv-track');
     return [Math.abs(axis.left-track.left),Math.abs(axis.width-track.width),rect('body').bottom-innerHeight,rect('body').right-innerWidth,document.querySelector('#workbar').scrollWidth-document.querySelector('#workbar').clientWidth];
    });
    assert.ok(r.every(n=>n<3),JSON.stringify({scale,r}));
    await inspect(pg,(pg===p?'control':'board')+'-scale-'+scale,scale===150)
   }
   await pg.setViewportSize({width:1480,height:880});
  }
  // Bringing the background control back after a viewport change can
  // defer the compact layout and CSS transitions until the next frame.
  await p.bringToFront();
  await p.waitForFunction(()=>!document.hidden&&innerWidth===1480&&!PulseView.compact()&&window.panelsReady);
  await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true)))));
  const beforeRail=Date.now();
  await p.evaluate(()=>panel('rail',true));
  await p.waitForFunction(()=>document.querySelector('#rail').clientWidth>=210&&document.querySelector('#newDay').clientWidth>150);
  console.log('Expanded rail verified in',Date.now()-beforeRail,'ms');
  await inspect(p,'navigation-expanded',true);
  await p.evaluate(()=>panel('rail',false));await p.click('#pv-settings');await inspect(p,'display-en',true);await p.click('#pv-done');
  await p.evaluate(()=>panel('inspector',true));await p.click('#pv-newtab');await inspect(p,'new-tab-en',true);await p.click('[data-open=ai]');await p.fill('#pv-question','risk');await p.click('#pv-ask');
  await p.waitForFunction(()=>document.querySelector('#pv-chat-history')?.innerText.includes('Local query'));await inspect(p,'assistant-en',true);
  await p.click('#pv-newtab');await p.click('[data-open=ai]');await p.fill('.pv-assistant:not([hidden]) textarea','status');
  await p.locator('[data-tool=ai]').first().click();assert.ok((await p.innerText('#pv-chat-history')).includes('Local query'));
  const id=await p.evaluate(()=>state.plan.tasks[0].id);
  const editor=await context.newPage();await editor.setViewportSize({width:1090,height:790});
  await editor.goto(base+'/task#'+encodeURIComponent(JSON.stringify({id})));await editor.waitForSelector('#taskEditor');
  await editor.evaluate(()=>I18n.set('en'));await editor.selectOption('#pv-scope','selected');
  await inspect(editor,'warnings-en',true);await editor.close();
  await p.fill('#search','Blackout calibration');await p.waitForFunction(()=>document.querySelectorAll('#chart [data-id]').length===1);
  await p.fill('#search','');
  await p.evaluate(()=>{const input=document.createElement('p');input.setAttribute('data-user-content','');input.id='preserved';input.textContent='设置 测试 任务 关闭';document.body.append(input)});
  assert.equal(await p.innerText('#preserved'),'设置 测试 任务 关闭');await p.evaluate(()=>document.querySelector('#preserved').remove());
  for(const [kind,options] of [['settings',{tab:'appearance'}],['task',{}],['plan',{}],['importer',{}],['exporter',{}],['audit',{}],['guide',{}],['position',{id}],['detail',{id}],['period',{ids:[id]}]]){
   const tool=await context.newPage();tool.on('pageerror',e=>errors.push(kind+' '+e.message));await tool.setViewportSize({width:kind==='settings'?760:565,height:468});
   await tool.goto(base+'/'+kind+'#'+encodeURIComponent(JSON.stringify(options)));await tool.waitForTimeout(300);
   if(kind==='settings'){
    for(const k of ['appearance','plan','clock','connect','screen','presets','removed','data','language','interfaces']){
     await tool.click('[data-tab='+k+']');await tool.waitForSelector('[data-tab='+k+'].selected');await inspect(tool,'settings-'+k,['screen','presets','appearance','language'].includes(k));
    }
   }else{await inspect(tool,kind+'-en',true)}
   await tool.close()
  }
  fs.writeFileSync(path.join(shots,'layout.json'),JSON.stringify(report,null,2));
  const failed=report.filter(r=>r.cn.length||r.clipped.length||r.out.length);
  assert.deepEqual(failed,[]);
  assert.deepEqual(errors,[]);console.log('LOCALE LAYOUT SCANNED',report.length,'Chinese residuals',report.reduce((sum,r)=>sum+r.cn.length,0));
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
