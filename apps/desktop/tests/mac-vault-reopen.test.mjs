// Run with node --import tsx --test. Synthetic data only, using the on-disk Mac preview layout.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {once} from 'node:events'
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {service} from '../../companion/account/server.mjs'
import {login} from '../../companion/account/client.mjs'
import {newRoom,empty,prompt,today} from '../../companion/friends/library.mjs'
import {forget} from '../../companion/friends/growth.mjs'
import {desktopSession} from '../resources/companion/account/session.mjs'
import {macAccountId} from '../src/mac-workspace-command.ts'
import {openMacProfile,MacAccountTransition} from '../src/mac-account-lifecycle.ts'
import {NovelLibrary} from '../../../packages/magua/novel-core/src/store.ts'
import {syncBooks} from '../../../packages/magua/ui/src/client/desk/book-sync.ts'

const id=()=>randomUUID().replaceAll('-','')
const digest=value=>createHash('sha256').update(value).digest('hex')
const chat=()=>({format:1,generation:0,mode:'roleplay',records:[],friends:empty()})
const read=file=>JSON.parse(readFileSync(file,'utf8'))

test('the same writer reopens the same book and private friend after lock, revocation and sign-out',async t=>{
  const root=mkdtempSync(join(tmpdir(),'mac-vault-'))
  const base=join(root,'Magua Mac 2 Preview Accounts')
  const file=join(base,'active.json')
  const guestRoot=join(root,'Magua Mac 2 Preview','registry')
  const store=new Map()
  const safe={
    locked:false,
    async isAsyncEncryptionAvailable(){return !this.locked},
    async encryptStringAsync(text){const handle=id();store.set(handle,text);return Buffer.from(handle)},
    async decryptStringAsync(bytes){return {result:store.get(bytes.toString()),shouldReEncrypt:false}}
  }
  const server=service(join(root,'local.sqlite'),{signup:true}).listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url='http://127.0.0.1:'+server.address().port+'/account/v1'
  const credentials={name:'winter_qa',password:randomUUID()}
  const resume=async(show=assert.fail)=>{
    const uid=macAccountId(file)
    const p=await openMacProfile({file,uid,unreadable:false,show,
      open:report=>desktopSession(base,uid,safe,url,'darwin',report)})
    assert.equal(p.kind,'opened')
    return p.session
  }
  const switchAccount=(pc,command,body)=>new MacAccountTransition().run({
    confirm:async()=>true,current:()=>true,freeze:async()=>true,
    change:()=>pc(command,body),resume:async()=>{},restart:()=>{}
  })
  assert.deepEqual(await switchAccount(await resume(),'register',credentials),{restart:true})
  const uid=macAccountId(file)
  const own=join(base,uid,'registry','workspaces')
  const books=join(own,'ws-novel')
  const role=join(own,'ws-roleplay','friends')
  const index=join(books,'test-index.json')
  const localChat=join(role,'friends.json')
  mkdirSync(role,{recursive:true})
  mkdirSync(books,{recursive:true})
  let pc=await resume()
  let lib=await NovelLibrary.open(books)
  const sync=async()=>{
    const storage=existsSync(index)?read(index):{}
    return syncBooks({books:{
      listBooks:()=>lib.listBooks(),listChapters:b=>lib.listChapters(b),
      readChapter:(b,c)=>lib.settleChapter(b,c),
      createBook:title=>lib.createBook({title}),createChapter:(b,title,syncReceipt)=>lib.createChapter(b,{title,syncReceipt}),
      writeChapter:(b,c,content,baseRevision)=>lib.writeChapter(b,c,{content,baseRevision,source:'author'}),
      renameChapter:(b,c,title)=>lib.renameChapter(b,c,title)},
      rename:(b,title)=>lib.renameBook(b,title),exchange:d=>pc('sync',d),canApply:()=>true,
      store:{getItem:key=>storage[key]??null,setItem:(key,value)=>{storage[key]=value;writeFileSync(index,JSON.stringify(storage))}}
    })
  }
  const story=await lib.createBook({title:'渡口来信'})
  const body='灯下有人等船，雪落在屋檐。\n'.repeat(12000)
  const chapters=[]
  for(const title of ['雪桥','灯塔']){
    const c=await lib.createChapter(story.id,{title})
    chapters.push(c.id)
    await lib.writeChapter(story.id,c.id,{content:title+body,baseRevision:c.revision,source:'author'})
  }
  await sync()
  const who=id(),pin=id()
  const profile=chat()
  const f=profile.friends
  f.nickname='执笔人'
  f.people[who]={name:'林溪',book:'渡口来信',chapter:1,limit:2,max:2,day:today(),rate:1,sourceId:'c'.repeat(64)}
  f.rooms[who]=newRoom('林溪',[who])
  const room=f.rooms[who]
  room.remark='老同学'
  room.memo='一起等船'
  room.messages=[['self','我喜欢桃花糖',pin],[who,'听到了',id()],['self','下周再见',id()]]
  room.pins=[pin]
  const draft='雪还没停\n\n记得带上伞。\n'
  f.drafts[who]=draft
  const saved=await pc('sync',profile)
  writeFileSync(localChat,JSON.stringify(saved.next))
  const peer=await login(url,credentials.name,credentials.password,false,{cache:null})
  const phone=(await peer.sync(chat(),id)).next
  assert.equal(phone.friends.drafts[who],undefined)
  assert.equal(phone.friends.rooms[who].remark,'老同学')
  forget(phone.friends.rooms[who],pin)
  phone.friends.rooms[who].memo='周五一起等船'
  phone.friends.nickname='岸上的人'
  await peer.sync(phone,id)
  const credential=readFileSync(file)
  const before=digest(readFileSync(localChat))
  safe.locked=true
  pc=await resume(async box=>{
    assert.match(box.detail,/钥匙串/)
    assert(credential.equals(readFileSync(file)))
    assert.equal(digest(readFileSync(localChat)),before)
    safe.locked=false
    return {response:0}
  })
  await peer.revokeOthers()
  await assert.rejects(pc('sync',read(localChat)),{code:'ACCOUNT_REAUTH_REQUIRED'})
  await assert.rejects(switchAccount(pc,'login',{...credentials,password:randomUUID()}),/密码/)
  assert(credential.equals(readFileSync(file)))
  assert.equal(digest(readFileSync(localChat)),before)
  assert.deepEqual(await switchAccount(pc,'login',credentials),{restart:true})
  assert.equal(macAccountId(file),uid)
  pc=await resume()
  const refreshed=await pc('sync',read(localChat))
  assert(refreshed?.next)
  writeFileSync(localChat,JSON.stringify(refreshed.next))
  const verifyFriend=(friends,local)=>{
    assert.deepEqual(Object.keys(friends.people),[who])
    assert.deepEqual(Object.keys(friends.rooms),[who])
    const current=friends.rooms[who]
    assert.equal(friends.people[who].book,'渡口来信')
    assert.equal(current.remark,'老同学')
    assert.equal(current.memo,'周五一起等船')
    assert.equal(friends.nickname,'岸上的人')
    assert.equal(friends.drafts[who],local?draft:undefined)
    assert(current.forgotten.includes(pin))
    assert(!current.pins?.includes(pin))
    assert.doesNotMatch(prompt(friends,who,who,current.messages),/桃花糖/)
  }
  verifyFriend(read(localChat).friends,true)
  assert.deepEqual(await switchAccount(pc,'logout'),{restart:true})
  assert.equal(macAccountId(file),undefined)
  const guest=await resume()
  await assert.rejects(guest('sync',chat()),/请登录/)
  assert.deepEqual(await guest('state'),{name:''})
  const visitor=await NovelLibrary.open(join(guestRoot,'workspaces','ws-novel'))
  assert.deepEqual(await visitor.listBooks(),[])
  assert(!existsSync(join(guestRoot,'workspaces','ws-roleplay','friends','friends.json')))
  assert(!existsSync(join(books,'friends','friends.json')))
  assert.deepEqual(await switchAccount(guest,'login',credentials),{restart:true})
  assert.equal(macAccountId(file),uid)
  pc=await resume()
  const started=performance.now()
  lib=await NovelLibrary.open(books)
  assert.deepEqual((await lib.listBooks()).map(b=>b.id),[story.id])
  assert.deepEqual((await lib.listChapters(story.id)).map(c=>c.id),chapters)
  const first=await lib.settleChapter(story.id,chapters[0])
  assert.equal(digest(first.content),digest('雪桥'+body))
  const elapsed=performance.now()-started
  await lib.writeChapter(story.id,chapters[0],{content:first.content+'又落了一层雪。',baseRevision:first.revision,source:'author'})
  await sync()
  const latest=await peer.sync({mode:'novel',format:1,generation:0,records:[]},id)
  assert.equal(latest.next.records.length,1)
  assert.equal(latest.next.records[0].units.length,2)
  assert.equal(digest(latest.next.records[0].units[0].text),digest('雪桥'+body+'又落了一层雪。'))
  assert.equal(digest(latest.next.records[0].units[1].text),digest('灯塔'+body))
  const finalChat=await pc('sync',read(localChat))
  verifyFriend((finalChat?.next??read(localChat)).friends,true)
  const cold=await login(url,credentials.name,credentials.password,false,{cache:null})
  verifyFriend((await cold.sync(chat(),id)).next.friends,false)
  t.diagnostic('same ids, 2 chapters, 1 friend, local multiline draft, remote withdrawal, '+(body.length*2+4)+' characters, library reopen and first chapter '+Math.round(elapsed)+' ms')
})
