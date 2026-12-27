import test from 'node:test'
import assert from 'node:assert/strict'
import {empty,newRoom,memorySuggestions,remembered,prompt} from './friends/library.mjs'
import {growth,conversationPace,listeningStyle,relationship,forget,recall,recentFeedback,supportMode} from './friends/growth.mjs'
import {phoneChat} from './friends/phone-chat.mjs'
import {NaturalChat,mergeDelay} from './friends/natural.mjs'

test('只限定今天的倾听不积累为习惯，完整交流后才按偏好回应',()=>{
  const {room,say}=setup()
  room.learning='begin'
  for(let i=0;i<2;i++){
    say('我又卡文了');say('今天先陪我缓一缓');say('好','p')
  }
  assert.equal(supportMode(room),'')
  for(let i=0;i<2;i++){say('写这章没思路，帮我理理思路');say('看看开场','p')}
  assert.equal(supportMode(room),'help')
  say('今天先听我说');say('好','p');say('谢谢你听我说')
  assert.equal(recentFeedback(room),undefined)
})
test('明确停更和恢复只更新这一本，撤回后旧进度也不回流',()=>{
  const {room,say}=setup()
  room.learning='begin'
  say('《旧桥》写到第三章了');say('《回家》写到第五章了')
  say('《旧桥》先搁一搁')
  assert.deepEqual(growth(room).map(r=>r.text),['《回家》写到第五章了','《旧桥》先搁一搁'])
  say('《旧桥》恢复更新了吗？')
  const latest=say('《旧桥》恢复更新了')
  assert.equal(growth(room).at(-1).id,latest)
  forget(room,latest)
  assert.deepEqual(growth(structuredClone(room)).map(r=>r.text),['《回家》写到第五章了'])
})
test('修订与定稿只更新对应作品，撤销后旧进度不补位，今晚的要求不固化',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('《旧桥》写到第三章了');say('《回家》写到第五章了')
 const last=say('我刚刚把《旧桥》的第三章定稿了')
 say('《回家》第五章重写好了吗？');say('我准备把《回家》第五章重写好了')
 assert.equal(growth(room).at(-1).id,last)
 forget(room,last)
 assert.deepEqual(growth(structuredClone(room)).map(r=>r.text),['《回家》写到第五章了'])
 for(let i=0;i<2;i++){say('就今晚，帮我想想怎么办');say('看看开头','p')}
 assert.equal(supportMode(room),'')
})
function setup(){
 const f=empty()
 f.people.p={name:'小江',book:'渡口',chapter:1}
 f.people.q={name:'阿元',book:'远方',chapter:2}
 const room=f.rooms.p=newRoom('小江',['p'])
 f.rooms.q=newRoom('阿元',['q'])
 f.rooms.g=newRoom('邻里',['p','q'])
 const say=(text,author='self')=>{
   const id='m'+room.messages.length
   room.messages.push([author,text,id])
   return id
 }
 return {f,room,say,request:()=>prompt(f,'p','p',room.messages.slice(-24))}
}
test('连发换题后只唤起新书的进度，重开、遗忘及再次主动问旧书各自生效',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('《回声》写到第八章了');say('嗯','p')
 const id=say('《远山》写到第七章');say('嗯','p')
 for(let i=0;i<15;i++){say('下雨了');say('嗯','p')}
 say('还记得《回声》上次写到哪了吗？');say('换个话题吧')
 assert.deepEqual(recall(room),[])
 say('《远山》的进度呢？');say('好了，就这些，换你了')
 assert.deepEqual(recall(structuredClone(room)),[['写作近况','《远山》写到第七章']])
 assert.doesNotMatch(request(),/第八章/)
 forget(room,id)
 assert.deepEqual(recall(structuredClone(room)),[])
 say('好的','p');say('再说说《回声》的进度')
 assert.deepEqual(recall(room),[['写作近况','《回声》写到第八章了']])
})
test('只沿用紧邻的作者书名，不能从角色回复、撤回、换题或多本中猜测',()=>{
 for(const which of ['ok','two','actor','withdraw','forget','switch','restart','older','private']){
   const {room,say}=setup()
   room.learning='begin'
   const fact=say('《海边》写到第七章');say('嗯','p')
   say('《灯火》写到第三章');say('嗯','p')
   for(let i=0;i<18;i++){say('下雨了');say('嗯','p')}
   const id=say(which==='two'?'《海边》和《灯火》':which==='actor'?'要聊小说吗':which==='private'?'《海边》别记':'我想说说《海边》')
   say('《灯火》吗','p')
   if(which==='older'){say('雨停了');say('是啊','p')}
   if(which==='switch')say('换个话题吧')
   if(which==='restart')room.learning=id
   if(which==='withdraw')forget(room,id)
   if(which==='forget')forget(room,fact)
   say('你还记得这本写到哪了吗？')
   assert.deepEqual(recall(structuredClone(room)),which==='ok'?[['写作近况','《海边》写到第七章']]:[],which)
 }
})
test('同一条里换题或交还话头时保留真正的新内容',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('《灯火》写到第三章');say('嗯','p')
 say('《海边》写到第七章');say('嗯','p')
 say('《灯火》卡住了，帮我想想，换个话题，说说《海边》的进度，你怎么看？')
 assert.match(request(),/只接换题之后/)
 assert.doesNotMatch(request(),/做得到的办法/)
 assert.deepEqual(recall(room),[['写作近况','《海边》写到第七章']])
 say('前几天好委屈');say('我的小说终于签约了，你觉得呢？')
 assert.match(request(),/一起高兴/)
 say('如果终于签约了，你觉得呢？')
 assert.doesNotMatch(request(),/一起高兴/)
})
test('分开说的纠正只影响下一次相似难题，撤回后不沿用',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('开头卡住了，给我个办法');say('试试倒叙','p')
 const first=say('不是让你想办法')
 const last=say('先听我讲就行')
 assert.match(request(),/不给解决方案/)
 say('我听着呢','p');say('结尾又卡住了')
 assert.match(request(),/上回对方不想继续试办法/)
 forget(room,last)
 assert.ok(relationship(room).hidden.has(first))
 assert.doesNotMatch(request(),/上回对方不想继续试办法|先听我讲就行|不是让你想办法/)
})
test('同条消息换题后只保留最后的意图，不能把已放弃的请求算成习惯',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('帮我捋捋');say('换个话题，昨晚下雨了');say('雨大吗','p')
 say('结尾卡住了，帮我捋捋');say('好','p')
 assert.equal(supportMode(room),'')
 say('换个话题，想听你说说办法，先不聊这个，下午去划船')
 assert.doesNotMatch(request(),/先给一个做得到的办法/)
 say('我也想去','p')
 assert.equal(supportMode(room),'')
})
test('口语报进度保留完整书名，定向问书不带出无关偏好，撤回也不退回旧稿',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('我喜欢桂花茶');say('好','p')
 const old=say('我今天把《河岸:下》更到第十二章了');say('好','p')
 say('《河岸:上》今天更新到了第九章');say('好','p')
 const latest=say('《河岸:下》写到12.5万字啦');say('好','p')
 for(const text of ['如果《河岸:下》写到18万字啦','《河岸:下》更新到了第十六章吗','《河岸:下》写到第十章了吗？','我打算把《河岸:下》更到第十九章'])say(text)
 say('还记得《河岸:下》写到哪了吗？')
 assert.deepEqual(recall(structuredClone(room)),[['写作近况','《河岸:下》写到12.5万字啦']])
 forget(room,latest)
 assert.ok(relationship(room).hidden.has(old))
 assert.deepEqual(recall(room),[])
 assert.ok(growth(room).some(f=>f.text.includes('第九章')))
 say('以后回复短一点吧')
 assert.ok(growth(room).some(f=>f.kind==='相处习惯'&&f.topic==='length'))
})
test('有明确反馈才在同类难题中延续接话方式，新选择和撤回优先',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('结尾卡住了，想听你说说办法');say('从结尾往前推','p')
 const helpful=say('你这么一说我知道怎么写了');say('好呀','p')
 say('写到这里又卡住了，你怎么看？')
 assert.match(request(),/对方明确说有用/)
 say('听我把话说完就行')
 assert.match(request(),/不给解决方案/)
 forget(room,helpful)
 assert.equal(recentFeedback(room),undefined)
})
test('换题或明确说不要记的求助不积累为习惯，连续两次完整请求才调整',()=>{
 for(const end of ['换个话题吧','这次别记']){
   const {room,say}=setup()
   room.learning='begin'
   say('写不下去了，想听你说说办法');say(end);say('收到','p')
   say('还是写不下去，想听你说说办法');say('试试从结尾写','p')
   assert.equal(supportMode(room),'')
   say('卡住了，帮我想想');say('好','p')
   assert.equal(supportMode(room),'help')
 }
})
test('分两条纠正求助方式，按新要求切回建议，忘掉后不沿用纠正',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('结尾卡住了，给我个建议');say('提前写结局','p')
 const first=say('不是要你出主意')
 const second=say('听我说完就好')
 say('嗯','p');say('又卡文了')
 assert.match(request(),/上回对方不想继续试办法/)
 say('想听你说说办法')
 assert.doesNotMatch(request(),/上回对方不想继续试办法/)
 forget(room,second)
 assert.ok(relationship(room).hidden.has(first))
 assert.doesNotMatch(request(),/不是要你出主意|听我说完就好/)
})
test('作者报新进度按书名更正，查上回写到哪不混进另一本，撤回不退回旧章',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 const old=say('《回声》写到第三章');say('第三章呀。','p')
 const current=say('《回声》写到第八章了');say('有进展了！','p')
 say('《远山》写到第七章');say('嗯','p')
 for(const text of ['如果《回声》写到第十章了','《回声》写到第几章了','《回声》写到第九章了吗','《回声》写到第几章？'])say(text)
 assert.deepEqual(growth(room).map(f=>f.id),[current,'m4'])
 assert.ok(relationship(room).hidden.has(old))
 for(let i=0;i<16;i++){say('今天有风');say('是呢','p')}
 say('还记得《回声》上次写到哪了吗？')
 assert.deepEqual(recall(structuredClone(room)),[['写作近况','《回声》写到第八章了']])
 assert.match(request(),/第八章/)
 assert.doesNotMatch(request(),/第三章|第七章/)
 forget(room,current)
 assert.doesNotMatch(request(),/第三章|第八章|第七章/)
 assert.equal(room.messages[0][1],'《回声》写到第三章')
})
test('卡文求助后明确改口希望先听，能解释、按处境使用、让位给本次要求和撤回',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('写不下去了，帮我捋一捋');say('换个开头试试？','p')
 const id=say('这招没用，先听我说就好');say('好，我先听你说。','p')
 assert.deepEqual(recentFeedback(structuredClone(room)),{id,mode:'listen',writing:true,corrected:true})
 say('开头又卡住了')
 assert.match(request(),/上回对方不想继续试办法/)
 assert.doesNotMatch(request(),/说舒服了|对方明确说有用/)
 say('还是帮我想想')
 assert.doesNotMatch(request(),/上回对方不想继续试办法/)
 assert.match(request(),/做得到的办法/)
 say('试着从声音写起。','p');say('我今天有点烦')
 assert.doesNotMatch(request(),/上回对方不想继续试办法/)
 forget(room,id);assert.equal(recentFeedback(room),undefined)
 const other=setup()
 other.room.learning='begin'
 other.say('我想吃饭');other.say('面条？','p');other.say('这招没用，先听我说就好')
 assert.equal(recentFeedback(other.room),undefined)
})
test('更正书稿进度不吞掉仍在六轮内的接话依据，明示遗忘仍会截断',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('等我打完再回');say('开头又卡住了');say('帮我捋一捋');say('我讲完了，你怎么看？')
 say('从动作开始？','p')
 const id=say('这招没用，先听我说就好');say('你慢慢说。','p')
 say('开头又卡住了');say('我在。','p')
 const old=say('《回声》写到第三章');say('第三章了呀','p')
 say('《回声》写到第八章了');say('进展很快','p')
 say('还记得《回声》上次写到哪了吗？');say('第八章','p')
 assert.equal(recentFeedback(structuredClone(room))?.id,id)
 assert.doesNotMatch(request(),/第三章/)
 const withdrawn=structuredClone(room)
 forget(withdrawn,old)
 assert.equal(recentFeedback(withdrawn),undefined)
 const noSource=structuredClone(room)
 forget(noSource,id)
 assert.equal(recentFeedback(noSource),undefined)
 say('晚风真舒服');say('嗯。','p')
 assert.equal(recentFeedback(room),undefined)
})
test('分条中途换话题，先前的求助或情绪不影响后面的新话题',()=>{
 const {say,request}=setup()
 say('我有点委屈，帮我想想');say('换个话题吧');say('窗外的猫又来了')
 assert.doesNotMatch(request(),/做得到的办法|上次静静听完/)
 assert.match(request(),/只接换题之后的新内容/)
})
test('从明确的回应学习一次具体相处方式，可查看原话，切换话题、反悔、遗忘和群聊都受限',()=>{
 const {room,say,request,f}=setup()
 room.learning='begin'
 say('我分两条说');say('开头又卡住了');say('帮我捋一捋');say('好啦，你说')
 assert.match(request(),/做得到的办法/)
 say('把信放在桌上。','p')
 const id=say('这招有用');say('好呀。','p')
 assert.deepEqual(recentFeedback(structuredClone(room)),{id,mode:'help',writing:true})
 say('我有点委屈')
 assert.doesNotMatch(request(),/对方明确说有用/)
 say('我在呢。','p');say('写到这里又卡住了')
 assert.match(request(),/对方明确说有用/)
 say('今天只想吐槽')
 assert.match(request(),/只想被听见/)
 assert.doesNotMatch(request(),/对方明确说有用/)
 say('换个话题吧')
 assert.match(request(),/对方想换个话题/)
 assert.equal(recentFeedback({...room,members:['p','q']}),undefined)
 assert.doesNotMatch(prompt(f,'p','p',room.messages,'hello'),/对方明确说有用/)
 forget(room,id)
 assert.doesNotMatch(request(),/这招有用|对方明确说有用|好呀。/)
 assert.equal(recentFeedback(room),undefined)
 assert.equal(room.messages.find(m=>m[2]===id)[1],'这招有用')
})
test('已有消息后开启学习也可从第一轮反馈调整，不回溯授权前的内容',()=>{
 const {room,say}=setup()
 room.learning=say('之前的消息')
 say('开头卡住了，帮我想想');say('从动作开始呢？','p')
 const id=say('这招有用')
 assert.deepEqual(recentFeedback(room),{id,mode:'help',writing:true})
 room.learning=room.messages[1][2]
 assert.equal(recentFeedback(room),undefined)
})
test('撤下旧名字不影响之后完整的求助反馈，不拼接跨撤回边界的两段话',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('以后叫我阿澄');say('别再叫我阿澄了');say('以后回复详细一点')
 const question=say('我分两条说\n开头又卡住了\n帮我捋一捋')
 say('从动作开始吧。','p')
 const id=say('这招有用');say('好呀。','p');say('开头又卡住了')
 assert.deepEqual(recentFeedback(room),{id,mode:'help',writing:true})
 assert.match(request(),/对方明确说有用/)
 assert.doesNotMatch(request(),/以后叫我阿澄|从动作开始吧/)
 const copy=structuredClone(room)
 forget(copy,copy.messages[4][2])
 assert.equal(recentFeedback(copy),undefined)
 forget(room,question)
 assert.equal(recentFeedback(room),undefined)
 const second=setup()
 second.room.learning='begin'
 second.say('开头卡住了');const cut=second.say('别的事');second.say('帮我想想')
 second.say('写一下。','p');second.say('这招有用')
 forget(second.room,cut)
 assert.equal(recentFeedback(second.room),undefined)
})
test('情绪反馈只影响同类处境，超过六次回复或明确表示没帮助就失效',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('今天好烦，先陪陪我');say('我在呢','p');say('说出来舒服多了');say('嗯。','p')
 say('今天很难过');assert.match(request(),/上次静静听完/)
 const copy=structuredClone(room)
 say('我不喜欢这样');assert.equal(recentFeedback(room),undefined)
 for(let i=0;i<6;i++)copy.messages.push(['p','是呀','p'+i],['self','好','s'+i])
 assert.equal(recentFeedback(copy),undefined)
 const partial=setup()
 partial.room.learning='begin'
 partial.say('我卡住了');partial.say('这招有用')
 assert.equal(recentFeedback(partial.room),undefined)
})
test('明确撤掉称呼只撤对应名字，以后的长短偏好相互覆盖，原话仍保留',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 const name=say('以后叫我阿澄')
 room.pins=[name]
 say('阿澄，晚上好。','p')
 say('别再叫我小满了')
 assert.equal(growth(room)[0].text,'以后叫我阿澄')
 say('别再叫我阿澄了')
 assert.deepEqual(growth(structuredClone(room)),[])
 assert.deepEqual(remembered(room),[])
 assert.doesNotMatch(request(),/以后叫我阿澄|晚上好/)
 say('回复短一点');say('今天回复详细一点')
 assert.equal(growth(room).at(-1).text,'回复短一点')
 const recent=say('以后回复详细一点')
 for(let i=0;i<80;i++){say('在吗');say('在','p')}
 assert.match(request(),/以后回复详细一点/);assert.doesNotMatch(request(),/回复短一点/)
 forget(room,recent)
 assert.deepEqual(growth(room),[])
 assert.ok(room.messages.some(m=>m[2]===name))
})

test('自愿开启后根据实际交流形成相处习惯，久远的偏好和作品进度可再次被想起',()=>{
 const {f,room,say,request}=setup()
 room.learning=say('以后叫我旧名字')
 say('请叫我小芽')
 say('以后回复短一点')
 say('我喜欢桂花茶')
 say('《城外》写到第五章')
 say('《城外》写完了')
 for(let i=0;i<36;i++){
   say('我喜欢甜点'+i)
   say('嗯，听到了','p')
 }
 say('还记得桂花茶吗？');say('还有《城外》呢？')
 const text=request()
 assert.equal(relationship(room).turns,36)
 assert.equal(recall(room).length,8)
 assert.ok(growth(room).length>24)
 for(const expected of ['我喜欢桂花茶','《城外》写完了','回复短一点','小芽','调整语气'])assert.ok(text.includes(expected),expected)
 assert.doesNotMatch(text,/旧名字|第五章/)
 for(const k of ['g','q'])assert.doesNotMatch(prompt(f,k,f.rooms[k].members[0],[]),/小芽|城外|桂花茶|调整语气/)
 delete room.learning
 assert.deepEqual(growth(room),[])
 assert.doesNotMatch(request(),/我喜欢桂花茶|《城外》写完了|回复短一点|调整语气/)
})
test('偏好纠正后原话仍在本地历史，旧标记、旧引用和近期消息不能再把过期偏好带进提示',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 const old=say('我喜欢红茶')
 room.pins=[old]
 const last=say('我不喜欢红茶了')
 const local=phoneChat({chatDevice:{p:{quotes:{[last]:old}}}})
 assert.equal(local.context('p',room,{}),'')
 assert.deepEqual(remembered(room),[])
 assert.doesNotMatch(request(),/我喜欢红茶/)
 assert.match(request(),/我不喜欢红茶了/)
 forget(room,last)
 assert.doesNotMatch(request(),/红茶/)
 assert.equal(local.context('p',room,{}),'')
 assert.deepEqual(memorySuggestions(room),[])
 assert.equal(room.messages.length,2)
})
test('不从角色的发言、敏感话题或含糊的提问形成新事实',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('请记住验证码０１２３４５')
 say('请记住我的支付信息')
 say('我喜欢桂花茶吗？')
 say('我叫小鱼','p')
 say('我喜欢《渡口》里的角色吗？')
 assert.deepEqual(growth(room),[])
})
test('输入法选词与连续输入不抢答，已中断任务不会通过草稿复活',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {room,say}=setup(),jobs=[]
 const chat=new NaturalChat(j=>jobs.push(j))
 const wait=ms=>t.mock.timers.tick(ms)
 chat.enable('p',room,5,0)
 chat.visit('p',room)
 say('等等');chat.sent('p',room);wait(1300)
 chat.typing('p',room,true);wait(5000)
 assert.equal(jobs.length,0)
 chat.typing('p',room);wait(1200);chat.typing('p',room);wait(1200)
 assert.equal(jobs.length,0)
 say('我还没说完');chat.sent('p',room);wait(mergeDelay*3)
 assert.equal(jobs.length,0)
 const last=say('现在可以说了')
 chat.sent('p',room);wait(mergeDelay)
 assert.equal(jobs.length,1)
 assert.equal(jobs[0].last,last)
 assert.ok(chat.start(jobs[0],room))
 chat.finish(jobs[0])
 say('先停一下');chat.sent('p',room);chat.interrupt()
 chat.typing('p',room);wait(3000)
 assert.equal(jobs.length,1)
 assert.equal(chat.settings('p').left,4)
})
test('用户说晚安后不主动打扰，等本人重新说话再恢复来信',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {room,say}=setup(),jobs=[]
 const chat=new NaturalChat(j=>jobs.push(j))
 chat.enable('p',room,5,5)
 say('今天先这样吧，晚安啦。');say('好梦','p');chat.visit('p',room)
 t.mock.timers.tick(300001)
 assert.equal(jobs.length,0)
 assert.equal(chat.settings('p').left,5)
 say('早呀');say('早，吃过了吗','p')
 chat.idle('p',room);t.mock.timers.tick(300001)
 assert.equal(jobs[0].kind,'hello')
})

test('跨七次重开后仍识别饮品更正和新称呼，忘记时不把原偏好带回来',()=>{
 const {f,room,say,request}=setup()
 room.learning='begin'
 say('以后请叫我青禾')
 room.pins=[say('我喜欢喝桂花茶')]
 say('下次给你留桂花茶。','p')
 let correction
 for(let day=1;day<=7;day++){
   if(day===4)correction=say('我现在不喝桂花茶了')
   for(let j=0;j<9;j++){say('路过了第'+day+'个路口');say('嗯','p')}
   Object.assign(room,JSON.parse(JSON.stringify(room)))
 }
 say('还记得我喝不喝桂花茶吗？')
 assert.match(request(),/我现在不喝桂花茶了/)
 assert.match(request(),/青禾/)
 assert.doesNotMatch(request(),/喜欢喝桂花茶|给你留桂花茶/)
 assert.doesNotMatch(prompt(f,'g','p',[]),/桂花茶|青禾/)
 forget(room,correction)
 assert.equal(growth(room).some(f=>f.text.includes('桂花茶')),false)
 assert.deepEqual(room.pins,[])
 assert.doesNotMatch(request(),/不喝桂花茶了|喜欢喝桂花茶|给你留桂花茶/)
})

test('改昵称和饮食习惯按同一个主题更正，重开、置顶与遗忘都不会复活旧内容',()=>{
 const {f,room,say,request}=setup()
 room.learning='begin'
 const old=say('我喜欢吃香菜');say('我也喜欢香菜','p')
 const first=say('以后叫我青禾');say('好的，青禾','p')
 room.pins=[first,old]
 const food=say('我最近不吃香菜了');say('我知道了','p')
 assert.doesNotMatch(request(),/对方刚说了自己的偏好/)
 say('我现在不吃香菜了')
 assert.match(request(),/对方刚说了自己的偏好/)
 room.messages.pop()
 const name=say('以后还是叫我小满吧');say('好，小满','p')
 for(let i=0;i<80;i++){say('聊聊桥边的景色');say('水声很轻','p')}
 Object.assign(room,JSON.parse(JSON.stringify(room)))
 say('你还记得我的称呼和偏好吗')
 assert.deepEqual(growth(room).map(x=>x.id),[food,name])
 assert.match(request(),/小满/);assert.match(request(),/不吃香菜了/)
 assert.doesNotMatch(request(),/青禾|喜欢吃香菜/)
 assert.doesNotMatch(prompt(f,'g','q',[]),/小满|青禾|香菜/)
 forget(room,name);forget(room,food)
 assert.deepEqual(room.pins,[])
 assert.doesNotMatch(request(),/小满|青禾|香菜/)
 assert.equal(room.messages[0][1],'我喜欢吃香菜')
})
test('短句反复和原话更正分别影响本轮提示，不拿遗忘内容做判断',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 const old=say('聊两句');say('好。','p')
 say('还有一件事');say('好！','p')
 say('以后还是叫我小满吧')
 assert.match(request(),/前两次回答相同/)
 assert.match(request(),/刚指定的新称呼/)
 forget(room,old)
 assert.doesNotMatch(request(),/前两次回答相同/)
 say('还是帮我想想')
 assert.match(request(),/做得到的办法/)
 assert.doesNotMatch(request(),/刚指定的新称呼/)
})
test('多次求助后才试着提办法，临时倾诉优先，重复回复和撤回都不继续套用',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 const first=say('帮我想想');say('给点建议');say('先看看人物动机。','p')
 say('今天卡文');say('先看看人物动机。','p')
 say('又卡住了')
 assert.doesNotMatch(request(),/最近有难题/)
 assert.match(request(),/前两次回答相同/)
 say('先听我说，不过还是帮我出个主意');assert.match(request(),/做得到的办法/)
 say('换个场景看看。','p');say('开头又卡住了')
 assert.match(request(),/最近有难题/)
 say('帮我分析');say('不，不用给我建议');say('我说完了')
 assert.match(request(),/这次只想被听见/)
 assert.doesNotMatch(request(),/最近有难题|做得到的办法/)
 say('那还是帮我想想吧');assert.match(request(),/做得到的办法/)
 say('别急着分析');assert.match(request(),/这次只想被听见/)
 say('今天又卡住了','p');say('又卡文了');assert.doesNotMatch(request(),/最近有难题/)
 forget(room,first);delete room.learning
 assert.doesNotMatch(request(),/最近有难题/)
})
test('同一轮重复不学习，只有多次完整倾诉才在下次难过时先听，建议、好消息、遗忘和关闭均优先',()=>{
 const {f,room,say,request}=setup()
 room.learning='begin'
 const first=say('我只想吐槽')
 say('只想吐槽');say('慢慢说','p')
 say('过桥了');say('好','p')
 say('有点烦')
 assert.doesNotMatch(request(),/多次选择先说说/)
 say('今天只想说说');say('我听着','p')
 say('这章又被拒了，很难过')
 assert.match(request(),/多次选择先说说/)
 assert.doesNotMatch(prompt(f,'g','q',[]),/多次选择先说说/)
 say('那你帮我想想');say('我说完了')
 assert.match(request(),/做得到的办法/)
 assert.doesNotMatch(request(),/多次选择先说说/)
 say('好','p');say('好消息，我终于写完了')
 assert.match(request(),/一起高兴/)
 say('真好','p');say('今天也有点烦')
 assert.doesNotMatch(request(),/多次选择先说说/)
 forget(room,first);delete room.learning
 assert.doesNotMatch(request(),/多次选择先说说/)
})
test('分开发的否定和建议只影响同类对话，不跨撤回、账号或开关',()=>{
 for(const cut of ['first','last','disable','before','group']){
   const {room,say,request}=setup()
   room.learning='begin'
   say('结尾卡住了，给我个建议');say('试试把结局提前','p')
   const first=say('这招没用')
   const last=say('先听我说就好')
   say('我听着呢','p')
   say('又卡文了')
   assert.deepEqual(recentFeedback(room),{id:last,mode:'listen',corrected:true,writing:true})
   assert.match(request(),/上回对方不想继续试办法/)
   say('我还是想听听你的建议')
   assert.doesNotMatch(request(),/上回对方不想继续试办法/)
   if(cut==='group')room.members.push('q')
   else if(cut==='disable')room.learning=undefined
   else if(cut==='before')room.learning=first
   else forget(room,cut==='first'?first:last)
   if(cut==='last'){
     assert.ok(room.forgotten.includes(first))
     assert.doesNotMatch(request(),/这招没用|先听我说就好/)
   }
   assert.equal(recentFeedback(room),undefined)
 }
})
test('几条合成一轮看长短，简短开场后接着讲不当成拒绝回答',()=>{
 const {room,say}=setup()
 room.learning='begin'
 for(let i=0;i<4;i++){
   say('你今天怎么样？','p')
   say('嗯')
   say('我在河边走了一会，想起上次和你聊的那段故事，打算把结尾挪到下雨那天，让他们在船上再见一面。')
   say('就是这样')
   say('我听到了','p')
 }
 assert.match(conversationPace(room),/长的故事/)
 assert.equal(listeningStyle(room),'')
 room.learning=undefined
 assert.equal(conversationPace(room),'')
 const other=setup()
 other.room.learning='begin'
 for(let i=0;i<3;i++){other.say('你今天怎么样？','p');other.say('嗯');other.say('后来有件事想和你聊聊')}
 assert.equal(listeningStyle(other.room),'')
})
test('刚写完一章的口语说法按作品更新，保留原话和撤回边界',()=>{
 const {room,say}=setup()
 room.learning='begin'
 const old=say('《渡口》写到第七章')
 say('《远山》写到第一章')
 const recent=say('我刚写完了《渡口》的第八章')
 say('《渡口》第九章写完了吗？')
 say('如果《渡口》第九章写完了')
 say('明天再聊吧','p')
 say('还记得《渡口》写到哪了吗？')
 assert.deepEqual(recall(structuredClone(room)),[['写作近况','我刚写完了《渡口》的第八章']])
 forget(room,recent)
 assert.ok(room.forgotten.includes(old))
 assert.deepEqual(recall(structuredClone(room)),[])
 assert.equal(growth(room).length,1)
 say('《渡口》第十章写完了')
 assert.equal(growth(room).at(-1).text,'《渡口》第十章写完了')
})

test('更正后关闭再开启，旧称呼、引用、旧置顶和紧跟的回应均不能回流',async()=>{
 const {stopLearning}=await import('./friends/growth.mjs')
 const {room,say,f}=setup()
 room.learning='begin'
 const old=say('请叫我青禾')
 const echo=say('好的，青禾。','p')
 const newer=say('以后叫我望舒')
 say('好，望舒。','p')
 const extra=say('记住周末一起去散步')
 room.pins=[old,echo,extra]
 const device=phoneChat({})
 device.select('p',room,extra)
 device.select('p',room,old)
 say('还记得吗')
 device.attach('p',room)
 stopLearning(room)
 assert.deepEqual(room.pins,[extra])
 assert.ok(room.forgotten.includes(old))
 assert.ok(!room.forgotten.includes(newer))
 assert.ok(!room.learning)
 room.learning=room.messages.at(-1)[2]
 const state=structuredClone(f)
 const reopened=state.rooms.p
 assert.equal(device.context('p',reopened,state.people),'')
 assert.doesNotMatch(prompt(state,'p','p',reopened.messages,'hello'),/青禾/)
 assert.equal(reopened.messages[0][1],'请叫我青禾')
 assert.deepEqual(growth(reopened),[])
})
test('写作进度的常用说法更新同一本书，问句和暂定目标不会替换实情',()=>{
 const {room,say,request}=setup()
 room.learning='begin'
 say('《云港》写到第三章')
 say('《潮汐》写到第一章了')
 const now=say('我刚把《云港》写到第十二章了')
 for(const line of ['我准备把《云港》写到第十三章','《云港》写到第十四章了吗？','我计划写完《云港》'])say(line)
 assert.deepEqual(growth(room).map(f=>f.id),['m1',now])
 for(let i=0;i<27;i++)say('嗯','p')
 say('你还记得《云港》写到哪了吗？')
 assert.match(request(),/第十二章/)
 assert.doesNotMatch(request(),/潮汐|第三章|第十三章/)
 forget(room,now)
 assert.doesNotMatch(request(),/第十二章|第三章/)
})
test('试探性的约定和不确定的称呼不成为长期事实，取消约定不会恢复原时间',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('我们约好周五一起看电影')
 const moved=say('改到周日看电影')
 say('我们约好周六看电影怎么样')
 say('我叫小舟大概可以吧')
 say('每周末要不要一起打球')
 assert.deepEqual(growth(room).map(f=>f.id),[moved])
 say('取消周日看电影')
 assert.deepEqual(growth(room),[])
})
test('撤回后只计算新来回，旧回复不丢掉其后第一个完整的新回合',()=>{
 const {room,say}=setup()
 room.learning='begin'
 const withdrawn=say('以后多说一点')
 say('好，我记得','p')
 forget(room,withdrawn)
 for(let n=0;n<3;n++){say('到家了');say('晚安','p')}
 assert.equal(conversationPace(room),'')
 say('回家了')
 assert.equal(conversationPace(room),'')
 say('辛苦了','p')
 assert.match(conversationPace(room),/短句/)
 assert.equal(relationship(room).facts.length,0)
})
test('撤回的回复隔开新一轮，后续四轮才调整节奏，同轮撤回不把尾句单算一轮',()=>{
 const {room,say}=setup()
 room.learning='begin'
 const old=say('以后多说一点')
 say('好','p')
 forget(room,old)
 for(let i=0;i<3;i++){say('在路上');say('慢点走','p')}
 assert.equal(conversationPace(room),'')
 say('到了');say('好','p')
 assert.match(conversationPace(room),/短句/)
 const next=setup()
 next.room.learning='begin'
 const hidden=next.say('我一直在想那段话'.repeat(8))
 next.say('嗯');next.say('我听着','p')
 forget(next.room,hidden)
 for(let i=0;i<3;i++){next.say('在路上');next.say('好','p')}
 assert.equal(conversationPace(next.room),'')
})
test('上一轮的隐藏回复不能让包含敏感消息的新回合重新参与学习',()=>{
 const {room,say}=setup()
 room.learning='begin'
 const previous=say('以后多说一点')
 say('行','p')
 forget(room,previous)
 say('密码不要记')
 say('到了')
 say('好的','p')
 for(let i=0;i<3;i++){say('在路上');say('好','p')}
 assert.equal(conversationPace(room),'')
 say('到了');say('好','p')
 assert.match(conversationPace(room),/短句/)
})

test('校对与精修按书名更新，反馈只在对应情景下使用，忘记后不再引用',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('《旧桥》写到第三章了')
 say('《潮汐》写到第五章了')
 const rev=say('我把《旧桥》的第三章校对完了')
 say('《潮汐》第五章精修完了吗？')
 say('我准备把《潮汐》的第五章精修完了')
 say('我不喜欢这样')
 assert.deepEqual(growth(room).map(f=>f.text),['《潮汐》写到第五章了','我把《旧桥》的第三章校对完了'])
 forget(room,rev)
 assert.deepEqual(growth(structuredClone(room)).map(f=>f.text),['《潮汐》写到第五章了'])
 say('结尾又卡住了，给我点建议');say('把信提前放进抽屉。','p')
 const id=say('照你说的改完顺多了')
 assert.deepEqual(recentFeedback(room),{id,mode:'help',writing:true})
 forget(room,id)
 assert.equal(recentFeedback(structuredClone(room)),undefined)
})

test('按书更新章内位置，排除打算和转述，撤回后不补猜最近一本',()=>{
 const {room,say}=setup()
 room.learning='begin'
 say('《旧桥》写到第三章了')
 say('《回家》第五章修到最后一段了')
 const id=say('我把《旧桥》的第四章写到3500字了')
 say('准备把《回家》第五章写到5000字')
 say('《回家》第五章改到一半了吗？')
 say('“《旧桥》第四章改到一半了”')
 say('我喜欢你刚才那样回我')
 assert.deepEqual(growth(room).map(f=>f.text),['《回家》第五章修到最后一段了','我把《旧桥》的第四章写到3500字了'])
 forget(room,id)
 say('第四章写到最后一段了')
 assert.deepEqual(growth(structuredClone(room)).map(f=>f.text),['《回家》第五章修到最后一段了'])
})
test('针对刚才的建议或倾听给予的反馈能撤回，不改变长期喜好',()=>{
 for(const [question,answer,feedback,mode] of [
   ['结尾卡住了，给我点建议','从来信写起','按你说的改了一下，顺多了','help'],
   ['写这一章很烦，先听我说','我在听','谢谢你等我说完','listen']
 ]){
   const {room,say}=setup();room.learning='begin'
   say(question);say(answer,'p');const id=say(feedback)
   assert.deepEqual(recentFeedback(room),{id,mode,writing:true})
   forget(room,id)
   assert.equal(recentFeedback(structuredClone(room)),undefined)
 }
})
