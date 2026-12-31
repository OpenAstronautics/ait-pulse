'use strict'
const get=id=>document.getElementById(id),form=document.querySelector('form')
const route=location.pathname,channel=route==='/board'&&new URLSearchParams(location.search).get('from')!=='control'?'board':'control'
get('address').textContent=location.origin
if(route==='/'||route==='/hall'){
 if(route==='/hall')get('err').textContent='免配对大厅已关闭'
 fetch('/public/status').then(r=>r.json()).then(v=>get('public').hidden=!v.enabled).catch(()=>{})
}else{
 document.querySelector('nav').hidden=true
 document.querySelector('h1').textContent=channel==='control'?'接入指挥端':'接入授权看板'
 get('terminal').value=channel==='control'?'Web 指挥端':'Web 看板'
 form.hidden=false
 form.onsubmit=async e=>{
  e.preventDefault()
  const button=form.querySelector('button')
  button.disabled=true
  try{
   const r=await fetch('/api/browser',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({channel,terminal:get('terminal').value,code:get('code').value})})
   get('code').value=''
   if(r.ok)location.replace('/'+channel)
   else get('err').textContent=(await r.json()).error
  }catch{get('err').textContent='连接中断，请重试'}finally{button.disabled=false}
 }
}
