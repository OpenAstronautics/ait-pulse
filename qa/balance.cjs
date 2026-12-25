const {chromium}=require(process.env.PULSE_PLAYWRIGHT||'playwright-core');
const {spawn}=require('child_process'),assert=require('assert/strict'),fs=require('fs'),os=require('os'),path=require('path'),net=require('net');
(async()=>{
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'pulse-workspace-'));
 const listener=net.createServer();await new Promise(r=>listener.listen(0,'127.0.0.1',r));const port=listener.address().port;await new Promise(r=>listener.close(r));
 const base='http://127.0.0.1:'+port;
 const child=spawn(path.resolve('app/runtime/python.exe'),['-B','-X','utf8','server.py','--data',dir,'--port',String(port),'--demo','--no-open'],{cwd:path.resolve('app'),windowsHide:true});
 child.stderr.on('data',x=>console.error(x.toString()));
 let browser;try{
  for(let i=0;i<100;i++){try{if((await fetch(base+'/health')).ok)break}catch{}await new Promise(r=>setTimeout(r,150))}
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext({locale:'zh-CN',viewport:{width:1600,height:930}});
  const p=await context.newPage(),q=await context.newPage(),errors=[];
  for(const page of [p,q])page.on('pageerror',e=>{errors.push(e.message);console.log('PAGE ERROR',e.stack)});
  for(const pg of [p,q]){
   pg.setDefaultTimeout(60000);
   pg.on('requestfailed',r=>{if(r.failure()?.errorText!=='net::ERR_ABORTED')console.log('Request failed',new URL(r.url()).pathname,r.failure()?.errorText)});
  }
  await p.goto(base+'/control');await p.waitForFunction(()=>state?.plan?.tasks.length===16);await p.waitForSelector('#pv-track');console.log('control ready');
  await q.goto(base+'/board');await q.waitForFunction(()=>state?.plan?.tasks.length===16);await q.waitForSelector('#pv-track');console.log('board ready');
  const shots=path.resolve(process.env.PULSE_ARTIFACT||dir,'evidence');fs.mkdirSync(shots,{recursive:true});


  const proof=await q.evaluate(()=>{
   let cases=0;
   for(let n=0;n<=120;n++)for(let cap=1;cap<=40;cap++)for(const active of new Set([0,1,2,cap-1,cap,cap+1,n])){
    // Put running tasks at the end, including a nonrunning pin at the head.
    const rows=Array.from({length:n},(_,i)=>({id:i,status:i>=n-active?1:0}));
    const part=boardPages(rows,cap,true),k=n>cap&&active<cap?active:0;
    const seen=new Set(),sizes=[];
    if(part.pinned!==k||part.count!==Math.max(1,Math.ceil((n-k)/(cap-k))))throw Error('capacity');
    for(let i=0;i<part.count;i++){
     const items=part.at(i);
     if(items.length>cap||items.slice(0,k).some(x=>x.status!==1))throw Error('pin');
     sizes.push(items.length);
     for(const row of items.slice(k)){
      if(part.locate(row)!==i||seen.has(row))throw Error('duplicate or focus');
      seen.add(row)
     }
    }
    if(seen.size!==n-k||Math.max(...sizes)-Math.min(...sizes)>1||Math.max(...sizes)!==part.largest)throw Error('balance');
    cases++
   }
   return cases
  });
  console.log('Balanced partitions, exact page lookup, pin overflow, empty sets PASS',proof);
  const grid=()=>{const r=s=>document.querySelector(s).getBoundingClientRect(),lane=r('.axis .lane'),nav=r('#pv-track');
    return {name:r('.axis .namecell').width,ops:r('.axis .ops').width,x:lane.x,right:lane.right,y:lane.y+lane.height/2,
     error:Math.max(Math.abs(lane.x-nav.x),Math.abs(lane.right-nav.right)),rev:state.rev}};
  for(const pg of [p,q]){
   await pg.bringToFront();
   await pg.evaluate(()=>{I18n.set('zh-CN');PulseView.set({rotate:false,name:null,ops:null,timeMode:'auto',layout:'task'})});
   for(const layout of ['task','team','group']){
    await pg.evaluate(layout=>PulseView.set({layout}),layout);
    for(const side of ['name','ops']){
     const before=await pg.evaluate(grid),x=side==='name'?before.x:before.right,y=before.y,other=side==='name'?'ops':'name';
     assert.ok(before.error<1.5);assert.equal(before.ops,pg===p?178:132);
     await pg.mouse.move(x,y);
     const hit=await pg.evaluate(({x,y})=>{const h=document.elementFromPoint(x,y);return [h.dataset.side,getComputedStyle(h).cursor,getComputedStyle(h,'::after').opacity]}, {x,y});
     assert.deepEqual(hit,[side,'ew-resize','1']);
     if(layout==='task'&&pg===q)await pg.screenshot({path:path.join(shots,'board-hover-'+side+'.png')});
     await pg.mouse.down();await pg.mouse.move(x+(side==='name'?36:-36),y,{steps:6});await pg.mouse.up();
     const after=await pg.evaluate(grid);
     assert.ok(Math.abs(after[side]-before[side]-36)<1.6&&Math.abs(after[other]-before[other])<1.5&&after.error<1.5&&after.rev===before.rev,JSON.stringify({before,after,side}));
     await pg.mouse.dblclick(side==='name'?after.x:after.right,after.y);
     assert.equal((await pg.evaluate(grid))[side],before[side])
    }
   }
   console.log('Both physical edges hover, pointer drag, independent widths, reset PASS',pg===p?'control':'board');
   await pg.evaluate(()=>PulseView.set({layout:'task',timeMode:'manual',start:630,end:810,frozenLo:300,frozenHi:1020}));
   const verify=await pg.evaluate(()=>{
    const row=state.plan.tasks[6],b=document.querySelector('[data-pv-id="'+row.id+'"]'),bar=b.getBoundingClientRect(),line=document.querySelector('.axis .now').getBoundingClientRect();
    return [Math.round(Math.abs(bar.right-line.left)),b.querySelector('b').textContent,document.querySelector('[data-pv-stamp="'+row.id+'"]').textContent,times(row),PulseView.minute(),$('demoMark').textContent]
   });
   assert.ok(verify[0]<3&&verify[1]==='11:25–12:30'&&verify[2]===verify[1]&&verify[3]==='11:25–12:15'&&verify[4]===750&&verify[5].includes('12:30'),JSON.stringify(verify));
   await pg.screenshot({path:path.join(shots,pg===p?'control-overtime.png':'board-overtime.png')});
  }
  await q.bringToFront();
  const result=await q.evaluate(()=>{
   PulseView.set({timeMode:'auto',layout:'task',sort:'running',row:null,rotate:false});
   const area=$('chart'),height=boardSpace(area).available;
   PulseView.set({row:Math.floor(height/8)});
   const all=[];
   for(page=0;page<pages;page++){
    chart();
    const nodes=[...area.querySelectorAll(':scope > .gridrow')];
    all.push([nodes.length,nodes.at(-1).getBoundingClientRect().bottom<=area.getBoundingClientRect().bottom+1,nodes[0].offsetHeight])
   }
   page=0;chart();return all
  });
  assert.deepEqual(result.map(x=>x[0]),[7,7,6]);assert.ok(result.every(x=>x[1]&&x[2]===result[0][2]),JSON.stringify(result));
  console.log('16 tasks, 2 running, capacity 8 PASS',result);
  for(const [width,height,font,dense,lang] of [[1440,852,100,false,'zh-CN'],[1920,1080,100,true,'en'],[1280,720,150,false,'zh-CN'],[960,600,100,false,'en'],[800,510,100,true,'zh-CN']]){
   await q.setViewportSize({width,height});await q.evaluate(({font,dense,lang})=>{I18n.set(lang);PulseView.set({row:null,font,dense})},{font,dense,lang});await q.waitForTimeout(280);
   const stat=await q.evaluate(()=>{
    const area=$('chart'),space=boardSpace(area),ops=area.querySelector('.axis .ops');
    const overflow=[...area.querySelectorAll('.ops .stamp,.ops .pill,.axis .ops')].filter(n=>n.scrollWidth>n.clientWidth+1||n.scrollHeight>n.clientHeight+1).map(n=>[n.innerText,n.scrollWidth,n.clientWidth,n.scrollHeight,n.clientHeight]);
    return [space.capacity,area.querySelectorAll(':scope > .gridrow').length,area.scrollHeight-area.clientHeight,ops.offsetWidth,overflow]
   });
   console.log({width,height,stat},JSON.stringify(stat[4]));assert.ok(stat[0]>=stat[1]&&stat[2]<2&&!stat[4].length);
   if(width===1440)await q.screenshot({path:path.join(shots,'compact-board.png')})
  }
  const crossing=await q.evaluate(()=>{
   const saved=clockOffset,sample=state.plan.sample;
   try{
    state.plan.sample=false;clockOffset=Date.parse(state.plan.day+'T00:00:00+08:00')+1493*60000-Date.now();
    PulseView.set({timeMode:'auto'});const t=state.plan.tasks[6],bar=document.querySelector('[data-pv-id="'+t.id+'"]'),stamp=document.querySelector('[data-pv-stamp="'+t.id+'"]');
    return [stamp.innerText,t.minutes,Math.abs(bar.getBoundingClientRect().right-document.querySelector('.axis .now').getBoundingClientRect().left),stamp.scrollWidth-stamp.clientWidth]
   }finally{clockOffset=saved;state.plan.sample=sample;chart()}
  });
  assert.ok(crossing[0]==='11:25–+1d 00:53'&&crossing[1]===50&&crossing[2]<3&&crossing[3]<2,JSON.stringify(crossing));
  console.log('Live midnight overtime label/extent and original plan PASS',crossing);
  await p.bringToFront();
  const endHandle=p.locator('#chart .bar.pv-extended [data-edge="end"]').first();
  const edge=await endHandle.boundingBox(),lane=await p.locator('.axis .lane').boundingBox();
  const planX=lane.x+lane.width*(735-630)/180;
  assert.ok(Math.abs(edge.x+edge.width/2-planX)<3);
  const dragY=edge.y+edge.height/2;
  await p.mouse.move(planX,dragY);await p.mouse.down();
  assert.equal(await p.evaluate(()=>drag?.edge),'end');
  await p.mouse.move(planX-lane.width/12,dragY,{steps:4});await p.mouse.up();
  await p.waitForFunction(()=>!writing&&state.plan.tasks[6].minutes===35);
  assert.deepEqual(await p.evaluate(()=>[PulseView.displayTime(state.plan.tasks[6]),times(state.plan.tasks[6])]),['11:25–12:30','11:25–12:00']);
  await p.evaluate(()=>PulseView.set({uiScale:125,ops:180}));
  const right=p.locator('.axis [data-side=ops]'),box=await right.boundingBox();
  await p.mouse.move(box.x+box.width/2,box.y+box.height/2);await p.mouse.down();
  await p.mouse.move(box.x+box.width/2-25,box.y+box.height/2,{steps:4});await p.mouse.up();
  assert.ok(Math.abs(await p.evaluate(()=>PulseView.v.ops)-200)<=1);
  assert.ok(Math.abs(await p.evaluate(()=>JSON.parse(localStorage.getItem('Pulse-view-control')).ops)-200)<=1);
  assert.equal(await q.evaluate(()=>PulseView.v.ops),null);
  console.log('Editable plan boundary, separate overtime span, 125% pointer scale and local persistence PASS');
  assert.deepEqual(errors,[]);console.log('Balanced displays PASS');
 }finally{child.kill();if(browser)await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
