// Shared Pulse dialog frame. Only the content area scrolls. All labels are plain text.
let nextId=0
export function dialog({title,kind='form',content='',actions='',className='',subtitle='',showClose=true}){
 const el=document.createElement('dialog'),id='pulse-dialog-'+(++nextId)
 el.className='pulse-pop '+className
 el.dataset.kind=kind
 el.setAttribute('aria-labelledby',id)
 el.innerHTML='<div class="pulse-pop-head"><div><h2 id="'+id+'"></h2></div>'+
  (showClose?'<button type="button" class="bare" data-dismiss aria-label="关闭" title="关闭">✕</button>':'')+
  '</div><div class="pulse-pop-body">'+content+'</div><div class="pulse-pop-error" role="alert"></div>'+
  '<div class="pv-dialog-actions">'+actions+'</div>'
 el.querySelector('h2').textContent=title
 if(subtitle){
  const line=document.createElement('div')
  line.className='pulse-pop-context';line.dataset.userContent=''
  line.textContent=line.title=subtitle
  el.querySelector('h2').after(line)
 }
 el.addEventListener('click',e=>{
  if(e.target.closest('[data-dismiss],[data-close]')&&el.getAttribute('aria-busy')!=='true')el.close()
 })
 // Escape belongs to this dialog, not the task editor or the board underneath.
 el.addEventListener('keydown',e=>{
  e.stopPropagation()
  if(e.key==='Escape'&&!e.isComposing){
   e.preventDefault()
   if(el.getAttribute('aria-busy')!=='true')el.close()
  }
 })
 el.addEventListener('cancel',e=>{if(el.getAttribute('aria-busy')==='true')e.preventDefault()})
 el.addEventListener('close',()=>el.remove(),{once:true})
 document.body.append(el)
 return el
}
export function ask(message){
 return new Promise(resolve=>{
  const d=dialog({title:'确认操作',kind:'confirm',showClose:false,
   actions:'<button type="button" data-close autofocus>取消</button><button type="button" class="main" data-accept>确认</button>'})
  const body=d.querySelector('.pulse-pop-body')
  body.textContent=message
  body.dataset.userContent=''
  body.id=d.getAttribute('aria-labelledby')+'-message'
  d.setAttribute('aria-describedby',body.id)
  d.querySelector('[data-accept]').onclick=()=>d.close('accept')
  d.addEventListener('close',()=>resolve(d.returnValue==='accept'),{once:true})
  d.showModal()
 })
}
