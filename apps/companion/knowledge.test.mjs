import {test} from 'node:test'
import assert from 'node:assert/strict'
import {growth} from './friends/growth.mjs'
import {empty,newRoom,excerpts,prompt} from './friends/library.mjs'

function scene(first){
 const s=empty()
 s.people.a={name:'林溪',book:'渡口',chapter:1,limit:1,sourceId:'bridge'}
 s.people.b={name:'船夫',book:'渡口',chapter:1,limit:1,sourceId:'bridge'}
 s.sources.bridge=['第一章\n'+first,'第二章\n林溪看见渡口已经封锁。']
 s.rooms.a=newRoom('林溪',['a'])
 s.rooms.g=newRoom('渡口',['a','b'])
 return s
}
test('mentions, negations, reported speech and adjacent secrets do not establish a viewpoint',()=>{
 for(const line of [
   '林溪不在场，守桥人低声告诉船夫：密信藏在蓝灯座里。',
   '林溪没有听到密信藏在蓝灯座里。',
   '林溪还不知道，密信藏在蓝灯座里。',
   '守桥人没有告诉林溪，密信藏在蓝灯座里。',
   '林溪看见船夫，却没听到密信藏在蓝灯座里。',
   '船夫说：“林溪听见密信藏在蓝灯座里。”',
   '船夫说：“你别问。林溪听见密信藏在蓝灯座里。”',
   '如果林溪听见密信藏在蓝灯座里就好了。',
   '林溪的姐姐看见密信藏在蓝灯座里。',
   '林溪推开门，守桥人在暗处把密信藏在蓝灯座里。',
   '林溪转身离开。守桥人在她背后低声说：“密信藏在蓝灯座里。”'
 ]){
   const s=scene(line+'林溪推开木门。')
   for(const text of [excerpts(s,'a').join(''),prompt(s,'a','a',[]),prompt(s,'a','a',[],'hello')]){
     assert.doesNotMatch(text,/蓝灯座|封锁/,line)
     assert.match(text,/木门|看见船夫|推开门/,line)
   }
 }
})
test('explicit knowledge is private, limited by both progress and the manual ceiling',()=>{
 for(const line of ['林溪当场听见密信藏在蓝灯座里。','船夫告诉林溪，密信藏在蓝灯座里。','林溪亲眼看见密信藏在蓝灯座里。','林溪说：“密信藏在蓝灯座里。”']){
   const s=scene(line)
   s.people.a.chapter=2
   assert.match(prompt(s,'a','a',[]),/蓝灯座/,line)
   assert.doesNotMatch(prompt(s,'a','a',[]),/封锁/)
   s.people.a.limit=2
   assert.match(prompt(s,'a','a',[]),/封锁/)
   assert.doesNotMatch(prompt(s,'g','a',[]),/蓝灯座|封锁/)
   s.rooms.a.card={universe:'au'}
   assert.doesNotMatch(prompt(s,'a','a',[]),/蓝灯座|封锁/)
 }
})
test('an absent original and a zero reading position contribute no excerpts',()=>{
 const s=scene('林溪听到钟声。')
 s.people.a.chapter=0
 assert.deepEqual(excerpts(s,'a'),[])
 delete s.sources.bridge
 s.people.a.chapter=1
 assert.deepEqual(excerpts(s,'a'),[])
})

test('a tentative nickname cannot replace a confirmed name after reopening',()=>{
 const s=scene('林溪走到窗前。')
 const room=s.rooms.a
 room.learning='begin'
 room.messages=[['self','请叫我青禾','m1'],['a','好','m2']]
 for(const [i,line] of ['还是叫我小满看看','以后叫我小满试试','改叫我小满也行','请叫我小满可能','以后就叫我小满开玩笑'].entries()){
   room.messages.push(['self',line,'temp'+i])
   assert.deepEqual(growth(structuredClone(room)).map(f=>f.id),['m1'],line)
 }
 room.messages.push(['self','还是叫我小满吧','last'])
 assert.deepEqual(growth(room).map(f=>f.id),['last'])
})

const knownText='旧码头的琥珀灯'
test('旁白的内心、计划、假设和引号中的转述不进入私聊和主动来信',()=>{
 for(const line of [
  '林溪看见船夫，他心里想的是旧码头的琥珀灯。',
  '林溪看见船夫正想着旧码头的琥珀灯。',
  '林溪推开门——旁边的守卫藏起旧码头的琥珀灯。',
  '林溪将会发现旧码头的琥珀灯。',
  '林溪发现旧码头的琥珀灯了吗？',
  '船夫本想告诉林溪，旧码头的琥珀灯。',
  '船夫说：‘你去问别人。林溪看见旧码头的琥珀灯。’',
  '船夫讲：“这件事，她说过“等天亮。”林溪听到旧码头的琥珀灯。”'
 ]){
   const state=scene(line+'林溪走到渡口。')
   for(const kind of ['reply','hello']){
     const text=prompt(state,'a','a',[],kind)
     assert.ok(!text.includes(knownText),line)
     assert.match(text,/看见船夫|推开门|走到渡口/,line)
   }
 }
})
test('传话只保留有明确来源的一句话，直接看到的内容不混入他人的心理',()=>{
 const a=scene('船夫告诉林溪：“渡船改在东岸等。旧码头的琥珀灯。”')
 const b=scene('林溪亲眼看见，渡船移到东岸，船夫却另有打算。')
 assert.match(excerpts(a,'a')[0],/船夫告诉林溪.*东岸/)
 assert.doesNotMatch(excerpts(a,'a')[0],/琥珀灯/)
 assert.match(excerpts(b,'a')[0],/东岸/)
 assert.doesNotMatch(excerpts(b,'a')[0],/另有打算/)
})
test('其他私聊和分线的历史，即使同作者或消息号相同，也不能混入本房间',()=>{
 const s=scene('林溪看见小船。')
 s.rooms.a.messages=[['self','旧码头的琥珀灯','m']]
 s.rooms.g.messages=[['self','群里只聊渡口','m']]
 assert.throws(()=>prompt(s,'g','a',s.rooms.a.messages),/不属于|变化/)
 assert.throws(()=>prompt(s,'a','a',[['self','伪造引用','m']]),/不属于|变化/)
 assert.match(prompt(s,'g','a',structuredClone(s.rooms.g.messages)),/群里只聊渡口/)
})
