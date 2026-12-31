'use strict';
function startDrag(e){
 if(e.button!==0||!editable()||writing||drag||e.ctrlKey||e.shiftKey||e.metaKey)return;
 if(e.target.closest('.handle')){
  if(PulseView.v.sort!=='manual'){note('请先切换到「手动排序」再拖动行首');return}
  if($('search').value||$('unit').value||$('filter').value){note('手动调序前请先清除筛选');return}
  startRow(e);return
 }
 const bar=e.target.closest('.bar');if(!bar||bar.classList.contains('fixed'))return;
 const t=getRow(bar),lane=bar.parentNode,px=lane.getBoundingClientRect().width/(zoomMax-zoomMin);
 if(!selection.has(t.id))changePick(t.id);
 let list=selectedTasks();
 if(t.parent)list=t.entries;
 const ids=list.map(x=>x.id);
 if(list.some(x=>x.locked||!timed(x))){note('选择包含已锁定或待排任务，无法整体平移');return}
 const edge=ids.length>1?'move':e.target.dataset.edge||'move';
 bar.setPointerCapture(e.pointerId);bar.focus({preventScroll:true});
 const bars=many('.bar',$('chart')).filter(b=>{const r=getRow(b);return ids.includes(r.id)||(ids.length===1&&t.group&&r.group===t.group)});
 const original=[zoomMin,zoomMax],domain=PulseView.overview();
 drag={bar,bars,t,ids,items:list,original,viewport:original,baseDomain:domain,domain,offset:0,
  anchor:zoomMin+(e.clientX-lane.getBoundingClientRect().left)/px,rev:state.rev,pointer:e.pointerId,x:e.clientX,px,edge,moved:false,a:t.start,m:t.minutes,scroll:$('chart').scrollLeft}
}
function moveDrag(e){
 if(!drag||e.pointerId!==drag.pointer)return;
 if(drag.sort){moveRow(e);return}
 const d=drag;
 if(Math.abs(e.clientX-d.x)<=4&&!d.moved)return;
 if(!d.moved){
  // The chart itself survives a range redraw. Its individual task bars do not.
  $('chart').setPointerCapture(d.pointer);
  d.moved=true;d.last=performance.now()
 }
 d.clientX=e.clientX;d.clientY=e.clientY;d.step=e.altKey?1:+$('snap').value;
 cancelAnimationFrame(d.panFrame);previewDrag(d)
}
function previewDrag(d,now=performance.now()){
 if(d!==drag)return;
 const {t,edge,ids,px}=d;
 const lane=$('chart').querySelector('.axis .lane').getBoundingClientRect();
 const speed=PulseView.v.edgePan?clamp((Math.max(0,d.clientX-lane.right+40)-Math.max(0,lane.left+40-d.clientX))/40,-1,1):0;
 const span=d.original[1]-d.original[0];
 d.offset+=speed*clamp(now-d.last,0,65)/1000*Math.max(20,span*.3);d.last=now;
 // Bound the axis to the editable day plus a little space for each handle.
 const min=Math.min(d.original[0],-Math.ceil(span*.10));
 const max=Math.max(d.original[1],(edge==='end'?t.start+1440:1440)+Math.ceil(span*.10));
 d.offset=clamp(d.offset,min-d.original[0],Math.min(2880,max)-d.original[1]);
 const start=d.original[0]+Math.round(d.offset);
 const movedAxis=start!==d.viewport[0];
 d.viewport=[start,start+span];d.domain=[Math.min(d.baseDomain[0],start),Math.max(d.baseDomain[1],start+span)];
 const cursor=start+(d.clientX-lane.left)/px;
 let delta=Math.round((cursor-d.anchor)/d.step)*d.step;
 if(edge==='start'){
  d.a=clamp(t.start+delta,Math.max(0,t.start+t.minutes-1440),Math.min(1439,t.start+t.minutes-1));d.m=t.start+t.minutes-d.a
 }else if(edge==='end')d.m=clamp(t.minutes+delta,1,1440);
 else{
  const starts=d.items.map(x=>x.start);
  d.a=t.start+clamp(delta,-Math.min(...starts),1439-Math.max(...starts))
 }
 delta=d.a-t.start;
 if(movedAxis){
  const top=$('chart').scrollTop;chart(true);$('chart').scrollTop=top;
  d.bars=many('.bar',$('chart')).filter(el=>dragIncludes(d,getRow(el)))
 }
 for(const el of d.bars){
  const r=getRow(el),a=r.start+delta,b=a+(edge==='move'?r.minutes:d.m);
  el.classList.add('active');el.style.left=pct(Math.max(a,start));
  el.style.width=Math.max(0,Math.min(b,start+span)-Math.max(a,start))*100/span+'%';
  el.hidden=b<=start||a>=start+span
 }
 $('guide').hidden=false;
 $('guide').textContent=(ids.length>1?ids.length+' '+I18n.t('项')+'　'+(delta>0?'+':'')+delta+' min　':'')+hh(d.a)+' – '+hh(d.a+d.m);
 $('guide').style.left=clamp(d.clientX-100,8,innerWidth-295)+'px';$('guide').style.top=Math.max(5,d.clientY-50)+'px';
 if(speed)d.panFrame=requestAnimationFrame(ts=>previewDrag(d,ts))
}
function dragIncludes(d,r){
 return !!r&&(d.ids.includes(r.id)||(d.t.group&&d.t.group===r.group&&d.ids.length===1)||(r.parent&&r.entries.some(x=>d.ids.includes(x.id))))
}
function finishDrag(){
 const d=drag;cancelAnimationFrame(d.panFrame);
 if($('chart').hasPointerCapture(d.pointer))$('chart').releasePointerCapture(d.pointer);
 drag=null;$('guide').hidden=true;
 if(d.sort){cancelAnimationFrame(d.raf);d.line?.classList.remove('dropBefore','dropAfter');d.bar.closest('.gridrow')?.classList.remove('sorting')}
 if(d.bar.hasPointerCapture(d.pointer))d.bar.releasePointerCapture(d.pointer);
 if(pending){const p=pending;pending=null;accept(p)}
 return d
}
function cancelDrag(){if(drag){finishDrag();chart();suppressUntil=Date.now()+230}}
async function commitDrag(e){
 if(!drag||drag.pointer!==e.pointerId)return;
 const d=finishDrag();
 if(!d.moved){if(d.sort)platform.open('position',{id:d.t.id});return}
 suppressUntil=Date.now()+240;
 if(d.sort){if(d.valid)PulseView.move(d.ids,d.to);return}
 if(d.a===d.t.start&&d.m===d.t.minutes){chart();return}
 const ok=d.ids.length>1?await batch('shift',d.ids,{delta:d.a-d.t.start},d.rev):await send('move',{id:d.t.id,start:d.a,minutes:d.m},d.rev);
 if(!ok){chart();return}
 const delta=d.a-d.t.start;
 const starts=d.items.map(x=>x.start+delta);
 const ends=d.items.map(x=>x.start+delta+(d.edge==='move'?x.minutes:d.m));
 PulseView.afterEdit(Math.min(...starts),Math.max(...ends),d.viewport,d.domain)
}
function keysChart(e){
 if(!editable())return;
 const t=getRow(e.target);if(!t)return;
 if(e.target.closest('.handle')&&e.altKey&&['ArrowUp','ArrowDown'].includes(e.key)){
  e.preventDefault();if(PulseView.v.sort!=='manual')return note('请先切换手动排序');
  shiftRow(t,clamp(state.sequence.indexOf(t.id)+(e.key==='ArrowUp'?-1:1),0,state.sequence.length-1),state.rev);return
 }
 const bar=e.target.closest('.bar');if(!bar)return;
 if(e.key==='Enter'){e.preventDefault();editWindow(t);return}
 if(!['ArrowLeft','ArrowRight'].includes(e.key)||bar.classList.contains('fixed')||writing)return;
 e.preventDefault();const n=(e.key==='ArrowLeft'?-1:1)*(e.altKey?1:+$('snap').value);
 if(selection.has(t.id)&&selection.size>1){if(!e.shiftKey)batch('shift',[...selection],{delta:n});return}
 const start=e.shiftKey?t.start:clamp(t.start+n,0,1439),minutes=e.shiftKey?clamp(t.minutes+n,1,1440):t.minutes;
 send('move',{id:t.id,start,minutes}).then(ok=>{if(ok)document.querySelector('[data-id="'+t.id+'"] .bar')?.focus({preventScroll:true})})
}
let dirty=false,activeOptions=platform.initial;
function markDirty(on){if(!platform.tool||dirty===on)return;dirty=on;if(platform.desktop)platform.run(on?'dirty':'clean')}
function toolClean(){markDirty(false)}
async function switchable(){if(!dirty)return true;if(!await I18n.confirm('放弃窗口中未保存的内容？'))return false;toolClean();return true}
function newDay(d){
 const p=state.plan,copyMode=d.copy;
 modal('新建测试日', '<p>'+(copyMode?'从 '+esc(planLabel(p))+' 复制任务。清空状态、实际起止与校时，请重新核对位置。':'先建草稿，核对完工作内容再设为现场。')+'</p>'+
 '<label>场景配置<select id="combo"></select></label>'+field('newDate','测试日期 (UTC+08:00)',dated(beijing()),'date')+field('newModel','型号',copyMode?p.model:state.prefs.defaultModel)+field('newLocation','航天器所在位置','','text','list="locations"')+places()+'<div class="flex">'+field('phase','测试阶段',copyMode?p.stage:'')+field('serial','期号 / 器号',copyMode?p.serial:'')+'</div>'+formExtras(copyMode?p:{workspaceName:p.workspaceName}),
 async()=>{
  if(!text('newDate'))throw Error('请填写测试日期');
  if(!await send('new',{copy:!!copyMode,workspaceName:text('newSpace'),shift:text('newShift'),defaultTeam:text('newTeam'),teamOptions:teams(text('newTeamOptions')).join('、'),day:text('newDate'),model:text('newModel'),place:text('newLocation'),stage:text('phase'),serial:text('serial')},formRev))return false;
  platform.channel.postMessage({action:'visit',sid:state.sid})
 },'创建草稿');attachPresets(copyMode)
}
function schedule(opts){
 const rows=opts.ids.map(task);if(!rows.length||rows.includes(undefined))return note('任务已失效，请重新选择');
 const waiting=rows.filter(t=>t.start==null),missing=rows.filter(t=>!t.minutes),starts=rows.filter(t=>t.start!=null).map(t=>t.start);
 let entry;
 modal('排入时段 · '+rows.length+' 项','<p>已排任务按最早开始时间整体平移，保留间隔。待排任务按下方方式安排。共享时段仅计一次。</p>'+PulseEntry.placeholder+
 (missing.length?field('duration',missing.length+' 项缺少时长，统一补齐（分钟）','','number','min="1" max="1440"'):'')+
 (waiting.length?'<label>待排任务<select id="how"><option value="serial">按行序串行</option><option value="parallel">从起点并行</option></select></label>':'')+
 '<p>'+rows.map(t=>pad(t.source)+'　'+esc(t.name)+' · '+esc(times(t))).join('<br>')+'</p>',()=>{
  if(!text('base'))throw Error('请设置开始时刻');
  const duration=missing.length?Number(text('duration')):null;if(missing.length&&(!Number.isInteger(duration)||duration<=0||duration>1440))throw Error('请填写 1 至 1440 分钟的整数时长');
  return batch('plan',opts.ids,{start:entry.read(),parallel:$('how')?.value==='parallel',duration},formRev)
 },'应用到选中项');
 entry=PulseEntry.mount('base',opts.start??(starts.length?Math.min(...starts):510),{required:true})
}
function detailPanel(d){
 const list=d.ids?.map(task).filter(Boolean)||[];
 modal('任务详情 · '+esc(state.plan.day),'<p>'+esc(planLabel(state.plan))+' · R'+state.rev+'</p><label><input type="checkbox" id="following" '+(d.follow?'checked':'')+'> 跟随指挥端选择</label>'+list.map(describe).join('<hr>')+(list.length?'':'<p>此任务已不存在</p>'),null);
 $('following').onchange=()=>{activeOptions.follow=$('following').checked}
}
function audit(){
 modal('变更记录',state.log.map(x=>'<div class="log"><small>R'+x.rev+'　'+esc(x.at)+'　'+esc(x.actor||'')+'</small>'+esc(x.text)+(x.changes?.length?'<details><summary>查看变化</summary>'+x.changes.map(t=>'<div>'+pad(t.seq)+'　'+Object.keys(t.after).map(k=>esc(({start:'计划起点',minutes:'时长',status:'状态',actual:'实际开始',done:'完成时间'})[k]||k)+' '+esc(k==='status'?labels[t.before[k]]:k==='start'?hh(t.before[k]):t.before[k])+' → '+esc(k==='status'?labels[t.after[k]]:k==='start'?hh(t.after[k]):t.after[k])).join('，')+'</div>').join('')+'</details>':'')+'</div>').join('')||'暂无变更',null,true)
}
let targetGeneration=0,detailPolling=false;
async function retarget(d){
 if(dirty&&!await switchable())return;
 activeOptions=d;
 const gen=++targetGeneration;
 try{
  if(platform.tool!=='guide'||!d.about){
   // A lost initial GET used to leave a blank editor. Never retry commands,
   // re-open an old selection, or rebuild a form the user started editing.
   for(let attempt=0;gen===targetGeneration&&!dirty;attempt++){
    try{await loadNow(d.sid||'');break}
    catch(e){
     if(gen!==targetGeneration||dirty)return;
     if(platform.tool==='settings'||!(e.code==='TIMEOUT'||e.code>=500||e instanceof TypeError))throw e;
     note(I18n.language==='en'?'Could not load the task. Reconnecting…':'任务读取失败，正在重连…');
     await delay(Math.min(1300,175*2**Math.min(attempt,3))+Math.random()*90)
    }
   }
  }
 }
 catch(e){
  if(gen!==targetGeneration||dirty)return;
  if(platform.tool==='settings'){
   $('configPage').hidden=false;$('configPage').innerHTML='<aside><h2>软件设置</h2></aside><article><div class="settingsInner"></div></article>';
   connectionPanel($('configPage').querySelector('.settingsInner'));note(e.message);return
  }
  note(e.message);return
 }
 if(['settings','period','task','detail','audit'].includes(platform.tool))await PulseTime.ready;
 if(gen!==targetGeneration||dirty)return;
 switch(platform.tool){
  case 'settings':settingsPage(d.tab||'appearance');break;
  case 'plan':if(d.demo)replacePlan('demo');else newDay(d);break;
  case 'detail':detailPanel(d);break;
  case 'audit':audit();break;
  case 'period':schedule(d);break;
  case 'task':if(d.id&&!task(d.id))return note('任务已删除');edit(d.id?task(d.id):null,d.at);break;
  case 'importer':openImport();break;
  case 'exporter':doExport();break;
  case 'guide':window.aboutMode=d.about;window.renameTool?.(d.about?'关于':'使用说明');document.body.classList.toggle('version-view',!!d.about);if(d.about){modal('关于', '<div id="versionCard"></div>',null);$('cancel').hidden=true;AIT.about($('versionCard'),closeWorkspaceDialog,platform.desktop?()=>platform.run('projectsite'):undefined)}else{$('cancel').hidden=false;showHelp()}break;
  case 'position':positionDialog(task(d.id));break
 }
}
function initWorkspace(){
 $('railToggle').onclick=()=>panel('rail');$('detailsToggle').onclick=()=>panel('inspector');$('inspectorClose').onclick=()=>panel('inspector',false);
 for(const k of ['rail','inspector'])panel(k,!PulseView.compact());
 api('/api/window').then(x=>{for(const k of ['rail','inspector'])panel(k,!PulseView.compact()&&x[k]!==false);window.panelsReady=true}).catch(()=>{});
 $('railProfile').onclick=()=>handleMenu('presets');$('railSettings').onclick=()=>handleMenu('appearance');$('railImport').onclick=()=>handleMenu('load');
 $('folder').onchange=$('dayFilter').oninput=listDays;$('newDay').onclick=()=>platform.open('plan');
 $('navBack').onclick=()=>{if(trailPos)visit(historyTrail[--trailPos],true)};$('navForward').onclick=()=>{if(trailPos+1<historyTrail.length)visit(historyTrail[++trailPos],true)};
 $('appName').onclick=$('meta').onclick=()=>platform.open('settings',{tab:'plan'});
 $('clockEdit').onclick=()=>platform.open('settings',{tab:'clock'});$('load').onclick=()=>platform.open('importer');$('save').onclick=()=>platform.open('exporter');
 $('add').onclick=()=>editWindow(null);$('logBtn').onclick=()=>platform.open('audit');
 $('undo').onclick=()=>send('undo');$('redo').onclick=()=>send('redo');$('arrange').onclick=()=>period([...selection]);$('align').onclick=()=>batch('align');$('setStatus').onclick=e=>statusAt(e.currentTarget,[...selection]);
 $('selectedCount').onclick=()=>selectAll(false);
 $('chart').onclick=clickChart;$('chart').ondblclick=e=>{const t=getRow(e.target);if(t&&e.target.closest('.namecell')&&!e.target.closest('button,input')){focusId=t.id;PulseTools.open('details');renderDetails()}};
 $('chart').onpointerdown=startDrag;$('chart').onpointermove=moveDrag;$('chart').onpointerup=commitDrag;$('chart').onpointercancel=cancelDrag;$('chart').onkeydown=keysChart;
 $('chart').onscroll=dismiss;window.addEventListener('blur',cancelDrag);
 window.addEventListener('resize',()=>{if(PulseView.compact()&&!$('rail').inert&&!$('inspector').inert)panel('inspector',false)});
 document.addEventListener('pointerdown',e=>{if(PulseView.compact()&&!e.target.closest('aside,#detailsToggle,#railToggle,#dropdown')){panel('rail',false);panel('inspector',false)}});
 $('linkInfo').onclick=()=>platform.open('settings',{tab:'connect'});
 api('/api/connection').then(d=>{$('linkInfo').textContent=d.remote?'中心 · '+(d.person||'待配对'):'单机模式　·　连接与协同'}).catch(()=>{});
 platform.channel.onmessage=e=>{if(e.data.action==='visit')visit(e.data.sid);if(e.data.action==='reload')location.reload()};
 if(!platform.tool){openImport=()=>platform.open('importer');watch()}
}
document.oncontextmenu=context;document.addEventListener('keydown',shortcuts);
if(platform.tool){
 document.addEventListener('input',e=>{
  if(e.target.closest('.zoneControl')||e.target.id==='entryMode')return;
  // Selection and live preferences have no pending form to save.
  if(e.target.closest('dialog,.pv-hall')||e.target.type==='file'||e.target.matches('#following,#pulse-lang,#pv-language,#pv-priority,[data-pv],.pv-profile-list input'))return;
  markDirty(true)
 });
 document.addEventListener('click',e=>{if(e.target.closest('[data-team]'))markDirty(true)});
 window.retarget=retarget;
 platform.channel.onmessage=e=>{if(platform.tool==='detail'&&activeOptions.follow&&e.data.action==='selection')retarget({...e.data,follow:true})};
 retarget(activeOptions);
 if(['detail','audit'].includes(platform.tool))setInterval(async()=>{
  if(detailPolling||!state||dirty)return;
  const gen=targetGeneration;
  detailPolling=true;
  try{
   const d=await api('/api/state?sid='+encodeURIComponent(scoped));
   if(gen===targetGeneration&&!dirty&&state&&(d.rev!==state.rev||d.run!==state.run)){
    accept(d,true);
    if(platform.tool==='audit')audit();else detailPanel(activeOptions)
   }
  }catch{}finally{detailPolling=false}
 },1500)
}else initWorkspace();
