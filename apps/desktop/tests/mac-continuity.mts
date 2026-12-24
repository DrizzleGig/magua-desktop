// Invoke with node --import tsx. A fresh OS process owns each device and the service restarts midway.
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {NovelLibrary} from '../../../packages/magua/novel-core/src/store.ts'
import {syncBooks} from '../../../packages/magua/ui/src/client/desk/book-sync.ts'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {service} from '../../companion/account/server.mjs'
import {login} from '../../companion/account/client.mjs'
import {empty,newRoom,today} from '../../companion/friends/library.mjs'
const id=()=>randomUUID().replaceAll('-','')
const blank=(mode='novel')=>({mode,format:1,generation:0,records:[]})
const temp=()=>mkdtempSync(join(tmpdir(),'mg-unified-'))
const fileRef=(root)=>JSON.parse(readFileSync(join(root,'active.json'),'utf8'))
const vault=new Map()
let unlocked=true
const safe={
  isAsyncEncryptionAvailable:async()=>unlocked,
  async encryptStringAsync(text){const key=randomUUID();vault.set(key,text);return Buffer.from(key)},
  async decryptStringAsync(bytes){return {result:vault.get(bytes.toString()),shouldReEncrypt:false}},
}
import {fork} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {writeFileSync} from 'node:fs'
const chat=()=>({...blank('roleplay'),friends:empty()})
// Exercise the transport fields only. No device photo or decoder is involved.
const deskPicture='data:image/jpeg;base64,/9j/2Q=='
const phonePicture='data:image/jpeg;base64,/9j/4AAQ/9k='
if(!process.send){
 const file=join(temp(),'server.sqlite')
 const port=async()=>{const server=service(file,{signup:true}).listen(0,'127.0.0.1');await once(server,'listening');return server}
 let server=await port()
 const pw=randomUUID(),desk=temp()
 try{
   for(const step of ['desk','phone','other-account','second-desk','first-desk']){
     const child=fork(fileURLToPath(import.meta.url),[step],{stdio:['ignore','inherit','inherit','ipc']})
     const closed=once(child,'exit')
     child.send({pw,desk,url:'http://127.0.0.1:'+server.address().port+'/account/v1'})
     const [code]=await closed
     assert.equal(code,0,step)
     console.log(step,'completed and exited')
     if(step==='phone'){
       await new Promise(r=>server.close(r))
       server=await port()
       console.log('independent service reloaded')
     }
   }
 }finally{server.close()}
}else{
 const [{pw,desk,url}]=await once(process,'message')
 process.disconnect()
 const step=process.argv[2]
 if(step==='phone'){
   const phone=await login(url,'winter',pw)
   let data=(await phone.sync(blank(),id)).next
   assert.equal(data.records.length,1)
   const [ch,second]=data.records[0].units
   assert.equal(second.text,'天亮')
   assert.equal(ch.text,'举灯')
   ch.text+='走进雾里。';ch.revision++;ch.notes='补一个声响'
   data.resume={book:data.records[0].id,unit:ch.id,revision:ch.revision,cursor:4}
   await phone.sync(data,id)
   const friends=(await phone.sync(chat(),id)).next
   const r=Object.values(friends.friends.rooms)[0]
   assert.equal(r.memo,'怕冷')
   assert.equal(r.messages.at(-1)[1],'周五带蓝伞')
   assert.equal(friends.friends.nickname,'小舟')
   assert.equal(friends.friends.pics.self,deskPicture)
   assert.deepEqual(friends.friends.drafts,{})
   r.memo+='，约定周末渡河'
   r.remark='撑船的人'
   r.messages.push(['self','周六见',id()])
   friends.friends.nickname='小舟Phone'
   friends.friends.pics.self=phonePicture
   await phone.sync(friends,id)
   console.log('phone verified 2 chapters and changed manuscript, memory, message and profile')
 }else if(step==='other-account'){
   const stranger=await login(url,'north',randomUUID(),true)
   assert.equal(await stranger.sync(blank(),id),null)
   assert.equal(await stranger.sync(chat(),id),null)
 }else{
   const dir=temp(),guest=await desktopSession(dir,undefined,safe,url,'darwin')
   await guest(step==='desk'?'register':'login',{name:'winter',password:pw})
   const ticket=fileRef(dir)
   assert.equal(ticket.protection,'mac-keychain-v1')
   assert.deepEqual(Object.keys(ticket).sort(),['protection','sealed','uid'])
   unlocked=false
   assert.equal(await desktopSession(dir,ticket.uid,safe,url,'darwin'),null)
   assert.deepEqual(fileRef(dir),ticket)
   unlocked=true
   if(step==='first-desk'){
     // The alpha.5 format had an untagged safeStorage blob.
     writeFileSync(join(dir,'active.json'),JSON.stringify({uid:ticket.uid,sealed:ticket.sealed}))
     const read=safe.decryptStringAsync.bind(safe)
     const legacy={...safe,decryptStringAsync:async bytes=>({...await read(bytes),shouldReEncrypt:true})}
     const reopened=await desktopSession(dir,ticket.uid,legacy,url,'darwin')
     assert.equal((await reopened('state')).name,'winter')
     assert.equal(fileRef(dir).protection,'mac-keychain-v1')
     assert.notEqual(fileRef(dir).sealed,ticket.sealed)
     console.log('MAC_LEGACY_TICKET_ROTATION_OK')
   }
   const pc=await desktopSession(dir,ticket.uid,safe,url,'darwin')
   assert.equal((await pc('state')).name,'winter')
   const home=step==='second-desk'?temp():desk
   const index=join(home,'qa-index.json')
   let lib=await NovelLibrary.open(home)
   const store=step==='first-desk'?new Map(JSON.parse(readFileSync(index,'utf8'))):new Map()
 const data={books:{listBooks:()=>lib.listBooks(),listChapters:b=>lib.listChapters(b),readChapter:(b,c)=>lib.readChapter(b,c),createBook:title=>lib.createBook({title}),createChapter:(b,title)=>lib.createChapter(b,{title}),renameChapter:(b,c,title)=>lib.renameChapter(b,c,title),writeChapter:(b,c,content,baseRevision)=>lib.writeChapter(b,c,{content,baseRevision,source:'author'})},
 rename:(b,title)=>lib.renameBook(b,title),store:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)},exchange:d=>pc('sync',d),canApply:()=>true}

   const books=data.books
   const friendsFile=join(home,'qa-chat.json')
   if(step==='desk'){
     const b=await books.createBook('桥边的灯')
     for(const [n,text] of [['岸','举灯'],['舟','天亮']]){
       const c=await books.createChapter(b.id,n)
       await books.writeChapter(b.id,c.id,text,c.revision)
     }
     await syncBooks(data)
     writeFileSync(index,JSON.stringify([...store]))
     const d=chat(),s=d.friends,k=id()
     s.people[k]={name:'林溪',book:'渡',chapter:1,limit:2,max:3,sourceId:'0'.repeat(64),rate:1,day:today()}
     s.rooms[k]=newRoom('林溪',[k]);s.nickname='小舟';s.pics.self=deskPicture;s.drafts[k]='仅本机草稿';s.rooms[k].memo='怕冷';s.rooms[k].messages.push(['self','周五带蓝伞',id()])
     writeFileSync(friendsFile,JSON.stringify((await pc('sync',d)).next))
   }else{
     await syncBooks(data)
     assert.equal((await books.listBooks()).length,1)
     const b=(await books.listBooks())[0]
     const rows=await books.listChapters(b.id)
     assert.equal(rows.length,2)
     assert.equal((await books.readChapter(b.id,rows[0].id)).content,'举灯走进雾里。')
     assert.equal(store.get('magua.author.position.'+rows[0].id),'4')
     const friends=(await pc('sync',step==='first-desk'?JSON.parse(readFileSync(friendsFile,'utf8')):chat())).next.friends
     assert.equal(friends.nickname,'小舟Phone')
     assert.equal(friends.pics.self,phonePicture)
     assert.deepEqual(Object.values(friends.drafts),step==='first-desk'?['仅本机草稿']:[])
     const room=Object.values(friends.rooms)[0]
     assert.equal(room.remark,'撑船的人')
     assert.equal(room.memo,'怕冷，约定周末渡河')
     assert.equal(room.messages.at(-1)[1],'周六见')
     assert.equal((await books.readChapter(b.id,rows[1].id)).content,'天亮')
     if(step==='first-desk'){
       // Both devices start from the same version and edit independently. No writes until reconnect.
       const mobile=await login(url,'winter',pw)
       const remote=(await mobile.sync(blank(),id)).next
       const first=rows[0]
       const phoneChapter=remote.records[0].units[0]
       const onMac='先到渡口的是一匹白马。'
       const onPhone='渡口只剩一只小船。'
       await books.writeChapter(b.id,first.id,onMac,first.revision)
       phoneChapter.text=onPhone
       phoneChapter.revision++
       await assert.rejects(syncBooks({...data,exchange:async()=>{throw Error('offline')}}),/offline/)
       lib=await NovelLibrary.open(home)
       assert.equal((await books.readChapter(b.id,first.id)).content,onMac)
       const uploaded=(await mobile.sync(remote,id)).next
       // A busy editor must defer a merge even after the network is back.
       assert.equal(await syncBooks({...data,canApply:()=>false}),'waiting')
       assert.equal((await books.listChapters(b.id)).length,2)
       assert.equal((await books.readChapter(b.id,first.id)).content,onMac)
       assert.equal(await syncBooks(data),'conflict')
       const cases=await books.listChapters(b.id)
       assert.equal(cases.length,3)
       const alternative=cases.find(c=>c.title.includes('另一台设备的版本'))
       assert(alternative)
       assert.equal((await books.readChapter(b.id,first.id)).content,onMac)
       assert.equal((await books.readChapter(b.id,alternative.id)).content,onPhone)
       await syncBooks(data)
       const returned=(await mobile.sync(uploaded,id)).next
       assert.deepEqual(returned.records[0].units.map(c=>c.text).sort(),[onMac,onPhone,'天亮'].sort())
       await syncBooks(data)
       lib=await NovelLibrary.open(home)
       assert.equal((await books.listChapters(b.id)).length,3)
       assert.equal((await books.readChapter(b.id,first.id)).content,onMac)
       assert.equal((await books.readChapter(b.id,alternative.id)).content,onPhone)
       console.log('MAC_OFFLINE_CONFLICT_EDITOR_DEFERRED_BOTH_COPIES_REOPENED')
     }
     assert.equal((await pc('logout')).restart,true)
     assert.deepEqual(fileRef(dir),{})
     await assert.rejects(pc('sync',chat()),/正在切换账号/u)
     const visitor=await desktopSession(dir,undefined,safe,url,'darwin')
     assert.deepEqual(await visitor('state'),{name:''})
     await assert.rejects(visitor('sync',blank()),/请登录/u)
   }
 }
}
