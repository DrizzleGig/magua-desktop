// Private facts are derived only from messages the author actually sent, after consent.
// Store message ids for revocation. No second copy of a private fact in an index or summary.
const excluded=/(?:密码|口令|密钥|验证码|电话|住址|身份证|银行卡|手机号|不要记|别记|不用记|不许记|忘记|忘掉|保密|秘密|https?:|[a-z0-9_-]{16}|\d{6}|@|病历|诊断|卡号|住在|定位|邮箱|护照|支付|登录码|令牌|API\s*key|[０-９]{6})/iu
function fact(text){
 if(!text||text.length>96||excluded.test(text)||/[？?\n“”「」]/u.test(text))return
 const line=text.trim().replace(/[。！!]+$/u,'')
 if(/^(?:我叫|以后叫我|请叫我|现在叫我|改叫我)[\p{L}·]{1,15}$/u.test(line))return ['称呼','name']
 if(/^(?:以后|请|以后请|我希望你)?(?:说话简短一点|回复短一点|少问一点|多说一点|慢慢说|先听我说|别急着给建议|说话直接一点|多用表情|少用表情)$/u.test(line)){
   return ['相处习惯',/表情/u.test(line)?'style:emoji':/说话简短|回复短|多说/u.test(line)?'style:length':'style:listen']
 }
 const writing=line.match(/^(?:我(?:的小说|最近|已经|正在|刚刚|刚)?(?:在写|在改|写完了|写到|开始写)?)?《([^《》]{1,30})》(?:[，,]?(?:我|已经|刚刚|刚|又)?(?:写到第.{1,8}章|写到.{1,5}万字|写完了|完结了|要重写了|准备重写|暂停了|开始连载了))$/u)
 if(writing)return ['写作近况','writing:'+writing[1]]
 const taste=line.match(/^我(?:现在|其实|已经)?(?:不再喜欢|不喜欢|喜欢|讨厌|不吃|爱吃)(.{1,32}?)了?$/u)
 if(taste)return ['偏好','like:'+taste[1]]
 if(/^(?:我们约好|我们说好|说好了|每周|每个月|我答应你).{1,64}$/u.test(line))return ['约定','plan:'+line]
 if(/^(?:请记住|记住|我的生日是).{1,50}$/u.test(line))return ['你叮嘱的事','note:'+line]
}
// Derived each time from this room, never a second index of private text.
// Include corrections in the exclusion set even after revoking the replacement.
export function relationship(room){
 const hidden=new Set(room.forgotten)
 const info={facts:[],hidden,turns:0}
 if(room.members.length!==1||!room.learning)return info
 const start=room.learning==='begin'?-1:room.messages.findIndex(m=>m[2]===room.learning)
 if(start<0&&room.learning!=='begin')return info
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
   const [kind,key]=entry
   const previous=byTopic.get(key)
   if(previous)hidden.add(previous.id)
   byTopic.delete(key)
   if(!hidden.has(id))byTopic.set(key,{id,text,kind,index:i,topic:key.split(':')[1]})
 }
 info.facts=[...byTopic.values()]
 return info
}
export function growth(room){return relationship(room).facts}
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
   if(f.kind==='称呼'||f.kind==='相处习惯')return 6
   if(f.kind==='写作近况'&&(kind==='hello'||/写|书|小说|进度|章/u.test(latest)))return 5
   if(f.kind==='约定'&&(kind==='hello'||/说好|约好|约定|答应/u.test(latest)))return 4
   if(f.kind==='偏好'&&/喜欢|吃|喝|偏好/u.test(latest))return 3
   return 0
 }
 return facts.reverse().sort((a,b)=>score(b)-score(a)).slice(0,8).map(f=>[f.kind,f.text])
}
export function forget(room,id){
 if(room.members.length!==1||!room.messages.some(m=>m[2]===id))throw Error('没有找到这句话')
 room.forgotten=[...new Set([...(room.forgotten||[]),id])]
 room.pins=(room.pins||[]).filter(mid=>mid!==id)
}
export function nextSpeaker(state,room){
 const last=room.messages.at(-1)
 const peers=room.members
 if(last?.[0]==='self'){
   const named=peers.filter(id=>last[1].includes(state.people[id].name))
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
