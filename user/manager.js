'use strict';
const $=id=>document.getElementById(id),safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const table=(head,rows)=>'<table><thead><tr>'+head.map(a=>'<th>'+a+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
let timer,initialized=false,refreshing=false,starting=false,paused=false;
const text=(id,t)=>$(id).textContent=t;
function note(s){clearTimeout(timer);$('toast').hidden=false;text('toast',s);timer=setTimeout(()=>$('toast').hidden=true,3400)}
async function api(path,d){
 // A stalled socket must release the readiness and refresh guards.
 const polling=(path==='admin'&&d?.op==='summary')||(path==='service'&&d?.cmd==='readiness');
 const r=await fetch('/api/'+path,{method:'POST',signal:AbortSignal.timeout(polling?12000:90000),cache:'no-store',headers:{'X-Pulse':platform.grant,'Content-Type':'application/json'},body:JSON.stringify(d)});
 const x=await r.json();if(!r.ok)throw Error(x.error||'请求失败');return x
}
$('aboutManager').onclick=platform.about
AIT.skin($('skinPicker'),platform.local.controlTheme||'system',async v=>{if(await platform.savePrefs({controlTheme:v}))AIT.skin($('skinPicker'),v,changeSkin)})
async function changeSkin(v){if(await platform.savePrefs({controlTheme:v}))AIT.skin($('skinPicker'),v,changeSkin)}
$('exitManager').onclick=()=>platform.run('quitmanager')
let trayLast='',serviceReady=false
const startedAt=Date.now()
function tray(state){if(state!==trayLast){trayLast=state;platform.run('traystatus',state)}}
function diagnostics(status){
 return ['AIT Pulse Server '+AIT.version,$('elevate')?'系统服务':'用户会话','管理连接 · '+status,'检查时间 UTC '+new Date().toISOString()].join('\n')
}
text('diagnose',diagnostics('正在检查'))
function enableActions(ready){
 for(const key of ['issue','configure','backupNow','serviceStop'])$(key).disabled=!ready
}
async function centerReady(){
 const state=await api('service',{cmd:'readiness'});
 return state.ready===true
}
const ML=(zh,en)=>I18n.language==='en'?en:zh;
const PHASE_LABELS={idle:['尚未开始','Not started'],draft:['草稿','Draft'],running:['进行中','Running'],paused:['已暂停','Paused'],ended:['已结束','Ended'],aborted:['异常终止','Aborted']};
function phaseText(lifecycle){const phase=lifecycle?.phase||'idle';return ML(...(PHASE_LABELS[phase]||PHASE_LABELS.idle))}
function applyManagerLocale(){for(const el of document.querySelectorAll('[data-manager-zh][data-manager-en]'))el.textContent=ML(el.dataset.managerZh,el.dataset.managerEn);
 for(const [id,zh,en] of [['storageToArchives','查看场次档案','View session archives'],['storageToBackup','查看备份与恢复','View backup and recovery']]){const el=$(id);if(el)el.textContent=ML(zh,en)}
 if(window.lastManagerSummary){renderPlanOverview(window.lastManagerSummary);renderPlanCollections(window.lastManagerSummary)}
}
window.addEventListener('pulse-locale',applyManagerLocale);
function archiveAction(){const b=document.querySelector('#tabs [data-view="archive"][data-archive-tab="archives"]');b?.click()}
if(window.PulseSessionArchive?.bind)PulseSessionArchive.bind(api);
function renderPlanOverview(x){
 window.lastManagerSummary=x;
 const live=x.plans.find(p=>p.kind==='live');
 const current=$('liveSessionCard'),action=$('sessionActionPanel');
 current.replaceChildren();
 if(!live){current.textContent=ML('中心尚无在线场次。','There is no live session in the center.');action.hidden=true;return}
 const line=document.createElement('div');line.className='adminSessionTitle';
 const title=document.createElement('strong');title.textContent=[live.day,live.model,live.place].filter(Boolean).join(' · ');
 const badge=document.createElement('span');badge.className='adminSessionPhase';badge.textContent=phaseText(live.lifecycle);
 line.append(title,badge);current.append(line);
 const facts=document.createElement('p');facts.textContent=`R${live.rev} · ${live.count} ${ML('项任务','tasks')} · ${live.left} ${ML('项未完成','unfinished')}`;current.append(facts);
 if(live.lifecycle?.startedAt||live.lifecycle?.endedAt){const stamp=document.createElement('p');stamp.textContent=[live.lifecycle?.startedAt&&`${ML('开始','Started')} ${live.lifecycle.startedAt}`,live.lifecycle?.endedAt&&`${ML('结束','Ended')} ${live.lifecycle.endedAt}`].filter(Boolean).join(' · ');current.append(stamp)}
 if(live.lifecycle?.reason){const reason=document.createElement('p');reason.className='adminSessionReason';reason.textContent=`${ML('说明','Reason')} ${live.lifecycle.reason}`;current.append(reason)}
 const help=document.createElement('p');help.textContent=ML('本页用于监看场次与应急处理。测试计划的发布、任务编辑和常规结束由总指挥操作。','Use this page to monitor the session and handle emergencies. Control manages plan publication, task editing, and normal completion.');current.append(help);
 const actions=document.createElement('div');actions.className='adminInlineActions';
 const out=document.createElement('button');out.type='button';out.textContent=ML('导出当前场次 SQLite','Export current session SQLite');out.hidden=!live.lifecycle?.phase||live.lifecycle.phase==='idle';out.onclick=async()=>{try{await PulseSessionArchive.downloadLive()}catch(e){note(e.message)}};actions.append(out);
 for(const [id,zh,en] of live.lifecycle?.phase==='running'?[['pause','应急暂停','Emergency pause'],['finish','结束测试','Finish test'],['abort','异常终止','Abort test']]:live.lifecycle?.phase==='paused'?[['resume','继续测试','Resume test'],['finish','结束测试','Finish test'],['abort','异常终止','Abort test']]:[]){
  const btn=document.createElement('button');btn.type='button';btn.textContent=ML(zh,en);btn.dataset.lifecycleAction=id;actions.append(btn)
 }
 current.append(actions);
 action.hidden=!action.dataset.action;
}
function renderPlanCollections(x){
 const plans=x.plans.filter(t=>t.kind!=='trash');
 const history={live:ML('当前现场','Current live'),draft:ML('草稿','Draft'),old:ML('历史','History'),archived:ML('已归档','Archived')};
 AIT.records($('planRows'),plans.map(t=>({
  id:t.sid,title:[t.workspaceName,t.day,t.model,t.place].filter(Boolean).join(' · '),
  detail:(history[t.kind]||t.kind)+' · '+phaseText(t.lifecycle)+' · R'+t.rev+' · '+t.count+' '+ML('项任务','tasks')+' · '+t.left+' '+ML('项未完成','unfinished'),
  actions:t.kind==='live'?[]:[...(t.kind==='draft'?[{id:'inspect',label:ML('任务','Tasks')}]:[]),...(t.kind==='archived'?[{id:'recoverPlan',label:ML('还原','Restore')}]:[{id:'filePlan',label:ML('归档计划','Archive plan')}]),{id:'trashPlan',label:ML('移入回收站','Move to recycle bin')}]
 })),async (sid,action)=>{
  if(action==='inspect')return refresh('inspectPlan',{sid});
  if(action==='trashPlan'&&!await I18n.confirm(ML('将这份非现场计划移入回收站？','Move this non-live plan to the recycle bin?')))return;
  refresh('managePlan',{action,sid,rev:x.plans.find(t=>t.sid===sid).rev,request:crypto.randomUUID()})
 });
 AIT.records($('trashRows'),x.plans.filter(t=>t.kind==='trash').map(t=>({
  id:t.sid,title:[t.day,t.model,t.place].filter(Boolean).join(' · '),
  detail:'R'+t.rev+' · '+t.count+' '+ML('项任务','tasks'),actions:[{id:'recoverPlan',label:ML('还原到计划','Restore to plans')}]
 })),(sid,action)=>refresh('managePlan',{action,sid,rev:x.plans.find(t=>t.sid===sid).rev,request:crypto.randomUUID()}));
}
async function transitionSession(action,reason=''){
 const live=window.lastManagerSummary?.plans?.find(p=>p.kind==='live');if(!live)throw Error(ML('没有在线场次','No live session'));
 return refresh('session-transition',{action,reason,sid:live.sid,rev:live.rev,request:crypto.randomUUID()})
}
function lifecycleForm(action){
 const box=$('sessionActionPanel'),live=window.lastManagerSummary?.plans?.find(p=>p.kind==='live');if(!live)return;
 const labels={pause:ML('应急暂停','Emergency pause'),resume:ML('继续测试','Resume test'),finish:ML('结束测试','Finish test'),abort:ML('异常终止','Abort test')};
 box.replaceChildren();box.dataset.action=action;box.hidden=false;
 const h=document.createElement('h3');h.textContent=labels[action];box.append(h);
 const summary=document.createElement('p');summary.textContent=ML('仅对当前场次生效，操作将同步到所有指挥端和看板。','This changes the current session and synchronizes with all Control and Board clients.');box.append(summary);
 if(action==='finish'){const p=document.createElement('p');p.className='adminWarning';p.textContent=ML('请先处置进行中的任务和程序序列。服务器会在提交时再次检查。','Resolve running tasks and program sequences first. The server checks again before committing.');box.append(p)}
 const label=document.createElement('label');label.textContent=ML('操作原因（必填）','Reason (required)');
 const field=document.createElement('textarea');field.rows=3;field.maxLength=1000;field.required=true;field.placeholder=ML('请填写操作原因（必填）','Enter the reason (required)');label.append(field);box.append(label);
 const buttons=document.createElement('div');buttons.className='adminInlineActions';
 const cancel=document.createElement('button');cancel.type='button';cancel.textContent=ML('取消','Cancel');cancel.onclick=()=>{box.hidden=true;box.dataset.action='';box.replaceChildren()};
 const confirm=document.createElement('button');confirm.type='button';confirm.className='main';confirm.textContent=ML('确认','Confirm');confirm.onclick=async()=>{
  if(!field.value.trim()){field.setCustomValidity(ML('请填写操作原因','Please provide a reason'));field.reportValidity();return}
  confirm.disabled=true;const ok=await transitionSession(action,field.value.trim());confirm.disabled=false;
  if(ok){box.hidden=true;box.dataset.action='';box.replaceChildren();note(ML('场次状态已更新','Session status updated'))}
 };field.oninput=()=>field.setCustomValidity('');buttons.append(cancel,confirm);box.append(buttons);field.focus()
}
document.addEventListener('click',event=>{const trigger=event.target.closest('[data-lifecycle-action]');if(trigger)lifecycleForm(trigger.dataset.lifecycleAction)});
function render(x){
 serviceReady=true;tray('ready')
 text('serviceState','当前用户的中心正在运行。关闭此窗口不影响联动。')
 enableActions(true)
 $('serviceStart').disabled=true
 const roles={lead:'总指挥',operator:'协同指挥',viewer:'只读看板'};
 const online=x.users.filter(t=>t.online).length;
 $('warning').hidden=true;
 text('connection','中心运行中　·　R'+x.rev+'　·　'+online+' 台在线');
 const addrs=x.bind==='0.0.0.0'?['127.0.0.1',...x.addresses]:[x.bind];
 const info='启动时间　'+x.boot+'　　版本 '+x.version+'\n'+addrs.map(h=>'https://'+h+':'+x.port+'/board').join('\n');
 text('running',info);$('pinText').value=x.pin;
 if(!initialized){
  $('bind').innerHTML=[...new Set(['127.0.0.1',...x.addresses,'0.0.0.0',x.config.bind])].map(s=>'<option value="'+safe(s)+'">'+safe(s)+(s==='127.0.0.1'?'（仅本机）':s==='0.0.0.0'?'（所有网卡）':'')+'</option>').join('');
  for(const k of ['bind','port','interval','retention','mode','label','domain'])$(k).value=x.config[k]
  $('mdns').checked=x.config.mdns
  $('domains').value=(x.config.domains||[]).join('\n')
  updateMode();if(typeof renderAccessModes==='function')renderAccessModes(x.config);initialized=true
 }
 renderAccess(x,roles);
 if(window.PulseSessionArchive?.setCurrent)PulseSessionArchive.setCurrent(x);
 $('terminalRows').innerHTML=table(['身份','终端','角色','连接','已渲染版本 / 页码','操作'],x.users.map(t=>[safe(t.person),safe(t.terminal),safe(roles[t.role])+(t.temp?' · 临时':''),t.online?'在线':'离线',t.screens.map(s=>safe('R'+s.rev+' · '+s.page+(s.visible?'':'（后台）'))).join('<br>')||'—','<button data-revoke="'+safe(t.id)+'">撤销授权</button>']));
 renderPlanOverview(x);renderPlanCollections(x);
 const panel=$('taskPanel'),ins=x.inspection
 if(ins){
  panel.hidden=false;panel.dataset.sid=ins.sid;panel.dataset.rev=ins.rev
  const day=x.plans.find(t=>t.sid===ins.sid)
  text('taskHeading',[day.day,day.model,'草稿任务 · R'+ins.rev].filter(Boolean).join('　'))
  const box=$('taskRows');box.replaceChildren()
  for(const [kind,label] of [['draft','未执行'],['archived','已归档'],['trash','回收站'],['protected','受保护']]){
   const rows=ins.rows.filter(r=>r.kind===kind);if(!rows.length)continue
   const group=document.createElement('fieldset'),heading=document.createElement('legend')
   heading.textContent=label+' · '+rows.length;group.append(heading);box.append(group)
   if(kind!=='protected'){
    const all=document.createElement('button');all.textContent='全选 / 取消'
    all.onclick=()=>{const value=!!group.querySelector('input:not(:checked)');for(const el of group.querySelectorAll('input'))el.checked=value};group.append(all)
    for(const [action,title] of (kind==='draft'?[['fileTask','归档'],['delete','移入回收站']]:[['restoreTask','还原']])){
     const button=document.createElement('button');button.textContent=title
     button.onclick=async()=>{
      const ids=Array.from(group.querySelectorAll('input:checked'),el=>el.value)
      if(!ids.length)return note('请勾选任务')
      if(action==='delete'&&!await I18n.confirm('将选中任务移入回收站？'))return
      refresh('manageTask',{action,sid:ins.sid,rev:ins.rev,ids,request:crypto.randomUUID()})
     };group.append(button)
    }
   }
   for(const row of rows){
    const line=document.createElement('label');line.className='draftLine'
    if(kind!=='protected'){const c=document.createElement('input');c.type='checkbox';c.value=row.id;line.append(c)}
    line.append(document.createTextNode(row.source+'　'+row.name));group.append(line)
   }
  }
  panel.scrollIntoView({block:'nearest'})
 }else if(!x.plans.some(t=>t.sid===panel.dataset.sid&&t.kind==='draft'&&String(t.rev)===panel.dataset.rev)){panel.hidden=true;$('taskRows').replaceChildren()}
 $('files').innerHTML=table(['备份文件','操作'],x.backups.map(f=>[safe(f),'<button data-restore="'+safe(f)+'">恢复此快照…</button>']));
 text('backupStatus',x.backupError?'备份失败 · '+x.backupError:'已保留 '+x.backups.length+' 份备份');
 $('logRows').innerHTML=table(['北京时间','操作者','版本','变更'],x.events.map(t=>[safe(t.at),safe(t.actor),'R'+t.rev,safe(t.text)]));
 $('auditRows').innerHTML=table(['北京时间','事件'],x.audit.map(t=>t.map(safe)));
 text('diagnose',diagnostics('在线')+'\n终端　'+online+' / '+x.users.length+' 在线\n现场　R'+x.rev+'\n备份　'+x.backups.length+' 份　'+(x.backupError?'最近备份失败':'正常'));
 if(x.code){$('pairCode').value=x.code;$('issued').hidden=false}
 if(x.created)note('备份校验通过 · '+x.created)
}
async function refresh(op='summary',d={}){
 if(starting||paused||(!serviceReady&&op!=='summary')||(refreshing&&op==='summary'))return;
 refreshing=true;
 try{
  // Also gate background retries after a timeout or an unexpected process exit.
  if(!serviceReady&&(!(await centerReady())||paused||starting))return;
  const data=await api('admin',{op,...d});if(paused||starting)return;render(data);if(op==='configure')note(data.pending?'网络设置已保存，重启后生效':data.changed?'设置已应用':'设置没有变化');return true}
 catch(e){if(paused||starting)return;if(['inspectPlan','manageTask','managePlan','session-transition'].includes(op)){note(e.message);return}text('diagnose',diagnostics(serviceReady?'连接已中断':'尚未就绪'));tray('wait');if(op==='summary'){clearAccess();serviceReady=false;enableActions(false);$('serviceStart').disabled=false}$('warning').hidden=false;text('warning',e.message+'　请检查进程、端口和用户中心日志。');text('connection','管理连接未就绪')}
 finally{refreshing=false}
}
initAccess();
document.querySelectorAll('#tabs [data-view]').forEach(b=>b.onclick=()=>{
 for(const el of document.querySelectorAll('#tabs [data-view]')){
  const active=b===el;
  el.classList.toggle('active',active);
  el.setAttribute('aria-current',active?'page':'false');
  const panel=$(el.dataset.view);if(panel)panel.hidden=el.dataset.view!==b.dataset.view;
 }
 document.querySelector('.adminBody main').scrollTop=0;
 if(b.dataset.view!=='users')$('clearCode').click();
 if(b.dataset.view==='archive'&&window.PulseSessionArchive){
  if(!$('archive').dataset.mounted){PulseSessionArchive.mount($('archive'),api);$('archive').dataset.mounted='true'}
  else PulseSessionArchive.refresh?.();
  PulseSessionArchive.go?.(b.dataset.archiveTab||'current');
 }
 if(b.dataset.view==='storage'&&window.PulseSessionArchive)PulseSessionArchive.renderStorageSummary?.($('storageSummary')).catch(e=>note(e.message));
 refresh()
});
async function copy(s){try{await navigator.clipboard.writeText(s);note('已复制')}catch{note('请手工选择并复制')}}
$('storageToArchives').onclick=archiveAction;$('storageToBackup').onclick=()=>document.querySelector('#tabs [data-view=backup]').click();
$('archiveRecovery').onclick=()=>{archiveAction();PulseSessionArchive.go('trash')};
 $('copyPin').onclick=()=>copy($('pinText').value);$('copyCode').onclick=()=>copy($('pairCode').value);$('copyDiag').onclick=()=>copy($('diagnose').textContent);
$('clearCode').onclick=()=>{$('pairCode').value='';$('issued').hidden=true};
$('configure').onclick=saveAccess;
$('saveBackupPolicy').onclick=async()=>{
 if(!activeCenter?.config)return;
 if(!$('interval').reportValidity()||!$('retention').reportValidity())return;
 const saved=await refresh('backup-policy',{interval:Number($('interval').value),retention:Number($('retention').value)});
 if(saved)note(I18n.t('备份策略已保存'))
};
$('issue').onclick=()=>{if(!$('person').value.trim())return note('请输入姓名或岗位');$('clearCode').click();refresh('issue',{person:$('person').value,role:$('role').value})};
$('backupNow').onclick=()=>refresh('backup');$('refresh').onclick=()=>refresh();
document.addEventListener('click',async e=>{
 const d=e.target.dataset;
 if(d.revoke&&await I18n.confirm('撤销此终端授权并断开访问？'))refresh('revoke',{id:d.revoke});
 if(d.restore&&await I18n.confirm('已暂停所有指挥操作？恢复将替换整个测试库。恢复前会创建快照。\n'+d.restore))refresh('restore',{file:d.restore})
});

function stopped(message){clearAccess();tray('stopped');
 $('taskPanel').hidden=true;$('taskRows').replaceChildren();paused=true;initialized=false;text('connection','中心已停止');text('serviceState',message);
 text('running','');$('pinText').value='';$('clearCode').click();$('warning').hidden=true;
 serviceReady=false;window.lastManagerSummary=null;AIT.records($('planRows'),[],()=>{});AIT.records($('trashRows'),[],()=>{});
 $('liveSessionCard').textContent=ML('用户中心已停止。','User center stopped.');$('sessionActionPanel').hidden=true;$('sessionActionPanel').replaceChildren();
 for(const key of ['terminalRows','files','auditRows','logRows','diagnose'])$(key).textContent='';
 text('diagnose',diagnostics('服务已停止或未就绪'));
 enableActions(false);
 $('serviceStart').disabled=false
}
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function startCenter(){
 if(starting)return;
 starting=true;paused=false;serviceReady=false;enableActions(false);$('serviceStart').disabled=true;$('serviceQuery').disabled=true;
 text('connection','中心启动中…');text('serviceState','正在检查当前用户的中心进程。');
 try{
   const info=await api('service',{cmd:'query'});
   if(!info.running&&await platform.run('startcenter')==='error')throw Error('进程启动失败。');
   const start=performance.now()
   while(performance.now()-start<150000){
    if(await centerReady()){
     render(await api('admin',{op:'summary'}));return
    }
    if(performance.now()-start>6500){
     const proc=await api('service',{cmd:'query'})
     // The CPython child may still be importing modules before center.lock exists.
     if(!proc.running&&(info.running||await platform.run('centerprocess')==='exited'))throw Error('中心进程未启动。请检查端口占用及用户中心日志。')
     text('connection','进程已启动，正在等待中心应答…')
    }
    await wait(350)
   }
   throw Error('中心暂未应答，正在自动重试。请检查端口及用户中心日志。')
 }catch(e){
   paused=false;serviceReady=false;tray('wait')
   text('connection','中心未就绪');text('serviceState',e.message)
   text('diagnose',diagnostics('启动未完成，正在重试'))
   $('serviceStart').disabled=false
 }
 finally{starting=false;$('serviceQuery').disabled=false}
}
$('serviceStart').onclick=startCenter;
$('serviceQuery').onclick=async()=>{
 try{const x=await api('service',{cmd:'query'});if(!x.running)stopped(x.text);else{paused=false;text('serviceState',x.text);await refresh()}}
 catch(e){note(e.message)}
};
$('serviceStop').onclick=async()=>{
 if(starting||!serviceReady)return;
 if(!await I18n.confirm('停止用户中心会中断所有远程指挥和大厅，继续？'))return;
 paused=true;$('serviceStop').disabled=true;
 try{
   await api('service',{cmd:'stop'});
   for(let i=0;i<55;i++){
    await wait(180);
    if(!(await api('service',{cmd:'query'})).running){
     stopped('中心已停止。需要继续联动时点“启动中心”。');return
    }
   }
   throw Error('等待停止超时，请检查进程。')
 }catch(e){paused=false;$('serviceStop').disabled=false;note(e.message);$('serviceQuery').click()}
};
document.oncontextmenu=e=>{if(!e.target.closest('input,textarea,pre,td'))e.preventDefault()};
startCenter();document.querySelector('[data-view]').click();applyManagerLocale();setInterval(()=>refresh(),4500);
