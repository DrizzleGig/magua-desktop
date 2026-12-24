// Private facts are derived only from messages the author actually sent, after consent.
// Store message ids for revocation. No second copy of a private fact in an index or summary.
const excluded=/(?:密码|口令|密钥|验证码|电话|住址|身份证|银行卡|手机号|不要记|别记|不用记|不许记|忘记|忘掉|保密|秘密|https?:|[a-z0-9_-]{16}|\d{6}|@|病历|诊断|卡号|住在|定位|邮箱|护照|支付|登录码|令牌|API\s*key|[０-９]{6})/iu
// Only a complete, named activity can change a plan. "改到周六" alone is ambiguous.
function appointment(line){
 const match=line.match(/^(我们约好|我们说好|说好|约好|我们改到|改到|改成|取消|不用)(?:了)?[，, ]?((?:下周|这周|周|星期)[一二三四五六日天]|今天|明天|后天)(?:早上|中午|下午|晚上|傍晚)?[，, ]?((?:一起)?(?:去|到|在|见|喝|看|吃|写|改|聊|打|爬|逛)[\p{L}\d《》·]{1,24}?)(?:了)?$/u)
 if(!match)return
 const [,verb,day,activity]=match
 return ['约定','plan:'+activity.replace(/^一起/u,''),verb==='取消'||verb==='不用'?'cancel':/改/u.test(verb)?'move':'new',day]
}
function fact(text){
 if(!text||text.length>96||excluded.test(text)||/[？?\n“”「」]/u.test(text))return
 const line=text.trim().replace(/^(?:不对|更正一下|说错了|我改主意了)[，,。\s]+/u,'').replace(/[。！!]+$/u,'')
 if(/(?:吗|么|嘛|呢|吧)$/u.test(line))return
 if(/^(?:我叫|以后叫我|请叫我|现在叫我|改叫我)[\p{L}·]{1,15}$/u.test(line))return ['称呼','name']
 if(/^(?:以后|请|以后请|我希望你)?(?:说话简短一点|回复短一点|少问一点|多说一点|慢慢说|先听我说|别急着给建议|说话直接一点|多用表情|少用表情|不用每次都反问|别每句都反问|别总追问|可以多问我一点|让我先说完|少给建议)$/u.test(line)){
   return ['相处习惯',/表情/u.test(line)?'style:emoji':/说话简短|回复短|多说/u.test(line)?'style:length':/追问|反问|多问/u.test(line)?'style:ask':'style:listen']
 }
 const writing=line.match(/^(?:我(?:的小说|最近|已经|正在|刚刚|刚)?(?:在写|在改|写完了|写到|开始写)?)?《([^《》]{1,30})》(?:[，,]?(?:我|已经|刚刚|刚|又)?(?:写到第.{1,8}章|写到.{1,5}万字|写完了|完结了|要重写了|准备重写|暂停了|开始连载了))$/u)
 if(writing)return ['写作近况','writing:'+writing[1]]
 if(/如果|假如|也许|可能|或许|大概|暂时|开玩笑|是不是|喜欢不喜欢/u.test(line))return
 const taste=line.match(/^(?:其实)?我(?:现在|其实|已经|最近)?(?:不再喜欢|不喜欢|更喜欢|喜欢|讨厌|不吃|爱吃)(.{1,32}?)了?$/u)
 if(taste&&!/[，,。；;]/u.test(taste[1]))return ['偏好','like:'+taste[1]]
 const plan=appointment(line)
 if(plan)return plan
 if(/^(?:我们约好|我们说好|说好了|每周|每个月|我答应你).{1,64}$/u.test(line))return ['约定','plan:'+line]
 if(/^我的生日是(?:[01]?\d|[一二三四五六七八九十]{1,2})月(?:[0-3]?\d|[一二三四五六七八九十]{1,3})[日号]$/u.test(line))return ['你叮嘱的事','birthday']
 if(/^(?:请记住|记住|我的生日是).{1,50}$/u.test(line))return ['你叮嘱的事','note:'+line]
}
// Derived each time from this room, never a second index of private text.
// Include corrections in the exclusion set even after revoking the replacement.
export function relationship(room,priorIds){
 const hidden=new Set(room.forgotten)
 const info={facts:[],hidden,turns:0}
 if(room.members.length!==1)return info
 // An immediate answer can echo a withdrawn name or date, even after learning is turned off.
 function finish(){
   let skip=false,answered=false
   for(const [author,,id] of room.messages){
     if(author==='self'){
       skip=(!answered&&skip)||hidden.has(id)
       answered=false
     }else{
       if(skip)hidden.add(id)
       answered=true
     }
   }
   return info
 }
 if(!room.learning)return finish()
 const start=room.learning==='begin'?-1:room.messages.findIndex(m=>m[2]===room.learning)
 if(start<0&&room.learning!=='begin')return finish()
 const byTopic=new Map()
 let awaiting=false
 for(let i=start+1;i<room.messages.length;i++){
   const [sender,text,id]=room.messages[i]
   if(sender!=='self'){
     if(sender===room.members[0]&&awaiting&&!hidden.has(id)){info.turns++;awaiting=false}
     continue
   }
   if(!hidden.has(id))awaiting=true
   const entry=fact(text)
   if(!entry)continue
   const [kind,key,action,day]=entry
   const previous=byTopic.get(key)
   if(action&&action!=='new'&&!previous)continue
   if(action==='cancel'&&previous.day!==day)continue
   if(previous){
     priorIds?.set(id,previous.id)
     hidden.add(previous.id)
   }
   byTopic.delete(key)
   if(!hidden.has(id)&&action!=='cancel'){
     const item={id,text,kind,index:i,topic:key.split(':')[1]}
     if(action)item.day=day
     byTopic.set(key,item)
   }
 }
 info.facts=[...byTopic.values()]
 return finish()
}
export function growth(room){return relationship(room).facts}
// A reversible hint inferred from completed exchanges only. Never persist a profile or infer a relationship.
export function conversationPace(room,context=relationship(room)){
 if(!room.learning||room.members.length!==1||context.turns<4)return ''
 if(context.facts.some(f=>f.kind==='相处习惯'&&f.topic==='length'))return ''
 const samples=[]
 let answered=false
 for(let i=room.messages.length-1;i>=0&&samples.length<6;i--){
   const [sender,text,id]=room.messages[i]
   if(id===room.learning)break
   // Never pair a reply with an older turn across a withdrawn exchange.
   if(context.hidden.has(id))break
   if(sender===room.members[0]){answered=true;continue}
   if(sender!=='self'||!answered)continue
   answered=false
   if(excluded.test(text)||/^\[表情/u.test(text)||fact(text))continue
   samples.push([...text.trim()].length)
 }
 if(samples.length<4)return ''
 if(samples.filter(n=>n<=12).length>=samples.length*.8)return '最近常用短句，先简短地接一句，别忙着展开。'
 if(samples.filter(n=>n>=45).length>=samples.length*.8)return '最近常讲比较长的故事，先回应其中一个细节，给对方留出讲下去的空间。'
 return ''
}
// Prefer a recent conversational signal to a permanent inference about the user.
export function listeningStyle(room,context=relationship(room)){
 if(!room.learning||room.members.length!==1||context.turns<3||
   context.facts.some(f=>f.kind==='相处习惯'&&['ask','listen'].includes(f.topic)))return ''
 let questions=0,short=0,reply=null
 for(let i=room.messages.length-1;i>=0&&questions<4;i--){
   const [sender,text,id]=room.messages[i]
   if(id===room.learning)break
   if(context.hidden.has(id)||excluded.test(text)){reply=null;continue}
   if(sender==='self'){reply=text.trim();continue}
   if(reply&&/[？?][”」』\s]*$/u.test(text)){
     questions++
     if(/^(?:嗯+|哦+|噢+|还好|一般|没什么|不知道|不想说|算了|随便|好吧|没事)[。…，!！\s]*$/u.test(reply))short++
     else if(questions===1)return ''
   }
   reply=null
 }
 return questions>=3&&short>=3?'最近连续追问时，对方多次简短带过。这一轮先陪着聊，不追问，也别替对方猜原因。':''
}
export function recall(room,context=relationship(room),kind='reply'){
 const facts=context.facts.filter(f=>!room.pins?.includes(f.id))
 const query=[]
 for(let i=room.messages.length-1;i>=0&&query.length<4;i--){
   const [sender,text,id]=room.messages[i]
   if(sender!=='self'&&query.length)break
   if(sender==='self'&&!context.hidden.has(id))query.push(text.slice(-240))
 }
 const latest=query.join('\n')
 const score=f=>{
   const exact=f.topic&&latest.includes(f.topic)
   if(exact)return 10
   if(f.kind==='约定'&&f.day&&latest.includes(f.day))return 8
   if(f.kind==='你叮嘱的事'&&f.text.startsWith('我的生日是')&&latest.includes('生日'))return 9
   if(f.kind==='称呼'||f.kind==='相处习惯')return 6
   if(['偏好','约定','你叮嘱的事'].includes(f.kind)&&f.topic?.length>=3){
     for(let i=0;i+1<f.topic.length;i++)if(latest.includes(f.topic.slice(i,i+2)))return 7
   }
   if(f.kind==='写作近况'&&(kind==='hello'||/写|书|小说|进度|章/u.test(latest)))return 5
   if(f.kind==='约定'&&(kind==='hello'||/说好|约好|约定|答应/u.test(latest)))return 4
   if(f.kind==='偏好'&&/喜欢|吃|喝|偏好/u.test(latest))return 3
   if(f.kind==='你叮嘱的事'&&/叮嘱|要你记|让你记/u.test(latest))return 3
   return 0
 }
 // Only include relevant background. A direct request to recall memories may span topics.
 const broad=/还记得|你记得|你知道我|记住了什么/u.test(latest)
 return facts.reverse().map(f=>({f,rank:score(f)})).filter(({rank})=>rank||broad)
   .sort((a,b)=>b.rank-a.rank).slice(0,8).map(({f})=>[f.kind,f.text])
}
export function forget(room,id){
 if(room.members.length!==1||!room.messages.some(m=>m[2]===id))throw Error('没有找到这句话')
 const priorIds=new Map()
 relationship(room,priorIds)
 const withdrawn=new Set(room.forgotten)
 // Keep revocation of superseded facts when the consent marker later moves.
 for(let current=id;current&&!withdrawn.has(current);current=priorIds.get(current))withdrawn.add(current)
 room.forgotten=[...withdrawn]
 room.pins=(room.pins||[]).filter(mid=>!withdrawn.has(mid))
}
export function nextSpeaker(state,room){
 const last=room.messages.at(-1)
 const peers=room.members
 if(last?.[0]==='self'){
   const named=peers.filter(id=>{
     const remark=state.rooms?.[id]?.remark
     return last[1].includes(state.people[id].name)||(remark&&last[1].includes('@'+remark))
   })
   if(named.length===1)return named[0]
 }
 const previous=[...room.messages].reverse().find(m=>m[0]!=='self')?.[0]
 return peers[(peers.indexOf(previous)+1)%peers.length]
}
export function privateSettings(room,entry){
 if(room.members.length!==1)return
 const known=new Set(room.messages.map(m=>m[2]))
 if(entry.learning!==undefined){
   if(entry.learning!=='begin'&&!known.has(entry.learning))throw Error('自动记忆的起点已变化')
   room.learning=entry.learning
 }
 if(entry.forgotten!==undefined){
   if(!Array.isArray(entry.forgotten)||entry.forgotten.length>known.size||entry.forgotten.some(id=>!known.has(id)))throw Error('忘记的消息不属于这段对话')
   room.forgotten=[...new Set(entry.forgotten)]
   room.pins=(room.pins||[]).filter(id=>!room.forgotten.includes(id))
 }
}
