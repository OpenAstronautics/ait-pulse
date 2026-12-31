'use strict';
// Before deferred application scripts, detect an incomplete first page.
// Never reload a working session, or a window where someone has typed.
(()=>{
 const key='pulse.asset-retry:'+location.pathname;
 let interacted=false,broken=false;
 const input=()=>{interacted=true};
 const inputs=['pointerdown','keydown','input'];
 for(const name of inputs)addEventListener(name,input,true);
 function onFailure(e){
  const tag=e.target;
  if(!(tag instanceof HTMLScriptElement||tag instanceof HTMLLinkElement&&tag.rel==='stylesheet'))return;
  if(new URL(tag.src||tag.href,location.href).origin===location.origin)broken=true;
 }
 addEventListener('error',onFailure,true);
 addEventListener('DOMContentLoaded',()=>{
  removeEventListener('error',onFailure,true);
  const cleanup=()=>{for(const name of inputs)removeEventListener(name,input,true)};
  if(!broken){cleanup();try{sessionStorage.removeItem(key)}catch{}return}
  const zh=(document.documentElement.lang||navigator.language).startsWith('zh');
  const bar=document.createElement('div');
  bar.setAttribute('role','alert');
  bar.style.cssText='position:fixed;top:0;left:0;right:0;z-index:2147483647;background:#713819;color:#fff;padding:10px;text-align:center';
  const button=document.createElement('button');
  button.textContent=zh?'重新加载':'Reload';
  button.onclick=()=>{try{sessionStorage.removeItem(key)}catch{}location.reload()};
  let count=2;
  try{count=Number(sessionStorage.getItem(key)||0);sessionStorage.setItem(key,String(count+1))}catch{count=2}
  const label=()=>bar.firstChild.textContent=zh?'窗口资源未加载完整，请重新加载。 ':'Page resources failed to load. Please reload. ';
  bar.append(document.createTextNode(' '),button);document.body.append(bar);
  if(interacted||!(count<2)){cleanup();label();return}
  bar.firstChild.textContent=zh?'正在重新加载窗口资源… ':'Retrying page resources… ';
  setTimeout(()=>{cleanup();if(interacted)label();else location.reload()},count===0?650:1800);
 },{once:true})
})();
