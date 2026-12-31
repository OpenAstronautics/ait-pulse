'use strict';
const board=['/board','/standalone','/boardprefs','/hall'].includes(location.pathname),token=platform.grant||document.querySelector('meta[name=pulse]').content,$=s=>document.getElementById(s);
const labels=['未开始','进行中','部分完成','受阻','已完成','未安排','延后'];
const key=Math.random().toString(36).slice(2)+Date.now(),pad=n=>String(n).padStart(2,'0');
const esc=x=>String(x??'').replace(/[<>&"']/g,a=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[a]));
const opt=(value,text,chosen=false)=>'<option value="'+esc(value)+'"'+(chosen?' selected':'')+'>'+esc(text)+'</option>';
const hh=n=>n==null?'待排时':PulseView.hhmm(n);
const hms=n=>pad(Math.floor(n/3600)%24)+':'+pad(Math.floor(n/60)%60)+':'+pad(n%60);
const readTime=t=>t?Number(t.split(':')[0])*60+Number(t.split(':')[1]):null;
const siteMillis=()=>window.PulseTime?.now()??(Date.now()+clockOffset);
const beijing=()=>new Date(siteMillis()+28800000);
const dated=d=>d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());
const teams=AIT.teamNames;
const times=t=>t.start==null?(labels[t.status]||'待排时')+(t.minutes?' · '+t.minutes+' 分':''):hh(t.start)+(t.minutes?'–'+hh(t.start+t.minutes):' · 待定时长');
const timed=t=>t.start!=null&&t.minutes>0,protectedItem=t=>!!t.locked;
let state=null,clockOffset=0,lastSeen=0,lastStateSeen=0,authorizationLost=false,lastLive=null,writing=false,drag=null,opened=new Set(),page=0,pages=1,holdUntil=0,lastSeq=-1,zoomMin=0,zoomMax=1440,rowList=[],currentGroups=[],pending=null,rendered=-1,noteTimer,action,formRev=-1;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function note(msg){
 const alert=document.querySelector('dialog.pulse-pop[open] [role=alert]');
 if(alert){alert.textContent=msg;return}
 clearTimeout(noteTimer);$('toast').hidden=false;$('toast').textContent=msg;noteTimer=setTimeout(()=>$('toast').hidden=true,3600)}
function offline(msg){$('offline').hidden=!msg;$('offline').textContent=msg||''}
let boardSource=null,leavingBoard=false;
function renewBoard(){
 if(leavingBoard)return;
 leavingBoard=true;fetchGen++;state=null;
 $('chart')?.replaceChildren();document.querySelector('main')?.setAttribute('hidden','');
 location.reload()
}
async function api(path,body,extra={}){
 const headers=board?{'X-Board':'screen','X-Viewer':platform.grant}:{'X-Pulse':token};Object.assign(headers,{'X-Pulse-Protocol':'1.1','X-Pulse-Schema':'1.1'});
 const observer=location.pathname==='/standalone'||location.pathname==='/boardprefs';
 if(observer&&boardSource!==null)headers['X-Pulse-Source']=String(boardSource);
 if(platform.web)headers['X-Pulse-Web']=platform.web;
 if(platform.web==='hall'&&path.startsWith('/api/state?'))path=path.replace('/api/state','/public/state');
 const init={cache:'no-store',headers,...extra};
 if(body!==undefined){init.method='POST';init.body=body instanceof File?body:JSON.stringify(body);headers['Content-Type']=body instanceof File?'application/octet-stream':'application/json'}
 // One bounded request at every UI entry point. A stalled loopback socket or
 // bridge connection must release the watcher so it can reconnect.
 const controller=new AbortController(),upstream=init.signal;
 const route=path.split('?')[0];
 const subscription=route==='/api/state'||route==='/public/state';
 // Subscriptions negotiate a short server wait. File transfers and
 // writes retain their own budgets.
 const timeout=subscription?(path.includes('since=')?2600:1500)
  :route==='/api/live'||route==='/api/ack'||(body===undefined&&(route==='/api/display'||route==='/api/connection'))?1500:body===undefined?20000:35000;
 const abort=()=>controller.abort();
 if(upstream){if(upstream.aborted)abort();else upstream.addEventListener('abort',abort,{once:true})}
 const timer=setTimeout(abort,timeout);
 init.signal=controller.signal;
 let r,d;
 try{r=await fetch(path,init);d=await r.json()}
 catch(e){
  if(controller.signal.aborted){const problem=Error('连接超时，请检查本机服务或中心服务器');problem.code='TIMEOUT';throw problem}
  throw e
 }finally{clearTimeout(timer);upstream?.removeEventListener?.('abort',abort)}
 if(observer&&r.ok){
  if(path==='/api/connection'&&body===undefined)boardSource=d.generation;
  if(d.sourceChanged){renewBoard();throw new Error('数据源已切换')}
 }
 if(!r.ok){const e=Error(d.error||'请求未成功');e.code=r.status;throw e}
 return d
}
const clockSamples=new Map();
function clockIdentity(c,source=state){return JSON.stringify([source?.run,c.value,c.anchor,c.running])}
function stamp(d){
 if(d.epoch){clockOffset=d.epoch*1000-Date.now();lastSeen=performance.now()}
 if(!d.clocks)return;
 for(const c of Object.values(d.clocks)){
  if(!c?.running)continue;
  const key=clockIdentity(c,d),previous=clockSamples.get(key);
  if(Number.isFinite(c.observed)||!previous){
   const value=Number.isFinite(c.observed)?c.observed:c.value+Math.max(0,Math.floor((d.epoch??Date.now()/1000)-c.anchor));
   clockSamples.set(key,{value,at:performance.now()});
  }
 }
 if(clockSamples.size>32){
  const keep=new Set(Object.values(d.clocks).filter(c=>c?.running).map(c=>clockIdentity(c,d)));
  for(const key of clockSamples.keys())if(!keep.has(key))clockSamples.delete(key);
 }
}
function clockSeconds(c){
 if(!c)return 0;
 if(!c.running)return c.value;
 const key=clockIdentity(c);
 let sample=clockSamples.get(key);
 if(!sample){
  sample={value:Number.isFinite(c.observed)?c.observed:c.value+Math.max(0,Math.floor((Date.now()+clockOffset)/1000-c.anchor)),at:performance.now()};
  clockSamples.set(key,sample);
 }
 return sample.value+Math.max(0,Math.floor((performance.now()-sample.at)/1000))
}
function clocks(updateChart=true){
 const d=window.PulseTime?.localDate(siteMillis())??beijing();
 $('localTime').textContent=[d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()].map(pad).join(':');
 if(!state)return;
 for(const id of ['device','elapsed']){
   const c=state.clocks[id],n=clockSeconds(c),days=Math.floor(n/86400);
   const date=new Date(n*1000);
   $(id).className=c?'':'idle';$(id).textContent=c?(id==='elapsed'?AIT.formatDuration(n,state.prefs[board?'boardHours':'hours']===false):hms(n)):I18n.t('未设置');
   const label=I18n.translate((id==='device'?'器时':'器上累计时间')+(c?(id==='device'&&(c.dated??(c.value>=86400))?' '+date.toISOString().slice(0,10):'')+(c.running?' 运行':' 暂停'):''));
   if($(id+'Label').textContent!==label)$(id+'Label').textContent=label;
 }
 const n=PulseView.minute();
 for(const line of document.querySelectorAll('.now')){
  line.hidden=n<zoomMin||n>zoomMax;
  if(!line.hidden)line.style.left=pct(n)
 }
 if(updateChart&&!platform.tool)PulseView.tick();
 if(authorizationLost)return;
 if(!platform.tool&&performance.now()-lastStateSeen>3500&&$('offline').hidden)markStale()
}
function showLive(d){
 if(syncStale||authorizationLost)return;
 lastLive=d;
 if(board){
  $('statusLive').innerHTML='<i class="signal"></i>服务已连接　R'+state.rev+'　更新 '+esc(state.updated.slice(11)+' UTC+08:00');return
 }
 const good=d.count>0&&d.matched===d.count&&d.run===state.run&&d.rev===state.liveRev;
 $('statusLive').className=good?'ok':'warning';
 $('statusLive').innerHTML='<i class="signal"></i>'+(good?'大屏已显示 R'+d.rev+'　'+esc(d.page):d.count?'等待大屏显示 R'+state.liveRev:d.connected?'大屏在后台，未确认显示':'暂无大屏连接');
 $('rev').textContent=state.plan.day+(state.plan.day!==dated(beijing())?' 非今日':'')+'　R'+state.rev+' 已保存'+(d.connected>1?'　大屏 '+d.matched+' / '+d.connected:'')
}
let beatBusy=false;
let queuedBeat=false,ackSeq=0,activePoll=null,loadingScope=false;
let scoped=platform.initial.sid||'',fetchGen=0;
let syncStale=false,awaitingRestart=false,retiredRun=null;
const unconfirmedSaves=new Map();
function markStale(){
 syncStale=true;
 if(state&&!authorizationLost&&!awaitingRestart){
  offline('数据可能已过期，正在重连。请等待同步后再确认进度。');
  $('statusLive').textContent='正在核对现场版本…'
 }
}
function stopAccess(){
 if(authorizationLost)return;
 authorizationLost=true;fetchGen++;unconfirmedSaves.clear();
 activePoll?.abort();
 if(board){
  state=null;rendered=-1;$('chart')?.replaceChildren();
  document.querySelector('main')?.setAttribute('hidden','');
  offline('看板授权不可用，请在「连接与显示」中重新注册。');
  window.boardAccessLost?.()
 }else offline('指挥端授权不可用，请在「连接与协同」中重新连接。')
}
// Wake only the current conditional read. It must settle before the next
// fetch starts. No concurrent fallback request and no speculative writes.
function wakePoll(){
 if(activePoll?.conditional&&!activePoll.signal.aborted){
  activePoll.refresh=true;
  activePoll.abort()
 }
}
async function beat(){
 if(!state||platform.tool||leavingBoard||authorizationLost||state.run===retiredRun)return;
 if(platform.web==='hall'||window.publicDisplay){if(!syncStale)showLive({});return}
 if(beatBusy){queuedBeat=true;return}
 beatBusy=true;
 const snapshot=state,gen=fetchGen;
 try{
  if(performance.now()-lastStateSeen>3500&&!syncStale){markStale();wakePoll()}
  if(board&&rendered===state.rev&&!syncStale&&!document.hidden)traceDisplay('ack');
  const d=board?await api('/api/ack',{key,seq:++ackSeq,run:state.run,rev:syncStale?-1:rendered,visible:!document.hidden,page:$('page').textContent}):await api('/api/live');
  if(authorizationLost||leavingBoard||!state||snapshot!==state||gen!==fetchGen)return;
  if(d.run!==state.run){
   retiredRun=state.run;markStale();
   if(activePoll){activePoll.refresh=true;activePoll.abort()}
   return
  }
  if(d.rev>(state.liveRev??state.rev)){
   // Give an already returning update a short head start.
   const ref=activePoll;
   setTimeout(()=>{if(ref&&ref===activePoll&&snapshot===state&&gen===fetchGen)wakePoll()},90);
  }
  stamp(d);
  if(!syncStale&&performance.now()-lastStateSeen<3500)showLive(d)
 }catch(e){
  if(!leavingBoard&&snapshot===state&&gen===fetchGen&&(e.code===401||e.code===403)){
   if(platform.web)location.replace('/');
   else stopAccess()
  }
 }finally{
  beatBusy=false;
  if(queuedBeat){queuedBeat=false;void beat()}
 }
}
// A DOM commit is not a display receipt. Two distinct foreground frame
// opportunities must still belong to the current snapshot and subscription.
// The watchdog can re-request a lost callback, never certify a frame.
let paintGeneration=0,paintJob=null,committedView=null;
function traceDisplay(stage,generation=paintGeneration,d=state){
 if(typeof window.__pulseTrace==='function'&&d){try{window.__pulseTrace(stage,{generation,run:d.run,sid:d.sid,rev:d.rev})}catch{}}
}
function invalidateDisplay(){
 if(paintJob)clearTimeout(paintJob.retry);
 paintJob=null;
 if(board)rendered=-1
}
function queueDisplay(generation){
 invalidateDisplay();
 if(committedView!==state)return;
 traceDisplay('dom',generation);
 if(document.hidden||!state||authorizationLost||leavingBoard||platform.tool)return;
 const job=paintJob={view:state,gen:fetchGen,step:0,retry:null};
 function next(){
  const step=job.step;
  const frame=()=>{
   if(job!==paintJob||step!==job.step)return;
   clearTimeout(job.retry);
   if(document.hidden||job.view!==state||job.gen!==fetchGen||authorizationLost||leavingBoard||state.run===retiredRun){
    invalidateDisplay();return
   }
   if(performance.now()-lastStateSeen>3500){
    invalidateDisplay();markStale();wakePoll();return
   }
   if(syncStale){invalidateDisplay();return}
   traceDisplay(++job.step===1?'frame1':'frame2',generation);
   if(job.step===1){next();return}
   paintJob=null;
   if(board){rendered=job.view.rev;void beat()}
  };
  // Keep the original callback viable when a sluggish frame is already
  // scheduled. A second delivery in the same frame cannot advance step.
  requestAnimationFrame(frame);
  const retry=attempt=>{
   if(job!==paintJob||step!==job.step||document.hidden)return;
   // Replace missing callbacks at a bounded rate. Only the callbacks may
   // advance the step. Limit pending callbacks even on a frozen renderer.
   if(attempt===3){invalidateDisplay();return}
   requestAnimationFrame(frame);
   job.retry=setTimeout(()=>retry(attempt+1),420*(attempt+2))
  };
  job.retry=setTimeout(()=>retry(0),420)
 }
 next()
}
function resumeDisplay(){
 if(platform.tool||leavingBoard||authorizationLost||!state)return;
 if(document.hidden){invalidateDisplay();if(board)void beat();return}
 const aged=performance.now()-lastStateSeen>3500;
 if(aged){invalidateDisplay();markStale();wakePoll();return}
 if(!syncStale&&!paintJob&&(!board||rendered!==state.rev))queueDisplay(++paintGeneration);
 if(!syncStale)void beat()
}
function accept(d,force=false){
 if(authorizationLost||leavingBoard||d.run===retiredRun)return;
 if(d.same&&(!state||state.run!==d.run||state.rev!==d.rev||(d.sid!=null&&d.sid!==state.sid)))return;
 const restart=state&&state.run!==d.run;
 if(restart&&!board&&(writing||drag||!$('shade').hidden||document.querySelector('dialog.pulse-pop[open]'))){
  // Hold the editor and its original revision. Do not rebind it to a new run.
  awaitingRestart=syncStale=true;
  offline('服务已重启。请保留未保存的输入，关闭编辑窗口后将自动同步。');
  return
 }
 if(!d.same&&state&&!restart&&state.sid===d.sid&&d.rev<state.rev)return;
 const recovered=syncStale;
 const generation=d.same?paintGeneration:++paintGeneration;
 traceDisplay(d.same?'same':'data',generation,d.same?state:d);
 awaitingRestart=syncStale=false;
 lastStateSeen=performance.now();
 stamp(d);offline('');
 if(d.same&&committedView!==state&&!platform.tool){
  render();committedView=state;
  queueDisplay(++paintGeneration);if(!board)void beat();return
 }
 if(d.same||(!force&&state&&committedView===state&&!restart&&state.sid===d.sid&&d.rev===state.rev&&(board||d.event<=state.event))){
  if(!platform.tool&&(!d.same||recovered||board&&rendered!==state.rev&&!paintJob))
   queueDisplay(d.same?++paintGeneration:generation);
  if(recovered&&!board)void beat();
  return
 }
 if(!board&&!platform.tool&&state&&(restart||state.sid!==d.sid))resetSelection();
 if(!board&&d.kind==='live'&&scoped===d.sid&&!platform.tool)scoped='';
 if(board&&state&&(restart||state.sid!==d.sid)){lastSeq=-1;page=0;rendered=-1}
 if(restart){lastLive=null;pending=null;clockSamples.clear();unconfirmedSaves.clear()}
 if(drag){if(!pending||pending.run!==d.run||pending.rev<d.rev)pending=d;return}
 state=d;Object.assign(state.prefs,platform.local);
 if(platform.tool){platform.appearance(state.prefs,false);clocks();return}
 invalidateDisplay();render();committedView=state;
 if(!board&&lastLive)showLive(lastLive);
 queueDisplay(generation);
 if(!board)void beat()
}
async function loadNow(id=scoped){
 const gen=++fetchGen;
 loadingScope=true;activePoll?.abort();
 try{
  const d=await api('/api/state?sid='+encodeURIComponent(id)+'&wait=2');
  if(gen===fetchGen){scoped=id;accept(d,true)}
 }finally{if(gen===fetchGen)loadingScope=false}
}
async function watch(){
 let failures=0,legacy=false;
 while(!leavingBoard&&!authorizationLost){
  const gen=fetchGen;
  if(loadingScope||drag&&pending){await delay(80);continue}
  const ref=new AbortController(),readAt=performance.now();
  try{
   if(!state)offline('正在连接现场…');
   const u=new URLSearchParams({sid:scoped,wait:'2'});
   // A failed poll must not send since again. With an older center use
   // paced snapshots, never keep timing out its healthy eight-second polls.
   ref.conditional=!!state&&!failures&&!legacy&&!awaitingRestart&&state.run!==retiredRun;
   if(ref.conditional){u.set('since',state.rev);u.set('run',state.run);u.set('event',state.event||0)}
   activePoll=ref;
   const d=await api('/api/state?'+u,undefined,{signal:ref.signal});
   if(ref.refresh){failures=1;continue}
   if(gen!==fetchGen||ref.signal.aborted||authorizationLost||leavingBoard)continue;
   // A suspended event loop can deliver the network callback before the
   // overdue abort timer. Never re-date a stale response as newly received.
   if(performance.now()-readAt>3500){if(state)markStale();failures=1;continue}
   if(d.run===retiredRun){await delay(200);continue}
   if(window.publicDisplay)document.querySelector('main')?.removeAttribute('hidden');
   legacy=d.pollWait!==2;
   const recovering=failures>0;
   accept(d);
   if(board&&window.boardConnected)window.boardConnected();
   if(board&&recovering&&state&&rendered===state.rev&&!beatBusy)void beat();
   failures=0;
   if(legacy||awaitingRestart)await delay(1500+Math.random()*200)
  }catch(e){
   if(leavingBoard||authorizationLost)return;
   if(gen!==fetchGen)continue;
   if((e.code===401||e.code===403)&&(platform.web||window.publicDisplay)){
    state=null;rendered=-1;$('chart').replaceChildren();
    if(platform.web&&platform.web!=='hall'){location.replace('/');return}
    $('statusLive').textContent='';document.querySelector('main')?.setAttribute('hidden','');
    offline('免配对大厅已关闭 · 正在等待重新开放');await delay(3000);continue
   }
   if(e.code===401||e.code===403){stopAccess();return}
   if(ref.refresh){failures=1;continue}
   // A single expired conditional read has already waited out a full
   // server poll. Fence edits immediately and verify once without another
   // backoff or a transient resize of the task grid. A failed verification
   // follows the normal offline path. The 3.5s stale indicator still applies.
   if(ref.conditional&&e.code==='TIMEOUT'){
    syncStale=true;failures=1;
    await delay(15+Math.random()*60);continue
   }
   if(state)markStale();else offline('连接暂不可用，正在重连…');
   failures++;
   // Pace from the start of the read. A full timeout has already spent
   // the slot. Keep jitter even then and never overlap two state reads.
   const slot=Math.min(950,175*2**Math.min(failures-1,3));
   const spent=Math.max(0,performance.now()-readAt);
   await delay(Math.max(60,slot-spent)+Math.random()*100)
  }finally{if(activePoll===ref)activePoll=null}
 }
}
async function send(op,params={},rev=state.rev){
 if(authorizationLost){note(I18n.t('指挥端授权不可用，请在「连接与协同」中重新连接。'));return false}
 if(!platform.tool&&performance.now()-lastStateSeen>3500){markStale();wakePoll()}
 if(syncStale){note(I18n.t('现场数据尚未同步，请核对后再提交。'));return false}
 if(board||writing){if(writing)note('正在提交上一项，请稍后再试');return false}
 writing=true;
 const gen=fetchGen;
 const payload={op,...params,rev,run:state.run,sid:state.sid,kind:state.kind};
 // A deliberate retry of the identical unconfirmed edit reuses the server's
 // idempotency key. Never post a second write from the recovery loop.
 // A poll can advance rev after a successful write with a lost receipt.
 // Preserve the exact original payload (including its base revision).
 const signature=JSON.stringify([gen,{...payload,rev:undefined}]);
 const previous=unconfirmedSaves.get(signature);
 const req=previous?JSON.parse(previous):{...payload,request:crypto.randomUUID().replaceAll('-','')};
 try{
  const d=await api('/api/change',req);
  unconfirmedSaves.delete(signature);
  if(gen!==fetchGen||authorizationLost||!state||req.run===retiredRun||state.run!==req.run||(state.sid!==req.sid&&state.sid!==d.sid)||d.run!==req.run){
   note(I18n.t('现场已切换，请核对原任务的保存结果。'));return false
  }
  if(platform.tool&&d.sid!==state.sid){scoped=d.sid;fetchGen++}
  if(!platform.tool&&d.sid!==state.sid){scoped=d.kind==='live'?'':d.sid;fetchGen++;activePoll?.abort()}
  accept(d);
  if(platform.tool){window.toolClean?.();platform.channel.postMessage({action:'changed',sid:d.sid})}
  if(!platform.tool&&lastLive)showLive(lastLive);
  return true
 }catch(e){
  const uncertain=!e.code||e.code==='TIMEOUT'||e.code>=500;
  if(uncertain&&gen===fetchGen){
   // Keep only unresolved operations in this window. Never persist task data.
   unconfirmedSaves.set(signature,JSON.stringify(req));wakePoll()
  }else if(!uncertain)unconfirmedSaves.delete(signature)
  const msg=uncertain?I18n.t('未收到保存回执，请核对任务状态后再提交。'):I18n.t(e.message);
  if(e.code===409&&!platform.tool)try{await loadNow()}catch{}
  if($('shade').hidden||document.querySelector('dialog.pulse-pop[open]'))note(msg);else $('err').textContent=msg;
  return false
 }finally{writing=false}
}
const sortNames={source:'导入序号',manual:'手动排序',running:'运行在前',custom:'自定义状态优先',time:'时间顺序'};
function sortedRows(){
 return PulseView.sorted()
}
function groups(){
 const list=[],lookup=new Map();
 sortedRows().forEach(t=>{const i=t.source-1;
  let g=t.group?lookup.get(t.group):null;
  if(!g){g={...t,index:i,entries:[],parent:false};list.push(g);if(t.group)lookup.set(t.group,g)}
  g.entries.push({...t,index:i})
 });
 for(const g of list)if(g.entries.length>1){
  g.parent=true;g.n=g.entries.filter(t=>t.status===4).length;
  g.name='共享时段 '+pad(Math.min(...g.entries.map(v=>v.source)))+'–'+pad(Math.max(...g.entries.map(v=>v.source)))+'　'+g.n+'/'+g.entries.length+' 完成';
  g.team=[...new Set(g.entries.flatMap(t=>teams(t.team)))].join('、');
  g.status=g.n===g.entries.length?4:g.entries.some(t=>t.status===1)?1:g.entries.some(t=>t.status===3)?3:g.n||g.entries.some(t=>t.status===2)?2:0;
  g.done='';g.actual='';
 }
 return list
}
function match(t){
 return (!$('search').value||[t.name,I18n.sampleLabel(t.name),t.short,t.team,t.note].join(' ').toLowerCase().includes($('search').value.toLowerCase()))&&(!$('unit').value||teams(t.team).includes($('unit').value))&&($('filter').value===''||String(t.status)===$('filter').value)
}
const pct=n=>(100*(n-zoomMin)/(zoomMax-zoomMin))+'%';
function overview(){
 const p=state.plan,tot=p.tasks.length,count=labels.map((_,i)=>p.tasks.filter(t=>t.status===i).length);
 let legend=$('risk-legend');
 if(!legend){legend=document.createElement('div');legend.id='risk-legend';$('overview').after(legend)}
 PulseView.riskLegend(legend,p.tasks.filter(t=>t.risk&&timed(t)));
 if(board)$('title').textContent=[p.day.replaceAll('-','.'),state.sid==='public'?'免配对大厅':p.model||'型号待确认',PulseView.v.showPlace?p.place:''].filter(Boolean).join(' · ');$('demoMark').hidden=!p.sample;
 $('demoMark').textContent=PulseView.demoClock()?I18n.t('演示时刻')+' '+hh(p.demoMinute):I18n.t('演示');
 if(board){$('subtitle').textContent=[p.stage,dated(beijing())!==p.day?'非今日计划':''].filter(Boolean).join('　 /　');PulseLifecycle.renderBoard(state)}
 $('overview').innerHTML='<div class="metric">任务总数 <b>'+tot+'</b></div>'+labels.map((v,i)=>'<div class="metric s'+i+'"><i></i>'+v+' <b>'+count[i]+'</b></div>').join('')+'<div class="ratio"><div>完成率<strong>'+(tot?Math.round(count[4]/tot*100)+'%':'—')+'</strong></div><div class="track"><div style="width:'+(tot?count[4]/tot*100:0)+'%"></div></div></div>';
 if(board){
  const f=p.tasks.find(t=>t.id===state.screen.focus)||sortedRows().find(t=>t.status===1);
  $('focusline').innerHTML=(f?'<em>当前关注</em><strong>'+esc(f.name)+'</strong><span class="pill s'+f.status+'">'+labels[f.status]+'</span>':'<em>计划甘特图</em>')+'<span class="spacer"></span><span>待排时 '+p.tasks.filter(t=>!timed(t)).length+' 项</span>'
 }else{
  $('sortMode').value=PulseView.v.sort;$('chartMode').value=PulseView.v.layout;
  $('undo').disabled=state.rev===0||!PulseLifecycle.editable(state);$('undo').textContent='↶ 撤销';
  const sel=$('unit').value,units=new Set([...teams(p.teamOptions),...p.tasks.flatMap(t=>teams(t.team))]);
  $('unit').innerHTML=opt('','分系统')+[...units].map(k=>opt(k,k,k===sel)).join('');
 }
}
function render(){
 if(!state)return;if(board&&window.boardPrefs)window.boardPrefs();PulseView.apply();platform.appearance(state.prefs,board);overview();chart();if(!board&&!platform.tool){refreshWorkspace();if(typeof PulseTools!=='undefined')PulseTools.refresh()}
}
function byTeam(gs){
 const table=new Map();
 for(const g of gs){
  if(!board&&!g.entries.some(match))continue;
  const names=teams(g.team);
  for(const k of names.length?names:['未指定分系统']){
   if(!board&&$('unit').value&&$('unit').value!==k)continue;
   if(!table.has(k))table.set(k,[]);
   table.get(k).push(g)
  }
 }
 const result=[];
 for(const [team,items] of table){
  const tracks=[];
  items.sort((a,b)=>(a.start??1e8)-(b.start??1e8));
  for(const g of items){
   let track=timed(g)&&tracks.find(row=>row.every(v=>timed(v)&&PulseView.end(v)<=g.start));
   if(!track){track=[];tracks.push(track)}
   track.push(g)
  }
  tracks.forEach((bars,i)=>result.push({team,number:i+1,bars,entries:bars.flatMap(g=>g.entries)}))
 }
 return result
}
// Equalize remaining rows without reordering them. Reserve repeated rows only
// when at least one rotating slot remains. The same partition drives focus.
function boardPages(rows,capacity,repeatRunning){
 const active=repeatRunning&&rows.length>capacity?rows.filter(t=>t.status===1):[];
 const pinned=active.length<capacity?active:[];
 const rest=pinned.length?rows.filter(t=>t.status!==1):rows;
 const count=Math.max(1,Math.ceil(rest.length/(capacity-pinned.length)));
 const base=Math.floor(rest.length/count),extra=rest.length%count;
 const offset=i=>i*base+Math.min(i,extra);
 function locate(row){
  if(pinned.includes(row))return 0;
  const i=rest.indexOf(row),split=extra*(base+1);
  if(i<0)return -1;
  return i<split?Math.floor(i/(base+1)):extra+Math.floor((i-split)/base)
 }
 return {count,pinned:pinned.length,largest:pinned.length+base+Number(extra>0),locate,
  at:i=>pinned.concat(rest.slice(offset(i),offset(i+1)))}
}
function boardSpace(area){
 const axis=parseFloat(getComputedStyle(area).getPropertyValue('--axis'))||area.querySelector('.axis')?.offsetHeight||36;
 const available=Math.max(1,area.clientHeight-axis-PulseView.navHeight()-2);
 const font=parseFloat(getComputedStyle(document.body).fontSize)*PulseView.v.font/100;
 const minimum=Math.max(42,PulseView.v.row||Math.max(state.screen.dense?46:54,font*(state.screen.dense?1.76:2.85)+4));
 const capacity=Math.max(1,Math.min(40,Math.floor(available/minimum)));
 return {available,capacity}
}
function chart(editPreview=false){
 if(!state||(drag&&editPreview!==true)||platform.tool)return;
 const editing=t=>editPreview===true&&drag?.moved&&dragIncludes(drag,t);
 const p=state.plan,area=$('chart'),merged=groups(),mode='1';
 const flat=state.screen.layout==='task',lanes=state.screen.layout==='team';
 const members=new Map(merged.flatMap(g=>g.entries.map(t=>[t.id,g.entries])));
 const gs=flat?sortedRows().map(t=>({...t,index:t.source-1,entries:[t],family:members.get(t.id)})):merged;
 currentGroups=gs;

 const displayRows=(lanes?byTeam(gs):gs).filter(t=>!board||t.entries.some(PulseView.filter));
 document.body.classList.toggle('dense',board&&!!state.screen.dense);
 document.body.classList.toggle('lanes',!!lanes);
 const valid=gs.filter(timed);
 [zoomMin,zoomMax]=PulseView.bounds();
 let width=PulseView.widths(area);
 if(board){
  const {available,capacity}=boardSpace(area);
  const partition=boardPages(displayRows,capacity,flat&&PulseView.v.sort!=='source');
  const {pinned,largest}=partition;
  pages=partition.count;
  if(lastSeq===-1){
   const target=displayRows.find(g=>g.entries.some(t=>t.id===state.screen.focus));
   const focusPage=partition.locate(target);
   page=focusPage>=0?focusPage:state.screen.page<0?pages-1:state.screen.page;
   lastSeq=state.screen.seq;holdUntil=Date.now()+state.screen.period*1000
  }
  page=Math.min(Math.max(0,page),pages-1);rowList=partition.at(page);
  // Keep the same row height at page changes, including the shorter last page.
  const limit=Math.max(42,PulseView.v.row||Math.max(78,area.clientWidth*.079));
  area.style.setProperty('--row',Math.min(limit,Math.floor(available/Math.max(largest,1)))+'px');
  $('page').textContent=(page+1)+' / '+pages;$('prev').disabled=page===0;$('next').disabled=page===pages-1;
  $('mode').textContent=(pinned?'运行置顶 '+pinned+' 项':sortNames[PulseView.v.sort])+'　'+(pages>1?(state.screen.rotate&&!window.boardPaused?state.screen.period+' 秒轮播':'固定页面'):'共 '+displayRows.length+(lanes?' 行泳道':flat?' 项任务':' 个时段及待排项'))
 }else{
  rowList=[];
  for(const g of gs){
    const visible=g.entries.filter(match);if(!visible.length)continue;
    rowList.push(g);if(g.parent&&(opened.has(g.group)||$('filter').value||$('search').value||$('unit').value))for(const x of visible)rowList.push({...x,child:true,entries:g.entries})
  }
  if(lanes)rowList=displayRows;

  $('counts').textContent=merged.length+' 个时段　'+p.tasks.filter(t=>!timed(t)).length+' 项待排时'
 }
 const length=zoomMax-zoomMin;
 const step=[15,30,60,120,180,240,360,720].find(n=>width*n/length>=(board?Math.max(61,innerWidth*.045):62))||720;
 const ticks=[zoomMin];
 if(width>=(zoomMin<0||zoomMax>=1440?155:83)){
  const space=(zoomMin<0||zoomMax>=1440?96:54)*length/width;
  for(let n=Math.ceil((zoomMin+space)/step)*step;n<zoomMax-space;n+=step)ticks.push(n);
  ticks.push(zoomMax)
 }
 const tickHTML=head=>ticks.map((n,i)=>'<span class="tick'+(i>0&&i===ticks.length-1?' pv-last-tick':'')+'" style="left:'+pct(n)+'">'+(head?(hh(n)):'')+'</span>').join('')+'<i class="now" hidden></i>';
 const background=tickHTML(false);
 const header='<div class="pv-sticky">'+PulseView.header()+'<div class="gridrow axis"><div class="namecell">'+(lanes?'分系统 / 排程项数':(board?(state.sid==='public'?'序号　公开项目':'序号　测试内容 / 参加单位'):'<input id="allRows" aria-label="全选当前结果" type="checkbox"> 序号　测试内容 / 参加单位'))+'</div><div class="lane">'+tickHTML(true)+PulseView.riskHTML()+'</div><div class="ops">'+(lanes?'本行工作内容':board?'执行状态 / 时段':'执行状态与操作')+'</div></div></div>';
 const actualRows=rowList;
 if(lanes)rowList=[];
 const body=actualRows.map((t,i)=>{
   if(lanes){
    const fg=t.bars.find(x=>x.entries.some(v=>v.id===state.screen.focus))||t.bars.find(x=>x.status===1)||t.bars.find(x=>x.status!==4)||t.bars[0];
    const bars=t.bars.map(x=>{
     const row=rowList.push(x)-1,attr=' data-row="'+row+'" ',ttl=esc(PulseView.tooltip(x));
     const canEdit=!board&&!x.entries.some(protectedItem);
     if(!timed(x))return '<div class="pending" '+attr+' title="'+ttl+'">待排时 · '+esc(x.name)+'</div>';
     const wide=width*PulseView.clip(x)/length,tag=(x.parent?'组':'')+pad(x.index+1);
     if(!PulseView.clip(x)&&!editing(x))return '';
     return '<div data-pv-id="'+esc(x.id)+'" data-pv-group="'+esc(x.parent?x.group:'')+'" class="bar s'+x.status+PulseView.effect(x)+(canEdit?'':' fixed')+(wide<18?' short':'')+'" '+attr+(board?'':'tabindex="0" role="button"')+' title="'+ttl+'" style="left:'+pct(Math.max(zoomMin,x.start))+';width:'+PulseView.clip(x)/length*100+'%">'+(canEdit?'<i data-edge="start"></i>':'')+'<b>'+(wide>28?esc(tag+(wide>115?' '+x.name:'')):'')+'</b>'+(canEdit?'<i data-edge="end"></i>':'')+'</div>'
    }).join('');
    return '<div class="gridrow teamrow"><div class="namecell"><span class="num">'+pad(i+1)+'</span><div class="item"><strong>'+esc(t.team)+(t.number>1?'（续）':'')+'</strong><small>'+t.entries.length+' 项　已完成 '+t.entries.filter(x=>x.status===4).length+'</small></div></div><div class="lane">'  +background+PulseView.riskHTML(t.entries,t.team)+bars+'</div><div class="ops s'+fg.status+'"><div class="item"><strong title="'+esc(fg.name)+'">'+labels[fg.status]+' · '+esc(fg.name)+'</strong><small class="stamp" data-pv-stamp="'+esc(fg.id)+'">'+esc(PulseView.displayTime(fg))+'</small></div></div></div>'
   }
   const group=t.parent,lock=(t.family||t.entries).some(protectedItem),num=group?'#':pad(t.index+1);
   const grip=flat&&!board?'<button type="button" class="handle" data-action="sort" title="上下拖动调整两屏顺序，点击输入位置。Alt + ↑ / ↓ 移一行" aria-label="调整第 '+num+' 项顺序">⠿</button>':'';
   const button=group&&!board?'<button class="expand" data-action="expand">'+(opened.has(t.group)?'−':'+')+'</button>':'<span class="num">'+num+'</span>';
   const title=PulseView.tooltip(t);
   const label='<div class="namecell" '+(!board?'data-action="select"':'')+'>'+(!board?'<input class="pick" type="checkbox" aria-label="选择第 '+num+' 行">':'')+grip+button+'<div class="item"><strong title="'+esc(title)+'">'+esc(t.name)+(t.pinned?' ◆':'')+(t.warning||t.risk?' ⚠':'')+'</strong><small>'+(flat&&t.family?.length>1?'<span class="shared">共享 '+esc(t.group)+'</span> ':'')+esc(state.sid==='public'?'':teams(t.team).join('、')||'未指定分系统')+(!board?'　<em data-pv-stamp="'+esc(t.id)+'" title="'+esc(title)+'">'+esc(PulseView.displayTime(t))+'</em>':'')+(lock&&!board?'　已保护':'')+'</small></div></div>';
   let bar='';
   if(t.child)bar='<span class="subnote">共用 '+esc(PulseView.displayTime(t))+'　'+esc(t.group)+'</span>';
   else if(timed(t)&&(PulseView.clip(t)>0||editing(t))){
    const w=PulseView.clip(t)/length*100,px=width*w/100,show=px>(board?145:111),at=(PulseView.end(t)-zoomMin)/length*100;
    const handle=(!board&&!lock);
    bar='<div data-pv-id="'+esc(t.id)+'" data-pv-group="'+esc(t.parent?t.group:'')+'" class="bar'+PulseView.effect(t)+(handle?'':' fixed')+(px<18?' short':'')+'" '+(board?'':'tabindex="0" role="button"')+' aria-label="'+esc(t.name+' '+PulseView.displayTime(t))+'" title="'+esc(PulseView.tooltip(t))+'" style="left:'+pct(Math.max(zoomMin,t.start))+';width:'+w+'%">'+(handle?'<i data-edge="start"></i>':'')+'<b>'+(show?esc(PulseView.displayTime(t)):px>55?PulseView.displayMinutes(t)+'m':'')+'</b>'+(handle?'<i data-edge="end"></i>':'')+'</div>';
    if(!board&&!show&&px<=55&&at<80)bar+='<span class="barTime" style="left:calc('+at+'% + 8px)">'+PulseView.displayMinutes(t)+' 分</span>'
   }else if(!timed(t))bar='<div class="pending">'+(board?labels[t.status]:(t.minutes?t.minutes+' 分钟　':'')+(lock?'时段受保护':'点击时间轴安排'))+'</div>';
   let ops;
   if(board)ops='<div><div class="pill">'+labels[t.status]+'</div><div class="stamp" title="'+esc(title)+'" data-pv-stamp="'+esc(t.id)+'">'+esc(PulseView.displayTime(t))+'</div>'+(PulseView.extended(t)?'<div class="stamp">计划至 '+hh(t.start+t.minutes)+'</div>':t.done&&t.done.slice(11,16)!==hh(t.start+t.minutes)?'<div class="stamp">完成 '+esc(t.done.slice(11,16))+'</div>':'')+'</div>';
   else if(group)ops='<button data-action="expand">分项状态 '+t.n+'/'+t.entries.length+'</button><button data-action="edit">编辑时段</button>';
   else ops='<select aria-label="执行状态" '+(state.kind==='live'?'':'disabled')+'>'+labels.slice(0,state.contract?7:5).map((l,n)=>opt(n,l,t.status===n)).join('')+'</select><button data-action="more" class="menu" title="本行操作">•••</button>';
   return '<div class="gridrow s'+t.status+(t.child?' child':'')+'" data-row="'+i+'" tabindex="'+(board?-1:0)+'" data-id="'+t.id+'">'+label+'<div class="lane">'+(t.child?'':background)+PulseView.riskHTML(t.child?[t]:t.entries)+bar+'</div><div class="ops">'+ops+'</div></div>'
 }).join('');
 area.innerHTML=header+(body||'<div class="empty"><h2>'+(p.tasks.length?'没有符合筛选条件的任务':'等待载入当日计划')+'</h2>'+(board?'请在指挥端载入工作内容。':p.tasks.length?'<button id="resetFilter">清除筛选</button>':'请填写四列 Excel 后导入，也可以直接新增任务。<br><button class="main" id="firstLoad">导入计划</button><button id="firstDemo">体验 16 项演示</button><a class="link" id="templateHome" href="#">下载空模板</a>')+'</div>');
 if($('firstLoad')){$('templateHome').onclick=e=>{e.preventDefault();download('template')};$('firstLoad').onclick=()=>openImport();$('firstDemo').onclick=()=>replacePlan('demo')}
 if($('resetFilter'))$('resetFilter').onclick=clearFilter;
 if(!board&&typeof paintSelection==='function')paintSelection();
 PulseView.waves(actualRows);PulseView.bind();clocks(false)
}
// ResizeObserver handles the final chart dimensions. Rebuilding on the
// window resize event too causes duplicate full layout on restoration.
if(typeof ResizeObserver==='undefined')window.addEventListener('resize',()=>{if(state)chart()});
if(location.pathname!=='/boardprefs'){setInterval(clocks,500);setInterval(beat,1250);}document.addEventListener('visibilitychange',resumeDisplay);
window.addEventListener('pageshow',resumeDisplay);
document.addEventListener('resume',resumeDisplay);
window.addEventListener('focus',()=>{if(state&&(board&&rendered<0||performance.now()-lastStateSeen>3500))resumeDisplay()});
if(location.pathname!=='/boardprefs'&&typeof ResizeObserver!=='undefined'&&$('chart')){
 // A transient offline banner changes only the height of the scrollable
 // controller viewport. Keep focused bars and pointer targets mounted.
 // Boards also need height changes for adaptive pagination.
 let measuredWidth=-1,measuredHeight=-1;
 new ResizeObserver(([entry])=>{
  if(!entry?.target.isConnected||!state||drag||platform.tool)return;
  const width=entry.target.clientWidth;
  const height=board?entry.target.clientHeight:0;
  if(measuredWidth===width&&measuredHeight===height)return;
  measuredWidth=width;measuredHeight=height;
  chart()
 }).observe($('chart'))
}
if(board){
 $('fs').onclick=async()=>{if(platform.desktop){const res=await platform.run('full');document.body.classList.toggle('fullscreen',res==='true');$('fs').textContent=res==='true'?'退出全屏':'全屏';return}if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen().catch(()=>note('请按 F11'))};
 document.addEventListener('fullscreenchange',()=>{$('fs').textContent=document.fullscreenElement?'退出全屏':'全屏';setTimeout(chart,120)});
 const go=n=>{page=(n+pages)%pages;holdUntil=Date.now()+state.screen.period*1000;chart();beat()};
 $('prev').onclick=()=>go(page-1);$('next').onclick=()=>go(page+1);
 setInterval(()=>{if(state&&pages>1&&!window.boardPaused&&state.screen.rotate&&Date.now()>=holdUntil)go(page+1)},500);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('fullscreen'))$('fs').click();if(state&&!e.target.closest('input,select,button,[tabindex]')&&e.key==='ArrowLeft')go(page-1);if(state&&!e.target.closest('input,select,button,[tabindex]')&&e.key==='ArrowRight')go(page+1)})
}
