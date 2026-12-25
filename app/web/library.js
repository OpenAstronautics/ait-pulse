'use strict';
const folders=()=>[...new Set(state.days.map(x=>x.workspaceName||'默认工作区'))]
function planAction(day,k){
 const x=state.days.find(a=>a.sid===day)
 if(!x||x.kind==='live')return
 if(k==='trashPlan'&&!I18n.confirm('移入回收站？可以从左侧回收站还原。'))return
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
 const row=(a,b)=>'<div class="flex">'+input(a)+input(b)+'</div>'
 el.innerHTML='<h2>场景配置</h2><p>在本机保存航天器和测试场景。新建测试日时自动填入默认配置，已有计划保持不变。</p>'+
 '<div id="presetRows" class="flex"><label>已保存的配置<select id="profileSelect">'+opt('','新建配置')+list.map(x=>opt(x.id,x.name+(x.id===pref.defaultPreset?' · 默认':''),x.id===selected)).join('')+'</select></label>'+
 '<button id="newProfile">＋ 新建</button><button id="importProfile">导入</button><input type="file" hidden id="profileInput" accept=".aitprofile"><button id="exportProfile">导出</button></div>'+
 '<div class="profileForm"><div class="flex">'+field('comboName','配置名称',saved?.name||'')+'<button id="fromPlan">从当前测试日填入</button></div>'+
 row('model','serial')+row('place','stage')+row('workspaceName','shift')+rosterField('preset_teamOptions',saved?.teamOptions)+
 '<p>名单用于多选。默认参加单位留空时，新任务不预选任何单位。两项都会保存到 .aitprofile。</p>'+input('defaultTeam')+'</div>'+
 '<div class="flex profileActions"><button class="main" id="storeCombo">保存配置</button><button id="defaultProfile" data-operation="default">'+(saved&&pref.defaultPreset===selected?'取消默认':'设为默认')+'</button><button id="deleteProfile">删除</button><span role="status" id="profileStatus"></span></div>'+
 '<details class="profileFallback"><summary>通用默认值和位置候选</summary><p>未选择场景配置时使用。位置候选可在当天测试中选取。</p><div class="flex">'+field('defaultModel','默认型号',pref.defaultModel||'')+field('placeList','常用位置（顿号分隔）',pref.locations||'')+'</div><button id="fallbackSave">保存通用默认值</button></details>'
 const chosen=new Set(selected?[selected]:[]);
 const container=document.createElement('section');container.className='pv-profile-container';
 container.innerHTML='<div class="pv-profile-toolbar"><button id="pv-profile-add">＋ 新建</button><button id="pv-profile-edit">编辑</button><button id="pv-profile-delete">删除所选</button><button id="pv-profile-activate">启用</button><button id="pv-profile-import">导入</button><button id="pv-profile-export">导出</button></div><div class="pv-profile-list"><table><thead><tr><th><input id="pv-profile-all" type="checkbox"></th><th>配置名称</th><th>型号 / 位置</th><th>启用</th></tr></thead><tbody>'+list.map(x=>'<tr data-id="'+esc(x.id)+'"><td><input type="checkbox"></td><td>'+esc(x.name)+'</td><td>'+esc(x.model)+' / '+esc(x.place)+'</td><td>'+(x.id===pref.defaultPreset?'●':'')+'</td></tr>').join('')+'</tbody></table></div>';
 $('presetRows').before(container);$('presetRows').hidden=true;
 const rows=[...container.querySelectorAll('tbody tr')];let anchor=-1;
 function paint(){
  const all=$('pv-profile-all');all.checked=rows.length>0&&chosen.size===rows.length;all.indeterminate=chosen.size>0&&chosen.size<rows.length;
  for(const r of rows){const on=chosen.has(r.dataset.id);r.classList.toggle('selected',on);r.querySelector('input').checked=on}}
 for(const [i,r] of rows.entries()){r.onclick=e=>{if(e.shiftKey&&anchor>=0){for(let n=Math.min(anchor,i);n<=Math.max(anchor,i);n++)chosen.add(rows[n].dataset.id)}else{if(chosen.has(r.dataset.id))chosen.delete(r.dataset.id);else chosen.add(r.dataset.id);anchor=i}paint()};r.ondblclick=()=>change(r.dataset.id);r.oncontextmenu=e=>{e.preventDefault();if(!chosen.has(r.dataset.id)){chosen.clear();chosen.add(r.dataset.id);paint()}menu(e,[['编辑',()=>change(r.dataset.id)],['启用',()=>save({defaultPreset:r.dataset.id},r.dataset.id,'已启用')],['删除所选',()=>removeChosen()]])}}
 $('pv-profile-all').onchange=e=>{chosen.clear();if(e.target.checked)rows.forEach(r=>chosen.add(r.dataset.id));paint()};
 function single(){if(chosen.size!==1){note('请选择一项配置');return null}return [...chosen][0]}
 function removeChosen(){if(chosen.size&&I18n.confirm('删除所选 '+chosen.size+' 项配置？'))save({presets:list.filter(x=>!chosen.has(x.id)),defaultPreset:chosen.has(pref.defaultPreset)?'':pref.defaultPreset||''},'','已删除')}
 $('pv-profile-add').onclick=()=>change('');$('pv-profile-edit').onclick=()=>{const id=single();if(id)change(id)};$('pv-profile-delete').onclick=removeChosen;
 $('pv-profile-activate').onclick=()=>{const id=single();if(id&&switchable())save({defaultPreset:id},id,'已启用')};
 $('pv-profile-import').onclick=()=>$('profileInput').click();$('pv-profile-export').onclick=()=>{const id=single();if(id)saveExchange('profilefile',()=>AIT.profileFile(list.find(x=>x.id===id)))};
 paint();
 const current=()=>$('profileSelect').value
 const page=id=>presetsPage(el,id)
 const fill=x=>{for(const [k] of presetFields)$('preset_'+k).value=x[k]||'';markDirty(true)}
 const save=async (x,id,message)=>{
  try{if(await platform.savePrefs(x)){toolClean();page(id);$('profileStatus').textContent=message}}
  catch(e){note(e.message)}
 }
 const generic=()=>({defaultModel:text('defaultModel'),locations:text('placeList')})
 const change=id=>{if(switchable())page(id);else $('profileSelect').value=selected}
 $('profileSelect').oninput=e=>e.stopPropagation()
 $('profileSelect').onchange=()=>change(current())
 $('newProfile').onclick=()=>{change('');$('comboName').focus()}
 $('fromPlan').onclick=()=>{if(!dirty||I18n.confirm('用当前测试日的场景信息填入表单？'))fill(state.plan)}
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
 $('defaultProfile').disabled=$('deleteProfile').disabled=$('exportProfile').disabled=!saved
 $('defaultProfile').onclick=()=>{if(!switchable())return;save({defaultPreset:pref.defaultPreset===selected?'':selected},selected,'默认配置已更新')}
 $('deleteProfile').onclick=()=>{if(I18n.confirm('删除配置「'+saved.name+'」及其未保存修改？已有计划不受影响。'))save({presets:list.filter(x=>x!==saved),defaultPreset:pref.defaultPreset===selected?'':pref.defaultPreset||''},'','配置已删除')}
 $('importProfile').onclick=()=>$('profileInput').click()
 $('profileInput').onchange=async e=>{
  const input=e.target
  try{
   const record=AIT.readProfile(await readExchange(input.files[0],'aitprofile'))
   if(!input.isConnected||!switchable())return
   page('');let name=record.name,n=1
   while(list.some(x=>x.name===name))name=record.name.slice(0,90)+' ('+(++n)+')'
   $('comboName').value=name;fill(record);$('profileStatus').textContent='已读取，请核对后保存'
  }catch(e){note(e.message)}finally{input.value=''}
 }
 $('exportProfile').onclick=()=>profileChanged()?note('请先保存修改再导出'):saveExchange('profilefile',()=>AIT.profileFile(saved))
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
 function fill(force){
  const item=list.find(x=>x.id===el.value)||original
  const fields=presetFields.map(([k,t,id])=>[k,t,ids[k]||id]).filter(([k])=>item[k]||k==='teamOptions'||k==='defaultTeam')
  const conflict=fields.filter(([k,,id])=>text(id)&&text(id)!==item[k])
  if(!force&&conflict.length&&!I18n.confirm('用所选场景替换'+conflict.map(x=>x[1]).join('、')+'？取消将保留当前内容。')){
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

