'use strict';
/* Server-side test archives. Imported files stay read only. */
window.PulseSessionArchive=(()=>{
 let root,api,summary=null,tab='current',data={sessions:[],sources:[],trash:[],storage:{}},review=null,reviewId='',preview=null,busy=false,filter='',selected=new Set(),lastLiveKey='',poller=null;
 const L=(zh,en)=>typeof I18n!=='undefined'&&I18n.language==='en'?en:zh;
 const E=(tag,cls,content)=>{const n=document.createElement(tag);if(cls==='sa-record')n.dataset.userContent='';if(cls)n.className=cls;if(content!==undefined)n.textContent=String(content);return n};
 const B=(label,action,primary=false)=>{const n=E('button',primary?'main':'',label);n.type='button';n.dataset.action=action;return n};
 const line=(parent,...nodes)=>{parent.append(...nodes);return parent};
 const size=n=>Number.isFinite(Number(n))?Number(n)<1024?`${n} B`:Number(n)<1048576?`${(n/1024).toFixed(1)} KiB`:`${(n/1048576).toFixed(1)} MiB`:'—';
 const time=n=>typeof n==='number'&&Number.isFinite(n)?`${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`:'—';
 const status=n=>({0:L('未开始','Not started'),1:L('进行中','In progress'),2:L('部分完成','Partially done'),3:L('受阻','Blocked'),4:L('已完成','Completed'),5:L('未安排','Unscheduled'),6:L('延后','Deferred')})[n]||'—';
 const title=x=>x.invalid?L('损坏或不支持的归档','Damaged or unsupported archive'):x.name||x.day||L('未命名场次','Unnamed session');
 const call=d=>(api||window.api)('admin',d);
 const phase=value=>({idle:L('尚未开始','Not started'),draft:L('草稿','Draft'),running:L('进行中','Running'),paused:L('已暂停','Paused'),ended:L('已结束','Ended'),aborted:L('异常终止','Aborted')})[value]||L('旧版快照','Legacy snapshot');
 let message=null;
 function messageText(){return message?L(message.zh,message.en):''}
 function notice(zh,error=false,en=zh){message={zh,en};const text=messageText();if(!root)return;root.dataset.error=error?'true':'false';const n=root.querySelector('.sa-message');if(n){n.textContent=text;n.dataset.error=root.dataset.error}}
 async function run(work){if(busy)return;busy=true;render();try{await work()}catch(e){notice(e.message||String(e),true)}finally{busy=false;render()}}
 const heading=(title,help)=>line(E('div','sa-heading'),E('h3','',title),E('p','',help));
 function render(){
  if(!root)return;
  if(window.PulseReplay?.unmount){const old=root.querySelector('.sa-replay');if(old)window.PulseReplay.unmount(old)}
  root.classList.add('sa-root');root.replaceChildren();
  const title=E('h2','',L('测试数据管理','Test data management'));
  root.append(title,E('p','sa-intro',L('在线场次与独立场次文件分开管理。导入文件只供只读回访。','Online sessions and independent session files are managed separately. Imported files are read only.')));
  const nav=E('div','sa-tabs');nav.setAttribute('role','tablist');
  for(const [id,zh,en] of [['current','历史记录','History'],['archives','独立档案','Archives'],['review','只读回访','Read-only review'],['trash','恢复目录','Recovery'],['storage','存储概览','Storage']]){
   const b=B(L(zh,en),'tab-'+id);b.setAttribute('role','tab');b.setAttribute('aria-selected',tab===id?'true':'false');nav.append(b)
  }
  const msg=E('div','sa-message',messageText());msg.dataset.error=root.dataset.error||'false';msg.setAttribute('role','status');msg.setAttribute('aria-live','polite');root.append(nav,msg);
  const body=E('div','sa-body');body.setAttribute('role','tabpanel');root.append(body);
  if(tab==='current')renderCurrent(body);
  else if(tab==='archives')renderArchives(body);
  else if(tab==='review')renderReview(body);
  else if(tab==='trash')renderTrash(body);
  else renderStorage(body);
  if(preview)renderPreview(body);
  if(busy)for(const n of root.querySelectorAll('button,input[type=file]'))n.disabled=true;
 }
 function renderCurrent(box){
  const live=summary?.plans?.find(p=>p.kind==='live');
  box.append(heading(L('在线场次','Current live session'),L('运行中的记录留在独立场次库。历史记录和独立档案按不同范围维护。','The live session is stored in its own session database. Historical records and archive files have separate maintenance actions.')));
  const card=E('div','sa-card');card.append(E('strong','',live?[live.day,live.model,live.place].filter(Boolean).join(' · '):L('尚无在线场次信息','No live session yet')));
  if(live){card.append(E('small','',`${phase(live.lifecycle?.phase)} · R${live.rev??'—'} · ${live.count??'—'} ${L('项任务','tasks')}`));
   if(live.lifecycle?.phase&&live.lifecycle.phase!=='idle')card.append(B(L('导出当前场次 SQLite','Export current session SQLite'),'export-live'))}
  box.append(card);
  box.append(heading(L('在线历史记录','Historical records in catalog'),L('早期版本的历史场次和修订列于此处。保存为档案后可在“独立档案”中回访。','Historical sessions and revisions from previous versions appear here. Save one to the archive library for review.')));
  if(!data.sources.length)box.append(E('p','sa-empty',L('暂无旧版历史记录。','No legacy history records.')));
  const list=E('div','sa-list');for(const item of data.sources){const row=E('div','sa-row'),record=E('div','sa-record',title(item)),actions=E('div','sa-actions');record.append(E('small','',({old:L('历史','History'),archived:L('已归档计划','Archived plan'),revision:L('历史修订','Revision')})[item.kind]+' · R'+item.rev));
   for(const [action,label] of [['save',L('保存独立档案','Save archive file')],['export-source',L('导出 SQLite','Export SQLite')],['delete-source',L('预览删除…','Preview deletion…')]]){const b=B(label,action);b.dataset.sourceId=item.id;actions.append(b)}row.append(record,actions);list.append(row)}box.append(list);
  const foot=E('div','sa-footer');const clear=B(L(`预览清空全部 ${data.sources.length} 条旧版历史记录…`,`Preview clearing all ${data.sources.length} legacy history records…`),'clear-sources');clear.disabled=!data.sources.length;foot.append(clear);box.append(foot)
 }
 function renderArchives(box){
  box.append(heading(L('独立测试档案','Independent test archives'),L('已保存或导入的档案均只读。可多选后删除。','Saved and imported archives are read only. Select multiple archives to delete.')));
  const tools=E('div','sa-toolbar'),search=E('input');search.type='search';search.value=filter;search.placeholder=L('搜索场次名称或日期','Search name or date');search.dataset.action='search';search.setAttribute('aria-label',search.placeholder);
  const importButton=B(L('导入 SQLite…','Import SQLite…'),'pick-import',true),file=E('input','sa-file');file.type='file';file.accept='.sqlite,.sqlite3,.db';file.dataset.action='import';file.setAttribute('aria-label',L('选择 SQLite 档案','Select SQLite archive'));tools.append(search,E('span','sa-count',`${data.sessions.length} ${L('份档案','archives')}`),importButton,file);box.append(tools);
  const visible=data.sessions.filter(s=>title(s).toLowerCase().includes(filter.trim().toLowerCase()));if(!visible.length)box.append(E('p','sa-empty',data.sessions.length?L('没有匹配的档案。','No matching archives.'):L('尚无独立档案。','No archives yet.')));
  const list=E('div','sa-list');for(const item of visible){const row=E('div','sa-row'),select=E('input','sa-check'),record=E('div','sa-record',title(item)),actions=E('div','sa-actions');select.type='checkbox';select.dataset.action='select';select.dataset.id=item.id;select.checked=selected.has(item.id);select.disabled=!!item.protected;select.setAttribute('aria-label',L('选择 ','Select ')+title(item));record.append(E('small','',`${item.source==='import'?L('导入只读','Imported read only'):L('本机场次','Local session')} · ${phase(item.phase)} · ${size(item.bytes)}${item.protected?' · '+L('当前只读场次，受保护','Current read-only session, protected'):''}`));for(const [action,label] of [['open',L('回访','Review')],['export',L('导出','Export')]]){const b=B(label,action);b.dataset.id=item.id;b.disabled=!!item.invalid;actions.append(b)}row.append(select,record,actions);list.append(row)}box.append(list);
  const deletable=data.sessions.filter(s=>!s.protected).length;const foot=E('div','sa-footer'),del=B(L(`预览删除所选 (${selected.size})…`,`Preview deleting selected (${selected.size})…`),'delete-selected');del.disabled=!selected.size;const clear=B(L(`预览清空全部 ${deletable} 份可删除档案…`,`Preview clearing all ${deletable} deletable archives…`),'clear-sessions');clear.disabled=!deletable;foot.append(del,clear);box.append(foot)
 }
 function renderReview(box){
  box.append(heading(L('只读回访','Read-only review'),L('在记录帧间切换，核对计划、任务实际状态和时间。回访不会改变现场。','Navigate recorded frames to inspect plans, actual task states and time. Review does not change the live session.')));
  if(!review){box.append(E('p','sa-empty',L('从“独立档案”选择一场测试。','Select a session from Archives.')));return}
  const host=E('div','sa-replay');box.append(host);
  if(window.PulseReplay?.mount){window.PulseReplay.mount(host,{...review,loadFrame:async index=>(await call({op:'session-frame',id:reviewId,index})).snapshot},{back:()=>{review=null;go('archives')}})}
  else host.append(E('p','sa-empty',L('回访视图尚未就绪。','The replay view is unavailable.')));
  const foot=E('div','sa-footer');foot.append(B(L('返回档案','Back to archives'),'tab-archives'));box.append(foot)
 }
 function renderTrash(box){
  box.append(heading(L('档案恢复目录','Archive recovery'),L('这里保存已删除的独立场次文件。恢复后会重新进入独立档案列表。','Deleted independent session files are retained here. Recovered files return to Archives.')));
  if(!data.trash.length)box.append(E('p','sa-empty',L('恢复目录为空。','The recovery directory is empty.')));
  const list=E('div','sa-list');for(const item of data.trash){const row=E('div','sa-row'),record=E('div','sa-record',title(item)),actions=E('div','sa-actions');record.append(E('small','',`${phase(item.phase)} · ${size(item.bytes)}`));const b=B(L('恢复档案','Recover archive'),'recover');b.dataset.id=item.id;actions.append(b);row.append(record,actions);list.append(row)}box.append(list)
 }
 function renderStorage(box){
  box.append(heading(L('场次存储概览','Session storage'),L('迁移时请同时保留场次库、目录和备份。导入的档案继续保持只读。','Keep the session databases, catalog and backups together when migrating. Imported archives remain read only.')));
  const s=data.storage||{},card=E('div','sa-card');card.append(E('strong','',`${Number(s.count)||data.sessions.length} ${L('份独立场次文件','independent session files')}`));
  card.append(E('small','',`${L('场次占用','Session bytes')} ${size(s.bytes||0)} · ${L('恢复目录','Recovery')} ${size(s.trashBytes||0)}`));box.append(card)
 }
 function renderPreview(box){
  const result=preview.result,panel=E('div','sa-preview');panel.setAttribute('role','alertdialog');panel.setAttribute('aria-label',L('删除预览','Deletion preview'));
  const recovery=preview.action.endsWith('sessions')||preview.action==='delete-session'?L('被删的档案移入恢复目录，可在“回收站”恢复；导入档案不会恢复在线库。','Deleted archive files move to Recovery and can be restored in Recycle bin; importing an archive does not restore the live database.'):L('服务器先保存完整数据库备份。恢复需由管理员从备份人工提取；导入档案不会恢复在线库。','The server first creates a full database backup. Recovery requires manual extraction by an administrator; importing an archive does not restore the live database.');
  panel.append(E('h3','',L('确认数据删除','Confirm data deletion')),E('p','',`${L('将删除','Will delete')} ${result.count??result.items?.length??0} ${L('项','items')} · ${size(result.bytes)}。${preview.action.startsWith('clear-')?L('范围为全部记录，与搜索条件无关。','Scope includes all records regardless of the search filter.'):''} ${recovery}`));
  const list=E('ul');for(const item of (result.items||[]).slice(0,8))list.append(E('li','',typeof item==='string'?item:title(item)));panel.append(list);if((result.items||[]).length>8)panel.append(E('small','',L(`另有 ${result.items.length-8} 项`,`And ${result.items.length-8} more`)));
  const actions=E('div','sa-actions');actions.append(B(L('取消','Cancel'),'cancel-preview'),B(L('确认删除','Delete confirmed'),'confirm-preview',true));panel.append(actions);box.append(panel)
 }
 async function load(){const result=await call({op:'session-list'});data={sessions:Array.isArray(result.sessions)?result.sessions:[],sources:Array.isArray(result.sources)?result.sources:[],trash:Array.isArray(result.trash)?result.trash:[],storage:result.storage||{}};selected=new Set([...selected].filter(id=>data.sessions.some(s=>s.id===id&&!s.protected)));render()}
 async function download(result){if(!result?.base64||!result?.filename)throw Error(L('导出文件无效','Invalid export file'));if(platform?.desktop){const saved=await platform.run('savearchive',result.base64);if(saved==='saved')notice('SQLite 档案已保存。',false,'SQLite archive saved.');return}
  const binary=atob(result.base64),chunks=[];for(let i=0;i<binary.length;i+=65536){const part=binary.slice(i,i+65536),bytes=new Uint8Array(part.length);for(let j=0;j<part.length;j++)bytes[j]=part.charCodeAt(j);chunks.push(bytes)}const url=URL.createObjectURL(new Blob(chunks,{type:'application/vnd.sqlite3'}));try{const link=E('a');link.href=url;link.download=result.filename;document.body.append(link);link.click();link.remove()}finally{setTimeout(()=>URL.revokeObjectURL(url),60000)}}
 async function importFile(file){if(!file)return;if(!/\.(sqlite|sqlite3|db)$/i.test(file.name))throw Error(L('请选择 SQLite 文件','Choose a SQLite file'));if(file.size>32*1024*1024)throw Error(L('档案不得超过 32 MiB','Archive must not exceed 32 MiB'));const bytes=new Uint8Array(await file.arrayBuffer());if(bytes.length<16||new TextDecoder().decode(bytes.slice(0,16))!=='SQLite format 3\u0000')throw Error(L('文件不是 SQLite 数据库','File is not a SQLite database'));let binary='';for(let i=0;i<bytes.length;i+=32768)binary+=String.fromCharCode(...bytes.subarray(i,i+32768));const result=await call({op:'session-import',filename:file.name,base64:btoa(binary)});await load();if(result.duplicate)notice('相同档案已存在，打开已有档案回访。',false,'This archive already exists. Open the existing copy for review.');else notice('档案已导入，可在只读回访中查看。',false,'Archive imported for read-only review.')}
 async function makePreview(action,ids=[]){const result=await call({op:'session-preview',action,ids});if(!result?.token)throw Error(L('预览校验失败','Preview validation failed'));preview={action,result};render()}
 async function action(name,target){
  if(name.startsWith('tab-')){go(name.slice(4));if(tab==='archives'||tab==='trash'||tab==='storage')await run(load);return}
  if(name==='pick-import'){root.querySelector('.sa-file')?.click();return}
  if(name==='cancel-preview'){preview=null;render();return}
  if(name==='delete-selected'){if(selected.size)await run(()=>makePreview('delete-session',[...selected]));return}
  if(name==='delete-source'){await run(()=>makePreview('delete-source',[target.dataset.sourceId]));return}
  if(name==='clear-sessions'){await run(()=>makePreview('clear-sessions'));return}
  if(name==='clear-sources'){await run(()=>makePreview('clear-sources'));return}
  if(name==='confirm-preview'){const p=preview;if(!p)return;await run(async()=>{await call({op:p.action.startsWith('clear-')?'session-clear':'session-delete',token:p.result.token});preview=null;review=null;await load();if(p.action.endsWith('sessions')||p.action==='delete-session')notice('档案已移入恢复目录，可从回收站恢复。',false,'Archives moved to Recovery and can be restored from Recycle bin.');else notice('记录已删除；可由管理员从完整备份中提取。',false,'Records deleted. An administrator can extract them from a full backup.')});return}
  if(name==='save'){await run(async()=>{await call({op:'session-save',sourceId:target.dataset.sourceId});await load();notice('已保存独立 SQLite 档案。',false,'Independent SQLite archive saved.')});return}
  if(name==='open'){await run(async()=>{const result=await call({op:'session-open',id:target.dataset.id});if(result.readonly!==true||!result.snapshot?.plan)throw Error(L('回访数据无效','Invalid review data'));review=result;reviewId=target.dataset.id;tab='review';render()});return}
  if(name==='export-live'){await run(downloadLive);return}
   if(name==='recover'){await run(async()=>{await call({op:'session-recover',id:target.dataset.id});await load();notice('档案已恢复。',false,'Archive recovered.')});return}
   if(name==='export'||name==='export-source'){await run(async()=>{const key=name==='export'?{id:target.dataset.id}:{sourceId:target.dataset.sourceId};await download(await call({op:'session-export',...key}))})}
 }
 function mount(container,request){root=container;api=request;root.addEventListener('click',e=>{const target=e.target.closest('[data-action]');if(target&&root.contains(target))action(target.dataset.action,target).catch(err=>notice(err.message,true))});root.addEventListener('input',e=>{if(e.target.dataset.action==='search'){filter=e.target.value;const pos=e.target.selectionStart;render();const input=root.querySelector('[data-action=search]');input.focus();input.setSelectionRange(pos,pos)}});root.addEventListener('change',e=>{const t=e.target;if(t.dataset.action==='select'){if(t.checked)selected.add(t.dataset.id);else selected.delete(t.dataset.id);render()}else if(t.dataset.action==='import')run(()=>importFile(t.files?.[0]))});window.addEventListener('pulse-locale',()=>{if(root.dataset.error==='true')message=null;render()});if(!poller)poller=setInterval(()=>{if(root&&!root.hidden&&tab!=='review'&&!busy&&!preview&&!root.contains(document.activeElement))void run(load)},12000);render();return run(load)}
 function setCurrent(x){summary=x;const live=x?.plans?.find(p=>p.kind==='live'),key=live?.sid+':'+live?.rev+':'+live?.lifecycle?.phase;if(root&&tab==='current'&&!busy&&!preview)render();if(root&&key!==lastLiveKey&&!busy){lastLiveKey=key;void run(load)}}
 function refresh(){if(root&&!busy)return run(load)}
 async function downloadLive(){return download(await call({op:'session-export',id:'live'}))}
 function go(next){if(!['current','archives','review','trash','storage'].includes(next))return;tab=next;preview=null;render()}
 function bind(request){api=request}
 async function renderStorageSummary(container){const result=await call({op:'session-list'});data={sessions:result.sessions||[],sources:result.sources||[],trash:result.trash||[],storage:result.storage||{}};container.replaceChildren();renderStorage(container)}
 return {mount,refresh,setCurrent,go,bind,downloadLive,renderStorageSummary};
})();
