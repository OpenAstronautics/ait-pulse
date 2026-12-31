// Synthetic network-form contract; no service, real data, or credentials.
const assert=require('node:assert/strict')
const fs=require('node:fs')
const vm=require('node:vm')
const nodes=new Map(),tabs=new Map(),storage=new Map()
const node=id=>{
 if(!nodes.has(id))nodes.set(id,{value:'',checked:false,hidden:false,textContent:'',classList:{toggle(){}},setAttribute(){},addEventListener(){}})
 return nodes.get(id)
}
for(const id of ['ip','mdns','dns','router'])tabs.set(id,{setAttribute(){},classList:{toggle(){}}})
const context=vm.createContext({
 $:node,I18n:{language:'en'},window:{},
 document:{querySelector:s=>tabs.get(/data-access-tab="([^"]+)/.exec(s)?.[1]),querySelectorAll:()=>[]},
 localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
 text:(id,value)=>node(id).textContent=value
})
vm.runInContext(fs.readFileSync('app/web/intranet.js','utf8'),context)
for(const file of ['app/web/manager.html','user/manager.html']){
 const html=fs.readFileSync(file,'utf8')
 for(const id of ['networkPage','accessModeTabs','accessPanelIp','accessPanelMdns','accessPanelDns','accessPanelRouter','enableIp','enableMdns','enableDns','enableRouter','accessModeFeedback'])
  assert.match(html,new RegExp('id="'+id+'"'),file+' lacks '+id)
}
const run=code=>vm.runInContext(code,context)
for(const id of ['ip','mdns'])node('enable'+id[0].toUpperCase()+id.slice(1)).checked=true
node('label').value='pulse-lab';node('mode').value='ip';node('bind').value='127.0.0.1';node('port').value='8443'
assert.equal(run('validateAccess(accessConfig())'),'')
assert.equal(run('accessConfig().accessModes.mdns.enabled'),true)
run('updateMode()')
assert.match(node('modeHelp').textContent,/only/)
node('enableDns').checked=true;node('domains').value='alpha.example.org\nbeta.example.org'
assert.deepEqual(Array.from(run('accessConfig().accessModes.dns.domains')),['alpha.example.org','beta.example.org'])
assert.equal(run('validateAccess(accessConfig())'),'')
node('enableRouter').checked=true;node('domain').value='alpha.example.org'
assert.match(run('validateAccess(accessConfig())'),/same domain/)
node('domain').value='router.local'
assert.match(run('validateAccess(accessConfig())'),/cannot use .local/)
node('domain').value='router.example.org';node('mode').value='router'
assert.equal(run('validateAccess(accessConfig())'),'')
run('saveAccessDraft()')
node('domain').value='lost';node('enableRouter').checked=false
run('restoreAccessDraft()')
assert.equal(node('domain').value,'router.example.org')
assert.equal(node('enableRouter').checked,true)
run('clearAccessDraft()')
assert.equal(storage.size,0)
node('enableIp').checked=false;node('enableMdns').checked=false;node('enableDns').checked=false;node('enableRouter').checked=false
assert.match(run('validateAccess(accessConfig())'),/at least one/)
console.log('PASS access modes, combined IP/mDNS, DNS conflict, local binding notice, persistent draft')
