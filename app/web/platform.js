'use strict';
const platform=(()=>{
 const web=document.querySelector('meta[name=pulse-web]')?.content||''
 const grant=window.__PULSE_GRANT||'',desktop=!!grant,role=location.pathname.slice(1)||'control'
 const tools=['settings','task','plan','period','importer','exporter','audit','guide','detail','position']
 const tool=tools.includes(role)?role:''
 const core=[...AIT.captionActions,'language'],save=['template','list','result','handover','backup']
 const allowed=AIT.roleActions(role,{control:[...core,...tools,...save,'board','full','windowed'],about:[...core,'projectsite'],manager:[...core,'about','savearchive','quitmanager','traystatus',...(document.getElementById('elevate')?['elevate']:['startcenter','centerprocess'])],board:[...core,'full','windowed'],
 ...Object.fromEntries(['standalone','boardprefs'].map(k=>[k,[...core,'about','boardprefs','present','monitors','project','autorun','startup','full','windowed']])),
 ...Object.fromEntries(tools.map(k=>[k,[...core,'discard','dirty','clean',...(k==='exporter'?[...save,'sequencefile']:k==='settings'?['profilefile']:k==='guide'?['projectsite']:k==='importer'?['template']:[])]]))})
 const bridge=AIT.windowAdapter(desktop,allowed,(action,context)=>window.__TAURI_INTERNALS__.invoke('pulse',{action,context}))
 async function run(action,context){
  const reply=await bridge.invoke(action,context)
  if(reply.ok)return reply.value
  note('桌面操作失败 · '+action+' · '+reply.error.code);return 'error'
 }
 const by=id=>document.getElementById(id)
 const initial=window.__PULSE_TOOL||(tool||role==='about'||role==='boardprefs'?JSON.parse(decodeURIComponent(location.hash.slice(1))||'{}'):{})
 if(tool)document.body.classList.add('tool')
 document.body.classList.add('ait-fit-window')
 by('body')?.classList.add('ait-scroll-body')
 by('buttons')?.classList.add('ait-actions')
 const head=by('mainBar')
 const independent=!!tool||role==='boardprefs'||role==='about'
 if(independent&&desktop){
  const h=document.createElement('header');h.id='childTitle';h.className='ait-tool-title';document.body.prepend(h)
  const names={about:'关于',boardprefs:'连接与显示',task:'工作内容',settings:'软件设置',plan:'新建测试日',period:'排入时段',position:'调整顺序',detail:'任务详情',guide:'使用说明',audit:'变更记录',importer:'导入工作内容',exporter:'导出与交接'}
  let maximized=false
  window.renameTool=label=>{document.title=(label||names[role])+' · AIT Pulse'+(role==='about'?(initial.board?' Board':' Server'):role==='boardprefs'?' Board':'');AIT.caption(h,run,maximized,document.title)}
  AIT.bindWindowCaption(h,run,v=>{maximized=v;window.renameTool(role==='guide'&&window.aboutMode?'关于':names[role])})
 }
 if(head&&!independent){
  AIT.attachDesktop({root:document.body,title:head,commands:by('workbar'),center:by('workspace'),panels:[by('rail'),by('inspector')].filter(Boolean),status:document.querySelector('footer')})
  if(desktop&&bridge.supports('state')){
   const box=by('native');box.hidden=false
   AIT.bindWindowCaption(head,run,v=>AIT.chrome(box,run,v))
  }
 }
 const channel=new BroadcastChannel('pulse-ui'+(web?'-'+web:''))
 function open(kind,options={}){
  const d=JSON.stringify({sid:state?.sid||'',...options})
  if(desktop)return run(kind,d)
  const {width,height}=AIT.fitWindow({width:screen.availWidth,height:screen.availHeight},{width:960,height:760})
  if(!window.open('/'+kind+'#'+encodeURIComponent(d),'pulse_'+kind,'popup,width='+width+',height='+height))note('窗口未打开，请允许弹出窗口')
 }
 let darkSystem=false
 const local=JSON.parse(document.querySelector('meta[name=appearance]')?.content||'{}')
 const display=['board','standalone','boardprefs','hall'].includes(role)
 let pref=initial?.theme||local[display?'boardTheme':'controlTheme']||'system',snap=0
 function update(){AIT.applyDesktopTheme(document.documentElement,pref,darkSystem)}
 const releaseAppearance=AIT.observeSystemColor(dark=>{darkSystem=dark;update()})
 window.addEventListener('pagehide',e=>{if(!e.persisted)releaseAppearance()})
 function appearance(p,board){
  Object.assign(p,local)
  pref=p[board?'boardTheme':'controlTheme']||'system';update()
  if(!board&&by('snap')){
   if(snap!==p.snap){snap=p.snap;by('snap').value=snap}
   document.body.dataset.density=p.density
  }
 }
 function apply(x){
  if(role==='board')x=Object.fromEntries(Object.entries(x).filter(([k])=>k==='boardHours'||k==='boardTheme'))
  Object.assign(local,x)
  if(x.language&&typeof I18n!=='undefined'&&x.language!==I18n.preference)I18n.adopt(x.language);
  if(role==='manager'||(role==='about'&&!initial.board)){pref=local.controlTheme||'system';update()}
  else if(typeof state!=='undefined'&&state){appearance(state.prefs,display);if(!tool)render();else clocks()}
 }
 const changes=new BroadcastChannel('pulse-local-appearance'+(web?'-'+web:''))
 changes.onmessage=e=>apply(e.data)
 async function savePrefs(x){
  const res=await fetch('/api/preferences',{method:'POST',headers:{'X-Pulse-Web':web,'X-Pulse':grant||document.querySelector('meta[name=pulse]')?.content||'','Content-Type':'application/json'},body:JSON.stringify(x)})
  if(!res.ok){note((await res.json()).error||'偏好保存失败');return false}
  apply(x)
  const shared={...x};delete shared.presets;delete shared.locations;delete shared.defaultModel
  changes.postMessage(shared);return true
 }
 function about(){
  if(!desktop)return AIT.info()
  return run('about',JSON.stringify({board:display,language:I18n.preference,service:!!by('elevate'),theme:pref}))
 }
 if(role==='about'){
  AIT.about(by('versionCard'),()=>run('close'),()=>run('projectsite'))
  document.addEventListener('keydown',e=>{if(e.key==='Escape')run('close')})
 }
 if(head&&!independent&&['control','standalone'].includes(role)){
  const b=document.createElement('button');b.id='sourcePicker';b.textContent=web?'内网中心':'选择工作库'
  b.onclick=()=>web?open('settings',{tab:'connect'}):chooseWorkspace(role)
  head.insertBefore(b,by('native'))
  window.addEventListener('DOMContentLoaded',()=>api('/api/connection').then(d=>{
   b.textContent=d.public?'免配对大厅':d.remote?'内网中心':'单机工作库'
   b.title=(d.host||location.host)+' · '+(d.person||b.textContent)
  }).catch(()=>{}))
 }
 if(web&&web!=='hall'&&web!=='display'&&head&&!independent){
  const button=document.createElement('button');button.id='webSession';button.textContent='退出登录'
  button.onclick=async()=>{
   if(!await I18n.confirm('退出当前浏览器会话？'))return
   const r=await fetch('/api/logout',{method:'POST',headers:{'X-Pulse-Web':web,'Content-Type':'application/json'},body:'{}'})
   if(r.ok||r.status===403)location.replace('/')
  }
  head.insertBefore(button,by('native'))
 }
 return {web,about,run,desktop,grant,appearance,tool,open,channel,initial,savePrefs,local}
})()
