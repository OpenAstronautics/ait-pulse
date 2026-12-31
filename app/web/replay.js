'use strict';
/* Isolated, read-only history. Nothing here writes to the live state. */
window.PulseReplay=(()=>{
 const mounted=new WeakMap(),labels={
  zh:{title:'测试回访',back:'返回档案',readonly:'只读档案',final:'最终快照',noEvents:'此档案没有逐步操作记录。',tasks:'任务甘特图',teams:'分系统泳道',table:'任务表',previous:'上一步',next:'下一步',play:'播放',pause:'暂停',speed:'速度',step:'操作',of:'共',unknown:'未记录',planned:'计划',actual:'实际',status:'状态',sequence:'程序序列',risk:'干涉',warning:'警告',notes:'备注',removed:'已移出任务',unplanned:'待排时',all:'全部分系统',noTasks:'此时没有任务',source:'来源',clock:'时区',phase:'场次',started:'开始',ended:'结束',reason:'结束说明',day:'计划日',teamsLabel:'参加单位',revision:'修订',duration:'分钟',at:'发生时间',actor:'操作者',action:'操作',noTeam:'未指定分系统',noBar:'未安排时段',loading:'正在读取历史帧…',loadFailed:'历史帧读取失败。'},
  en:{title:'Test review',back:'Back to archives',readonly:'Read-only archive',final:'Final snapshot',noEvents:'This archive has no step-by-step operation history.',tasks:'Task Gantt',teams:'Subsystem lanes',table:'Task table',previous:'Previous',next:'Next',play:'Play',pause:'Pause',speed:'Speed',step:'Event',of:'of',unknown:'Not recorded',planned:'Planned',actual:'Actual',status:'Status',sequence:'Program sequence',risk:'Interference',warning:'Warning',notes:'Notes',removed:'Removed tasks',unplanned:'Unscheduled',all:'All subsystems',noTasks:'No tasks at this point',source:'Origin',clock:'Time zone',phase:'Session',started:'Started',ended:'Ended',reason:'Closing note',day:'Plan day',teamsLabel:'Teams',revision:'Revision',duration:'minutes',at:'At',actor:'Operator',action:'Action',noTeam:'Unassigned',noBar:'No scheduled slot',loading:'Loading history frame…',loadFailed:'Unable to load the history frame.'}
 };
 const status={zh:['未开始','进行中','部分完成','受阻','已完成','未安排','延后'],en:['Not started','In progress','Partially done','Blocked','Completed','Unscheduled','Deferred']};
 const sequence={idle:['未运行','Idle'],running:['程序运行中','Running'],paused:['程序暂停','Paused'],finished:['程序已完成，待确认','Finished, awaiting confirmation'],aborted:['程序中止','Aborted'],unknown:['状态未知','Unknown'],unplanned:['未安排','Unscheduled'],deferred:['延后','Deferred']};
 const phase={idle:['待开始','Idle'],draft:['草稿','Draft'],running:['进行中','Running'],paused:['已暂停','Paused'],ended:['已结束','Ended'],aborted:['异常终止','Aborted']};
 const E=(tag,cls='',text)=>{const node=document.createElement(tag);if(cls)node.className=cls;if(text!==undefined)node.textContent=String(text);return node};
 const append=(parent,...children)=>{parent.append(...children);return parent};
 const value=x=>x===null||x===undefined||x===''?'—':String(x);
 const finite=x=>typeof x==='number'&&Number.isFinite(x)?x:null;
 function locale(result){const requested=result?.language||(typeof I18n!=='undefined'?I18n.language:'')||document.documentElement.lang||'zh';return /^en\b/i.test(requested==='system'?(navigator.language||'zh'):requested)?'en':'zh'}
 function dateOf(stamp){if(!stamp)return null;if(typeof stamp==='number'&&Number.isFinite(stamp))return new Date(stamp);if(typeof stamp!=='string')return null;const text=stamp.includes('T')?stamp:stamp.replace(' ','T');const old=/^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(text)&&!/(?:Z|[+-]\d\d:\d\d)$/i.test(text);const date=new Date(old?text+'+08:00':text);return Number.isNaN(date.getTime())?null:date}
 function dateText(stamp,lang,zone){const date=dateOf(stamp);if(!date)return '—';try{return new Intl.DateTimeFormat(lang==='en'?'en-US':'zh-CN',{timeZone:zone||'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}).format(date)}catch{return date.toISOString()}}
 function time(day,minute){const n=finite(minute);if(!/^\d{4}-\d\d-\d\d$/.test(day||'')||n===null)return '—';const base=Date.parse(day+'T00:00:00+08:00');if(!Number.isFinite(base))return '—';const date=new Date(base+n*60000+8*3600000),start=new Date(base+8*3600000);const offset=Math.round((Date.UTC(date.getUTCFullYear(),date.getUTCMonth(),date.getUTCDate())-Date.UTC(start.getUTCFullYear(),start.getUTCMonth(),start.getUTCDate()))/86400000);return String(date.getUTCHours()).padStart(2,'0')+':'+String(date.getUTCMinutes()).padStart(2,'0')+(offset?' '+(offset>0?'+':'')+offset+'d':'')}
 function teams(task,lang){const raw=Array.isArray(task.teams)?task.teams:typeof task.team==='string'?task.team.split(/[、,，;；/]+/):[];return raw.map(x=>String(x).trim()).filter(Boolean).length?raw.map(x=>String(x).trim()).filter(Boolean):[labels[lang].noTeam]}
 function rows(snapshot){return [...(Array.isArray(snapshot?.plan?.tasks)?snapshot.plan.tasks:[]),...(Array.isArray(snapshot?.removed)?snapshot.removed.map(x=>({...x.task,__removed:x.kind||'removed'})).filter(x=>x.id||x.name):[])]}
 const pct=x=>Math.max(0,Math.min(100,x)).toFixed(3)+'%';
 const taskLabel=x=>(x.source!=null?'#'+x.source+' ':'')+value(x.name);
 function shell(owner){
  const t=labels[owner.lang],root=E('div','pulse-replay');root.lang=owner.lang;root.dataset.readonly='true';
  const top=E('div','pr-top'),heading=append(E('div','pr-heading'),E('h2','',t.title),E('p','pr-subtitle'));
  top.append(heading);if(typeof owner.options.back==='function'){const back=E('button','pr-back',t.back);back.type='button';back.addEventListener('click',()=>owner.options.back());top.append(back)}
  const meta=E('div','pr-meta'),controls=E('div','pr-controls'),prev=E('button','pr-prev',t.previous),play=E('button','pr-play',t.play),next=E('button','pr-next',t.next),slider=E('input','pr-slider'),step=E('span','pr-step'),speedLabel=E('label','pr-speed',t.speed+' '),speed=E('select');
  for(const button of [prev,play,next])button.type='button';slider.type='range';slider.min='0';slider.max=String(Math.max(0,owner.frames.length-1));slider.value=String(owner.index);slider.setAttribute('aria-label',t.step);
  for(const x of [1,2,4]){const option=E('option','',x+'×');option.value=String(x);speed.append(option)}speedLabel.append(speed);append(controls,prev,play,next,slider,step,speedLabel);
  const modes=E('div','pr-modes');modes.setAttribute('role','tablist');for(const [mode,label] of [['tasks',t.tasks],['teams',t.teams],['table',t.table]]){const button=E('button','pr-mode',label);button.type='button';button.dataset.mode=mode;button.setAttribute('role','tab');button.addEventListener('click',()=>{owner.mode=mode;render(owner)});modes.append(button)}
  const notice=E('p','pr-notice'),content=E('div','pr-content');content.setAttribute('role','tabpanel');content.setAttribute('aria-live','polite');append(root,top,meta,controls,modes,notice,content);
  prev.addEventListener('click',()=>{stop(owner);move(owner,owner.index-1)});next.addEventListener('click',()=>{stop(owner);move(owner,owner.index+1)});slider.addEventListener('input',()=>{const requested=Number(slider.value);stop(owner);move(owner,requested)});
  play.addEventListener('click',()=>{if(owner.playing)stop(owner);else{owner.playing=true;advance(owner)}});
  speed.addEventListener('change',()=>{owner.speed=Number(speed.value)||1;if(owner.playing){clearTimeout(owner.timer);owner.timer=0;advance(owner)}});
  owner.ui={root,subtitle:heading.lastChild,meta,controls,prev,play,next,slider,step,speed,modes,notice,content};return root
 }
 function control(owner){
  const {prev,play,next,slider,step,speed,modes}=owner.ui,t=labels[owner.lang];slider.max=String(Math.max(0,owner.frames.length-1));slider.value=String(owner.index);slider.disabled=owner.frames.length<2;prev.disabled=owner.index===0;next.disabled=owner.index>=owner.frames.length-1;play.disabled=owner.frames.length<2;play.textContent=owner.playing?t.pause:t.play;speed.value=String(owner.speed);step.textContent=owner.frames.length>1?t.step+' '+(owner.index+1)+' '+t.of+' '+owner.frames.length:t.final;
  for(const button of modes.querySelectorAll('[data-mode]'))button.setAttribute('aria-selected',button.dataset.mode===owner.mode?'true':'false')
 }
 async function snapshotAt(owner,index){
  const frame=owner.frames[index];if(frame.snapshot?.plan)return frame.snapshot;
  if(typeof owner.result.loadFrame==='function'){const loaded=await owner.result.loadFrame(index);const snapshot=loaded?.snapshot?.plan?loaded.snapshot:loaded;if(snapshot?.plan){frame.snapshot=snapshot;return snapshot}}
  if(owner.frames.length===1)return owner.result.snapshot;
  throw Error('Missing historical snapshot')
 }
 async function move(owner,index){
  if(owner.closed)return;index=Math.min(owner.frames.length-1,Math.max(0,Math.trunc(index)));const token=++owner.token;owner.index=index;owner.snapshot=null;owner.ui.notice.textContent=labels[owner.lang].loading;owner.ui.content.replaceChildren();control(owner);
  try{const snapshot=await snapshotAt(owner,index);if(owner.closed||token!==owner.token)return;owner.snapshot=snapshot;owner.ui.notice.textContent='';render(owner)}
  catch{if(owner.closed||token!==owner.token)return;owner.ui.notice.textContent=labels[owner.lang].loadFailed;stop(owner)}
 }
 function stop(owner){if(owner.timer)clearTimeout(owner.timer);owner.timer=0;owner.playing=false;control(owner)}
 function advance(owner){
  if(owner.closed||owner.index>=owner.frames.length-1){stop(owner);return}
  const a=dateOf(owner.frames[owner.index]?.at),b=dateOf(owner.frames[owner.index+1]?.at),gap=a&&b?Math.max(0,b-a):1000;
  owner.timer=setTimeout(async()=>{owner.timer=0;await move(owner,owner.index+1);if(owner.playing&&!owner.closed&&owner.snapshot)advance(owner)},Math.max(180,Math.min(3600,gap/owner.speed)));control(owner)
 }
 function render(owner){
  if(owner.closed||!owner.snapshot)return;const t=labels[owner.lang],s=owner.snapshot,p=s.plan||{},life=s.lifecycle||{},frame=owner.frames[owner.index],zone=owner.result.timeZone||owner.result.zoneName||window.PulseTime?.zoneName||'Asia/Shanghai';
  const {subtitle,meta,notice,content}=owner.ui;control(owner);subtitle.textContent=[p.day,p.model,p.place].filter(Boolean).join(' · ')||t.unknown;meta.replaceChildren();content.replaceChildren();notice.textContent='';
  const metaRows=[[owner.lang==='en'?'Access':'访问方式',t.readonly],[t.day,(p.day||'—')+' · UTC+08:00'],[t.revision,'R'+value(frame.rev??s.rev)],[t.phase,phase[life.phase]?.[owner.lang==='en'?1:0]||t.unknown],[t.started,dateText(life.startedAt,owner.lang,zone)],[t.ended,dateText(life.endedAt,owner.lang,zone)],[t.reason,life.reason||'—'],[t.clock,zone]];
  for(const [label,val] of metaRows)meta.append(append(E('div','pr-meta-item'),E('small','',label),E('strong','',val)));
  if(owner.frames.length<2)notice.textContent=t.noEvents;else{const detail=append(E('div','pr-event'),E('strong','',t.step+' '+(owner.index+1)+' '+t.of+' '+owner.frames.length));for(const [label,val] of [[t.at,dateText(frame.at,owner.lang,zone)],[t.actor,frame.actor],[t.action,frame.action]])detail.append(E('span','',label+' · '+value(val)));content.append(detail)}
  const tasks=rows(s);if(!tasks.length){content.append(E('p','pr-empty',t.noTasks));return}content.append(owner.mode==='table'?table(tasks,p.day,owner.lang,zone):chart(tasks,p.day,owner.lang,owner.mode))
 }
 function table(tasks,day,lang,zone){
  const t=labels[lang],wrap=E('div','pr-table-wrap'),grid=E('table','pr-table'),head=E('thead'),titles=E('tr');
  for(const name of ['#',lang==='en'?'Task':'任务',t.status,t.planned,t.actual,t.teamsLabel,t.sequence,t.risk,t.warning,t.notes,t.source])titles.append(E('th','',name));head.append(titles);grid.append(head);
  const body=E('tbody');for(const task of tasks){const row=E('tr');if(task.__removed)row.classList.add('pr-removed');
   const planned=finite(task.start)===null?t.unplanned:time(day,task.start)+'–'+time(day,task.start+Number(task.minutes||0));
   const actual=[dateText(task.actual,lang,zone),dateText(task.done||task.observedEnd,lang,zone)].filter(x=>x!=='—').join('–')||'—';
   const seq=sequence[task.sequenceState]?.[lang==='en'?1:0]||value(task.sequenceState);
   const risk=task.risk?(task.risk.scope==='all'?t.all:value((task.risk.teams||[]).join('、')))+' · '+value(task.risk.reason):'—';
   for(const cell of [task.source??'—',task.name||'—',status[lang][task.status]||'—',planned,actual,teams(task,lang).join('、'),seq,risk,task.warning||'—',task.note||'—',task.__removed||'—'])row.append(E('td','',cell));body.append(row)
  }grid.append(body);wrap.append(grid);return wrap
 }
 function chart(tasks,day,lang,mode){
  const t=labels[lang],timed=tasks.filter(x=>finite(x.start)!==null&&finite(x.minutes)>0),latest=Math.max(1440,...timed.map(x=>x.start+x.minutes)),span=Math.max(1440,Math.min(2880,Math.ceil(latest/60)*60));
  const board=E('div','pr-chart'),header=append(E('div','pr-chart-head'),E('strong','',mode==='teams'?t.teams:t.tasks),E('span','','00:00 – '+time(day,span)+' · UTC+08:00'));board.append(header);
  const axis=E('div','pr-chart-axis');for(let n=0;n<=span;n+=Math.max(60,Math.ceil(span/8/60)*60)){const mark=E('span','',time(day,n));mark.style.left=pct(n/span*100);axis.append(mark)}board.append(axis);
  const groups=mode==='teams'?teamRows(tasks,lang):tasks.map(task=>({label:taskLabel(task),task}));
  for(const group of groups){const row=E('div','pr-chart-row'),label=E('div','pr-chart-label',group.label),lane=E('div','pr-chart-lane');label.title=group.label;if(group.task?.__removed)label.classList.add('pr-removed');
   for(const task of group.task?[group.task]:group.tasks){
    if(finite(task.start)===null||!(finite(task.minutes)>0))continue;
    const a=Math.max(0,Math.min(span,task.start)),b=Math.max(a,Math.min(span,task.start+task.minutes)),bar=E('div','pr-chart-bar',task.name||'—');bar.dataset.status=String(task.status);bar.style.left=pct(a/span*100);bar.style.width=pct(Math.max((b-a)/span*100,.65));bar.title=taskLabel(task)+' · '+time(day,task.start)+'–'+time(day,task.start+task.minutes)+' · '+(status[lang][task.status]||'')+' · '+t.actual+' '+dateText(task.actual,lang,'Asia/Shanghai')+'–'+dateText(task.done||task.observedEnd,lang,'Asia/Shanghai');if(task.__removed)bar.classList.add('pr-removed');lane.append(bar);
    if(task.risk&&(mode==='tasks'||task.risk.scope==='all'||task.risk.teams?.includes(group.team))){const shadow=E('div','pr-chart-risk');shadow.style.left=pct(a/span*100);shadow.style.width=pct((b-a)/span*100);shadow.title=t.risk+' · '+taskLabel(task)+' · '+value(task.risk.reason);lane.append(shadow)}
   }
   if(group.task){label.append(E('small','pr-chart-note',(status[lang][group.task.status]||'—')+' · '+(finite(group.task.start)===null?t.noBar:time(day,group.task.start)+'–'+time(day,group.task.start+Number(group.task.minutes||0)))));label.title+=' · '+[group.task.warning,group.task.note].filter(Boolean).join(' · ')}
   append(row,label,lane);board.append(row)
  }return board
 }
 function teamRows(tasks,lang){const groups=new Map();for(const task of tasks)for(const team of teams(task,lang)){if(!groups.has(team))groups.set(team,[]);groups.get(team).push(task)}return [...groups].sort((a,b)=>a[0].localeCompare(b[0])).map(([team,list])=>({label:team,team,tasks:list}))}
 function mount(container,result,options={}){
  if(!(container instanceof Element))throw new TypeError('A container is required');
  if(!result||result.readonly!==true||!result.snapshot?.plan)throw new TypeError('A verified read-only snapshot is required');
  unmount(container);
  const frames=Array.isArray(result.frames)?result.frames.filter(x=>x&&typeof x==='object').map(x=>({...x})):[];if(!frames.length)frames.push({at:result.snapshot.updated,rev:result.snapshot.rev,action:'',snapshot:result.snapshot});
  const owner={container,result,options,frames,lang:locale(result),mode:'tasks',index:frames.length-1,speed:1,timer:0,token:0,closed:false,snapshot:null,playing:false};
  container.replaceChildren(shell(owner));mounted.set(container,owner);
  owner.onLocale=()=>{owner.lang=locale(result);container.replaceChildren(shell(owner));void move(owner,owner.index)};window.addEventListener('pulse-locale',owner.onLocale);
  void move(owner,owner.index);return owner
 }
 function unmount(container){const owner=mounted.get(container);if(!owner)return;owner.closed=true;owner.token++;if(owner.timer)clearTimeout(owner.timer);window.removeEventListener('pulse-locale',owner.onLocale);container.replaceChildren();mounted.delete(container)}
 return {mount,unmount,time};
})();
