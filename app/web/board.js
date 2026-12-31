'use strict';
const standalone=location.pathname==='/standalone',preferences=location.pathname==='/boardprefs',settings=$('boardConfig');
let local={},expanded=false,menuBox=$('dropdown');
const boardText=(zh,en)=>I18n.language==='en'?en:zh;
let booting=false,watchStarted=false,boardAuthorizationLost=false,settingsOpen=false,optionsGeneration=0;
const hide=()=>menuBox.hidden=true;
const full=$('fs').onclick;
$('fs').onclick=async()=>{await full();expanded=document.body.classList.contains('fullscreen')};
function chooseBoard(){
 const main=document.querySelector('main');main.innerHTML='<div id="boardPage"><article id="boardConnection"></article><article id="displayForm"></article></div>';document.body.classList.add('boardOptions');
 const generation=++optionsGeneration;
 // The two panels have independent failure and retry states. A failed first
 // request must not leave an empty connection card until the window is closed.
 async function panel(id,render,zh,en){
  const target=$(id);
  let retryTimer=null,busy=false,failures=0;
  async function attempt(){
   if(busy||generation!==optionsGeneration||leavingBoard)return;
   busy=true;clearTimeout(retryTimer);
   try{
    await render();
    failures=0
   }catch(e){
    if(generation!==optionsGeneration||leavingBoard)return;
    target.replaceChildren();
    const message=document.createElement('p');message.setAttribute('role','status');
    message.textContent=boardText(zh,en);
    const retry=document.createElement('button');retry.textContent=boardText('重试','Retry');retry.onclick=()=>{clearTimeout(retryTimer);void attempt()};
    target.append(message,retry);
    if(e.code!==401&&e.code!==403){
     failures++;
     retryTimer=setTimeout(()=>void attempt(),Math.min(1300,175*2**Math.min(failures-1,3))+Math.random()*90)
    }
   }finally{busy=false}
  }
  void attempt()
 }
 void panel('boardConnection',()=>connectionPanel($('boardConnection'),true),'连接信息暂不可用，正在重试。','Connection details unavailable. Retrying.');
 void panel('displayForm',displaySettings,'看板显示设置暂不可用，正在重试。','Board display settings unavailable. Retrying.')
}
async function displaySettings(){
 const displays=JSON.parse(await platform.run('monitors')),auto=await platform.run('startup')==='true';
 local=await api('/api/display');
 $('displayForm').innerHTML='<h2>看板显示</h2><label>显示器<select id="project">'+opt('','跟随当前显示器')+displays.map(d=>opt(d.no,(d.no+1)+' · '+d.name+'　'+d.width+' × '+d.height,local.monitor===String(d.no))).join('')+'</select></label>'+
 '<label>主题<select id="boardTheme">'+AIT.themes.map(([k,n])=>opt(k,n,(local.theme||'system')===k)).join('')+'</select></label>'+
 '<label>轮播间隔（秒）<input type="number" min="5" max="120" id="period" value="'+Number(local.period||15)+'"></label>'+
 [['total','累计时间用总小时',local.total!==false],['auto','登录后启动',auto],['full','自动全屏',local.full],['dense','紧凑行高',local.dense],['rotate','自动轮播',local.rotate!==false],['running','运行置顶',local.running]].map(([id,label,v])=>'<label class="check"><input id="'+id+'" type="checkbox" '+(v?'checked':'')+'>'+label+'</label>').join('')+
 '<label>语言<select id="boardLanguage"><option value="system">跟随系统</option><option value="zh-CN">简体中文</option><option value="en">English</option></select></label><div id="boardZone"></div><button id="displayApply" class="main">保存显示设置</button> <button id="aboutBoard">关于</button>';$('aboutBoard').onclick=platform.about;$('boardLanguage').value=I18n.preference;$('boardLanguage').onchange=e=>I18n.set(e.target.value);platform.appearance({boardTheme:local.theme||'system'},true);
 window.PulseTime?.zoneControl?.($('boardZone'));
 $('displayApply').onclick=async()=>{
  if(!$('period').checkValidity()||!$('period').value)return note('请设置 5 至 120 秒');
  if(auto!==$('auto').checked&&await platform.run('autorun',$('auto').checked?'yes':'no')==='error')return;
  const x={monitor:$('project').value,theme:$('boardTheme').value,period:+$('period').value};
  for(const k of ['total','full','dense','rotate','running'])x[k]=$(k).checked;
  await api('/api/display',x);await api('/api/viewprefs?role=standalone',{period:x.period,rotate:x.rotate,dense:x.dense,sort:x.running?'running':'source',language:I18n.preference});platform.channel.postMessage({action:'reload'});platform.run('close')
 }
}
function startBoardWatch(){
 if(watchStarted||leavingBoard||boardAuthorizationLost)return;
 watchStarted=true;
 watch()
}
window.boardAccessLost=()=>{
 if(!standalone||leavingBoard)return;
 boardAuthorizationLost=true;watchStarted=false;
 state=null;rendered=-1;lastSeen=0;
 $('chart')?.replaceChildren();$('statusLive').textContent='';
 document.querySelector('main')?.setAttribute('hidden','');
 offline(boardText('看板授权已失效，请在「连接与显示」重新注册。','Board access expired. Register again in Connection & Display.'));
 if(!settingsOpen){settingsOpen=true;settings.click()}
};
async function bootBoard(){
 if(booting||watchStarted||leavingBoard)return;
 booting=true;
 window.boardPrefs=()=>{
  if(!standalone)return;
  state.prefs.boardHours=local.total!==false;state.prefs.boardTheme=local.theme||'system';
  for(const k of ['dense','rotate','period'])if(k in local)state.screen[k]=local[k];
  if(local.running){
   state.order='running';const running=new Set(state.plan.tasks.filter(x=>x.status===1).map(x=>x.id));
   state.sequence.sort((a,b)=>Number(running.has(b))-Number(running.has(a)))
  }
 };
 if(!standalone){booting=false;startBoardWatch();return}
 document.title='AIT Pulse Board';$('appName').textContent='AIT Pulse Board';
 settings.hidden=false;settings.onclick=()=>platform.run('boardprefs');
 let failures=0;
 try{
  while(!leavingBoard&&!watchStarted){
   try{
    const signal=AbortSignal.timeout(1500);
    const [display,connection]=await Promise.all([
     api('/api/display',undefined,{signal}),api('/api/connection',undefined,{signal})
    ]);
    if(leavingBoard)return;
    local=display;
    platform.appearance({boardTheme:local.theme||'system'},true);
    window.publicDisplay=connection.public;
    if(!connection.paired){
     offline(boardText('尚未连接，打开「连接与显示」注册此看板。','Not connected. Open Connection & Display to register this board.'));
     if(!settingsOpen){settingsOpen=true;settings.click()}
     return
    }
    try{
     if(local.monitor)await platform.run('project',local.monitor);
     if(local.full){
      const v=await platform.run('present');
      document.body.classList.toggle('fullscreen',v==='true');
      $('fs').textContent=boardText('退出全屏','Exit full screen')
     }
    }catch{
     note(boardText('显示器或全屏设置未能应用，请在连接与显示中检查。','Display or full-screen settings could not be applied. Check Connection & Display.'))
    }
    if(leavingBoard)return;
    offline('');
    startBoardWatch();
    return
   }catch(e){
    if(leavingBoard)return;
    if(e.code===401||e.code===403){
     offline(boardText('看板授权不可用，请打开「连接与显示」重新注册。','Board access is unavailable. Open Connection & Display to register again.'));
     if(!settingsOpen){settingsOpen=true;settings.click()}
     return
    }
    failures++;
    offline(boardText('连接暂不可用，正在重试。','Connection unavailable. Retrying.'));
    await delay(Math.min(1300,175*2**Math.min(failures-1,3))+Math.random()*90)
   }
  }
 }finally{booting=false}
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
platform.channel.onmessage=e=>{if(e.data.action==='reload')renewBoard()};
if(preferences)chooseBoard();else bootBoard();
