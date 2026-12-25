'use strict';
const folders=()=>[...new Set(state.days.map(x=>x.workspaceName||'默认工作区'))]
async function planAction(day,k){
 const x=state.days.find(a=>a.sid===day)
 if(!x||x.kind==='live')return
 if(k==='trashPlan'&&!await I18n.confirm('移入回收站？可以从左侧回收站还原。'))return
 api('/api/change',{sid:day,op:k,rev:x.rev,kind:x.kind,run:state.run,request:crypto.randomUUID()}).then(()=>loadNow()).catch(e=>note(e.message))
}
function dayMenu(day){
 const x=state.days.find(a=>a.sid===day)
 const a=[['打开此场次',()=>visit(day)],['复制为新测试日…',isLead()&&(()=>platform.open('plan',{sid:day,copy:true}))],['导出与交接…',()=>platform.open('exporter',{sid:day})]]
 if(isLead()&&x.kind!=='live'){
  if(['trash','archived'].includes(x.kind))a.push(['还原测试日',()=>planAction(day,'recoverPlan')])
  else a.push(['归档测试日',()=>planAction(day,'filePlan')])
  if(x.kind!=='trash')a.push(['删除到回收站…',()=>planAction(day,'trashPlan')])
 }
 return a
}
const presetFields=[['model','型号','newModel'],['place','航天器所在位置','newLocation'],['stage','测试阶段','phase'],['serial','期号 / 器号','serial'],['defaultTeam','新任务默认参加单位','newTeam'],['teamOptions','可选分系统名单','newTeamOptions'],['shift','班次','newShift'],['workspaceName','工作区','newSpace']]
function rosterField(id,value=''){
 return '<label>可选分系统名单<textarea id="'+id+'" rows="2" maxlength="500" placeholder="每行一个，或用顿号分隔">'+esc(value)+'</textarea></label>'
}
function formExtras(p){
 return field('newSpace','工作区（可以新建）',p.workspaceName||'默认工作区','text','list="spaces"')+'<datalist id="spaces">'+folders().map(x=>opt(x,x)).join('')+'</datalist><div class="flex">'+field('newTeam','新任务默认参加单位',p.defaultTeam||'')+field('newShift','班次',p.shift||'')+'</div>'+rosterField('newTeamOptions',p.teamOptions)
}
function presetsPage(el,selected=''){
 const list=(platform.local.presets||[]).map(x=>({...x,teamOptions:x.teamOptions??x.defaultTeam??''})),pref=platform.local
 const saved=list.find(x=>x.id===selected)
 const input=key=>field('preset_'+key,presetFields.find(([k])=>k===key)[1],saved?.[key]||'')
 el.classList.add('ait-settings','pv-profiles');
 const columns=list.map(x=>'<tr data-id="'+esc(x.id)+'"><td><input aria-label="'+esc(x.name)+'" type="checkbox"></td>'+
  '<td data-user-content title="'+esc(x.name)+'">'+esc(x.name)+'</td><td data-user-content title="'+esc([x.model,x.place].filter(Boolean).join(' / '))+'">'+esc([x.model,x.place].filter(Boolean).join(' / ')||'—')+'</td>'+
  '<td>'+(x.id===pref.defaultPreset?'<span class="pv-default">默认</span>':'')+'</td></tr>').join('');
 el.innerHTML='<div class="ait-settings-stack"><div><h2>场景配置</h2><p>默认场景只用于新建测试日，已有计划保持不变。</p></div>'+
  '<div class="pv-profile-split"><section class="pv-profile-container ait-settings-block ait-settings-stack" id="presetRows">'+
  '<div class="pv-settings-top"><h3>场景库</h3><span class="pv-profile-count"><span>已选</span> <b id="pv-profile-count"></b> / '+list.length+'</span></div>'+
  '<div class="pv-profile-toolbar ait-settings-actions"><div class="ait-settings-actions"><button id="pv-profile-add">＋ 新建</button><button id="pv-profile-edit">编辑</button>'+
  '<button id="pv-profile-activate" data-operation="default">设为默认</button></div><div class="ait-settings-actions"><button id="pv-profile-import">导入</button>'+
  '<input type="file" hidden id="profileInput" accept=".aitprofile"><button id="pv-profile-export">导出</button><button id="pv-profile-delete">删除所选</button></div></div>'+
  '<div class="pv-profile-list ait-settings-scroll"><table style="user-select:none"><thead><tr><th><input id="pv-profile-all" type="checkbox" aria-label="全选"></th><th>配置名称</th><th>型号 / 位置</th><th>默认</th></tr></thead><tbody>'+columns+'</tbody></table>'+
  (list.length?'':'<p class="pv-empty">暂无配置。新建场景或导入 .aitprofile 文件。</p>')+'</div></section>'+
  '<section class="pv-profile-editor ait-settings-stack ait-settings-block" style="--ait-field-width:12rem"><div class="pv-settings-top"><h3>'+(saved?'编辑配置':'新建配置')+'</h3><button id="fromPlan">从当前测试日填入</button></div>'+
  '<div class="ait-settings-grid">'+field('comboName','配置名称',saved?.name||'')+input('workspaceName')+input('model')+input('serial')+input('place')+input('stage')+
  input('defaultTeam')+input('shift')+rosterField('preset_teamOptions',saved?.teamOptions)+'</div>'+
  '<div class="ait-settings-actions pv-editor-actions"><span role="status" id="profileStatus"></span><button class="main" id="storeCombo">保存配置</button></div></section></div>'+
  '<details class="profileFallback ait-settings-block"><summary>通用默认值和位置候选</summary><div class="ait-settings-stack"><p>未选择场景配置时使用。位置候选可在当天测试中选取。</p>'+
  '<div class="ait-settings-grid">'+field('defaultModel','默认型号',pref.defaultModel||'')+field('placeList','常用位置（顿号分隔）',pref.locations||'')+'</div>'+
  '<div class="ait-settings-actions"><button id="fallbackSave">保存通用默认值</button></div></div></details></div>';
 const chosen=new Set(selected?[selected]:[]),container=$('presetRows');
 const rows=[...container.querySelectorAll('tbody tr')];let anchor=-1;
 function paint(){
  const all=$('pv-profile-all');all.disabled=!rows.length;all.checked=rows.length>0&&chosen.size===rows.length;all.indeterminate=chosen.size>0&&chosen.size<rows.length;
  $('pv-profile-count').textContent=chosen.size;
  for(const id of ['pv-profile-edit','pv-profile-activate','pv-profile-export'])$(id).disabled=chosen.size!==1;
  $('pv-profile-delete').disabled=!chosen.size;
  $('pv-profile-activate').textContent=chosen.size===1&&chosen.has(pref.defaultPreset)?'取消默认':'设为默认';
  for(const r of rows){const on=chosen.has(r.dataset.id);r.classList.toggle('selected',on);r.querySelector('input').checked=on}
 }
 const page=id=>presetsPage(el,id);
 const change=async id=>{if(!dirty||await switchable()){page(id);$('comboName').focus()}};
 const toggle=async id=>{if(!dirty||await switchable())save({defaultPreset:id===pref.defaultPreset?'':id},id,'默认配置已更新')};
 async function removeChosen(){
  if(!chosen.size||!await I18n.confirm('删除所选 '+chosen.size+' 项配置？')||dirty&&!await switchable())return;
  save({presets:list.filter(x=>!chosen.has(x.id)),defaultPreset:chosen.has(pref.defaultPreset)?'':pref.defaultPreset||''},'','已删除')
 }
 function exportOne(id){
  if(id===selected&&profileChanged())return note('请先保存修改再导出');
  saveExchange('profilefile',()=>AIT.profileFile(list.find(x=>x.id===id)))
 }
 for(const [i,r] of rows.entries()){
  r.onclick=e=>{
   if(e.shiftKey&&anchor>=0){for(let n=Math.min(anchor,i);n<=Math.max(anchor,i);n++)chosen.add(rows[n].dataset.id)}
   else{if(chosen.has(r.dataset.id))chosen.delete(r.dataset.id);else chosen.add(r.dataset.id);anchor=i}
   paint()
  };
  r.ondblclick=()=>change(r.dataset.id);
  r.oncontextmenu=e=>{
   e.preventDefault();const id=r.dataset.id;
   if(!chosen.has(id)){chosen.clear();chosen.add(id);paint()}
   menu(e,[...(chosen.size===1?[['编辑',()=>change(id)],[id===pref.defaultPreset?'取消默认':'设为默认',()=>toggle(id)],['导出',()=>exportOne(id)]]:[]),['删除所选',removeChosen]])
  }
 }
 $('pv-profile-all').onchange=e=>{chosen.clear();anchor=-1;if(e.target.checked)rows.forEach(r=>chosen.add(r.dataset.id));paint()};
 $('pv-profile-add').onclick=()=>change('');$('pv-profile-edit').onclick=()=>change([...chosen][0]);$('pv-profile-delete').onclick=removeChosen;
 $('pv-profile-activate').onclick=()=>toggle([...chosen][0]);
 $('pv-profile-import').onclick=()=>$('profileInput').click();$('pv-profile-export').onclick=()=>exportOne([...chosen][0]);
 paint();
 const fill=x=>{for(const [k] of presetFields)$('preset_'+k).value=x[k]||'';markDirty(true)}
 const save=async (x,id,message)=>{
  try{if(await platform.savePrefs(x)){toolClean();page(id);$('profileStatus').textContent=message}}
  catch(e){note(e.message)}
 }
 const generic=()=>({defaultModel:text('defaultModel'),locations:text('placeList')})
 $('fromPlan').onclick=async()=>{if(!dirty||await I18n.confirm('用当前测试日的场景信息填入表单？'))fill(state.plan)}
 $('storeCombo').onclick=()=>{
  try{
   const values=Object.fromEntries(presetFields.map(([k])=>[k,text('preset_'+k)]))
   const record={id:selected||crypto.randomUUID(),...AIT.profileFile({name:text('comboName'),...values}).data}
   if(list.some(x=>x.id!==selected&&x.name===record.name))throw Error('已有同名配置，请更换名称')
   if(!saved&&list.length>=100)throw Error('最多保存 100 份配置')
   save({...generic(),presets:[record,...list.filter(i=>i.id!==selected)]},record.id,'已保存')
  }catch(e){note(e.message)}
 }
 $('fallbackSave').onclick=async()=>{
  try{if(await platform.savePrefs(generic())){note('通用默认值已保存');if(!profileChanged())toolClean()}}catch(e){note(e.message)}
 }
 const profileChanged=()=>text('comboName')!==(saved?.name||'')||presetFields.some(([k])=>text('preset_'+k)!==(saved?.[k]||''))
 $('profileInput').onchange=async e=>{
  const input=e.target
  try{
   const record=AIT.readProfile(await readExchange(input.files[0],'aitprofile'))
   if(!input.isConnected||dirty&&!await switchable())return
   page('');let name=record.name,n=1
   while(list.some(x=>x.name===name))name=record.name.slice(0,90)+' ('+(++n)+')'
   $('comboName').value=name;$('comboName').focus();fill(record);$('profileStatus').textContent='已读取，请核对后保存'
  }catch(e){note(e.message)}finally{input.value=''}
 }
}
function readSceneFields(p,ids={}){
 for(const [k,,id] of presetFields)p[k]=text(ids[k]||id)
 p.teamOptions=teams(p.teamOptions).join('、')
 p.workspaceName||='默认工作区'
}
function attachPresets(copyMode,ids={}){
 const saved=(platform.local.presets||[]).map(x=>({...x,teamOptions:x.teamOptions??x.defaultTeam??''}))
 const list=[...saved,...state.days.filter(d=>!d.sample&&!['archived','trash'].includes(d.kind)&&d.count).slice(0,12).map(d=>({...d,id:d.sid,name:'最近 · '+planLabel(d)}))]
 const el=$('combo')
 el.innerHTML=opt('','选择场景配置或最近记录')+list.map(x=>opt(x.id,x.name)).join('')
 let previous=''
 const original=Object.fromEntries(presetFields.map(([k,,id])=>[k,$(ids[k]||id).value]))
 async function fill(force){
  const item=list.find(x=>x.id===el.value)||original
  const fields=presetFields.map(([k,t,id])=>[k,t,ids[k]||id]).filter(([k])=>item[k]||k==='teamOptions'||k==='defaultTeam')
  const conflict=fields.filter(([k,,id])=>text(id)&&text(id)!==item[k])
  if(!force&&conflict.length&&!await I18n.confirm('用所选场景替换'+conflict.map(x=>x[1]).join('、')+'？取消将保留当前内容。')){
   el.value=previous
   return
  }
  for(const [k,,id] of fields)$(id).value=item[k]||''
  previous=el.value
 }
 el.onchange=()=>fill(false)
 if(!copyMode&&saved.some(x=>x.id===platform.local.defaultPreset)){el.value=platform.local.defaultPreset;fill(true)}
}
function removedPage(el){
 el.innerHTML='<p>本场次已归档与移入回收站的任务。恢复时保留原序号、时段和工作内容。</p><div id="vaultRows"></div>'
 const list=state.removed||[]
 if(!list.length){$('vaultRows').textContent='暂无记录';return}
 AIT.records($('vaultRows'),list.map(r=>({id:r.task.id,title:r.task.source+' · '+r.task.name,detail:r.kind==='trash'?'回收站':'已归档',actions:[{id:'restore',label:'还原',disabled:!isLead()||!editable()}]})),async id=>{
  if(await send('restoreTask',{ids:[id]}))removedPage(el)
 })
}

