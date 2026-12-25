import React from 'react'
import {createRoot} from 'react-dom/client'
import {flushSync} from 'react-dom'
import {ToolTitleBar,attachDesktop,showDock,populateMenu,WindowControls,AboutPanel,RecordList,ThemePicker,desktopThemes,applyDesktopTheme} from '@ait/ait-ui'
import {observeSystemColor,captionActions,bindWindowCaption,roleActions,bindTitleRegion,windowAdapter,parseDuration,formatDuration,scopedId} from '@ait/ait-sdk'
import '@ait/ait-ui/desktop.css'
import './dialogs.css'
export {dialog,ask} from './dialogs.js'
import meta from './release.json'
const roots=new WeakMap()
function mount(el,child){
 if(!roots.has(el))roots.set(el,createRoot(el))
 flushSync(()=>roots.get(el).render(child))
}
const labels={system:'跟随系统',light:'浅色',dark:'深色',nasa:'NASA Punk',oled:'OLED 黑'}
const themes=desktopThemes.map(id=>[id,labels[id]])
const path=location.pathname.slice(1),detail=path==='about'?window.__PULSE_TOOL:null,manager=path==='manager'||(detail&&!detail.board),direct=['standalone','boardprefs'].includes(path)||detail?.board
const profile=manager?'管理端':direct?'独立看板':path==='board'?'内置大厅':'指挥端'
const version=meta.version
const collection='https://github.com/OpenAstronautics/AITSoftwareCollection'
function ProductAbout({close,open}){
 const [more,show]=React.useState(false)
 const edition=manager?((detail?detail.service:document.getElementById('elevate'))?'系统服务 · 管理端':'用户会话 · 注销将中断服务'):profile
 const product='AIT Pulse'+(manager?' Server':direct?' Board':'')
 const facts=[['构建',meta.build],['界面设计','AIT Meridian · 子午线'],['桌面组件',meta.ui],['平台适配',meta.sdk],['连接协议','Pulse LAN 1'],['工作库 / 进度','v2 / Pulse2'],['第三方许可','安装目录 THIRD-PARTY.txt']]
 if(more)return <div className="meridian-meta"><button className="about-back" onClick={()=>show(false)}>‹　返回关于</button>
  <AboutPanel name={product} version={version} edition={edition+'　·　Windows x64'} facts={facts} copy={s=>navigator.clipboard.writeText(s)} close={close}/></div>
 return <section className="meridian-about">
  <div className="product-id"><img width="84" height="84" src="/icon.svg" alt=""/>
  <h1>{product}</h1><div className="version-number">v{version}</div></div>
  <div className="product-links"><span>GitHub · AIT Software Collection</span>
  <a href={collection} target="_blank" rel="noopener noreferrer" onClick={open?e=>{e.preventDefault();open()}:undefined}>{collection} ↗</a>
  <span>软件许可</span><strong>Apache-2.0</strong></div>
  <div className="about-actions"><button onClick={()=>show(true)}>详细信息　›</button></div>
 </section>
}
function about(el,close,open){
 mount(el,<ProductAbout close={close} open={open}/>)
}
function info(){
 const el=document.createElement('dialog');el.className='aboutWindow';document.body.append(el)
 el.onclose=()=>{roots.get(el)?.unmount();el.remove()}
 about(el,()=>el.close());el.showModal()
}
function chrome(el,run,maximized){mount(el,<WindowControls invoke={run} maximized={maximized}/>)}
function records(el,items,action){mount(el,<RecordList items={items} action={action}/>)}
function skin(el,value,onChange){mount(el,<ThemePicker labels={labels} value={value} onChange={onChange}/>)}
function caption(el,run,maximized,title){
 mount(el,<ToolTitleBar caption={title} icon="/icon.svg" invoke={run} maximized={maximized}/>)
}
export {teamNames,profileFile,readProfile,readSequence,sequenceFile} from "./exchange.js"
export {caption,captionActions,bindWindowCaption,attachDesktop,showDock,populateMenu,roleActions,bindTitleRegion,chrome,skin,about,info,records,themes,version,windowAdapter,observeSystemColor,applyDesktopTheme,parseDuration,formatDuration,scopedId}


import {AssistantPanel,DockTabs} from "@ait/ait-ui"
import {createAssistantSession,fitWindow,assistantProviders} from "@ait/ait-sdk"
function Conversation({session,labels,prefix,options}){
 const snapshot=React.useSyncExternalStore(session.subscribe,session.getSnapshot)
 return <AssistantPanel {...snapshot} {...options} prefix={prefix} labels={labels} allowContext allowRemote
   error={snapshot.error?(({model:labels.missingModel,endpoint:labels.invalidAddress,credential:labels.missingKey})[snapshot.error]||labels.error):undefined}
   onSend={session.send} onCancel={session.cancel} onClear={session.clear}/>
}
function assistant(el,session,labels,prefix,options){mount(el,<Conversation options={options} session={session} labels={labels} prefix={prefix}/>)}
function dockTabs(el,props){mount(el,<DockTabs {...props}/>)}
function release(el){roots.get(el)?.unmount();roots.delete(el)}
export {assistantProviders,createAssistantSession,assistant,dockTabs,release,fitWindow}
