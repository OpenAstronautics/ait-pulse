'use strict';
const PulseTools=(()=>{
 const capable=k=>state?.contract?.capabilities?.includes(k);
 function dialog(title,content){const d=document.createElement('dialog');d.className='pv-task-dialog';d.innerHTML='<h2>'+esc(title)+'</h2>'+content+'<div class="pv-dialog-actions"><button data-close>取消</button><button class="main" data-save>保存</button></div>';d.querySelector('[data-close]').onclick=()=>d.close();d.onclose=()=>d.remove();document.body.append(d);d.showModal();return d}
 function meta(t){
  if(!capable('sequence-state'))return note('当前中心需要升级');
  const seq=['idle','running','paused','finished','aborted','unknown','unplanned','deferred'],risk=t.risk;
  const options=[...new Set([...(state.teams||[]).filter(x=>typeof x==='string'),...state.plan.tasks.flatMap(x=>teams(x.team))])];
  const d=dialog('程序状态、干涉与警告','<label>程序序列状态<select id="pv-sequence">'+seq.map(k=>opt(k,PulseView.seqLabel(k),k===t.sequenceState)).join('')+'</select></label><label>外部序列 ID<input id="pv-external" value="'+esc(t.externalSequence||'')+'" maxlength="160"></label><label>高亮<select id="pv-highlight">'+[['none','无'],['attention','关注'],['verify','待复核'],['anomaly','异常']].map(([k,n])=>opt(k,n,k===t.highlight)).join('')+'</select></label><label><input id="pv-pin" type="checkbox" '+(t.pinned?'checked':'')+'>任务置顶</label><label>备注与警告<textarea id="pv-warning" maxlength="2000">'+esc(t.warning||'')+'</textarea></label><label>干涉范围<select id="pv-scope">'+[['none','无'],['all','全部分系统'],['selected','选定分系统']].map(([k,n])=>opt(k,n,k===(risk?.scope||'none'))).join('')+'</select></label><div id="pv-teams">'+options.map(k=>'<label><input type="checkbox" value="'+esc(k)+'" '+(risk?.teams.includes(k)?'checked':'')+'>'+esc(k)+'</label>').join('')+'</div><label>干涉说明<textarea id="pv-reason" maxlength="1000">'+esc(risk?.reason||'')+'</textarea></label>');
  d.querySelector('[data-save]').onclick=async()=>{const scope=$('pv-scope').value,chosen=[...d.querySelectorAll('#pv-teams input:checked')].map(x=>x.value);if(scope==='selected'&&!chosen.length)return note('请选择受影响分系统');if(await send('taskMeta',{id:t.id,changes:{sequenceState:$('pv-sequence').value,highlight:$('pv-highlight').value,pinned:$('pv-pin').checked,externalSequence:$('pv-external').value,warning:$('pv-warning').value,risk:scope==='none'?null:{scope,teams:chosen,reason:$('pv-reason').value}}}))d.close()}
 }
 function details(t){
  if(!capable('sequence-state'))return;
  const root=$('details');
  root.insertAdjacentHTML('beforeend','<div class="origin"><small>程序序列状态</small><p>'+esc(PulseView.seqLabel(t.sequenceState)||'—')+'</p>'+(t.warning?'<p data-user-content>⚠ '+esc(t.warning)+'</p>':'')+(t.risk?'<p data-user-content>⚠ '+esc(t.risk.reason)+' · '+esc(t.risk.scope==='all'?'全部分系统':t.risk.teams.join('、'))+'</p>':'')+(editable()?'<button id="pv-meta">程序状态、干涉与警告…</button>':'')+'</div>');
  if($('pv-meta'))$('pv-meta').onclick=()=>meta(t)
 }
 let active='details',serial=0,conversation=null,lib=[],libSelected=new Set();
 const conversations=[];
 const tools={
  details:['任务详情','详情','M5 3h14v18H5z M8 8h8M8 12h8M8 16h5'],
  ai:['AI 对话','对话','M18 11v4a3 3 0 0 1-3 3H9l-5 3v-4a3 3 0 0 1-2-3V8a3 3 0 0 1 3-3h6 M17 2l1.5 4L22 7.5 18.5 9 17 13l-1.5-4L12 7.5 15.5 6Z'],
  library:['候选测试项目库','项目库','M3 5h4v15H3z M10 4h3v16h-3z M15 6l4-1 3 14-4 1z'],
  summary:['现场摘要','摘要','M3 20h18M5 16v-5M10 16V4M15 16V7M20 16v-3'],
  history:['历史记录','历史','M3 4v5h5M4 8a9 9 0 1 1 0 8 M12 7v5l4 2']
 };
 function init(){
  if(platform.tool||!$('inspector'))return;
  const pane=$('inspector'),rail=document.createElement('nav');
  rail.id='pv-tools';rail.setAttribute('aria-label','右侧工具栏');
  rail.innerHTML=Object.entries(tools).map(([key,[label,short,path]])=>
   '<button type="button" data-tool="'+key+'" aria-controls="inspector" title="'+label+'" aria-label="'+label+'"><svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+path+'"/></svg><span>'+short+'</span></button>').join('');
  pane.after(rail);
  for(const b of rail.querySelectorAll('button'))b.onclick=()=>{
   if(active===b.dataset.tool&&!pane.inert)panel('inspector',false);
   else open(b.dataset.tool)
  };
  $('inspectorClose').setAttribute('aria-label','关闭右栏');
  const handle=document.createElement('span');handle.id='pv-pane-handle';handle.title='拖动调整侧边栏宽度，双击恢复自动';
  handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
  pane.append(handle);
  const limit=v=>Math.max(220,Math.min(1000,Math.round(v)));
  handle.onpointerdown=e=>{
   if(e.button!==0)return;
   e.preventDefault();handle.setPointerCapture(e.pointerId);
   const start=e.clientX,width=pane.offsetWidth,scale=pane.getBoundingClientRect().width/width;
   handle.onpointermove=m=>{if(handle.hasPointerCapture(m.pointerId))PulseView.set({inspector:limit(width+(start-m.clientX)/scale)})};
   handle.onlostpointercapture=()=>{handle.onpointermove=null}
  };
  handle.ondblclick=()=>PulseView.set({inspector:320});
  handle.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();PulseView.set({inspector:limit(pane.offsetWidth+(e.key==='ArrowLeft'?16:-16))})}};
  for(const key of ['library','summary','history','ai']){
   const section=document.createElement('section');section.id='pv-pane-'+key;section.className='pv-tab-panel';section.hidden=true;
   pane.append(section)
  }
  const ai=$('pv-pane-ai');
  ai.innerHTML='<div class="pv-sessions"><select id="pv-session" aria-label="切换对话"></select><button id="pv-create" title="新建对话" aria-label="新建对话">＋</button><button id="pv-remove" title="关闭对话" aria-label="关闭对话">×</button></div>';
  $('pv-create').onclick=()=>{newChat();display();conversation.host.querySelector('textarea')?.focus()};
  $('pv-session').onchange=e=>{conversation=conversations.find(c=>c.id===+e.target.value);display()};
  $('pv-remove').onclick=()=>{
   if(!I18n.confirm('关闭当前对话并清除消息？'))return;
   const index=conversations.indexOf(conversation);
   conversation.session.clear();AIT.release(conversation.host);conversation.host.remove();conversations.splice(index,1);
   conversation=conversations[Math.min(index,conversations.length-1)];display()
  };
  new MutationObserver(sync).observe(pane,{attributes:true,attributeFilter:['inert','class']});
  display()
 }
 function sync(){
  if(!$('pv-tools'))return;
  for(const b of $('pv-tools').querySelectorAll('button'))b.setAttribute('aria-pressed',String(!$('inspector').inert&&active===b.dataset.tool))
 }
 function newChat(){conversation={id:++serial};conversations.push(conversation)}
 function open(key){
  if(!Object.hasOwn(tools,key)||!$('pv-tools'))return;
  active=key;panel('inspector',true);display()
 }
 function display(){
  sync();
  $('inspectorLabel').textContent=active==='details'&&state&&selectedTasks().length>1?'批量选择':tools[active][0];
  $('details').hidden=$('popDetail').hidden=active!=='details';
  for(const key of Object.keys(tools))if(key!=='details')$('pv-pane-'+key).hidden=key!==active;
  const root=$('pv-pane-'+active);
  if(active==='library'&&!root.childElementCount)library(root);
  if(active==='ai'){
   if(!conversation)newChat();
   $('pv-session').innerHTML=conversations.map(t=>opt(t.id,I18n.t('对话')+' '+t.id,t===conversation)).join('');
   chat(root,conversation);
   for(const c of conversations)if(c.host){c.host.hidden=c!==conversation;c.host.inert=c.host.hidden}
  }
  refresh()
 }
 function refresh(){
  if(!state||!$('pv-tools')||!['summary','history'].includes(active))return;
  const root=$('pv-pane-'+active);
  if(active==='summary'){
   const tasks=state.plan.tasks,n=tasks.length,done=tasks.filter(x=>x.status===4).length;
   root.innerHTML='<div class="pv-total"><strong>'+Math.round(done*100/(n||1))+'%</strong><span>完成率</span><small>'+done+' / '+n+'</small></div>'+
    labels.map((label,i)=>{const count=tasks.filter(t=>t.status===i).length;return '<div class="pv-count s'+i+'"><span>'+label+'</span><span><i style="width:'+count*100/(n||1)+'%"></i></span><b>'+count+'</b></div>'}).join('')+
    '<h4>干涉警示</h4>'+tasks.filter(t=>t.risk).map(t=>'<div class="pv-event"><strong data-user-content>'+esc(I18n.sampleLabel(t.name))+'</strong><small>'+esc(times(t))+' · '+(t.risk.scope==='all'?'全局干涉':'局部干涉')+'</small></div>').join('')
  }else root.innerHTML=state.log.slice(0,30).map(x=>'<div class="pv-event"><small>'+esc(x.at)+'</small><div data-user-content>'+esc(x.text)+'</div></div>').join('')||'<p>暂无记录</p>'
 }
 async function loadLibrary(){try{lib=await api('/api/library')}catch(e){note(e.message)}}
 function library(root){
  root.innerHTML='<input id="pv-lib-search" type="search" placeholder="查找任务"><div class="pv-profile-toolbar"><button id="pv-importlib">导入 ZIP</button><input id="pv-libfile" type="file" accept=".zip" hidden><button id="pv-addlib" class="main">添加所选项目</button></div><div id="pv-librows"></div><details><summary>ZIP 清单格式</summary><code>library.json · ait.task-library v1</code><pre>{"format":"ait.task-library","version":1,"title":"Library","items":[{"id":"demo-01","name":"Test","team":"Team A","minutes":30}]}</pre></details>';
  function list(){const q=$('pv-lib-search').value.toLowerCase();$('pv-librows').innerHTML=lib.filter(x=>[x.name,x.team,x.note].join(' ').toLowerCase().includes(q)).map(x=>'<label class="pv-library-row"><input type="checkbox" value="'+esc(x.id)+'" '+(libSelected.has(x.id)?'checked':'')+'><b>'+esc(x.name)+'</b><small> · '+esc(x.team)+' · '+x.minutes+'m</small></label>').join('')||'<p>项目库为空或无匹配项目</p>';for(const b of root.querySelectorAll('#pv-librows input'))b.onchange=()=>b.checked?libSelected.add(b.value):libSelected.delete(b.value)}
  $('pv-lib-search').oninput=list;$('pv-importlib').onclick=()=>$('pv-libfile').click();$('pv-libfile').onchange=async e=>{try{if(e.target.files[0])lib=await api('/api/library',e.target.files[0]);list()}catch(err){note(err.message)}};
  $('pv-addlib').onclick=async()=>{const items=lib.filter(x=>libSelected.has(x.id));if(!items.length)return note('请选择测试项目');if(!capable('test-library'))return note('当前中心需要升级');if(await send('libraryAdd',{items})){libSelected.clear();list()}};
  loadLibrary().then(()=>{if(root.isConnected&&$('pv-librows'))list()})
 }
 function summary(){if(!state)return '';const counts=labels.map((s,i)=>I18n.t(s)+' '+state.plan.tasks.filter(t=>t.status===i).length);return counts.join(' · ')}
 function question(q){
  if(/风险|干涉|冲突|risk|conflict/i.test(q))return state.plan.tasks.filter(t=>t.risk||t.warning).map(t=>t.name+' · '+(t.risk?.reason||t.warning)).join('\n')||I18n.t('当前计划没有登记干涉警示。');
  if(/运行|等待|running|pending/i.test(q))return state.plan.tasks.filter(t=>t.status===1).map(t=>t.name+' · '+I18n.t(PulseView.seqLabel(t.sequenceState))).join('\n')||I18n.t('当前没有进行中的任务。');
  return summary()
 }
 function chat(root,t){
  if(!t.host){
   t.host=document.createElement('section');t.host.className='pv-tab-panel pv-assistant';root.append(t.host);
   t.session=AIT.createAssistantSession({
    local:({question:q})=>'['+I18n.t('本地查询')+'] '+question(q),
    context:summary,
    remote:async({question,context,history,signal},connection)=>(await api('/api/assistant',{...connection,question,context:context||'',history},{signal})).answer
   })
  }
  const labels={title:'AI 对话',description:'默认在本机查询。启用模型后，提问及本次模型会话记录会发往所填地址。',connection:'模型连接',
   endpoint:'模型端点（兼容 OpenAI）',model:'模型名称',credential:'接口密钥',optIn:'允许发送当前场次摘要',
   prompt:'询问任务状态、当前负荷或潜在干涉',send:'发送',cancel:'取消',clear:'清空对话',busy:'正在生成…',user:'我',assistant:'助手',local:'本地查询',remote:'外部模型',
   error:'模型请求失败，请检查地址、模型和授权。',missingModel:'请输入模型名称'};
  for(const k in labels)labels[k]=I18n.t(labels[k]);
  AIT.assistant(t.host,t.session,labels,t.prefix??=(conversations.some(x=>x!==t&&x.prefix==='pv')?'pv-'+t.id:'pv'))
 }
 window.addEventListener('pulse-locale',()=>{if($('pv-tools'))display()});
 function interfaces(root){
  const c=state.contract||{},v=Object.entries(c.protocol||{}).map(([k,v])=>k+'='+v).join(', ');
  root.innerHTML='<h2>接口与 MCP</h2><p>中心版本 '+esc(c.version||'0.4.x')+' · 协议 '+esc(v||'1.0')+' · 信息模板 '+esc(c.schema?c.schema.major+'.'+c.schema.max:'1.0')+'</p><p>能力 '+esc((c.capabilities||[]).join(', '))+'</p><h3>数据交互</h3><p>HTTPS 中心 /api/hello、/api/state、/api/change、/api/events。使用终端授权令牌，并发送 X-Pulse-Protocol: 1.1 与 X-Pulse-Schema: 1.1。</p><h3>MCP</h3><p>随附 mcp.py，使用 stdio 协议。通过环境变量 PULSE_CENTER、PULSE_PIN、PULSE_TOKEN 配置中心地址、证书 SHA-256 和授权令牌。</p><h3>AI</h3><p>点击右侧工具栏的对话图标打开 AI 对话。模型由用户显式配置；默认只执行本地查询。</p>'
 }
 function openLibrary(){const d=dialog('候选测试项目库','<section id="pv-library-dialog"></section>');d.querySelector('[data-save]').hidden=true;library(d.querySelector('section'))}
 document.addEventListener('DOMContentLoaded',init);
 return {meta,details,interfaces,open,refresh,openLibrary}
})();
