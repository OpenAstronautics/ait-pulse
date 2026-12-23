const fs=require('fs'),{sleep,shot}=require('./lab.cjs')
const rows=[]
async function scan(p,view,photo=false){
 await sleep(300);
 let d=await p.evaluate(view=>{
 const rgb=s=>s.match(/[\d.]+/g)?.map(Number)||[0,0,0,0];
 const hex=a=>'#'+a.slice(0,3).map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
 const L=a=>a.slice(0,3).map(n=>n/255).map(n=>n<=.04045?n/12.92:((n+.055)/1.055)**2.4).reduce((s,n,i)=>s+n*[.2126,.7152,.0722][i],0);
 const mix=(f,b)=>b.map((c,i)=>c+(f[i]-c)*(f[3]??1));
 function get(e,label){
  let a=e,layers=[],complex=false,opacity=false;const s=getComputedStyle(e);
  let r=e.getBoundingClientRect();if(!r.width||!r.height||r.x>innerWidth||r.bottom<0||r.right<0||r.top>innerHeight||s.visibility!=='visible'||e.closest('[hidden]'))return;
  if(e.type==='password'||e.id==='pinText'||e.id==='pairCode')return;
  for(;a;a=a.parentElement){
    let c=getComputedStyle(a),bg=rgb(c.backgroundColor);if(+c.opacity<1)opacity=true;
    if(c.backgroundImage!=='none')complex=true;
    layers.unshift(bg);if(bg[3]!==0&&(bg[3]??1)===1)break
  }
  let bg=layers.reduce((b,f)=>mix(f,b),[255,255,255]),fg=mix(rgb(s.color),bg);
  let ratio=(Math.max(L(bg),L(fg))+.05)/(Math.min(L(bg),L(fg))+.05);
  let limit=parseFloat(s.fontSize)>=24||(parseFloat(s.fontSize)>=18.667&&+s.fontWeight>=700)?3:4.5;
  const el=e.closest('.bar');
  return {view,theme:document.documentElement.dataset.theme,label:label.slice(0,36),element:e.id||e.className||e.tagName,fg:hex(fg),bg:hex(bg),ratio:+ratio.toFixed(3),limit,fail:ratio<limit,font:s.fontSize,disabled:!!e.closest(':disabled,[aria-disabled=true]'),complex:complex||opacity,bar:!!el,status:el?.closest('[class*=" s"]')?.className??'',picked:!!e.closest('.picked'),x:Math.round(r.x),y:Math.round(r.y)}
 }
 let res=[];for(const e of document.querySelectorAll('body *:not(script,style,option,svg,path)')){
  let label=Array.from(e.childNodes).filter(n=>n.nodeType===3).map(n=>n.textContent).join('').trim();
  if(e.tagName==='SELECT')label=e.selectedOptions[0]?.text||'';
  if(e.tagName==='INPUT'&&e.type!=='password'&&!['radio','checkbox'].includes(e.type))label=e.value;
  if(!label)continue;const item=get(e,label);if(item)res.push(item)
 }
 return res
 },view)
 rows.push(...d);if(photo)await shot(p,view)
 console.log(view,d[0]?.theme,d.length,d.filter(x=>!x.disabled&&!x.complex&&x.fail).length)
 fs.writeFileSync('qa/'+(process.env.PROBE||'light')+'.json',JSON.stringify(rows,null,1))
}
module.exports={scan}
