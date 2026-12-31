'use strict';
window.PulseLifecycle=(()=>{
 const names={idle:['待开始','Ready'],draft:['草稿','Draft'],running:['测试进行中','Test in progress'],paused:['已暂停','Paused'],ended:['已结束','Ended'],aborted:['异常终止','Aborted']};
 const tr=(zh,en)=>I18n.language==='en'?en:zh;
 const phase=s=>s?.lifecycle?.phase||(s?.kind==='draft'?'draft':s?.kind==='live'?(s.plan?.tasks?.length?'running':'idle'):'ended');
 const label=s=>tr(...(names[phase(s)]||names.idle));
 const editable=s=>!!s&&(s.kind==='draft'||s.kind==='live'&&['idle','running'].includes(phase(s)));
 const running=s=>(s?.plan?.tasks||[]).filter(t=>t.status===1||t.sequenceState==='running');
 function dialog(op,s){
  const title={pause:tr('暂停测试','Pause test'),resume:tr('继续测试','Resume test'),finish:tr('结束本次测试','End this test'),abort:tr('异常终止测试','Abort test')}[op];
  const node=document.createElement('dialog');node.className='pulse-lifecycle-dialog pulse-pop';
  node.innerHTML='<h2></h2><p class="pulse-lifecycle-summary"></p><div class="pulse-lifecycle-warning" role="alert" hidden></div><ul></ul><label class="pulse-lifecycle-reason"><span></span><textarea maxlength="1000" rows="4"></textarea></label><p class="pulse-lifecycle-error" role="alert"></p><div class="pulse-lifecycle-actions"><button type="button" data-action="cancel"></button><button type="button" class="main" data-action="confirm"></button></div>';
  node.querySelector('h2').textContent=title;
  node.querySelector('.pulse-lifecycle-summary').textContent=`${s.plan.day} · ${s.plan.model||'AIT Pulse'} · ${tr('任务','Tasks')} ${s.plan.tasks.length} · ${tr('已完成','Completed')} ${s.plan.tasks.filter(t=>t.status===4).length}`;
  const active=running(s),warning=node.querySelector('.pulse-lifecycle-warning'),list=node.querySelector('ul');
  if(active.length){warning.hidden=false;warning.textContent=tr(`尚有 ${active.length} 项任务或程序序列正在运行。正常结束前请先处置。`,`There are ${active.length} running tasks or program sequences. Resolve them before a normal end.`);for(const task of active.slice(0,8)){const item=document.createElement('li');item.textContent=`${task.source} · ${task.name}`;list.append(item)}}
  const field=node.querySelector('.pulse-lifecycle-reason'),reason=field.querySelector('textarea');field.hidden=!['finish','abort'].includes(op);field.querySelector('span').textContent=tr('结束说明','End notes');reason.placeholder=op==='abort'?tr('请输入异常终止原因','Enter the reason for aborting'):tr('可记录本次测试的结束说明','Optional end notes');
  const cancel=node.querySelector('[data-action=cancel]'),confirm=node.querySelector('[data-action=confirm]'),error=node.querySelector('.pulse-lifecycle-error');cancel.textContent=tr('取消','Cancel');confirm.textContent=title;cancel.onclick=()=>node.close();
  const initial={run:s.run,sid:s.sid,rev:s.rev,phase:phase(s)};
  confirm.onclick=async()=>{
   if(op==='finish'&&active.length){error.textContent=tr('请先处置全部运行中的任务和程序序列。','Resolve every running task and program sequence first.');return}
   if(op==='abort'&&!reason.value.trim()){error.textContent=tr('请填写异常终止原因。','Enter a reason for aborting.');return}
   if(!state||state.run!==initial.run||state.sid!==initial.sid||state.rev!==initial.rev||phase(state)!==initial.phase){error.textContent=tr('场次已更新，请重新打开确认窗口。','The session changed. Reopen this confirmation.');return}
   confirm.disabled=cancel.disabled=true;
   try{if(await send(op,{reason:reason.value.trim()}))node.close();else error.textContent=tr('操作未确认，请核对最新状态后重试。','Operation not confirmed. Check the current state before retrying.')}finally{confirm.disabled=cancel.disabled=false}
  };
  node.addEventListener('close',()=>node.remove(),{once:true});document.body.append(node);node.showModal();
 }
 async function history(){
  const node=document.createElement('dialog');node.className='pulse-lifecycle-dialog pulse-replay-browser';
  const head=document.createElement('div');head.className='pulse-lifecycle-actions';const title=document.createElement('h2');title.textContent=tr('历史回访','History review');head.append(title);const close=document.createElement('button');close.textContent=tr('关闭','Close');close.onclick=()=>node.close();head.append(close);node.append(head);
  const message=document.createElement('p');message.setAttribute('role','status');node.append(message);
  const list=document.createElement('div');list.className='pulse-replay-list';node.append(list);
  const frame=document.createElement('div');frame.className='pulse-replay-host';frame.hidden=true;node.append(frame);
  let closed=false;
  node.addEventListener('close',()=>{closed=true;window.PulseReplay?.unmount(frame);node.remove()},{once:true});document.body.append(node);node.showModal();
  let rows;
  try{const result=await api('/api/review',{op:'session-list'});if(closed)return;rows=Array.isArray(result.sessions)?result.sessions.filter(x=>x.readonly!==false&&(x.source==='import'||['ended','aborted'].includes(x.phase))||x.invalid):[]}
  catch(error){message.textContent=error.message;return}
  const search=document.createElement('input');search.type='search';search.placeholder=tr('搜索场次名称或日期','Search name or date');search.setAttribute('aria-label',search.placeholder);list.append(search);
  const items=document.createElement('div');list.append(items);
  function refresh(){items.replaceChildren();const query=search.value.trim().toLocaleLowerCase();for(const item of rows.filter(x=>[x.name,x.day,x.id].join(' ').toLocaleLowerCase().includes(query))){const button=document.createElement('button');button.type='button';button.className='pulse-replay-item';button.textContent=`${item.name||item.id} · ${item.count??'—'} ${tr('项','tasks')} · R${item.rev??'—'} · ${tr(...(names[item.phase]||names.ended))}`;button.disabled=!!item.invalid;button.onclick=()=>open(item.id);items.append(button)}if(!items.childElementCount){const empty=document.createElement('p');empty.textContent=tr('没有可回访的场次。','No sessions available for review.');items.append(empty)}}
  async function open(id){message.textContent=tr('正在读取档案…','Loading archive…');try{const result=await api('/api/review',{op:'session-open',id});if(closed)return;if(!result?.snapshot||!window.PulseReplay?.mount)throw Error(tr('回访组件尚未就绪。','Review component is unavailable.'));result.loadFrame=async index=>(await api('/api/review',{op:'session-frame',id,index})).snapshot;list.hidden=true;frame.hidden=false;await PulseReplay.mount(frame,result,{back:()=>{PulseReplay.unmount(frame);frame.hidden=true;list.hidden=false;message.textContent=''}});message.textContent=''}catch(error){message.textContent=error.message;frame.hidden=true;list.hidden=false}}
  search.oninput=refresh;refresh();
 }
 function renderControl(s){
  let row=document.getElementById('pulse-lifecycle');if(!row){row=document.createElement('section');row.id='pulse-lifecycle';document.getElementById('dayNotice').after(row)}
  row.replaceChildren();const badge=document.createElement('strong');badge.className='pulse-lifecycle-phase';badge.dataset.phase=phase(s);badge.textContent=label(s);row.append(badge);
  if(phase(s)==='idle'){const note=document.createElement('span');note.className='pulse-lifecycle-time';note.textContent=tr('新建测试日可先编制草稿。直接向现场添加首项任务会开始计时。','Create a test day to plan first. Adding the first live task starts the test.');row.append(note)}
  if(s.lifecycle?.startedAt||s.lifecycle?.endedAt){const times=document.createElement('span');times.className='pulse-lifecycle-time';times.textContent=[s.lifecycle.startedAt&&`${tr('开始','Started')} ${s.lifecycle.startedAt}`,s.lifecycle.endedAt&&`${tr('结束','Ended')} ${s.lifecycle.endedAt}`].filter(Boolean).join(' · ');row.append(times)}
  const space=document.createElement('span');space.className='pulse-lifecycle-spacer';row.append(space);
  if(s.role!=='operator'){const review=document.createElement('button');review.type='button';review.textContent=tr('历史回访','History review');review.onclick=history;row.append(review)}
  if(s.kind!=='live'||s.role==='operator')return;
  const actions=phase(s)==='running'?[['pause',tr('暂停测试','Pause')],['finish',tr('结束测试','End test')],['abort',tr('异常终止','Abort')]]:phase(s)==='paused'?[['resume',tr('继续测试','Resume')],['finish',tr('结束测试','End test')],['abort',tr('异常终止','Abort')]]:[];
  for(const [op,title] of actions){const button=document.createElement('button');button.type='button';button.textContent=title;button.dataset.lifecycleAction=op;button.onclick=()=>dialog(op,s);row.append(button)}
 }
 function renderBoard(s){let badge=document.getElementById('pulse-board-phase');if(!badge){badge=document.createElement('span');badge.id='pulse-board-phase';badge.className='pulse-lifecycle-phase';document.getElementById('subtitle').after(badge)}badge.dataset.phase=phase(s);badge.textContent=label(s)}
 window.addEventListener('pulse-locale',()=>{if(typeof state==='undefined'||!state)return;if(document.body.classList.contains('board'))renderBoard(state);else if(document.body.classList.contains('control'))renderControl(state)});
 return {phase,label,editable,running,renderControl,renderBoard,dialog,history};
})();
