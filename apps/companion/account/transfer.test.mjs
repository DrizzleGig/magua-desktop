import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {service} from './server.mjs'
import {login as phone,project} from './client.mjs'
import {login as desktop} from '../../desktop/resources/companion/account/client.mjs'
import {snapshot} from './deploy/snapshot.mjs'

const id=()=>randomUUID().replaceAll('-','')
const MiB=1024*1024
const blank=()=>({mode:'novel',records:[]})
function shelf(size){
 const unit={id:id(),name:'初章',notes:'灯笼',text:'',revision:1,history:[],input:'未发草稿',messages:[]}
 const book={id:id(),title:'江边卫城',current:unit.id,units:[unit,{...unit,id:id(),name:'次章',text:'并肩前行'}]}
 const db={mode:'novel',records:[book]}
 const left=size-Buffer.byteLength(JSON.stringify(project(db)))
 unit.text='桥'.repeat(Math.floor(left/3))+'x'.repeat(left%3)
 assert.equal(Buffer.byteLength(JSON.stringify(project(db))),size)
 return db
}
function receipt(){
 let proof
 const blocks=new Map()
 return {load:()=>proof,save:value=>{proof=value},transfer:(slot,value)=>{
   if(value===undefined)return blocks.get(slot)
   if(value===null)blocks.delete(slot)
   else blocks.set(slot,value)
 },blocks}
}
async function host(t){
 const dir=await mkdtemp(join(tmpdir(),'magua-transfer-'))
 const path=join(dir,'account.db')
 let port=0,server
 async function stop(){
   if(!server?.listening)return
   const closed=once(server,'close')
   server.close()
   server.closeAllConnections()
   await closed
 }
 async function start(db=path,large=true){
   await stop()
   server=service(db,{signup:true,large}).listen(port,'127.0.0.1')
   server.prependListener('request',(_req,res)=>res.setHeader('Connection','close'))
   await once(server,'listening')
   port=server.address().port
 }
 t.after(stop)
 await start()
 const url='http://127.0.0.1:'+port+'/account/v1'
 const password=randomUUID()
 const sign=(fn,create=false)=>fn(url,'author10',password,create,{cache:null})
 return {dir,path,url,sign,start,stop,password}
}
function watch(t){
 const real=globalThis.fetch,log=[]
 let interrupt,intercept
 t.mock.method(globalThis,'fetch',async(url,options)=>{
   const body=JSON.parse(options.body)
   assert.ok(url.startsWith('http://127.0.0.1:'))
   if(body.mode==='novel'){
     assert.ok(!/江边卫城|未发草稿|桥桥|灯笼/.test(options.body))
     log.push({action:body.action,slot:body.slot,offset:body.offset,commit:!!body.data,bytes:Buffer.byteLength(options.body)})
     if(intercept)intercept(body)
   }
   const response=await real(url,options)
   if(interrupt?.(body)){
     interrupt=null
     assert.equal(response.status,200)
     await response.arrayBuffer()
     throw Error('interrupted after receipt')
   }
   return response
 })
 return {log,clear(){log.length=0},drop(fn){interrupt=fn},inspect(fn){intercept=fn},
   sent:()=>log.filter(r=>r.slot!==undefined).map(r=>r.slot),
   received:()=>log.filter(r=>r.offset!==undefined).map(r=>r.offset)}
}
async function settle(client,db,journal){
 for(let i=0;i<5;i++){
   const r=await client.sync(db,id,journal)
   if(!r)return db
   db=r.next
   if(!r.retry)return db
 }
 assert.fail('account did not converge')
}

test('large chapter survives a service restart, device revocation, interrupted download and backup restore',async t=>{
 const h=await host(t)
 const left=await h.sign(desktop,true)
 const right=await h.sign(phone)
 const trace=watch(t),up=receipt(),down=receipt()
 const book=shelf(9*MiB+1)
 trace.drop(body=>body.slot===2)
 await assert.rejects(left.sync(book,id,up),/interrupted/)
 assert.deepEqual(trace.sent(),[0,1,2])
 assert.equal(book.online,undefined)
 assert.equal(await right.sync(blank(),id),null)
 assert.ok(!JSON.stringify(up.blocks.get('up')).includes('桥桥'))
 await h.start()
 await right.revokeOthers()
 await assert.rejects(left.sync(book,id,up),{code:'ACCOUNT_REAUTH_REQUIRED'})
 const again=await h.sign(desktop)
 trace.clear()
 const saved=await settle(again,book,up)
 assert.equal(saved.online.rev,1)
 const slots=trace.sent()
 let ticket
 await desktop(h.url,'author10',h.password,false,{cache:null,protect:async value=>{ticket=value}})
 delete ticket.novelLarge
 const old={mode:'novel',action:'syncNovel',token:ticket.token}
 for(const extra of [{base:0},{base:1,inspect:true},{base:1,data:'A'.repeat(80),parts:[]}]){
   const res=await fetch(h.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...old,...extra})})
   assert.equal(res.status,426)
   assert.deepEqual(await res.json(),{code:'NOVEL_LARGE_REQUIRED'})
 }
 const cached09=await desktop(h.url,'author10','',false,{cache:null,resume:ticket})
 assert.equal(cached09.novelLarge,false)
 if(process.platform==='win32'){
   assert.deepEqual(await cached09.sync({mode:'novel',windowsCheck:1},id),{checkedRevision:1})
   assert.equal(cached09.novelLarge,true)
 }
 assert.equal(slots[0],3)
 assert.ok(slots.every((slot,i)=>slot===i+3))
 assert.equal(up.blocks.size,0)
 const maxBody=Math.max(...trace.log.map(row=>row.bytes))
 assert.ok(maxBody<1.1*MiB)
 const empty=blank()
 trace.drop(body=>body.action==='novelRead'&&body.offset===2*MiB)
 const reader=await h.sign(phone)
 await assert.rejects(reader.sync(empty,id,down),/interrupted/)
 assert.deepEqual(empty,blank())
 assert.equal(down.blocks.size,2)
 await h.start()
 trace.clear()
 const reopened=await h.sign(phone)
 let peer=await settle(reopened,empty,down)
 assert.equal(trace.received()[0],2*MiB)
 assert.equal(down.blocks.size,0)
 assert.deepEqual(project(peer),project(book))
 assert.equal(peer.records[0].units[0].input,'')
 t.diagnostic(JSON.stringify({bytes:9*MiB+1,blocks:slots.length+3,resumedAt:slots[0],readOffset:trace.received()[0],maxBody}))
 trace.clear()
 peer.records[0].units[1].text='改短章'
 peer.records[0].units[1].revision++
 peer=await settle(reopened,peer,down)
 const back=await settle(again,saved,up)
 assert.deepEqual(project(back),project(peer))
 assert.equal(trace.sent().length,0)
 assert.equal(trace.received().length,1)
 assert.ok(Math.max(...trace.log.map(row=>row.bytes))<8192)
 await snapshot('create',h.path,join(h.dir,'backup'))
 const restored=await snapshot('restore',join(h.dir,'backup'),join(h.dir,'restored'))
 await h.start(restored,false)
 const fresh=await h.sign(phone)
 assert.deepEqual(project(await settle(fresh,blank(),down)),project(peer))
})

test('a changed local revision never uses stale staging, and a lost final reply never repeats an upload',async t=>{
 const h=await host(t),left=await h.sign(phone,true),right=await h.sign(desktop)
 const trace=watch(t),up=receipt(),local=shelf(2*MiB)
 trace.drop(body=>body.slot===0)
 await assert.rejects(left.sync(local,id,up),/interrupted/)
 const unit=local.records[0].units[1]
 unit.text='断开后修改'
 unit.revision++
 trace.clear()
 trace.drop(body=>body.action==='syncNovel'&&body.data)
 await assert.rejects(left.sync(local,id,up),/interrupted/)
 assert.equal(trace.sent()[0],0)
 const peer=await settle(right,blank())
 assert.equal(peer.records[0].units[1].text,'断开后修改')
 const renewed=await h.sign(phone)
 trace.clear()
 unit.text='落库后继续'
 unit.revision++
 const me=await settle(renewed,local,up)
 const remote=await settle(right,peer)
 assert.deepEqual(project(remote),project(me))
 assert.equal(remote.records[0].units.length,2)
 assert.equal(trace.sent().length,0)
 assert.equal(remote.online.rev,2)
})

test('an unfinished staged upload cannot overwrite a concurrent revision',async t=>{
 const h=await host(t),left=await h.sign(desktop,true),right=await h.sign(phone)
 const trace=watch(t),up=receipt()
 let staged
 trace.inspect(body=>{if(body.chunk)staged={...body}})
 trace.drop(body=>body.slot===0)
 const book=shelf(2*MiB)
 await assert.rejects(left.sync(book,id,up),/interrupted/)
 const post=async body=>fetch(h.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 const auth=await (await post({action:'register',name:'separate10',password:randomUUID()})).json()
 assert.deepEqual((await (await post({...staged,chunk:undefined,token:auth.token})).json()).slots,[])
 assert.equal((await post({...staged,mode:'roleplay'})).status,400)
 assert.equal((await post({...staged,slot:staged.count})).status,400)
 const other=await settle(right,shelf(2000))
 assert.equal((await post(staged)).status,409)
 const merged=await settle(left,book,up)
 assert.equal(merged.records.length,2)
 // Book order follows the device's local shelf. Compare each book by its stable ID.
 const byId=db=>new Map(project(db).books.map(b=>[b.id,b]))
 assert.deepEqual(byId(await settle(right,other)),byId(merged))
})

test('24 MiB plus one UTF-8 byte stays local before any request',async t=>{
 const h=await host(t),client=await h.sign(phone,true)
 const trace=watch(t)
 const db=shelf(24*MiB+1)
 await assert.rejects(client.sync(db,id),{code:'NOVEL_SHELF_LIMIT'})
 assert.equal(trace.log.length,0)
 assert.equal(db.online,undefined)
})

test('large capabilities stay inside the offline ticket and corrupt staging is never committed',async t=>{
 const h=await host(t)
 let ticket
 const cache=async(_key,value)=>{
   if(value===undefined)return ticket
   ticket=value
 }
 await phone(h.url,'author10',h.password,true,{cache,remember:true})
 assert.deepEqual(Object.keys(ticket).sort(),['cipher','salt','uid'])
 const offline=await phone(h.url,'author10',h.password,false,{cache,offline:true})
 assert.equal(offline.novelLarge,true)
 const db=shelf(1300000)
 const trace=watch(t)
 let final
 const post=body=>fetch(h.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 trace.inspect(body=>{if(body.tag&&body.data)final=body})
 trace.drop(body=>body.slot===0)
 const up=receipt()
 await assert.rejects(offline.sync(db,id,up),/interrupted/)
 const stale=up.blocks.get('up')
 stale.raw=stale.raw.slice(1)
 trace.clear()
 const saved=await settle(offline,db,up)
 assert.ok(trace.sent().includes(0))
 const remote=await settle(await h.sign(desktop),blank())
 assert.deepEqual(project(saved),project(remote))
 assert.equal(final.base,0)
 const rejected=await post({...final,base:1})
 assert.equal(rejected.status,409)
 assert.equal(await offline.sync(saved,id,up),null)
})
