import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {service} from './server.mjs'
import {login as mobile} from './client.mjs'
import {login as desktop} from '../../desktop/resources/companion/account/client.mjs'
import {snapshot} from './deploy/snapshot.mjs'
const id=()=>randomUUID().replaceAll('-','')
const blank=()=>({mode:'novel',records:[]})
const MiB=1024*1024
async function setup(t,delta=false){
 const dir=await mkdtemp(join(tmpdir(),'magua-pages-'))
 const file=join(dir,'books.db')
 let server,port=0
 async function stop(){
   if(!server?.listening)return
   const closed=once(server,'close')
   server.close()
   server.closeAllConnections()
   await closed
 }
 async function start(path=file,pages=true,enableDelta=delta){
   await stop()
   server=service(path,{signup:true,pages,large:true,delta:enableDelta}).listen(port,'127.0.0.1')
   await once(server,'listening')
   port=server.address().port
 }
 await start()
 t.after(stop)
 const url='http://127.0.0.1:'+port+'/account/v1'
 const pass=randomUUID()
 const sign=(fn,register=false)=>fn(url,'paged_books',pass,register,{cache:null})
 const real=globalThis.fetch,log=[]
 let interrupt,before,legacy=false,loseSignup=false
 const auth=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const body=JSON.parse(opts.body)
   assert.ok(url.startsWith('http://127.0.0.1:'))
   if(body.action==='register'||body.action==='login')auth.push(body.action)
  if(before?.(body)){before=null;throw Error('not sent')}
   if(legacy)delete body.delta
   const response=await real(url,legacy?{...opts,body:JSON.stringify(body)}:opts)
   if(loseSignup&&body.action==='register'){
   loseSignup=false
   assert.ok(response.ok)
   await response.arrayBuffer()
   throw new DOMException('no receipt','TimeoutError')
  }
  if(body.mode==='novel'){
     assert.doesNotMatch(opts.body,/测试书|桥下|禁止上传/)
     const down=delta?(await response.clone().arrayBuffer()).byteLength:0
     log.push({stagedKeys:body.action==='novelPut'?body.parts?.map(p=>p[0]):undefined,down,status:response.status,action:body.action,keys:body.keys?.length,offset:body.offset,slot:body.slot,bytes:Buffer.byteLength(opts.body),commit:!!body.data})
     if(interrupt?.(body)){
       interrupt=null
       assert.ok(response.ok)
       await response.arrayBuffer()
       throw Error('interrupted')
     }
   }
   return response
 })
 return {sign,start,stop,dir,file,log,auth,loseSignup(){loseSignup=true},old(value){legacy=value},drop(fn){interrupt=fn},block(fn){before=fn}}
}
function makeBook(count,width){
 const units=Array.from({length:count},(_,i)=>({id:id(),name:'章'+i,notes:'桥下',revision:1,
   text:i+'渡'.repeat(width),history:[],input:'禁止上传',messages:[]}))
 return {id:id(),title:'测试书',current:units[0].id,units}
}
test('paged library survives interruption, reads one chapter and protects stale views',async t=>{
 const h=await setup(t)
 let writer=await h.sign(desktop,true)
 const reader=await h.sign(mobile)
 const db=blank(),book=makeBook(27,320000)
 db.records.push(book)
 const blocks=new Map()
 let proof
 const journal={load:()=>proof,save:value=>{proof=value},transfer:(k,v)=>{
   if(v===undefined)return blocks.get(k)
   if(v===null)blocks.delete(k)
   else blocks.set(k,v)
 }}
 assert.equal(writer.novelPages,true)
 let batches=0
 h.drop(b=>b.action==='novelPut'&&++batches===4)
 await assert.rejects(writer.sync(db,id,journal),/interrupted/)
 assert.equal(await reader.openNovel(),null)
 assert.ok(blocks.get('pages'))
 assert.doesNotMatch(JSON.stringify([...blocks]),/桥下|测试书|渡渡/)
 await h.start()
 writer=await h.sign(desktop)
 h.log.length=0
 const sent=(await writer.sync(db,id,journal)).next
 assert.equal(sent.online.rev,1)
 const rest=h.log.filter(x=>x.action==='novelPut').length
 assert.equal(rest,23)
 assert.equal(blocks.has('pages'),false)
 h.log.length=0
 const view=await reader.openNovel()
 assert.deepEqual(view.books[0].chapters,book.units.map(u=>u.id))
 assert.deepEqual(h.log.map(x=>x.action),['syncNovel'])
 const selected=book.units[14]
 assert.equal((await view.read(book.id,selected.id)).text,selected.text)
 assert.ok(h.log.filter(x=>x.action==='novelRead').every(x=>x.keys===1))
 assert.equal(h.log.filter(x=>x.action==='novelRead').length,2)
 await assert.rejects(view.read(id(),selected.id))
 t.diagnostic(JSON.stringify({chapters:27,committedAfterRestart:rest,selectedBlocks:2,characters:selected.text.length}))
 const change=sent.records[0].units[12]
 change.text='桥下又来了一只船'
 change.revision++
 h.log.length=0
 h.drop(b=>!!b.data)
 await assert.rejects(writer.sync(sent,id,journal),/interrupted/)
 assert.equal((await writer.sync(sent,id,journal)).next.online.rev,2)
 assert.equal(h.log.filter(x=>x.action==='novelPut').length,1)
 await assert.rejects(view.read(book.id,selected.id))
 h.log.length=0
 let received=0
 h.drop(b=>b.action==='novelRead'&&++received===7)
 await assert.rejects(reader.sync(blank(),id,journal),/interrupted/)
 const partial=h.log.filter(x=>x.action==='novelRead').slice(0,6)
 assert.equal(partial.length,6)
 assert.ok(blocks.has('r5'))
 h.log.length=0
 const resumed=await h.sign(mobile)
 const pulled=(await resumed.sync(blank(),id,journal)).next
 assert.equal(h.log.find(x=>x.action==='novelRead').offset,2*MiB)
 assert.equal(blocks.has('r5'),false)
 t.diagnostic(JSON.stringify({priorBlocks:6,remaining:h.log.filter(x=>x.action==='novelRead').length}))
 assert.equal(pulled.records[0].units.length,27)
 assert.equal(pulled.records[0].units[12].text,change.text)
 assert.equal(pulled.records[0].units[14].text,selected.text)
 assert.equal(pulled.records[0].units[14].input,'')
 await h.stop()
 const snap=join(h.dir,'snap')
 await snapshot('create',h.file,snap)
 await h.start(await snapshot('restore',snap,join(h.dir,'restore')),false)
 const restored=await h.sign(mobile)
 assert.equal(restored.novelPages,true)
 const current=await restored.openNovel()
 assert.equal((await current.read(book.id,change.id)).text,change.text)
})

test('a migrated directory with hundreds of legacy references reads in batches, and a small device skips the bodies',async t=>{
 const h=await setup(t)
 const src=await h.sign(desktop,true)
 const dst=await h.sign(mobile)
 const db=blank()
 const book=makeBook(260,665)
 db.records.push(book)
 const prior=(await src.sync(db,id)).next
 const next=prior.records[0].units[0]
 next.text='灯'.repeat(8300000)
 next.revision++
 const sent=await src.sync(prior,id)
 assert.equal(sent.next.online.rev,2)
 h.log.length=0
 await assert.rejects(dst.sync(blank(),id,{maxBytes:8*MiB}),{code:'NOVEL_DEVICE_LIMIT'})
 assert.equal(h.log.filter(x=>x.action==='novelRead').length,0)
 const copy=(await dst.sync(blank(),id)).next
 assert.equal(copy.records[0].units.length,260)
 assert.equal(copy.records[0].units[0].text,next.text)
 assert.equal(copy.records[0].units[259].text,book.units[259].text)
 const reads=h.log.filter(x=>x.action==='novelRead')
 assert.ok(reads.length<40&&reads.some(r=>r.keys===259))
 t.diagnostic(JSON.stringify({oldRefs:259,requests:reads.length}))
})

test('an unsent staged batch still uploads after restart',async t=>{
 const h=await setup(t),first=await h.sign(desktop,true)
 const db=blank(),book=makeBook(27,320000)
 db.records.push(book)
 const blocks=new Map()
 const journal={load:()=>undefined,save:()=>{},transfer:(k,v)=>{
   if(v===undefined)return blocks.get(k)
   if(v===null)blocks.delete(k)
   else blocks.set(k,v)
 }}
 let sent=0
 h.block(r=>r.action==='novelPut'&&++sent===4)
 await assert.rejects(first.sync(db,id,journal),/not sent/)
 await h.start()
 const next=await h.sign(desktop)
 h.log.length=0
 await next.sync(db,id,journal)
 assert.ok(h.log.some(r=>r.action==='novelHave'))
 assert.equal(h.log.filter(r=>r.action==='novelPut').length,24)
 const view=await (await h.sign(mobile)).openNovel()
 assert.ok((await view.read(book.id,book.units[3].id)).text===book.units[3].text)
})

test('长章只上传和下载改变的加密段，拒绝旧写入，重启和快照可独立还原',async t=>{
 const h=await setup(t,true)
 let writer=await h.sign(desktop,true)
 const reader=await h.sign(mobile)
 const db=blank(),book=makeBook(2,100)
 db.records.push(book)
 const unit=book.units[0]
 unit.text=Array.from({length:25},(_,i)=>String.fromCharCode(0x4e00+i).repeat(131071)+'😀').join('')+'\r\n终'
 unit.history=['禁止上传']
 const origin=unit.text
 const blocks=new Map()
 let proof
 const journal={load:()=>proof,save:v=>{proof=v},transfer:(k,v)=>{
   if(v===undefined)return blocks.get(k)
   if(v===null)blocks.delete(k)
   else blocks.set(k,v)
 }}
 const traffic=()=>h.log.reduce((sum,x)=>sum+x.bytes+x.down,0)
 const sent=(await writer.sync(db,id,journal)).next
 const first=traffic()
 const peer=(await reader.sync(blank(),id)).next
 assert.equal(peer.records[0].units[0].input,'')
 assert.ok(peer.records[0].units[0].text===origin)
 const u=sent.records[0].units[0]
 const at=origin.length>>1
 u.text=origin.slice(0,at)+'江流入海'+origin.slice(at)
 u.revision++
 h.log.length=0
 h.drop(b=>b.action==='novelPut')
 await assert.rejects(writer.sync(sent,id,journal),/interrupted/)
 const initial=traffic()
 const puts=h.log.filter(x=>x.action==='novelPut').length
 assert.equal(puts,1)
 assert.doesNotMatch(JSON.stringify([...blocks]),/江流入海|禁止上传/)
 await h.start()
 writer=await h.sign(desktop)
 h.log.length=0
 h.drop(b=>!!b.data)
 await assert.rejects(writer.sync(sent,id,journal),/interrupted/)
 assert.equal(h.log.filter(x=>x.action==='novelPut').length,0)
 const recovered=(await writer.sync(sent,id,journal)).next
 assert.equal(recovered.online.rev,2)
 assert.equal(recovered.records[0].units.length,2)
 const changed=initial+traffic()
 assert.ok(changed<first/5)
 h.log.length=0
 const pulled=(await reader.sync(peer,id)).next
 const down=traffic()
 assert.ok(down<first/5)
 assert.ok(pulled.records[0].units[0].text===u.text)
 assert.ok(pulled.records[0].units[0].history.includes(origin))
 assert.equal(h.log.filter(x=>x.action==='novelRead').length,1)
 t.diagnostic(JSON.stringify({first,changed,down,chars:origin.length}))
 h.old(true)
 await assert.rejects(reader.sync(pulled,id),/保留/)
 assert.equal(h.log.at(-1).status,426)
 h.old(false)
 const mark=pulled.records[0].units[0]
 mark.text='新开头'+mark.text
 mark.revision++
 h.log.length=0
 const back=(await reader.sync(pulled,id)).next
 assert.ok(traffic()<first/4)
 const other=(await writer.sync(recovered,id)).next
 assert.ok(other.records[0].units[0].text===mark.text)
 const stale=await writer.openNovel()
 const target=back.records[0].units[0]
 target.notes='更正批注'
 target.revision++
 h.log.length=0
 await reader.sync(back,id)
 assert.ok(traffic()<100000)
 await assert.rejects(stale.read(book.id,unit.id))
 await h.stop()
 const snap=join(h.dir,'delta-snap')
 await snapshot('create',h.file,snap)
 await h.start(await snapshot('restore',snap,join(h.dir,'delta-restore')),false,false)
 const restored=await h.sign(mobile)
 const open=await restored.openNovel()
 const actual=await open.read(book.id,unit.id)
 assert.ok(actual.text===mark.text)
 assert.equal(actual.notes,'更正批注')
})

test('长章暂存之后换阅读章不重发，正文或批注改变不能沿用旧回执',async t=>{
 const h=await setup(t,true)
 const blocks=new Map(),journal={load:()=>undefined,save:()=>{},transfer:(key,value)=>{
   if(value===undefined)return blocks.get(key)
   if(value===null)blocks.delete(key)
   else blocks.set(key,value)
 }}
 const db=blank(),book=makeBook(2,350000)
 db.records=[book]
 const author=await h.sign(desktop,true)
 h.drop(body=>body.action==='novelPut')
 await assert.rejects(author.sync(db,id,journal),/interrupted/)
 const firstUpload=h.log.find(x=>x.action==='novelPut')
 const staged=firstUpload.bytes
 assert.ok(firstUpload.stagedKeys.length)
 book.current=book.units[1].id
 db.resume={book:book.id,unit:book.current,cursor:333,revision:1}
 await h.start()
 const next=await h.sign(mobile)
 h.log.length=0
 h.drop(body=>body.action==='novelPut')
 await assert.rejects(next.sync(db,id,journal),/interrupted/)
 assert.ok(h.log.some(x=>x.action==='novelHave'))
 const secondUpload=h.log.find(x=>x.action==='novelPut')
 assert.ok(secondUpload.stagedKeys.length)
 assert.ok(secondUpload.stagedKeys.every(key=>!firstUpload.stagedKeys.includes(key)))
 book.units[0].notes='改过的批注'
 h.log.length=0
 h.drop(body=>body.action==='novelPut')
 await assert.rejects(next.sync(db,id,journal),/interrupted/)
 assert.ok(!h.log.some(x=>x.action==='novelHave'))
 book.units[0].text+='新结尾'
 book.units[0].revision++
 h.log.length=0
 const written=await next.sync(db,id,journal)
 assert.ok(!h.log.some(x=>x.action==='novelHave'))
 assert.equal(written.next.online.rev,1)
 const reader=await h.sign(desktop)
 const recovered=(await reader.sync(blank(),id)).next
 assert.equal(recovered.resume.cursor,333)
 assert.equal(recovered.records[0].units[0].text===book.units[0].text,true)
 assert.equal(recovered.records[0].units[0].notes,book.units[0].notes)
 assert.equal(recovered.records[0].current,book.current)
 t.diagnostic(JSON.stringify({staged,positionOnlyReused:true,changedRevalidated:true}))
})

test('跨月离线续写：暂存过期后重登，提交回执丢失，再冷开只保留最新一份',async t=>{
  const h=await setup(t,true)
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const blocks=new Map()
  let proof
  const journal={load:()=>proof,save:v=>{proof=v},transfer:(k,v)=>{
    if(v===undefined)return blocks.get(k)
    if(v===null)blocks.delete(k)
    else blocks.set(k,v)
  }}
  const reopen=async(client,shelf,receipt)=>{
    for(let i=0;i<5;i++){
      const result=await client.sync(shelf,id,receipt)
      if(!result)return shelf
      shelf=result.next
      if(!result.retry)return shelf
    }
    assert.fail('unexpected retry loop')
  }
  const db=blank(),book=makeBook(2,32)
  db.records.push(book)
  const chapter=book.units[0]
  chapter.text=Array.from({length:10},(_,i)=>String.fromCharCode(21000+i).repeat(131071)+'🌙').join('')+'\r\n'
  const writer=await h.sign(desktop,true)
  h.drop(r=>r.action==='novelPut')
  await assert.rejects(writer.sync(db,id,journal),/interrupted/)
  const initial=structuredClone(db)
  now+=9*86400000
  await h.start()
  await assert.rejects(writer.sync(db,id,journal),{code:'ACCOUNT_REAUTH_REQUIRED'})
  assert.deepEqual(db,initial)
  assert.equal(writer.reauthRequired,true)
  const signed=await h.sign(desktop)
  h.drop(r=>r.action==='syncNovel'&&r.data)
  await assert.rejects(signed.sync(db,id,journal),/interrupted/)
  assert.ok(proof)
  const first=await reopen(await h.sign(mobile),blank())
  assert.ok(first.records[0].units[0].text===chapter.text)
  now+=31*86400000
  chapter.text+='离线又写了一段。'
  chapter.revision++
  db.resume={book:book.id,unit:chapter.id,revision:chapter.revision,cursor:chapter.text.length}
  await h.start()
  blocks.clear()
  const recovered=await reopen(await h.sign(desktop),structuredClone(db),journal)
  const peer=await reopen(await h.sign(mobile),first)
  assert.equal(peer.records[0].units.length,2)
  assert.equal(peer.records.length,1)
  assert.ok(peer.records[0].units[0].text===chapter.text)
  assert.equal(peer.resume.cursor,chapter.text.length)
  assert.equal(recovered.records[0].units[0].input,'禁止上传')
  assert.equal(peer.records[0].units[0].input,'')
  assert.equal(peer.online.rev,2)
  // Both devices continue separately across another ticket expiry.
  now+=12*86400000
  const phoneUnit=peer.records[0].units[1],pcUnit=recovered.records[0].units[0]
  phoneUnit.text+='山下的船';phoneUnit.revision++
  pcUnit.text+='城里的风';pcUnit.revision++
  const mobileClient=await h.sign(mobile)
  const uploaded=await reopen(mobileClient,peer)
  const fresh=await reopen(await h.sign(desktop),recovered,journal)
  const reread=await reopen(mobileClient,uploaded)
  for(const copy of [fresh,reread]){
    assert.equal(copy.records[0].units.length,2)
    assert.ok(copy.records[0].units[0].text.endsWith('城里的风'))
    assert.ok(copy.records[0].units[1].text.endsWith('山下的船'))
  }
})

// iPhone 20016 encountered a timeout after registration. Simulate both
// outcomes. Only an explicit sign-in confirms identity in the public clients.
for(const [name,create,other] of [['desktop',desktop,mobile],['mobile',mobile,desktop]]){
 test(name+' registration timeout never replays signup or writes a shelf before confirmed sign-in',async t=>{
  const h=await setup(t,true)
  h.block(request=>request.action==='register')
  await assert.rejects(h.sign(create,true),/not sent/)
  await assert.rejects(h.sign(create))
  assert.deepEqual(h.auth,['register','login'])
  assert.equal(h.log.length,0)
  h.loseSignup()
  await assert.rejects(h.sign(create,true),{name:'TimeoutError'})
  assert.deepEqual(h.auth,['register','login','register'])
  assert.equal(h.log.length,0)
  await h.start()
  const writer=await h.sign(create)
  assert.deepEqual(h.auth,['register','login','register','login'])
  assert.equal(await writer.openNovel(),null)
  const shelf=blank(),book=makeBook(2,133)
  shelf.records.push(book)
  const sent=(await writer.sync(shelf,id)).next
  assert.equal(sent.online.rev,1)
  const peer=await h.sign(other)
  const pulled=(await peer.sync(blank(),id)).next
  assert.equal(pulled.records.length,1)
  assert.deepEqual(pulled.records[0].units.map(x=>x.text),book.units.map(x=>x.text))
  assert.ok(pulled.records[0].units.every(x=>!x.input))
 })
}

test('a lost desktop commit followed by phone edits and a month offline preserves both continuations exactly once',async t=>{
  const h=await setup(t,true)
  let now=Date.now()
  t.mock.method(Date,'now',()=>now)
  const settle=async (client,shelf)=>{
    for(let i=0;i<6;i++){
      const out=await client.sync(shelf,id)
      if(!out)return shelf
      shelf=out.next
      if(!out.retry&&!out.conflict)return shelf
    }
    assert.fail('sync did not settle')
  }
  const owner=await h.sign(desktop,true)
  const db=blank(),book=makeBook(2,8)
  db.records.push(book)
  const start='夏日🌙\r\n'.repeat(180000)
  book.units[0].text=start
  const home=await settle(owner,db)
  const unit=home.records[0].units[0]
  unit.text+='桥上。';unit.revision++
  h.drop(r=>r.action==='syncNovel'&&r.data)
  await assert.rejects(owner.sync(home,id),/interrupted/)
  await h.start()
  const phone=await h.sign(mobile)
  const view=await settle(phone,blank())
  const onPhone=view.records[0].units[0]
  assert.ok(onPhone.text===unit.text)
  onPhone.text+='回信。';onPhone.revision++
  view.resume={book:book.id,unit:onPhone.id,revision:onPhone.revision,cursor:onPhone.text.length}
  await settle(phone,view)
  unit.text+='归船。';unit.revision++
  now+=31*86400000
  await h.start()
  await assert.rejects(owner.sync(home,id),{code:'ACCOUNT_REAUTH_REQUIRED'})
  const resumed=await settle(await h.sign(desktop),structuredClone(home))
  const remote=await settle(await h.sign(mobile),blank())
  const twice=await settle(await h.sign(desktop),resumed)
  for(const result of [remote,twice]){
    const rows=result.records[0].units
    assert.equal(rows.length,3)
    for(const end of ['回信。','归船。'])assert.equal(rows.filter(v=>v.text===start+'桥上。'+end).length,1)
    assert.equal(rows.filter(v=>v.text===book.units[1].text).length,1)
  }
  assert.ok(remote.records[0].units.every(v=>!v.input))
})
