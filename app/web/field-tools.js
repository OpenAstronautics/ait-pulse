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
 const tabs=[{key:'details',id:'details'}];
 let selected=tabs[0];
 const paths={
  add:'M12 4v16M4 12h16',close:'M6 6l12 12M6 18 18 6',
  wide:'M9 4H4v5M15 20h5v-5M4 4l6 6m4 4 6 6',small:'M4 10h6V4M20 14h-6v6M10 10 4 4m16 16-6-6',
  fold:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM15 4v16',
  search:'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  blank:'M12 4v16M4 12h16'
 };
 function icon(key){
  return '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="'+(paths[key]||tools[key][2])+'"/></svg>'
 }
 function init(){
  if(platform.tool||!$('inspector'))return;
  const pane=$('inspector'),bar=pane.firstElementChild;
  bar.id='pv-dock-head';
  $('inspectorLabel').hidden=true;bar.querySelector('.spacer').remove();
  bar.insertAdjacentHTML('afterbegin','<div id="pv-tabs" role="tablist" aria-label="右侧标签栏"></div>'+
   '<button id="pv-newtab" title="新标签页" aria-label="新标签页">'+icon('add')+'</button>'+
   '<button id="pv-expand" title="展开面板" aria-label="展开面板">'+icon('wide')+'</button>');
  const fold=$('inspectorClose');
  fold.innerHTML=icon('fold');fold.title='收起右栏';fold.setAttribute('aria-label','收起右栏');
  fold.onclick=()=>{pane.classList.remove('pv-expanded');panel('inspector',false)};
  $('pv-newtab').onclick=()=>open('blank');
  $('pv-expand').onclick=()=>{
   const big=pane.classList.toggle('pv-expanded'),btn=$('pv-expand');
   btn.title=I18n.t(big?'还原宽度':'展开面板');btn.setAttribute('aria-label',btn.title);btn.innerHTML=icon(big?'small':'wide');
   btn.setAttribute('aria-pressed',String(big))
  };
  $('pv-tabs').onwheel=e=>{if(e.deltaY&&e.currentTarget.scrollWidth>e.currentTarget.clientWidth){e.preventDefault();e.currentTarget.scrollLeft+=e.deltaY}};
  $('pv-tabs').onkeydown=e=>{
   const i=tabs.indexOf(selected);
   if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
    e.preventDefault();e.stopPropagation();select(tabs[(i+(e.key==='ArrowLeft'?-1:1)+tabs.length)%tabs.length],true)
   }
   if(e.key==='Delete'&&e.target.matches('[role=tab]')){e.preventDefault();e.stopPropagation();closeTab(selected)}
  };
  pane.addEventListener('keydown',e=>{
   if(e.ctrlKey&&['t','w'].includes(e.key.toLowerCase())){
    e.preventDefault();e.stopPropagation();if(e.key.toLowerCase()==='t')open('blank');else closeTab(selected)
   }
  });
  const handle=document.createElement('span');handle.id='pv-pane-handle';handle.title='拖动调整侧边栏宽度，双击恢复自动';
  handle.tabIndex=0;handle.setAttribute('role','separator');handle.setAttribute('aria-orientation','vertical');
  pane.append(handle);
  const limit=v=>Math.max(260,Math.min(1000,Math.round(v)));
  handle.onpointerdown=e=>{
   if(e.button!==0)return;
   e.preventDefault();handle.setPointerCapture(e.pointerId);
   const start=e.clientX,width=pane.offsetWidth,scale=pane.getBoundingClientRect().width/width;
   handle.onpointermove=m=>{if(handle.hasPointerCapture(m.pointerId))PulseView.set({inspector:limit(width+(start-m.clientX)/scale)})};
   handle.onlostpointercapture=()=>{handle.onpointermove=null}
  };
  handle.ondblclick=()=>PulseView.set({inspector:390});
  handle.onkeydown=e=>{if(['ArrowLeft','ArrowRight'].includes(e.key)){e.preventDefault();PulseView.set({inspector:limit(pane.offsetWidth+(e.key==='ArrowLeft'?16:-16))})}};
  for(const key of ['library','summary','history','ai','blank']){
   const section=document.createElement('section');section.id='pv-pane-'+key;section.className='pv-tab-panel';section.hidden=true;
   pane.append(section)
  }
  const landing=$('pv-pane-blank');
  landing.innerHTML='<div class="pv-launch"><label class="pv-find">'+icon('search')+'<input type="search" id="pv-find" placeholder="搜索任务或工具" autocomplete="off"></label>'+
   '<h3>打开</h3><div class="pv-cards"></div><h3 id="pv-recent"></h3><div id="pv-results"></div></div>';
  $('pv-find').oninput=results;
  $('pv-find').onkeydown=e=>{
   e.stopPropagation();
   if(e.key==='Enter'&&!e.isComposing)landing.querySelector('button:not([hidden])')?.click()
  };
  new MutationObserver(()=>{
   if(pane.inert&&pane.classList.contains('pv-expanded'))$('pv-expand').click()
  }).observe(pane,{attributes:true,attributeFilter:['inert']});
  display()
 }
 function results(){
  if(!$('pv-find'))return;
  const q=$('pv-find').value.trim().toLowerCase(),cards=document.querySelector('#pv-pane-blank .pv-cards');
  const keys=['ai','library','summary','history','details'].filter(k=>q?[...tools[k].slice(0,2),I18n.t(tools[k][0]),k].join(' ').toLowerCase().includes(q):k!=='details');
  cards.innerHTML=keys.map(k=>'<button data-open="'+k+'" title="'+esc(I18n.t(tools[k][0]))+'">'+icon(k)+'<span>'+esc(I18n.t(k==='ai'?'侧边聊天':tools[k][1]))+'</span></button>').join('');
  for(const b of cards.querySelectorAll('button'))b.onclick=()=>open(b.dataset.open);
  const rows=$('pv-results');rows.replaceChildren();
  $('pv-recent').textContent=I18n.t(q?'搜索结果':'最近打开');
  const entry=(key,label,sub,action)=>{
   const b=document.createElement('button');
   b.innerHTML=icon(key)+'<span><strong data-user-content>'+esc(label)+'</strong><small>'+esc(sub)+'</small></span>';
   b.title=label;b.onclick=action;rows.append(b)
  };
  if(!q)for(const tab of tabs.filter(x=>x!==selected&&x.key!=='blank').sort((a,b)=>(b.time||0)-(a.time||0)).slice(0,3))
   entry(tab.key,title(tab),I18n.t('切换到标签页'),()=>select(tab));
  const items=state?state.plan.tasks.filter(t=>[t.name,I18n.sampleLabel(t.name),t.team].join(' ').toLowerCase().includes(q)):[];
  if(q)for(const t of items.slice(0,50))entry('details',I18n.sampleLabel(t.name),times(t),()=>{
   focusId=t.id;selection.clear();selection.add(t.id);open('details');paintSelection();renderDetails()
  });
  if(!rows.childElementCount&&!q)entry('details',I18n.t('任务详情'),I18n.t('查看所选任务'),()=>open('details'));
  if(q&&!rows.childElementCount&&!keys.length)rows.textContent=I18n.t('没有匹配结果')
 }
 function title(tab){return tab.key==='ai'?I18n.t('对话')+' '+tab.chat.id:tab.key==='blank'?I18n.t('新标签页'):I18n.t(tools[tab.key][0])}
 function tabsHeader(){
  const root=$('pv-tabs');root.replaceChildren();
  for(const tab of tabs){
   const item=document.createElement('div');item.className='pv-page'+(tab===selected?' chosen':'');
   item.innerHTML='<button role="tab" data-tool="'+tab.key+'" aria-selected="'+(tab===selected)+'" tabindex="'+(tab===selected?'0':'-1')+'" title="'+esc(title(tab))+'">'+icon(tab.key)+'<span>'+esc(title(tab))+'</span></button>'+
    '<button class="pv-tab-close" aria-label="'+esc(I18n.t('关闭标签页'))+'" title="'+esc(I18n.t('关闭标签页'))+'">'+icon('close')+'</button>';
   item.firstChild.onclick=()=>select(tab);item.lastChild.onclick=()=>closeTab(tab);
   item.onauxclick=e=>{if(e.button===1){e.preventDefault();closeTab(tab)}};
   root.append(item)
  }
  const target=root.querySelector('.chosen');
  if(target.offsetLeft<root.scrollLeft)root.scrollLeft=target.offsetLeft;
  else if(target.offsetLeft+target.offsetWidth>root.scrollLeft+root.clientWidth)root.scrollLeft=target.offsetLeft+target.offsetWidth-root.clientWidth
 }
 function closeTab(tab){
  if(tab.chat){
   const c=tab.chat;
   if((c.host.querySelector('.ait-message')||c.host.querySelector('textarea')?.value)&&!I18n.confirm('关闭当前对话并清除消息？'))return;
   c.session.clear();AIT.release(c.host);c.host.remove();conversations.splice(conversations.indexOf(c),1)
  }
  const i=tabs.indexOf(tab);if(i<0)return;
  tabs.splice(i,1);
  if(!tabs.length)tabs.push({key:'blank'});
  select(tab===selected?tabs[Math.min(i,tabs.length-1)]:selected)
 }
 function select(tab,focus=false){
  selected=tab;selected.time=Date.now();active=tab.key;conversation=tab.chat;
  if($('inspector').inert)panel('inspector',true);
  display();
  if(focus)$('pv-tabs').querySelector('[aria-selected=true]').focus();
  else if(active==='blank')$('pv-find').focus()
 }
 function open(key){
  if((key!=='blank'&&!Object.hasOwn(tools,key))||!$('pv-tabs'))return;
  let t=key==='ai'?null:tabs.find(x=>x.key===key);
  if(!t){
   t={key};
   if(key==='ai'){t.chat={id:++serial};conversations.push(t.chat)}
   if(selected.key==='blank')tabs.splice(tabs.indexOf(selected),1,t);else tabs.push(t)
  }
  if(key==='blank')$('pv-find').value='';
  select(t)
 }
 function display(){
  tabsHeader();
  $('details').hidden=$('popDetail').hidden=active!=='details';
  for(const key of ['library','summary','history','ai','blank'])$('pv-pane-'+key).hidden=key!==active;
  const root=$('pv-pane-'+active);
  if(active==='blank')results();
  if(active==='library'&&!root.childElementCount)library(root);
  if(active==='ai'){
   chat(root,conversation);
   for(const c of conversations)if(c.host){c.host.hidden=c!==conversation;c.host.inert=c.host.hidden}
  }
  if(active==='details'&&state)renderDetails();
  refresh()
 }
 function refresh(){
  if(!state||!$('pv-tabs')||!['summary','history'].includes(active))return;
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
 window.addEventListener('pulse-locale',()=>{if($('pv-tabs'))display()});
 function interfaces(root){
  const c=state.contract||{},v=Object.entries(c.protocol||{}).map(([k,v])=>k+'='+v).join(', ');
  root.innerHTML='<h2>接口与 MCP</h2><p>中心版本 '+esc(c.version||'0.4.x')+' · 协议 '+esc(v||'1.0')+' · 信息模板 '+esc(c.schema?c.schema.major+'.'+c.schema.max:'1.0')+'</p><p>能力 '+esc((c.capabilities||[]).join(', '))+'</p><h3>数据交互</h3><p>HTTPS 中心 /api/hello、/api/state、/api/change、/api/events。使用终端授权令牌，并发送 X-Pulse-Protocol: 1.1 与 X-Pulse-Schema: 1.1。</p><h3>MCP</h3><p>随附 mcp.py，使用 stdio 协议。通过环境变量 PULSE_CENTER、PULSE_PIN、PULSE_TOKEN 配置中心地址、证书 SHA-256 和授权令牌。</p><h3>AI</h3><p>点击右侧新标签页中的侧边聊天打开 AI 对话。模型由用户显式配置；默认只执行本地查询。</p>'
 }
 function openLibrary(){const d=dialog('候选测试项目库','<section id="pv-library-dialog"></section>');d.querySelector('[data-save]').hidden=true;library(d.querySelector('section'))}
 document.addEventListener('DOMContentLoaded',init);
 return {meta,details,interfaces,open,refresh,openLibrary}
})();
