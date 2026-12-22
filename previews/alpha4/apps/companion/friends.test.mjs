import test from 'node:test'
import assert from 'node:assert/strict'
import {memorySuggestions,advance,chapters,sourceId,suggestions,excerpts,empty,newRoom,snapshot,restore,prompt,today} from './friends/library.mjs'
import {conversation} from './friend-record.mjs'
const id=n=>String(n).repeat(32)
const a=id(1),b=id(2),g=id(3)
async function sample(){
 const state=empty()
 for(const [key,book] of [[a,'甲'],[b,'乙']]){
   const parts=chapters('第一章 相遇\r\n裴舟说：“'+book+'河。”\r\n第二章 渡口\r\n裴舟推开'+book+'门。\n第三章 终场\n裴舟把钥匙给了他。')
   const hash=await sourceId(parts)
   state.sources[hash]=parts
   state.people[key]={name:'裴舟',book,day:100,rate:1,chapter:1,max:3,sourceId:hash}
   state.rooms[key]=newRoom('裴舟',[key])
   state.rooms[key].messages.push(['self',book+'的私聊',id(4)])
   state.drafts[key]='草稿'
 }
 state.rooms[g]=newRoom('过河',[a,b])
 state.rooms[g].messages.push([b,'大家好',id(5)])
 return state
}
test('记忆建议来自本人在这段私聊的原话，限五条、过滤明显敏感项、没有自动转为约定',async()=>{
 const s=await sample(),room=s.rooms[a]
 room.messages=[['self','每周五一起去渡口',id(6)],['self','请记住密码 12345678',id(7)],[a,'我喜欢薄荷',id(8)],['self','不要记住我的生日',id(9)]]
 assert.deepEqual(memorySuggestions(room),[id(6)])
 assert.deepEqual(remembered(room),[])
 assert.doesNotMatch(prompt(s,a,a,[]),/每周五/)
 room.pins=[id(6)]
 assert.deepEqual(memorySuggestions(room),[])
 assert.match(prompt(s,a,a,[]),/每周五/)
 assert.doesNotMatch(prompt(s,g,a,[]),/每周五/)
 s.rooms[g].messages=room.messages
 assert.deepEqual(memorySuggestions(s.rooms[g]),[])
 for(let i=0;i<8;i++)room.messages.push(['self','我喜欢茶'+i,String(i)])
 assert.equal(memorySuggestions(room).length,5)
})
test('中文分章与建议人名，跨天推进不重复、不倒退、不超出作品',async()=>{
 const s=await sample(),p=s.people[a]
 assert.deepEqual(suggestions(s.sources[p.sourceId]),['裴舟'])
 assert.equal(today(Date.UTC(2026,0,1,16))-today(Date.UTC(2026,0,1,15,59)),1)
 assert.equal(advance(p,101),true)
 assert.equal(advance(p,101),false)
 advance(p,99)
 assert.equal(p.chapter,2)
 assert.match(excerpts(s,a).join(''),/甲门/)
 assert.doesNotMatch(excerpts(s,b).join(''),/乙门/)
 p.rate=0;advance(p,107);assert.equal(p.chapter,2)
 p.rate=10;advance(p,108);assert.equal(p.chapter,3)
})
test('同名跨作品，群聊只带群成员公开姓名、作品和当前群消息',async()=>{
 const s=await sample()
 const text=prompt(s,g,a,s.rooms[g].messages)
 assert.doesNotMatch(text,/甲河/)
 assert.match(text,/大家好/)
 assert.doesNotMatch(text,/乙河|门|私聊|草稿|钥匙/)
 assert.throws(()=>prompt(s,a,b,[]))
 const personal=prompt(s,b,b,s.rooms[b].messages)
 assert.doesNotMatch(personal,/甲|大家好|草稿|钥匙/)
 assert.match(personal,/乙的私聊/)
})
test('拉取新版本保留本地分歧，重复下载不产生副本',async()=>{
 const s=await sample(),target=empty(),doc='a'
 const first=snapshot(s,a)
 assert.doesNotMatch(JSON.stringify(first),/甲河|草稿/)
 const take=(rev,item)=>restore(target,item,{doc,rev},()=>id(9))
 assert.equal(take(1,first),a)
 assert.equal(take(1,first),a)
 s.rooms[a].messages.push(['self','第二句',id(6)])
 assert.equal(take(2,snapshot(s,a)),a)
 target.rooms[a].messages.push(['self','本机',id(7)])
 target.drafts[a]='未发'
 s.rooms[a].messages.push(['self','别处',id(8)])
 const copy=take(3,snapshot(s,a))
 assert.notEqual(copy,a)
 assert.equal(target.rooms[a].messages.at(-1)[1],'本机')
 assert.equal(target.drafts[a],'未发')
 assert.equal(target.rooms[copy].messages.at(-1)[1],'别处')
 assert.throws(()=>conversation({...first,messages:[[b,'串线',id(8)]]}))
})
import {backup,openBackup} from './friends/backup.mjs'
import {remembered} from './friends/library.mjs'
test('已读的原著秘密、标记的私聊和未读章节不进入群聊',async()=>{
 const s=await sample()
 const r=s.rooms[a]
 r.pins=[id(4)]
 assert.deepEqual(remembered(r),[['我','甲的私聊']])
 assert.match(prompt(s,a,a,[]),/甲的私聊/)
 assert.doesNotMatch(prompt(s,g,a,s.rooms[g].messages),/甲河|乙河|私聊|草稿|钥匙|原著摘录/)
})
test('跨日自动推进不复制会话，两边另写消息时保留两份',async()=>{
 const s=await sample(),other=empty()
 const take=rev=>restore(other,snapshot(s,a),{doc:'selected',rev},()=>id(9))
 take(1)
 advance(other.people[a],102)
 advance(s.people[a],101)
 s.rooms[a].messages.push(['self','新内容',id(6)])
 assert.equal(take(2),a)
 assert.equal(other.people[a].chapter,3)
 assert.equal(other.rooms[a].messages.length,2)
 assert.equal(Object.keys(other.rooms).length,1)
 other.rooms[a].messages.push(['self','电脑',id(7)])
 s.rooms[a].messages.push(['self','手机',id(8)])
 assert.notEqual(take(3),a)
 assert.equal(Object.keys(other.rooms).length,2)
})
test('先恢复群聊或先恢复私聊，成员均关联同一好友且群内无私密摘录',async()=>{
 const s=await sample()
 for(const order of [[g,a],[a,g]]){
   const target=empty(),keys={}
   for(const key of order)keys[key]=restore(target,snapshot(s,key),{doc:key,rev:1},()=>id(9))
   assert.equal(keys[a],a)
   assert.ok(target.rooms[keys[g]].members.includes(a))
   assert.equal(target.people[a].chapter,1)
   assert.doesNotMatch(prompt(target,keys[g],a,target.rooms[keys[g]].messages),/甲的私聊|甲河/)
 }
})
test('好友备份能恢复关系、昵称、标记及上限，排除原著、未发草稿和同步状态',async()=>{
 const s=await sample()
 s.nickname='作者'
 s.people[a].limit=2
 s.rooms[a].pins=[id(4)]
 s.rooms[a].link={doc:'CLOUD_PRIVATE',rev:3}
 s.key='OFFLINE_FAKE'
 const file=backup(s)
 assert.doesNotMatch(file,/甲河|乙河|草稿|OFFLINE_FAKE|CLOUD_PRIVATE/)
 let i=10
 const target=openBackup(file,()=>String(i++).padStart(32,'0'))
 assert.equal(target.nickname,'作者')
 const room=Object.values(target.rooms).find(r=>r.members.length===2)
 const p=target.people[room.members[0]]
 assert.equal(p.book,'甲')
 advance(p,109)
 assert.equal(p.chapter,2)
 assert.deepEqual(remembered(target.rooms[room.members[0]]),[['我','甲的私聊']])
 assert.equal(target.rooms[room.members[0]].link,undefined)
 const raw=JSON.parse(file)
 raw.rooms[0].value.messages.push([b,'不属于该私聊',id(9)])
 assert.throws(()=>openBackup(JSON.stringify(raw),()=>id(8)))
})
