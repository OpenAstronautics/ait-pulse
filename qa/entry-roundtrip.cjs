// Calendar and time-zone round trip through the actual task and batch dialogs.
// The server and every plan in this test live in a temporary synthetic workspace.
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const assert=require('node:assert/strict');

const data=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-entry-'));
const python=process.env.PULSE_PYTHON||'python';
const worker=spawn(python,['-u','-B','app/server.py','--no-open','--data',data,'--port','0','--demo'],{windowsHide:true});
let browser;
const errors=[];
const serverOutput=[];
worker.stderr.on('data',raw=>serverOutput.push(String(raw).slice(0,250)));
const nextDay=(day,delta)=>new Date(Date.parse(day+'T00:00:00Z')+delta*86400000).toISOString().slice(0,10);
const taskName='Synthetic zone round trip';
const secondName='Synthetic serial follower';
const rejectedName='Synthetic out-of-range entry';

async function openEditor(context,base,kind,options){
 const page=await context.newPage();
 page.on('pageerror',e=>errors.push(kind+' '+e.message));
 await page.goto(base+'/'+kind+'#'+encodeURIComponent(JSON.stringify(options)));
 await page.waitForSelector('#entryMode',{timeout:15000});
 await page.waitForSelector('#entryDate');
 return page
}
async function closeIfOpen(page){if(!page.isClosed())await page.close()}
async function chooseTime(page,mode,date,id,clock){
 await page.selectOption('#entryMode',mode);
 await page.selectOption('#entryDate',date);
 await page.locator('#'+id).fill(clock)
}
async function save(page){
 await page.locator('#ok').click();

}
async function waitFor(main,name,check=()=>true){
 await main.waitForFunction(([label,expected])=>{
  const item=state?.plan?.tasks.find(t=>t.name===label);
  return item&&Object.entries(expected).every(([key,value])=>item[key]===value)
 },[name,check],{timeout:12000});
 return main.evaluate(label=>state.plan.tasks.find(t=>t.name===label),name)
}

(async()=>{
 const base=await require('./loopback-ready.cjs').ready(worker);
 browser=await chromium.launch({channel:'msedge',headless:true});
 const context=await browser.newContext({timezoneId:'Asia/Kolkata',locale:'en-US',viewport:{width:1280,height:800}});
 const main=await context.newPage();
 main.on('pageerror',e=>errors.push('control '+e.message));
 await main.goto(base+'/control',{waitUntil:'domcontentloaded',timeout:90000});
 await main.waitForFunction(()=>state?.plan?.tasks.length===16);
 const day=await main.evaluate(()=>state.plan.day);
 assert.match(day,/^\d{4}-\d\d-\d\d$/);
 assert.equal(await main.evaluate(()=>PulseTime.zoneLabel(Date.now())),'UTC+05:30');

 // UTC 01:15 and plan-day UTC+08 09:15 describe the same instant.
 const added=await openEditor(context,base,'task',{});
 await added.locator('#taskName').fill(taskName);
 await chooseTime(added,'utc',day,'start','01:15');
 await added.locator('#minutes').fill('45');
 assert.equal(await added.locator('#end').inputValue(),'02:00');
 await save(added);
 const first=await waitFor(main,taskName,{start:555,minutes:45});
 await closeIfOpen(added);

 const reopened=await openEditor(context,base,'task',{id:first.id});
 assert.equal(await reopened.locator('#entryMode').inputValue(),'zone');
 assert.equal(await reopened.locator('#start').inputValue(),'06:45');
 await reopened.selectOption('#entryMode','utc');
 assert.equal(await reopened.locator('#start').inputValue(),'01:15');
 await reopened.selectOption('#entryMode','zone');
 assert.equal(await reopened.locator('#start').inputValue(),'06:45');
 await reopened.locator('#shortName').fill('Round trip kept the instant');
 await save(reopened);
 await main.waitForFunction(id=>state.plan.tasks.find(t=>t.id===id)?.short==='Round trip kept the instant',first.id);
 assert.equal((await main.evaluate(id=>state.plan.tasks.find(t=>t.id===id).start,first.id)),555);
 await closeIfOpen(reopened);

 // A blank start remains an unscheduled task after saving and reopening.
 const unscheduled=await openEditor(context,base,'task',{id:first.id});
 await unscheduled.locator('#start').fill('');
 await save(unscheduled);
 await main.waitForFunction(id=>state.plan.tasks.find(t=>t.id===id)?.start===null,first.id);
 await closeIfOpen(unscheduled);
 const blank=await openEditor(context,base,'task',{id:first.id});
 assert.equal(await blank.locator('#start').inputValue(),'');
 await closeIfOpen(blank);

 // UTC 23:55 on the preceding date is plan-day 07:55 at UTC+08.
 const preceding=await openEditor(context,base,'task',{});
 await preceding.locator('#taskName').fill('Synthetic previous UTC date');
 await chooseTime(preceding,'utc',nextDay(day,-1),'start','23:55');
 await preceding.locator('#minutes').fill('20');
 await save(preceding);
 const previous=await waitFor(main,'Synthetic previous UTC date',{start:475,minutes:20});
 await closeIfOpen(preceding);
 assert.ok(previous.id);

 // A UTC instant outside the one-day plan cannot create a silent overflow row.
 const invalid=await openEditor(context,base,'task',{});
 await invalid.locator('#taskName').fill(rejectedName);
 await chooseTime(invalid,'utc',nextDay(day,-1),'start','14:00');
 await invalid.locator('#minutes').fill('15');
 await save(invalid);
 await invalid.waitForFunction(()=>document.getElementById('err')?.textContent.includes('Outside the plan day'));
 assert.equal(await main.evaluate(label=>state.plan.tasks.some(t=>t.name===label),rejectedName),false);
 await closeIfOpen(invalid);

 const following=await openEditor(context,base,'task',{});
 await following.locator('#taskName').fill(secondName);
 await following.locator('#start').fill('');
 await following.locator('#minutes').fill('20');
 await save(following);
 const second=await waitFor(main,secondName,{start:null,minutes:20});
 await closeIfOpen(following);

 // Batch period uses the same UTC entry mapping as the single-task dialog.
 const batch=await openEditor(context,base,'period',{ids:[first.id,second.id]});
 await chooseTime(batch,'utc',day,'base','01:15');
 await batch.selectOption('#how','serial');
 await save(batch);
 await main.waitForFunction(ids=>{
  const [a,b]=ids.map(id=>state.plan.tasks.find(t=>t.id===id));
  return a?.start===555&&b?.start===600
 },[first.id,second.id],{timeout:12000});
 await closeIfOpen(batch);

 // Opening the new schedule in the selected half-hour zone never shifts it.
 const check=await openEditor(context,base,'task',{id:second.id});
 assert.equal(await check.locator('#start').inputValue(),'07:30');
 await check.selectOption('#entryMode','utc');
 assert.equal(await check.locator('#start').inputValue(),'02:00');
 await closeIfOpen(check);
 assert.deepEqual(errors,[]);
 console.log('PASS 0.7.2 task create/edit, UTC date mapping, clear to pending, boundary, batch period and half-hour-zone round trip')
})().catch(e=>{console.error(e);if(serverOutput.length)console.error('server',serverOutput);process.exitCode=1}).finally(async()=>{
 worker.kill();
 await browser?.close()
});
