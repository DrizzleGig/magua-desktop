import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {mkdtempSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {service} from './server.mjs'
import {login,project} from './client.mjs'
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
async function serve(t){
 const file=join(mkdtempSync(join(tmpdir(),'magua-acct-')),'test.sqlite')
 const server=service(file,{signup:true})
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const url='http://127.0.0.1:'+server.address().port+'/account/v1'
 t.after(()=>server.close())
 return {file,url}
}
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
