// AIT Meridian workbench: versioned, data-only exchange. No identity or execution state.
export const profileFields=['model','place','stage','serial','defaultTeam','shift','workspaceName','teamOptions']
const fail=message=>{throw Error(message)}
function fields(x,keys){
 if(!x||Array.isArray(x)||typeof x!=='object'||Object.keys(x).length!==keys.length||keys.some(k=>!Object.hasOwn(x,k)))fail('字段缺失或包含不支持的内容')
}
function string(s,n=150){
 if(typeof s!=='string'||s.length>n||s.includes('\0'))fail('文字格式错误或超过 '+n+' 字')
 return s
}
function envelope(doc,type,version=1){
 fields(doc,['format','version','data'])
 if(doc.format!=='ait.'+type||doc.version!==version)fail('文件类型或版本不受支持')
 return doc.data
}
export function teamNames(value){
 return [...new Set((value||'').split(/[、,，;；\/\s+。]+/).filter(Boolean))]
}
export function readProfile(doc){
 const legacy=doc?.version===1
 const data=envelope(doc,'profile',legacy?1:2)
 fields(data,['name',...profileFields.filter(k=>!legacy||k!=='teamOptions')])
 const result={name:string(data.name,100).trim()}
 if(!result.name)fail('请填写配置名称')
 for(const k of profileFields){
  const value=legacy&&k==='teamOptions'?data.defaultTeam:data[k]
  result[k]=string(value,['defaultTeam','shift','workspaceName','teamOptions'].includes(k)?500:150).trim()
 }
 result.teamOptions=teamNames(result.teamOptions).join('、')
 return result
}
export function profileFile(record){
 const d={format:'ait.profile',version:2,data:Object.fromEntries(['name',...profileFields].map(k=>[k,record[k]??(k==='teamOptions'?record.defaultTeam||'':'')]))}
 d.data=readProfile(d)
 return d
}
const columns=['source','name','short','team','note','start','minutes','group']
function validInt(n,low,high){return Number.isInteger(n)&&low<=n&&n<=high}
function validateSequence(doc){
 const data=envelope(doc,'sequence')
 fields(data,['sample','order','manual','tasks'])
 if(typeof data.sample!=='boolean'||!['source','manual','running'].includes(data.order))fail('演示标志或排序方式无效')
 const rows=data.tasks
 if(!Array.isArray(rows)||!rows.length||rows.length>500)fail('请选择含 1 至 500 项任务的计划')
 if(!Array.isArray(data.manual)||data.manual.length!==rows.length||new Set(data.manual).size!==rows.length||!data.manual.every(i=>validInt(i,0,rows.length-1)))fail('手动顺序无效')
 const seen=new Set(),groups=new Map()
 rows.forEach((t,i)=>{
  fields(t,columns)
  if(!validInt(t.source,1,999999999)||seen.has(t.source))fail('第 '+(i+1)+' 项序号重复或无效')
  seen.add(t.source)
  for(const k of ['name','team','short','note'])string(t[k],4000)
  if(!t.name.trim()||!/^[A-Za-z0-9_-]*$/.test(string(t.group,70)))fail('任务名称或分组无效')
  if(t.start!==null&&!validInt(t.start,0,1439)||t.minutes!==null&&!validInt(t.minutes,1,1440))fail('计划开始或时长无效')
  if(t.group){
   const last=groups.get(t.group)
   if(last!==undefined&&(last!==i-1||rows[last].start!==t.start||rows[last].minutes!==t.minutes))fail('共享时段须相邻且起止时间一致')
   groups.set(t.group,i)
  }
 })
 return data
}
export function sequenceFile(p){
 const indexes=new Map(p.tasks.map((t,i)=>[t.id,i]))
 const data={sample:p.sample,order:p.order,manual:p.manual.map(id=>indexes.get(id)),tasks:p.tasks.map(t=>Object.fromEntries(columns.map(k=>[k,t[k]])))}
 const file={format:'ait.sequence',version:1,data}
 validateSequence(file)
 return file
}
export function readSequence(doc){
 const data=validateSequence(doc)
 const tasks=data.tasks.map(t=>({...t,id:crypto.randomUUID().replaceAll('-',''),status:0,locked:false,actual:'',done:''}))
 return {sample:data.sample,order:data.order,manual:data.manual.map(i=>tasks[i].id),tasks}
}
