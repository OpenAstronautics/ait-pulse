'use strict';
async function connectionPanel(box,standalone=false){
 const data=await api('/api/connection');
 if(platform.web){
  box.innerHTML='<h2>连接与协同</h2><p>'+esc(location.origin)+'</p><p>'+esc(data.terminal)+' · '+esc(data.person)+'</p><p>仅当前浏览器会话有效，最长 8 小时。退出登录前请导出需要保留的场景配置。</p>'
  return
 }
 const field=(id,label,val,attr='')=>'<label>'+label+'<input id="'+id+'" value="'+esc(val||'')+'" '+attr+'></label>';
 const roles={operator:'协同指挥',lead:'总指挥',viewer:'只读看板'};
 box.innerHTML='<h2>连接与协同</h2><p id="currentMode">'+(data.remote?'中心服务器 · '+esc(roles[data.role]||'待配对')+'　'+esc(data.person):'单机模式 · 本机自动保存')+'　客户端 '+data.version+'</p><p id="testResult" role="status">正在核对连接…</p>'+
 '<div class="flex"><label>中心接入地址<input id="centerLink" type="text" autocomplete="off" placeholder="https://pulse-01.local:8443"></label><button id="parseLink">填入连接信息</button></div>'+
 '<p>可粘贴管理端复制的连接信息，核对来源后使用。也可手动填写下方各项。</p>'+
 '<div class="flex">'+field('addr','中心主机 IPv4 或主机名',data.host,'autocomplete="off"')+field('port','HTTPS 端口',data.port||8443,'type="number" min="1" max="65535"')+'</div>'+
 field('finger','证书 SHA-256 指纹（由管理员提供）',data.pin,'spellcheck="false"')+
 '<div class="flex">'+field('terminal','终端名',data.terminal,'maxlength="50"')+field('code','一次性注册码','','type="password" autocomplete="new-password"')+'</div>'+
 '<label class="check"><input type="checkbox" id="remember" '+(data.remember||!data.paired?'checked':'')+'> 在此 Windows 用户下记住连接</label>'+
 '<p>身份和权限由服务端签发。首次使用请核对指纹。切换不会复制计划，跨库迁移请先导出完整进度，再到目标库恢复为草稿。断线期间禁止写入。</p>'+
 '<div class="flex buttons"><button id="testConnection">测试连接</button><button class="main" id="pairNow">配对并连接</button>'+
 (standalone?'<button id="guestHall">免配对大厅</button>':'')+
 (data.paired?'<button id="resumeLink">使用已记住的连接</button>':'')+(!standalone&&data.remote?'<button id="useLocal">切换到单机…</button>':'')+'</div>';
 const status=message=>$('testResult').textContent=message;
 const read=op=>({op,host:$('addr').value.trim(),port:Number($('port').value),pin:$('finger').value.trim(),terminal:$('terminal').value.trim(),code:$('code').value.trim(),remember:$('remember').checked});
 async function change(op){
  if(op==='local'&&!await I18n.confirm('切换到本机独立数据库？中心现场不会更改。'))return;
  if(op==='pair'&&(!$('terminal').value.trim()||!$('code').value.trim()))return status('请填写终端名和注册码');
  status('正在核对服务器身份…');
  try{
   const x=await api('/api/connection',read(op));
   if(op==='test'){status('证书匹配 · '+x.name+' '+x.version+' · '+x.at);return}
   status('连接设置已保存');window.toolClean?.();platform.channel.postMessage({action:'reload'});
   if(platform.desktop)await platform.run('close');else window.close()
  }catch(e){status(e.message)}
 }
 $('parseLink').onclick=()=>{
  try{
   const link=new URL($('centerLink').value.trim())
   if(link.protocol!=='https:'||link.username||link.password||link.search||!['/','/board','/control','/hall'].includes(link.pathname))throw Error()
   const pin=new URLSearchParams(link.hash.slice(1)).get('sha256')||''
   if(pin&&!/^[0-9a-f]{64}$/i.test(pin))throw Error()
   $('addr').value=link.hostname;$('port').value=link.port||443;$('finger').value=pin
   status(pin?'请通过可信渠道核对指纹，确认后测试连接。':'请粘贴管理员提供的完整证书指纹。')
  }catch{status('请使用管理端提供的 HTTPS 接入地址。')}
 }
 if($('guestHall'))$('guestHall').onclick=()=>change('public');
 $('testConnection').onclick=()=>change('test');$('pairNow').onclick=()=>change('pair');
 if($('resumeLink'))$('resumeLink').onclick=()=>change('resume');
 if($('useLocal'))$('useLocal').onclick=()=>change('local');
 if(data.remote&&data.paired){try{let s=await api(data.public?'/api/state':'/api/live');status('已连接 · 现场 R'+s.rev+' · '+data.terminal)}catch(e){status('离线 · '+e.message)}}
 else status(data.remote?'请向管理员索取终端注册码。':'工作库与中心库隔离，指挥和内置大厅始终使用同一数据源。')
}

async function chooseWorkspace(role){
 const standalone=role==='standalone',d=await api('/api/connection')
 const dialog=document.createElement('dialog')
 dialog.id='workspacePicker'
 dialog.setAttribute('aria-labelledby','workspaceTitle')
 dialog.innerHTML='<button id="dismissPicker" aria-label="关闭">×</button><img src="/icon.svg" alt="" width="44"><h2 id="workspaceTitle">选择工作库</h2>'+
  '<p>内网中心</p><div class="workspaceGroup">'+
  (d.paired?'<button data-action="resume"><b>'+esc(d.host)+':'+esc(d.port)+'</b><span>'+esc(d.terminal)+' · '+esc(d.person||'免配对大厅')+'</span></button>':'')+
  '<button data-action="address"><b>输入地址</b><span>'+(standalone?'授权看板 / 免配对大厅':'总指挥 / 协同指挥')+'</span></button></div>'+
  (standalone?'':'<p>此电脑</p><div class="workspaceGroup"><button data-action="local"><b>单机工作库</b><span>独立于内网中心，支持内置大厅</span></button></div>')+
  '<div role="status"></div>'
 document.body.append(dialog)
 dialog.querySelector('#dismissPicker').onclick=()=>dialog.close()
 dialog.onclose=()=>dialog.remove()
 for(const item of dialog.querySelectorAll('[data-action]'))item.onclick=async()=>{
  const op=item.dataset.action
  if(op==='address'){
   dialog.close()
   return standalone?platform.run('boardprefs'):platform.open('settings',{tab:'connect'})
  }
  if((op==='local')===!d.remote)return dialog.close()
  if(!await I18n.confirm('切换工作库？两边的计划不会自动合并。'))return
  try{
   await api('/api/connection',{op})
   dialog.close();platform.channel.postMessage({action:'reload'});location.reload()
  }catch(err){dialog.querySelector('[role=status]').textContent=err.message}
 }
 dialog.showModal()
}
