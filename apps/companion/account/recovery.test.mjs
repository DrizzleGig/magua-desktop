/** Offline mixed-client regression. The old id is deliberately retained for rollback and group references. */
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {login} from './client.mjs'
import {service} from './server.mjs'
import {login as desktop} from '../../desktop/resources/companion/account/client.mjs'
import {empty,newRoom,prompt,today} from '../friends/library.mjs'
import {recoverFriends} from '../friends/recovery.mjs'
import {backup,openBackup} from '../friends/backup.mjs'
import {forget} from '../friends/growth.mjs'
import {phoneChat} from '../friends/phone-chat.mjs'

const id=()=>randomUUID().replaceAll('-','')
const blank=()=>({mode:'roleplay',records:[],generation:0,format:1})
function fixture(){
 const a=id(),b=id(),m=id(),n=id(),reply=id(),tail=id()
 const f=empty(),r=newRoom('青舟',[a])
 const profile={name:'青舟',book:'合成故事',day:today(),chapter:1,max:3,limit:3,rate:1,sourceId:'b'.repeat(64)}
 f.people[a]={...profile}
 f.people[b]={...profile}
 r.learning='begin'
 r.messages=[['self','我喜欢梨子',m],[a,'好',reply],['self','我喜欢荔枝',n],['self','记得我喜欢什么吗',tail]]
 r.pins=[m,n]
 f.rooms[a]=r
 f.rooms[b]={...structuredClone(r),members:[b],name:'青舟 · 另一台设备',
   messages:r.messages.map(([who,text,mid])=>[who===a?b:who,text,mid])}
 forget(r,m)
 forget(f.rooms[b],n)
 return {f,a,b,m,n,tail}
}
function verify(f){
 for(const [k,r] of Object.entries(f.rooms)){
   assert.equal(r.forgotten.length,2)
   assert.equal(r.pins?.length||0,0)
   assert.doesNotMatch(prompt(f,k,k,r.messages),/梨子|荔枝/)
   assert.equal(r.messages.filter(line=>/梨子|荔枝/.test(line[1])).length,2)
 }
}
test('a legacy copy keeps both raw records but only one contact is listed, even after reimport',()=>{
 const {f,a,b,m,n,tail}=fixture()
 const original=structuredClone(f)
 const {state,folded}=recoverFriends(f)
 assert.deepEqual(f,original)
 assert.deepEqual([...folded],[[b,a]])
 verify(state)
 assert.equal(recoverFriends(state).state,state)
 const client=phoneChat({chatDevice:{[a]:{quotes:{[tail]:n}},[b]:{quotes:{[tail]:m}}}})
 for(const k of [a,b])assert.equal(client.context(k,state.rooms[k],state.people),'')
 const restored=recoverFriends(openBackup(backup(state),id))
 verify(restored.state)
 assert.equal(restored.folded.size,1)
})
test('separate messages, sources, identities, groups and genuinely forked histories stay separate',()=>{
 for(const scenario of ['different text','speaker','message id','source','labels','branch','card','ambiguous']){
   const {f,a,b}=fixture()
   const x=f.rooms[a],y=f.rooms[b]
   if(scenario==='different text')y.messages[2][1]='不同事实'
   if(scenario==='speaker')y.messages[1][0]='self'
   if(scenario==='message id')y.messages[1][2]=id()
   if(scenario==='source')f.people[b].sourceId='c'.repeat(64)
   if(scenario==='labels')y.name=x.name
   if(scenario==='branch'){x.messages.push(['self','甲',id()]);y.messages.push(['self','乙',id()])}
   if(scenario==='card')y.card={universe:'au'}
   if(scenario==='ambiguous'){
     const other=id()
     f.people[other]={...f.people[a]}
     f.rooms[other]={...structuredClone(x),members:[other]}
   }
   const result=recoverFriends(f)
   assert.equal(result.state,f,scenario)
   assert.equal(result.folded.size,0,scenario)
 }
})
test('a second draft, user setting, longer copy or group membership prevents hiding a contact',()=>{
 for(const scenario of ['draft','quote','memo','group','extra','remark','reading']){
   const {f,a,b}=fixture()
   if(scenario==='draft')f.drafts[b]='未发送'
   if(scenario==='memo')f.rooms[b].memo='另一个约定'
   if(scenario==='group')f.rooms[id()]=newRoom('同学群',[a,b])
   if(scenario==='extra')f.rooms[b].messages.push(['self','续聊',id()])
   if(scenario==='remark')f.rooms[b].remark='独立备注'
   if(scenario==='reading')f.people[b].chapter=2
   const device=scenario==='quote'?{[b]:{draft:'ref'}}:{}
   const {folded,state}=recoverFriends(f,device)
   assert.equal(folded.size,0,scenario)
   assert.equal(state.rooms[a].forgotten.length,2)
   assert.equal(state.rooms[b].forgotten.length,2)
 }
})
test('a newer conversation on the original does not resurrect its copy or consume a divergent reply',()=>{
 const {f,a,b}=fixture()
 f.rooms[a].messages.push(['self','继续',id()])
 const {state,folded}=recoverFriends(f)
 assert.equal(folded.get(b),a)
 state.rooms[b].messages.push(['self','改走另一路',id()])
 assert.equal(recoverFriends(state).folded.size,0)
})
test('multiple copies converge in one pass independent of traversal order',()=>{
 const {f,a,b,tail}=fixture(),k=id()
 f.people[k]={...f.people[b]}
 const copy=structuredClone(f.rooms[b])
 copy.members=[k]
 copy.messages[1][0]=k
 copy.forgotten=[tail]
 f.rooms[k]=copy
 for(const rows of [Object.entries(f.rooms),Object.entries(f.rooms).reverse()]){
   const result=recoverFriends({...f,rooms:Object.fromEntries(rows)})
   assert.equal(result.folded.size,2)
   for(const r of Object.values(result.state.rooms))assert.deepEqual(r.forgotten,result.state.rooms[a].messages.filter(m=>m[0]==='self').map(m=>m[2]))
   assert.equal(recoverFriends(result.state).state,result.state)
 }
})
test('desktop and mobile retain both withdrawals after upload, sign-out, and another login',async t=>{
 const server=service(':memory:',{signup:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 const pwd=randomUUID()
 const pc=await desktop(url,'offline02',pwd,true,{cache:null})
 const {f}=fixture()
 const before=structuredClone(f)
 const saved=await pc.sync({...blank(),friends:f},id)
 assert.equal(saved.updated,true)
 assert.deepEqual(before,f)
 verify(saved.next.friends)
 assert.equal(await pc.sync(saved.next,id),null)
 await pc.logout()
 const phone=await login(url,'offline02',pwd,false,{cache:null})
 const cold=await phone.sync(blank(),id)
 verify(cold.next.friends)
 assert.equal(recoverFriends(cold.next.friends).folded.size,1)
 assert.equal(await phone.sync(cold.next,id),null)
})

function mobileExchange(src,env,run){
 const storage=src.indexOf('let localPages')
 const select=src.indexOf('async function selectPage(',storage)
 assert.ok(storage>0&&select>storage)
 const editing=src.indexOf('let writingPage,')
 const afterEditing=src.indexOf('let chatHold=',editing)
 const guard=src.indexOf('const bridgeHold=')
 const report=src.indexOf('function report(',guard)
 const start=src.indexOf('async function exchange(')
 const end=src.indexOf('async function cycle(',start)
 assert.ok(editing>0&&afterEditing>editing&&guard>=afterEditing&&report>guard&&start>report&&end>start)
 return run(src.slice(storage,select)+src.slice(editing,afterEditing)+'\n'+src.slice(guard,report)+src.slice(start,end)+'\nexchange',env)
}

test('Android preedit never uploads, confirmed bursts wait for idle with a deadline and blur releases the delay',async()=>{
 const {readFileSync}=await import('node:fs')
 const {createContext,runInContext}=await import('node:vm')
 const src=readFileSync(new URL('../../mobile/web/app.js',import.meta.url),'utf8')
 const sent=[],delays=[]
 const owner={roleplaySync:2,async sync(db){sent.push(db.mode);return null}}
 const ctx={identity:owner,mode:'novel',db:{mode:'novel',generation:2},pending:0,writing:false,Book:{id},
   document:{activeElement:{isConnected:true}},Date:{now:()=>5000},soon:ms=>delays.push(ms),report(){}}
 const send=mobileExchange(src,createContext(ctx),runInContext)
 const edit=runInContext('(ime,due)=>{writingPage=document.activeElement;preedit=ime?writingPage:undefined;quietUntil=6400;snapshotDue=due}',ctx)
 edit(true,4000)
 await send(owner,'novel')
 assert.deepEqual(sent,[])
 assert.deepEqual(delays,[])
 edit(false,6000)
 await send(owner,'novel')
 assert.deepEqual(delays,[1000])
 assert.deepEqual(sent,[])
 edit(false,5000)
 await send(owner,'novel')
 edit(false,17000)
 ctx.document.activeElement=null
 await send(owner,'novel')
 assert.deepEqual(sent,['novel','novel'])
})

test('mixed phone resources reject a legacy bridge before opening either chat copy, while books still sync',async()=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const src=readFileSync(new URL('../../mobile/web/app.js',import.meta.url),'utf8')
 for(const roleplaySync of [undefined,1,'2']){
   const calls=[],notices=[]
   const owner={roleplaySync,async sync(db){calls.push(db.mode);return null}}
   const ctx={identity:owner,mode:'novel',db:{mode:'novel',generation:2},pending:0,writing:false,Book:{id},
     report(...args){notices.push(args)},call(){throw Error('unexpected access to local chat')}}
   const apply=mobileExchange(src,ctx,runInNewContext)
   await apply(owner,'roleplay')
   assert.match(notices[0][1],/聊天组件需更新/)
   assert.match(notices[0][2],/保留本机资料/)
   ctx.mode='roleplay';ctx.db={mode:'roleplay',generation:5}
   await apply(owner,'roleplay')
   assert.equal(ctx.db.generation,5)
   ctx.mode='novel';ctx.db={mode:'novel',generation:2}
   await apply(owner,'novel')
   assert.deepEqual(calls,['novel'])
   assert.equal(notices.at(-1)[1],'已同步')
 }
})

// Run the shipped exchange functions with a controlled in-flight edit. A real
// account service accepts the snapshot before the UI gets its reply.
for(const kind of ['mobile','desktop'])test(kind+' keeps the accepted revision while composing the next message',async t=>{
 const {readFileSync}=await import('node:fs')
 const {runInNewContext}=await import('node:vm')
 const mobile=kind==='mobile'
 const src=readFileSync(new URL(mobile?'../../mobile/web/app.js':'../../desktop/resources/companion/web/app.js',import.meta.url),'utf8')
 const from=src.indexOf('async function exchange(')
 const to=src.indexOf(mobile?'async function cycle(':'if(window.MaguaNative.macOS)',from)
 assert.ok(from>0&&to>from)
 const server=service(':memory:',{signup:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 const client=await (mobile?login:desktop)(url,'duringedit',randomUUID(),true,{cache:null})
 const {f,a,b}=fixture()
 delete f.people[b];delete f.rooms[b]
 const db=(await client.sync({...blank(),friends:f},id)).next
 const previous=db.online.rev
 db.friends.people[b]={...db.friends.people[a],name:'林溪',sourceId:'d'.repeat(64)}
 db.friends.rooms[b]=newRoom('林溪',[b])
 let saved
 const send=async before=>{
   const result=await client.sync(structuredClone(before),id)
   db.friends.rooms[b].memo='正在编辑的资料'
   db.friends.rooms[b].messages.push(['self','你好',id()])
   env.version++;db.generation++
   return result
 }
 const owner={sync:send,roleplaySync:client.roleplaySync}
 const env={identity:owner,mode:'roleplay',db,Book:{id},pending:0,writing:false,version:0,
   dirty:0,closed:false,suspended:false,state:{name:'duringedit'},requesting:false,
   call:(_,params)=>send(params.payload),schedule(){},soon(){},ui:{editing:()=>false},
   async flush(){if(env.dirty||env.pending)saved=structuredClone(db)}}
 const exchange=mobile?mobileExchange(src,env,runInNewContext):runInNewContext('('+src.slice(from,to).trim()+')',env)
 await exchange(...(mobile?[owner,'roleplay']:[false]))
 assert.equal(saved?.online.rev,previous+1)
 assert.equal(saved.friends.rooms[b].memo,'正在编辑的资料')
 const result=await client.sync(saved,id)
 assert.equal(result.conflict,false)
 assert.equal(Object.keys(result.next.friends.rooms).length,2)
 assert.equal(result.next.friends.rooms[b].messages[0][1],'你好')
 assert.equal(await client.sync(result.next,id),null)
})

test('a revocation on a shared extension of two longer copies survives backup and reopening',()=>{
 const {f,a,b}=fixture(),k=id(),mid=id(),other=id()
 f.rooms[b].messages.push(['self','我常喝乌龙茶',mid])
 f.people[k]={...f.people[b]}
 const copy=structuredClone(f.rooms[b])
 copy.members=[k]
 copy.messages[1][0]=k
 copy.pins=[mid]
 f.rooms[k]=copy
 forget(f.rooms[b],mid)
 f.rooms[k].messages.push(['self','我还记得吗',other])
 for(const source of [f,openBackup(backup(f),id,true)]){
   const {state,folded}=recoverFriends(source)
   assert.equal(folded.size,0)
   assert.ok(!state.rooms[a].forgotten.includes(mid))
   assert.ok(state.rooms[k].forgotten.includes(mid))
   assert.deepEqual(state.rooms[k].pins,[])
   assert.doesNotMatch(prompt(state,k,k,state.rooms[k].messages),/乌龙茶/)
   assert.equal(recoverFriends(state).state,state)
 }
 copy.messages.at(-2)[1]='我常喝柠檬水'
 assert.match(prompt(recoverFriends(f).state,k,k,copy.messages),/柠檬水/)
})
test('recovering a correction from a legacy backup also withdraws superseded pins after learning is disabled',()=>{
 const {f,a,b}=fixture(),x=f.rooms[a],u=id(),v=id()
 delete f.rooms[b];delete f.people[b]
 x.messages.push(['self','我喜欢喝桂花茶',u],['self','我现在不喝桂花茶了',v])
 x.pins.push(u);x.forgotten.push(v)
 const restored=openBackup(backup(f),id,true)
 const room=restored.rooms[a]
 delete room.learning
 assert.doesNotMatch(prompt(restored,a,a,room.messages),/桂花茶/)
 assert.ok(!room.pins.includes(u))
 assert.deepEqual(room.messages,x.messages)
})

async function localAccount(t,name){
 const server=service(':memory:',{signup:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>server.close())
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 const password=randomUUID()
 const first=await login(url,name,password,true,{cache:null})
 return {url,name,password,first}
}
function manuscript(){
 const units=['灯火','雨夜'].map(text=>({id:id(),name:text,notes:'',revision:1,text}))
 return {mode:'novel',format:1,generation:0,records:[{id:id(),title:'归舟',units,current:units[0].id}]}
}
function edit(book,index,text){
 const chapter=book.records[0].units[index]
 chapter.revision++
 chapter.text=text
}
async function settle(client,state){
 for(let i=0;i<5;i++){
   const result=await client.sync(state,id)
   if(!result)return state
   state=result.next
 }
 assert.fail('shelves did not converge')
}

for(const [label,client] of [['mobile',login],['desktop',desktop]]){
 test(label+' resumes the next edit after a lost acknowledgement without hiding a real conflict',async t=>{
   const {first,url,name,password}=await localAccount(t,'afterack')
   const device=await client(url,name,password,false,{cache:null})
   const doc=await settle(first,manuscript())
   const peer=structuredClone(doc)
   const transport=globalThis.fetch
   let lose=false,unreachable=false
   const retries=[]
   t.mock.method(globalThis,'fetch',async(...args)=>{
     if(unreachable){
       retries.push(Boolean(JSON.parse(args[1].body).data))
       throw Error('still offline')
     }
     const reply=await transport(...args)
     if(lose){lose=false;assert.equal(reply.status,200);await reply.json();throw Error('reply lost')}
     return reply
   })
   edit(doc,0,'灯火照归途')
   lose=true
   await assert.rejects(device.sync(doc,id),/reply lost/)
   edit(doc,0,'灯火照归途，舟已靠岸')
   unreachable=true
   for(let i=0;i<8;i++)await assert.rejects(device.sync(doc,id),/still offline/)
   unreachable=false
   const saved=await settle(device,doc)
   assert.equal(saved.records[0].units.length,2)
   assert.ok(retries.every(hasData=>!hasData))
   assert.equal(saved.records[0].units[0].text,'灯火照归途，舟已靠岸')
   const cloud=await settle(first,peer)
   assert.equal(cloud.records[0].units[0].text,'灯火照归途，舟已靠岸')
   edit(saved,0,'码头的钟')
   lose=true
   await assert.rejects(device.sync(saved,id),/reply lost/)
   const changed=await settle(first,cloud)
   edit(changed,0,'对岸新稿')
   await settle(first,changed)
   edit(saved,0,'本机新稿')
   const conflict=await device.sync(saved,id)
   assert.ok(conflict.conflict)
   assert.deepEqual(conflict.next.records[0].units.map(u=>u.text),['本机新稿','雨夜','对岸新稿'])
 })
 test(label+' stops a revoked session and verifies the owner before replacing device credentials',async t=>{
   const {first,url,name,password}=await localAccount(t,'samename')
   const changes=[]
   const flags={cache:async(...args)=>changes.push(args),protect:async()=>changes.push('sealed')}
   const device=await client(url,name,password,false,{cache:null})
   await first.revokeOthers()
   const send=t.mock.method(globalThis,'fetch')
   const expired=e=>e.code==='ACCOUNT_REAUTH_REQUIRED'&&/过期/.test(e.message)
   await assert.rejects(device.sync(manuscript(),id),expired)
   await assert.rejects(device.sync(blank(),id),expired)
   await assert.rejects(device.revokeOthers(),expired)
   assert.equal(send.mock.callCount(),1)
   await assert.rejects(client(url,name,password,false,{...flags,expectedUid:randomUUID()}),/账号不符/)
   assert.deepEqual(changes,[])
   await assert.rejects(client(url,name,randomUUID(),false,{...flags,expectedUid:first.uid}),e=>!e.code&&/密码/.test(e.message))
   assert.deepEqual(changes,[])
   const renewed=await client(url,name,password,false,{...flags,expectedUid:first.uid})
   assert.equal(renewed.uid,first.uid)
   assert.ok(changes.length)
   await settle(renewed,manuscript())
 })
}

test('three devices return after 45 days with independent chapters, an unsent draft and an old forgotten pin',async t=>{
 const {first,url,name,password}=await localAccount(t,'tripleshelf')
 let cached
 const cache=async(k,...args)=>args.length?(cached=args[0]):cached
 const second=await desktop(url,name,password,false,{cache:null})
 const third=await login(url,name,password,false,{remember:true,cache})
 const {f,a,b,n}=fixture()
 delete f.rooms[b];delete f.people[b]
 const story=await settle(first,manuscript())
 const chat=await settle(first,{...blank(),friends:f})
 const left=structuredClone(story),right=structuredClone(story)
 const delayed=structuredClone(chat)
 delayed.friends.drafts[a]='本机未发'
 delayed.friends.rooms[a].messages.push(['self','久等了',id()])
 edit(left,0,'第一台的灯')
 edit(right,1,'第二台的雨')
 forget(chat.friends.rooms[a],n)
 await settle(first,chat)
 const later=Date.now()+45*86400000
 t.mock.method(Date,'now',()=>later)
 await assert.rejects(login(url,name,password,false,{offline:true,cache}),/无法离线解锁/)
 for(const stale of [first,second,third])await assert.rejects(stale.sync(story,id),{code:'ACCOUNT_REAUTH_REQUIRED'})
 const back=fn=>fn(url,name,password,false,{cache:null,expectedUid:first.uid})
 const a1=await back(login),a2=await back(desktop),a3=await back(login)
 await settle(a1,left)
 await settle(a2,right)
 const result=await settle(a3,JSON.parse(JSON.stringify(story)))
 assert.deepEqual(result.records[0].units.map(u=>u.text),['第一台的灯','第二台的雨'])
 const recovered=await settle(a3,JSON.parse(JSON.stringify(delayed)))
 assert.equal(recovered.friends.drafts[a],'本机未发')
 const reopened=await settle(a1,chat)
 assert.equal(reopened.friends.drafts[a],undefined)
 for(const x of [recovered,reopened,await settle(a2,blank())]){
   const room=x.friends.rooms[a]
   assert.equal(room.messages.filter(m=>m[1]==='久等了').length,1)
   assert.ok(room.forgotten.includes(n))
   assert.ok(!room.pins.includes(n))
   assert.doesNotMatch(prompt(x.friends,a,a,room.messages),/荔枝/)
 }
})

// Network failures below happen on the return path, after the real service commits.
function cutResponse(t){
 const transport=globalThis.fetch
 let cut=false
 const trace=[]
 t.mock.method(globalThis,'fetch',async(...args)=>{
   const data=JSON.parse(args[1].body)
   if(data.mode)trace.push({mode:data.mode,writing:!!data.data})
   const reply=await transport(...args)
   if(cut&&data.data){
     cut=false
     assert.equal(reply.status,200)
     await reply.json()
     throw Error('ack interrupted')
   }
   return reply
 })
 return {trace,drop(){cut=true}}
}
function slot(){
 let data
 return {load(){return data},save(value){data=value}}
}
for(const [kind,client] of [['phone',login],['desktop',desktop]]){
 test(kind+' resumes an accepted chapter after losing the reply, reboot and credential expiry',async t=>{
   const {url,name,password,first}=await localAccount(t,'restarted')
   const open=()=>client(url,name,password,false,{cache:null,expectedUid:first.uid})
   const pc=await open()
   const state=await settle(first,manuscript())
   const saved=structuredClone(state)
   const crash=cutResponse(t),log=slot()
   edit(state,0,'夜里第一盏灯')
   crash.drop()
   await assert.rejects(pc.sync(state,id,log),/ack interrupted/)
   const disk=JSON.parse(JSON.stringify(state))
   edit(disk,0,'夜里第一盏灯亮了')
   const future=Date.now()+35*86400000
   t.mock.method(Date,'now',()=>future)
   await assert.rejects(pc.sync(disk,id,log),{code:'ACCOUNT_REAUTH_REQUIRED'})
   const next=await open()
   crash.trace.length=0
   const restored=await next.sync(disk,id,log)
   assert.equal(restored.conflict,false)
   assert.equal(restored.next.records[0].units.length,2)
   assert.equal(restored.next.records[0].units[0].text,'夜里第一盏灯亮了')
   assert.equal(restored.retry,true)
   assert.deepEqual(crash.trace,[{mode:'novel',writing:false}])
   assert.equal(typeof log.load(),'string')
   assert.ok(log.load().length<2048&&!log.load().includes(password)&&!log.load().includes('第一盏灯'))
   const done=await next.sync(restored.next,id,log)
   assert.equal(await next.sync(done.next,id,log),null)
   const sibling=await open()
   const result=await settle(sibling,saved)
   assert.deepEqual(result.records[0].units.map(ch=>ch.text),['夜里第一盏灯亮了','雨夜'])
 })
 test(kind+' protects the original if its pre-upload record is unwritable or corrupt',async t=>{
   const {url,name,password,first}=await localAccount(t,'damagedlog')
   const state=await settle(first,manuscript())
   edit(state,0,'船靠岸')
   const crash=cutResponse(t)
   await assert.rejects(first.sync(state,id,{load(){},save(){throw Error('disk full')}}),/disk full/)
   assert.deepEqual(crash.trace,[])
   const log=slot()
   crash.drop()
   await assert.rejects(first.sync(state,id,log),/ack interrupted/)
   const restored=await client(url,name,password,false,{cache:null})
   edit(state,0,'第二盏灯亮了')
   const copy=structuredClone(state)
   log.save('corrupt-record')
   const result=await restored.sync(state,id,log)
   assert.ok(result.conflict)
   assert.deepEqual(result.next.records[0].units.map(ch=>ch.text),['第二盏灯亮了','雨夜','船靠岸'])
   assert.deepEqual(state,copy)
 })
}

test('a retained chat upload continues after sign-in without forking a friend or reviving a withdrawn pin',async t=>{
 const {url,name,password,first}=await localAccount(t,'chatagain')
 const {a,b,f,n}=fixture()
 delete f.people[b];delete f.rooms[b]
 const start=await settle(first,{...blank(),friends:f})
 const before=structuredClone(start)
 const cut=cutResponse(t),proof=slot()
 const room=start.friends.rooms[a]
 forget(room,n)
 room.memo='周二去渡口'
 room.messages.push(['self','第一趟船',id()])
 cut.drop()
 await assert.rejects(first.sync(start,id,proof),/ack interrupted/)
 const local=JSON.parse(JSON.stringify(start))
 local.friends.rooms[a].memo='周三再去'
 local.friends.rooms[a].messages.push(['self','改明天吧',id()])
 local.friends.drafts[a]='只留在手机'
 const restored=await login(url,name,password,false,{cache:null})
 const outcome=await restored.sync(local,id,proof)
 assert.equal(outcome.conflict,false)
 const confirmed=await settle(restored,outcome.next)
 const peer=await settle(first,before)
 for(const item of [confirmed,peer]){
   assert.equal(Object.keys(item.friends.rooms).length,1)
   const chat=item.friends.rooms[a]
   assert.equal(chat.memo,'周三再去')
   assert.equal(chat.messages.filter(m=>m[1]==='第一趟船').length,1)
   assert.equal(chat.messages.at(-1)[1],'改明天吧')
   assert.ok(chat.forgotten.includes(n)&&!chat.pins.includes(n))
   assert.doesNotMatch(prompt(item.friends,a,a,chat.messages),/荔枝/)
 }
 assert.equal(confirmed.friends.drafts[a],'只留在手机')
 assert.equal(peer.friends.drafts[a],undefined)
})

test('a receipt never swallows a different revision or an unrelated local restore',async t=>{
 const {url,name,password,first}=await localAccount(t,'staleproof')
 const story=await settle(first,manuscript())
 const fork=structuredClone(story),peer=structuredClone(story)
 const proof=slot(),cut=cutResponse(t)
 edit(story,0,'第一台在桥边')
 cut.drop()
 await assert.rejects(first.sync(story,id,proof),/ack interrupted/)
 edit(fork,0,'从更早副本继续写')
 const restart=await login(url,name,password,false,{cache:null})
 const separate=await restart.sync(fork,id,proof)
 assert.ok(separate.conflict)
 assert.equal(separate.next.records[0].units.at(-1).text,'第一台在桥边')
 const latest=await settle(first,peer)
 edit(latest,0,'第三台又作了修改')
 await settle(first,latest)
 edit(story,0,'第一台之后写的')
 const conflict=await restart.sync(story,id,proof)
 assert.equal(conflict.conflict,true)
 assert.deepEqual(conflict.next.records[0].units.map(u=>u.text),['第一台之后写的','雨夜','第三台又作了修改'])
})
