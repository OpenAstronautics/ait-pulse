'use strict';
const $=id=>document.getElementById(id),safe=v=>String(v??'').replace(/[&<>"']/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[c]));
const table=(head,rows)=>'<table><thead><tr>'+head.map(a=>'<th>'+a+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr>'+r.map(x=>'<td>'+x+'</td>').join('')+'</tr>').join('')+'</tbody></table>';
let timer,initialized=false,refreshing=false,starting=false,paused=false;
const text=(id,t)=>$(id).textContent=t;
function note(s){clearTimeout(timer);$('toast').hidden=false;text('toast',s);timer=setTimeout(()=>$('toast').hidden=true,3400)}
async function api(path,d){
 const r=await fetch('/api/'+path,{method:'POST',cache:'no-store',headers:{'X-Pulse':platform.grant,'Content-Type':'application/json'},body:JSON.stringify(d)});
 const x=await r.json();if(!r.ok)throw Error(x.error||'请求失败');return x
}
$('aboutManager').onclick=platform.about
AIT.skin($('skinPicker'),platform.local.controlTheme||'system',async v=>{if(await platform.savePrefs({controlTheme:v}))AIT.skin($('skinPicker'),v,changeSkin)})
async function changeSkin(v){if(await platform.savePrefs({controlTheme:v}))AIT.skin($('skinPicker'),v,changeSkin)}
$('tabs').insertAdjacentHTML('beforeend','<small>关闭窗口将隐藏到托盘</small><button id="exitManager">退出管理端</button>')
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
  for(const k of ['bind','port','interval','retention'])$(k).value=x.config[k];initialized=true
 }
 $('terminalRows').innerHTML=table(['身份','终端','角色','连接','已渲染版本 / 页码','操作'],x.users.map(t=>[safe(t.person),safe(t.terminal),safe(roles[t.role])+(t.temp?' · 临时':''),t.online?'在线':'离线',t.screens.map(s=>safe('R'+s.rev+' · '+s.page+(s.visible?'':'（后台）'))).join('<br>')||'—','<button data-revoke="'+safe(t.id)+'">撤销授权</button>']));
 AIT.records($('planRows'),x.plans.map(t=>({
  id:t.sid,title:[t.workspaceName,t.day,t.model,t.place].filter(Boolean).join(' · '),
  detail:({live:'正在指挥',draft:'草稿',old:'历史',archived:'已归档',trash:'回收站'})[t.kind]+'　R'+t.rev+'　'+t.count+' 项，未完成 '+t.left+' 项',
  actions:t.kind==='live'?[]:[...(t.kind==='draft'?[{id:'inspect',label:'任务'}]:[]),...(['archived','trash'].includes(t.kind)?[{id:'recoverPlan',label:'还原'}]:[{id:'filePlan',label:'归档'}]),...(t.kind==='trash'?[]:[{id:'trashPlan',label:'移入回收站'}])]
 })),async (sid,action)=>{
  if(action==='inspect')return refresh('inspectPlan',{sid})
  if(action==='trashPlan'&&!await I18n.confirm('移入回收站？可以还原。'))return
  refresh('managePlan',{action,sid,rev:x.plans.find(t=>t.sid===sid).rev,request:crypto.randomUUID()})
 })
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
  const data=await api('admin',{op,...d});if(paused||starting)return;render(data);if(op==='configure')note('已保存，停止再启动服务后应用')}
 catch(e){if(paused||starting)return;if(['inspectPlan','manageTask','managePlan'].includes(op)){note(e.message);return}text('diagnose',diagnostics(serviceReady?'连接已中断':'尚未就绪'));tray('wait');if(op==='summary'){serviceReady=false;enableActions(false);$('serviceStart').disabled=false}$('warning').hidden=false;text('warning',e.message+'　请检查进程、端口和用户中心日志。');text('connection','管理连接未就绪')}
 finally{refreshing=false}
}
document.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>{
 for(const el of document.querySelectorAll('[data-view]')){el.classList.toggle('active',b===el);$(el.dataset.view).hidden=b!==el}
 if(b.dataset.view!=='users')$('clearCode').click();refresh()
});
async function copy(s){try{await navigator.clipboard.writeText(s);note('已复制')}catch{note('请手工选择并复制')}}
$('copyPin').onclick=()=>copy($('pinText').value);$('copyCode').onclick=()=>copy($('pairCode').value);$('copyDiag').onclick=()=>copy($('diagnose').textContent);
$('clearCode').onclick=()=>{$('pairCode').value='';$('issued').hidden=true};
$('configure').onclick=()=>refresh('configure',Object.fromEntries(['bind','port','interval','retention'].map(k=>[k,$(k).value])));
$('issue').onclick=()=>{if(!$('person').value.trim())return note('请输入姓名或岗位');$('clearCode').click();refresh('issue',{person:$('person').value,role:$('role').value})};
$('backupNow').onclick=()=>refresh('backup');$('refresh').onclick=()=>refresh();
document.addEventListener('click',async e=>{
 const d=e.target.dataset;
 if(d.revoke&&await I18n.confirm('撤销此终端授权并断开访问？'))refresh('revoke',{id:d.revoke});
 if(d.restore&&await I18n.confirm('已暂停所有指挥操作？恢复将替换整个测试库。恢复前会创建快照。\n'+d.restore))refresh('restore',{file:d.restore})
});

function stopped(message){tray('stopped');
 $('taskPanel').hidden=true;$('taskRows').replaceChildren();paused=true;initialized=false;text('connection','中心已停止');text('serviceState',message);
 text('running','');$('pinText').value='';$('clearCode').click();$('warning').hidden=true;
 serviceReady=false;AIT.records($('planRows'),[],()=>{})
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
   while(performance.now()-start<40000){
    if(await centerReady()){
     render(await api('admin',{op:'summary'}));return
    }
    if(performance.now()-start>6500){
     const proc=await api('service',{cmd:'query'})
     if(!proc.running)throw Error('中心进程未启动。请检查端口占用及用户中心日志。')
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
startCenter();document.querySelector('[data-view]').click();setInterval(()=>refresh(),4500);
