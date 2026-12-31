'use strict';
// All schedule operations use the same integer minute on a UTC+08 plan day.
// Project that bounded interval into civil time. Its inverse can have zero,
// one, or several matches. Never resolve a DST fold with Date.parse(local).
const PulseEntry=(()=>{
 const tr=(zh,en)=>I18n.language==='en'?en:zh;
 const minute=60000;
 function scale(day,zone){
  const origin=Date.parse(day+'T00:00:00+08:00');
  const civil=PulseTime.projector(zone);
  const index=new Map(),dates=new Set(),clockIndex=new Map();
  function point(n){
   const t=origin+n*minute,d=civil(t),iso=d.toISOString(),date=iso.slice(0,10),time=iso.slice(11,16);
   return {n,date,time,offset:PulseTime.offsetLabel((d.getTime()-t)/minute)}
  }
  for(let n=0;n<1440;n++){
   const p=point(n);
   dates.add(p.date);
   for(const [m,k] of [[index,p.date+' '+p.time],[clockIndex,p.time]]){
    if(!m.has(k))m.set(k,[]);
    m.get(k).push(n)
   }
  }
  return {point,dates:[...dates],matches:(date,time)=>(date?index:clockIndex).get(date?date+' '+time:time)||[]}
 }
 const placeholder='<div class="scheduleEntry" data-user-content></div>';
 function mount(id,original,{frozen=false,duration=false,required=false}={}){
  const root=document.querySelector('#body .scheduleEntry');
  const day=state.plan.day,zone=PulseTime.zoneName;
  const scales={};
  let mode=PulseTime.entryMode,chosen=null;
  const current=()=>scales[mode]??=scale(day,mode==='utc'?'UTC':zone);
  root.innerHTML='<div class="entryPair"><label><span>'+tr('录入时区','Entry time zone')+'</span><select id="entryMode"></select></label>'+
   '<label><span>'+tr('开始日期','Start date')+'</span><select id="entryDate"></select></label></div>'+
   '<div class="entryNumbers"><label>'+tr('计划开始','Start time')+'<input type="time" step="60" id="'+id+'" aria-describedby="entryPreview"></label>'+
   (duration?'<label>'+tr('时长（分钟）','Minutes')+'<input id="minutes" type="number" min="1" max="1440"></label><label>'+tr('计划结束','End time')+'<input id="end" readonly></label>':'')+'</div>'+
   '<label id="entryRepeat" hidden>'+tr('本地时刻重复，请选择对应的 UTC 时刻','Repeated local time. Choose the matching UTC instant.')+'<select id="entryFold"></select></label>'+
   '<output id="entryPreview" aria-live="polite"></output>';
  const modeEl=$('entryMode'),date=$('entryDate'),clock=$(id),repeat=$('entryRepeat'),fold=$('entryFold'),out=$('entryPreview');
  const minutes=duration?$('minutes'):null,end=duration?$('end'):null;
  modeEl.add(new Option(tr('校时时区','Configured zone')+' · '+zone.replaceAll('_',' '),'zone'));
  modeEl.add(new Option(tr('标准 UTC','Standard UTC'),'utc'));
  modeEl.value=mode;
  modeEl.title=tr('只影响本次录入，保持任务实际时刻不变。','This form only. Switching zones preserves the same instant.');
  clock.disabled=frozen;
  if(duration){minutes.value=duration.value??'';minutes.disabled=frozen}
  const stamp=p=>p.date+' '+p.time;
  const utc=n=>(scales.utc??=scale(day,'UTC')).point(n);
  const span=(s,n,d)=>{
   const p=s.point(n),q=d?s.point(n+d):null;
   return stamp(p)+(q?' – '+(p.date===q.date?q.time:stamp(q)):'')
  };
  function refresh(){
   const s=current(),time=clock.value;
   const results=time?s.matches(date.value,time):[];
   const multiple=results.length>1;
   repeat.hidden=!multiple;
   if(multiple){
    if(fold.dataset.values!==results.join(',')){
     fold.replaceChildren(new Option(tr('请选择','Choose an instant'),''));
     for(const n of results){
      const p=s.point(n);
      fold.add(new Option(stamp(p)+' ('+p.offset+')  ·  '+stamp(utc(n))+' UTC',String(n)))
     }
     fold.dataset.values=results.join(',')
    }
    fold.value=results.includes(chosen)?String(chosen):'';
    fold.disabled=frozen
   }
   const n=results.length===1?results[0]:results.includes(chosen)?chosen:null;
   const d=Number(minutes?.value);
   const len=Number.isInteger(d)&&d>0&&d<=1440?d:null;
   let error='';
   if(clock.validity.badInput||clock.validity.stepMismatch)error=tr('请完整填写小时和分钟。','Enter a complete time in hours and minutes.');
   else if(time&&results.length===0)error=tr('此时刻不在计划日内或因夏令时跳变不存在。','Outside the plan day or skipped by a daylight saving change.');
   else if(multiple&&n===null)error=tr('请选择第一次或第二次出现的时刻。','Select which occurrence to use.');
   if(end){
    const a=n===null?null:s.point(n),b=a&&len?s.point(n+len):null;
    end.value=b?(a.date===b.date?'':(b.date>a.date?'+1d ':'−1d '))+b.time:tr('待排时','Unscheduled');
    end.title=b?stamp(b)+' '+b.offset:''
   }
   const range=span(s,0,1439);
   const lines=[];
   if(error)lines.push(error);
   if(n===null)lines.push(tr('可用起点 · ','Start range · ')+range);
   else{
    const first=s.point(n),last=len?s.point(n+len):first;
    const info=first.offset+(first.offset!==last.offset?' → '+last.offset:'');
    const local=scales.zone??=scale(day,zone);
    const z0=local.point(n).offset,z1=len?local.point(n+len).offset:z0;
    lines.push('UTC  '+span(scales.utc??=scale(day,'UTC'),n,len));
    if(zone!=='UTC')lines.push((mode==='zone'?info:z0+(z0!==z1?' → '+z1:''))+'  '+span(local,n,len))
   }
   out.textContent=lines.join('\n');
   out.classList.toggle('entryError',!!error);
   clock.setAttribute('aria-invalid',String(!!error&&!multiple));
   return {n,error,multiple}
  }
  function show(n){
   const s=current(),p=n==null?null:s.point(n);
   date.replaceChildren();
   if(s.dates.length>1)date.add(new Option(tr('按计划日匹配','Match plan day'),''));
   for(const day of s.dates)date.add(new Option(day,day));
   date.disabled=frozen||s.dates.length===1;
   date.value=p?.date??date.options[0].value;
   chosen=n??null;
   clock.value=p?.time||'';
   refresh()
  }
  modeEl.onchange=()=>{
   const old=refresh();
   if(old.error){modeEl.value=mode;(old.multiple?fold:clock).focus();return}
   mode=modeEl.value;show(old.n);
  };
  clock.oninput=date.onchange=()=>{chosen=null;refresh()};
  fold.onchange=()=>{chosen=fold.value===''?null:Number(fold.value);refresh()};
  if(minutes)minutes.oninput=refresh;
  show(original);
  return {read(){
   const result=refresh();
   if(result.error||required&&result.n===null){
    (result.multiple?fold:clock).focus();
    throw Error(result.error||tr('请设置开始时刻','Enter the start time'))
   }
   return result.n
  }}
 }
 return {placeholder,mount,scale}
})();
