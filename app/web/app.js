'use strict';
const board=['/board','/standalone','/boardprefs'].includes(location.pathname),token=platform.grant||document.querySelector('meta[name=pulse]').content,$=s=>document.getElementById(s);
const labels=['未开始','进行中','部分完成','受阻','已完成','未安排','延后'];
const key=Math.random().toString(36).slice(2)+Date.now(),pad=n=>String(n).padStart(2,'0');
const esc=x=>String(x??'').replace(/[<>&"']/g,a=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;',"'":'&#39;'}[a]));
const opt=(value,text,chosen=false)=>'<option value="'+esc(value)+'"'+(chosen?' selected':'')+'>'+esc(text)+'</option>';
const hh=n=>n==null?'待排时':PulseView.hhmm(n);
const hms=n=>pad(Math.floor(n/3600)%24)+':'+pad(Math.floor(n/60)%60)+':'+pad(n%60);
const readTime=t=>t?Number(t.split(':')[0])*60+Number(t.split(':')[1]):null;
const beijing=()=>new Date(Date.now()+clockOffset+28800000);
const dated=d=>d.getUTCFullYear()+'-'+pad(d.getUTCMonth()+1)+'-'+pad(d.getUTCDate());
const teams=AIT.teamNames;
const times=t=>t.start==null?(labels[t.status]||'待排时')+(t.minutes?' · '+t.minutes+' 分':''):hh(t.start)+(t.minutes?'–'+hh(t.start+t.minutes):' · 待定时长');
const timed=t=>t.start!=null&&t.minutes>0,protectedItem=t=>!!t.locked;
let state=null,clockOffset=0,lastSeen=0,lastLive=null,writing=false,drag=null,opened=new Set(),page=0,pages=1,holdUntil=0,lastSeq=-1,zoomMin=0,zoomMax=1440,rowList=[],currentGroups=[],pending=null,rendered=-1,noteTimer,action,formRev=-1;
const delay=ms=>new Promise(r=>setTimeout(r,ms));
function note(msg){
 const alert=document.querySelector('dialog.pulse-pop[open] [role=alert]');
 if(alert){alert.textContent=msg;return}
 clearTimeout(noteTimer);$('toast').hidden=false;$('toast').textContent=msg;noteTimer=setTimeout(()=>$('toast').hidden=true,3600)}
function offline(msg){$('offline').hidden=!msg;$('offline').textContent=msg||''}
async function api(path,body,extra={}){
 const headers=board?{'X-Board':'screen','X-Viewer':platform.grant}:{'X-Pulse':token};Object.assign(headers,{'X-Pulse-Protocol':'1.1','X-Pulse-Schema':'1.1'});
 const init={cache:'no-store',headers,...extra};
 if(body!==undefined){init.method='POST';init.body=body instanceof File?body:JSON.stringify(body);headers['Content-Type']=body instanceof File?'application/octet-stream':'application/json'}
 const r=await fetch(path,init),d=await r.json();
 if(!r.ok){const e=Error(d.error||'请求未成功');e.code=r.status;throw e}
 return d
}
function stamp(d){if(d.epoch){clockOffset=d.epoch*1000-Date.now();lastSeen=Date.now();offline('')}}
function clockSeconds(c){return c?c.value+(c.running?Math.max(0,Math.floor((Date.now()+clockOffset)/1000-c.anchor)):0):0}
function clocks(){
 const d=beijing();
 $('localTime').textContent=[d.getUTCHours(),d.getUTCMinutes(),d.getUTCSeconds()].map(pad).join(':');
 if(!state)return;
 for(const id of ['device','elapsed']){
   const c=state.clocks[id],n=clockSeconds(c),days=Math.floor(n/86400);
   const date=new Date(n*1000);
   $(id).className=c?'':'idle';$(id).textContent=c?(id==='elapsed'?AIT.formatDuration(n,state.prefs[board?'boardHours':'hours']===false):hms(n)):'未设置';
   $(id+'Label').textContent=(id==='device'?'器时':'器上累计时间')+(c?(id==='device'&&(c.dated??(c.value>=86400))?' '+date.toISOString().slice(0,10):'')+(c.running?' 运行':' 暂停'):'');
 }
 const n=PulseView.minute();
 for(const line of document.querySelectorAll('.now')){
  line.hidden=n<zoomMin||n>zoomMax;
  if(!line.hidden)line.style.left=pct(n)
 }
 if(!platform.tool)PulseView.tick();
 if(!platform.tool&&Date.now()-lastSeen>4700)offline('连接已中断 · 数据停留在 '+state.updated+' 北京时间 · 正在重连，请勿依据旧画面确认进度。')
}
function showLive(d){
 lastLive=d;
 if(board){
  $('statusLive').innerHTML='<i class="signal"></i>服务已连接　R'+state.rev+'　更新 '+esc(state.updated.slice(11));return
 }
 const good=d.count>0&&d.matched===d.count&&d.run===state.run&&d.rev===state.liveRev;
 $('statusLive').className=good?'ok':'warning';
 $('statusLive').innerHTML='<i class="signal"></i>'+(good?'大屏已显示 R'+d.rev+'　'+esc(d.page):d.count?'等待大屏显示 R'+state.liveRev:d.connected?'大屏在后台，未确认显示':'暂无大屏连接');
 $('rev').textContent=state.plan.day+(state.plan.day!==dated(beijing())?' 非今日':'')+'　R'+state.rev+' 已保存'+(d.connected>1?'　大屏 '+d.matched+' / '+d.connected:'')
}
async function beat(){
 if(!state||platform.tool)return;
 try{
  const d=board?await api('/api/ack',{key,run:state.run,rev:rendered,visible:!document.hidden,page:$('page').textContent}):await api('/api/live');
  if(d.run!==state.run){if(!board&&!$('shade').hidden){offline('服务已重新启动。请保留未保存的输入后刷新。');return}location.reload();return}
  stamp(d);showLive(d)
 }catch{}
}
let scoped=platform.initial.sid||'',fetchGen=0;
function accept(d,force=false){
 stamp(d);if(d.same)return;
 if(!force&&state&&state.run===d.run&&state.sid===d.sid&&d.rev<=state.rev&&(board||d.event<=state.event))return;
 if(!board&&!platform.tool&&state&&state.sid!==d.sid)resetSelection();
 if(!board&&d.kind==='live'&&scoped===d.sid&&!platform.tool)scoped='';
 if(board&&state&&state.sid!==d.sid){lastSeq=-1;page=0}
 if(state&&state.run!==d.run&&!board){location.reload();return}
 if(drag){if(!pending||pending.run!==d.run||pending.rev<d.rev)pending=d;return}
 const top=false;
 state=d;Object.assign(state.prefs,platform.local);
 if(platform.tool){platform.appearance(state.prefs,false);clocks();return}
 render();
 if(!board&&top&&!selection.size)$('chart').scrollTop=0;
 if(!board&&lastLive)showLive(lastLive);
 if(board)requestAnimationFrame(()=>requestAnimationFrame(()=>{if(state.rev===d.rev&&state.run===d.run){rendered=d.rev;beat()}}));
 else beat()
}
async function loadNow(id=scoped){
 const gen=++fetchGen;scoped=id;
 const d=await api('/api/state?sid='+encodeURIComponent(id));if(gen===fetchGen)accept(d,true)
}
async function watch(){
 while(true){
  const gen=fetchGen;
  try{
   if(drag&&pending){await delay(180);continue}
   const u=new URLSearchParams({sid:scoped});
   if(state){u.set('since',state.rev);u.set('run',state.run);u.set('event',state.event||0)}
   const d=await api('/api/state?'+u);
   if(gen===fetchGen){accept(d);if(board&&window.boardConnected)window.boardConnected()}
  }catch(e){
   if(!state||Date.now()-lastSeen>4000)offline((state?'上次同步 '+state.updated+'　':'')+e.message+' · 正在重连');
   await delay(1250)
  }
 }
}
async function send(op,params={},rev=state.rev){
 if(board||writing){if(writing)note('正在提交上一项，请稍后再试');return false}
 writing=true;
 const req={op,...params,rev,run:state.run,sid:state.sid,kind:state.kind,request:crypto.randomUUID().replaceAll('-','')};
 try{
  let d;
  try{d=await api('/api/change',req)}catch(e){if(e.code&&e.code!==503)throw e;await delay(180);d=await api('/api/change',req)}
  if(platform.tool&&d.sid!==state.sid){scoped=d.sid;fetchGen++}
  if(!platform.tool&&d.sid!==state.sid)scoped=d.kind==='live'?'':d.sid;
  accept(d);
  if(platform.tool){window.toolClean?.();platform.channel.postMessage({action:'changed',sid:d.sid})}
  if(!platform.tool&&lastLive)showLive(lastLive);
  return true
 }catch(e){
  let msg=e.code?e.message:'没有保存回执，正在核对现场版本';
  if(e.code===409&&!platform.tool)try{await loadNow()}catch{}
  if($('shade').hidden||document.querySelector('dialog.pulse-pop[open]'))note(msg);else $('err').textContent=msg;
  return false
 }finally{writing=false}
}
const sortNames={source:'导入序号',manual:'手动排序',running:'运行在前',custom:'自定义状态优先',time:'时间顺序'};
function sortedRows(){
 return PulseView.sorted()
}
function groups(){
 const list=[],lookup=new Map();
 sortedRows().forEach(t=>{const i=t.source-1;
  let g=t.group?lookup.get(t.group):null;
  if(!g){g={...t,index:i,entries:[],parent:false};list.push(g);if(t.group)lookup.set(t.group,g)}
  g.entries.push({...t,index:i})
 });
 for(const g of list)if(g.entries.length>1){
  g.parent=true;g.n=g.entries.filter(t=>t.status===4).length;
  g.name='共享时段 '+pad(Math.min(...g.entries.map(v=>v.source)))+'–'+pad(Math.max(...g.entries.map(v=>v.source)))+'　'+g.n+'/'+g.entries.length+' 完成';
  g.team=[...new Set(g.entries.flatMap(t=>teams(t.team)))].join('、');
  g.status=g.n===g.entries.length?4:g.entries.some(t=>t.status===1)?1:g.entries.some(t=>t.status===3)?3:g.n||g.entries.some(t=>t.status===2)?2:0;
  g.done='';g.actual='';
 }
 return list
}
function match(t){
 return (!$('search').value||[t.name,I18n.sampleLabel(t.name),t.short,t.team,t.note].join(' ').toLowerCase().includes($('search').value.toLowerCase()))&&(!$('unit').value||teams(t.team).includes($('unit').value))&&($('filter').value===''||String(t.status)===$('filter').value)
}
const pct=n=>(100*(n-zoomMin)/(zoomMax-zoomMin))+'%';
function overview(){
 const p=state.plan,tot=p.tasks.length,count=labels.map((_,i)=>p.tasks.filter(t=>t.status===i).length);
 let legend=$('risk-legend');
 if(!legend){legend=document.createElement('div');legend.id='risk-legend';$('overview').after(legend)}
 PulseView.riskLegend(legend,p.tasks.filter(t=>t.risk&&timed(t)));
 if(board)$('title').textContent=[p.day.replaceAll('-','.'),p.model||'型号待确认',PulseView.v.showPlace?p.place:''].filter(Boolean).join(' · ');$('demoMark').hidden=!p.sample;
 $('demoMark').textContent=PulseView.demoClock()?I18n.t('演示时刻')+' '+hh(p.demoMinute):I18n.t('演示');
 if(board)$('subtitle').textContent=[p.stage,dated(beijing())!==p.day?'非今日计划':''].filter(Boolean).join('　 /　');
 $('overview').innerHTML='<div class="metric">任务总数 <b>'+tot+'</b></div>'+labels.map((v,i)=>'<div class="metric s'+i+'"><i></i>'+v+' <b>'+count[i]+'</b></div>').join('')+'<div class="ratio"><div>完成率<strong>'+(tot?Math.round(count[4]/tot*100)+'%':'—')+'</strong></div><div class="track"><div style="width:'+(tot?count[4]/tot*100:0)+'%"></div></div></div>';
 if(board){
  const f=p.tasks.find(t=>t.id===state.screen.focus)||sortedRows().find(t=>t.status===1);
  $('focusline').innerHTML=(f?'<em>当前关注</em><strong>'+esc(f.name)+'</strong><span class="pill s'+f.status+'">'+labels[f.status]+'</span>':'<em>计划甘特图</em>')+'<span class="spacer"></span><span>待排时 '+p.tasks.filter(t=>!timed(t)).length+' 项</span>'
 }else{
  $('sortMode').value=PulseView.v.sort;$('chartMode').value=PulseView.v.layout;
  $('undo').disabled=state.rev===0||state.kind==='old';$('undo').textContent='↶ 撤销';
  const sel=$('unit').value,units=new Set([...teams(p.teamOptions),...p.tasks.flatMap(t=>teams(t.team))]);
  $('unit').innerHTML=opt('','分系统')+[...units].map(k=>opt(k,k,k===sel)).join('');
 }
}
function render(){
 if(!state)return;if(board&&window.boardPrefs)window.boardPrefs();PulseView.apply();platform.appearance(state.prefs,board);overview();chart();clocks();if(!board&&!platform.tool){refreshWorkspace();if(typeof PulseTools!=='undefined')PulseTools.refresh()}
}
function byTeam(gs){
 const table=new Map();
 for(const g of gs){
  if(!board&&!g.entries.some(match))continue;
  const names=teams(g.team);
  for(const k of names.length?names:['未指定分系统']){
   if(!board&&$('unit').value&&$('unit').value!==k)continue;
   if(!table.has(k))table.set(k,[]);
   table.get(k).push(g)
  }
 }
 const result=[];
 for(const [team,items] of table){
  const tracks=[];
  items.sort((a,b)=>(a.start??1e8)-(b.start??1e8));
  for(const g of items){
   let track=timed(g)&&tracks.find(row=>row.every(v=>timed(v)&&PulseView.end(v)<=g.start));
   if(!track){track=[];tracks.push(track)}
   track.push(g)
  }
  tracks.forEach((bars,i)=>result.push({team,number:i+1,bars,entries:bars.flatMap(g=>g.entries)}))
 }
 return result
}
// Equalize remaining rows without reordering them. Reserve repeated rows only
// when at least one rotating slot remains. The same partition drives focus.
function boardPages(rows,capacity,repeatRunning){
 const active=repeatRunning&&rows.length>capacity?rows.filter(t=>t.status===1):[];
 const pinned=active.length<capacity?active:[];
 const rest=pinned.length?rows.filter(t=>t.status!==1):rows;
 const count=Math.max(1,Math.ceil(rest.length/(capacity-pinned.length)));
 const base=Math.floor(rest.length/count),extra=rest.length%count;
 const offset=i=>i*base+Math.min(i,extra);
 function locate(row){
  if(pinned.includes(row))return 0;
  const i=rest.indexOf(row),split=extra*(base+1);
  if(i<0)return -1;
  return i<split?Math.floor(i/(base+1)):extra+Math.floor((i-split)/base)
 }
 return {count,pinned:pinned.length,largest:pinned.length+base+Number(extra>0),locate,
  at:i=>pinned.concat(rest.slice(offset(i),offset(i+1)))}
}
function boardSpace(area){
 const axis=parseFloat(getComputedStyle(area).getPropertyValue('--axis'))||area.querySelector('.axis')?.offsetHeight||36;
 const available=Math.max(1,area.clientHeight-axis-PulseView.navHeight()-2);
 const font=parseFloat(getComputedStyle(document.body).fontSize)*PulseView.v.font/100;
 const minimum=Math.max(42,PulseView.v.row||Math.max(state.screen.dense?46:54,font*(state.screen.dense?1.76:2.85)+4));
 const capacity=Math.max(1,Math.min(40,Math.floor(available/minimum)));
 return {available,capacity}
}
function chart(editPreview=false){
 if(!state||(drag&&editPreview!==true)||platform.tool)return;
 const editing=t=>editPreview===true&&drag?.moved&&dragIncludes(drag,t);
 const p=state.plan,area=$('chart'),merged=groups(),mode='1';
 const flat=state.screen.layout==='task',lanes=state.screen.layout==='team';
 const members=new Map(merged.flatMap(g=>g.entries.map(t=>[t.id,g.entries])));
 const gs=flat?sortedRows().map(t=>({...t,index:t.source-1,entries:[t],family:members.get(t.id)})):merged;
 currentGroups=gs;

 const displayRows=(lanes?byTeam(gs):gs).filter(t=>!board||t.entries.some(PulseView.filter));
 document.body.classList.toggle('dense',board&&!!state.screen.dense);
 document.body.classList.toggle('lanes',!!lanes);
 const valid=gs.filter(timed);
 [zoomMin,zoomMax]=PulseView.bounds();
 let width=PulseView.widths(area);
 if(board){
  const {available,capacity}=boardSpace(area);
  const partition=boardPages(displayRows,capacity,flat&&PulseView.v.sort!=='source');
  const {pinned,largest}=partition;
  pages=partition.count;
  if(lastSeq===-1){
   const target=displayRows.find(g=>g.entries.some(t=>t.id===state.screen.focus));
   const focusPage=partition.locate(target);
   page=focusPage>=0?focusPage:state.screen.page<0?pages-1:state.screen.page;
   lastSeq=state.screen.seq;holdUntil=Date.now()+state.screen.period*1000
  }
  page=Math.min(Math.max(0,page),pages-1);rowList=partition.at(page);
  // Keep the same row height at page changes, including the shorter last page.
  const limit=Math.max(42,PulseView.v.row||Math.max(78,area.clientWidth*.079));
  area.style.setProperty('--row',Math.min(limit,Math.floor(available/Math.max(largest,1)))+'px');
  $('page').textContent=(page+1)+' / '+pages;$('prev').disabled=page===0;$('next').disabled=page===pages-1;
  $('mode').textContent=(pinned?'运行置顶 '+pinned+' 项':sortNames[PulseView.v.sort])+'　'+(pages>1?(state.screen.rotate&&!window.boardPaused?state.screen.period+' 秒轮播':'固定页面'):'共 '+displayRows.length+(lanes?' 行泳道':flat?' 项任务':' 个时段及待排项'))
 }else{
  rowList=[];
  for(const g of gs){
    const visible=g.entries.filter(match);if(!visible.length)continue;
    rowList.push(g);if(g.parent&&(opened.has(g.group)||$('filter').value||$('search').value||$('unit').value))for(const x of visible)rowList.push({...x,child:true,entries:g.entries})
  }
  if(lanes)rowList=displayRows;

  $('counts').textContent=merged.length+' 个时段　'+p.tasks.filter(t=>!timed(t)).length+' 项待排时'
 }
 const length=zoomMax-zoomMin;
 const step=[15,30,60,120,180,240,360,720].find(n=>width*n/length>=(board?Math.max(61,innerWidth*.045):62))||720;
 const ticks=[zoomMin];
 if(width>=(zoomMin<0||zoomMax>=1440?155:83)){
  const space=(zoomMin<0||zoomMax>=1440?96:54)*length/width;
  for(let n=Math.ceil((zoomMin+space)/step)*step;n<zoomMax-space;n+=step)ticks.push(n);
  ticks.push(zoomMax)
 }
 const tickHTML=head=>ticks.map((n,i)=>'<span class="tick'+(i>0&&i===ticks.length-1?' pv-last-tick':'')+'" style="left:'+pct(n)+'">'+(head?(hh(n)):'')+'</span>').join('')+'<i class="now" hidden></i>';
 const background=tickHTML(false);
 const header='<div class="pv-sticky">'+PulseView.header()+'<div class="gridrow axis"><div class="namecell">'+(lanes?'分系统 / 排程项数':(board?'序号　测试内容 / 参加单位':'<input id="allRows" aria-label="全选当前结果" type="checkbox"> 序号　测试内容 / 参加单位'))+'</div><div class="lane">'+tickHTML(true)+PulseView.riskHTML()+'</div><div class="ops">'+(lanes?'本行工作内容':board?'执行状态 / 时段':'执行状态与操作')+'</div></div></div>';
 const actualRows=rowList;
 if(lanes)rowList=[];
 const body=actualRows.map((t,i)=>{
   if(lanes){
    const fg=t.bars.find(x=>x.entries.some(v=>v.id===state.screen.focus))||t.bars.find(x=>x.status===1)||t.bars.find(x=>x.status!==4)||t.bars[0];
    const bars=t.bars.map(x=>{
     const row=rowList.push(x)-1,attr=' data-row="'+row+'" ',ttl=esc(PulseView.tooltip(x));
     const canEdit=!board&&!x.entries.some(protectedItem);
     if(!timed(x))return '<div class="pending" '+attr+' title="'+ttl+'">待排时 · '+esc(x.name)+'</div>';
     const wide=width*PulseView.clip(x)/length,tag=(x.parent?'组':'')+pad(x.index+1);
     if(!PulseView.clip(x)&&!editing(x))return '';
     return '<div data-pv-id="'+esc(x.id)+'" data-pv-group="'+esc(x.parent?x.group:'')+'" class="bar s'+x.status+PulseView.effect(x)+(canEdit?'':' fixed')+(wide<18?' short':'')+'" '+attr+(board?'':'tabindex="0" role="button"')+' title="'+ttl+'" style="left:'+pct(Math.max(zoomMin,x.start))+';width:'+PulseView.clip(x)/length*100+'%">'+(canEdit?'<i data-edge="start"></i>':'')+'<b>'+(wide>28?esc(tag+(wide>115?' '+x.name:'')):'')+'</b>'+(canEdit?'<i data-edge="end"></i>':'')+'</div>'
    }).join('');
    return '<div class="gridrow teamrow"><div class="namecell"><span class="num">'+pad(i+1)+'</span><div class="item"><strong>'+esc(t.team)+(t.number>1?'（续）':'')+'</strong><small>'+t.entries.length+' 项　已完成 '+t.entries.filter(x=>x.status===4).length+'</small></div></div><div class="lane">'  +background+PulseView.riskHTML(t.entries,t.team)+bars+'</div><div class="ops s'+fg.status+'"><div class="item"><strong title="'+esc(fg.name)+'">'+labels[fg.status]+' · '+esc(fg.name)+'</strong><small class="stamp" data-pv-stamp="'+esc(fg.id)+'">'+esc(PulseView.displayTime(fg))+'</small></div></div></div>'
   }
   const group=t.parent,lock=(t.family||t.entries).some(protectedItem),num=group?'#':pad(t.index+1);
   const grip=flat&&!board?'<button type="button" class="handle" data-action="sort" title="上下拖动调整两屏顺序，点击输入位置。Alt + ↑ / ↓ 移一行" aria-label="调整第 '+num+' 项顺序">⠿</button>':'';
   const button=group&&!board?'<button class="expand" data-action="expand">'+(opened.has(t.group)?'−':'+')+'</button>':'<span class="num">'+num+'</span>';
   const title=PulseView.tooltip(t);
   const label='<div class="namecell" '+(!board?'data-action="select"':'')+'>'+(!board?'<input class="pick" type="checkbox" aria-label="选择第 '+num+' 行">':'')+grip+button+'<div class="item"><strong title="'+esc(title)+'">'+esc(t.name)+(t.pinned?' ◆':'')+(t.warning||t.risk?' ⚠':'')+'</strong><small>'+(flat&&t.family?.length>1?'<span class="shared">共享 '+esc(t.group)+'</span> ':'')+esc(teams(t.team).join('、')||'未指定分系统')+(!board?'　<em data-pv-stamp="'+esc(t.id)+'" title="'+esc(title)+'">'+esc(PulseView.displayTime(t))+'</em>':'')+(lock&&!board?'　已保护':'')+'</small></div></div>';
   let bar='';
   if(t.child)bar='<span class="subnote">共用 '+esc(PulseView.displayTime(t))+'　'+esc(t.group)+'</span>';
   else if(timed(t)&&(PulseView.clip(t)>0||editing(t))){
    const w=PulseView.clip(t)/length*100,px=width*w/100,show=px>(board?145:111),at=(PulseView.end(t)-zoomMin)/length*100;
    const handle=(!board&&!lock);
    bar='<div data-pv-id="'+esc(t.id)+'" data-pv-group="'+esc(t.parent?t.group:'')+'" class="bar'+PulseView.effect(t)+(handle?'':' fixed')+(px<18?' short':'')+'" '+(board?'':'tabindex="0" role="button"')+' aria-label="'+esc(t.name+' '+PulseView.displayTime(t))+'" title="'+esc(PulseView.tooltip(t))+'" style="left:'+pct(Math.max(zoomMin,t.start))+';width:'+w+'%">'+(handle?'<i data-edge="start"></i>':'')+'<b>'+(show?esc(PulseView.displayTime(t)):px>55?PulseView.displayMinutes(t)+'m':'')+'</b>'+(handle?'<i data-edge="end"></i>':'')+'</div>';
    if(!board&&!show&&px<=55&&at<80)bar+='<span class="barTime" style="left:calc('+at+'% + 8px)">'+PulseView.displayMinutes(t)+' 分</span>'
   }else if(!timed(t))bar='<div class="pending">'+(board?labels[t.status]:(t.minutes?t.minutes+' 分钟　':'')+(lock?'时段受保护':'点击时间轴安排'))+'</div>';
   let ops;
   if(board)ops='<div><div class="pill">'+labels[t.status]+'</div><div class="stamp" title="'+esc(title)+'" data-pv-stamp="'+esc(t.id)+'">'+esc(PulseView.displayTime(t))+'</div>'+(PulseView.extended(t)?'<div class="stamp">计划至 '+hh(t.start+t.minutes)+'</div>':t.done&&t.done.slice(11,16)!==hh(t.start+t.minutes)?'<div class="stamp">完成 '+esc(t.done.slice(11,16))+'</div>':'')+'</div>';
   else if(group)ops='<button data-action="expand">分项状态 '+t.n+'/'+t.entries.length+'</button><button data-action="edit">编辑时段</button>';
   else ops='<select aria-label="执行状态" '+(state.kind==='live'?'':'disabled')+'>'+labels.slice(0,state.contract?7:5).map((l,n)=>opt(n,l,t.status===n)).join('')+'</select><button data-action="more" class="menu" title="本行操作">•••</button>';
   return '<div class="gridrow s'+t.status+(t.child?' child':'')+'" data-row="'+i+'" tabindex="'+(board?-1:0)+'" data-id="'+t.id+'">'+label+'<div class="lane">'+(t.child?'':background)+PulseView.riskHTML(t.child?[t]:t.entries)+bar+'</div><div class="ops">'+ops+'</div></div>'
 }).join('');
 area.innerHTML=header+(body||'<div class="empty"><h2>'+(p.tasks.length?'没有符合筛选条件的任务':'等待载入当日计划')+'</h2>'+(board?'请在指挥端载入工作内容。':p.tasks.length?'<button id="resetFilter">清除筛选</button>':'请填写四列 Excel 后导入，也可以直接新增任务。<br><button class="main" id="firstLoad">导入计划</button><button id="firstDemo">体验 16 项演示</button><a class="link" id="templateHome" href="#">下载空模板</a>')+'</div>');
 if($('firstLoad')){$('templateHome').onclick=e=>{e.preventDefault();download('template')};$('firstLoad').onclick=()=>openImport();$('firstDemo').onclick=()=>replacePlan('demo')}
 if($('resetFilter'))$('resetFilter').onclick=clearFilter;
 if(!board&&typeof paintSelection==='function')paintSelection();
 PulseView.waves(actualRows);PulseView.bind();clocks()
}
window.addEventListener('resize',()=>{if(state)chart()});
if(location.pathname!=='/boardprefs'){setInterval(clocks,500);setInterval(beat,1250);}document.addEventListener('visibilitychange',beat);
if(typeof ResizeObserver!=='undefined')new ResizeObserver(()=>{if(state&&!drag)chart()}).observe($('chart'));
if(board){
 $('fs').onclick=async()=>{if(platform.desktop){const res=await platform.run('full');document.body.classList.toggle('fullscreen',res==='true');$('fs').textContent=res==='true'?'退出全屏':'全屏';return}if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen().catch(()=>note('请按 F11'))};
 document.addEventListener('fullscreenchange',()=>{$('fs').textContent=document.fullscreenElement?'退出全屏':'全屏';setTimeout(chart,120)});
 const go=n=>{page=(n+pages)%pages;holdUntil=Date.now()+state.screen.period*1000;chart();beat()};
 $('prev').onclick=()=>go(page-1);$('next').onclick=()=>go(page+1);
 setInterval(()=>{if(state&&pages>1&&!window.boardPaused&&state.screen.rotate&&Date.now()>=holdUntil)go(page+1)},500);
 window.addEventListener('keydown',e=>{if(e.key==='Escape'&&document.body.classList.contains('fullscreen'))$('fs').click();if(state&&!e.target.closest('input,select,button,[tabindex]')&&e.key==='ArrowLeft')go(page-1);if(state&&!e.target.closest('input,select,button,[tabindex]')&&e.key==='ArrowRight')go(page+1)})
}

