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
 let tabs=[{id:1,type:'details'}],active=1,serial=1,lib=[],libSelected=new Set();
 const names={details:'任务详情',ai:'AI 对话',library:'项目库',summary:'现场摘要',history:'历史记录',empty:'新标签页'};
 const selected=()=>tabs.find(t=>t.id===active);
 function init(){
  if(platform.tool||!$('inspector'))return;
  const head=$('inspector').firstElementChild,strip=document.createElement('div');strip.className='pv-tabs';strip.id='pv-tabs';head.after(strip);
  const body=document.createElement('section');body.id='pv-tab-panel';body.className='pv-tab-panel';$('details').after(body);
  drawTabs()
 }
 function add(type='empty'){const tab={id:++serial,type,messages:[]};tabs.push(tab);active=tab.id;drawTabs()}
 function drawTabs(){
  const root=$('pv-tabs');if(!root)return;
  root.innerHTML=tabs.map(t=>'<span class="pv-tab"><button data-tab-id="'+t.id+'" class="'+(t.id===active?'active':'')+'">'+names[t.type]+'</button><button data-tab-close="'+t.id+'" aria-label="关闭">×</button></span>').join('')+'<button id="pv-newtab" title="新标签页">＋</button>';
  root.querySelectorAll('[data-tab-id]').forEach(b=>b.onclick=()=>{active=+b.dataset.tabId;drawTabs()});
  root.querySelectorAll('[data-tab-close]').forEach(b=>b.onclick=()=>{tabs=tabs.filter(t=>t.id!==+b.dataset.tabClose);if(!tabs.length)tabs=[{id:++serial,type:'empty'}];if(!selected())active=tabs.at(-1).id;drawTabs()});
  $('pv-newtab').onclick=()=>add();const t=selected();$('details').hidden=t.type!=='details';$('pv-tab-panel').hidden=t.type==='details';$('popDetail').hidden=t.type!=='details';if(t.type!=='details')renderTab(t)
 }
 async function loadLibrary(){try{lib=await api('/api/library')}catch(e){note(e.message)}}
 function library(root){
  root.innerHTML='<h3>候选测试项目库</h3><input id="pv-lib-search" type="search" placeholder="查找任务"><div class="pv-profile-toolbar"><button id="pv-importlib">导入 ZIP</button><input id="pv-libfile" type="file" accept=".zip" hidden><button id="pv-addlib" class="main">添加所选项目</button></div><div id="pv-librows"></div><details><summary>ZIP 清单格式</summary><code>library.json · ait.task-library v1</code><pre>{"format":"ait.task-library","version":1,"title":"Library","items":[{"id":"demo-01","name":"Test","team":"Team A","minutes":30}]}</pre></details>';
  function list(){const q=$('pv-lib-search').value.toLowerCase();$('pv-librows').innerHTML=lib.filter(x=>[x.name,x.team,x.note].join(' ').toLowerCase().includes(q)).map(x=>'<label class="pv-library-row"><input type="checkbox" value="'+esc(x.id)+'" '+(libSelected.has(x.id)?'checked':'')+'><b>'+esc(x.name)+'</b><small> · '+esc(x.team)+' · '+x.minutes+'m</small></label>').join('')||'<p>项目库为空或无匹配项目</p>';for(const b of root.querySelectorAll('#pv-librows input'))b.onchange=()=>b.checked?libSelected.add(b.value):libSelected.delete(b.value)}
  $('pv-lib-search').oninput=list;$('pv-importlib').onclick=()=>$('pv-libfile').click();$('pv-libfile').onchange=async e=>{try{if(e.target.files[0])lib=await api('/api/library',e.target.files[0]);list()}catch(err){note(err.message)}};
  $('pv-addlib').onclick=async()=>{const items=lib.filter(x=>libSelected.has(x.id));if(!items.length)return note('请选择测试项目');if(!capable('test-library'))return note('当前中心需要升级');if(await send('libraryAdd',{items})){libSelected.clear();list()}};
  loadLibrary().then(()=>{if(root.isConnected&&$('pv-librows'))list()})
 }
 function summary(){if(!state)return '';const counts=labels.map((s,i)=>s+' '+state.plan.tasks.filter(t=>t.status===i).length);return counts.join(' · ')}
 function question(q){
  if(/风险|干涉|冲突|risk|conflict/i.test(q))return state.plan.tasks.filter(t=>t.risk||t.warning).map(t=>t.name+' · '+(t.risk?.reason||t.warning)).join('\n')||'当前计划没有登记干涉警示。';
  if(/运行|等待|running|pending/i.test(q))return state.plan.tasks.filter(t=>t.status===1).map(t=>t.name+' · '+PulseView.seqLabel(t.sequenceState)).join('\n')||'当前没有进行中的任务。';
  return summary()
 }
 function chat(root,t){
  t.messages??=[];t.config??={endpoint:'',model:'',credential:'',include:false};root.innerHTML='<h3>AI 对话</h3><p>本地查询可以汇总当前场次、运行任务和干涉警示。配置模型后，可选择向模型发送当前场次摘要。</p><details><summary>模型连接</summary><label>OpenAI-compatible endpoint<input id="pv-endpoint" type="url"></label><label>Model<input id="pv-model"></label><label>API key<input id="pv-key" type="password" autocomplete="off"></label><label><input type="checkbox" id="pv-context">允许发送当前场次摘要</label></details><div class="pv-chat" id="pv-chat-history" data-user-content></div><textarea id="pv-question" rows="3" placeholder="询问任务状态、当前负荷或潜在干涉"></textarea><button class="main" id="pv-ask">发送</button>';
  for(const [id,key] of [['pv-endpoint','endpoint'],['pv-model','model'],['pv-key','credential']]){const input=$(id);input.value=t.config[key];input.oninput=()=>t.config[key]=input.value}$('pv-context').checked=t.config.include;$('pv-context').onchange=e=>t.config.include=e.target.checked;
  const repaint=()=>$('pv-chat-history').innerHTML=t.messages.map(x=>'<p class="'+x.role+'">'+esc(x.text)+'</p>').join('');repaint();
  $('pv-ask').onclick=async()=>{const q=$('pv-question').value.trim();if(!q||t.busy)return;const endpoint=$('pv-endpoint').value.trim(),model=$('pv-model').value.trim(),credential=$('pv-key').value,include=$('pv-context').checked;t.messages.push({role:'user',text:q});$('pv-question').value='';repaint();t.busy=true;
   try{let answer;if(endpoint){if(!model)return note('请输入模型名称');const result=await api('/api/assistant',{endpoint,model,credential,question:q,context:include?summary():'',history:t.messages.slice(-21,-1).map(m=>({role:m.role,text:m.text.slice(0,8000)}))});answer=result.answer}else answer='[本地查询] '+question(q);t.messages.push({role:'assistant',text:answer})}catch(e){t.messages.push({role:'assistant',text:e.message})}finally{t.busy=false;if(selected()===t&&$('pv-chat-history'))repaint()}}
 }
 function renderTab(t){
  const root=$('pv-tab-panel');if(t.type==='empty'){
   root.innerHTML='<h3>打开</h3><div class="pv-launcher">'+['details','ai','library','summary','history'].map(k=>'<button data-open-tab="'+k+'">'+names[k]+'</button>').join('')+'</div>';
   root.querySelectorAll('[data-open-tab]').forEach(b=>b.onclick=()=>{t.type=b.dataset.openTab;drawTabs()})
  }else if(t.type==='library')library(root);
  else if(t.type==='ai')chat(root,t);
  else if(t.type==='summary')root.innerHTML='<h3>现场摘要</h3><p>'+esc(summary())+'</p><button id="pv-refresh-summary">刷新</button>',$('pv-refresh-summary').onclick=()=>renderTab(t);
  else if(t.type==='history')root.innerHTML='<h3>历史记录</h3>'+state.log.slice(0,30).map(x=>'<p>'+esc(x.at+' · '+x.text)+'</p>').join('')
 }
 function interfaces(root){
  const c=state.contract||{},v=Object.entries(c.protocol||{}).map(([k,v])=>k+'='+v).join(', ');
  root.innerHTML='<h2>接口与 MCP</h2><p>中心版本 '+esc(c.version||'0.4.x')+' · 协议 '+esc(v||'1.0')+' · 信息模板 '+esc(c.schema?c.schema.major+'.'+c.schema.max:'1.0')+'</p><p>能力 '+esc((c.capabilities||[]).join(', '))+'</p><h3>数据交互</h3><p>HTTPS 中心 /api/hello、/api/state、/api/change、/api/events。使用终端授权令牌，并发送 X-Pulse-Protocol: 1.1 与 X-Pulse-Schema: 1.1。</p><h3>MCP</h3><p>随附 mcp.py，使用 stdio 协议。通过环境变量 PULSE_CENTER、PULSE_PIN、PULSE_TOKEN 配置中心地址、证书 SHA-256 和授权令牌。</p><h3>AI</h3><p>指挥端右侧新标签页可打开 AI 对话。模型由用户显式配置；默认只执行本地查询。</p>'
 }
 function openLibrary(){const d=dialog('候选测试项目库','<section id="pv-library-dialog"></section>');d.querySelector('[data-save]').hidden=true;library(d.querySelector('section'))}
 document.addEventListener('DOMContentLoaded',init);
 return {meta,details,interfaces,add,openLibrary}
})();
