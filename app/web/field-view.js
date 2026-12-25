'use strict';
/* Local display state. The time navigator lives in the same grid as the timeline. */
const PulseView=(()=>{
 const defaults={layout:'task',sort:'running',timeMode:'auto',hours:4,priority:[3,2,0,5,6,4],rotate:true,period:15,dense:false,showPlace:true,showRisk:true,showCurve:false,showNotes:true,motion:true,usePins:true,uiScale:100,font:100,controls:100,titleScale:100,headerScale:100,metricScale:100,toolbarScale:100,timeScale:100,axisScale:100,statusScale:100,sidebarScale:100,tabScale:100,name:null,ops:null,row:null,manual:[]};
 const role=['/standalone','/boardprefs'].includes(location.pathname)?'standalone':location.pathname==='/board'?'board':'control';
 const key='Pulse-view-'+role;
 const channel=new BroadcastChannel('pulse-display-'+role);
 let current={...defaults},loaded=false,timer,rangeDrag,resizeDrag,signature='';
 try{Object.assign(current,JSON.parse(localStorage.getItem(key)||'{}'))}catch{}
 async function load(){
  if(loaded)return;loaded=true;
  if(platform.desktop||role==='control')try{Object.assign(current,await api('/api/viewprefs?role='+role));if(current.language&&role!=='control')I18n.adopt(current.language);if(state&&!platform.tool)render()}catch{}
 }
 function save(){
  localStorage.setItem(key,JSON.stringify(current));channel.postMessage(current);clearTimeout(timer);
  if(platform.desktop||role==='control')timer=setTimeout(()=>api('/api/viewprefs?role='+role,current).catch(e=>note(e.message)),300)
 }
 channel.onmessage=e=>{Object.assign(current,e.data);if(current.language&&role!=='control'&&current.language!==I18n.preference)I18n.adopt(current.language);if(state&&!platform.tool)render()};
 function set(p,redraw=true){Object.assign(current,p);save();if(redraw&&state&&!platform.tool)render()}
 const compact=()=>innerWidth<1200||innerWidth/(current.uiScale/100)<1200;
 let compactBefore=false;
 function fitViewport(){
  const available=innerWidth/(current.uiScale/100);
  const small=compact();
  document.body.classList.toggle('pv-compact',small);
  if(small&&!compactBefore&&role==='control'&&!platform.tool&&typeof panel==='function'){
    panel('rail',false);panel('inspector',false)
  }
  compactBefore=small;
  document.body.classList.toggle('pv-narrow',available<810);
  document.body.classList.toggle('pv-short',innerHeight/(current.uiScale/100)<575)
 }
 window.addEventListener('resize',fitViewport);
 function apply(){
  fitViewport();
  load();if(!state)return;
  state.screen={...state.screen,layout:current.layout,rotate:current.rotate,period:current.period,dense:current.dense,showPlace:current.showPlace};
  const root=document.documentElement;for(const k of ['uiScale','font','controls','titleScale','headerScale','metricScale','toolbarScale','timeScale','axisScale','statusScale','sidebarScale','tabScale'])root.style.setProperty('--pv-'+k,current[k]/100);
  root.classList.toggle('pulse-no-motion',!current.motion);root.style.setProperty('--pv-rail', (current.rail||220)+'px');root.style.setProperty('--pv-inspector',(current.inspector||320)+'px');
 }
 const minute=()=> (Date.now()+clockOffset-Date.parse(state.plan.day+'T00:00:00+08:00'))/60000;
 function end(t){
  if(!timed(t))return null;
  if(t.parent&&t.entries?.length)return Math.max(...t.entries.filter(timed).map(end));
  const planned=t.start+t.minutes;
  if(t.status===1&&(state.kind==='live'||board))return Math.max(planned,minute());
  if(t.observedEnd){const value=(Date.parse(t.observedEnd.replace(' ','T')+'+08:00')-Date.parse(state.plan.day+'T00:00:00+08:00'))/60000;return Math.max(planned,Number.isFinite(value)?value:planned)}
  return planned
 }
 const duration=t=>Math.max(0,end(t)-t.start);
 function sorted(){
  const tasks=state.plan.tasks,manual=new Map(current.manual.map((id,i)=>[id,i]));
  return [...tasks].sort((a,b)=>{
   if(current.usePins&&!!a.pinned!==!!b.pinned)return Number(!!b.pinned)-Number(!!a.pinned);
   if(current.sort!=='source'&&(a.status===1)!==(b.status===1))return Number(b.status===1)-Number(a.status===1);
   if(current.sort==='custom')return current.priority.indexOf(a.status)-current.priority.indexOf(b.status)||a.source-b.source;
   if(current.sort==='time')return (a.start??99999)-(b.start??99999)||a.source-b.source;
   if(current.sort==='manual')return (manual.get(a.id)??10000)-(manual.get(b.id)??10000)||a.source-b.source;
   return a.source-b.source
  })
 }
 function move(ids,to){const all=sorted().map(t=>t.id),selected=all.filter(id=>ids.includes(id)),remaining=all.filter(id=>!ids.includes(id));remaining.splice(Math.max(0,Math.min(to,remaining.length)),0,...selected);set({sort:'manual',manual:remaining})}
 function bounds(){
  const valid=state.plan.tasks.filter(timed);
  let lo=valid.length?Math.max(0,Math.floor((Math.min(...valid.map(t=>t.start))-12)/60)*60):480;
  let hi=valid.length?Math.ceil((Math.max(...valid.map(end))+12)/60)*60:1080;
  if(hi-lo<180)hi=lo+180;
  if(current.timeMode==='day')return [0,Math.max(1440,hi)];
  if(current.timeMode==='past'){const now=Math.ceil(minute());return [now-current.hours*60,now]}
  if(current.timeMode==='manual'&&Number.isFinite(current.start)&&Number.isFinite(current.end))return [current.start,current.end];
  return [lo,hi]
 }
 function widths(area){
  const total=Math.max(510,area.clientWidth),defaultName=board?Math.round(total*.29):Math.max(225,Math.min(390,Math.round(total*.33))),defaultOps=board?Math.round(total*.20):178;
  const name=Math.max(150,Math.min(current.name??defaultName,total*.50)),ops=Math.max(board?122:145,Math.min(current.ops??defaultOps,total*.35));
  const width=Math.max(100,total-name-ops-2);
  area.style.setProperty('--name',name+'px');area.style.setProperty('--ops',ops+'px');area.style.setProperty('--time',width+'px');
  if(!board)area.style.setProperty('--row',Math.max(current.row||47,Math.ceil(36*current.font/100)+6)+'px');
  return width
 }
 function hhmm(n){const t=Math.floor(n),day=Math.floor(t/1440),m=((t%1440)+1440)%1440;return (day?(day>0?'+':'')+day+'d ':'')+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
 function riskHTML(entries=null,team=null){
  if(!current.showRisk)return '';
  return state.plan.tasks.filter(t=>t.risk&&timed(t)&&(!entries||t.risk.scope==='all'||(team?t.risk.teams.includes(team):entries.some(e=>e.id===t.id||teams(e.team).some(k=>t.risk.teams.includes(k)))))).map(t=>{
   const a=Math.max(zoomMin,t.start),b=Math.min(zoomMax,end(t));if(b<=a)return '';
   return '<span class="pv-risk pv-risk-'+t.risk.scope+'" data-origin="'+esc(t.id)+'" style="left:'+pct(a)+';width:'+((b-a)/(zoomMax-zoomMin)*100)+'%" title="'+esc(t.name+' · '+t.risk.reason)+'"></span>'
  }).join('')
 }
 function tooltip(t){return [t.name,times(t),timed(t)&&end(t)>t.start+t.minutes?'实际延长至 '+hhmm(end(t)):'',t.sequenceState&&t.sequenceState!=='idle'?seqLabel(t.sequenceState):'',t.warning,t.risk?(t.risk.scope==='all'?'全部分系统':t.risk.teams.join('、'))+' · '+t.risk.reason:'',t.note].filter(Boolean).join('\n')}
 const seqLabel=k=>({idle:'未运行',running:'程序运行中',paused:'程序暂停',finished:'程序完成 · 待确认',aborted:'程序中止',unknown:'程序状态未知',unplanned:'未安排',deferred:'延后'})[k]||'';
 function effect(t){if(t.parent){const seq=t.entries.find(x=>x.status===1&&x.sequenceState==='running')||t.entries.find(x=>x.status===1&&x.sequenceState==='finished');if(seq)t=seq}return (t.status===1&&t.sequenceState==='running'?' pv-program-running':t.status===1&&t.sequenceState==='finished'?' pv-program-finished':t.sequenceState==='paused'?' pv-program-paused':t.sequenceState==='aborted'?' pv-program-aborted':'')+(t.highlight&&t.highlight!=='none'?' pv-highlight-'+t.highlight:'')}
 function clip(t){return Math.max(0,Math.min(zoomMax,end(t))-Math.max(zoomMin,t.start))}
 const navHeight=()=>Math.max(40,Math.round(40*current.timeScale/100));
 const curveHeight=()=>current.showCurve?Math.max(30,Math.round(34*current.axisScale/100)):0;
 function axisCurve(){
  return current.showCurve?'<canvas id="pv-curve" aria-label="并行测试数量"></canvas>':''
 }
 function header(){
  const range=hhmm(zoomMin)+' – '+hhmm(zoomMax);
  return '<div class="gridrow pv-navigator" style="--nav-height:'+navHeight()+'px">'+
   '<div class="namecell pv-nav-left"><select id="pv-mode" aria-label="时间视窗"><option value="auto">自适应</option><option value="day">全天</option><option value="manual">手动视窗</option><option value="past">过去 X 小时</option></select>'+
   '<button id="pv-settings" title="显示设置" aria-label="显示设置"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 5h4m4 0h8M2 10h10m4 0h2M2 15h5m4 0h7"/><circle cx="8" cy="5" r="1.9"/><circle cx="14" cy="10" r="1.9"/><circle cx="9" cy="15" r="1.9"/></svg></button>'+
   '<span class="pv-window" title="'+range+'">'+range+'</span></div>'+
   '<div class="lane pv-track" id="pv-track" tabindex="0" title="拖动平移，两端调整范围，双击恢复自适应" aria-label="时间视窗">'+
   riskHTML()+'<span class="pv-grip" aria-hidden="true"></span><span id="pv-track-now"></span>'+
   '<span class="pv-grab pv-start" data-edge="start" title="拖动改变左边界"></span><span class="pv-grab pv-end" data-edge="end" title="拖动改变右边界"></span></div>'+
   '<div class="ops pv-nav-right"><button id="pv-prev" title="向前一小时">‹</button><button id="pv-next" title="向后一小时">›</button>'+
   '<button id="pv-now" title="定位现在">定位现在</button><button id="pv-curve-toggle" aria-label="显示并行测试折线图" title="显示并行测试折线图" aria-pressed="'+current.showCurve+'">'+
   '<svg viewBox="0 0 20 20" width="16" height="16" stroke="currentColor" fill="none" stroke-width="1.7" stroke-linejoin="round"><path d="M2 2v15h16M4 12l4-5 4 3 5-7"/></svg></button>'+
   (board?'<input id="pv-search" type="search" placeholder="查找任务">':'')+'</div></div>'
 }
 let boardSearch='';
 function filter(t){return !boardSearch||[t.name,I18n.sampleLabel(t.name),t.team,t.warning].join(' ').toLowerCase().includes(boardSearch.toLowerCase())}
 function countAt(n){return state.plan.tasks.filter(t=>timed(t)&&t.start<=n&&end(t)>n).length}
 function draw(){
  for(const node of document.querySelectorAll('.pv-risk[data-origin]')){
   const t=state.plan.tasks.find(x=>x.id===node.dataset.origin);
   if(t?.status===1)node.style.width=(clip(t)/(zoomMax-zoomMin)*100)+'%';
  }
  const mark=document.getElementById('pv-track-now');
  if(mark&&state){const now=minute();mark.hidden=now<zoomMin||now>zoomMax;mark.style.left=pct(now)}
  const c=document.getElementById('pv-curve');if(!c||!state)return;
  const r=c.getBoundingClientRect(),dpr=devicePixelRatio||1,w=r.width,h=r.height;if(w<1||h<1)return;
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const x=n=>(n-zoomMin)/(zoomMax-zoomMin)*w;
  const tasks=state.plan.tasks.filter(timed);
  const events=[{at:zoomMin,delta:0},{at:zoomMax,delta:0}];let count=0;
  for(const t of tasks){const e=end(t);if(e<=zoomMin||t.start>=zoomMax)continue;if(t.start<=zoomMin)count++;else events.push({at:t.start,delta:1});if(e<zoomMax)events.push({at:e,delta:-1})}
  events.sort((a,b)=>a.at-b.at);
  const points=[[zoomMin,count]];let i=0;
  while(i<events.length){const a=events[i].at;let delta=0;while(i<events.length&&events[i].at===a)delta+=events[i++].delta;points.push([a,count]);count+=delta;points.push([a,count])}
  const peak=Math.max(...points.map(p=>p[1])),y=n=>h-3-n*(h-9)/Math.max(peak,1);
  ctx.beginPath();ctx.moveTo(0,h-3);for(const [at,n] of points)ctx.lineTo(x(at),y(n));ctx.lineTo(w,h-3);ctx.closePath();ctx.fillStyle='rgba(40,171,163,.18)';ctx.fill();
  ctx.beginPath();for(const [j,[at,n]] of points.entries())j?ctx.lineTo(x(at),y(n)):ctx.moveTo(x(at),y(n));ctx.strokeStyle='#38b8a8';ctx.lineWidth=2;ctx.stroke();
  c.dataset.peak=String(peak);
  const badge=document.getElementById('pv-peak');if(badge)badge.textContent=I18n.t('并行峰值')+' '+peak
 }
 // Preserve the current span at date limits. Resizing changes only the grabbed edge.
 function manual(a,b){
  const span=Math.max(30,Math.min(4320,Math.round(b-a)));
  const start=Math.max(-1440,Math.min(2880-span,Math.round(a)));
  set({timeMode:'manual',start,end:start+span})
 }
 function pan(delta){manual(zoomMin+delta,zoomMax+delta)}
 function bind(){
  const mode=document.getElementById('pv-mode');if(!mode)return;mode.value=current.timeMode;
  mode.onchange=()=>{if(mode.value==='manual')set({timeMode:'manual',start:Math.floor(zoomMin),end:Math.ceil(zoomMax)});else set({timeMode:mode.value})};
  document.getElementById('pv-settings').onclick=()=>settings();
  document.getElementById('pv-prev').onclick=()=>pan(-60);
  document.getElementById('pv-next').onclick=()=>pan(60);
  document.getElementById('pv-now').onclick=()=>pan(minute()-(zoomMax+zoomMin)/2);
  document.getElementById('pv-curve-toggle').onclick=()=>set({showCurve:!current.showCurve});
  const track=document.getElementById('pv-track'),canvas=document.getElementById('pv-curve'),search=document.getElementById('pv-search');
  if(search){search.value=boardSearch;search.onchange=()=>{boardSearch=search.value;page=0;chart()}}
  track.ondblclick=()=>set({timeMode:'auto'});
  track.onkeydown=e=>{
   if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'&&e.key!=='Home')return;
   e.preventDefault();if(e.key==='Home')set({timeMode:'auto'});else pan((e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:60));
   document.getElementById('pv-track')?.focus({preventScroll:true})
  };
  if(canvas)canvas.onmousemove=e=>{
   const r=canvas.getBoundingClientRect(),n=zoomMin+(e.clientX-r.left)/r.width*(zoomMax-zoomMin);
   canvas.title=[hhmm(n)+' · '+countAt(n)+' '+I18n.t('并行测试'),...(current.showRisk?state.plan.tasks.filter(t=>t.risk&&timed(t)&&t.start<=n&&end(t)>n).map(t=>I18n.t(t.risk.scope==='all'?'全局干涉':'局部干涉')+' · '+t.name+' · '+t.risk.reason):[])].join('\n')
  };
  for(const el of [track,document.querySelector('#chart .axis .lane')])if(el)el.addEventListener('pointerdown',e=>{
   if(e.button!==0||!e.isPrimary||e.target.closest('button,select,input'))return;
   e.preventDefault();
   rangeDrag={id:e.pointerId,x:e.clientX,width:el.getBoundingClientRect().width,lo:zoomMin,hi:zoomMax,edge:e.target.dataset.edge||(el===track?'pan':'axis')};
   document.body.classList.add('pv-grabbing')
  });
  const axis=document.querySelector('#chart .axis');if(axis)for(const [side,child] of [['name',axis.querySelector('.namecell')],['ops',axis.querySelector('.ops')]]){const h=document.createElement('span');h.className='pv-col-resize '+side;h.tabIndex=0;h.title='拖动调整列宽，双击恢复自动';child.append(h);h.onpointerdown=e=>{e.stopPropagation();e.preventDefault();resizeDrag={side,x:e.clientX,base:child.getBoundingClientRect().width}};h.ondblclick=()=>set({[side]:null});h.onkeydown=e=>{if(e.key==='ArrowLeft'||e.key==='ArrowRight')set({[side]:Math.round(Math.max(side==='name'?140:95,Math.min(side==='name'?1000:650,child.getBoundingClientRect().width+(e.key==='ArrowLeft'?-12:12)*(side==='name'?1:-1))))})}}
  draw()
 }
 document.addEventListener('pointermove',e=>{
  if(resizeDrag){const d=resizeDrag;const value=Math.round(Math.max(d.side==='name'?140:95,Math.min(d.side==='name'?1000:650,d.base+(e.clientX-d.x)*(d.side==='name'?1:-1))));set({[d.side]:value});return}
  const d=rangeDrag;if(!d||d.id!==e.pointerId)return;
  const m=Math.round((e.clientX-d.x)/d.width*(d.hi-d.lo));
  if(m===d.last||(!m&&d.last===undefined))return;
  if(d.last===undefined)document.getElementById('chart').setPointerCapture(e.pointerId);
  d.last=m;
  if(d.edge==='start')manual(Math.max(-1440,Math.min(d.lo+m,d.hi-30)),d.hi);
  else if(d.edge==='end')manual(d.lo,Math.min(2880,Math.max(d.hi+m,d.lo+30)));
  else{const shift=d.edge==='axis'?-m:m;manual(d.lo+shift,d.hi+shift)}
 });
 function release(e){
  if(rangeDrag&&e.pointerId!=null&&e.pointerId!==rangeDrag.id)return;
  rangeDrag=resizeDrag=null;document.body.classList.remove('pv-grabbing')
 }
 for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,release);
 async function settings(root){
  await load();let box=root;if(!box){box=document.createElement('dialog');box.className='pv-display-dialog';document.body.append(box)}
  const sliders=[['name','左侧列宽',140,1000,300],['ops','右侧列宽',145,650,178],['row','任务行高',32,170,48],['rail','导航栏宽度',140,650,220],['inspector','侧边栏宽度',200,1000,320],['uiScale','整体界面',70,150,100],['font','任务文字',70,160,100],['controls','控件',70,160,100],['titleScale','标题栏',70,160,100],['headerScale','时钟和顶栏',70,160,100],['metricScale','统计',70,160,100],['toolbarScale','操作栏',70,160,100],['timeScale','时间导航',70,160,100],['axisScale','时间轴',70,160,100],['statusScale','状态栏',70,160,100],['sidebarScale','导航栏',70,160,100],['tabScale','右侧工具栏',70,160,100]];
  box.innerHTML='<h2>显示设置</h2><div class="pv-display-grid"><label>时间模式<select data-pv="timeMode">'+[['auto','自适应'],['day','全天'],['manual','手动视窗'],['past','过去 X 小时']].map(([v,n])=>opt(v,n,current.timeMode===v)).join('')+'</select></label><label>过去小时数<input type="number" data-pv="hours" min="1" max="24" value="'+current.hours+'"></label><label>视图<select data-pv="layout">'+[['task','任务甘特图'],['group','合并共享时段'],['team','分系统泳道']].map(([v,n])=>opt(v,n,current.layout===v)).join('')+'</select></label><label>排序<select data-pv="sort">'+[['source','导入序号'],['running','运行在前'],['time','时间顺序'],['manual','手动排序'],['custom','自定义状态优先']].map(([v,n])=>opt(v,n,current.sort===v)).join('')+'</select></label><label>语言<select id="pv-language"><option value="system">跟随系统</option><option value="zh-CN">简体中文</option><option value="en">English</option></select></label>'+sliders.map(([k,n,min,max,d])=>'<label>'+n+' <output>'+ (current[k]??d)+'</output><input type="range" data-pv="'+k+'" min="'+min+'" max="'+max+'" value="'+(current[k]??d)+'"></label>').join('')+Object.entries({rotate:'自动轮播',dense:'紧凑行高',showRisk:'干涉警示',showCurve:'显示并行测试折线图',showPlace:'显示地点',motion:'动态高亮',usePins:'任务置顶'}).map(([k,n])=>'<label><input type="checkbox" data-pv="'+k+'" '+(current[k]?'checked':'')+'>'+n+'</label>').join('')+'<label>轮播秒数<input type="number" data-pv="period" min="5" max="120" value="'+current.period+'"></label><label>状态优先级<select id="pv-priority" size="6">'+current.priority.map(n=>opt(n,labels[n])).join('')+'</select><span><button id="pv-up">↑</button> <button id="pv-down">↓</button></span></label></div><div class="pv-dialog-actions"><button id="pv-reset">恢复默认</button><button id="pv-done" class="main">完成</button></div>';
  box.querySelector('#pv-language').value=I18n.preference;
  box.querySelector('#pv-language').onchange=e=>{I18n.set(e.target.value);if(role!=='control')set({language:e.target.value},false)};
  for(const input of box.querySelectorAll('[data-pv]'))input.oninput=()=>{const k=input.dataset.pv,value=input.type==='checkbox'?input.checked:input.type==='number'||input.type==='range'?Number(input.value):input.value;if(!input.checkValidity())return;if(input.previousElementSibling?.tagName==='OUTPUT')input.previousElementSibling.value=value;set({[k]:value})};
  for(const [id,delta] of [['pv-up',-1],['pv-down',1]])box.querySelector('#'+id).onclick=()=>{const s=box.querySelector('#pv-priority'),i=s.selectedIndex,j=i+delta;if(i<0||j<0||j>=current.priority.length)return;const p=[...current.priority];[p[i],p[j]]=[p[j],p[i]];set({priority:p,sort:'custom'});s.innerHTML=p.map(n=>opt(n,labels[n])).join('');s.selectedIndex=j};
  box.querySelector('#pv-reset').onclick=()=>{set({...defaults});if(!root){box.close();box.remove();settings()}};
  box.querySelector('#pv-done').onclick=()=>{if(!root){box.close();box.remove()}else note('已保存显示设置')};
  if(!root)box.showModal()
 }
 function tick(){
  if(!state||platform.tool||drag||rangeDrag||resizeDrag)return;
  const b=bounds(),sig=b.join(':');if((current.timeMode==='auto'||current.timeMode==='past')&&sig!==signature){signature=sig;if(b[0]!==zoomMin||b[1]!==zoomMax){chart();return}}
  document.querySelectorAll('#chart .bar[data-pv-id]').forEach(el=>{const raw=state.plan.tasks.find(t=>t.id===el.dataset.pvId),group=el.dataset.pvGroup?state.plan.tasks.filter(x=>x.group===el.dataset.pvGroup):[];const t=group.find(x=>x.status===1)||raw;if(t?.status===1&&timed(t)){el.style.left=pct(Math.max(zoomMin,t.start));el.style.width=clip(t)/(zoomMax-zoomMin)*100+'%';el.style.setProperty('--pv-planned',Math.min(100,Math.max(0,(t.start+t.minutes-Math.max(zoomMin,t.start))/Math.max(.001,clip(t))*100))+'%');el.classList.toggle('pv-extended',end(t)>t.start+t.minutes);el.title=tooltip(t)+' · '+hhmm(end(t));if(el.nextElementSibling?.classList.contains('barTime'))el.nextElementSibling.textContent=Math.ceil(duration(t))+' 分';}});
  for(const el of document.querySelectorAll('[data-pv-stamp]')){const t=state.plan.tasks.find(x=>x.id===el.dataset.pvStamp);if(t?.status===1&&timed(t))el.textContent=times(t)+(end(t)>t.start+t.minutes?' · → '+hhmm(end(t)):'')}
  draw()
 }
 return {get v(){return current},compact,load,apply,set,sorted,move,bounds,widths,minute,end,duration,clip,header,navHeight,curveHeight,axisCurve,bind,riskHTML,tooltip,effect,seqLabel,settings,filter,tick,hhmm}
})();
