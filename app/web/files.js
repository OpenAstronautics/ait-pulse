'use strict';
async function replacePlan(op,params={},rev=state.rev){
 if(op==='demo'&&!platform.tool&&state.plan.tasks.length){return platform.open('plan',{demo:true})}
 if(op==='replace'){op='import';params.overwrite=state.kind==='draft'&&!state.removed?.length;
 if(params.overwrite&&state.plan.tasks.length&&!confirm('覆盖此草稿的工作内容？现场计划保持不变。'))return false}
 if(op==='history')op='archive';
 if(!await send(op,params,rev))return false;
 if(platform.tool){platform.channel.postMessage({action:'visit',sid:state.kind==='live'?'':state.sid});close()}
 else{resetSelection();refreshWorkspace()}
 return true
}
async function download(kind){
 if(platform.desktop){
  const result=await platform.run(kind,kind==="template"?"":state.sid);
  if(result==='ok')note('文件已保存');
  return
 }
 try{
  const url=kind==='template'?'/template':'/api/export?mode='+kind+'&sid='+state.sid;
  const r=await fetch(url,{headers:{'X-Pulse':token},cache:'no-store'});
  if(!r.ok)throw Error((await r.json()).error);
  const a=document.createElement('a');a.href=URL.createObjectURL(await r.blob());
  a.download=decodeURIComponent(r.headers.get('Content-Disposition').split("''")[1]);a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000);
 }catch(e){note('保存失败 · '+e.message)}
}
function openImport(){
 modal('导入工作内容','<p>每天开始时，用一张 Excel 表录入当天任务。每行一项，第 1 行保留以下四个表头。</p><div class="example"><b>序号</b><b>测试内容</b><b>参加单位</b><b>备注</b><span>5</span><span>DEMO-05 演示资料检查</span><span>推进</span><span>09:15，30m，并行展开</span></div>'+
 btn('getBlank','下载空模板','没有表格时从这里开始。序号留空自动补齐，参加单位可用顿号分隔。')+
 btn('chooseFile','选择填好的 Excel','仅接收单工作表 .xlsx，最多 500 项。预览后导入草稿，不影响指挥现场。')+
 '<h3>测试编排序列</h3>'+btn('loadSequence','导入序列 · .aitseq','复用任务、时段、分组与顺序。始终创建新草稿，不带执行进度。')+'<input id="sequenceInput" hidden type="file" accept=".aitseq">'+
 '<p>测试内容必填。备注中可以写开始时间、时长和串并行方式。没有时刻的任务可稍后在图上排入。历史进度请从「设置 → 数据与恢复」找回。</p>',null,'',true);
 $('loadSequence').onclick=()=>$('sequenceInput').click()
 $('sequenceInput').onchange=e=>previewSequence(e.target)
 $('chooseFile').onclick=()=>$('file').click();$('getBlank').onclick=()=>download('template')
}
$('load').onclick=openImport;
function bindTeamReview(plan){
 const field=$('newTeamOptions'),warning=$('rosterWarning')
 const actual=[...new Set(plan.tasks.flatMap(t=>teams(t.team)))]
 function refresh(){
  const roster=teams(field.value),other=actual.filter(x=>!roster.includes(x))
  warning.hidden=!roster.length||!other.length
  warning.textContent=warning.hidden?'':'名单外的分系统将按原文保留，请核实 '+other.join('、')
 }
 field.oninput=refresh
 $('combo').addEventListener('change',refresh)
 refresh()
}
function review(p){
 const tasks=p.tasks;if(!Array.isArray(tasks))throw Error('没有有效的任务列表');

 return '<div class="note">'+tasks.length+' 项任务　'+tasks.filter(t=>!timed(t)).length+' 项待排时　'+new Set(tasks.map(x=>x.group).filter(Boolean)).size+' 个共享时段</div>'+
 '<p id="rosterWarning" class="warning" hidden></p>'+
 '<table><thead><tr><th>序号</th><th>测试内容</th><th>参加单位</th><th>备注</th><th>识别时段</th></tr></thead><tbody>'+
 tasks.map(t=>'<tr><td>'+esc(t.source)+'</td><td>'+esc(t.name)+'</td><td>'+esc(t.team)+'</td><td>'+esc(t.note)+'</td><td>'+esc(times(t))+(t.group?' · 共享':'')+'</td></tr>').join('')+'</tbody></table>'
}
async function readFile(input,backup){
 const f=input.files[0];input.value='';if(!f)return;
 modal('正在检查文件','<p id="reading">'+esc(f.name)+'</p>',null);
 const el=$('reading'),baseline=state.rev;
 try{
  if(f.size>16*1024*1024)throw Error('文件大小上限为 16 MiB');
  if(!(backup?/\.json$/i:/\.xlsx$/i).test(f.name))throw Error(backup?'请选择 Pulse 完整进度 .json':'仅接受四列 .xlsx 工作表');
  const data=backup?JSON.parse(await f.text()):await api('/api/import',f);
  if(backup&&(!['Pulse1','Pulse2'].includes(data.format)||!data.plan||!data.clocks))throw Error('请选择本程序导出的完整进度');
  if(el!==$('reading'))return;
  const plan=backup?data.plan:data;
  const draft=state.kind==='draft',base=draft?state.plan:{workspaceName:state.plan.workspaceName,model:state.prefs.defaultModel}
  const scene=backup?'<p>将恢复计划、执行状态、顺序和两只计时器。保留本机外观与显示偏好。</p>':
   '<label>场景配置<select id="combo"></select></label><div class="flex">'+field('importDay','测试日期',base.day||plan.day,'date')+field('importTitle','大厅标题',base.title||plan.title)+'</div>'+
   '<div class="flex">'+field('importModel','型号',base.model)+field('importPlace','航天器所在位置',base.place,'text','list="locations"')+places()+'</div>'+
   '<div class="flex">'+field('phase','测试阶段',base.stage)+field('serial','期号 / 器号',base.serial)+'</div>'+formExtras(base)
  modal(backup?'恢复进度 · '+plan.day:'核对工作内容',scene+review(plan),()=>{
   if(!backup){
    if(!text('importDay'))throw Error('请选择计划日期')
    plan.day=text('importDay');plan.title=text('importTitle')||'当日测试执行计划'
    readSceneFields(plan,{model:'importModel',place:'importPlace'})
    if(draft)plan.sections=state.plan.sections
   }
   return replacePlan(backup?'restore':'replace',{plan,sceneApplied:!backup,clocks:data.clocks,removed:data.removed||[],sourceRef:data.sourceRef},baseline)
  },backup?'恢复到草稿':'导入到草稿',true)
  if(!backup){attachPresets(draft,{model:'importModel',place:'importPlace'});bindTeamReview(plan)}
 }catch(e){
  if(el!==$('reading'))return;
  modal('未更改当前计划','<p class="danger">'+esc(e.message)+'</p>'+btn('retry','重新选择文件',backup?'选择完整进度 JSON':'仅支持四列 .xlsx')+(backup?'':btn('getBlank','下载空模板','序号、测试内容、参加单位、备注')),null);
  $('retry').onclick=()=>input.click();if($('getBlank'))$('getBlank').onclick=()=>download('template')
 }
}
$('file').onchange=()=>readFile($('file'),false);$('restoreFile').onchange=()=>readFile($('restoreFile'),true);
$('save').onclick=()=>{
 modal('导出与交接','<p>'+esc(planLabel(state.plan))+'　R'+state.rev+'</p><p>进度已自动保存。按用途选择文件，可连续导出多份。</p><h3>测试编排序列</h3>'+btn('exportSequence','导出序列 · .aitseq','保留任务、时段、分组与手动顺序。场景配置请从软件设置单独导出。')+'<h3>工作表</h3>'+
 btn('list','工作内容 · Excel','四列原始格式，含临时新增任务。适合再次编辑、重新导入。执行状态不随表转移。')+
 btn('result','当日执行结果 · Excel','含计划时段、执行状态、实际开始与完成时间。适合当天汇报，不可作为计划导入。')+
 btn('handover','次日交接表 · Excel','把今天的任务列为前日工作，标出完成情况和交接日期。用于交班查阅。')+
 '<h3>备份</h3>'+btn('backup','完整进度 · JSON','换机或封存时使用。保留任务、时段、排序、状态、计时器和近期日志。到「设置 → 数据与恢复」恢复进度。'),null);
 $('exportSequence').onclick=()=>saveExchange('sequencefile',()=>AIT.sequenceFile(state.plan))
 for(const k of ['list','result','handover','backup'])$(k).onclick=()=>download(k)
}

const exchangeLimit=ext=>ext==='aitprofile'?65536:4194304
async function readExchange(f,ext){
 if(!f||!f.name.toLowerCase().endsWith('.'+ext))throw Error('请选择 .'+ext+' 文件')
 if(f.size>exchangeLimit(ext))throw Error('文件过大，无法读取')
 try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer()))}
 catch{throw Error('文件损坏或编码不正确，请重新导出')}
}
async function saveExchange(command,produce){
 try{
  const ext=command==='profilefile'?'aitprofile':'aitseq',json=JSON.stringify(produce(),null,2)
  const content=new Blob([json],{type:'application/json'})
  if(content.size>exchangeLimit(ext))throw Error('文件过大，请精简内容后再试')
  if(platform.desktop){
   if(await platform.run(command,json)==='ok')note('文件已保存')
   return
  }
  const a=document.createElement('a');a.href=URL.createObjectURL(content);a.download='AIT-Pulse.'+ext
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),5000)
 }catch(e){note('保存失败 · '+e.message)}
}
async function previewSequence(input){
 try{
  const baseline=state.rev,doc=AIT.readSequence(await readExchange(input.files[0],'aitseq'))
  if(!input.isConnected)return
  const p={...doc,title:'当日测试执行计划',workspaceName:state.plan.workspaceName||'默认工作区',sections:Object.fromEntries(Object.keys(state.plan.sections).map(k=>[k,[]]))}
  modal('核对测试编排序列','<p>'+(p.sample?'演示序列。':'')+'新建草稿，所有任务从未开始状态起步。当前计划和现场保持不变。</p>'+
   '<label>场景配置<select id="combo"></select></label><div class="flex">'+field('newDate','测试日期',dated(beijing()),'date')+field('newModel','型号',state.prefs.defaultModel||'')+'</div>'+
   field('newLocation','航天器所在位置','','text','list="locations"')+places()+'<div class="flex">'+field('phase','测试阶段')+field('serial','期号 / 器号')+'</div>'+formExtras(p)+review(p),
   async()=>{
    p.day=text('newDate');if(!p.day)throw Error('请选择日期')
    readSceneFields(p)
    const ok=await send('import',{plan:p,overwrite:false,sequence:true},baseline)
    if(ok)platform.channel.postMessage({action:'visit',sid:state.sid})
    return ok
   },'新建草稿',true)
  attachPresets(false);bindTeamReview(p)
 }catch(e){note(e.message)}finally{input.value=''}
}
