const {launch,ready,shot,errors,sleep}=require('./lab.cjs'),assert=require('node:assert/strict'),path=require('node:path'),{execFileSync}=require('node:child_process');
(async()=>{
 const d=await launch('control',process.argv[2]||'app'),p=d.page;
 try{
  await ready(p);await p.waitForSelector('#pv-curve');
  await p.evaluate(()=>I18n.set('zh-CN'));
  await p.click('#firstDemo');await p.waitForFunction(()=>state.plan.tasks.length===16);
  assert.equal(await p.locator('.axis .pv-risk').count(),2);
  await p.click('#open');const b=await d.get('board');await ready(b);await b.waitForSelector('#pv-curve');await b.evaluate(()=>I18n.set('zh-CN'));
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
  await s.click('[data-tab=language]');await s.selectOption('#pulse-lang','en');
  await s.selectOption('#pulse-lang','zh-CN');assert.equal(await s.evaluate(()=>dirty),false);
  await s.click('[data-tab=presets]');await s.fill('#comboName','Unsaved');
  assert.equal(await s.evaluate(()=>dirty),true);
  await s.fill('#comboName','Synthetic C');await s.click('#storeCombo');await s.waitForFunction(()=>!dirty);
  await Promise.all([s.waitForEvent('close',{timeout:6000}),s.click('#back')]);
  await p.evaluate(()=>panel('inspector',true));await p.click('#pv-newtab');await p.click('[data-open-tab=ai]');await p.fill('#pv-question','运行中的任务');await p.click('#pv-ask');await p.waitForFunction(()=>document.querySelector('#pv-chat-history')?.innerText.includes('[本地查询]'));
  await p.click('#pv-newtab');await p.click('[data-open-tab=library]');await p.waitForSelector('#pv-lib-search');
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
