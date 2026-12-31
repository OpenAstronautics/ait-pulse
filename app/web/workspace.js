'use strict';
const many=(q,root=document)=>Array.from(root.querySelectorAll(q));
const selection=new Set(),historyTrail=[''],viewCache=new Map();
let anchorId='',focusId='',trailPos=0,ctxFocus,ctxTargets=[],localMode='',liveLabel='',rememberedTab='',navBusy=false;
const task=id=>state.plan.tasks.find(r=>r.id===id);
const planLabel=p=>[p.day.replaceAll('-','.'),p.model||'型号待确认',p.place||'位置待确认'].join(' · ');
const editable=()=>PulseLifecycle.editable(state),onAir=()=>state?.kind==='live',isLead=()=>state?.role!=='operator';
const places=()=>'<datalist id="locations">'+(state.prefs.locations||'').split(/[、,，\n]/).filter(Boolean).map(v=>opt(v,v)).join('')+'</datalist>';
const openInfo=$('meta').onclick,doExport=$('save').onclick,logOpen=$('logBtn').onclick,autoArrange=$('arrange').onclick;
function resetSelection(){selection.clear();anchorId=focusId='';opened.clear()}
function viewPrefs(){return {ids:[...selection],focusId,anchorId,y:$('chart').scrollTop,x:$('chart').scrollLeft,unit:$('unit').value,filter:$('filter').value,search:$('search').value,zoom:$('zoom').value}}
async function visit(sid,travel=false){
 if(navBusy||writing||drag)return;
 dismiss();navBusy=true;
 if(state)viewCache.set(scoped,viewPrefs());
 if(state?.days[0]?.sid===sid)sid='';
 const old=scoped;
 try{
  await loadNow(sid);resetSelection();
  if(!travel&&historyTrail[trailPos]!==sid){historyTrail.splice(++trailPos);historyTrail.push(sid)}
  const v=viewCache.get(sid)||{x:0,y:0,unit:'',filter:'',search:'',zoom:'1'};
  for(const id of v.ids||[])if(task(id))selection.add(id)
  focusId=v.focusId||'';anchorId=v.anchorId||''
  for(const k of ['filter','unit','search','zoom'])$(k).value=v[k];render();
  $('chart').scrollTo(v.x,v.y);if(PulseView.compact())panel('rail',false)
 }catch(e){scoped=old;note(e.message)}finally{navBusy=false}
}
function panel(id,show=$(id).classList.contains('fold')){
 if(drag)return;
 const other=id==='rail'?'inspector':'rail';
 if(show&&PulseView.compact())panel(other,false);
 AIT.showDock($(id),$(id==='rail'?'railToggle':'detailsToggle'),show);
 if(!platform.tool&&!PulseView.compact()&&window.panelsReady){
  clearTimeout(window.panelTimer);window.panelTimer=setTimeout(()=>api('/api/window',{rail:!$('rail').inert,inspector:!$('inspector').inert}).catch(()=>{}),240)
 }
}
function listDays(){
 const root=$('recent'),space=$('folder').value,query=text('dayFilter').toLowerCase()
 const options=opt('','全部工作区')+folders().map(x=>opt(x,x,x===space)).join('')
 if($('folder').dataset.items!==options){$('folder').innerHTML=options;$('folder').dataset.items=options}
 const card=d=>{
  const id=esc(d.sid),title=esc(planLabel(d)),here=d.sid===state.sid
  return '<div class="dayItem'+(here?' active':'')+'"><button data-day="'+id+'" class="dayCard'+(here?' current':'')+'" aria-current="'+here+'" title="'+title+'"><span>'+esc(d.day.replaceAll('-','.'))+'<small>'+(d.kind==='live'&&!onAir()?'返回现场':d.count+' 项')+'</small></span><small>'+esc([d.model||'型号待确认',d.place||'位置待确认'].join(' · '))+'</small></button><button class="dayMore" data-options="'+id+'" aria-label="'+title+' 的操作" aria-haspopup="menu">⋯</button></div>'
 }
 function update(node,markup){
  if(node.dataset.rendered===markup)return
  const y=node.scrollTop
  node.innerHTML=markup;node.dataset.rendered=markup;node.scrollTop=y
  many('[data-day]',node).forEach(el=>el.onclick=()=>visit(el.dataset.day))
  many('[data-options]',node).forEach(el=>el.onclick=()=>menu(el,dayMenu(el.dataset.options)))
 }
 $('newDay').disabled=$('railImport').disabled=!isLead()
 update($('pinned'),card(state.days[0]))
 const names={draft:'草稿',old:'历史测试',archived:'归档',trash:'回收站'}
 update(root,Object.entries(names).map(([k,label])=>{
  const rows=state.days.filter(d=>(!space||d.workspaceName===space)&&d.kind===k&&[planLabel(d),d.serial,d.stage,d.day].join(' ').toLowerCase().includes(query)).sort((a,b)=>b.day.localeCompare(a.day))
  const prior=root.querySelector('[data-section="'+k+'"]')
  const open=query||(!prior?k==='draft'||k==='old'||state.kind===k:prior.open||state.kind===k&&prior.dataset.current!=='yes')
  return '<details data-section="'+k+'" data-current="'+(state.kind===k?'yes':'no')+'" '+(open?'open':'')+'><summary>'+label+'<small>'+rows.length+'</small></summary>'+(rows.map(card).join('')||'<small class="emptyDays">'+(query?'无匹配结果':'暂无记录')+'</small>')+'</details>'
 }).join(''))
}
function refreshWorkspace(){
 $('appName').textContent=planLabel(state.plan)+'  ▾';$('appName').title=planLabel(state.plan)+' · 当天测试';
 $('navBack').disabled=trailPos<=0;$('navForward').disabled=trailPos>=historyTrail.length-1;
 $('dayNotice').hidden=onAir();PulseLifecycle.renderControl(state);
 if(!onAir()){
  const canStart=['idle','ended','aborted'].includes(PulseLifecycle.phase(state.days[0]));
  $('dayNotice').innerHTML='<b>'+(editable()?'草稿 · 尚未发布':'历史回看 · 只读')+'</b><span>现场时钟与大厅仍跟随 '+esc(planLabel(state.days[0]))+'</span><span class="spacer"></span>'+(editable()&&isLead()?'<button id="publish" '+(canStart?'':'disabled title="请先结束当前测试"')+'>'+I18n.t(canStart?'开始测试':'请先结束当前测试')+'</button>':'')+'<button id="backLive">返回现场</button>';
  $('backLive').onclick=()=>visit('');if($('publish'))$('publish').onclick=async()=>{
   const d=state.days[0];if(!['idle','ended','aborted'].includes(PulseLifecycle.phase(d))){note(I18n.t('请先结束当前测试，再开始下一场。'));return}
   const prompt=I18n.language==='en'?`Start the new test and switch every Control and Board?\nCurrent ${planLabel(d)} · ${d.left} unfinished\nNext ${planLabel(state.plan)} · ${state.plan.tasks.length} tasks\nThe current session will be archived. The new time basis will apply.`:'开始新测试并切换大厅和所有指挥端？\n原现场　'+planLabel(d)+'　未完成 '+d.left+' 项\n新现场　'+planLabel(state.plan)+'　共 '+state.plan.tasks.length+' 项\n将归档原现场并使用新场次的校时基准。';
   if(!await I18n.confirm(prompt))return;
   if(await send('publish',{liveRev:d.rev,liveId:d.sid}))visit('')
  }
 }
 for(const k of ['chartMode','sortMode','add','undo','redo'])$(k).disabled=!editable();
 $('chartMode').disabled=false;$('sortMode').disabled=false;$('newDay').disabled=!isLead();$('undo').disabled=!editable()||!state.rev;
 $('clockEdit').disabled=!onAir()||!isLead()||!editable();
 listDays();paintSelection()
}
function scopeRows(){return sortedRows().filter(match)}
function entryIds(t){return t.parent?t.entries.filter(match).map(r=>r.id):[t.id]}
function changePick(id,toggle=false,range=false){
 const order=scopeRows().map(r=>r.id);
 if(range&&anchorId&&order.includes(anchorId)&&order.includes(id)){
  if(!toggle)selection.clear();const a=order.indexOf(anchorId),b=order.indexOf(id);
  order.slice(Math.min(a,b),Math.max(a,b)+1).forEach(x=>selection.add(x))
 }else{
  if(!toggle)selection.clear();if(toggle&&selection.has(id))selection.delete(id);else selection.add(id);anchorId=id
 }
 focusId=id;paintSelection()
}
function paintSelection(){
 if(platform.tool||!state)return;
 const visible=new Set(scopeRows().map(r=>r.id));
 for(const id of selection)if(!visible.has(id))selection.delete(id);
 const n=selection.size;
 $('chart').classList.toggle('multi',n>1);$('chart').classList.toggle('readonly',!editable());
 if($('allRows')){
  $('allRows').checked=n>0&&n===visible.size;$('allRows').indeterminate=n>0&&n<visible.size;
  $('allRows').disabled=!visible.size;$('allRows').onchange=()=>selectAll($('allRows').checked)
 }
 for(const el of many('#chart [data-row]')){
  const t=getRow(el);if(!t)continue;
  const a=entryIds(t),count=a.filter(id=>selection.has(id)).length;el.classList.toggle('picked',count>0);el.setAttribute('aria-selected',count>0);
  const ck=el.querySelector('.pick');if(ck){ck.checked=count===a.length;ck.indeterminate=count>0&&count<a.length}
 }
 $('selectedCount').textContent='已选 '+n+(n?' ×':'');$('selectedCount').disabled=!n;
 $('setStatus').disabled=$('align').disabled=!n||!onAir()||!editable();$('arrange').disabled=!n||!editable();
 $('counts').textContent='已选 '+n+' / '+visible.size+' 项　'+state.plan.tasks.filter(t=>!timed(t)).length+' 项待排时';
 if(!platform.tool)platform.channel.postMessage({action:'selection',sid:state.sid,ids:[...selection]});
 renderDetails()
}
function selectAll(on){selection.clear();if(on)scopeRows().forEach(t=>selection.add(t.id));anchorId='';paintSelection()}
function selectedTasks(){return sortedRows().filter(t=>selection.has(t.id))}
function describe(t){return '<h3>'+esc(t.name)+'</h3><span class="pill s'+t.status+'">'+labels[t.status]+'</span><dl>'+[['计划时段',times(t)],...(PulseView.extended(t)?[['图示时段',PulseView.displayTime(t)]]:[]),['参加单位',teams(t.team).join('、')],['备注',t.note],['实际开始 (UTC+08:00)',t.actual],['实际完成 (UTC+08:00)',t.done]].map(([k,v])=>'<dt>'+k+'</dt><dd>'+esc(v||'—')+'</dd>').join('')+'</dl>'}
function renderDetails(){
 const list=selectedTasks(),t=list[0]||scopeRows().find(x=>x.id===focusId)||scopeRows().find(x=>x.status===1)||scopeRows()[0];
 $('popDetail').disabled=!t;if(!$('details').hidden)$('inspectorLabel').textContent=list.length>1?'批量选择':'任务详情';
 if(!t){$('details').innerHTML='<p>选择一项任务查看详情。</p>';return}
 $('popDetail').onclick=()=>platform.open('detail',{ids:list.length?list.map(a=>a.id):[t.id]});
 if(list.length>1){
  $('details').innerHTML='<h3>'+list.length+' 项任务</h3><p>'+labels.map((s,i)=>{const n=list.filter(x=>x.status===i).length;return n?s+' '+n:''}).filter(Boolean).join('　')+'</p>'+list.map(x=>'<div class="selItem"><i class="pill s'+x.status+'">'+pad(x.source)+'</i><div>'+esc(x.name)+'<small>'+esc(times(x))+' · '+labels[x.status]+'</small></div><button class="bare" data-minus="'+x.id+'" title="移出选择">×</button></div>').join('');
  many('[data-minus]').forEach(b=>b.onclick=()=>{selection.delete(b.dataset.minus);paintSelection()});return
 }
 $('details').innerHTML='<small>任务 '+pad(t.source)+'</small>'+describe(t)+(editable()?'<button id="detailsEdit" class="main">编辑任务</button>':'')+(onAir()&&isLead()?'<button id="locate">大厅定位</button>':'');
 const ref=state.sourceRef;
 $('details').insertAdjacentHTML('beforeend','<div class="origin"><small>工作区 · '+esc(state.plan.workspaceName||'默认工作区')+'　'+esc(state.plan.shift||'')+'</small><details><summary>任务标识</summary>'+esc(AIT.scopedId(state.workspace||'local',state.sid,t.id))+'</details>'+(ref?'<p>来源　'+esc(ref.sid)+' / R'+ref.rev+'</p>'+(ref.workspace===state.workspace&&state.days.some(x=>x.sid===ref.sid)?'<button id="sourcePlan">查看原计划</button>':'<small>来源计划不在本库</small>'):'')+'<button id="taskLog">变更记录</button></div>')
 if($('sourcePlan'))$('sourcePlan').onclick=()=>visit(ref.sid)
 $('taskLog').onclick=()=>platform.open('audit')
 if(typeof PulseTools!=='undefined')PulseTools.details(t);
 if($('detailsEdit'))$('detailsEdit').onclick=()=>editWindow(t);if($('locate'))$('locate').onclick=()=>send('screen',{focus:t.id})
}
function editWindow(t,at=null){if(editable())platform.open('task',{id:t?.id||'',at})}
function batch(mode,ids=[...selection],extra={},rev=state.rev){if(!ids.length||!editable())return;return send('batch',{ids,mode,...extra},rev)}
function menu(at,items){
 dismiss();const p=at.getBoundingClientRect?.();ctxFocus=p?at:document.activeElement;
 m.dataset.owner='context';m.removeAttribute('aria-labelledby');m.innerHTML='';m.hidden=false;
 for(const item of items){
  if(!item){m.append(document.createElement('hr'));continue}
  const [name,fn,reason]=item;const b=document.createElement('button');b.textContent=name;b.disabled=!fn;b.title=reason||'';b.setAttribute('role','menuitem');b.onclick=()=>{dismiss();fn()};m.append(b)
 }
 m.style.left=clamp(p?p.left:at.clientX,3,innerWidth-m.offsetWidth-4)+'px';m.style.top=clamp(p?p.bottom+2:at.clientY,3,innerHeight-m.offsetHeight-4)+'px';
 m.querySelector('button:enabled')?.focus({preventScroll:true})
}
function statusAt(at,targets){const rev=state.rev;menu(at,labels.slice(0,state.contract?7:5).map((s,i)=>[s+'　·　'+targets.length+' 项',()=>batch('status',targets,{status:i},rev)]))}
function period(targets,start=null){platform.open('period',{ids:targets,start})}
async function copy(value){try{await navigator.clipboard.writeText(value);note('已复制')}catch{note('剪贴板不可用')}}
function commands(at,t,single=false){
 const list=single?[t.id]:[...selection],scope=single?' · 第 '+pad(t.source)+' 行':' · '+list.length+' 项';
 const rev=state.rev,bar=at.target?.closest('.bar'),lane=at.target?.closest('.lane'),a=[['查看第 '+pad(t.source)+' 行详情',()=>platform.open('detail',{ids:[t.id]})],['复制测试内容'+scope,()=>copy(list.map(id=>task(id).name).join('\n'))]];
 if(bar)a.push(['复制起止时间',()=>copy(times(t))]);
 if(editable()){
  if(isLead())a.push(['归档任务'+scope,()=>send('fileTask',{ids:list},rev)],['删除到回收站'+scope,async()=>{if(await I18n.confirm('移入回收站？可在软件设置中恢复。'))send('delete',{ids:list},rev)}],['任务归档与回收…',()=>platform.open('settings',{tab:'removed'})])
  const locked=list.some(i=>task(i)?.locked);
  if(single||list.length===1){a.push(['编辑任务…',()=>editWindow(t)]);if(state.contract?.capabilities?.includes('sequence-state'))a.push([t.pinned?'取消置顶':'置顶任务',()=>send('taskMeta',{id:t.id,changes:{pinned:!t.pinned}})])}
  if(lane&&!bar){let n=minuteAt(at,lane);a.push(['排到 '+hh(n)+scope,()=>period(list,n)],['在 '+hh(n)+' 新增工作…',()=>editWindow(null,n)])}
  a.push(null,['排入时段'+scope,!locked&&(()=>period(list)),'先解除时段锁定']);
  if(onAir())a.push(['对齐到当前时间'+scope,!locked&&(()=>batch('align',list,{},rev)),'先解除时段锁定'],['设置状态为'+scope+'  ›',()=>statusAt(at,list)]);
  if(single&&isLead()){
   a.push(null,[t.locked?'解锁时段':'锁定时段',()=>send('unlock',{id:t.id},rev)]);
   if(t.group)a.push(['拆出独立时段',()=>send('detach',{id:t.id},rev)]);
   if(onAir())a.push(['大厅定位',()=>send('screen',{focus:t.id},rev)]);

  }
 }
 if(selection.size&&!single)a.push(['清空选择',()=>selectAll(false)]);
 menu(at,a)
}
function minuteAt(e,lane){let r=lane.getBoundingClientRect(),snap=e.altKey?1:+$('snap').value;return clamp(Math.round((zoomMin+(e.clientX-r.left)/r.width*(zoomMax-zoomMin))/snap)*snap,0,1439)}
function clickChart(e){
 if(Date.now()<suppressUntil||e.target.closest('select,#allRows,.handle'))return;
 const t=getRow(e.target);if(!t)return;
 const a=e.target.closest('[data-action]')?.dataset.action;
 if(a==='expand'){toggle(t);return}
 if(a==='edit'){editWindow(t);return}
 if(a==='more'){commands(e.target,t,true);return}
 if(t.parent){let list=entryIds(t),on=!list.every(x=>selection.has(x));if(!e.target.closest('input')&&!e.ctrlKey)selection.clear();for(const id of list)if(on)selection.add(id);else selection.delete(id);paintSelection();return}
 if(editable()&&e.target.closest('.lane')&&!timed(t)&&!e.ctrlKey&&!e.shiftKey&&!t.child){
  const at=minuteAt(e,e.target.closest('.lane'));if(!t.minutes||t.locked)editWindow(t,at);else send('move',{id:t.id,start:at,minutes:t.minutes});return
 }
 if(!e.target.closest('.bar')||!selection.has(t.id)||e.shiftKey||e.ctrlKey)changePick(t.id,e.ctrlKey||e.metaKey||!!e.target.closest('.pick'),e.shiftKey)
}
function context(e){
 const target=e.target;if(target.closest('input:not([type=checkbox]),textarea,[contenteditable=true]'))return;
 e.preventDefault();if(platform.tool||!state||drag)return;
 const t=getRow(target),day=target.closest('[data-day]')?.dataset.day;
 if(day){menu(e,dayMenu(day));return}

 if(t){if(!selection.has(t.id)){if(t.parent){selection.clear();entryIds(t).forEach(id=>selection.add(id));paintSelection()}else changePick(t.id)}commands(e,t);return}
 if(target.closest('#inspector')&&$('details').hidden)return;
 if(target.closest('#inspector'))return menu(e,[['复制字段',()=>copy($('details').innerText)],['独立打开',()=>$('popDetail').click()],['关闭右栏',()=>panel('inspector',false)]]);
 if(target.closest('#workbar,#mainBar'))return menu(e,[['查看当天测试',()=>$('meta').click()],['打开大厅',()=>$('open').click()]]);
 if(target.closest('.axis .lane'))return menu(e,[['定位现在',()=>{const r=$('chart').querySelector('.now:not([hidden])');if(r)r.scrollIntoView({inline:'center',block:'nearest'});else note('当前时刻在显示范围外') }],...Array.from($('zoom').options,o=>[o.textContent,()=>{$('zoom').value=o.value;chart()}])]);
 menu(e,[['全选当前结果',()=>selectAll(true)],['清空选择',()=>selectAll(false)],['清除筛选',clearFilter],null,...Object.entries(sortNames).map(([mode,name])=>[name,editable()&&(()=>PulseView.set({sort:mode}))]),['新增任务…',editable()&&(()=>editWindow(null))]])
}
function shortcuts(e){
 if(e.key==='Escape'){
  if(!m.hidden){(m.dataset.owner==='context'?ctxFocus:$(m.dataset.owner))?.focus();dismiss();return}
  if(platform.tool)return closeWorkspaceDialog();
  if(drag)return cancelDrag();
  if($('inspector')?.classList.contains('pv-expanded')){$('pv-expand').click();return}
  if(PulseView.compact()){panel('rail',false);panel('inspector',false)}
  else selectAll(false);return
 }
 if(platform.tool)return;
 if(!m.hidden){
  if(e.key==='Tab'){dismiss();return}
  if(['ArrowLeft','ArrowRight'].includes(e.key)&&ids.includes(m.dataset.owner)){e.preventDefault();openMenu(ids[(ids.indexOf(m.dataset.owner)+(e.key==='ArrowRight'?1:-1)+ids.length)%ids.length]);return}
  if(['ArrowUp','ArrowDown','Home','End'].includes(e.key)){e.preventDefault();const all=many('button:enabled',m);all[e.key==='Home'?0:e.key==='End'?all.length-1:(all.indexOf(document.activeElement)+(e.key==='ArrowDown'?1:-1)+all.length)%all.length]?.focus();return}
 }
 if(e.target.closest('input,textarea,select,[contenteditable]')||drag)return;
 if(e.shiftKey&&e.key==='F10'){e.preventDefault();const el=e.target.closest('[data-row]')||document.querySelector('.gridrow.picked');if(el){const t=getRow(el);if(!selection.has(t.id))changePick(t.id);commands(el,t)}return}
 if(e.key==='F10'||e.altKey&&e.key.toLowerCase()==='f'){e.preventDefault();openMenu('fileMenu');return}
 if(e.key==='ArrowDown'&&ids.includes(e.target.id)){e.preventDefault();openMenu(e.target.id);return}
 if(e.ctrlKey&&e.key.toLowerCase()==='a'){e.preventDefault();selectAll(true);return}
 if(e.key===' '&&e.target.classList.contains('gridrow')){e.preventDefault();changePick(getRow(e.target).id,true,e.shiftKey);return}
 if(!e.ctrlKey)return;
 const k={n:'add',o:'load',s:'save',z:'undo',y:'redo',',':'appearance',b:'railToggle',i:'detailsToggle'}[e.key.toLowerCase()];if(k){e.preventDefault();handleMenu(k)}
}
