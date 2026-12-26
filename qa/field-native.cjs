const {launch,ready,shot,errors,sleep}=require('./lab.cjs'),assert=require('node:assert/strict'),path=require('node:path'),{execFileSync}=require('node:child_process');
(async()=>{
 const d=await launch('control',process.argv[2]||'app'),p=d.page;
 try{
  await ready(p);await p.waitForSelector('#pv-track');
  await p.evaluate(()=>I18n.set('zh-CN'));
  await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16);
  await p.evaluate(()=>PulseView.set({timeMode:'auto'}));
  assert.equal(await p.locator('.axis .pv-risk').count(),2);
  assert.ok(await p.locator('.pv-risk-source').count()>=2);
  assert.ok(await p.locator('.pv-up').count()>0&&await p.locator('.pv-down').count()>0);
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-waves.png')});
  await p.click('#open');const b=await d.get('board');await ready(b);await b.waitForSelector('#pv-track');await b.evaluate(()=>I18n.set('zh-CN'));
  assert.equal(await p.locator('.axis canvas,#pv-curve-toggle,#pv-tools').count(),0);
  for(const view of [p,b]){
   await view.bringToFront();
   const widths=()=>view.evaluate(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    return [rect('.axis .namecell').width,rect('.axis .ops').width,state.rev]
   });
   assert.equal((await widths())[1],view===p?178:132);
   for(const [index,side] of ['name','ops'].entries()){
    const grip=view.locator('.axis [data-side="'+side+'"]'),before=await widths();
    const r=await grip.boundingBox(),x=r.x+r.width/2,y=r.y+r.height/2;
    await view.mouse.move(x,y);
    assert.equal(await grip.evaluate(el=>getComputedStyle(el,'::after').opacity),'1');
    await view.mouse.down();await view.mouse.move(x+(index?16:-16),y,{steps:4});await view.mouse.up();
    const after=await widths();
    assert.ok(Math.abs(before[index]-after[index]-16)<=1,JSON.stringify({before,after}));
    assert.equal(before[1-index],after[1-index]);assert.equal(before[2],after[2]);
    await grip.dblclick();assert.deepEqual(await widths(),before)
   }
   assert.equal(await view.evaluate(()=>PulseView.minute()),750)
  }
  await p.bringToFront();console.log('Native Control and Board independent handles, reset and demo clock PASS');
  await p.selectOption('#pv-horizon','fine');await p.waitForSelector('#pv-load');
  assert.equal(await b.inputValue('#pv-horizon'),'command');
  assert.ok(await p.evaluate(()=>Math.abs(document.getElementById('pv-selection').getBoundingClientRect().width/document.getElementById('pv-track').getBoundingClientRect().width-1/4)<.002));
  const timeline=await p.evaluate(()=>{
   const rect=s=>document.querySelector(s).getBoundingClientRect();
   const a=rect('#pv-track'),b=rect('.axis .lane'),c=rect('#pv-load');
   return [a.left-b.left,a.right-b.right,c.left-b.left,c.right-b.right]
  });
  assert.ok(timeline.every(n=>Math.abs(n)<1.5),JSON.stringify(timeline));
  await p.selectOption('#pv-horizon','command');await p.waitForSelector('#pv-load');
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-follow.png')});
  await p.click('#pv-settings');await p.waitForSelector('#pv-preset');
  await p.selectOption('#pv-preset','command');
  await p.fill('[data-clock=beforeMinutes]','6');await p.fill('[data-clock=afterMinutes]','3');
  await p.uncheck('[data-clock=linked]');await p.fill('[data-clock=pastMinutes]','1.5');
  await p.fill('[data-clock=future]','1.25');
  assert.deepEqual(await p.evaluate(()=>[PulseView.v.beforeMinutes,PulseView.v.afterMinutes,PulseView.v.pastMinutes,zoomMax-zoomMin]),[360,180,90,165]);
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-settings.png')});
  await p.click('#pv-done');assert.equal(await b.inputValue('#pv-horizon'),'command');
  await p.click('#pv-next');assert.equal(await p.inputValue('#pv-mode'),'manual');
  await p.dblclick('#pv-track');assert.equal(await p.inputValue('#pv-mode'),'auto');
  console.log('Native overview, independent zoom and original axis PASS');
  await p.evaluate(()=>I18n.set('en'));await p.waitForFunction(()=>document.querySelector('#fileMenu').textContent==='File');
  assert.equal(await b.evaluate(()=>I18n.language),'zh-CN');
  await p.evaluate(()=>I18n.set('zh-CN'));await p.waitForFunction(()=>document.querySelector('#fileMenu').textContent==='文件');
  const t=await p.evaluate(()=>state.plan.tasks.find(x=>x.status===1));
  await p.evaluate(id=>send('taskMeta',{id,changes:{sequenceState:'finished',warning:'Synthetic native warning',risk:{scope:'all',teams:[],reason:'Synthetic warning'}}}),t.id);
  await b.waitForFunction(id=>state.plan.tasks.find(x=>x.id===id).sequenceState==='finished',t.id);
  assert.ok(await b.locator('.pv-program-finished').count());
  await p.evaluate(()=>platform.open('settings',{tab:'presets'}));const s=await d.get('settings');await s.waitForSelector('.pv-profile-container');
  await s.fill('#comboName','Synthetic A');await s.click('#storeCombo');await s.waitForFunction(()=>document.querySelectorAll('.pv-profile-list tbody tr').length===1);
  await s.click('#pv-profile-add');await s.fill('#comboName','Synthetic B');await s.click('#storeCombo');await s.waitForFunction(()=>document.querySelectorAll('.pv-profile-list tbody tr').length===2);
  await s.locator('.pv-profile-list tbody tr').first().click();await s.locator('.pv-profile-list tbody tr').last().click({modifiers:['Control']});
  const all=s.locator('#pv-profile-all'),one=s.locator('.pv-profile-list tbody input').first();
  if(!await all.isChecked())await all.click();
  await all.click();assert.equal(await s.locator('.pv-profile-list tbody input:checked').count(),0);
  await one.click();assert.ok(await one.isChecked());assert.equal(await s.evaluate(()=>dirty),false);
  await one.click();assert.ok(!await one.isChecked());
  await s.locator('.pv-profile-list tbody tr').first().click();await s.locator('.pv-profile-list tbody tr').last().click({modifiers:['Shift']});
  assert.equal(await s.locator('.pv-profile-list tbody input:checked').count(),2);
  await shot(s,'field-native-profile');
  const snap=async key=>{if(process.env.PULSE_ARTIFACT)await s.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-'+key+'.png')})};
  const density=await s.evaluate(()=>{
   const box=id=>document.getElementById(id).getBoundingClientRect();
   return [innerWidth,innerHeight,box('comboName').top===box('preset_workspaceName').top,box('storeCombo').bottom<=innerHeight]
  });
  if(density[0]>=1050&&density[1]>=740)assert.ok(density[2]&&density[3],JSON.stringify(density));
  console.log('Native profile layout [width,height,two columns,save visible]',density);
  await snap('profiles');
  const controlBefore=await p.evaluate(()=>[PulseView.v.layout,PulseView.v.period,PulseView.v.riskWaves,PulseView.v.timeMode]);
  await s.click('[data-tab=screen]');await s.waitForSelector('#hall-save');await snap('hall');
  await s.selectOption('[data-hall=layout]','team');await s.check('[data-hall=rotate]');await s.fill('[data-hall=period]','25');
  await s.click('[data-hall-tab=order]');await s.uncheck('[data-hall=riskWaves]');
  assert.ok(await s.evaluate(()=>dirty));
  assert.equal(await b.evaluate(()=>PulseView.v.layout),'task');
  await s.click('#hall-save');await s.waitForSelector('#hall-save:disabled');
  await b.waitForFunction(()=>PulseView.v.layout==='team'&&PulseView.v.period===25&&!PulseView.v.riskWaves,null,{timeout:10000});
  assert.equal(await b.locator('.pv-moving').count(),0);
  assert.deepEqual(await p.evaluate(()=>[PulseView.v.layout,PulseView.v.period,PulseView.v.riskWaves,PulseView.v.timeMode]),controlBefore);
  await s.click('[data-hall-tab=timeline]');await snap('hall-time');
  await s.selectOption('#pv-preset','command');await s.click('[data-hall-tab=order]');await s.check('[data-hall=riskWaves]');
  await s.click('[data-hall-tab=display]');await s.selectOption('[data-hall=layout]','task');
  await s.click('#hall-save');await b.waitForFunction(()=>PulseView.v.layout==='task'&&PulseView.v.riskWaves);
  assert.equal(await s.evaluate(()=>dirty),false);
  console.log('Native profile selection, lobby apply, motion control and separate Control view PASS');
  await s.click('[data-tab=language]');await s.selectOption('#pulse-lang','en');
  await s.selectOption('#pulse-lang','zh-CN');assert.equal(await s.evaluate(()=>dirty),false);
  await s.click('[data-tab=presets]');await s.fill('#comboName','Unsaved');
  assert.equal(await s.evaluate(()=>dirty),true);
  await s.fill('#comboName','Synthetic C');await s.click('#storeCombo');await s.waitForFunction(()=>!dirty);
  await Promise.all([s.waitForEvent('close',{timeout:6000}),s.click('#back')]);
  await p.evaluate(()=>panel('inspector',true));await p.click('#pv-newtab');
  if(process.env.PULSE_ARTIFACT)await p.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','native-new-tab.png')});
  await p.fill('#pv-find','D03');await p.click('#pv-results button');
  assert.match(await p.innerText('#details'),/D03/);
  await p.click('#pv-expand');await p.waitForSelector('#inspector.pv-expanded');
  await p.click('#pv-expand');await p.waitForSelector('#inspector:not(.pv-expanded)');
  await p.click('[data-tool=blank]');await p.click('.pv-page.chosen .pv-tab-close');
  assert.equal(await p.locator('[data-tool=blank]').count(),0);
  console.log('Native time settings, tab search, expand and close PASS');
  await p.evaluate(()=>editWindow(state.plan.tasks[0]));const editor=await d.get('task');
  await editor.waitForSelector('#taskEditor');
  if(await editor.isVisible('#taskSections'))await editor.click('[data-section=program]');
  await editor.selectOption('#pv-scope','selected');await editor.check('#pv-teams input[value=B]');await editor.check('#pv-teams input[value=C]');
  if(process.env.PULSE_ARTIFACT)await editor.screenshot({path:path.join(process.env.PULSE_ARTIFACT,'evidence','installed-sequence.png')});
  await editor.evaluate(()=>{toolClean();setTimeout(()=>platform.run('close'),10)});await p.bringToFront();
  await p.click('#pv-newtab');await p.click('[data-open=ai]');
  await p.selectOption('#pv-provider','openai');assert.equal(await p.inputValue('#pv-endpoint'),'https://api.openai.com/v1/responses');
  await p.selectOption('#pv-provider','deepseek');assert.equal(await p.inputValue('#pv-endpoint'),'https://api.deepseek.com/chat/completions');
  await p.selectOption('#pv-provider','deepseek-lan');assert.equal(await p.inputValue('#pv-endpoint'),'');
  await p.selectOption('#pv-provider','');console.log('Installed warning form and provider presets PASS');
  await p.fill('#pv-question','运行中的任务');await p.click('#pv-ask');await p.waitForFunction(()=>document.querySelector('#pv-chat-history')?.innerText.includes('[本地查询]'));
  await p.click('#pv-newtab');await p.click('[data-open=ai]');await p.fill('.pv-assistant:not([hidden]) textarea','Independent draft');
  await p.click('#pv-newtab');await p.click('[data-open=summary]');await p.waitForSelector('.pv-count');
  await p.locator('[data-tool=ai]').last().click();assert.equal(await p.inputValue('.pv-assistant:not([hidden]) textarea'),'Independent draft');
  await p.locator('[data-tool=ai]').first().click();assert.match(await p.innerText('#pv-chat-history'),/本地查询/);
  console.log('Native tool switching and conversation isolation PASS');
  await p.click('#pv-newtab');await p.click('[data-open=library]');await p.waitForSelector('#pv-lib-search');
  const zip=path.join(d.dir,'synthetic-library.zip');
  execFileSync(path.resolve('app/runtime/python.exe'),['-B','-c','import json,sys,zipfile; z=zipfile.ZipFile(sys.argv[1],"w"); z.writestr("library.json",json.dumps({"format":"ait.task-library","version":1,"title":"QA","items":[{"id":"qa-1","name":"Synthetic library item","team":"QA","minutes":20}]})); z.close()',zip]);
  await p.locator('#pv-libfile').setInputFiles(zip);
  await p.waitForSelector('.pv-library-row');await p.locator('.pv-library-row input').first().check();await p.click('#pv-addlib');await p.waitForFunction(()=>state.plan.tasks.length===17);
  assert.equal(await p.evaluate(()=>state.plan.tasks.at(-1).status),5);
  await shot(p,'field-native-control');await shot(b,'field-native-board');
  assert.deepEqual(errors,[]);
  await Promise.race([b.evaluate(()=>platform.run('close')).catch(()=>{}),sleep(2000)])
 }finally{await d.stop()}
 assert.deepEqual(errors,[]);assert.equal(d.child.exitCode,0);console.log('NATIVE FIELD PASS');
})().catch(e=>{console.error(e);process.exitCode=1})
