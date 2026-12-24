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
 const owner={sync:send}
 const env={identity:owner,mode:'roleplay',db,Book:{id},pending:0,writing:false,version:0,
   dirty:0,closed:false,suspended:false,state:{name:'duringedit'},requesting:false,
   call:(_,params)=>send(params.payload),schedule(){},soon(){},ui:{editing:()=>false},
   async flush(){if(env.dirty||env.pending)saved=structuredClone(db)}}
 const exchange=runInNewContext('('+src.slice(from,to).trim()+')',env)
 await exchange(...(mobile?[owner,'roleplay']:[false]))
 assert.equal(saved?.online.rev,previous+1)
 assert.equal(saved.friends.rooms[b].memo,'正在编辑的资料')
 const result=await client.sync(saved,id)
 assert.equal(result.conflict,false)
 assert.equal(Object.keys(result.next.friends.rooms).length,2)
 assert.equal(result.next.friends.rooms[b].messages[0][1],'你好')
 assert.equal(await client.sync(result.next,id),null)
})
