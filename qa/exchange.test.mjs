import {test} from 'node:test'
import assert from 'node:assert/strict'
import {teamNames,profileFile,readProfile,sequenceFile,readSequence} from '../exchange.js'
const scene={name:'合成场景',model:'M',place:'A',stage:'S',serial:'01',defaultTeam:'样本组B',teamOptions:'样本组B、样本组C',shift:'白班',workspaceName:'试验'}
const task={name:'合成项',team:'样本组B',short:'',note:'',group:'G1',start:480,minutes:90,status:4,done:'yesterday',locked:true}
const plan={sample:false,manual:['b','a'],order:'manual',tasks:[{...task,id:'a',source:1},{...task,id:'b',source:4}],...scene}
test('profile excludes local identifiers and unrelated fields',()=>{
 const doc=profileFile({...scene,id:'internal',address:'private',tasks:[task]})
 assert.deepEqual(readProfile(doc),scene)
 assert.deepEqual(doc.data,scene)
 for(const invalid of [{...doc,version:3},{...doc,data:{...doc.data,token:1}},{...doc,data:{...scene,name:' '}}])assert.throws(()=>readProfile(invalid))
})
test('sequence retains manual order and shared slots but resets execution',()=>{
 const doc=sequenceFile(plan),result=readSequence(doc)
 assert.deepEqual(doc.data.manual,[1,0])
 assert.equal(result.manual[0],result.tasks[1].id)
 assert.notEqual(result.manual[0],'b')
 assert.deepEqual(sequenceFile(result),doc)
 assert.deepEqual(result.tasks.map(t=>[t.status,t.actual,t.done,t.locked]),[[0,'','',false],[0,'','',false]])
 assert(!('place' in doc.data||'status' in doc.data.tasks[0]||'id' in doc.data.tasks[0]))
 assert.throws(()=>readProfile(doc));assert.throws(()=>readSequence(profileFile(scene)))
})
test('reject extra fields, incompatible headers, invalid groups, order and times',()=>{
 for(const mutate of [d=>d.version++,d=>d.data.manual=[1,1],d=>d.data.tasks[1].source=1,d=>d.data.tasks[0].status=4,d=>d.data.tasks[0].start=481,d=>d.data.tasks[0].minutes=-1,d=>d.data.tasks[0].start=1440]){
  const d=sequenceFile(plan);mutate(d);assert.throws(()=>readSequence(d))
 }
})

test('roster is separate from default selections, old profiles remain readable',()=>{
 const doc=profileFile({...scene,teamOptions:'样本组B\n样本组C，样本组C',defaultTeam:''})
 assert.equal(doc.version,2)
 assert.equal(readProfile(doc).defaultTeam,'')
 assert.deepEqual(teamNames(doc.data.teamOptions),['样本组B','样本组C'])
 const {teamOptions,...old}=scene
 assert.equal(readProfile({format:'ait.profile',version:1,data:old}).teamOptions,old.defaultTeam)
 for(const teamOptions of [[],false,'x'.repeat(501),'x\0y'])assert.throws(()=>readProfile({...doc,data:{...doc.data,teamOptions}}))
 assert.throws(()=>readProfile({...doc,version:3}))
 assert(!('teamOptions' in sequenceFile(plan).data))
})

test('synthetic demo scene is a valid standalone profile covering all teams and 5 statuses',async()=>{
 const {readFile}=await import('node:fs/promises')
 const sample=async name=>JSON.parse(await readFile(new URL('../app/samples/demo.'+name,import.meta.url),'utf8'))
 const profile=readProfile(await sample('aitprofile')), rows=await sample('json')
 assert.equal(profile.defaultTeam,'')
 assert.equal(rows.length,16)
 const teams=teamNames(profile.teamOptions)
 assert.deepEqual(teams,['A','B','C','D'])
 assert.deepEqual(new Set(rows.flatMap(r=>r.teams)),new Set(teams))
 assert.deepEqual(new Set(rows.map(r=>r.status)),new Set([0,1,2,3,4]))
 assert.equal(rows.filter(r=>r.group==='G1').length,4)
 assert.deepEqual(rows.filter(r=>r.meta.risk).map(r=>[r.meta.risk.scope,r.meta.risk.teams]),[['all',[]],['selected',['B','C']]])
 assert.deepEqual(rows.filter(r=>r.status===1).map(r=>r.meta.sequenceState),['running','finished'])
 assert.ok(rows.every(r=>/^D\d{2} · /.test(r.name)))
})
