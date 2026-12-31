'use strict';
const menus={
 fileMenu:[['新建测试日…','empty'],['导入工作内容…','load','Ctrl+O'],['下载空模板','template'],null,['导出与交接…','save','Ctrl+S'],['历史与备份恢复','data'],null,['场景配置…','presets'],['软件设置…','appearance','Ctrl+,']],
 editMenu:[['新增任务…','add','Ctrl+N'],['撤销','undo','Ctrl+Z'],null,['重做','redo','Ctrl+Y'],['当天测试…','meta'],['校时…','clockEdit'],['变更记录','logBtn']],
 viewMenu:[['任务甘特图','tasks'],['合并共享时段','shared'],['分系统泳道','swim'],null,['切换导航栏','railToggle','Ctrl+B'],['切换任务详情','detailsToggle','Ctrl+I'],null,['打开大厅','open']],
 helpMenu:[['使用说明与快捷键','help'],['关于 AIT Pulse','about']]
};
const m=$('dropdown'),ids=Object.keys(menus);
function dismiss(){m.hidden=true;for(const id of ids)$(id).setAttribute('aria-expanded','false')}
function handleMenu(k){
 dismiss(); if(['tasks','shared','swim'].includes(k))return PulseView.set({layout:{tasks:'task',shared:'group',swim:'team'}[k]});
 if(k==='template')return download(k);
 if(k==='empty')return platform.open('plan');
 if(k==='help'||k==='about')return platform.open('guide',{about:k==='about'});
 if(['presets','data','appearance','screen','plan','connect'].includes(k))return platform.open('settings',{tab:k});
 $(k)?.click()
}
function openMenu(id,focus=true){
 dismiss();AIT.populateMenu(m,$(id),menus[id],handleMenu,k=>k==='undo'&&$('undo').disabled,focus)
}
for(const id of ids){
 const b=$(id);b.onclick=()=>{if(!m.hidden&&m.dataset.owner===id)dismiss();else openMenu(id)};
 b.onpointerenter=()=>{if(!m.hidden&&m.dataset.owner!==id)openMenu(id)};
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('#dropdown,nav'))dismiss()});
window.addEventListener('blur',dismiss);window.addEventListener('resize',dismiss);
function showHelp(){modal('使用说明 · AIT Pulse 0.7.2',
 '<h3>早班准备</h3><p>文件 → 下载空模板。只填写序号、测试内容、参加单位、备注。序号留空会自动补齐。文件 → 导入工作内容，预览后确认日期。也可直接新增任务。</p>'+
 '<h3>参加单位</h3><p>在「场景配置」填写可选分系统名单，每行一个或用顿号分隔。默认参加单位只用于新任务。给已有计划换名单，请在「当天测试」选择配置并保存。临时参加单位仅写入该任务。</p>'+
 '<h3>现场指挥</h3><p>上下拖行首调整排序，左右拖条身平移，拖动两端改时长。方向键微调，Shift 加方向键调整时长，按住 Alt 暂停吸附。锁定时段不可拖动。勾选或按 Ctrl 零散多选，Shift 连续选择。多选拖动保持间隔，对齐会让所有任务同时开始。状态操作免确认，Ctrl+Z 撤销。共享时段一起移动，进度逐项登记。</p>'+
 '<h3>双屏展示</h3><p>Ctrl+B 打开左侧导航，Ctrl+I 打开任务详情。按 Win + P 选择扩展，再点打开大厅。两端共享任务，各自保存显示设置。页脚报告大屏回执，连接中断后请先核实状态。显示时区默认跟随系统。新增、编辑或批量排程时可切换校时时区与标准 UTC。器时和器上累计时间由指挥校准。</p>'+
 '<h3>交班</h3><p>文件 → 导出与交接。可选工作内容、当日执行结果、次日交接表或完整进度。切换计划自动归档，文件 → 设置 → 数据与恢复可找回。</p>',null)}
async function settingsPage(tab,record=true){
 if(!platform.tool)return platform.open('settings',{tab});
 const jumpToDevice=tab==='clock';
 if(tab==='siteTime')tab='clock';
 if(dirty&&!await switchable())return;
 $('shade').hidden=true;
 toolClean();
 document.body.append($('shade'));$('shade').classList.remove('embedded');$('dialog').classList.remove('embedded');
 const c=$('configPage'),p=state.prefs,rev=state.rev;
 const sections={plan:'当天测试',clock:'时间设置',connect:'连接与协同',appearance:'外观与操作',screen:'大厅展示',presets:'场景配置',removed:'任务归档与回收',data:'数据与恢复',language:'语言',interfaces:'接口与 MCP'};
 const select=(id,title,opts,val)=>'<label>'+title+'<select id="'+id+'">'+opts.map(([k,n])=>opt(k,n,k===val)).join('')+'</select></label>';
 const check=(id,title,value)=>'<label class="check"><input type="checkbox" id="'+id+'" '+(value?'checked':'')+'>'+title+'</label>';
 const themes=AIT.themes;
 const theme=(id,title,val)=>'<div class="themebox"><h3>'+title+'</h3><div>'+themes.map(([k,n])=>'<label><input type="radio" name="'+id+'" value="'+k+'" '+(val===k?'checked':'')+'><span class="mini '+k+'"><i></i><i></i><i></i></span>'+n+'</label>').join('')+'</div></div>';
 const apply='<div class="apply"><span id="saved" role="status"></span><button class="main" id="apply">保存设置</button></div>';
 let html='';
 if(tab==='appearance')html='<p>指挥端和大厅可以独立选择配色。选择跟随系统后，Windows 更换主题时自动切换。</p><div class="themegrid">'+theme('controlTheme','测试指挥',p.controlTheme)+theme('boardTheme','大厅看板',p.boardTheme)+'</div><div class="flex">'+select('density','指挥端行高',[['normal','标准'],['compact','紧凑']],p.density)+select('defaultSnap','默认吸附间隔',[1,5,10,15,30,60].map(k=>[k,k+' 分钟']),p.snap)+'</div>'+check('hoursMode','指挥端累计时间用总小时',p.hours!==false)+check('boardHoursMode','内置大厅累计时间用总小时',p.boardHours!==false)+apply;
 if(tab==='data')html='<p>单机数据库在 %LOCALAPPDATA%\\AIT-Pulse\\v2。中心模式写入服务器。跨库迁移时先导出完整进度，切换连接后恢复到草稿并核对。</p>'+btn('restoreBackup','从完整进度恢复…','仅选择 AIT Pulse 导出的 JSON。恢复计划、状态、排序和计时器，操作日志留在备份中供查阅。')+btn('tryDemo','载入 16 项演示','灯光联排演示固定在 12:30，展示运行、超时与两种干涉范围。已有任务时将建立独立演示草稿。')+'<h3>本机历史</h3><div id="archive">正在读取…</div>';
 c.hidden=false;c.innerHTML='<aside><button id="back">关闭窗口</button><h2>设置</h2>'+Object.entries(sections).map(([k,n])=>'<button data-tab="'+k+'" class="'+(tab===k?'selected':'')+'">'+n+'</button>').join('')+'</aside><article><div class="settingsInner"><h2>'+sections[tab]+'</h2>'+html+'</div></article>';
 $('back').onclick=()=>{closeWorkspaceDialog()};$('back').focus();
 for(const b of c.querySelectorAll('[data-tab]'))b.onclick=()=>settingsPage(b.dataset.tab==='clock'?'siteTime':b.dataset.tab);
 if(tab==='clock'){
  const root=c.querySelector('.settingsInner');
  PulseTime.panel(root);
  const group=document.createElement('details');
  group.className='onboardSettings';
  group.innerHTML='<summary>器时与器上累计时间</summary><div class="clockBody"></div>';
  root.append(group);
  const slot=group.querySelector('.clockBody');
  if(onAir()&&isLead()&&editable())clockDialog(slot);
  else slot.textContent='仅现场总指挥可校时。';
  group.open=jumpToDevice;
  if(jumpToDevice)requestAnimationFrame(()=>group.scrollIntoView({block:'start'}));
  return
 }
 if(tab==='language')return I18n.panel(c.querySelector('.settingsInner'));
 if(tab==='interfaces')return PulseTools.interfaces(c.querySelector('.settingsInner'));
 if(tab==='screen')return PulseView.hall(c.querySelector('.settingsInner'));
 if(tab==='presets')return presetsPage(c.querySelector('.settingsInner'))
 if(tab==='removed')return removedPage(c.querySelector('.settingsInner'))
 if(tab==='connect'){connectionPanel(c.querySelector('.settingsInner'));return}
 if(tab==='plan'){
   if(state.kind==='old'){c.querySelector('.settingsInner').insertAdjacentHTML('beforeend','<p>请返回现场后操作。历史记录只读。</p>');return}
   openInfo();
   $('dialog').classList.add('embedded');$('heading').textContent=sections[tab];$('shade').classList.add('embedded');
   c.querySelector('article').append($('shade'));return
 }
 if($('apply'))$('apply').onclick=async()=>{
  let ok=false;
  if(tab==='appearance'){
   const val=k=>c.querySelector('input[name="'+k+'"]:checked').value;
   ok=await platform.savePrefs({hours:$('hoursMode').checked,boardHours:$('boardHoursMode').checked,controlTheme:val('controlTheme'),boardTheme:val('boardTheme'),density:text('density'),snap:+text('defaultSnap')})
  }
  if(ok){toolClean();settingsPage(tab);$('saved').textContent='已保存显示设置'}
 };
 if(tab==='data'){
  $('restoreBackup').onclick=()=>$('restoreFile').click();$('tryDemo').onclick=()=>replacePlan('demo');
  const dest=$('archive');
  api('/api/history').then(rows=>{dest.innerHTML=rows.map(([n,day,time,count])=>'<button data-old="'+n+'"><b>'+esc(day)+'　'+count+' 项</b><span>保存于 '+esc(time)+'　R'+n+'</span><em>恢复</em></button>').join('')||'<p>尚未切换过计划。</p>';
   for(const b of dest.querySelectorAll('button'))b.onclick=async()=>{if(await I18n.confirm('恢复 '+b.innerText.split('\n')[0]+' 的计划和计时器？'))replacePlan('history',{fromRev:+b.dataset.old},rev)}
  }).catch(()=>dest.textContent='读取失败，请检查连接')
 }
}
