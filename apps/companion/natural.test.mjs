import test from 'node:test'
import assert from 'node:assert/strict'
import {NaturalChat,mergeDelay} from './friends/natural.mjs'
import {planSteps} from './handset.mjs'
import {nextSpeaker} from './friends/growth.mjs'
import {prompt} from './friends/library.mjs'

test('明确说等后半段时收住，用户交还话头后只接一次',t=>{
  const {room,jobs,chat,tick,say}=setup(t)
  chat.visit('A',room);chat.enable('A',room,5,5)
  say('等我把后半段打完');say('这一章卡了好久');tick(9000)
  assert.equal(jobs.length,0)
  say('我都发完了，你觉得呢');tick(8000)
  assert.equal(jobs.length,1)
})
test('长消息分开发，没发完时不抢话，交还后只回应一次',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('我还有两条消息没发');say('我改了好久');tick(9000)
 say('还是想用第一版');tick(9000)
 assert.equal(jobs.length,0)
 say('好了，该你说了');tick(9000)
 assert.equal(jobs.length,1)
 assert.equal(chat.settings('A').listening,false)
})
function setup(t){
 t.mock.timers.enable({apis:['setTimeout']})
 const jobs=[],chat=new NaturalChat(job=>jobs.push(job))
 const room={members:['friend'],messages:[]}
 const say=(msg='你好')=>{room.messages.push(['self',msg,'a'+room.messages.length]);chat.sent('A',room)}
 const tick=ms=>t.mock.timers.tick(ms)
 return {jobs,chat,room,say,tick}
}
test('半句和组织语言会等待，交还话头才接一次，不把问句或小说台词当成催促',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 for(const [start,end] of [['等下，我还有半句','说完啦，你来接吧'],['我先把这段打完','就说到这，你说说看'],['先别回，我还在组织语言','发好了，轮到你了']]){
   say(start);say('渡口的灯灭了');tick(10000)
   assert.equal(chat.settings('A').listening,true)
   say('台词是“你来接吧”');say('轮到你了？');tick(10000)
   assert.equal(jobs.length,0)
   say(end);assert.equal(chat.settings('A').listening,false)
   say('这条不用回');tick(8000)
   assert.equal(jobs.length,0)
 }
 say('还没发完呢');say('又亮了');tick(10000)
 assert.equal(jobs.length,0)
 say('说完啦，你来接吧');tick(5000)
 assert.equal(jobs.length,1);assert.ok(chat.start(jobs[0],room))
 chat.destroy()
})
test('拆开发的停顿不抢话，明确交还话头才计一次，仍尊重不用回',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 for(const text of ['先别急，我分开发','我这段没打完，等我一下','等我把剩下的发完','你先别说话，我还有几句']){
   say(text);say('渡口那一段改完了');tick(14000)
   assert.equal(jobs.length,0)
   say('发好了，现在你说吧');say('这条不用回');tick(8000)
   assert.equal(jobs.length,0)
   assert.equal(chat.settings('A').listening,false)
 }
 say('我分开发');say('好了，就这些，换你了');tick(mergeDelay)
 assert.equal(jobs.length,1);assert.ok(chat.start(jobs[0],room))
 assert.equal(chat.settings('A').left,4)
 chat.destroy()
})
test('分段发和继续打字跨多条等待，明确交接才开始一次，保留当次不用回',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 for(const [start,end] of [['我分几段发，你先别接','可以接了'],['先别接话，我还没打完','发完了，听听你的想法'],['还有一条，先别急着回','好了，到你说了'],['等我捋一捋','好，这回发完了，你来吧']]){
   say(start);say('最后一章改了两遍');tick(12000)
   assert.equal(chat.settings('A').listening,true)
   say(end);say('这条不用回');tick(4000)
   assert.equal(chat.settings('A').listening,false)
   assert.equal(jobs.length,0)
 }
 say('我还在写，等等');say('后来终于签约了，你觉得呢？');tick(mergeDelay)
 assert.equal(jobs.length,1);assert.ok(chat.start(jobs[0],room))
 assert.equal(chat.settings('A').left,4)
 chat.destroy()
})
test('未授权时不调用，连发三句只生成一次且只记一次额度',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);say();tick(5000);assert.equal(jobs.length,0)
 chat.enable('A',room,5,0)
 for(const msg of ['在吗','下雨了','你带伞了吗']){say(msg);tick(mergeDelay-1)}
 assert.equal(jobs.length,0);tick(1);assert.equal(jobs.length,1)
 const signal=chat.start(jobs[0],room)
 assert.ok(signal);assert.equal(chat.start(jobs[0],room),undefined)
 assert.equal(chat.settings('A').left,4)
 say('还有船票');assert.equal(signal.aborted,true)
 assert.equal(chat.current(jobs[0],room),false)
 chat.destroy();tick(10000);assert.equal(jobs.length,1)
 assert.equal(chat.settings('A'),undefined)
})

test('显示与班次仅在对应设备能力可用时生成明确计划，不把改设置的请求当作读取',()=>{
 const now=new Date(2026,11,24,15),parse=(s,g={boat:true,display:true})=>planSteps(s,now,null,g)
 assert.deepEqual(parse('先查北岸渡口班次，再查自动息屏时间，再查屏幕亮度，再打开BoatLab').map(t=>t.task),
    ['boatGuide','displayGuide','brightnessGuide','open'])
 assert.equal(parse('查屏幕亮度',{}),null)
 assert.equal(parse('查北岸渡口班次',{display:true}),null)
 for(const text of ['把屏幕亮度调到最低','把自动息屏时间改成十分钟','查北岸渡口班次，然后替我付款','查屏幕亮度，再查自动息屏时间，再查屏幕亮度，再查屏幕亮度，再打开BoatLab'])
   assert.equal(parse(text),null)
})

test('分条讲完才接话，切换好友或清空草稿不提前回复，手动结束只生效一次',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('等我发完再回');say('第一件事');tick(8500)
 chat.visit('B',{messages:[],members:['other']})
 assert.equal(chat.resume('A',room),false)
 chat.visit('A',room);say('还有件事');chat.typing('A',room);tick(600000)
 assert.equal(jobs.length,0);assert.equal(chat.settings('A').left,5)
 say('我说完了');tick(mergeDelay)
 assert.equal(jobs.length,1);assert.ok(chat.start(jobs[0],room));chat.finish(jobs[0])
 say('我分几条发');say('下一条');tick(9000)
 assert.ok(chat.resume('A',room));assert.equal(chat.resume('A',room),false)
 tick(mergeDelay);assert.equal(jobs.length,2)
 assert.ok(chat.start(jobs[1],room));assert.equal(chat.settings('A').left,3)
 chat.destroy()
})
test('打字未完会等待，改口让对方别打扰时取消待发回复和来信',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('说到一半');say('等等，我还在打字');say('刚下车')
 tick(7000);assert.equal(jobs.length,0)
 say('发完啦');tick(mergeDelay);assert.equal(jobs.length,1)
 assert.ok(chat.start(jobs[0],room));chat.finish(jobs[0])
 say('我还有一句');say('先不说了')
 assert.equal(chat.settings('A').listening,false)
 room.messages.push(['friend','好','r1']);chat.idle('A',room)
 tick(300001);assert.equal(jobs.length,1)
 say('现在有空了');tick(mergeDelay);assert.equal(jobs.length,2)
 say('别打扰我');assert.equal(chat.start(jobs[1],room),undefined)
 assert.equal(chat.settings('A').left,4);chat.destroy()
})
test('只为支持的第三方计算器生成明确的完整指令，拒绝越界或附带其他操作的请求',()=>{
 const guides={math:true,units:true,display:true}
 const plan=(s,g=guides)=>planSteps(s,new Date(),undefined,g)
 const text='先用 OpenCalc 算 24×5，再用 Fossify 把 2 小时换成秒，再查屏幕亮度'
 assert.deepEqual(plan(text),[{task:'mathGuide',expression:'24×5'},{task:'unitGuide',expression:'2'},{task:'brightnessGuide'}])
 assert.deepEqual(plan('帮我用opencalc计算 3 加上 7'),[{task:'mathGuide',expression:'3+7'}])
 assert.equal(plan(text,{math:true,display:true}),null)
 for(const value of ['用OpenCalc算0×2','用OpenCalc算012+9','用OpenCalc算12+2=14','用OpenCalc算9999*3','用Fossify把100小时换成秒','用Fossify把2小时换成秒并分享','用OpenCalc算2+3，再发送给小李'])assert.equal(plan(value),null,value)
})
test('来信只在已交流的私聊出现，同一句未得到回应时不重复，也消耗上限',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.enable('A',room,5,5)
 chat.visit('A',room);tick(600000);assert.equal(jobs.length,0)
 say();tick(mergeDelay)
 chat.start(jobs[0],room);chat.finish(jobs[0])
 room.messages.push(['friend','到了','r'])
 chat.idle('A',room);tick(299999);assert.equal(jobs.length,1)
 tick(1);assert.equal(jobs[1].kind,'hello')
 chat.start(jobs[1],room);chat.finish(jobs[1])
 room.messages.push(['friend','还带伞吗','r2'])
 chat.visit('A',room);tick(900000)
 assert.equal(jobs.length,2);assert.equal(chat.settings('A').left,3)
 for(let i=0;i<4;i++){
   say();tick(mergeDelay);const job=jobs.at(-1)
   if(chat.start(job,room))chat.finish(job)
 }
 assert.equal(chat.settings('A').left,0);assert.equal(jobs.length,5)
})
test('夜间免打扰只暂停主动来信，不扣额度，仍可对用户连发的消息接话',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.enable('A',room,5,5,true)
 chat.visit('A',room)
 say();tick(mergeDelay)
 assert.ok(chat.start(jobs[0],room,23));chat.finish(jobs[0])
 room.messages.push(['friend','到了','r'])
 for(const hour of [22,0,7]){
   chat.idle('A',room);tick(300000)
   const hello=jobs.at(-1)
   assert.equal(hello.kind,'hello')
   assert.equal(chat.start(hello,room,hour),undefined)
   assert.equal(chat.settings('A').left,4)
 }
 chat.idle('A',room);tick(300000)
 assert.ok(chat.start(jobs.at(-1),room,8))
 assert.equal(chat.settings('A').left,3)
 chat.destroy()
})
test('离开、切换好友、原消息过期或已忘记时不重放',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.enable('A',room,20,0);chat.visit('A',room)
 say();chat.visit('B',{members:['B'],messages:[]});tick(2000);assert.equal(jobs.length,0)
 chat.visit('A',room);say();tick(2000)
 room.forgotten=[jobs[0].last];assert.ok(!chat.start(jobs[0],room))
 say();tick(2000);chat.interrupt();assert.ok(!chat.start(jobs[1],room))
 say();tick(2000);room.messages.push(['friend','其他设备发来','a99'])
 assert.ok(!chat.start(jobs[2],room));assert.equal(chat.settings('A').left,20)
})
test('群聊识别点名、排除私聊资料与主动来信',t=>{
 const {chat}=setup(t)
 const room={members:['a','b'],messages:[['self','阿宁你到了吗','m']],memo:'禁止出现'}
 const state={rooms:{x:room},people:{a:{name:'裴舟',book:'甲'},b:{name:'阿宁',book:'乙'}}}
 assert.equal(nextSpeaker(state,room),'b')
 assert.throws(()=>chat.enable('x',room,20,5))
 assert.throws(()=>prompt(state,'x','a',room.messages,'hello'))
 assert.ok(!prompt(state,'x','b',room.messages).includes('禁止出现'))
})
test('不执行部分识别的组合指令，限制四步，名称与参数独立',()=>{
 const tasks=planSteps('帮我先专注二十五分钟，再明天晚上8点提醒我改稿，然后打开时钟')
 assert.deepEqual(tasks.map(t=>t.task),['timer','calendar','open'])
 assert.equal(tasks[0].minutes,25)
 assert.equal(tasks[1].date.getHours(),20)
 assert.equal(tasks[2].app,'时钟')
 for(const raw of ['先打开时钟，再删除照片','先计时181分钟，再分享选段','打开应用，然后','打开甲，打开乙，打开丙，打开丁，打开戊','打开日历\n发送整本书'])assert.equal(planSteps(raw),null)
})
test('日常查找严格按可用应用拆分，拒绝把无效搜索降级为其他应用的指令',()=>{
 const guides={noteGuide:true,agendaGuide:true,folderGuide:true}
 const plan=s=>planSteps(s,new Date(),undefined,guides)
 assert.deepEqual(plan('在便签里找 Travel，再在日历里查 Travel，再在文件管理器里找图片文件夹'),
   [{task:'noteGuide',query:'Travel'},{task:'agendaGuide',query:'Travel'},{task:'folderGuide',query:'Pictures'}])
 assert.deepEqual(plan('请帮我在 Fossify Notes 搜索 渡口，然后在 Material Files 找播客'),[{task:'noteGuide',query:'渡口'},{task:'folderGuide',query:'Podcasts'}])
 assert.deepEqual(plan('用日历查 春游 2027'),[{task:'agendaGuide',query:'春游 2027'}])
 assert.equal(planSteps('用便签找 Travel'),null)
 for(const s of ['在便签搜索验证码','在日历搜索密码','在便签搜索123456','用日历找明天并删除','在文件管理器搜索constructor','用文件管理器找../','在便签搜索a\u200bb','在便签搜索Travel，再在文件管理器找不存在','用日历查'+'长'.repeat(33)])assert.equal(plan(s),null,s)
})
test('等我打完再回持续等待，讲完才接，临时走开不抢最后一句',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('等我打完再回');tick(6000);say('刚写完一章');tick(9000)
 assert.equal(jobs.length,0)
 say('我讲完了，你怎么看？');tick(6000)
 assert.equal(jobs.length,1)
 say('先忙去了，回头聊');tick(400000)
 assert.equal(jobs.length,1)
 chat.destroy()
})
test('分两条说与补半句跨越停顿，收尾时只接一次',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 for(const text of ['我分两条说','开头又卡住了','还有半句','帮我捋一捋']){say(text);tick(8000)}
 assert.equal(jobs.length,0)
 assert.equal(chat.settings('A').left,5)
 say('好啦，你说');tick(mergeDelay)
 assert.equal(jobs.length,1);assert.ok(chat.start(jobs[0],room))
 assert.equal(chat.settings('A').left,4)
 chat.destroy()
})
test('等下还有几段持续等待，交给对方时只发一次，句尾的拒绝仍优先',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 for(const text of ['等我一下','等下，我还有一段没发完','你听完别急','这段结尾不知道怎么写']){
   say(text)
   if(text!=='等我一下')tick(12000)
 }
 assert.equal(jobs.length,0)
 say('我说完了，你说我该怎么办？');tick(mergeDelay)
 assert.equal(jobs.length,1)
 assert.ok(chat.start(jobs[0],room));chat.finish(jobs[0])
 say('别急，我再说一句');tick(5000)
 say('说完了，换你，不过这次不用回');tick(12000)
 assert.equal(jobs.length,1)
 assert.equal(chat.settings('A').left,4)
 chat.destroy()
})

test('等最后一条时不抢话，书中的交接台词不结束等待',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('先听我把来龙去脉说完')
 say('他指着信说：“最后一条发完了。”');tick(8500)
 assert.equal(jobs.length,0)
 say('等一下，我还有最后一条');say('那封信其实没有寄出去');tick(8500)
 assert.equal(jobs.length,0)
 say('最后一条也发完了');tick(7500)
 assert.equal(jobs.length,1)
 assert.equal(chat.settings('A').listening,false)
})

test('分条发时等待，转述中的提问不交还话题，只接一次明确的交接',t=>{
 const {room,jobs,chat,tick,say}=setup(t)
 chat.visit('A',room);chat.enable('A',room,5,5)
 say('我分三条发，你先别回')
 say('她问：“我说完了，你怎么看？”');tick(12000)
 say('这一段我改了七遍');tick(8000)
 assert.equal(jobs.length,0)
 say('这几条都发完了，你怎么看？');tick(9000)
 assert.equal(jobs.length,1)
 assert.equal(chat.settings('A').listening,false)
})
