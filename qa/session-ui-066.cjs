// Synthetic, isolated data-maintenance UI exercise. No installed database is opened.
'use strict';
const assert=require('node:assert/strict');
const path=require('node:path');
const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true,args:['--no-proxy-server']});
 try{
  const page=await browser.newPage({acceptDownloads:true});
  await page.setContent('<!doctype html><html><body><section id="archive"></section></body></html>');
  await page.evaluate(()=>{
   window.I18n={language:'zh-CN'};window.platform={desktop:false,run:async()=>''};
   window.calls=[];window.sessions=[{id:'a'.repeat(32),name:'SYNTH-01 · Test',day:'2026-01-01',source:'shelf',bytes:2048}];
   window.sources=[{id:'shelf:'+'b'.repeat(32),name:'SYNTH-02 · Test',day:'2026-01-02',kind:'old',bytes:1000}];
   window.mockApi=async(path,d)=>{
    calls.push(d);if(path!=='admin')throw Error('Unexpected route');
    if(d.op==='session-list')return {ok:true,sessions,sources};
    if(d.op==='session-save'){sessions.push({id:'c'.repeat(32),name:'SYNTH-02 · Test',day:'2026-01-02',bytes:2500});return {ok:true}}
    if(d.op==='session-open')return {ok:true,readonly:true,snapshot:{rev:3,plan:{day:'2026-01-01',model:'SYNTH',place:'LAB',tasks:[{source:'01',name:'Task <synthetic>',status:4,start:600,minutes:30,teams:['A'],note:'Safe & sound'}]}}};
    if(d.op==='session-preview')return {ok:true,token:'preview-token',count:d.ids?.length||sessions.length,bytes:2048,items:[{name:'SYNTH-01'}]};
    if(d.op==='session-delete'||d.op==='session-clear'){sessions=[];return {ok:true}}
    if(d.op==='session-import'){sessions.push({id:'d'.repeat(32),name:'Imported synthetic',day:'2026-01-03',bytes:4096});return {ok:true}}
    throw Error('Unexpected op '+d.op)
   };
  });
  await page.addScriptTag({path:path.resolve(__dirname,'../app/web/session-archive.js')});
  await page.evaluate(()=>PulseSessionArchive.mount(document.getElementById('archive'),mockApi));
  await page.evaluate(()=>PulseSessionArchive.setCurrent({plans:[{kind:'live',day:'2026-01-04',model:'SYNTH',place:'LAB',count:2,rev:5}]}));
  assert.match(await page.locator('#archive').innerText(),/2026-01-04/);
  await page.locator('[data-action=save]').click();
  await page.waitForFunction(()=>sessions.length===2);
  await page.locator('[role=tab][data-action=tab-archives]').click();
  assert.equal(await page.locator('.sa-row').count(),2);
  await page.locator('[data-action=open]').first().click();
  assert.match(await page.locator('.sa-table').innerText(),/Task <synthetic>/);
  assert.equal(await page.locator('.sa-table script').count(),0);
  await page.locator('[role=tab][data-action=tab-archives]').click();
  await page.locator('[data-action=select]').first().check();
  await page.locator('[data-action=delete-selected]').click();
  assert.match(await page.locator('.sa-preview').innerText(),/人工提取/);
  await page.locator('[data-action=confirm-preview]').click();
  await page.waitForFunction(()=>sessions.length===0);
  assert.equal(await page.locator('.sa-row').count(),0);
  await page.locator('[data-action=import]').setInputFiles({name:'synthetic.sqlite',mimeType:'application/vnd.sqlite3',buffer:Buffer.concat([Buffer.from('SQLite format 3\0'),Buffer.alloc(128)])});
  await page.waitForFunction(()=>sessions.length===1);
  assert.match(await page.locator('#archive').innerText(),/Imported synthetic/);
  await page.evaluate(()=>{I18n.language='en';window.dispatchEvent(new Event('pulse-locale'))});
  assert.match(await page.locator('#archive').innerText(),/Data maintenance/);
  console.log('session-ui-066 PASS: live summary, archive, read-only detail, preview deletion, import, locale, escaped data');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
