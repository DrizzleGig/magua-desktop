// Private facts are derived only from messages the author actually sent, after consent.
// Store message ids for revocation. No second copy of a private fact in an index or summary.
const temporary=/(?:就今天|仅这次|就这次|只限今天|这回先|这一次先|这次先|今天先|只这一次|仅限这次|只限这回|只限这一次|只是这次|就今晚|今晚先|只限今晚|这次就好|这次例外|今晚就好|就这一次|今天例外|平时不用这样)/u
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
 const line=text.trim().replace(/^(?:不对|更正一下|(?:我|刚才|我刚才)?说错了|我改主意了)[，,。\s]+/u,'').replace(/[。！!]+$/u,'')
 const retired=line.match(/^(?:以后)?(?:别|不要|不用)再?叫我([\p{L}·]{1,12}?)了?$/u)
 if(retired&&!/吗|呢|吧|什么|试试|也行|可以/u.test(retired[1]))return ['称呼','name','retire',retired[1]]
 const rename=line.match(/^(?:(?:还是|改成|改回|以后还是|以后就|你就|以后都|就)叫我|(?:别|不要)再?叫我[\p{L}·]{1,12}了?[，,]\s*(?:以后|改)?叫我)([\p{L}·]{1,12}?)(?:好了|就好|吧)?$/u)
 // A tentative nickname must not fall through to the generic name matcher.
 const candidate=rename?.[1]??line.match(/^(?:我叫|以后叫我|请叫我|现在叫我|改叫我|以后请叫我)([\p{L}·]{1,15})$/u)?.[1]
 if(candidate&&/吗|呢|什么|或者|还是|不叫|如果|试试|也行|看看|再说|开玩笑|可以|可能|也许|大概|或许|要不|要不要|怎么样|好吗/u.test(candidate))return
 if(rename)return ['称呼','name','rename',candidate]
 const style=line.match(/^(?:以后|下次|今后)(?:请|你)?(?:回复|回我|说话|聊的时候)?(简短点|短一点|别太长|详细一点|多说点|展开说|别老反问|别总问我问题|别一直追问|少反问|少问点|多问点|多问我几句|先听我说完|等我说完再给建议|先别急着给建议|先给我个办法|直接给我建议)(?:就好|吧)?$/u)
 if(style)return ['相处习惯',/问/u.test(style[1])?'style:ask':/听|建议|办法/u.test(style[1])?'style:listen':'style:length']
 if(/(?:吗|么|嘛|呢|吧)$/u.test(line))return
 if(candidate)return ['称呼','name','rename',candidate]
 if(/^(?:以后|请|以后请|我希望你)?(?:说话简短一点|回复短一点|少问一点|多说一点|慢慢说|先听我说|别急着给建议|说话直接一点|多用表情|少用表情|不用每次都反问|别每句都反问|别总追问|可以多问我一点|让我先说完|少给建议)$/u.test(line)){
   return ['相处习惯',/表情/u.test(line)?'style:emoji':/说话简短|回复短|多说/u.test(line)?'style:length':/追问|反问|多问/u.test(line)?'style:ask':'style:listen']
 }
 const progress=line.match(/^(?:我)?(?:今天|刚刚|刚|终于|已经)?(?:把)?《([^《》]{1,30})》[，, ]*(?:我)?(?:今天|刚刚|刚|终于|已经|又)?(?:写|更|更新)到(?:了)?(?:第[一二三四五六七八九十百千万零〇两0-9]{1,8}章|[一二三四五六七八九十百零两0-9]{1,5}万字|[0-9]{1,4}\.[0-9]{1,2}万字)(?:了)?[呀啦]?$/u)
 if(progress)return ['写作近况','writing:'+progress[1]]
 // An explicit revision of a named chapter supersedes the earlier status
 // for that book. Intentions and questions are not completed work.
 // A partial chapter has a position, not a completion. Never infer the
 // book from an earlier bubble, where a title may already be withdrawn.
 const partial=line.match(/^(?:我)?(?:今天|刚刚|刚才|刚|已经)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:已经|刚刚|刚)?(?:写到|改到|修到)(?:了)?(?:一半|一半多|结尾|最后一段|[1-9]\d{0,4}字|第[一二三四五六七八九十百千万零〇两0-9]{1,6}段)了?$/u)
 if(partial)return ['写作近况','writing:'+partial[1]]
 const revision=line.match(/^(?:我)?(?:刚刚|刚才|终于|已经|今天)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:重新写完了|重写完了|重写好了|修订完了|改好了|定稿了|校对完了|精修完了|又改了一遍)$/u)
 if(revision)return ['写作近况','writing:'+revision[1]]
 const writing=line.match(/^(?:我(?:的小说|最近|已经|正在|刚刚|刚)?(?:在写|在改|写完了|写到|开始写|把)?)?《([^《》]{1,30})》(?:[，,]?(?:我|已经|刚刚|刚|又)?(?:写到第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:了)?|写到[一二三四五六七八九十百零两0-9]{1,5}万字(?:了)?|写完了|完结了|要重写了|准备重写|暂停了|先搁一搁|先放一放|又开始写了|恢复更新了|开始连载了))$/u)
 if(writing)return ['写作近况','writing:'+writing[1]]
 const chapter=line.match(/^(?:我)?(?:今天|刚才|刚刚|刚|已经|终于)?(?:把)?《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章(?:刚|终于|已经)?(?:写完|修完|改完|更完|发出|发布)了$/u)
   ||line.match(/^(?:我)?(?:今天|刚才|刚刚|刚|已经|终于)?(?:写完|修完|改完|更完|发布)了《([^《》]{1,30})》(?:的)?第[一二三四五六七八九十百千万零〇两0-9]{1,8}章$/u)
 if(chapter)return ['写作近况','writing:'+chapter[1]]
 if(/如果|假如|也许|可能|或许|大概|暂时|开玩笑|是不是|喜欢不喜欢/u.test(line))return
 // Match the same habit across colloquial changes without coalescing unrelated likes.
 const drink=line.match(/^我(?:现在|最近|已经|平常|平时)?(?:(?:不再|不)?喜欢喝|爱喝|不(?:再)?喝|常喝|改喝|喜欢|不喜欢|更喜欢)([\p{Script=Han}]{0,10}(?:茶|牛奶|咖啡|果汁|豆浆|汽水|可乐|酸奶|热水|温水|冰水))(?:了)?$/u)
 if(drink&&!/或者|除了|和|也|还是|想|才|并|有时|不会|不想|如果|打算|试试/u.test(drink[1]))return ['偏好','like:'+drink[1]]
 const food=line.match(/^(?:其实)?我(?:现在|其实|最近|已经|平时)?(?:不再喜欢吃|不喜欢吃|喜欢吃|不再爱吃|不爱吃|爱吃|不再吃|不吃|讨厌吃)([\p{Script=Han}]{1,14}?)(?:了)?$/u)
 if(food&&!/和|或|也|还是|但|改吃|换成|不想|因为|才|除了|有时|今天|明天|这次/u.test(food[1]))return ['偏好','like:'+food[1]]
 // A reaction to this reply is not a new taste to carry into other chats.
 if(/^(?:其实)?我(?:现在|还是|更)?(?:不)?喜欢(?:你刚才那样(?:回我|说)|你刚才的说法|你刚才的回复|你这么回我|这样|这种说法|你这样(?:说话|回我|回复)|你刚才的回答)$/u.test(line))return
 const taste=line.match(/^(?:其实)?我(?:现在|其实|已经|最近)?(?:不再喜欢|不喜欢|更喜欢|喜欢|讨厌|不吃|爱吃)(.{1,32}?)了?$/u)
 if(taste&&!/[，,。；;]/u.test(taste[1]))return ['偏好','like:'+taste[1]]
 if(/怎么样|好不好|行不行|可不可以|能不能|要不要|试试看|打算|准备|考虑|想不想|说不定|到时再说|再看看/u.test(line))return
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
 const info={facts:[],hidden,turns:0,replacedProgress:new Set()}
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
   if(priorIds){
     const first=firstPart(room,i,info)
     if(first)priorIds.set(id,first)
   }
   const entry=fact(text)
   if(!entry)continue
   const [kind,key,action,day]=entry
   const previous=byTopic.get(key)
   if(action&&action!=='new'&&action!=='rename'&&!previous)continue
   if(action==='retire'&&previous.alias!==day)continue
   if(action==='cancel'&&previous.day!==day)continue
   if(previous){
     priorIds?.set(id,previous.id)
     if(kind==='写作近况'&&!hidden.has(previous.id)&&!hidden.has(id))info.replacedProgress.add(previous.id)
     hidden.add(previous.id)
   }
   byTopic.delete(key)
   if(!hidden.has(id)&&action!=='cancel'&&action!=='retire'){
     const item={id,text,kind,index:i,topic:key.includes(':')?key.slice(key.indexOf(':')+1):undefined}
     if(action==='rename')item.alias=day
     else if(action)item.day=day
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
 let answered=false,chars=0,skip=false
 function finishTurn(){
   if(answered&&chars&&!skip)samples.push(chars)
   chars=0;skip=false
 }
 for(let i=room.messages.length-1;i>=0&&samples.length<6;i--){
   const [sender,text,id]=room.messages[i]
   if(id===room.learning||context.hidden.has(id)){
     // An earlier reply separates turns. Never reset a privacy exclusion
     // already seen in this turn, or learn from a split, withdrawn turn.
     if(sender==='self')skip=true
     break
   }
   if(sender===room.members[0]){
     finishTurn()
     answered=true
   }else if(sender==='self'&&answered){
     if(excluded.test(text))skip=true
     else if(!/^\[表情/u.test(text)&&!fact(text)){
       // A short last bubble must not turn a long story into a one-word reply.
       for(const ch of text.trim()){if(chars>=45)break;chars++}
     }
   }
 }
 finishTurn()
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
   if(sender==='self'){reply=reply?text.trim()+' '+reply:text.trim();continue}
   if(reply&&/[？?][”」』\s]*$/u.test(text)){
     questions++
     if(/^(?:嗯+|哦+|噢+|还好|一般|没什么|不知道|不想说|算了|随便|好吧|没事)[。…，!！\s]*$/u.test(reply))short++
     else if(questions===1)return ''
   }
   reply=null
 }
 if(questions>=3&&short>=3)return '最近连续追问时，对方多次简短带过。这一轮先陪着聊，不追问，也别替对方猜原因。'
 return ''
}
// Use the last explicit choice, including a change of mind in one burst of messages.
export const switchTopic=/^(?:算了[，, ]*)?(?:换个话题|说点别的|咱们聊点别的|先不聊这个|聊点别的|当我没说)(?:吧|了|啦)?[。！!～~\s]*$/u
const topicBreak=/(?:^|[，,。！!\s])((?:换个话题|先不聊这个|说点别的|当我没说)(?:吧|了|啦)?)[，,。！!\s]+/u
function lastTopicBreak(text){
 let last
 for(const match of text.matchAll(new RegExp(topicBreak,'gu')))last=match
 return last
}
// Keep recall and the actual request on the same side of an explicit topic change.
export function recentTurn(history,context){
 const recent=[]
 for(let i=history.length-1;i>=0&&history[i][0]==='self'&&recent.length<4;i--){
   const [,text,id]=history[i]
   if(context.hidden.has(id))continue
   const change=lastTopicBreak(text)
   if(change){
     const rest=text.slice(change.index+change[0].length).trim()
     if(rest)recent.unshift(rest)
     recent.unshift(change[1])
     break
   }
   recent.unshift(text)
   if(switchTopic.test(text.trim()))break
 }
 return recent
}
export function responseChoice(text){
 let mode=''
 for(const clause of text.split(/[。，,！!；;\n]|不过|但是|还是/u)){
   if(/^(?:算了|当我没说|换个话题|说点别的|先不聊这个)/u.test(clause.trim()))mode=''
   else if(/让我吐槽|陪我缓一缓|先让我倒倒苦水|只想有人听|陪我待会|听我讲讲|先陪陪我|先听我说就好|听我说就行|不求解决|先听我说|只想(?:聊聊|说说|吐槽|发发牢骚)|听我(?:说说|吐槽)|(?:别|不要|不用|不想|不需要|不必).{0,8}(?:建议|办法|劝我|安慰我|怎么办|分析|想想|出主意|解决|支招)/u.test(clause))mode='listen'
   else if(/听我(?:把话)?说完就(?:好|行)|不是要你出主意|不是让你想办法|先听我讲就行|只想让你听我说|别急着分析|先别帮我想办法|我只想说出来/u.test(clause))mode='listen'
   else if(/给我支个招|咱俩一起想想|帮我理理思路|陪我捋捋|帮我捋一捋|替我想个办法|你会怎么(?:选|办|写)|有啥办法|想听你说说办法/u.test(clause))mode='help'
   else if(/(?:怎么(?:办|做)|给(?:我)?(?:一点|点|个)?(?:建议|办法)|帮我(?:想想|分析|出个主意)|该如何|想听听你的建议)/u.test(clause))mode='help'
 }
 return mode
}
// A correction may have arrived as two adjacent messages in the same turn.
function firstPart(room,i,context){
 const line=room.messages[i],prior=room.messages[i-1]
 if(line?.[0]!=='self'||prior?.[0]!=='self'||prior[2]===room.learning||context.hidden.has(prior[2]))return
 if(/^(?:先听我说就好|先听我讲就行|听我说就行|我只想吐槽|先听我说就行|听我(?:把话)?说完就(?:好|行)|我只想让你听我说)[呀啊啦。！!～~\s]*$/u.test(line[1].trim())&&
    /^(?:这招没用|这个办法不行|这样没用|不是要你出主意|不是让你想办法)[啊呀。！!～~\s]*$/u.test(prior[1].trim()))return prior[2]
}
// Link clear feedback to the immediately preceding exchange. No stored profile or inferred intimacy.
export function recentFeedback(room,context=relationship(room)){
 if(!room.learning||room.members.length!==1||!context.turns||
   context.facts.some(f=>f.kind==='相处习惯'&&f.topic==='listen'))return
 let replies=0,feedback,answered=false,turn=[]
 for(let i=room.messages.length-1;i>=0&&room.messages.length-i<=36;i--){
   const [author,text,id]=room.messages[i]
   if(id===room.learning)break
   if(author===room.members[0]){
     // Skip a complete superseded progress exchange after a feedback pair. Count it
     // against the six replies, never inspect masked text or cross a withdrawal.
     if(!feedback&&i>=2&&room.messages[i-2][0]===author&&
       context.replacedProgress?.has(room.messages[i-1][2])&&!room.forgotten?.includes(id)){
       if(++replies>6)return
       i--
       continue
     }
     // A reply may be masked because an earlier bubble in this burst was corrected.
     // Observe only the turn boundary, never its text. An explicit withdrawal still ends the scan.
     if(context.hidden.has(id)&&(!feedback||room.forgotten?.includes(id)))break
     if(feedback&&answered)break
     if(++replies>6)return
     if(feedback)answered=true
     continue
   }
   if(author!=='self')return
   if(context.hidden.has(id)||excluded.test(text)||temporary.test(text)||switchTopic.test(text.trim())||topicBreak.test(text))break
   if(answered){turn.unshift(text);continue}
   if(feedback)return
   const line=text.trim().replace(/[呀啊啦。！!～~\s]+$/u,'')
   if(/^(?:这招没用|这个办法不行|没帮上忙|别再这样了|我不喜欢这样|这样没用|你没听懂|不是这个意思)$/u.test(line))return
   if(firstPart(room,i,context)){
     feedback={id,mode:'listen',corrected:true}
     i--
   }else if(/^(?:不是让你想办法|不是要你出主意|这招没用|这个办法不行|这样没用)[，,。 ]+(?:先听我讲就行|先听我说就好|听我说就行|我只想吐槽)$/u.test(line))feedback={id,mode:'listen',corrected:true}
   else if(/^(?:这招(?:真|很|挺)?有用|这个办法(?:真|很|挺)?有用|这样写顺多了|你这么一说我知道怎么写了|照你说的改完顺多了|按你说的(?:改|试)了一下[，, ]*(?:顺多了|有用了|写下去了)|这个建议(?:很|真|挺)?管用)$/u.test(line))feedback={id,mode:'help'}
   else if(/^(?:谢谢你听我说|说出来舒服多了|你听我说就很好|这样陪着我就好|听我说完舒服多了|谢谢你没打断我|谢谢你等我说完|谢谢你耐心听我说完|你听我说完我就舒服多了)$/u.test(line))feedback={id,mode:'listen'}
   else if(responseChoice(text))return
 }
 if(!feedback||!turn.length||responseChoice(turn.join('\n'))!==(feedback.corrected?'help':feedback.mode))return
 const writing=/写|稿|小说|卡文|编辑|章节|开头|结尾|情节|台词/u.test(turn.join('\n'))
 if(!writing&&!/难过|委屈|烦|心情|累|不开心|不顺|沮丧|被拒/u.test(turn.join('\n')))return
 return {...feedback,writing}
}
// Count distinct, completed conversations, not multiple bubbles in a single turn.
// This is a temporary cue, derived on demand. Never use it as a reason to initiate a chat.
export function supportMode(room,context=relationship(room)){
 if(!room.learning||room.members.length!==1||context.turns<2||
   context.facts.some(f=>f.kind==='相处习惯'&&f.topic==='listen'))return ''
 let finished=false,sampled=0,matched=0,mode='',turn='',closed=false
 for(let i=room.messages.length-1;i>=0&&sampled<6;i--){
   const [author,text,id]=room.messages[i]
   if(id===room.learning||context.hidden.has(id))break
   if(author==='self'){
     if(!finished||closed)continue
     if(excluded.test(text)||temporary.test(text)){turn='';closed=true;continue}
     if(switchTopic.test(text.trim())){closed=true;continue}
     const change=lastTopicBreak(text)
     if(!turn)turn=responseChoice(change?text.slice(change.index+change[0].length):text)
     if(change)closed=true
     continue
   }
   if(author!==room.members[0])continue
   if(finished){
     sampled++
     if(turn&&mode&&turn!==mode)break
     if(turn){mode=turn;matched++}
   }
   turn=''
   closed=false
   finished=true
 }
 if(finished&&sampled<6&&turn&&(!mode||mode===turn)){matched++;mode=turn}
 if(matched<2)return ''
 return mode
}
export function supportStyle(room,context=relationship(room)){
 const mode=supportMode(room,context)
 if(mode==='help')return '最近几次遇到难题时，你想一起想办法。下次卡住时，先商量一个小办法，想倾诉时就听你说。'
 return mode==='listen'?'最近几次聊烦心事时，你都想先被听见。再聊到烦心事，先听你说，想要办法时再一起想。':''
}
// Resolve “那这本呢” only across one unambiguous exchange. Never guess from
// the last updated book, a character's own words or an earlier consent period.
function priorBook(room,context,end){
 const titles=new Set()
 let answered=false
 for(let i=end-1;i>=0&&end-i<=10;i--){
   const [author,text,id]=room.messages[i]
   if(id===room.learning||context.hidden.has(id))break
   if(author!=='self'){
     if(answered)break
     answered=true
     continue
   }
   if(excluded.test(text)||switchTopic.test(text.trim())||topicBreak.test(text))return
   if(answered)for(const [,name] of text.matchAll(/《([^《》]{1,30})》/gu))titles.add(name)
 }
 if(titles.size===1)return [...titles][0]
}
export function recall(room,context=relationship(room),kind='reply'){
 const facts=context.facts.filter(f=>!room.pins?.includes(f.id))
 let end=room.messages.length
 while(end&&room.messages[end-1][0]!=='self')end--
 const query=recentTurn(end===room.messages.length?room.messages:room.messages.slice(0,end),context)
 const latest=query.map(text=>text.slice(-240)).join('\n')
 const books=new Set(Array.from(latest.matchAll(/《([^《》]{1,30})》/gu),m=>m[1]))
 const follows=kind==='reply'&&!books.size&&/(?:这|那)本(?:书|小说)?(?:呢|的?进度|写)|(?:上次|上回|之前|我)?写到(?:哪|第几章)/u.test(latest)
 if(follows){
   const title=priorBook(room,context,end)
   if(title)books.add(title)
 }
 const score=f=>{
   const exact=f.topic&&latest.includes(f.topic)
   if(exact)return 10
   if(f.kind==='约定'&&f.day&&latest.includes(f.day))return 8
   if(f.kind==='你叮嘱的事'&&f.text.startsWith('我的生日是')&&latest.includes('生日'))return 9
   if(f.kind==='称呼'||f.kind==='相处习惯')return 6
   if(['偏好','约定','你叮嘱的事'].includes(f.kind)&&f.topic?.length>=3){
     for(let i=0;i+1<f.topic.length;i++)if(latest.includes(f.topic.slice(i,i+2)))return 7
   }
   if(f.kind==='写作近况'&&books.has(f.topic))return 10
   if(f.kind==='写作近况'&&!follows&&(kind==='hello'||/写|书|小说|进度|章/u.test(latest)))return 5
   if(f.kind==='约定'&&(kind==='hello'||/说好|约好|约定|答应/u.test(latest)))return 4
   if(f.kind==='偏好'&&/喜欢|吃|喝|偏好/u.test(latest))return 3
   if(f.kind==='你叮嘱的事'&&/叮嘱|要你记|让你记/u.test(latest))return 3
   return 0
 }
 // Only include relevant background. A direct request to recall memories may span topics.
 const progressOnly=books.size&&/写到|更到|更新到|进度|第几章|多少万字/u.test(latest)
 const broad=!follows&&!progressOnly&&/还记得|你记得|你知道我|记住了什么/u.test(latest)
 return facts.filter(f=>f.kind!=='写作近况'||(!books.size&&!follows)||books.has(f.topic)).reverse().map(f=>({f,rank:score(f)})).filter(({rank})=>rank||broad)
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
// Persist only superseded entries when resetting the consent marker. Without
// this step an old pin or a reply quoting the previous name can reappear.
export function stopLearning(room){
 if(!room.learning||room.members.length!==1)return
 const prior=new Map()
 const {hidden}=relationship(room,prior)
 const withdrawn=new Set(room.forgotten)
 for(const id of prior.values())withdrawn.add(id)
 if(withdrawn.size)room.forgotten=[...withdrawn]
 if(room.pins)room.pins=room.pins.filter(id=>!hidden.has(id))
 delete room.learning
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
   const withdrawn=new Set(entry.forgotten)
   // Older clients could withdraw only the correction. Complete the chain
   // while the original learning boundary is still available on import.
   if(room.learning&&withdrawn.size){
     const prior=new Map()
     relationship(room,prior)
     for(const id of withdrawn)if(prior.has(id))withdrawn.add(prior.get(id))
   }
   room.forgotten=[...withdrawn]
   room.pins=(room.pins||[]).filter(id=>!withdrawn.has(id))
 }
}
