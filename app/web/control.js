'use strict';
const uid=()=>Date.now().toString(36)+'_'+Math.random().toString(36).slice(2);
const field=(id,label,value='',type='text',more='')=>'<label>'+label+'<input type="'+type+'" id="'+id+'" value="'+esc(value)+'" '+more+'></label>';
const btn=(id,label,info)=>'<button id="'+id+'" class="choice"><b>'+label+'</b><small>'+info+'</small></button>';
const text=id=>$(id).value.trim(),jsonClone=x=>JSON.parse(JSON.stringify(x));
function modal(title,html,callback,ok='保存',wide=false){
 action=callback;formRev=state?.rev||0;
 $('dialog').className=wide?'wide':'';$('heading').textContent=title;$('body').innerHTML=html;$('ok').hidden=!callback;$('ok').disabled=false;$('ok').textContent=ok;
 $('cancel').textContent=callback?'取消':'关闭';$('err').textContent='';$('shade').hidden=false;$('body').scrollTop=0;
}
function closeWorkspaceDialog(){
 if(writing)return;
 if(platform.tool){if(platform.desktop)platform.run('close');else window.close();return}
 action=null;$('shade').hidden=true;$('body').innerHTML=''
}
$('cancel').onclick=$('close').onclick=closeWorkspaceDialog;
$('ok').onclick=async()=>{
 const callback=action;if(!callback||writing)return;
 $('err').textContent='';$('ok').disabled=true;
 try{const done=await callback();if(callback===action&&done!==false)closeWorkspaceDialog()}catch(e){$('err').textContent=e.message}
 finally{if(callback===action)$('ok').disabled=false}
};
function clearFilter(){$('unit').value='';$('search').value='';$('filter').value='';chart()}
$('filter').innerHTML=opt('','全部状态')+labels.map((l,n)=>opt(n,l)).join('');
$('chartMode').onchange=()=>PulseView.set({layout:$('chartMode').value});
$('sortMode').onchange=()=>PulseView.set({sort:$('sortMode').value});
$('filter').onchange=$('unit').onchange=$('zoom').onchange=chart;$('search').oninput=chart;
$('open').onclick=()=>{if(platform.desktop){platform.run('board');return}const b=window.open(platform.web?'/board?from=control':'/board','pulse_board_'+state.run,'popup,width=1330,height=825');if(!b)note('弹窗被阻止。请复制大屏控制中的地址，在新窗口打开。');else b.focus()};
$('meta').onclick=()=>{
 const p=state.plan;
 modal('计划信息','<label>套用场景配置<select id="combo"></select></label>'+field('ititle','大厅标题',p.title)+
 '<div class="flex">'+field('iday','日期',p.day,'date')+field('inumber','期号 / 器号',p.serial)+'</div><div class="flex">'+field('istage','测试阶段',p.stage)+field('imodel','型号',p.model||'')+'</div><div class="flex">'+field('iplace','航天器所在位置',p.place,'text','list="locations"')+places()+'</div>'+formExtras(p)+'<p>修改日期会调整全部任务的计划日。实际操作记录保留原时间。</p>',()=>{
  if(!text('iday')||!text('ititle'))throw Error('请填写日期和标题');
  return send('info',{day:text('iday'),model:text('imodel'),title:text('ititle'),serial:text('inumber'),stage:text('istage'),place:text('iplace'),workspaceName:text('newSpace'),defaultTeam:text('newTeam'),teamOptions:teams(text('newTeamOptions')).join('、'),shift:text('newShift')},formRev)
 })
 attachPresets(true,{model:'imodel',stage:'istage',place:'iplace',serial:'inumber'})
};
function clockDialog(slot){
 const html='<p>两个计时器独立运行，可手动校准、暂停和继续。关闭程序后仍按设定计时。</p>'+['device','elapsed'].map((id,k)=>{
  const c=state.clocks[id],seconds=clockSeconds(c);
  const total=k&&state.prefs.hours!==false
  return '<div class="clockset" ><h3>'+(k?'器上累计时间':'器时')+'　'+esc($(id).textContent)+'</h3><div class="flex">'+
   (total?'<input type="hidden" id="elapsedDay" value="0">':k?field(id+'Day','累计天数',Math.floor(seconds/86400),'number','min="0" max="1157407"'):field(id+'Day','器上日期（可空）',c&&(c.dated??(c.value>=86400))?new Date(seconds*1000).toISOString().slice(0,10):'','date'))+
   (total?field(id+'Val','总小时 : 分 : 秒',AIT.formatDuration(seconds),'text','placeholder="1234:56:07"'):field(id+'Val','时 : 分 : 秒',hms(seconds),'time','step="1"'))+'</div><div class="flex"><button class="main" data-clock="'+id+'" data-do="start">校准并运行</button><button data-clock="'+id+'" data-do="set">设置并暂停</button><button data-clock="'+id+'" data-do="toggle" '+(!c?'disabled':'')+'>'+(c&&c.running?'暂停':'继续')+'</button><button class="danger bare" data-do="reset" data-clock="'+id+'">清除</button></div></div>'
 }).join('');
 if(slot){
  slot.oninput=e=>{const row=e.target.closest('.clockset');if(row)row.dataset.dirty='true'};
  slot.innerHTML=html+'<div class="clockError" role="alert"></div>';
  formRev=state.rev
 }else modal('校准器时与器上累计时间',html,null);
 const errors=slot?slot.querySelector('.clockError'):document.getElementById('err');
 for(const button of (slot||$('body')).querySelectorAll('[data-clock]'))button.onclick=async()=>{
  const k=button.dataset.clock,op=button.dataset.do,old=state.clocks[k],val=text(k+'Val'),day=text(k+'Day');
  let data={key:k,running:op==='start'};
  if(op==='toggle')data.running=!old.running;
  else if(op==='reset'){if(!await I18n.confirm('清除此计时器？'))return;data.clear=true}
  else{
   if(!val){errors.textContent='请填写有效的时分秒';return}
   if(k==='elapsed'&&$('elapsedVal').type==='text'){
    try{data.value=AIT.parseDuration(val,99999999999);data.dated=false}catch{errors.textContent='总小时请输入 1234:56:07 格式，分钟、秒为 00–59';return}
   }else{
   const parts=val.split(':').map(Number);
   const days=k==='elapsed'?Number(day):(day?Date.parse(day+'T00:00:00Z')/86400000:0);
   if(!Number.isInteger(days)||days<0||days>1157407){errors.textContent='请输入非负天数，器上日期可填 1970 年以后的日期';return}
   data.dated=k==='device'&&!!day;
   data.value=days*86400+parts[0]*3600+parts[1]*60+(parts[2]||0)
   }
  }
  if(await send('clock',data,formRev)){formRev=state.rev;clocks();errors.textContent='';button.closest('.clockset').querySelector('h3').textContent=(k==='device'?'器时':'器上累计时间')+'　'+$(k).textContent;
   delete button.closest('.clockset').dataset.dirty;
   if(slot&&!slot.querySelector('[data-dirty]')&&!document.querySelector('.timeConfig form[data-dirty]'))toolClean();
   const toggle=button.closest('.clockset').querySelector('[data-do="toggle"]');toggle.disabled=!state.clocks[k];toggle.textContent=state.clocks[k]?.running?'暂停':'继续';note('已保存校时 R'+state.rev)}
 }
}
$('clockEdit').onclick=()=>clockDialog();
$('logBtn').onclick=()=>modal('变更记录',state.log.map(x=>'<div class="log"><small>R'+x.rev+'　'+esc(x.at)+'</small>'+esc(x.text)+'</div>').join('')||'<p>还没有变更。</p>',null);
$('undo').onclick=()=>{send('undo')};
$('viewBtn').onclick=()=>settingsPage('screen');
function edit(t=null,at=null){
 const list=state.plan.tasks,original=t&&list.find(x=>x.id===t.id);
 const g=original?list.filter(x=>x.id===t.id||t.group&&x.group===t.group):[];
 const frozen=g.some(protectedItem),shared=g.length>1;
 t=original||{name:'',team:state.plan.defaultTeam||'',note:'',start:at,minutes:30,short:''};
 const names=teams(t.team),all=[...new Set([...teams(state.plan.teamOptions),...names])];
 const sid=state.sid,run=state.run,combined=state.contract?.capabilities?.includes('task-edit-v2');
 const extended=combined||original&&state.contract?.capabilities?.includes('sequence-state');
 const fields=extended?PulseTools.taskFields(t,!original):null;
 let changes,initial,entry;
 function pane(name){
  if(!fields)return;
  $('taskEditor').dataset.active=name;
  for(const b of $('taskSections').querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.section===name))
 }
 function basic(){
  const selected=[...new Set([...Array.from($('teams').querySelectorAll('.chosen'),b=>b.dataset.team),...teams(text('extraTeams'))])];
  const team=selected.length===names.length&&selected.every(s=>names.includes(s))?t.team:selected.join('、');
  return {id:t.id,name:text('taskName'),short:text('shortName'),note:text('taskNote'),team,
   start:entry.read(),minutes:text('minutes')?Number(text('minutes')):null}
 }
 modal(original?'编辑工作内容':'新增工作内容',
  '<div id="taskEditor" data-active="plan" class="'+(fields?'has-fields':'')+'">'+
  (fields?'<div id="taskSections" role="group" aria-label="任务编辑"><button data-section="plan" aria-controls="taskPlan" aria-pressed="true">任务信息</button><button data-section="program" aria-controls="taskProgram" aria-pressed="false">程序与干涉</button></div>':'')+
  '<div class="task-columns"><section id="taskPlan"><h3>任务信息</h3>'+
  (shared?'<div class="note">本项与另 '+(g.length-1)+' 项共享时段。开始、时长、参加单位与备注按整组修改，名称和状态独立。</div>':'')+
  '<label>测试内容（可含原任务编号）<textarea id="taskName" rows="2" maxlength="2000">'+esc(t.name)+'</textarea></label>'+
  field('shortName','大厅简称（留空显示原工作内容）',t.short,'text','maxlength="180"')+
  PulseEntry.placeholder+
  (frozen?'<p>已锁定时段，请先核实并解锁。</p>':'')+
  '<b>参加单位</b>　<span class="muted">'+(all.length?'可多选分系统':'未设置名单，可在「场景配置」中添加')+'</span><div id="teams">'+all.map(x=>'<button class="'+(names.includes(x)?'chosen':'')+'" data-team="'+esc(x)+'">'+esc(x)+'</button>').join('')+'</div>'+
  field('extraTeams','临时参加单位','','text','maxlength="500" placeholder="可用顿号分隔，仅加入本任务"')+
  '<label>备注（按原计划保留，指挥端可见）<textarea id="taskNote" rows="2">'+esc(t.note)+'</textarea></label>'+
  (original?'<div class="flex"><button id="setLock">'+(t.locked?'解锁时段':'锁定时段')+'</button><button id="focusBoard">大屏定位</button>'+(shared?'<button id="detach">拆为独立时段</button>':'')+'<span class="spacer"></span><button class="danger bare" id="del">删除</button></div><p>UTC+08:00 · 实际开始 '+esc(t.actual||'—')+'　实际完成 '+esc(t.done||'—')+'</p>':'')+
  '</section>'+(fields?'<section id="taskProgram"><h3>程序状态、干涉与警告</h3>'+fields.html+'</section>':'')+'</div></div>',
  async()=>{
   if(sid!==state.sid||run!==state.run)throw Error('任务已更新，请关闭后重新打开。');
   let data;
   try{data=basic()}catch(e){pane('plan');throw e}
   function invalid(id,message){pane('plan');$(id).focus();throw Error(message)}
   if(!data.name)invalid('taskName','请输入工作内容');
   if(data.start!==null&&data.minutes===null)invalid('minutes','指定开始时也请给出时长');
   if($('minutes').validity.badInput||data.minutes!==null&&(!Number.isInteger(data.minutes)||data.minutes<1||data.minutes>1440))
    invalid('minutes','时长应为 1 至 1440 的整数');
   let extra;
   try{extra=changes?.()||{}}catch(e){pane('program');($('pv-teams').querySelector('input')||$('pv-scope')).focus();throw e}
   if(Object.keys(extra).length){
    // Metadata alone must never normalize a shared slot or change its schedule.
    if(original&&JSON.stringify(data)===initial&&at==null)return send('taskMeta',{id:t.id,changes:extra},formRev);
    if(!combined)throw Error('旧版中心不支持同时保存两部分，请分开修改或升级中心。');
    data.taskFields=extra
   }
   return send(original?'edit':'create',data,formRev)
  },original?'保存修改':'添加任务',true);
 $('dialog').classList.add('task-editor');
 if(fields){
  changes=fields.bind();
  for(const b of $('taskSections').querySelectorAll('button'))b.onclick=()=>{pane(b.dataset.section);$('err').textContent='';$('body').scrollTop=0};
  $('taskEditor').addEventListener('focusin',e=>{if(e.target.closest('#taskPlan,#taskProgram'))pane(e.target.closest('#taskPlan')?'plan':'program')})
 }
 entry=PulseEntry.mount('start',at??t.start,{frozen,duration:{value:t.minutes}});
 initial=JSON.stringify(basic());
 $('teams').onclick=e=>{if(e.target.tagName==='BUTTON')e.target.classList.toggle('chosen')};
 if(!original){const button=document.createElement('button');button.textContent='从项目库快速添加…';button.onclick=()=>PulseTools.openLibrary();$('taskPlan').querySelector('h3').after(button);$('taskName').focus();return}
 const single=async(op,params)=>{
  if(op!=='delete'&&typeof switchable==='function'&&!await switchable())return;
  if(await send(op,params,formRev))closeWorkspaceDialog()
 };
 $('setLock').onclick=()=>single('unlock',{id:t.id});$('focusBoard').disabled=state.kind!=='live';$('focusBoard').onclick=()=>single('screen',{focus:t.id});
 $('del').onclick=async()=>{if(await I18n.confirm('删除这项工作？'))single('delete',{id:t.id})};
 if($('detach'))$('detach').onclick=async()=>{if(await I18n.confirm('将本项放在组后，并独立调整时间？'))single('detach',{id:t.id})}
}
$('add').onclick=()=>edit();
$('arrange').onclick=()=>{
 let entry;
 modal('为待排任务指定起点','<p>只处理备注中明确写有串行或并行、已知时长且尚未安排的任务。已排时段保持不变。共享时段只排一次。</p>'+PulseEntry.placeholder+
 '<label><input type="checkbox" id="parallel"> 所有待排的并行项均从该起点开始</label><p>串行项按行序接在已读时段的最晚结束之后。此选项不判断分系统冲突，仍需指挥员在图上复核。</p><div id="suggest" class="note"></div>',
 ()=>send('arrange',{start:entry.read(),parallel:$('parallel').checked},formRev),'确认排入');
 entry=PulseEntry.mount('base',510,{required:true});
 const show=()=>{const g=groups().filter(t=>!timed(t)&&t.start==null&&t.minutes&&!t.entries.some(protectedItem));$('suggest').textContent='符合条件的串行时段 '+g.filter(t=>t.note.includes('串行')).length+' 个，勾选后同时排入的并行时段 '+g.filter(t=>t.note.includes('并行')).length+' 个。'};
 show()
};
async function mark(t,st){if(t&&state.kind==='live'&&PulseLifecycle.editable(state)&&t.status!==st&&!await send('status',{id:t.id,status:st}))chart()}
function getRow(el){return rowList[Number(el.closest('[data-row]')?.dataset.row)]}
function toggle(t){if(opened.has(t.group))opened.delete(t.group);else opened.add(t.group);chart()}
let suppressUntil=0;
$('chart').onchange=e=>{if(e.target.tagName==='SELECT')mark(getRow(e.target),Number(e.target.value))};
function clamp(x,min,max){return Math.min(max,Math.max(min,x))}
async function shiftRow(t,to,rev){return PulseView.move([t.id],to)}
function positionDialog(t){
 const i=state.sequence.indexOf(t.id),n=state.sequence.length;
 modal('调整两屏顺序','<div class="note">原序号 '+pad(t.source)+'　'+esc(t.name)+'</div><p>当前位于第 '+(i+1)+' 行，共 '+n+' 项。按完整列表定位，保持计划时段和原表序号不变。</p>'+
  '<div class="flex">'+[['置顶',1],['上移',Math.max(1,i)],['下移',Math.min(n,i+2)],['置底',n]].map(([label,pos])=>'<button data-pos="'+pos+'">'+label+'</button>').join('')+'</div>'+
  field('newPos','移至第几行',i+1,'number','min="1" max="'+n+'" step="1"')+'<p>移动后两屏进入手动排序。也可直接拖动行首，或聚焦行首后按 Alt + ↑ / ↓。</p>',
  ()=>{const to=Number(text('newPos'));if(!Number.isInteger(to)||to<1||to>n)throw Error('请填写第 1 至 '+n+' 行');return shiftRow(t,to-1,formRev)},'应用到两屏');
 for(const b of $('body').querySelectorAll('[data-pos]'))b.onclick=async()=>{if(await shiftRow(t,+b.dataset.pos-1,formRev))closeWorkspaceDialog()}
}
function startRow(e){
 if(e.button!==0||writing||drag)return;
 const bar=e.target.closest('.handle'),t=getRow(bar),from=state.sequence.indexOf(t.id);
 bar.setPointerCapture(e.pointerId);
 drag={sort:true,ids:selection.has(t.id)?[...selection]:[t.id],from,to:from,t,bar,y:e.clientY,rev:state.rev,pointer:e.pointerId,moved:false,valid:false};
}
function moveRow(e){
 const d=drag;if(!d||!d.sort)return;
 d.client=e.clientY;d.left=e.clientX;
 if(!d.moved&&Math.abs(d.client-d.y)<5)return;
 if(!d.moved){d.moved=true;d.bar.closest('.gridrow').classList.add('sorting')}
 const area=$('chart'),r=area.getBoundingClientRect(),bound=area.querySelector('.axis').getBoundingClientRect();
 d.valid=d.client>r.top-30&&d.client<r.bottom+30&&d.left>=r.left-10&&d.left<r.right+10;
 const y=clamp(d.client,bound.bottom+1,r.bottom-18);
 const target=document.elementFromPoint(r.left+55,y)?.closest('.gridrow[data-row]');
 d.line?.classList.remove('dropBefore','dropAfter');
 if(target&&d.valid){
  const id=target.dataset.id,idx=state.sequence.indexOf(id);
  const rect=target.getBoundingClientRect(),after=y>=rect.top+rect.height/2;
  d.to=state.sequence.slice(0,idx+(after?1:0)).filter(x=>!d.ids.includes(x)).length;
  if(d.to!==d.from||d.ids.length>1){d.line=target;target.classList.add(after?'dropAfter':'dropBefore')}
 }else d.valid=false;
 const guide=$('guide');guide.hidden=false;guide.textContent=d.valid?'两屏调序　'+(d.from+1)+' → '+(d.to+1)+' 行':'松开取消';
 guide.style.left=clamp(d.left+22,8,innerWidth-258)+'px';guide.style.top=clamp(d.client-51,5,innerHeight-58)+'px';
 cancelAnimationFrame(d.raf);
 const dy=d.client<bound.bottom+21?-10:d.client>r.bottom-32?10:0;
 if(dy&&d.valid)d.raf=requestAnimationFrame(()=>{if(drag===d){const pos=area.scrollTop;area.scrollTop+=dy;if(area.scrollTop!==pos)moveRow({clientX:d.left,clientY:d.client})}})
}
