'use strict';
window.PulseTime=(()=>{
 const manager=location.pathname==='/manager',el=id=>document.getElementById(id);
 const tr=(zh,en)=>I18n.language==='en'?en:zh;
 const names={
  host:['跟随主机','Host clock'],monitor:['NTP 监测','NTP monitor'],sync:['应用内同步','In-app sync'],
  unix:['UTC 秒（Unix）','Unix seconds'],day:['UTC 日内秒','UTC day seconds'],mission:['任务基准秒','Epoch seconds'],
  ok:['双源正常','Both sources valid'],pending:['等待校时','Awaiting sample'],single:['单源可用','Single source'],
  jump:['跳变已隔离','Rejected time jump'],conflict:['时源分歧','Sources disagree'],unavailable:['无有效样本','No valid sample'],
  hold:['保持中','Holdover'],expired:['失同步 · 估算','Unsynced · estimate'],limit:['偏差超限','Offset warning'],
  invalid:['配置无效','Invalid configuration'],configured:['授时配置更新','Settings changed'],
  primary:['主服务器','Primary server'],backup:['备用服务器','Backup server'],stale:['离线估算','Offline estimate'],
  failed:['授时暂不可用 · 主机估算','Time unavailable · host estimate'],legacy:['兼容时钟','Legacy clock'],waiting:['等待中心','Waiting for center']
 };
 const word=k=>names[k]?tr(...names[k]):'—';
 const fmt=t=>new Date(t).toISOString().replace('T',' ').slice(0,19);
 function seconds(t,k,e){
  if(!Number.isFinite(t))return '—';
  if(k==='day')return Math.floor(((t%86400000)+86400000)%86400000/1000);
  return Math.floor((t-(k==='mission'?Date.parse(e+'Z'):0))/1000)
 }
 let anchor=null,latest=null,focus=null,busy=false,choices=[],clockLabel=null,basis=null,lost=false,legacy=false;
 const now=()=>anchor?anchor.t+performance.now()-anchor.at:null;
 function update(){
  if(!clockLabel)return;
  const d=latest,ms=now()??(typeof state!=='undefined'&&state?Date.now()+clockOffset:null);
  const k=basis||d?.basis||'unix';
  const s=lost&&!anchor?'failed':lost||anchor&&performance.now()-anchor.at>20000?'stale':d?.status||(legacy?'legacy':'waiting');
  const warn=!['ok','host','legacy'].includes(s);
  clockLabel.classList.toggle('timeWarn',warn);
  const v=seconds(ms,k,d?.epoch);
  const label=word(k)+(warn?' ⚠':'');
  if(el('utcLabel').textContent!==label)el('utcLabel').textContent=label;
  if(el('utcValue').textContent!==String(v))el('utcValue').textContent=v;
  clockLabel.title=[d?.mode&&d.mode!==s?word(d.mode):'',word(s),ms?fmt(ms)+' UTC':'',tr('点击切换本窗口的秒值口径','Click to cycle the seconds display in this window')].filter(Boolean).join(' · ')
 }
 function mount(){
  const bar=document.querySelector('#workbar .clocks');
  if(!bar||platform.tool)return;
  clockLabel=document.createElement('div');clockLabel.id='siteSeconds';clockLabel.tabIndex=0;
  clockLabel.setAttribute('role','button');
  clockLabel.innerHTML='<span id="utcLabel"></span><strong id="utcValue">—</strong>';
  bar.firstElementChild.after(clockLabel);
  clockLabel.onclick=()=>{
   const modes=latest?.epoch?['unix','day','mission']:['unix','day'];
   basis=modes[(modes.indexOf(basis||latest?.basis||'unix')+1)%modes.length];
   if(basis===(latest?.basis||'unix'))basis=null;
   update()
  };
  clockLabel.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();clockLabel.click()}};
  update();setInterval(update,250)
 }
 const request=async(cfg)=>{
  if(manager)return api('admin',cfg?{op:'site-time-save',config:cfg}:{op:'site-time'});
  return api(platform.web==='hall'?'/public/time':'/api/time',cfg,{signal:AbortSignal.timeout(4500)})
 };
 async function read(){
  if(busy||manager&&!visible()||!manager&&(!state||authorizationLost))return;
  if(!manager&&!window.publicDisplay&&platform.web!=='hall'&&state.contract&&!state.contract.capabilities?.includes('site-time-v1')){
   legacy=true;latest=anchor=null;choices=[];lost=false;update();
   if(visible())status(tr('中心未提供现场授时能力，使用兼容时钟。','This center uses a legacy clock without site time.'));
   return
  }
  busy=true;
  try{
   const start=performance.now(),d=await request(),stop=performance.now();
   if(!Number.isFinite(d.stamp)||!Number.isFinite(d.processing)||stop-start>3000)throw Error();
   const rtt=Math.max(0,stop-start-1000*d.processing);
   if(!latest||latest.run!==d.run||latest.generation!==d.generation||latest.corrected!==d.corrected||latest.status!==d.status||latest.mode!==d.mode)choices=[];
   choices=choices.filter(s=>stop-s.at<14000);
   choices.push({at:stop,t:d.stamp*1000+rtt/2,rtt});
   anchor=choices.reduce((a,b)=>a.rtt<b.rtt?a:b);
   latest=d;lost=false;legacy=false;update();refresh()
  }catch{lost=true;legacy=false;update();if(visible())status(tr('未能读取时间状态，请确认中心已启动且支持授时。','Cannot read time status. Check center availability and version.'))}
  finally{busy=false}
 }
 const visible=()=>focus?.isConnected&&!focus.closest('[hidden]');
 function status(msg){const node=focus?.querySelector('.timeStatus');if(node)node.textContent=msg}
 function refresh(){
  if(!visible()||!latest)return;
  const d=latest,c=d.config;
  const box=focus.querySelector('.timeLive');
  if(!box)return;
  status([tr('当前使用 ','Active source · ')+word(d.mode),d.status===d.mode?'':word(d.status),d.age==null?'':tr('样本年龄 ','Sample age ')+d.age+' s'].filter(Boolean).join(' · '));
  const t=now();
  box.innerHTML=`<div class="timeCells"><div>UTC<b>${fmt(t)}</b></div><div>${word(d.basis)}<b>${seconds(t,d.basis,d.epoch)}</b></div></div>`;
  if(!c){
   box.append(tr('使用中心统一授时。请在服务器管理端配置。','This client follows the center. Configure time at the server.'));return
  }
  if(d.rows?.length)box.insertAdjacentHTML('beforeend',`<div class="timeTable"><table><thead><tr>${[tr('来源','Source'),tr('层级','Stratum'),tr('偏差','Offset'),tr('往返','RTT'),tr('应答时间 UTC','Poll UTC')].map(k=>`<th>${k}</th>`).join('')}</tr></thead><tbody>${d.rows.map(r=>`<tr><td>${word(r.source)}${!r.error&&d.active===r.source?' ●':''}</td><td>${r.stratum??'—'}</td><td>${r.error?word('unavailable'):r.offset+' ms'}</td><td>${r.error?'—':r.delay+' ms'}</td><td>${fmt(r.at*1000).slice(-8)}</td></tr>`).join('')}</tbody></table></div>`);
  if(d.history?.length){
   const pts=d.history.map(r=>r[1]),max=Math.max(1,...pts.map(Math.abs));
   box.insertAdjacentHTML('beforeend',`<div class="timeChart">${tr('偏差趋势','Offset history')} · ${pts.length} ${tr('个样本','samples')} · ${tr('标准差','Std dev')} ${d.jitter} ms<svg viewBox="0 0 420 48" preserveAspectRatio="none"><path d="M0 24 H420" stroke="currentColor" opacity=".4"/><polyline fill="none" stroke="var(--teal)" stroke-width="2" points="${pts.map((v,i)=>(i*418/Math.max(1,pts.length-1))+','+(24-21*v/max)).join(' ')}"/></svg></div>`)
  }
  const logs=focus.querySelector('.timeEvents');
  logs.innerHTML=d.events.map(([t,k])=>`<p>${fmt(t*1000)} UTC · ${word(k)}</p>`).join('')||'—';
  const form=focus.querySelector('form');
  if(form.hidden){
   form.hidden=false;
   for(const [k,v] of Object.entries(c))form.elements.namedItem(k).value=v;
   form.oninput()
  }
 }
 function panel(root){
  focus=document.createElement('div');focus.className='timeConfig';focus.setAttribute('data-user-content','');
  root.replaceChildren(focus);
  const opts=keys=>keys.map(k=>`<option value="${k}">${word(k)}</option>`).join('');
  focus.innerHTML=`<h2>${tr('时间设置','Time settings')}</h2><div role="status" class="timeStatus">${word('waiting')}</div><div class="timeLive"></div><div class="zoneSlot"></div>
  <form hidden><h3>${tr('现场授时','Site synchronization')}</h3><label>${tr('授时策略','Time source')}<select name="mode">${opts(['host','monitor','sync'])}</select></label>
  <p class="timeHelp"></p>
  <div class="timeSources"><div class="timeCells"><label>${word('primary')}<input maxlength="253" name="primary" placeholder="ntp.example.org"></label>
  <label>${word('backup')}<input maxlength="253" name="backup" placeholder="${tr('可选','Optional')}"></label></div>
  <div class="timeCells"><label>${tr('采样间隔（秒）','Poll interval (s)')}<input required name="poll" type="number" min="16" max="3600"></label>
  <label>${tr('保持时长（秒）','Holdover (s)')}<input required name="hold" type="number" min="32" max="86400"></label>
  <label>${tr('偏差告警（毫秒）','Warning (ms)')}<input required name="limit" type="number" min="1" max="2000"></label></div>
  <p>${tr('仅填写获准的 NTP 主机名或 IP。UDP 123，保持时长至少为采样间隔的两倍。偏差超过 2 秒的样本会被隔离。','Use approved NTP names or IPs only. UDP 123. Holdover must cover two polls. Offsets above 2 s are rejected.')}</p></div>
  <h3>${tr('UTC 秒值与历元','UTC seconds and epoch')}</h3><div class="timeCells"><label>${tr('默认秒值','Default display')}<select name="basis">${opts(['unix','day','mission'])}</select></label>
  <label>${tr('任务历元（UTC）','Mission epoch (UTC)')}<input name="epoch" required type="datetime-local" min="0001-01-01T00:00" max="9999-12-31T23:59:59" step="1"></label></div>
  <p>${tr('按 POSIX 整秒计数，不累计闰秒。顶栏点击可切换本窗口显示。','POSIX seconds exclude leap seconds. Click the header value to cycle this window’s display.')}</p>
  <div class="timeButtons"><span role="alert"></span><button class="main" type="submit">${tr('保存并应用','Save & apply')}</button></div></form>
  <details><summary>${tr('本次运行的授时记录','Session time log')}</summary><div class="timeEvents"></div></details>`;
  zoneControl(focus.querySelector('.zoneSlot'));
  const form=focus.querySelector('form'),f=form.elements;
  let edits=0;
  form.oninput=event=>{
   if(event){
    edits++;form.dataset.dirty='true';
    form.querySelector('[role=alert]').textContent=tr('尚未保存','Unsaved changes')
   }
   const host=f.mode.value==='host';form.querySelector('.timeSources').hidden=host;f.primary.required=!host;
   form.querySelector('.timeHelp').textContent=host?tr('使用操作系统时间，不查询网络。','Use system time without network queries.'):f.mode.value==='monitor'?tr('仅比对主机与时源的偏差，不修正现场时间。','Monitor offset without correcting site time.'):tr('仅修正现场显示与时间线，不修改操作系统、认证和器时。','Correct the display and timeline only. OS, authentication and onboard clocks are unchanged.')
  };
  form.onsubmit=async e=>{
   e.preventDefault();
   const data=Object.fromEntries(new FormData(form));
   for(const k of ['poll','hold','limit'])data[k]=+data[k];
   for(const k of ['primary','backup'])data[k]=data[k].trim();
   if(data.epoch.length===16)data.epoch+=':00';
   const feedback=form.querySelector('[role=alert]'),save=form.querySelector('button');
   const submitted=edits;
   save.disabled=true;
   try{
    if(data.hold<2*data.poll)throw Error();
    await request(data);basis=null;choices=[];
    if(submitted===edits){
     delete form.dataset.dirty;
     feedback.textContent=tr('已应用','Applied');
     if(!manager&&typeof toolClean==='function'&&!document.querySelector('.clockset[data-dirty]'))toolClean()
    }
    await read()
   }catch{feedback.textContent=tr('未保存。请检查地址、间隔、历元和管理权限。','Not saved. Check addresses, intervals, epoch and permissions.')}
   finally{save.disabled=false}
  };
  refresh();read()
 }
  // Schema 1.1 keeps UTC+08 plan minutes. Entry and display share one projection into civil time.
 const role=manager?'manager':({'/board':'board','/standalone':'standalone','/boardprefs':'standalone','/hall':'hall'}[location.pathname]||'control');
 const zoneKey='pulse-zone-v1-'+role,entryKey='pulse-entry-v1-'+role;
 let entryMode='zone',entryRevision=0;
 const setDefault=value=>{entryMode=value==='utc'?'utc':'zone';entryRevision++};
 try{setDefault(localStorage.getItem(entryKey))}catch{}
 const zones=[...new Set(['system','UTC','Asia/Shanghai','Asia/Tokyo','Asia/Kolkata','Europe/London','Europe/Paris','America/New_York','America/Los_Angeles','Australia/Sydney',...(Intl.supportedValuesOf?.('timeZone')||[])])];
 const systemZone=()=>Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC';
 let zone='system',resolved='',formatter,zoneVersion=0;
 const offsetCache=new Map();
 const zoneFormatter=name=>new Intl.DateTimeFormat('en-GB',{timeZone:name,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23',minute:'2-digit'});
 function formattedOffset(f,t){
  const p=Object.fromEntries(f.formatToParts(t).map(v=>[v.type,v.value]));
  return Date.UTC(+p.year,p.month-1,+p.day,+p.hour,+p.minute)/60000-Math.floor(t/60000)
 }
 function offsetAt(t){
  if(zone==='system')return -new Date(t).getTimezoneOffset();
  if(zone==='UTC')return 0;
  const minute=Math.floor(t/60000);
  if(offsetCache.has(minute))return offsetCache.get(minute);
  const offset=formattedOffset(formatter,t);
  if(offsetCache.size>8192)offsetCache.clear();
  offsetCache.set(minute,offset);
  return offset
 }
 const localDate=t=>new Date(t+offsetAt(t)*60000);
 function offsetLabel(n){
  const a=Math.abs(n);
  return 'UTC'+(n<0?'−':'+')+String(Math.floor(a/60)).padStart(2,'0')+':'+String(a%60).padStart(2,'0')
 }
 const zoneLabel=t=>offsetLabel(offsetAt(t));
 // Snapshot the resolved zone when a form opens. A settings change elsewhere
 // must never reinterpret an in-progress edit.
 function projector(name){
  if(name==='UTC')return t=>new Date(t);
  const fmt=zoneFormatter(name);
  return t=>new Date(t+formattedOffset(fmt,t)*60000)
 }
 function planMinute(n){
  if(typeof state==='undefined'||!state?.plan?.day||!Number.isFinite(n))return n;
  const instant=Date.parse(state.plan.day+'T00:00:00+08:00')+n*60000;
  return Number.isFinite(instant)?n+offsetAt(instant)-480:n
 }
 function paintZone(){
  const t=now()??Date.now(),label=zoneLabel(t),clock=el('localTime');
  if(latest&&visible()){
   const cells=focus.querySelectorAll('.timeLive .timeCells b');
   if(cells.length===2){
    cells[0].textContent=fmt(t);
    cells[1].textContent=String(seconds(t,latest.basis,latest.epoch))
   }
  }
  if(clock){
   const heading=clock.previousElementSibling;
   if(heading.textContent!==label)heading.textContent=label;
   heading.title=resolved+' · '+fmt(localDate(t).getTime());clock.title=heading.title
  }
  for(const choice of document.querySelectorAll('[data-zone-choice]')){
   if(!choice.disabled&&choice.value!==zone)choice.value=zone;
   choice.closest('.zoneControl').querySelector('output').textContent=resolved+' · '+label+' · '+fmt(localDate(t).getTime())
  }
 }
 function adoptZone(next,redraw=true){
  if(!zones.includes(next))next='system';
  const name=next==='system'?systemZone():next;
  if(zone===next&&resolved===name)return;
  formatter=zoneFormatter(name);
  offsetCache.clear();zone=next;resolved=name;zoneVersion++;
  if(!redraw)return;
  paintZone();
  if(!manager&&typeof state!=='undefined'&&state){
   if(platform.tool)clocks();else render()
  }
 }
 // Desktop origins can change ports. Store preferences in the local role file.
 async function zonePrefs(next){
  if(!platform.desktop||role==='hall')return {};
  const path='/api/viewprefs?role='+role;
  const data=next;
  if(!manager)return api(path,data,{signal:AbortSignal.timeout(4500)});
  const resp=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(4500),
   headers:{'X-Pulse':platform.grant,'Content-Type':'application/json'},
   ...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  if(!resp.ok)throw Error('preferences');
  return resp.json()
 }
 function zoneControl(container){
  if(!container)return;
  container.classList.add('zoneControl');container.setAttribute('data-user-content','');
  container.innerHTML='<label><span></span><select data-zone-choice></select></label><output></output><p></p><small role="status"></small>';
  const select=container.querySelector('select'),result=container.querySelector('small');
  container.querySelector('span').textContent=tr('显示时区 · 仅此终端','Display time zone · this device');
  container.querySelector('p').textContent=tr('时钟和时间轴使用此时区，默认跟随系统。排程可按校时时区或 UTC 录入。文件和原始记录仍按 UTC+08:00 保存。','The clock and timeline use this zone, following the system by default. Schedule in this zone or UTC. Files and original records retain UTC+08:00.');
  for(const name of zones)select.add(new Option(name==='system'?tr('跟随系统','System time zone'):name.replaceAll('_',' '),name));
  select.value=zone;paintZone();
  if(role==='control'){
   const label=document.createElement('label'),def=document.createElement('select');
   label.textContent=tr('任务默认录入时区','Default task entry zone');
   def.id='defaultEntryMode';
   def.add(new Option(tr('跟随校时时区','Use configured time zone'),'zone'));
   def.add(new Option(tr('标准 UTC','Standard UTC'),'utc'));
   def.value=entryMode;label.append(def);
   const info=document.createElement('p');
   info.textContent=tr('自动保存，下一次打开任务或批量排程时生效。可在录入时单独切换，不改变已有任务。','Saved automatically for new task and scheduling windows. Switching in a form preserves the instant and leaves this default unchanged.');
   container.insertBefore(label,result);container.insertBefore(info,result);
   def.onchange=async()=>{
    const value=def.value;def.disabled=true;select.disabled=true;
    result.textContent=tr('正在保存…','Saving…');
    try{
     await zonePrefs({entryMode:value});
     try{localStorage.setItem(entryKey,value)}catch(e){if(!platform.desktop)throw e}
     setDefault(value);result.textContent=tr('已保存','Saved')
    }catch{result.textContent=tr('未保存，请重试','Could not save. Try again.')}
    finally{select.disabled=def.disabled=false;def.value=entryMode}
   }
  }
  // This preference is saved independently of the editable NTP form.
  select.oninput=e=>e.stopPropagation();
  select.onchange=async()=>{
   const value=select.value;select.disabled=true;const def=container.querySelector('#defaultEntryMode');if(def)def.disabled=true;result.textContent=tr('正在保存…','Saving…');
   try{
    await zonePrefs({timeZone:value});
    try{localStorage.setItem(zoneKey,value)}catch(e){if(!platform.desktop)throw e}
    adoptZone(value);result.textContent=tr('已保存','Saved')
   }catch{result.textContent=tr('未保存，请重试','Could not save. Try again.')}
   finally{select.disabled=false;select.value=zone;if(def)def.disabled=false}
  }
 }
 try{adoptZone(localStorage.getItem(zoneKey),false)}catch{adoptZone('system',false)}
 const initialVersion=zoneVersion,initialEntry=entryRevision;
 const ready=platform.desktop?zonePrefs().then(p=>{
  if(p.timeZone&&initialVersion===zoneVersion)adoptZone(p.timeZone);
  if(p.entryMode&&initialEntry===entryRevision)setDefault(p.entryMode)
 }).catch(()=>{}):Promise.resolve();
 window.addEventListener('storage',e=>{if(e.key===zoneKey)adoptZone(e.newValue);if(e.key===entryKey){setDefault(e.newValue);const def=el('defaultEntryMode');if(def)def.value=entryMode}});
 window.addEventListener('pulse-locale',()=>{
  for(const c of document.querySelectorAll('.zoneControl'))zoneControl(c);
  if(!manager&&typeof state!=='undefined'&&state&&!platform.tool)render()
 });
 paintZone();
 setInterval(()=>{
  if(zone==='system'&&systemZone()!==resolved)adoptZone('system');
  paintZone()
 },1000);
 if(manager)document.querySelector('[data-view="siteTime"]').addEventListener('click',()=>panel(el('siteTime')));
 else if(!platform.tool)mount();
 if(manager||!platform.tool||platform.tool==='settings'){
  setTimeout(read,500);setInterval(read,4000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden){choices=[];read()}});
  window.addEventListener('pageshow',()=>{choices=[];read()})
 }
 return {panel,now,seconds,localDate,planMinute,zoneLabel,zoneControl,ready,projector,offsetLabel,get zoneName(){return resolved},get entryMode(){return entryMode}}
})();
