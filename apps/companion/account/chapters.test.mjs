import {test} from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {service} from './server.mjs'
import {login as phone,project} from './client.mjs'
import {login as desktop} from '../../desktop/resources/companion/account/client.mjs'
import {snapshot} from './deploy/snapshot.mjs'

const id=()=>randomUUID().replaceAll('-','')
const blank=()=>({mode:'novel',format:1,generation:0,records:[]})
function manuscript(count=2,length=34){
 const units=Array.from({length:count},(_,i)=>({
   id:id(),name:'桥边第'+(i+1)+'章',text:'渡'.repeat(length)+'第'+i+'页',notes:'灯笼',revision:1,
   history:['本机废稿'],input:'未发草稿',proposal:'候选不出端',messages:[['self','私人对话']],
 }))
 const book={id:id(),title:'江岸纪事',current:units[0].id,source:'本地原作',units}
 return {...blank(),records:[book],resume:{book:book.id,unit:units[0].id,revision:1,cursor:1}}
}
const unit=(db,n=0)=>db.records[0].units[n]
function change(db,n,text){
 const u=unit(db,n)
 u.text=text
 u.revision++
 if(db.resume?.unit===u.id)db.resume.revision=u.revision
}
async function start(t,chapters=true,db=':memory:'){
 const server=service(db,{signup:true,chapters}).listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 async function stop(){
   if(!server.listening)return
   const closed=once(server,'close')
   server.close()
   server.closeAllConnections()
   await closed
 }
 t.after(stop)
 return {url,stop}
}
async function users(t,split=true,db){
 const {url,stop}=await start(t,split,db)
 const password=randomUUID()
 const left=await desktop(url,'author09',password,true,{cache:null})
 const right=await phone(url,'author09',password,false,{cache:null})
 return {url,password,left,right,stop}
}
async function settle(client,db,journal){
 for(let i=0;i<5;i++){
   const result=await client.sync(db,id,journal)
   if(!result)return db
   db=result.next
   if(!result.retry)return db
 }
 assert.fail('sync did not settle')
}
function wire(t){
 const fetchOriginal=globalThis.fetch,log=[]
 let drop=false,mutate,hook
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   const body=JSON.parse(options.body)
   assert.ok(url.startsWith('http://127.0.0.1:'))
   if(body.mode==='novel'){
     for(const word of ['桥边第','江岸纪事','灯笼','本地原作','渡渡渡','本机废稿','未发草稿','私人对话','候选不出端'])
       assert.ok(!options.body.includes(word))
     log.push({action:body.action,base:body.base,write:!!body.data,bytes:Buffer.byteLength(options.body),
       parts:body.parts?.filter(e=>e.length===2).length,requested:body.keys?.length})
     if(hook&&body.action==='novelParts'){
       const fn=hook;hook=undefined
       await fn()
     }
   }
   const response=await fetchOriginal(url,options)
   if(drop&&body.data){
     drop=false
     assert.equal(response.status,200)
     await response.json()
     throw Error('reply lost')
   }
   if(mutate&&body.action==='novelParts'){
     const result=await response.json()
     const fn=mutate
     mutate=undefined
     fn(result)
     return Response.json(result)
   }
   return response
 })
 return {log,clear(){log.length=0},drop(){drop=true},corrupt(fn){mutate=fn},interleave(fn){hook=fn}}
}

test('240 chapters: one edit sends one chapter, manual position sends none, both devices agree',async t=>{
 const {left,right}=await users(t)
 const trace=wire(t)
 const initial=manuscript(240,4675)
 const a=await settle(left,initial)
 const first=trace.log.find(x=>x.write)
 assert.equal(first.parts,240)
 const b=await settle(right,blank())
 assert.deepEqual(project(b),project(a))
 assert.equal(b.records[0].source,'')
 assert.equal(unit(b).history.length,0)
 assert.equal(unit(b).input,'')
 assert.equal(unit(b).proposal,null)
 assert.equal(unit(b).messages.length,0)
 trace.clear()
 change(a,226,unit(a,226).text.replace('渡','桥'))
 const edited=await settle(left,a)
 const write=trace.log.find(x=>x.write)
 assert.equal(write.parts,1)
 assert.ok(write.bytes<first.bytes/10)
 const peer=await settle(right,b)
 assert.deepEqual(project(peer),project(edited))
 assert.deepEqual(trace.log.filter(x=>x.requested).map(x=>x.requested),[1])
 trace.clear()
 peer.records[0].current=unit(peer,140).id
 peer.resume={book:peer.records[0].id,unit:unit(peer,140).id,revision:1,cursor:777}
 const moved=await settle(right,peer)
 const position=trace.log.find(x=>x.write)
 assert.equal(position.parts,0)
 assert.ok(position.bytes<first.bytes/10)
 const restored=await settle(left,edited)
 assert.equal(restored.resume.cursor,777)
 assert.deepEqual(project(restored),project(moved))
 assert.equal(trace.log.some(x=>x.requested),false)
 assert.equal(await left.sync(restored,id),null)
 t.diagnostic(JSON.stringify({characters:initial.records[0].units.reduce((n,u)=>n+u.text.length,0),
   firstBytes:first.bytes,oneChapterBytes:write.bytes,positionBytes:position.bytes,
   extraChaptersForPosition:0,chapters:restored.records[0].units.length}))
})

test('different chapters and fields merge, simultaneous prose edits retain a real fork',async t=>{
 const {left,right}=await users(t)
 let a=await settle(left,manuscript()),b=await settle(right,blank())
 change(a,0,'甲的段落')
 change(b,1,'乙的段落')
 unit(b).notes='乙的批注'
 a=await settle(left,a)
 b=await settle(right,b)
 a=await settle(left,a)
 assert.deepEqual(project(a),project(b))
 assert.equal(unit(a).text,'甲的段落')
 assert.equal(unit(a).notes,'乙的批注')
 assert.equal(unit(a,1).text,'乙的段落')
 change(b,0,'乙的分歧')
 change(a,0,'甲的分歧')
 b=await settle(right,b)
 const conflict=await left.sync(a,id)
 assert.equal(conflict.conflict,true)
 a=await settle(left,conflict.next)
 b=await settle(right,b)
 assert.deepEqual(project(a),project(b))
 assert.deepEqual(new Set(a.records[0].units.map(u=>u.text)),new Set(['乙的分歧','甲的分歧','乙的段落']))
})

test('lost split receipt survives a restart, revoked credentials and a further offline edit',async t=>{
 const {left,right,url,password}=await users(t)
 const a=await settle(left,manuscript())
 let b=await settle(right,blank())
 const trace=wire(t)
 let checkpoint
 const journal={load:()=>checkpoint,save:value=>{checkpoint=value}}
 change(a,1,'已经到桥边')
 trace.drop()
 await assert.rejects(left.sync(a,id,journal),/reply lost/)
 assert.ok(checkpoint&&checkpoint.length<2048&&!checkpoint.includes('已经到桥边'))
 const reboot=structuredClone(a)
 change(reboot,1,'已经到桥边，等你。')
 await right.revokeOthers()
 await assert.rejects(left.sync(reboot,id,journal),{code:'ACCOUNT_REAUTH_REQUIRED'})
 const again=await desktop(url,'author09',password,false,{cache:null,expectedUid:left.uid})
 trace.clear()
 const next=await again.sync(reboot,id,journal)
 assert.equal(next.conflict,false)
 assert.equal(next.next.records[0].units.length,2)
 assert.equal(trace.log.some(x=>x.write),false)
 const saved=await settle(again,next.next,journal)
 assert.deepEqual(trace.log.filter(x=>x.write).map(x=>x.parts),[1])
 b=await settle(right,b)
 assert.equal(unit(b,1).text,'已经到桥边，等你。')
 assert.deepEqual(project(b),project(saved))
})

for(const scenario of ['position','both moved','remote edit','no proof']){
 test('lost chapter reply across a newer position update and login / '+scenario,async t=>{
   const {left:peer,right:author,url,password}=await users(t)
   const initial=manuscript()
   if(scenario==='position')delete initial.resume
   const a=await settle(author,initial)
   let b=await settle(peer,blank())
   const trace=wire(t)
   let saved
   const journal={load:()=>saved,save:v=>{saved=v}}
   change(a,0,'靠岸了')
   trace.drop()
   await assert.rejects(author.sync(a,id,journal),/reply lost/)
   assert.ok(saved.length<2048&&!saved.includes('靠岸了'))
   const offline=structuredClone(a)
   change(offline,0,'靠岸了，灯亮了')
   b=await settle(peer,b)
   assert.equal(unit(b,0).text,'靠岸了')
   if(scenario==='remote edit')change(b,0,'另一台设备改写了结尾')
   b.records[0].current=unit(b,1).id
   b.resume={book:b.records[0].id,unit:unit(b,1).id,revision:unit(b,1).revision,cursor:1}
   b=await settle(peer,b)
   assert.equal(b.online.rev,a.online.rev+2)
   if(scenario==='no proof')saved=undefined
   await peer.revokeOthers()
   const again=await phone(url,'author09',password,false,{cache:null,expectedUid:author.uid})
   trace.clear()
   const next=await again.sync(offline,id,journal)
   assert.equal(trace.log.some(x=>x.write),false)
   const fork=scenario==='remote edit'||scenario==='no proof'
   assert.equal(next.conflict,fork)
   const list=next.next.records[0].units
   assert.equal(list.length,fork?3:2)
   assert.equal(list[0].text,'靠岸了，灯亮了')
   if(fork)assert.equal(list[2].text,unit(b,0).text)
   else {
     assert.equal(next.next.resume?.unit,scenario==='position'?unit(b,1).id:offline.resume.unit)
     const stored=await settle(again,next.next,journal)
     const remote=await settle(peer,b)
     assert.equal(unit(remote,0).text,'靠岸了，灯亮了')
     assert.deepEqual(project(remote),project(stored))
   }
 })
}
test('an incomplete, substituted or stale download never changes the caller’s book',async t=>{
 const {left,right}=await users(t)
 let a=await settle(left,manuscript())
 const b=await settle(right,blank())
 change(a,0,'甲')
 change(a,1,'乙')
 a=await settle(left,a)
 const before=structuredClone(b)
 const trace=wire(t)
 for(const mutate of [
   r=>{delete r.parts[Object.keys(r.parts)[0]]},
   r=>{const [x,y]=Object.keys(r.parts);r.parts[x]=r.parts[y]},
   r=>{r.rev++},
 ]){
   trace.corrupt(mutate)
   await assert.rejects(right.sync(b,id),{code:'NOVEL_PART_INVALID'})
   assert.deepEqual(b,before)
 }
 trace.interleave(async()=>{
   change(a,0,'另一台再次编辑')
   a=await settle(left,a)
 })
 await assert.rejects(right.sync(b,id))
 assert.deepEqual(b,before)
 assert.deepEqual(project(await settle(right,b)),project(a))
})

async function request(url,body,status){
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 assert.equal(response.status,status)
 return response.json()
}

test('migrate a legacy shelf once, refuse stale clients, reopen a complete backup without tickets',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'magua-split-test-'))
 const db=join(dir,'vault.sqlite')
 const old=await users(t,false,db)
 const original=await settle(old.left,manuscript())
 await old.stop()
 const {url,stop}=await start(t,true,db)
 let ticket
 const pc=await desktop(url,'author09',old.password,false,{cache:null,protect:async value=>{ticket=value}})
 assert.equal(ticket.novelSync,2)
 const legacy={action:'sync',token:ticket.token,mode:'novel'}
 const prior=await request(url,{...legacy,base:0},200)
 const fresh=await settle(pc,blank())
 assert.deepEqual(project(fresh),project(original))
 assert.equal(fresh.online.rev,1)
 const partial=structuredClone(fresh)
 partial.records[0].units.pop()
 await assert.rejects(pc.sync(partial,id),{code:'NOVEL_PART_INVALID'})
 const damaged=structuredClone(fresh)
 damaged.online.hashes={}
 change(damaged,0,'待核对的本机内容')
 await assert.rejects(pc.sync(damaged,id),/旧书架版本/)
 assert.deepEqual(await request(url,{...legacy,base:0},200),prior)
 change(fresh,1,'分章后第一笔')
 const updated=await settle(pc,fresh)
 assert.equal(updated.online.rev,2)
 for(const fields of [{base:0},{base:1,data:prior.data},{base:2,data:prior.data}]){
   assert.deepEqual(await request(url,{...legacy,...fields},426),{code:'NOVEL_UPGRADE_REQUIRED'})
 }
 assert.deepEqual(await request(url,{...legacy,action:'syncRoleplay',mode:'roleplay',base:0},200),{rev:0})
 delete ticket.novelSync
 const resumed=await desktop(url,'author09','',false,{resume:ticket,cache:null})
 assert.deepEqual(project(await settle(resumed,original)),project(updated))
 await snapshot('create',db,join(dir,'backup'))
 await stop()
 const restored=await snapshot('restore',join(dir,'backup'),join(dir,'restored'))
 const paused=await start(t,false,restored)
 await request(paused.url,{...legacy,base:0},401)
 const reader=await phone(paused.url,'author09',old.password,false,{cache:null})
 const recovered=await settle(reader,blank())
 assert.deepEqual(project(recovered),project(updated))
 assert.equal(recovered.online.rev,2)
})

test('split protocol rejection and missing base metadata cannot trigger a blind rewrite',async t=>{
 const {left}=await users(t)
 const db=await settle(left,manuscript())
 change(db,1,'只有本地有的编辑')
 const before=structuredClone(db),calls=[]
 let status=400
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const body=JSON.parse(opts.body)
   calls.push([body.action,!!body.data])
   return Response.json({rev:1},{status})
 })
 for(status of [400,426]){
   await assert.rejects(left.sync(db,id),{code:'NOVEL_PROTOCOL_UNAVAILABLE'})
 }
 status=200
 await assert.rejects(left.sync(db,id),{code:'NOVEL_PART_INVALID'})
 assert.deepEqual(calls,Array(3).fill(['syncNovel',false]))
 assert.deepEqual(db,before)
})

test('another account cannot fetch a chapter and an invalid write cannot publish half a shelf',async t=>{
 const {left,right,url}=await users(t)
 const other=await request(url,{action:'register',name:'other09',password:randomUUID()},200)
 const real=globalThis.fetch
 let sent
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const body=JSON.parse(opts.body)
   if(body.action==='syncNovel'&&body.data&&!sent)sent=body
   return real(url,opts)
 })
 const saved=await settle(left,manuscript())
 const key=sent.parts[0][0]
 const query={action:'novelParts',mode:'novel',base:1,keys:[key]}
 await request(url,{...query,token:other.token},409)
 await request(url,{...query,token:sent.token,mode:'roleplay'},400)
 await request(url,{...sent,base:1,parts:[sent.parts[0],[key]]},400)
 await request(url,{...sent,base:1,parts:[[key,sent.parts[1][1]]]},400)
 await request(url,{...sent,base:1,parts:[['A'.repeat(43)+'=']]},409)
 const partial=structuredClone(saved)
 partial.records[0].units.pop()
 await assert.rejects(left.sync(partial,id),{code:'NOVEL_PART_INVALID'})
 const peer=await settle(right,blank())
 assert.equal(peer.online.rev,1)
 assert.deepEqual(project(peer),project(saved))
})

test('Windows probes and automatic browsing stay read only, manual position reaches a phone',
 {skip:process.platform!=='win32'},async t=>{
 const {left,right}=await users(t)
 const saved=await settle(left,manuscript())
 const trace=wire(t)
 saved.resume.cursor=3
 assert.equal(await left.sync({...saved,windowsAutomatic:true},id),null)
 assert.deepEqual(await left.sync({mode:'novel',windowsCheck:1},id),{checkedRevision:1})
 assert.equal(trace.log.some(r=>r.write),false)
 assert.equal(trace.log.every(r=>r.action==='syncNovel'),true)
 await settle(left,saved)
 assert.deepEqual(trace.log.filter(r=>r.write).map(r=>r.parts),[0])
 assert.equal((await settle(right,blank())).resume.cursor,3)
})

test('oversize UTF-8 projection is rejected before even probing on a phone',async t=>{
 const {right}=await users(t)
 const trace=wire(t)
 const db=manuscript(1,1)
 const left=8*1024*1024-Buffer.byteLength(JSON.stringify(project(db)))+1
 unit(db).text+='渡'.repeat(Math.floor(left/3))+'x'.repeat(left%3)
 assert.equal(Buffer.byteLength(JSON.stringify(project(db))),8388609)
 await assert.rejects(right.sync(db,id),{code:'NOVEL_SHELF_LIMIT'})
 assert.equal(trace.log.length,0)
 assert.equal(db.online,undefined)
})

test('a concurrent write between the probe and commit keeps both chapters',async t=>{
 const {left,right}=await users(t)
 const a=await settle(left,manuscript())
 let b=await settle(right,blank())
 change(a,0,'电脑的新开头')
 change(b,1,'手机的新结尾')
 const real=globalThis.fetch
 let race=true
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const body=JSON.parse(opts.body)
   if(race&&body.action==='syncNovel'&&body.data){
     race=false
     b=await settle(right,b)
     assert.equal(b.online.rev,2)
   }
   return real(url,opts)
 })
 const local=await settle(left,a)
 const remote=await settle(right,b)
 assert.equal(race,false)
 assert.equal(local.online.rev,3)
 assert.deepEqual(project(remote),project(local))
 assert.deepEqual(local.records[0].units.map(u=>u.text),['电脑的新开头','手机的新结尾'])
})
