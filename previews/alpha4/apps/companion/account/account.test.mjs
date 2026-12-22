import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {service} from './server.mjs'
import {login,project,availability} from './client.mjs'
import {empty,newRoom,prompt,today} from '../friends/library.mjs'
const id=()=>randomUUID().replaceAll('-','')
const make=(mode='novel')=>({mode,format:1,generation:1,records:[]})
const unit=text=>({id:id(),text,name:'章名',notes:'批注',revision:1,history:['个人历史'],messages:[],proposal:{text:'尚未采用'},input:'未发输入'})
async function push(owner,db){
 const result=await owner.sync(db,id)
 if(!result)return db
 if(result.retry)return push(owner,result.next)
 return result.next
}
async function closeServer(server){
 if(!server.listening)return
 const done=once(server,'close')
 server.close()
 await done
}
async function serve(t){
 const file=join(mkdtempSync(join(tmpdir(),'magua-acct-')),'test.sqlite')
 const server=service(file,{signup:true})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 t.after(()=>closeServer(server))
 return {file,url}
}
test('availability reflects closed registration, probes do not open an account, other devices must sign in again',async t=>{
 const {url}=await serve(t)
 assert.deepEqual(await availability(url),{signup:true})
 const denied=service(':memory:',{signup:false}).listen(0,'127.0.0.1')
 await once(denied,'listening')
 t.after(()=>closeServer(denied))
 assert.deepEqual(await availability('http://127.0.0.1:'+denied.address().port+'/account/v1'),{signup:false})
 const post=origin=>fetch(url,{method:'POST',headers:{'content-type':'application/json',origin},body:JSON.stringify({action:'availability'})})
 for(const origin of ['https://appassets.androidplatform.net','null']){
   const res=await post(origin)
   assert.equal(res.status,200)
   assert.equal(res.headers.get('access-control-allow-origin'),origin)
   assert.deepEqual(await res.json(),{protocol:'magua-account-v1',signup:true})
 }
 assert.equal((await post('https://outside.invalid')).status,403)
 const pass=randomUUID(),a=await login(url,'writer',pass,true),b=await login(url,'writer',pass)
 const other=await login(url,'other',randomUUID(),true)
 await a.revokeOthers()
 await assert.rejects(b.sync(make(),id),/过期/)
 assert.equal(await a.sync(make(),id),null)
 assert.equal(await other.sync(make(),id),null)
 const again=await login(url,'writer',pass)
 assert.equal(again.uid,a.uid)
})
test('account isolation, logout, two editors, concurrent changes and no secret uploads',async t=>{
 const {url,file}=await serve(t)
 const pw=randomUUID()
 const a=await login(url,'writer',pw,true)
 const b=await login(url,'writer',pw)
 const other=await login(url,'author',pw,true)
 await assert.rejects(login(url,'writer',randomUUID()))
 const first=make(),units=[unit('秘密正文甲'),unit('正文乙')]
 first.records.push({title:'作品甲',id:id(),source:'原著片段',current:units[1].id,units})
 first.records.push({title:'作品乙',id:id(),source:'',current:units[0].id,units:[unit('一')]})
 first.records[1].current=first.records[1].units[0].id
 assert.doesNotMatch(JSON.stringify(project(first)),/未发输入|尚未采用|原著片段|个人历史/)
 let left=await push(a,first),right=await push(b,make())
 assert.equal(right.records.length,2)
 assert.equal(right.records[0].units.length,2)
 assert.equal(right.records[0].current,units[1].id)
 assert.equal(await other.sync(make(),id),null)
 assert.equal(await b.sync(right,id),null)
 assert.equal(await a.sync(left,id),null)
 left.records[0].units[0].text='电脑改第一章'
 right.records[0].units[1].text='手机改第二章'
 left=await push(a,left)
 right=await push(b,right)
 left=await push(a,left)
 assert.deepEqual(left.records[0].units.map(u=>u.text),['电脑改第一章','手机改第二章'])
 assert.equal(left.records[0].units[1].input,'未发输入')
 assert.equal(right.records[0].units[1].input,'')
 left.records[0].units[0].text='甲的版本'
 right.records[0].units[0].text='乙的版本'
 left=await push(a,left)
 right=await push(b,right)
 left=await push(a,left)
 assert.deepEqual(left.records[0].units.map(u=>u.text).sort(),['甲的版本','乙的版本','手机改第二章'].sort())
 assert.equal(await a.sync(left,id),null)
 for(const f of [file,file+'-wal']){
   const raw=readFileSync(f).toString()
   assert.ok(!raw.includes(pw)&&!raw.includes('秘密正文甲')&&!raw.includes('电脑改第一章'))
 }
 await a.logout()
 await assert.rejects(a.sync(make(),id))
 assert.equal(await b.sync(right,id),null)
})
test('same names, private notes, profile, cap, group isolation and concurrent histories',async t=>{
 const {url}=await serve(t)
 const pw=randomUUID(),a=await login(url,'persona',pw,true),b=await login(url,'persona',pw)
 const db=make('roleplay'),s=db.friends=empty(),one=id(),two=id(),group=id()
 for(const key of [one,two]){
   s.people[key]={name:'小舟',book:'渡河',chapter:1,limit:2,max:3,sourceId:'0'.repeat(64),rate:1,day:today()}
   s.rooms[key]=newRoom('小舟',[key])
 }
 s.sources['0'.repeat(64)]=['原著绝密']
 s.drafts[one]='私密草稿'
 s.rooms[group]=newRoom('小群',[one,two])
 s.nickname='同一个我'
 s.pics.self='data:image/jpeg;base64,YWJj'
 s.pics[one]=s.pics.self
 const mid=id(),r=s.rooms[one]
 r.memo='只给小舟看的长期记忆'
 r.messages=[['self','周五约定',mid]]
 r.pins=[mid];r.bg='night';r.remark='舟舟'
 assert.doesNotMatch(JSON.stringify(project(db)),/原著绝密|私密草稿/)
 let x=await push(a,db),y=await push(b,make('roleplay'))
 const f=y.friends
 assert.equal(f.pics.self,s.pics.self);assert.equal(f.pics[one],s.pics[one]);assert.equal(f.nickname,s.nickname)
 assert.equal(f.rooms[one].remark,'舟舟');assert.equal(f.rooms[one].bg,'night')
 assert.equal(f.people[one].limit,2)
 assert.match(prompt(f,one,one,[]),/周五约定/);assert.match(prompt(f,one,one,[]),/长期记忆/)
 assert.doesNotMatch(prompt(f,two,two,[]),/周五约定|长期记忆|舟舟/)
 assert.doesNotMatch(prompt(f,group,one,[]),/周五约定|长期记忆|舟舟/)
 x.friends.rooms[one].messages.push(['self','电脑的话',id()])
 y.friends.rooms[one].messages.push(['self','手机的话',id()])
 x=await push(a,x);y=await push(b,y);x=await push(a,x)
 assert.equal(Object.keys(x.friends.rooms).length,4)
 assert.equal(x.friends.drafts[one],'私密草稿')
 assert.equal(y.friends.drafts[one],undefined)
 assert.equal(await a.sync(x,id),null)
 assert.equal(await b.sync(y,id),null)
})

test('offline unlock after cold start, queued edits, rejected password, expired and cleared ticket',async t=>{
 const {url}=await serve(t)
 const pw=randomUUID(),stored=new Map()
 const cache=async(k,v)=>v===undefined?stored.get(k):v===null?stored.delete(k):stored.set(k,v)
 const account=await login(url,'offline',pw,true,{remember:true,cache})
 assert.equal(stored.size,1)
 const saved=structuredClone([...stored.values()][0])
 assert.deepEqual(Object.keys(saved).sort(),['cipher','salt','uid'])
 assert.ok(!JSON.stringify(saved).includes(pw))
 const get=(name='offline',password=pw)=>login(url,name,password,false,{offline:true,cache})
 await assert.rejects(get('offline',randomUUID()))
 await assert.rejects(get('notme',pw))
 const actual=Date.now
 try{
   Date.now=()=>actual()+9*86400000
   await assert.rejects(get())
 }finally{Date.now=actual}
 const unlocked=await get()
 assert.equal(unlocked.uid,account.uid)
 const draft=make(),part=unit('重开时没有网络')
 draft.records.push({id:id(),current:part.id,title:'测试',units:[part]})
 await push(unlocked,draft)
 const other=await login(url,'offline',pw)
 assert.equal((await push(other,make())).records[0].units[0].text,'重开时没有网络')
 await unlocked.logout()
 assert.equal(stored.size,0)
 await assert.rejects(get())
})
test('after server restart the same user can retrieve a long book, with registration closed',async t=>{
 const path=join(mkdtempSync(join(tmpdir(),'magua-restart-')),'data.sqlite')
 const start=async signup=>{
   const server=service(path,{signup}).listen(0,'127.0.0.1')
   await once(server,'listening')
   t.after(()=>closeServer(server))
   return [server,'http://127.0.0.1:'+server.address().port+'/account/v1']
 }
 const [server,url]=await start(true)
 const pw=randomUUID(),a=await login(url,'longstory',pw,true)
 const units=Array.from({length:100},(_,i)=>({...unit('长篇正文'.repeat(1000)),name:'第'+(i+1)+'章'}))
 const db=make()
 db.records=[{id:id(),title:'长篇试验',current:units[92].id,units}]
 await push(a,db)
 await closeServer(server)
 const [,next]=await start(false)
 await assert.rejects(login(next,'other',randomUUID(),true))
 const b=await login(next,'longstory',pw)
 const book=(await push(b,make())).records[0]
 assert.equal(book.units.length,100)
 assert.equal(book.current,units[92].id)
 assert.equal(book.units[99].text,units[99].text)
})

test('two devices merge independent profile edits including clearing a photo',async t=>{
 const {url}=await serve(t)
 const pw=randomUUID(),a=await login(url,'profiles',pw,true),b=await login(url,'profiles',pw)
 const initial=make('roleplay')
 initial.friends=empty()
 initial.friends.nickname='小河'
 let x=await push(a,initial),y=await push(b,make('roleplay'))
 x.friends.nickname='小舟'
 y.friends.pics.self='data:image/jpeg;base64,YWJj'
 x=await push(a,x)
 const merged=await b.sync(y,id)
 assert.equal(merged.conflict,false)
 y=await push(b,merged.next)
 x=await push(a,x)
 assert.equal(y.friends.nickname,'小舟')
 assert.equal(x.friends.pics.self,'data:image/jpeg;base64,YWJj')
 delete x.friends.pics.self
 y.friends.nickname='阿舟'
 x=await push(a,x);y=await push(b,y);x=await push(a,x)
 assert.equal(x.friends.nickname,'阿舟')
 assert.equal(y.friends.pics.self,undefined)
 assert.equal(await a.sync(x,id),null)
 assert.equal(await b.sync(y,id),null)
 x.friends.nickname='甲'
 y.friends.nickname='乙'
 await push(a,x)
 const collision=await b.sync(y,id)
 assert.equal(collision.conflict,true)
 assert.equal(collision.next.friends.nickname,'乙')
})

test('memory, personalisation and a new message merge without duplicating a friend, conflicting memories stay separate',async t=>{
 const {url}=await serve(t)
 const pw=randomUUID(),a=await login(url,'friends',pw,true),b=await login(url,'friends',pw)
 const initial=make('roleplay'),s=initial.friends=empty(),k=id()
 s.people[k]={name:'小舟',book:'渡河',chapter:1,limit:2,max:3,sourceId:'1'.repeat(64),rate:1,day:today()}
 s.rooms[k]=newRoom('小舟',[k])
 const mid=id()
 s.rooms[k].messages=[['self','原来的约定',mid]]
 let x=await push(a,initial),y=await push(b,make('roleplay'))
 x.friends.rooms[k].memo='每逢满月见面'
 x.friends.rooms[k].pins=[mid]
 x.friends.rooms[k].remark='舟舟'
 y.friends.rooms[k].messages.push([k,'在渡口等你',id()])
 y.friends.rooms[k].bg='night'
 x=await push(a,x);y=await push(b,y);x=await push(a,x)
 for(const db of [x,y]){
   assert.deepEqual(Object.keys(db.friends.rooms),[k])
   const r=db.friends.rooms[k]
   assert.equal(r.messages.length,2)
   assert.equal(r.memo,'每逢满月见面')
   assert.equal(r.remark,'舟舟')
   assert.equal(r.bg,'night')
   assert.deepEqual(r.pins,[mid])
 }
 x.friends.rooms[k].memo=''
 y.friends.rooms[k].messages.push(['self','等一下',id()])
 y=await push(b,y);x=await push(a,x);y=await push(b,y)
 assert.equal(Object.keys(y.friends.rooms).length,1)
 assert.equal(y.friends.rooms[k].messages.length,3)
 assert.ok(!y.friends.rooms[k].memo)
 assert.equal(await a.sync(x,id),null)
 assert.equal(await b.sync(y,id),null)
 x.friends.rooms[k].memo='甲的约定'
 y.friends.rooms[k].memo='乙的约定'
 await push(a,x)
 const collision=await b.sync(y,id)
 assert.equal(collision.conflict,true)
 assert.deepEqual(Object.values(collision.next.friends.rooms).map(r=>r.memo).sort(),['乙的约定','甲的约定'].sort())
})
