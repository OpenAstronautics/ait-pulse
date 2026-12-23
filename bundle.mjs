import {build} from 'vite'
import fs from 'node:fs'
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'))
const pkg=json('package.json')
for(const path of ['host/Cargo.toml','host/tauri.conf.json','app/server.py','user/server.py','app/center.py','app/web/manager.html','user/manager.html','PulseService.cs','setup.nsi','package.py']){
 const text=fs.readFileSync(path,'utf8')
 if(!text.includes(pkg.version)||/\b0\.3\.\d+\b/.test(text))throw Error('Product version mismatch: '+path)
}
const meta={version:pkg.version,build:process.env.PULSE_BUILD||'local-dev',ui:json('node_modules/@ait/ait-ui/package.json').version,sdk:json('node_modules/@ait/ait-sdk/package.json').version}
fs.writeFileSync('release.json',JSON.stringify(meta))
await build({configFile:false,define:{"process.env.NODE_ENV":JSON.stringify("production")},build:{outDir:'app/web',emptyOutDir:false,lib:{entry:'desktop.jsx',formats:['iife'],name:'AIT',fileName:()=> 'shared.js',cssFileName:'shared'},target:'es2020'}})

