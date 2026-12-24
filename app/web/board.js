'use strict';
const standalone=location.pathname==='/standalone',preferences=location.pathname==='/boardprefs',settings=$('boardConfig');
let local={},expanded=false,menuBox=$('dropdown');
const hide=()=>menuBox.hidden=true;
const full=$('fs').onclick;
$('fs').onclick=async()=>{await full();expanded=document.body.classList.contains('fullscreen')};
function chooseBoard(){
 const main=document.querySelector('main');main.innerHTML='<div id="boardPage"><article id="boardConnection"></article><article id="displayForm"></article></div>';document.body.classList.add('boardOptions');
 connectionPanel($('boardConnection'),true);
 displaySettings()
}
async function displaySettings(){
 const displays=JSON.parse(await platform.run('monitors')),auto=await platform.run('startup')==='true';
 local=await api('/api/display');
 $('displayForm').innerHTML='<h2>看板显示</h2><label>显示器<select id="project">'+opt('','跟随当前显示器')+displays.map(d=>opt(d.no,(d.no+1)+' · '+d.name+'　'+d.width+' × '+d.height,local.monitor===String(d.no))).join('')+'</select></label>'+
 '<label>主题<select id="boardTheme">'+AIT.themes.map(([k,n])=>opt(k,n,(local.theme||'system')===k)).join('')+'</select></label>'+
 '<label>轮播间隔（秒）<input type="number" min="5" max="120" id="period" value="'+Number(local.period||15)+'"></label>'+
 [['total','累计时间用总小时',local.total!==false],['auto','登录后启动',auto],['full','自动全屏',local.full],['dense','紧凑行高',local.dense],['rotate','自动轮播',local.rotate!==false],['running','运行置顶',local.running]].map(([id,label,v])=>'<label class="check"><input id="'+id+'" type="checkbox" '+(v?'checked':'')+'>'+label+'</label>').join('')+
 '<label>语言<select id="boardLanguage"><option value="system">跟随系统</option><option value="zh-CN">简体中文</option><option value="en">English</option></select></label><button id="displayApply" class="main">保存显示设置</button> <button id="aboutBoard">关于</button>';$('aboutBoard').onclick=platform.about;$('boardLanguage').value=I18n.preference;$('boardLanguage').onchange=e=>I18n.set(e.target.value);platform.appearance({boardTheme:local.theme||'system'},true);
 $('displayApply').onclick=async()=>{
  if(!$('period').checkValidity()||!$('period').value)return note('请设置 5 至 120 秒');
  if(auto!==$('auto').checked&&await platform.run('autorun',$('auto').checked?'yes':'no')==='error')return;
  const x={monitor:$('project').value,theme:$('boardTheme').value,period:+$('period').value};
  for(const k of ['total','full','dense','rotate','running'])x[k]=$(k).checked;
  await api('/api/display',x);await api('/api/viewprefs?role=standalone',{period:x.period,rotate:x.rotate,dense:x.dense,sort:x.running?'running':'source',language:I18n.preference});platform.channel.postMessage({action:'reload'});platform.run('close')
 }
}
async function bootBoard(){
 if(standalone){
  document.title='AIT Pulse Board';$('appName').textContent='AIT Pulse Board';settings.hidden=false;settings.onclick=()=>platform.run('boardprefs');
  local=await api('/api/display');
  platform.appearance({boardTheme:local.theme||'system'},true);
  if(local.monitor)await platform.run('project',local.monitor);
  if(local.full){const v=await platform.run('present');document.body.classList.toggle('fullscreen',v==='true');$('fs').textContent='退出全屏'}
  const d=await api('/api/connection');if(!d.paired){offline('尚未连接，打开「连接与显示」注册此看板。');settings.click();return}
 }
 window.boardPrefs=()=>{
  if(!standalone)return;
  state.prefs.boardHours=local.total!==false;state.prefs.boardTheme=local.theme||'system';
  for(const k of ['dense','rotate','period'])if(k in local)state.screen[k]=local[k];
  if(local.running){
   state.order='running';const running=new Set(state.plan.tasks.filter(x=>x.status===1).map(x=>x.id));
   state.sequence.sort((a,b)=>Number(running.has(b))-Number(running.has(a)))
  }
 };
 watch()
}
document.addEventListener('contextmenu',e=>{
 if(e.target.closest('input,textarea'))return;
 e.preventDefault();if(preferences)return;menuBox.innerHTML='';menuBox.hidden=false;
 const list=[['显示设置…',()=>PulseView.settings()],[$('fs').textContent,()=>$('fs').click()],['上一页',()=>$('prev').click()],['下一页',()=>$('next').click()],[window.boardPaused?'恢复轮播':'暂停轮播',()=>{window.boardPaused=!window.boardPaused;chart();note(window.boardPaused?'已暂停轮播':'已恢复轮播')}],['跟随现场',()=>{window.boardPaused=false;lastSeq=-1;chart();beat()}]];
 list.push(['关于…',()=>AIT.info()]);if(standalone)list.push(['连接与显示…',()=>settings.click()]);
 for(const [k,f] of list){const b=document.createElement('button');b.textContent=k;b.onclick=()=>{hide();f()};menuBox.append(b)}
 menuBox.style.left=Math.min(innerWidth-menuBox.offsetWidth-5,e.clientX)+'px';menuBox.style.top=Math.min(innerHeight-menuBox.offsetHeight-5,e.clientY)+'px'
});
document.addEventListener('pointerdown',e=>{if(!menuBox.contains(e.target))hide()});window.addEventListener('blur',hide);
document.addEventListener('keydown',e=>{if(e.key==='Escape')hide()});
platform.channel.onmessage=e=>{if(e.data.action==='reload')location.reload()};
if(preferences)chooseBoard();else bootBoard();
