/** Exercise both version directions using isolated accounts and synthetic messages. */
import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {service} from './server.mjs'
import {login} from './client.mjs'
import {login as desktop} from '../../desktop/resources/companion/account/client.mjs'
import {empty,newRoom,prompt,today} from '../friends/library.mjs'
import {forget,relationship,recentFeedback} from '../friends/growth.mjs'
import {project,merge,fingerprints,restore} from './projection.mjs'

const id=()=>randomUUID().replaceAll('-','')
const blank=(mode='roleplay')=>({mode,records:[],generation:0,format:1})
const options={cache:null}
async function setup(t){
 const server=service(':memory:',{signup:true}).listen(0,'127.0.0.1')
 await once(server,'listening')
 t.after(()=>{server.close();server.closeAllConnections()})
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 const password=randomUUID()
 const client=await login(url,'memory04',password,true,options)
 const post=body=>fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
 return {client,url,password,post}
}
function seed(){
 const k=id(),a=id(),b=id(),friends=empty()
 const room=friends.rooms[k]=newRoom('云帆',[k])
 friends.people[k]={name:'云帆',book:'渡口',sourceId:'4'.repeat(64),chapter:1,limit:2,rate:1,max:2,day:today()}
 room.learning='begin'
 room.messages=[['self','我喜欢红茶',a],['self','我喜欢樱桃',b],['self','以后叫我青禾',id()]]
 room.pins=[a,b]
 return {k,a,b,state:{...blank(),friends}}
}
function protectedView(db,k,a,b){
 const room=db.friends.rooms[k]
 assert.deepEqual(room.forgotten,[a,b])
 assert.equal(room.pins?.length||0,0)
 assert.doesNotMatch(prompt(db.friends,k,k,room.messages),/红茶|樱桃/)
 assert.equal(room.messages[0][1],'我喜欢红茶')
 assert.equal(room.messages[1][1],'我喜欢樱桃')
}

test('legacy roleplay cannot read a conflict or write at any revision, novel and sessions still work',async t=>{
 const {post,client,password}=await setup(t)
 const {k,a,state}=seed()
 forget(state.friends.rooms[k],a)
 const confirmed=(await client.sync(state,id)).next
 const {token}=await (await post({action:'login',name:'memory04',password})).json()
 const old={action:'sync',mode:'roleplay',token,base:0}
 const data='a'.repeat(80)
 for(const attempt of [old,{...old,data},{...old,base:1,data},{...old,base:1}]){
   const res=await post(attempt)
   assert.equal(res.status,426)
   assert.deepEqual(await res.json(),{code:'ROLEPLAY_UPGRADE_REQUIRED'})
 }
 assert.equal((await post({...old,token:'x'.repeat(43)})).status,401)
 assert.equal((await post({...old,mode:'novel',action:'syncRoleplay'})).status,400)
 assert.deepEqual(await (await post({...old,mode:'novel'})).json(),{rev:0})
 assert.equal(await client.sync(confirmed,id),null)
 assert.equal((await client.sync(blank(),id)).next.online.rev,1)
})

test('an older service never receives roleplay via the legacy write path',async t=>{
 const {client}=await setup(t)
 const send=globalThis.fetch,calls=[]
 t.mock.method(globalThis,'fetch',async (url,request)=>{
   const body=JSON.parse(request.body)
   calls.push(body.action)
   if(body.mode==='roleplay')return new Response('{}',{status:400})
   return send(url,request)
 })
 const {state}=seed(),before=structuredClone(state)
 await assert.rejects(client.sync(state,id),{code:'ROLEPLAY_UPGRADE_REQUIRED'})
 assert.deepEqual(calls,['syncRoleplay'])
 assert.deepEqual(state,before)
 assert.equal(await client.sync(blank('novel'),id),null)
})

for(const [kind,open] of [['desktop',desktop],['mobile',login]]){
 test(kind+' rechecks a same-revision older copy before it can remove a previous withdrawal',async t=>{
   const {client,url,password}=await setup(t)
   const {k,a,b,state}=seed()
   const older=structuredClone(state)
   forget(state.friends.rooms[k],a)
   const saved=(await client.sync(state,id)).next
   const other=await open(url,'memory04',password,false,options)
   assert.equal(other.roleplaySync,2)
   older.online=saved.online
   const room=older.friends.rooms[k]
   forget(room,b)
   room.messages.push(['self','离线又写了一句',id()])
   older.friends.drafts[k]='未发草稿'
   const untouched=structuredClone(older)
   let result=await other.sync(older,id)
   assert.deepEqual(older,untouched)
   assert.equal(result.updated,true)
   protectedView(result.next,k,a,b)
   assert.equal(result.next.friends.drafts[k],'未发草稿')
   if(result.retry)result=await other.sync(result.next,id)
   assert.equal(result.next.online.rev,2)
   assert.equal(await other.sync(result.next,id),null)
   const again=(await client.sync(blank(),id)).next
   protectedView(again,k,a,b)
   assert.equal(again.friends.rooms[k].messages.at(-1)[1],'离线又写了一句')
   assert.equal(again.friends.drafts[k],undefined)
 })
}

test('a single changed side cannot remove a withdrawal from an unchanged peer',async()=>{
 const {k,a,b,state}=seed()
 const damaged=structuredClone(state)
 forget(state.friends.rooms[k],a)
 forget(damaged.friends.rooms[k],b)
 const local=project(state), remote=project(damaged)
 const l=await fingerprints(local),r=await fingerprints(remote)
 for(const base of [l,r]){
   const next=merge(structuredClone(local),structuredClone(remote),base,l,r,id)
   assert.equal(next.conflict,false)
   protectedView(restore(blank(),next.value,id),k,a,b)
 }
})

test('old room-only receipts trigger a read before the first write and keep the local draft private',async t=>{
 const {client}=await setup(t)
 const {k,a,b,state}=seed()
 const older=structuredClone(state)
 forget(state.friends.rooms[k],a)
 const saved=(await client.sync(state,id)).next
 older.online={rev:1,hashes:{[k]:saved.online.hashes[k]}}
 older.friends.drafts[k]='仅限本机的草稿'
 forget(older.friends.rooms[k],b)
 const send=globalThis.fetch,trace=[]
 t.mock.method(globalThis,'fetch',async(url,opts)=>{
   const data=JSON.parse(opts.body)
   trace.push([data.action,data.base,Boolean(data.data)])
   assert.doesNotMatch(opts.body,/红茶|樱桃|草稿|forgotten/)
   return send(url,opts)
 })
 const merged=await client.sync(older,id)
 assert.deepEqual(trace,[['syncRoleplay',0,false]])
 protectedView(merged.next,k,a,b)
 assert.equal(merged.retry,true)
 const stored=await client.sync(merged.next,id)
 assert.equal(stored.next.online.rev,2)
 assert.equal(stored.next.friends.drafts[k],'仅限本机的草稿')
 assert.equal(await client.sync(stored.next,id),null)
})

test('a later device writing between the withdrawal check and the write cannot lose either edit',async t=>{
 const {client,url,password}=await setup(t)
 const {k,a,b,state}=seed()
 forget(state.friends.rooms[k],a)
 const before=(await client.sync(state,id)).next
 const other=await desktop(url,'memory04',password,false,options)
 const fresh=(await other.sync(blank(),id)).next
 fresh.friends.rooms[k].messages.push(['self','对方离线追加',id()])
 forget(before.friends.rooms[k],b)
 const send=globalThis.fetch
 let changed=false
 t.mock.method(globalThis,'fetch',async(endpoint,opts)=>{
   const data=JSON.parse(opts.body)
   const result=await send(endpoint,opts)
   if(!changed&&data.action==='syncRoleplay'&&data.base===0&&!data.data){
     changed=true
     await other.sync(fresh,id)
   }
   return result
 })
 const merged=await client.sync(before,id)
 assert.ok(changed)
 assert.equal(merged.next.online.rev,2)
 assert.equal(merged.retry,true)
 assert.equal(merged.next.friends.rooms[k].messages.at(-1)[1],'对方离线追加')
 protectedView(merged.next,k,a,b)
 const saved=await client.sync(merged.next,id)
 assert.equal(saved.next.online.rev,3)
 protectedView((await other.sync(blank(),id)).next,k,a,b)
})

test('two books with the same room and message identifiers cannot exchange withdrawals',async()=>{
 const {k,a,b,state}=seed()
 const separate=structuredClone(state)
 separate.friends.people[k].sourceId='d'.repeat(64)
 forget(state.friends.rooms[k],a)
 forget(separate.friends.rooms[k],b)
 const local=project(state),remote=project(separate)
 const next=merge(local,remote,{},await fingerprints(local),await fingerprints(remote),id)
 assert.equal(next.conflict,true)
 assert.deepEqual(next.value.rooms.map(room=>room.forgotten),[[a],[b]])
})

test('反馈保留原话，撤回后另一端重开和持有旧副本的设备都不能借用这次反馈',async t=>{
 const {client,url,password}=await setup(t)
 const other=await desktop(url,'memory04',password,false,options)
 const {state,k}=seed()
 const room=state.friends.rooms[k],feedback=id()
 room.messages.push([k,'好，青禾',id()],['self','我卡在开头了，给我支个招',id()],
   [k,'试试从登船写起',id()],['self','这招真有用',feedback],[k,'那就从船票开始',id()],['self','又卡在第二章了',id()])
 const preview=db=>prompt(db.friends,k,k,db.friends.rooms[k].messages)
 assert.equal(recentFeedback(room)?.id,feedback)
 assert.match(preview(state),/对方明确说有用/)
 const stale=(await client.sync(state,id)).next
 const remote=(await other.sync(blank(),id)).next
 forget(remote.friends.rooms[k],feedback)
 await other.sync(remote,id)
 stale.friends.rooms[k].messages.push(['self','刚写了两行',id()])
 const merged=await client.sync(stale,id)
 assert.ok(merged.retry)
 await client.sync(merged.next,id)
 for(const db of [merged.next,(await other.sync(blank(),id)).next]){
   const reopened=db.friends.rooms[k]
   assert.equal(recentFeedback(reopened),undefined)
   assert.equal(reopened.messages.find(m=>m[2]===feedback)[1],'这招真有用')
   assert.doesNotMatch(preview(db),/对方明确说有用|这招真有用|从船票开始/)
   assert.match(preview(db),/刚写了两行/)
 }
})

test('停止使用一个称呼时只撤下对应的昵称，试探与其他称呼不覆盖当前偏好',()=>{
 const {state,k}=seed()
 const room=state.friends.rooms[k]
 const names=()=>relationship(room).facts.filter(f=>f.kind==='称呼').map(f=>f.text)
 room.messages.push(['self','别再叫我小星了',id()],['self','以后叫我小舟试试',id()])
 assert.deepEqual(names(),['以后叫我青禾'])
 const previous=room.messages[2][2]
 room.pins.push(previous)
 const stop=id()
 room.messages.push(['self','不用再叫我青禾了',stop])
 assert.deepEqual(names(),[])
 assert.ok(relationship(room).hidden.has(previous))
 forget(room,stop)
 assert.ok(room.forgotten.includes(previous))
 assert.ok(!room.pins.includes(previous))
 assert.doesNotMatch(prompt(state.friends,k,k,room.messages),/青禾/)
})

test('关闭自动记忆后，另一台设备的旧置顶和离线续聊不能恢复已更正称呼',async t=>{
 const {stopLearning}=await import('../friends/growth.mjs')
 const {client,url,password}=await setup(t)
 const peer=await desktop(url,'memory04',password,false,options)
 const {k,state}=seed()
 const r=state.friends.rooms[k]
 const previous=r.messages.at(-1)[2],echo=id()
 r.messages.push([k,'青禾，今天累不累？',echo])
 r.pins=[previous,echo]
 const live=(await client.sync(state,id)).next
 const stale=(await peer.sync(blank(),id)).next
 const chat=live.friends.rooms[k]
 chat.messages.push(['self','以后叫我望舒',id()])
 stopLearning(chat)
 await client.sync(live,id)
 stale.friends.rooms[k].remark='应该保留的离线备注'
 stale.friends.drafts[k]='本机的草稿'
 let response=await peer.sync(stale,id)
 if(response.retry)response=await peer.sync(response.next,id)
 assert.equal(response.next.friends.drafts[k],'本机的草稿')
 const fresh=(await client.sync(blank(),id)).next
 for(const db of [response.next,fresh]){
   const room=db.friends.rooms[k]
   assert.equal(Object.keys(db.friends.rooms).length,1)
   assert.equal(room.remark,'应该保留的离线备注')
   assert.ok(room.forgotten.includes(previous))
   assert.equal(room.pins?.length||0,0)
   assert.equal(room.messages.some(m=>m[1]==='以后叫我青禾'),true)
   assert.doesNotMatch(prompt(db.friends,k,k,room.messages),/青禾/)
   assert.match(prompt(db.friends,k,k,room.messages),/望舒/)
 }
 assert.equal(fresh.friends.drafts[k],undefined)
})
