'use strict';
/* Local display state. The time navigator lives in the same grid as the timeline. */
const PulseView=(()=>{
 const defaults={layout:'task',sort:'running',timeMode:'relative',beforeMinutes:480,afterMinutes:240,spanMinutes:180,pastMinutes:120,linked:true,autoResume:false,resumeSeconds:60,autoPad:true,edgePan:true,padMinutes:0,priority:[3,2,0,5,6,4],rotate:true,period:15,dense:false,showPlace:true,showRisk:true,riskWaves:true,showNotes:true,motion:true,usePins:true,uiScale:100,font:100,controls:100,titleScale:100,headerScale:100,metricScale:100,toolbarScale:100,timeScale:100,axisScale:100,statusScale:100,sidebarScale:100,tabScale:100,name:null,ops:null,row:null,manual:[]};
 const role=location.pathname==='/hall'?'hall':['/standalone','/boardprefs'].includes(location.pathname)?'standalone':location.pathname==='/board'?'board':'control';
 const key='Pulse-view-'+role;
 const channel=new BroadcastChannel('pulse-display-'+role);
 let current={...defaults},loaded=false,loading=null,loadRetry=null,retryDelay=800,localRevision=0,timer,rangeDrag,resizeDrag;
 try{Object.assign(current,JSON.parse(localStorage.getItem(key)||'{}'))}catch{}
 async function load(){
  if(loaded||loading||loadRetry)return loading;
  if(role==='hall'||!platform.desktop&&role==='standalone'){loaded=true;return}
  const revision=localRevision;
  loading=api('/api/viewprefs?role='+role).then(remote=>{
   if(revision===localRevision){
    Object.assign(current,remote);normalize(current);
    if(current.language&&role!=='control')I18n.adopt(current.language);
   }
   loaded=true;retryDelay=800;
   if(state&&!platform.tool)render()
  }).catch(()=>{
   if(retryDelay===800)note(I18n.language==='en'?'Display preferences are unavailable. Retrying.':'显示设置暂不可用，正在重试。');
   loadRetry=setTimeout(()=>{loadRetry=null;load()},retryDelay);
   retryDelay=Math.min(8000,retryDelay*2)
  }).finally(()=>{loading=null});
  return loading
 }
 function save(){
  localRevision++;
  delete current.showCurve;delete current.timeZone;delete current.entryMode;
  localStorage.setItem(key,JSON.stringify(current));channel.postMessage(current);clearTimeout(timer);
  if(role!=='hall'&&(platform.desktop||role!=='standalone'))timer=setTimeout(()=>api('/api/viewprefs?role='+role,current).catch(e=>note(e.message)),300)
 }
 channel.onmessage=e=>{localRevision++;Object.assign(current,e.data);normalize(current);pausedAt=Date.now();if(current.language&&role!=='control'&&current.language!==I18n.preference)I18n.adopt(current.language);if(state&&!platform.tool)render()};
 const presets={
  command:['现场指挥',480,240,180],next:['即将执行',120,360,120],
  review:['历史回顾',720,0,180],fine:['精细调度',120,120,60],day:['全天计划']
 };
 let pausedAt=Date.now();
 function normalize(v){
  if(v.timeMode==='past'){
   v.timeMode='relative';v.beforeMinutes=Math.max(v.hours||4,v.overviewHours||12)*60;v.afterMinutes=0;
   v.spanMinutes=(v.hours||4)*60;v.linked=true
  }
  if(v.beforeMinutes+v.afterMinutes<30)v.afterMinutes=30-v.beforeMinutes;
  const total=v.beforeMinutes+v.afterMinutes;
  v.spanMinutes=Math.max(30,Math.min(total,v.spanMinutes));
  const before=v.linked?Math.round(v.spanMinutes*v.beforeMinutes/total):v.pastMinutes;
  v.pastMinutes=Math.min(v.beforeMinutes,v.spanMinutes,Math.max(0,v.spanMinutes-v.afterMinutes,before))
 }
 function set(p,redraw=true){
  if(p.timeMode==='manual'&&!Number.isFinite(p.start)){
   if(!state)return;
   const [a,b]=bounds();return manual(a,b)
  }
  if(p.timeMode==='manual')pausedAt=Date.now();
  Object.assign(current,p);normalize(current);save();
  if(redraw&&state&&!platform.tool)render()
 }
 function preset(key,apply=set){
  if(key==='day')return apply({timeMode:'day'});
  if(!presets[key])return;
  const [,beforeMinutes,afterMinutes,spanMinutes]=presets[key];
  apply({timeMode:'relative',linked:true,beforeMinutes,afterMinutes,spanMinutes})
 }
 function matchingPreset(current=PulseView.v){
  if(current.timeMode==='day')return 'day';
  if(current.timeMode==='auto')return 'custom';
  return Object.keys(presets).find(k=>{const [,a,b,c]=presets[k];return current.linked&&a===current.beforeMinutes&&b===current.afterMinutes&&c===current.spanMinutes})||'custom'
 }
 function resume(){
  if(!state)return;
  if(minute()<0||minute()>=1440){note(I18n.t('当前时间不在此测试日内'));return}
  set({timeMode:'relative'})
 }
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
  normalize(current);
  state.screen={...state.screen,layout:current.layout,rotate:current.rotate,period:current.period,dense:current.dense,showPlace:current.showPlace};
  const root=document.documentElement;for(const k of ['uiScale','font','controls','titleScale','headerScale','metricScale','toolbarScale','timeScale','axisScale','statusScale','sidebarScale','tabScale'])root.style.setProperty('--pv-'+k,current[k]/100);
  root.classList.toggle('pulse-no-motion',!current.motion);root.style.setProperty('--pv-rail', (current.rail||220)+'px');root.style.setProperty('--pv-inspector',(current.inspector||390)+'px');
 }
 const demoClock=()=>state.plan.sample&&Number.isInteger(state.plan.demoMinute);
 const minute=()=>demoClock()?state.plan.demoMinute:(siteMillis()-Date.parse(state.plan.day+'T00:00:00+08:00'))/60000;
 function end(t){
  if(!timed(t))return null;
  if(t.parent&&t.entries?.length)return Math.max(...t.entries.filter(timed).map(end));
  const planned=t.start+t.minutes;
  if(t.status===1){
   const life=state.lifecycle||{},phase=life.phase;
   if(phase==='paused'||phase==='ended'||phase==='aborted'){
    const at=Date.parse(phase==='paused'?life.pausedAt:life.endedAt);
    if(Number.isFinite(at))return Math.max(planned,(at-Date.parse(state.plan.day+'T00:00:00+08:00'))/60000);
    // A partial public summary must never keep extending an inactive run.
    return planned;
   }
   if(state.kind==='live'||board||demoClock())return Math.max(planned,minute());
  }
  if(t.observedEnd){const value=(Date.parse(t.observedEnd.replace(' ','T')+'+08:00')-Date.parse(state.plan.day+'T00:00:00+08:00'))/60000;return Math.max(planned,Number.isFinite(value)?value:planned)}
  return planned
 }
 const duration=t=>Math.max(0,end(t)-t.start);
 // Keep the planned slot immutable. The chart, stamps and load curve share the drawn end.
 const extended=t=>timed(t)&&end(t)>t.start+t.minutes;
 const displayTime=t=>extended(t)?hhmm(t.start)+'–'+hhmm(end(t)):times(t);
 const displayMinutes=t=>Math.floor(duration(t));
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
 // The full track and detailed axis share edges, never a time transform.
 function padding(span){
  return current.autoPad?(current.padMinutes||Math.max(5,Math.min(60,Math.round(span*.1)))):0
 }
 function planBounds(){
  const valid=state.plan.tasks.filter(timed);
  if(!valid.length)return [480,1080];
  const first=Math.min(...valid.map(t=>t.start)),last=Math.max(...valid.map(end));
  const pad=padding(last-first),step=last-first>360?30:last-first>120?10:5;
  const lo=Math.max(-1440,Math.floor((first-pad)/step)*step);
  const hi=Math.min(2880,Math.ceil((last+pad)/step)*step);
  return [lo,Math.max(lo+30,hi)]
 }
 function relative(){
  return current.timeMode==='relative'&&minute()>=0&&minute()<1440
 }
 function overview(){
  if(rangeDrag)return rangeDrag.domain;
  if(drag?.domain)return drag.domain;
  if(relative()){
   const now=Math.ceil(minute());
   return [now-current.beforeMinutes,now+current.afterMinutes]
  }
  if(current.timeMode==='manual'&&Number.isFinite(current.frozenLo)&&Number.isFinite(current.frozenHi))
   return [current.frozenLo,current.frozenHi];
  const [lo,hi]=planBounds();
  return [Math.min(0,lo,current.timeMode==='manual'?current.start||0:0),Math.max(1440,hi,current.timeMode==='manual'?current.end||0:0)]
 }
 function constrain(a,b,[left,right]){
  const span=Math.max(30,Math.min(right-left,Math.round(b-a)));
  const start=Math.max(left,Math.min(right-span,Math.round(a)));
  return [start,start+span]
 }
 function bounds(){
  if(drag?.viewport)return drag.viewport;
  if(relative()){
   const start=Math.ceil(minute())-current.pastMinutes;return [start,start+current.spanMinutes]
  }
  if(current.timeMode==='day')return overview();
  if(current.timeMode==='manual'&&Number.isFinite(current.start)&&Number.isFinite(current.end))return constrain(current.start,current.end,overview());
  return planBounds()
 }
 function manual(a,b,domain=overview(),resize=false){
  const [start,end]=constrain(a,b,domain);
  const next={timeMode:'manual',start,end,frozenLo:domain[0],frozenHi:domain[1]};
  if(resize){
   const span=Math.min(2880,end-start),old=current.spanMinutes;
   next.spanMinutes=span;
   next.pastMinutes=Math.round(span*current.pastMinutes/old);
   // A selection made from Fit or All day may outgrow the last rolling overview.
   const total=current.beforeMinutes+current.afterMinutes;
   if(span>total){
    const before=Math.min(1440,span-current.afterMinutes,Math.max(Math.round(span*current.beforeMinutes/total),current.beforeMinutes,span-1440));
    next.beforeMinutes=before;next.afterMinutes=span-before
   }
  }
  set(next)
 }
 function afterEdit(lo,hi,view,domain){
  const span=view[1]-view[0],pad=padding(span);
  const width=Math.min(4320,Math.max(span,hi-lo+2*pad));
  let start=view[0];
  if(hi+pad>start+width)start=hi+pad-width;
  if(lo-pad<start)start=lo-pad;
  const [a,b]=constrain(start,start+width,[-1440,2880]);
  manual(a,b,[Math.min(domain[0],a),Math.max(domain[1],b)])
 }
 // Base the read-only status column on its contents, independent of the display width.
 function boardOps(v){
  const font=Math.max(v.font,v.axisScale);
  return Math.round(132*Math.max(1,Math.min(1.48,font/100)))
 }
 function widths(area){
  const total=Math.max(510,area.clientWidth),defaultName=board?Math.round(total*.29):Math.max(225,Math.min(390,Math.round(total*.33))),defaultOps=board?boardOps(current):178;
  const name=Math.max(140,Math.min(current.name??defaultName,total*.50,total-(board?104:145)-102)),ops=Math.max(board?104:145,Math.min(current.ops??defaultOps,total*.35,total-name-102));
  const width=Math.max(100,total-name-ops-2);
  area.style.setProperty('--name',name+'px');area.style.setProperty('--ops',ops+'px');area.style.setProperty('--time',width+'px');
  if(!board)area.style.setProperty('--row',Math.max(current.row||47,Math.ceil(36*current.font/100)+6)+'px');
  return width
 }
 function hhmm(n){return planHH(window.PulseTime?.planMinute(n)??n)}
 function planHH(n){const t=Math.floor(n),day=Math.floor(t/1440),m=((t%1440)+1440)%1440;return (day?(day>0?'+':'')+day+'d ':'')+String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0')}
 let focusRisk='';
 function traceRisk(id){
  focusRisk=id;
  for(const n of document.querySelectorAll('#chart .pv-risk[data-origin],#risk-legend [data-origin],#chart .pv-emitter-label')){
   const match=n.dataset.origin===id;
   n.classList.toggle('pv-risk-muted',!!id&&!match);
   n.classList.toggle('pv-risk-focus',match);
   if(n.matches('button'))n.setAttribute('aria-pressed',String(match))
  }
 }
 function riskLegend(root,items){
  root.hidden=!current.showRisk||!items.length;
  if(root.hidden){root.replaceChildren();focusRisk='';return}
  if(!items.some(t=>t.id===focusRisk))focusRisk='';
  root.innerHTML=items.map(t=>{
   const scope=t.risk.scope,tag='#'+pad(t.source),name=I18n.sampleLabel(t.name);
   const label=I18n.t(scope==='all'?'全局干涉':'局部干涉');
   const text=tag+' '+name+' · '+label+' · '+displayTime(t)+(scope==='selected'?' · '+t.risk.teams.join(' / '):'');
   return '<button class="risk-key '+scope+'" data-origin="'+esc(t.id)+'" title="'+esc(text+'\n'+t.risk.reason)+'" aria-label="'+esc(I18n.t('聚焦干涉来源')+' '+text)+'" aria-pressed="false"><i></i>'+
    '<span>'+label+'</span><b'+(state.plan.sample?'':' data-user-content')+'>'+esc(tag+' '+t.name)+'</b><small>'+esc(displayTime(t))+(scope==='selected'?' · '+esc(t.risk.teams.join(' / ')):'')+'</small></button>'
  }).join('');
  root.onclick=e=>{const key=e.target.closest('[data-origin]');if(key)traceRisk(focusRisk===key.dataset.origin?'':key.dataset.origin)}
 }
 function waves(rows){
  if(!current.showRisk)return;
  // A bar may represent several entries. Prefer an expanded child over its group.
  const bands=new Map(),origins=new Map();
  const nodes=document.querySelectorAll('#chart > .gridrow');
  nodes.forEach((node,i)=>{
   const row=rows[i];if(!row)return;
   for(const cell of node.querySelectorAll('.lane > .pv-risk')){
    const id=cell.dataset.origin;
    if(!bands.has(id))bands.set(id,[]);
    bands.get(id).push({cell,i})
   }
   for(const bar of node.querySelectorAll('.lane > .bar[data-pv-id]')){
    const item=row.bars?row.bars.find(x=>x.id===bar.dataset.pvId):row;
    if(!item)continue;
    const entries=item.parent?item.entries:[item];
    for(const t of entries){
     if(!t.risk)continue;
     const prev=origins.get(t.id)||[];
     if(item.child)prev.length=0;
     if(item.parent&&prev.some(x=>x.child))continue;
     prev.push({i,bar,t,child:item.child});origins.set(t.id,prev)
    }
   }
  });
  for(const [id,cells] of bands){
   const points=origins.get(id);
   if(!points?.length)continue; // An off-page source has no false starting row.
   for(const {i,bar,t} of points){
    const name=nodes[i].querySelector('.namecell');
    let tag=name.querySelector('.pv-emitter-label');
    if(!tag){
     tag=document.createElement('span');tag.className='pv-emitter-label pv-origin-'+t.risk.scope;
     tag.dataset.origin=id;tag.textContent='来源 '+pad(t.source);tag.title='干涉来源 · '+t.name;
     name.append(tag)
    }else{
     tag.title+='\n'+pad(t.source)+' · '+t.name;
     tag.textContent='来源 × '+tag.title.split('\n').length
    }
    bar.classList.add('pv-emitter','pv-origin-'+t.risk.scope)
   }
   const steps=cells.map(({i})=>points.reduce((best,point)=>Math.abs(i-point.i)<Math.abs(best)?i-point.i:best,Infinity));
   const travel=Math.max(5,Math.max(...steps.map(Math.abs))+1);
   cells.forEach(({cell},n)=>{
    const delta=steps[n];
    if(!delta){cell.classList.add('pv-risk-source');return}
    if(!current.motion||!current.riskWaves)return;
    // Each affected cell clips the same travelling front. Unaffected rows stay clear.
    const direction=Math.sign(delta);
    cell.classList.add('pv-moving',direction>0?'pv-down':'pv-up');
    cell.style.setProperty('--wave-from',-delta*100+'%');
    cell.style.setProperty('--wave-to',(direction*travel-delta)*100+'%');
    cell.style.setProperty('--wave-time',Math.max(3.6,travel*.18)+'s')
   })
  }
  traceRisk(focusRisk)
 }
 function riskHTML(entries=null,team=null,lo=zoomMin,hi=zoomMax){
  if(!current.showRisk)return '';
  return state.plan.tasks.filter(t=>t.risk&&timed(t)&&(!entries||t.risk.scope==='all'||entries.some(e=>e.id===t.id)||(team?t.risk.teams.includes(team):entries.some(e=>e.id===t.id||teams(e.team).some(k=>t.risk.teams.includes(k)))))).map(t=>{
   const a=Math.max(lo,t.start),b=Math.min(hi,end(t));if(b<=a)return '';
   return '<span class="pv-risk pv-risk-'+t.risk.scope+'" data-origin="'+esc(t.id)+'" style="left:'+((a-lo)/(hi-lo)*100)+'%;width:'+((b-a)/(hi-lo)*100)+'%" title="'+esc(t.name+' · '+t.risk.reason)+'"></span>'
  }).join('')
 }
 function tooltip(t){return [t.name,times(t),extended(t)?'实际延长至 '+hhmm(end(t)):'',t.sequenceState&&t.sequenceState!=='idle'?seqLabel(t.sequenceState):'',t.warning,t.risk?(t.risk.scope==='all'?'全部分系统':t.risk.teams.join('、'))+' · '+t.risk.reason:'',t.note].filter(Boolean).join('\n')}
 const seqLabel=k=>({idle:'未运行',running:'程序运行中',paused:'程序暂停',finished:'程序完成 · 待确认',aborted:'程序中止',unknown:'程序状态未知',unplanned:'未安排',deferred:'延后'})[k]||'';
 function effect(t){if(t.parent){const seq=t.entries.find(x=>x.status===1&&x.sequenceState==='running')||t.entries.find(x=>x.status===1&&x.sequenceState==='finished');if(seq)t=seq}const frozen=['paused','ended','aborted'].includes(state.lifecycle?.phase);return (frozen?'':t.status===1&&t.sequenceState==='running'?' pv-program-running':t.status===1&&t.sequenceState==='finished'?' pv-program-finished':t.sequenceState==='paused'?' pv-program-paused':t.sequenceState==='aborted'?' pv-program-aborted':'')+(t.highlight&&t.highlight!=='none'?' pv-highlight-'+t.highlight:'')}
 function clip(t){return Math.max(0,Math.min(zoomMax,end(t))-Math.max(zoomMin,t.start))}
 const navHeight=()=>Math.max(66,Math.round(72*current.timeScale/100));
 function header(){
  const [lo,hi]=overview(),range=hhmm(zoomMin)+' – '+hhmm(zoomMax);
  const at=n=>(n-lo)/(hi-lo)*100+'%';
  const title=I18n.t('并行测试数量')+' · '+hhmm(lo)+' – '+hhmm(hi);
  return '<div class="gridrow pv-navigator" style="--nav-height:'+navHeight()+'px">'+
   '<div class="namecell pv-nav-left"><div class="pv-nav-row"><select id="pv-horizon" aria-label="负载总览" title="'+title+'">'+presetOptions()+'</select><small id="pv-peak"></small></div>'+
   '<div class="pv-nav-row"><select id="pv-mode" aria-label="时间视窗">'+modes()+'</select>'+
   '<button id="pv-settings" title="显示设置" aria-label="显示设置"><svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M2 5h4m4 0h8M2 10h10m4 0h2M2 15h5m4 0h7"/><circle cx="8" cy="5" r="1.9"/><circle cx="14" cy="10" r="1.9"/><circle cx="9" cy="15" r="1.9"/></svg></button>'+
   '<span class="pv-window" title="'+range+'">'+range+'</span></div></div>'+
   '<div class="lane pv-track" id="pv-track" tabindex="0" data-lo="'+lo+'" data-hi="'+hi+'" title="拖动平移，两端调整范围，双击恢复自适应" aria-label="'+title+'">'+
   '<canvas id="pv-load" aria-label="并行测试数量"></canvas>'+riskHTML(null,null,lo,hi)+
   '<div id="pv-selection" style="left:'+at(zoomMin)+';width:'+(zoomMax-zoomMin)/(hi-lo)*100+'%">'+
   '<span class="pv-grip" aria-hidden="true"></span><span class="pv-grab pv-start" data-edge="start" title="拖动改变左边界"></span><span class="pv-grab pv-end" data-edge="end" title="拖动改变右边界"></span></div>'+
   '<span id="pv-track-now"></span></div>'+
   '<div class="ops pv-nav-right"><div class="pv-nav-row"><button id="pv-prev" title="向前一小时">‹</button><button id="pv-now" title="定位现在">定位现在</button><button id="pv-next" title="向后一小时">›</button></div>'+
   (board?'<input id="pv-search" type="search" placeholder="查找任务">':'<span class="pv-duration">'+I18n.t('已选时段')+' · '+(zoomMax-zoomMin)+' min</span>')+'</div></div>'
 }
 let boardSearch='';
 function filter(t){return !boardSearch||[t.name,I18n.sampleLabel(t.name),t.team,t.warning].join(' ').toLowerCase().includes(boardSearch.toLowerCase())}
 function countAt(n){return state.plan.tasks.filter(t=>timed(t)&&t.start<=n&&end(t)>n).length}
 function draw(){
  const track=document.getElementById('pv-track');if(!track||!state)return;
  const lo=+track.dataset.lo,hi=+track.dataset.hi;
  const selection=document.getElementById('pv-selection'),c=document.getElementById('pv-load');
  if(!selection||!c)return;
  // Read geometry and theme before changing any DOM style. A read after each
  // running risk width used to force a full layout on every clock tick.
  const selectedWidth=selection.clientWidth,selectedLeft=selection.offsetLeft;
  const trackWidth=track.clientWidth,w=c.clientWidth,h=c.clientHeight,dpr=devicePixelRatio||1;
  const style=getComputedStyle(track),tone=style.getPropertyValue('--teal').trim()||'#007869',ink=style.color;
  const tasks=new Map(state.plan.tasks.map(t=>[t.id,t]));
  for(const node of document.querySelectorAll('.pv-risk[data-origin]')){
   const t=tasks.get(node.dataset.origin);
   if(t?.status===1){
    const [a,b]=track.contains(node)?[lo,hi]:[zoomMin,zoomMax];
    const width=Math.max(0,Math.min(b,end(t))-Math.max(a,t.start))/(b-a)*100+'%';
    if(node.style.width!==width)node.style.width=width;
   }
  }
  const mark=document.getElementById('pv-track-now'),now=minute();
  mark.hidden=now<lo||now>hi;mark.style.left='clamp(0px,'+(now-lo)/(hi-lo)*100+'%,100% - 2px)';
  selection.classList.toggle('pv-selection-small',selectedWidth<26);
  selection.classList.toggle('pv-at-start',selectedLeft<9);
  selection.classList.toggle('pv-at-end',trackWidth-selectedLeft-selectedWidth<9);
  if(w<1||h<1)return;
  if(c.width!==Math.round(w*dpr)||c.height!==Math.round(h*dpr)){c.width=Math.round(w*dpr);c.height=Math.round(h*dpr)}
  const ctx=c.getContext('2d');ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
  const x=n=>(n-lo)/(hi-lo)*w,floor=h-16;
  // Sweep half-open intervals. Equal-time starts and ends form one change.
  const changes=new Map([[lo,0],[hi,0]]);
  for(const t of state.plan.tasks.filter(timed)){
   const a=Math.max(t.start,lo),b=Math.min(end(t),hi);if(b<=a)continue;
   changes.set(a,(changes.get(a)||0)+1);changes.set(b,(changes.get(b)||0)-1)
  }
  const points=[];let count=0,peak=0;
  for(const at of [...changes.keys()].sort((a,b)=>a-b)){
   points.push([at,count]);count+=changes.get(at);points.push([at,count]);peak=Math.max(peak,count)
  }
  const y=n=>floor-n*(floor-7)/Math.max(peak,1);
  ctx.beginPath();ctx.moveTo(0,floor);for(const [at,n] of points)ctx.lineTo(x(at),y(n));
  ctx.fillStyle=tone;ctx.globalAlpha=.21;ctx.fill();ctx.globalAlpha=1;ctx.strokeStyle=tone;ctx.lineWidth=1.7;ctx.stroke();
  ctx.font='10px Consolas, monospace';ctx.fillStyle=ink;
  const gap=lo<0||hi>=1440?80:54;
  const step=[15,30,60,120,180,240,360,720,1440].find(n=>n*w/(hi-lo)>=gap)||1440;
  const ticks=[lo];for(let n=Math.ceil(lo/step)*step;n<hi;n+=step)if(x(n)>gap&&w-x(n)>gap)ticks.push(n);
  if(w>gap*1.55)ticks.push(hi);
  for(const n of ticks){
   ctx.textAlign=n===lo?'left':n===hi?'right':'center';
   ctx.fillText(n===1440&&lo===0&&hhmm(n)==='+1d 00:00'?'24:00':hhmm(n),n===lo?4:n===hi?w-4:x(n),h-4);
   if(n!==hi&&n!==lo){ctx.globalAlpha=.14;ctx.fillRect(Math.round(x(n)),0,1,floor);ctx.globalAlpha=1}
  }
  c.dataset.peak=String(peak);
  const badge=document.getElementById('pv-peak'),label=I18n.t('并行峰值')+' '+peak;
  if(badge.textContent!==label)badge.textContent=label
 }
 function pan(delta){manual(zoomMin+delta,zoomMax+delta)}
 function bind(){
  const mode=document.getElementById('pv-mode');if(!mode)return;mode.value=drag?.moved?'manual':current.timeMode;
  document.getElementById('pv-now').classList.toggle('pv-following',relative()&&!drag?.moved);
  mode.onchange=()=>set({timeMode:mode.value});
  document.getElementById('pv-settings').onclick=()=>settings();
  document.getElementById('pv-prev').onclick=()=>pan(-60);
  document.getElementById('pv-next').onclick=()=>pan(60);
  document.getElementById('pv-now').onclick=resume;
  const track=document.getElementById('pv-track'),search=document.getElementById('pv-search');
  document.getElementById('pv-horizon').onchange=e=>e.target.value==='custom'?settings():preset(e.target.value);
  if(search){search.value=boardSearch;search.onchange=()=>{boardSearch=search.value;page=0;chart()}}
  track.ondblclick=()=>set({timeMode:'auto'});
  track.onkeydown=e=>{
   if(e.key!=='ArrowLeft'&&e.key!=='ArrowRight'&&e.key!=='Home')return;
   e.preventDefault();if(e.key==='Home')set({timeMode:'auto'});else pan((e.key==='ArrowLeft'?-1:1)*(e.shiftKey?5:60));
   document.getElementById('pv-track')?.focus({preventScroll:true})
  };
  track.onmousemove=e=>{
   if(rangeDrag)return;
   const r=track.getBoundingClientRect(),n=+track.dataset.lo+(e.clientX-r.left)/r.width*(track.dataset.hi-track.dataset.lo);
   track.title=[hhmm(n)+' · '+countAt(n)+' '+I18n.t('并行测试'),...(current.showRisk?state.plan.tasks.filter(t=>t.risk&&timed(t)&&t.start<=n&&end(t)>n).map(t=>I18n.t(t.risk.scope==='all'?'全局干涉':'局部干涉')+' · '+t.name+' · '+t.risk.reason):[])].join('\n')
  };
  for(const el of [track,document.querySelector('#chart .axis .lane')])if(el)el.addEventListener('pointerdown',e=>{
   if(e.button!==0||!e.isPrimary||e.target.closest('button,select,input'))return;
   e.preventDefault();
   const r=el.getBoundingClientRect(),domain=[+track.dataset.lo,+track.dataset.hi];
   const edge=e.target.dataset.edge||(el!==track?'axis':e.target.closest('#pv-selection')?'pan':'select');
   const span=el===track?domain[1]-domain[0]:zoomMax-zoomMin;
   rangeDrag={id:e.pointerId,x:e.clientX,width:r.width,lo:zoomMin,hi:zoomMax,domain,edge,span,anchor:domain[0]+Math.round((e.clientX-r.left)*span/r.width)};
   document.body.classList.add('pv-grabbing')
  });
  const axis=document.querySelector('#chart .axis');
  if(axis)for(const side of ['name','ops']){
   const h=document.createElement('span'),left=side==='name',dir=left?1:-1;
   const width=()=>parseFloat(getComputedStyle(axis).getPropertyValue('--'+side));
   h.className='pv-col-resize';h.dataset.side=side;h.tabIndex=0;
   h.setAttribute('role','separator');h.setAttribute('aria-orientation','vertical');
   h.setAttribute('aria-label',I18n.t(left?'左侧列宽':'右侧列宽'));
   h.setAttribute('aria-valuenow',Math.round(width()));h.setAttribute('aria-valuemin',left?140:board?104:145);
   h.setAttribute('aria-valuemax',left?1000:650);
   h.title=I18n.t('拖动调整列宽，双击恢复自动');axis.append(h);
   h.onpointerdown=e=>{
    if(e.button!==0||!e.isPrimary||drag||rangeDrag)return;
    e.stopPropagation();e.preventDefault();
    resizeDrag={side,id:e.pointerId,x:e.clientX,base:width(),dir,scale:axis.getBoundingClientRect().width/axis.offsetWidth};
    document.body.dataset.resizing=side
   };
   h.ondblclick=()=>set({[side]:null});
   h.onkeydown=e=>{
    if(!['ArrowLeft','ArrowRight','Home'].includes(e.key))return;
    e.preventDefault();e.stopPropagation();
    set({[side]:e.key==='Home'?null:columnWidth(side,width()+dir*(e.key==='ArrowLeft'?-1:1)*(e.shiftKey?1:10))});
    document.querySelector('.pv-col-resize[data-side="'+side+'"]')?.focus({preventScroll:true})
   }
  }
  draw()
 }
 function columnWidth(side,value){
  const left=side==='name',total=Math.max(510,$('chart').clientWidth);
  const opposite=parseFloat($('chart').style.getPropertyValue(left?'--ops':'--name'));
  return Math.round(Math.max(left?140:board?104:145,Math.min(left?1000:650,total*(left ? .50 : .35),total-opposite-102,value)))
 }
 document.addEventListener('pointermove',e=>{
  if(resizeDrag){
   const d=resizeDrag;if(e.pointerId!==d.id||Math.abs(e.clientX-d.x)<2&&!d.captured)return;
   if(!d.captured){$('chart').setPointerCapture(d.id);d.captured=true}
   const value=columnWidth(d.side,d.base+(e.clientX-d.x)*d.dir/d.scale);
   if(current[d.side]!==value){current[d.side]=value;chart()}
   return
  }
  const d=rangeDrag;if(!d||d.id!==e.pointerId)return;
  const m=Math.round((e.clientX-d.x)/d.width*d.span);
  if(m===d.last||(!m&&d.last===undefined))return;
  if(d.last===undefined)document.getElementById('chart').setPointerCapture(e.pointerId);
  d.last=m;
  if(d.edge==='select')manual(Math.min(d.anchor,d.anchor+m),Math.max(d.anchor,d.anchor+m),d.domain,true);
  else if(d.edge==='start')manual(Math.max(d.domain[0],Math.min(d.lo+m,d.hi-30)),d.hi,d.domain,true);
  else if(d.edge==='end')manual(d.lo,Math.min(d.domain[1],Math.max(d.hi+m,d.lo+30)),d.domain,true);
  else{const shift=d.edge==='axis'?-m:m;manual(d.lo+shift,d.hi+shift)}
 });
 function release(e){
  if(rangeDrag&&e.pointerId!=null&&e.pointerId!==rangeDrag.id)return;
  if(resizeDrag){
   if(e.pointerId!=null&&e.pointerId!==resizeDrag.id)return;
   if(resizeDrag.captured)save();
   delete document.body.dataset.resizing
  }
  const d=rangeDrag;
  if(e.type==='pointerup'&&d?.edge==='select'&&d.last===undefined){
   const half=(d.hi-d.lo)/2;manual(d.anchor-half,d.anchor+half)
  }
  rangeDrag=resizeDrag=null;document.body.classList.remove('pv-grabbing')
 }
 for(const event of ['pointerup','pointercancel','blur'])window.addEventListener(event,release);
 function clockSettings(hall=board,view=current){
  const hours=(key,label,max=24)=>'<label><span>'+label+'</span><input data-clock="'+key+'" type="number" min="0" max="'+max+'" step="any"></label>';
  const check=(key,label)=>'<label><input type="checkbox" data-clock="'+key+'"><span>'+label+'</span></label>';
  return '<fieldset class="pv-clock"><legend>时间轴与跟随</legend>'+
   '<label>快捷预设<select id="pv-preset">'+presetOptions(view)+'</select></label>'+
   '<label>时间模式<select data-clock="timeMode">'+modes(view)+'</select></label>'+
   '<strong>负载总览</strong>'+hours('beforeMinutes','之前（小时）')+hours('afterMinutes','之后（小时）')+
   '<strong>图表显示范围</strong>'+check('linked','保持当前时间位置一致')+hours('spanMinutes','显示总时长（小时）',48)+
   hours('pastMinutes','之前（小时）')+hours('future','之后（小时）')+
   check('follow','自动跟随当前时间')+(hall?check('autoResume','暂停后自动恢复跟随')+
   '<label>恢复等待（秒）<input type="number" min="10" max="3600" data-clock="resumeSeconds"></label>':'')+
   (hall?'':'<strong>任务编辑</strong>'+check('autoPad','自动预留编辑空间')+
   '<label>单侧留白（分钟，0 为自动）<input type="number" min="0" max="120" data-clock="padMinutes"></label>'+
   check('edgePan','拖动到边缘时自动滚动'))+
   '<small id="pv-range-preview"></small></fieldset>'
 }
 function presetOptions(view=current){
  return Object.entries({...presets,custom:['自定义']}).map(([k,[n]])=>opt(k,n,matchingPreset(view)===k)).join('')
 }
 function modes(current=PulseView.v){
  return [['relative','跟随中'],['manual','已暂停跟随'],['auto','自适应'],['day','全天']].map(([k,n])=>opt(k,n,current.timeMode===k)).join('')
 }
 function bindClock(box,current=PulseView.v,set=PulseView.set){
  const inputs=[...box.querySelectorAll('[data-clock]')],pick=box.querySelector('#pv-preset');
  function sync(skip){
   pick.value=matchingPreset(current);
   for(const el of inputs){
    const k=el.dataset.clock;
    el.disabled=(['pastMinutes','future'].includes(k)&&current.linked)||(k==='spanMinutes'&&!current.linked)||(k==='padMinutes'&&!current.autoPad)||(k==='resumeSeconds'&&!current.autoResume);
    if(el===skip)continue;
    if(el.type==='checkbox')el.checked=k==='follow'?current.timeMode==='relative':current[k];
    else if(k==='timeMode'||k==='padMinutes'||k==='resumeSeconds')el.value=current[k];
    else el.value=+((k==='future'?current.spanMinutes-current.pastMinutes:current[k])/60).toFixed(3)
   }
   const x=current.pastMinutes,y=current.spanMinutes-x;
   box.querySelector('#pv-range-preview').textContent=I18n.t('视窗')+'  −'+x+' min  /  +'+y+' min  ·  '+(100*current.spanMinutes/(current.beforeMinutes+current.afterMinutes)).toFixed(1)+'%'
  }
  pick.onchange=()=>{preset(pick.value,set);sync()};
  for(const el of inputs){
   el.oninput=()=>{
    if(!el.checkValidity()||el.value==='')return;
    const k=el.dataset.clock,m=Math.round(+el.value*60);
    if(k==='timeMode')set({timeMode:el.value});
    else if(k==='follow')set({timeMode:el.checked?'relative':'manual'});
    else if(k==='padMinutes'||k==='resumeSeconds')set({[k]:+el.value});
    else if(el.type==='checkbox')set({[k]:el.checked});
    else if(k==='future'||k==='pastMinutes'){
     const pastMinutes=k==='future'?current.pastMinutes:m;
     const future=k==='future'?m:current.spanMinutes-current.pastMinutes;
     set({pastMinutes,spanMinutes:pastMinutes+future,beforeMinutes:Math.max(current.beforeMinutes,pastMinutes),afterMinutes:Math.max(current.afterMinutes,future),timeMode:'relative'})
    }else set({[k]:m,timeMode:'relative'});
    sync(el.type==='number'?el:null)
   };
   el.onchange=()=>sync()
  }
  sync()
 }
 const sizeControls=[['name','左侧列宽',140,1000,300],['ops','右侧列宽',145,650,178],['row','任务行高',32,170,48],['rail','导航栏宽度',140,650,220],['inspector','侧边栏宽度',260,1000,390],['uiScale','整体界面',70,150,100],['font','任务文字',70,160,100],['controls','控件',70,160,100],['titleScale','标题栏',70,160,100],['headerScale','时钟和顶栏',70,160,100],['metricScale','统计',70,160,100],['toolbarScale','操作栏',70,160,100],['timeScale','时间导航',70,160,100],['axisScale','时间轴',70,160,100],['statusScale','状态栏',70,160,100],['sidebarScale','导航栏',70,160,100],['tabScale','右侧标签栏',70,160,100]];
 // The settings window runs as Control. Never apply its local view to the lobby.
 async function hall(root){
  root.classList.add('ait-settings','pv-hall');
  const url='/api/viewprefs?role=board',channelName='pulse-display-board';
  let base;
  try{base={...defaults,...await api(url)}}catch(e){root.textContent=e.message;return}
  if(!root.isConnected)return;
  normalize(base);
  let draft={...base},section='display',saving=false;
  const controls={
   display:'展示与轮播',timeline:'时间范围',size:'界面尺寸',order:'排序与标记'
  };
  const delta=()=>Object.fromEntries(Object.entries(draft).filter(([k,v])=>JSON.stringify(v)!==JSON.stringify(base[k])));
  function edit(patch){
   if(patch.timeMode==='manual'&&!Number.isFinite(patch.start)){
    const at=Math.ceil(minute());
    const [lo,hi]=draft.timeMode==='relative'&&at>=0&&at<=1440?[at-draft.beforeMinutes,at+draft.afterMinutes]:[0,1440];
    const [a,b]=draft.timeMode==='relative'&&at>=0&&at<=1440?[at-draft.pastMinutes,at-draft.pastMinutes+draft.spanMinutes]:
     draft.timeMode==='day'?[lo,hi]:planBounds();
    Object.assign(patch,{start:a,end:b,frozenLo:Math.min(a,lo),frozenHi:Math.max(b,hi)})
   }
   Object.assign(draft,patch);normalize(draft);status()
  }
  function status(message){
   const changed=Object.keys(delta()).length>0;
   markDirty(changed);
   root.querySelector('#hall-save').disabled=saving||!changed;
   root.querySelector('#hall-status').textContent=message||(changed?'尚未应用':'')
  }
  const select=(k,name,values)=>'<label>'+name+'<select data-hall="'+k+'">'+values.map(([v,n])=>opt(v,n,draft[k]===v)).join('')+'</select></label>';
  const check=(k,name)=>'<label class="ait-settings-check check"><input type="checkbox" data-hall="'+k+'" '+(draft[k]?'checked':'')+'><span>'+name+'</span></label>';
  const block=(name,html)=>'<section class="ait-settings-block ait-settings-stack"><h3>'+name+'</h3><div class="ait-settings-grid">'+html+'</div></section>';
  const ranges=()=>sizeControls.map(row=>row[0]==='ops'?['ops','右侧列宽',104,650,boardOps(draft)]:row).filter(([k])=>!['rail','inspector','sidebarScale','tabScale','toolbarScale'].includes(k)).map(([k,n,min,max,d])=>
   '<label><span>'+n+' <output>'+ (draft[k]??d)+'</output></span><input type="range" min="'+min+'" max="'+max+'" data-hall="'+k+'" value="'+(draft[k]??d)+'"></label>').join('');
  function renderHall(){
   const tabs=Object.entries(controls).map(([key,label])=>'<button type="button" data-hall-tab="'+key+'" aria-pressed="'+(key===section)+'">'+label+'</button>').join('');
   let body='';
   if(section==='display'){
    body=block('看板内容',select('layout','视图',[['task','任务甘特图'],['group','合并共享时段'],['team','分系统泳道']])+
     select('language','语言',[['system','跟随系统'],['zh-CN','简体中文'],['en','English']])+check('showPlace','显示地点')+check('dense','紧凑行高'))+
     block('分页轮播',check('rotate','自动轮播')+'<label>轮播间隔（5 至 120 秒）<input type="number" data-hall="period" min="5" max="120" required value="'+draft.period+'"></label>'+
     '<p class="ait-settings-wide">运行在前时，进行中任务在各页置顶。若进行中任务已占满一页，则按顺序翻页。</p>')
   }else if(section==='timeline'){
    body=clockSettings(true,draft)
   }else if(section==='size'){
    body=block('尺寸与比例',ranges())
   }else{
    body=block('标记与动效',check('showRisk','干涉警示')+check('riskWaves','干涉扩散')+check('motion','动态高亮')+check('usePins','任务置顶'))+
     block('显示顺序',select('sort','排序',[['source','导入序号'],['running','运行在前'],['time','时间顺序'],['manual','手动排序'],['custom','自定义状态优先']])+
      '<label>状态优先级<select id="hall-order" size="6">'+draft.priority.map((n,i)=>opt(n,labels[n],i===0)).join('')+'</select><span class="ait-settings-actions"><button data-shift="-1">上移</button><button data-shift="1">下移</button></span></label>')
   }
   root.innerHTML='<div class="ait-settings-stack"><div class="pv-settings-top"><div><h2>大厅展示</h2><p>仅调整本机内置大厅，独立看板在各自终端设置。</p></div>'+
    '<div class="ait-settings-actions"><span id="hall-status" role="status"></span><button id="hall-save" class="main">应用到大厅</button></div></div>'+
    '<div class="ait-settings-actions pv-subtabs">'+tabs+'</div><div id="hall-content" class="ait-settings-stack">'+body+'</div></div>';
   if(section==='timeline')bindClock(root,draft,edit);
   const valid=()=>{const bad=root.querySelector('input:invalid');if(bad){bad.reportValidity();return false}return true};
   for(const b of root.querySelectorAll('[data-hall-tab]'))b.onclick=()=>{if(valid()){section=b.dataset.hallTab;renderHall();root.closest('article').scrollTop=0}};
   for(const el of root.querySelectorAll('[data-hall]')){
    el.oninput=()=>{
     if(!el.checkValidity())return;
     const k=el.dataset.hall,val=el.type==='checkbox'?el.checked:['range','number'].includes(el.type)?+el.value:el.value;
     if(el.type==='range')el.parentNode.querySelector('output').value=val;
     edit({[k]:val});
     if(k==='rotate')root.querySelector('[data-hall=period]').disabled=!val
    }
   }
   if(section==='display')root.querySelector('[data-hall=period]').disabled=!draft.rotate;
   for(const btn of root.querySelectorAll('[data-shift]'))btn.onclick=()=>{
    const sel=$('hall-order'),idx=sel.selectedIndex,dest=idx+Number(btn.dataset.shift),v=[...draft.priority];
    if(idx<0||dest<0||dest>=v.length)return;
    [v[idx],v[dest]]=[v[dest],v[idx]];edit({priority:v,sort:'custom'});renderHall();$('hall-order').selectedIndex=dest
   };
   $('hall-save').onclick=async()=>{
    if(saving||!valid())return;
    saving=true;status();root.inert=true;
    try{
     const result=await api(url,delta());
     const ch=new BroadcastChannel(channelName);ch.postMessage(result);ch.close();
     if(!root.isConnected)return;
     base={...defaults,...result};normalize(base);draft={...base};renderHall();status('已保存显示设置')
    }catch(e){if(root.isConnected)status(e.message)}
    finally{saving=false;root.inert=false;if(root.isConnected)root.querySelector('#hall-save').disabled=!Object.keys(delta()).length}
   };
   status()
  }
  renderHall()
 }
 async function settings(root){
  await load();
  if(!root&&document.querySelector('dialog[data-kind="display"][open]'))return;
  const sliders=sizeControls.map(row=>board&&row[0]==='ops'?['ops','右侧列宽',104,650,boardOps(current)]:row);
  const views='<div class="pv-display-grid"><label>视图<select data-pv="layout">'+[['task','任务甘特图'],['group','合并共享时段'],['team','分系统泳道']].map(([v,n])=>opt(v,n,current.layout===v)).join('')+'</select></label><label>排序<select data-pv="sort">'+[['source','导入序号'],['running','运行在前'],['time','时间顺序'],['manual','手动排序'],['custom','自定义状态优先']].map(([v,n])=>opt(v,n,current.sort===v)).join('')+'</select></label><label>语言<select id="pv-language"><option value="system">跟随系统</option><option value="zh-CN">简体中文</option><option value="en">English</option></select></label>'+Object.entries({rotate:'自动轮播',dense:'紧凑行高',showRisk:'干涉警示',riskWaves:'干涉扩散',showPlace:'显示地点',motion:'动态高亮',usePins:'任务置顶'}).map(([k,n])=>'<label><input type="checkbox" data-pv="'+k+'" '+(current[k]?'checked':'')+'>'+n+'</label>').join('')+'<label>轮播秒数<input type="number" data-pv="period" min="5" max="120" value="'+current.period+'"></label><label>状态优先级<select id="pv-priority" size="6">'+current.priority.map(n=>opt(n,labels[n])).join('')+'</select><span><button id="pv-up">↑</button> <button id="pv-down">↓</button></span></label></div>';
  const sizes='<div class="pv-display-grid">'+sliders.map(([k,n,min,max,d])=>
   '<label>'+n+' <output>'+ (current[k]??d)+'</output><input type="range" data-pv="'+k+'" min="'+min+'" max="'+max+'" value="'+(current[k]??d)+'"></label>').join('')+'</div>';
  const pages=[['clock','时间轴',clockSettings()],['view','视图与排序',views],['sizes','界面尺寸',sizes]];
  const content='<div class="pulse-pages">'+pages.map(([key,name])=>'<button type="button" data-page="'+key+'">'+name+'</button>').join('')+'</div>'+
   pages.map(([key,,body])=>'<section data-pane="'+key+'">'+body+'</section>').join('');
  const actions='<button id="pv-reset">恢复默认</button><button id="pv-done" class="main">完成</button>';
  const box=root||AIT.dialog({title:'显示设置',kind:'display',className:'pv-display-dialog',content,actions});
  if(root)root.innerHTML=content+'<div class="pv-dialog-actions">'+actions+'</div>';
  function show(key){
   for(const b of box.querySelectorAll('[data-page]'))b.setAttribute('aria-pressed',String(b.dataset.page===key));
   for(const section of box.querySelectorAll('[data-pane]'))section.hidden=section.dataset.pane!==key;
   (box.querySelector('.pulse-pop-body')||box).scrollTop=0
  }
  for(const b of box.querySelectorAll('[data-page]'))b.onclick=()=>show(b.dataset.page);
  show('clock');
  bindClock(box);
  if(board){
   const slot=document.createElement('div');
   box.querySelector('[data-pane="clock"]').prepend(slot);
   window.PulseTime?.zoneControl(slot)
  }
  box.querySelector('#pv-language').value=I18n.preference;
  box.querySelector('#pv-language').onchange=e=>{I18n.set(e.target.value);if(role!=='control')set({language:e.target.value},false)};
  for(const input of box.querySelectorAll('[data-pv]'))input.oninput=()=>{const k=input.dataset.pv,value=input.type==='checkbox'?input.checked:input.type==='number'||input.type==='range'?Number(input.value):input.value;if(!input.checkValidity()||input.value==='')return;if(input.previousElementSibling?.tagName==='OUTPUT')input.previousElementSibling.value=value;set({[k]:value});
  };
  for(const [id,delta] of [['pv-up',-1],['pv-down',1]])box.querySelector('#'+id).onclick=()=>{const s=box.querySelector('#pv-priority'),i=s.selectedIndex,j=i+delta;if(i<0||j<0||j>=current.priority.length)return;const p=[...current.priority];[p[i],p[j]]=[p[j],p[i]];set({priority:p,sort:'custom'});box.querySelector('[data-pv=sort]').value='custom';s.innerHTML=p.map(n=>opt(n,labels[n])).join('');s.selectedIndex=j};
  box.querySelector('#pv-reset').onclick=()=>{set({...defaults});if(!root){box.close();box.remove();settings()}};
  box.querySelector('#pv-done').onclick=()=>{if(!root){box.close();box.remove()}else note('已保存显示设置')};
  if(!root)box.showModal()
 }
 function tick(){
  if(!state||platform.tool||drag||rangeDrag||resizeDrag)return;
  if(board&&current.autoResume&&current.timeMode==='manual'&&Date.now()-pausedAt>=current.resumeSeconds*1000&&minute()>=0&&minute()<1440&&!document.querySelector('dialog[open]')){resume();return}
  const b=bounds(),track=document.getElementById('pv-track');
  if((track&&+track.dataset.hi!==overview()[1])||b[0]!==zoomMin||b[1]!==zoomMax){chart();return}
  // The lane has the same time transform as each bar. Read its width once
  // before changing bar styles, then derive label width without forced layout.
  const lane=document.querySelector('#chart .axis .lane');
  const laneWidth=lane?.clientWidth||parseFloat($('chart').style.getPropertyValue('--time'))||0;
  const tasks=new Map(state.plan.tasks.map(t=>[t.id,t]));
  for(const group of currentGroups)if(group.parent)tasks.set(group.id,group);
  for(const el of document.querySelectorAll('#chart .bar[data-pv-id]')){
   const t=tasks.get(el.dataset.pvId);
   if(!t||!timed(t))continue;
   const diff=extended(t),planned=t.start+t.minutes;
   const handle=el.querySelector('[data-edge=end]');
   if(handle)handle.hidden=planned<zoomMin||planned>zoomMax;
   const begin=el.querySelector('[data-edge=start]');
   if(begin)begin.hidden=t.start<zoomMin;
   if(!diff&&!el.classList.contains('pv-extended')&&t.status!==1&&!t.parent)continue;
   const width=clip(t);
   const left=pct(Math.max(zoomMin,t.start)),size=width/(zoomMax-zoomMin)*100+'%';
   const plannedWidth=Math.min(100,Math.max(0,(planned-Math.max(zoomMin,t.start))/Math.max(.001,width)*100))+'%';
   if(el.style.left!==left)el.style.left=left;
   if(el.style.width!==size)el.style.width=size;
   if(el.style.getPropertyValue('--pv-planned')!==plannedWidth)el.style.setProperty('--pv-planned',plannedWidth);
   el.classList.toggle('pv-extended',diff);
   const caption=el.querySelector('b');
   if(caption&&!el.closest('.teamrow')){
    const px=Math.max(5,laneWidth*width/(zoomMax-zoomMin));
    const shown=displayTime(t),label=px>(shown.length>11?148:board?145:111)?shown:px>55?displayMinutes(t)+'m':'';
    if(caption.textContent!==label)caption.textContent=label;
    const hint=el.nextElementSibling;
    if(hint?.classList.contains('barTime')){
     hint.hidden=px>55||end(t)>zoomMin+.8*(zoomMax-zoomMin);
     hint.style.left='calc('+pct(end(t))+' + 8px)';
     const text=displayMinutes(t)+' '+I18n.t('分');if(hint.textContent!==text)hint.textContent=text
    }
   }
   if(diff&&!t.parent){
    const title=demoClock()?I18n.translate(tooltip(t)):tooltip(t);
    const label=I18n.sampleLabel(t.name)+' '+displayTime(t);
    if(el.hasAttribute('aria-label')&&el.getAttribute('aria-label')!==label)el.setAttribute('aria-label',label);
    if(el.title!==title)el.title=title
   }
  }
  for(const el of document.querySelectorAll('[data-pv-stamp]')){
   const t=tasks.get(el.dataset.pvStamp);if(!t||!timed(t))continue;
   const text=displayTime(t);
   if(el.textContent!==text)el.textContent=text;
   el.classList.toggle('pv-cross-day',text.includes('d '));
   el.classList.toggle('pv-overtime',extended(t))
  }
  draw()
 }
 return {get v(){return current},compact,load,apply,set,sorted,move,bounds,afterEdit,widths,demoClock,minute,end,duration,extended,displayTime,displayMinutes,clip,header,navHeight,overview,bind,riskHTML,riskLegend,waves,tooltip,effect,seqLabel,settings,hall,filter,tick,hhmm,planHH}
})();
