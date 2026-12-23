const {errors,sleep,launch,shot,settled,sync,until,ready}=require('./lab.cjs'),assert=require('assert/strict'),path=require('path');
const folder=process.argv[2]||'app';
(async()=>{
 let desk=await launch('control',folder),p=desk.page,q;
 p.setDefaultTimeout(7500);
 const row=n=>'.gridrow[data-row="'+(n-1)+'"]',click=s=>p.locator(s).first().click();
 async function pair(){await click('#open');q=await desk.get('board');await ready(q);await sync(p,q)}
 async function action(f){let rev=await p.evaluate(()=>state.rev);await f();await p.waitForFunction(n=>state.rev>n,rev);return await sync(p,q)}
 try{
 await ready(p);await shot(p,'startup');await pair();await action(()=>click('#firstDemo'));await sleep(600);
 console.log('live',await p.evaluate(()=>[state.rev,state.plan.tasks.length,innerWidth,innerHeight,document.body.innerText.slice(-110)]));
 await shot(p,'control');await shot(q,'hall');
 for(const i of [4,6,8])await click(row(i)+' .pick');
 assert.equal(await p.evaluate(()=>selection.size),3);await shot(p,'selection');
 let before=await p.evaluate(()=>selectedTasks().map(r=>r.start));
 const r=await p.locator(row(6)+' .bar').boundingBox();let x=r.x+r.width/2,y=r.y+r.height/2;
 await action(async()=>{await p.mouse.move(x,y);await p.mouse.down();await p.mouse.move(x+34,y,{steps:9});await p.mouse.up()});
 let after=await p.evaluate(()=>selectedTasks().map(r=>r.start));assert.notEqual(after[0],before[0]);assert.equal(new Set(after.map((x,i)=>x-before[i])).size,1);
 await action(()=>click('#align'));assert.equal(await p.evaluate(()=>new Set(selectedTasks().map(t=>t.start)).size),1);
 await action(()=>click('#undo'));assert.deepEqual(await p.evaluate(()=>selectedTasks().map(t=>t.start)),after);
 await action(()=>click('#redo'));
 await action(async()=>{await click('#setStatus');await click('#dropdown button:nth-child(5)')});
 assert.equal(await q.evaluate(()=>[4,6,8].every(i=>state.plan.tasks[i-1].status===4)),true);
 await action(()=>p.selectOption(row(6)+' select','3'));assert.deepEqual(await q.evaluate(()=>[4,6,8].map(i=>state.plan.tasks[i-1].status)),[4,3,4]);
 await p.locator(row(6)+' .namecell').click({button:'right'});assert.match(await p.innerText('#dropdown'),/3 项/);await shot(p,'context');await p.keyboard.press('Escape');
 await action(()=>p.selectOption('#sortMode','running'));assert.equal(await p.evaluate(()=>selection.size),3);
 await action(()=>p.selectOption('#sortMode','manual'));await click('#selectedCount');
 console.log('multi shift + align + batch + direct + undo/redo + sort PASS');
 await click('#appName');let settings=await desk.get('settings');await settings.waitForSelector('#imodel');await shot(settings,'settings');
 await settings.fill('#imodel','演练型号 C');await settings.fill('#iplace','场区 A');await action(()=>settings.click('#ok'));
 await until(()=>settings.isClosed());assert.match(await q.innerText('#title'),/演练型号 C/);
 await click('#clockEdit');settings=await desk.get('settings');await settings.waitForSelector('#deviceVal');await settings.fill('#deviceVal','07:08:09');
 await action(()=>settings.click('[data-clock=device][data-do=set]'));assert.equal(await q.innerText('#device'),'07:08:09');
 await settings.fill('#elapsedVal','74:00:01');await action(()=>settings.click('[data-clock=elapsed][data-do=set]'));assert.match(await q.innerText('#elapsed'),/74:00:01/);
 await settings.click('[data-tab=appearance]');await settings.locator('input[name=controlTheme][value=light]').evaluate(el=>el.click());await settings.locator('input[name=boardTheme][value=dark]').evaluate(el=>el.click());await settings.click('#apply');await q.waitForFunction(()=>document.documentElement.dataset.skin==='dark');
 assert.equal(await q.getAttribute('html','data-theme'),'dark');await settings.locator('#childTitle [data-win=close]').click();await until(()=>settings.isClosed());
 console.log('real tool window settings + clocks + themes PASS');
 await click('#add');let add=await desk.get('task');await add.fill('#taskName','临时加项 · 记录确认');await action(()=>add.click('#ok'));await until(()=>add.isClosed());assert.equal(await q.evaluate(()=>state.plan.tasks.length),18);
 await click('#popDetail');let detail=await desk.get('detail');await detail.waitForSelector('#following');await detail.click('#cancel');
 const old=await p.evaluate(()=>state.sid),active=await q.evaluate(()=>state.rev);
 await p.keyboard.press('Control+o');let imp=await desk.get('importer');await imp.setInputFiles('#file',path.resolve('qa/valid.xlsx'));await imp.waitForSelector('#importModel');await imp.fill('#importModel','演练型号 B');await imp.fill('#importPlace','联试 B 区');await shot(imp,'import');await imp.click('#ok');
 await p.waitForFunction(()=>state.kind==='draft');assert.equal(await q.evaluate(()=>state.rev),active);await shot(p,'draft');
 await click('#publish');await p.waitForFunction(()=>state.kind==='live'&&state.plan.model==='演练型号 B');await sync(p,q);assert.equal(await q.evaluate(()=>state.plan.model),'演练型号 B');
 await click('[data-day="'+old+'"]');await p.waitForFunction(()=>state.kind==='old');await shot(p,'history');assert.equal(await q.evaluate(()=>state.plan.model),'演练型号 B');await click('#backLive');await p.waitForFunction(()=>state.kind==='live');
 console.log('import, draft isolation, publish, history isolation PASS');
 await desk.stop();desk=await launch('control',folder);p=desk.page;await ready(p);await pair();assert.equal(await p.evaluate(()=>state.plan.model),'演练型号 B');assert.equal(await p.evaluate(()=>state.days.length),2);
 console.log('restart + hall PASS');await shot(p,'restored');
 }catch(e){console.error(e.stack);console.log('state',await p.evaluate(()=>document.body.innerText.slice(-500)).catch(()=>''));await shot(p,'failed').catch(()=>{});for(const w of desk.context.pages()){console.log(w.url().split('/').pop(),await w.evaluate(()=>document.body.innerText.slice(-100)).catch(()=>''))}process.exitCode=1}
 finally{await desk.stop();assert.deepEqual(errors,[])}
 if(!process.exitCode)console.log('PASS native')
})().catch(e=>{console.error(e);process.exitCode=1})
