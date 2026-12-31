'use strict'
let activeCenter=null
const accessText=(zh,en)=>I18n.language==='en'?en:zh
const accessModeIds=['ip','mdns','dns','router']
const accessDraftKey='ait-pulse-server-access-draft-v1'
function saveAccessDraft(){
 try{localStorage.setItem(accessDraftKey,JSON.stringify({bind:$('bind').value,port:$('port').value,mode:$('mode').value,accessModes:accessModes()}))}catch{}
}
function clearAccessDraft(){try{localStorage.removeItem(accessDraftKey)}catch{}}
function restoreAccessDraft(){
 let draft
 try{draft=JSON.parse(localStorage.getItem(accessDraftKey)||'null')}catch{return}
 if(!draft?.accessModes)return
 for(const id of ['bind','port','mode'])if(draft[id]!=null)$(id).value=draft[id]
 const modes=draft.accessModes
 for(const id of accessModeIds)if(modes[id])$('enable'+id[0].toUpperCase()+id.slice(1)).checked=!!modes[id].enabled
 if(modes.mdns?.label!=null)$('label').value=modes.mdns.label
 if(Array.isArray(modes.dns?.domains))$('domains').value=modes.dns.domains.join('\n')
 if(modes.router?.domain!=null)$('domain').value=modes.router.domain
}
function onAccessEdit(){updateMode();saveAccessDraft()}
const accessNames=value=>[...new Set(String(value||'').split(/[\s,;]+/).map(s=>s.trim().toLowerCase()).filter(Boolean))]
const accessDomainValid=value=>value.length<=253&&value.includes('.')&&!value.endsWith('.local')&&value.split('.').every(part=>part.length>0&&part.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(part))
const accessLabelValid=value=>value.length>0&&value.length<=63&&/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(value)
function accessModes(){return {
 ip:{enabled:$('enableIp').checked},
 mdns:{enabled:$('enableMdns').checked,label:$('label').value.trim().toLowerCase()},
 dns:{enabled:$('enableDns').checked,domains:accessNames($('domains').value)},
 router:{enabled:$('enableRouter').checked,domain:$('domain').value.trim().toLowerCase()}
}}
const accessFields=['bind','port','interval','retention','mode','label','domain']
function accessConfig(){
 const d=Object.fromEntries(accessFields.map(k=>[k,$(k).value]))
 d.accessModes=accessModes()
 d.mdns=d.accessModes.mdns.enabled
 d.label=d.accessModes.mdns.label
 d.domain=d.mode==='dns'?(d.accessModes.dns.domains[0]||''):d.mode==='router'?d.accessModes.router.domain:''
 d.domains=[...d.accessModes.dns.domains,...(d.accessModes.router.domain?[d.accessModes.router.domain]:[])]
 return d
}
function validateAccess(data){
 const modes=data.accessModes
 if(!accessModeIds.some(id=>modes[id].enabled))return accessText('请至少启用一种接入方式。','Enable at least one access mode.')
 if(modes.mdns.enabled&&!accessLabelValid(modes.mdns.label))return accessText('mDNS 主机名只能由字母、数字和中间连字符组成，最长 63 位。','mDNS host name must contain letters, digits or interior hyphens, up to 63 characters.')
 if(modes.dns.enabled&&(!modes.dns.domains.length||modes.dns.domains.some(name=>!accessDomainValid(name))))return accessText('企业 DNS 需要至少一个有效完整域名，且不能使用 .local。','Enterprise DNS needs a valid full domain name and cannot use .local.')
 if(modes.router.enabled&&!accessDomainValid(modes.router.domain))return accessText('路由器 DNS 需要有效完整域名，且不能使用 .local。','Router DNS needs a valid full domain name and cannot use .local.')
 if(modes.dns.enabled&&modes.router.enabled&&modes.dns.domains.includes(modes.router.domain))return accessText('企业 DNS 与路由器 DNS 不能使用相同域名。','Enterprise and router DNS cannot use the same domain name.')
 if(data.mode!=='host'&&!modes[data.mode]?.enabled)return accessText('首选地址必须对应已启用的接入方式。','The preferred address must use an enabled access mode.')
 return ''
}
async function saveAccess(){
 const data=accessConfig(),old=activeCenter?.config
 if(old){data.interval=old.interval;data.retention=old.retention}
 const error=validateAccess(data)
 if(error){note(error);return false}
 const previous=old?.accessModes||{ip:{enabled:true},mdns:{enabled:!!old?.mdns,label:old?.label||''},dns:{enabled:!!old?.domains?.length,domains:old?.domains||[]},router:{enabled:old?.mode==='router',domain:old?.domain||''}}
 const boundary=m=>({ip:!!m.ip?.enabled,mdns:m.mdns?.enabled?m.mdns.label:false,dns:m.dns?.enabled?[...m.dns.domains].sort():false,router:m.router?.enabled?m.router.domain:false})
 const changed=old&&(data.bind!==old.bind||Number(data.port)!==old.port||JSON.stringify(boundary(data.accessModes))!==JSON.stringify(boundary(previous)))
 if(changed&&activeCenter.hall&&!await I18n.confirm(accessText('网络变更会立即关闭免配对大厅，重启后需重新授权。继续保存？','Network changes close the public board now. Re-enable access after restarting. Save changes?')))return
 const saved=await refresh('configure',data)
 if(saved)clearAccessDraft()
 return saved
}
function accessLocale(){
 for(const el of document.querySelectorAll('[data-access-zh]'))
  el.textContent=accessText(el.dataset.accessZh,el.dataset.accessEn)
 if(activeCenter)renderAccess(activeCenter,{lead:accessText('总指挥','Lead'),operator:accessText('协同指挥','Operator'),viewer:accessText('只读看板','Viewer')})
}
function showAccessMode(mode){
 for(const id of accessModeIds){
  const tab=document.querySelector('[data-access-tab="'+id+'"]'),panel=$('accessPanel'+id[0].toUpperCase()+id.slice(1))
  if(tab){tab.setAttribute('aria-selected',String(id===mode));tab.tabIndex=id===mode?0:-1}
  if(panel)panel.hidden=id!==mode
 }
}
function updateMode(){
 const modes=accessModes(),bind=$('bind').value
 for(const id of accessModeIds){
  const tab=document.querySelector('[data-access-tab="'+id+'"]')
  if(tab)tab.classList.toggle('accessModeEnabled',modes[id].enabled)
 }
 text('modeHelp',bind==='127.0.0.1'
  ?accessText('当前只监听本机。可预先配置名称；切换监听地址并重启后，其他终端才能访问。','Listening on this computer only. Names may be prepared now; change the listener and restart before other clients can connect.')
  :accessText('四种方式共用一条 HTTPS 监听。开关控制推荐/发布信息，不是访问隔离；IPv4 实际可达性取决于监听地址和防火墙。软件不会修改外部 DNS、网关或证书，请分别配置并从终端验证。','All four modes share one HTTPS listener. Switches control listed and published names, not access isolation; IPv4 reachability depends on the listener and firewall. Configure external DNS, gateway and certificates separately, then verify from a client.'))
 const feedback=$('accessModeFeedback')
 if(feedback)feedback.textContent=validateAccess(accessConfig())||''
}
function renderAccessModes(config){
 const modes=config.accessModes||{
  ip:{enabled:true},mdns:{enabled:!!config.mdns,label:config.label||''},
  dns:{enabled:!!config.domains?.length,domains:config.domains||[]},
  router:{enabled:config.mode==='router',domain:config.domain||''}
 }
 for(const id of accessModeIds)$('enable'+id[0].toUpperCase()+id.slice(1)).checked=!!modes[id]?.enabled
 $('label').value=modes.mdns?.label||config.label||''
 $('domains').value=(modes.dns?.domains||config.domains||[]).join('\n')
 $('domain').value=modes.router?.domain||config.domain||''
 restoreAccessDraft();showAccessMode(accessModeIds.includes($('mode').value)?$('mode').value:'ip');updateMode()
}
function initAccess(){
 $('mode').onchange=onAccessEdit
 $('bind').onchange=onAccessEdit
 $('port').onchange=onAccessEdit
 for(const id of accessModeIds){
  const tab=document.querySelector('[data-access-tab="'+id+'"]')
  if(tab){
   tab.onclick=()=>showAccessMode(id)
   tab.onkeydown=event=>{
    if(!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return
    event.preventDefault()
    const index=accessModeIds.indexOf(id),next=event.key==='Home'?0:event.key==='End'?accessModeIds.length-1:(index+(event.key==='ArrowRight'?1:-1)+accessModeIds.length)%accessModeIds.length
    showAccessMode(accessModeIds[next])
    document.querySelector('[data-access-tab="'+accessModeIds[next]+'"]').focus()
   }
  }
  $('enable'+id[0].toUpperCase()+id.slice(1)).onchange=onAccessEdit
 }
 for(const id of ['label','domains','domain'])$(id).addEventListener('input',onAccessEdit)
 window.addEventListener('pulse-locale',accessLocale)
 accessLocale()
 $('manageUsers').onclick=$('join').onclick=()=>{document.querySelector('[data-view="users"]').click();$('person').focus()}
 $('copyLink').onclick=()=>{if(activeCenter)copy(activeCenter.endpoint.url+'/#sha256='+activeCenter.pin)}
 for(const b of document.querySelectorAll('[data-path]'))b.onclick=()=>{if(activeCenter)copy(activeCenter.endpoint.url+b.dataset.path)}
 $('previewHall').onclick=()=>refresh('preview',{alias:$('hallAlias').checked})
 $('hallAlias').onchange=()=>$('previewRows').replaceChildren()
 $('toggleHall').onclick=async()=>{
  if(!activeCenter)return
  const enabled=!activeCenter.hall,alias=$('hallAlias').checked
  if(enabled&&!await I18n.confirm(alias?accessText('所有能访问中心的人将看到大厅简称、日期、状态与时段。确认公开？','Everyone who can reach the center will see the lobby alias, date, status and schedule. Publish?'):accessText('所有能访问中心的人将看到编号、日期、状态与时段。确认公开？','Everyone who can reach the center will see the task ID, date, status and schedule. Publish?')))return
  refresh('hall',{enabled,alias})
 }
}
function clearAccess(){
 activeCenter=null
 for(const id of ['centerUrl','modeName','listening','booted','sceneName','sceneStats','count','hallState','publishState'])text(id,'—')
 for(const id of ['recent','previewRows','accessEntries'])$(id).replaceChildren()
 for(const b of document.querySelectorAll('[data-path],#copyLink,#toggleHall,#previewHall'))b.disabled=true
 text('badge',accessText('未连接','Disconnected'))
}
function renderAccess(x,roles){
 const e=x.endpoint,published=e.state==='published'
 if(!activeCenter||activeCenter.hall!==x.hall||activeCenter.alias!==x.alias){
  $('hallAlias').checked=x.alias;$('previewRows').replaceChildren()
 }
 activeCenter=x;updateMode()
 for(const b of document.querySelectorAll('[data-path],#copyLink,#toggleHall,#previewHall'))b.disabled=b.dataset.path==='/hall'&&!x.hall
 text('badge',accessText('● 运行中','● Running'));text('centerUrl',e.url);text('modeName',e.state==='local'?accessText('仅本机','Local only'):({host:accessText('计算机名','Computer name'),mdns:'mDNS',dns:'DNS',router:accessText('路由器 DNS','Router DNS'),ip:'IPv4'})[e.mode])
 const kinds={ip:'IPv4',host:accessText('计算机名','Computer name'),mdns:'mDNS',dns:'DNS',router:accessText('路由器 DNS','Router DNS')}
 const statuses={local:accessText('仅本机','Local only'),listening:accessText('监听中，需在终端验证','Listening, verify on client'),unverified:accessText('解析和可达性待终端验证','Resolution and reachability unverified'),published:accessText('已发布，需在终端验证','Published, verify on client'),starting:accessText('正在发布','Publishing'),disabled:accessText('未启用','Disabled')}
 $('accessEntries').innerHTML=table(
  [accessText('类型','Type'),accessText('访问地址','Address'),accessText('状态','Status'),accessText('证书名称','Certificate name'),accessText('操作','Action')],
  (e.entries||[]).map((row,i)=>[safe(kinds[row.kind]||row.kind),safe(row.url),safe(statuses[row.state]||row.state),row.certificateMatch?accessText('已覆盖，终端信任待验证','Covered, client trust unverified'):accessText('未覆盖','Not covered'),
   '<button type="button" data-access-copy="'+i+'">'+accessText('复制地址','Copy address')+'</button>']))
 for(const button of $('accessEntries').querySelectorAll('[data-access-copy]'))
  button.onclick=()=>copy(e.entries[Number(button.dataset.accessCopy)].url)
 text('listening',x.bind);text('booted',x.boot)
 text('sceneName',x.scene.title||'—');text('sceneStats',accessText(x.scene.total+' 项任务　'+x.scene.running+' 项进行中　R'+x.rev,x.scene.total+' tasks · '+x.scene.running+' running · R'+x.rev))
 text('count',x.users.length)
 const status=e.state==='local'?accessText('仅本机 · 未广播','Local only · not advertised'):!x.config?.accessModes?.mdns?.enabled?accessText('请从终端核对地址','Verify address from a client'):published?accessText('mDNS 已发布','mDNS published'):e.state==='starting'?accessText('正在发布 mDNS','Publishing mDNS'):e.state==='manual'?accessText('请从终端核对地址','Verify address from a client'):accessText('mDNS 发布失败 · 已回退到 IP','mDNS failed · fell back to IP')
 text('publishState',status+'　'+e.url+(x.pending?accessText('　设置待重启生效',' · Restart needed to apply settings'):'')+(e.certificateMatch===false?accessText('　证书不包含当前访问名称',' · Certificate does not include this access name'):''))
 text('hallState',x.hall?accessText('已开启','Enabled'):accessText('已关闭','Disabled'))
 text('toggleHall',x.hall?accessText('关闭免配对大厅','Close public lobby'):accessText('开启免配对大厅','Open public lobby'))
 $('hallAlias').disabled=x.hall
 $('recent').innerHTML=x.users.length?table([accessText('终端名称','Terminal'),accessText('访问权限','Role'),accessText('接入方式','Client'),accessText('连接','Connection'),accessText('最近心跳','Last heartbeat')],x.users.map(t=>[safe(t.terminal),safe(roles[t.role]),t.temp?'Web':'Windows',t.online?accessText('● 在线','● Online'):accessText('离线','Offline'),t.lastSeen==null?'—':accessText(Number(t.lastSeen)+' 秒前',Number(t.lastSeen)+' seconds ago')])):accessText('<p>暂无已授权终端。选择「接入终端」签发一次性注册码。</p>','<p>No authorized terminals. Select Join terminal to issue a one-time code.</p>')
 if(x.preview)$('previewRows').innerHTML=x.preview.length?table([accessText('项目','Task'),accessText('计划开始','Planned start'),accessText('时长（分钟）','Duration (minutes)'),accessText('执行状态','Status')],x.preview.map(t=>[safe(t.name),t.start==null?'—':String(Math.floor(t.start/60)).padStart(2,'0')+':'+String(t.start%60).padStart(2,'0'),safe(t.minutes),safe((I18n.language==='en'?['Not started','Running','Partly complete','Blocked','Complete','Unscheduled','Deferred']:['未开始','进行中','部分完成','受阻','已完成','未安排','延后'])[t.status]??t.status)])):accessText('<p>暂无任务</p>','<p>No tasks</p>')
}
