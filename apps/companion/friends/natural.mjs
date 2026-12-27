// An authorization lives only in this visit, for one room. No tokens, messages or tasks are persisted.
export const mergeDelay=1400
const goodbye=/(?:晚安|先睡了|我睡了|明天再聊|改天再聊|先不聊了|先忙了|等我消息|别打扰我|别主动找我|不用回了)[呀啦吧哦哈噢啊喽了。！!～~\s]*$/u
export const noReply=text=>/(?:^|[，,。！!\s])(?:这条|这句|这次|先)?(?:不用回(?:复)?|不要回(?:复)?|别回复|不用接话|先别回|等我说完|我还没说完|先别接话|别打断我|让我说完|等我发完|我还没发完|先听我说完)(?:我|消息)?[了啊哦啦哈。！!～~\s]*$/u.test(text)
// "这条不用回" applies once. A request to finish a story spans sends in this visit.
const hold=/(?:^|[，,。！!\s])(?:我分几条(?:发|说)|我还没(?:说|发)完|先?等我(?:说|发|讲)完(?:再(?:说|回|回复|接话))?|先?让我(?:说|发|讲)完|先听我说完|别打断我)[了呀啊哈。！!～~\s]*$/u
const release=/(?:^|[，,。！!\s])(?:我?(?:说|讲|发)完了|(?:现在)?可以(?:说|回|回复|接话)(?:我)?了|你说吧|你觉得呢|你怎么看|换你说|轮到你了(?![啦呀啊哈。！!～~\s]*[?？])|就这些)[啦呀啊哈。！？?!～~\s]*$/u
const midTyping=/(?:^|[，,。！!\s])(?:我还(?:在打字|没打完|有(?:一|两|几)句(?:话)?(?:要说|没说完)?)|我(?:再|还要)补充?(?:一句|一点|几句)|先等一下我|等我打完(?:字)?(?:再(?:回|说|回复|接话))?|让我(?:把话|把这段)说完)[了呀啊哈。！!～~\s]*$/u
const stopThread=/(?:^|[，,。！!\s])(?:不用回了|回头聊|我先去忙了|先忙去了|晚点再聊|改天再说吧|别打扰我|等我消息|别主动找我|先不说了|这事先不聊了)[呀啦吧哦啊。！!～~\s]*$/u
const inParts=/(?:^|[，,。！!\s])(?:先别急着回|我(?:得|想|要)?分(?:两|三|几)条(?:发|说|讲)|我还没(?:讲|写)完|还有半句|等我一下[，, ]*我接着说|先让我说完)(?:呢|啦|呀|哈|啊)?[。！!～~\s]*$/u
const moreComing=/(?:^|[，,。！!\s])(?:等下|等等|等一下|先别回(?:复)?|别急)[，,\s]*(?:我)?(?:还有|再发|再说|还要发|还想补)(?:一|两|三|几)(?:句|段|条|点)(?:话|没发完|没说完|要说|要发)?[呢啊哈。！!～~\s]*$/u
const handOver=/^(?:我|这下我?)?(?:讲完了|说完了|发完了|都说完啦|说完啦|讲完啦|发完啦)[，,。\s]+(?:你(?:会|觉得我该|说我该|觉得该)怎么办|你有什么建议|给我点建议|帮我(?:捋一捋|想想)|你接着说|换你|该你啦)[吧呀。！？?!～~\s]*$/u
const stillSending=/(?:^|[，,。！!\s])(?:我(?:要|得)?分开(?:发|讲|说)|等我把(?:这段|剩下的|后面几句)(?:发|打|讲|说)完|我(?:这段|这句)?(?:还)?没(?:打|发|说)完[，, ]*等我一下|你先别说话[，, ]*我还有几句)[呢呀哈啊。！!～~\s]*$/u
export const finishedTurn=text=>returnTurn.test(text.trim())||resumeAfterPause.test(text.trim())||release.test(text.trim())||/^(?:(?:好了|好啦|行了|我?发好了)[，,。 ]*)?(?:就这些[，,。 ]*)?(?:这下说完了|我?(?:讲|发|说)完啦|我打完了|可以回了|轮到你啦|你说|你来吧|你接着说|换你[啦了]|现在你说吧)[。！!～~\s]*$/u.test(text.trim())
// A handover can end a substantive message. Only a standalone cue should
// be skipped when identifying the last thing the friend should respond to.
const yourTurn=/(?:^|[，,。！!\s])(?:这回发完了|可以接了|到你说了|听听你的想法|想听听你的想法|你来吧|你来接吧|你说说看|剩下的说完了|就这些了[，, ]*你说吧|(?:都|我都)(?:说|发|讲)完了[，, ]*(?:你觉得呢|你说吧|轮到你了))[呀啦啊。！!～~\s]*$/u
// A split thought can be interrupted by a request for time. Quoted
// dialogue and questions never change the user's turn-taking preference.
// Match an instruction addressed to this room, never a line quoted in a story.
const splitTurn=/^(?:我分(?:几|两|三)条(?:消息)?(?:慢慢)?(?:发|说|讲)[，, ]*你?先别(?:回我?|接话|打断我)|你?先别(?:回我?|接话|打断我)[，, ]*我(?:想|要)?分(?:几|两|三)条(?:消息)?(?:发|说|讲)|等我把(?:这件事|这个想法|这段情节)(?:讲|说)完再(?:回我?|说))[哦啊呀呢。！!～~\s]*$/u
const returnTurn=/^(?:好啦?[，,。 ]*)?我?(?:这几条|这几句|这段话|这一段|这件事)?(?:都)?(?:发|讲|说)完了[，,。 ]+(?:轮到你了|你怎么看|你来接着说|你觉得怎么样|可以回我了|现在听你说|说说你的想法)[呀呢吧。！!？?～~\s]*$/u
const pauseToFinish=/^(?:你先听着[，, ]*我慢慢说|我?还没说完呢?[，, ]*别急|先别急着(?:给建议|回答)[，, ]*让我(?:把话)?说完|我还有(?:一|两|几)条(?:消息)?没发|等我发个长消息|(?:等(?:我)?一下|先别接|先别回)[，, ]*(?:我)?还有最后一(?:条|句|段)|(?:先听我|让我先|我先)把(?:来龙去脉|前因后果|事情经过)说完|让我慢慢打)[呀呢哈啊。！!～~\s]*$/u
const resumeAfterPause=/^(?:(?:好了|行啦|好啦|我发完了|我说完了|就到这儿)[，,。 ]*)?(?:最后一(?:句|条|段)(?:也)?发完了|可以回我啦|该你说了|你可以说了|听听你的看法|你有什么想法|说说你的看法|你怎么看这件事)[呀啦啊。！!？?～~\s]*$/u
const typingMore=/(?:^|[，,。！!\s])(?:我(?:得|想|要)?分(?:两|三|几)段发(?:[，, ]*你?先别(?:接话?|回))?|你?先别接话?[，, ]*我还没打完|还有一条[，, ]*先别急着回|等我捋一捋|我?还有半句|我?还没发完|我先把这段打完|我还在组织语言|我还在写[，, ]*等等|我分几条说完|先听我把话说完|(?:等我|我先)把(?:后半段|这几句|剩下的)(?:打|发|说|讲)完|我还差(?:一|两)句|先别回[，, ]*还有(?:一|两)条)[呢啊哈。！!～~\s]*$/u
export function handoverOnly(text){
 const line=text.trim()
 if(returnTurn.test(line))return true
 if(!finishedTurn(line)&&!yourTurn.test(line))return false
 return line.split(/[，,。！!\s]+/u).every(part=>!part||/^(?:好|好了|好啦|行了|我?发好了|这回发完了|就说到这|就这些了|我?都(?:说|发|讲)完了|你觉得呢|你说吧)$/u.test(part)||finishedTurn(part)||yourTurn.test(part))
}
function replyDelay(room){
 const text=room.messages.at(-1)?.[1]?.trim()||''
 return /(?:[，,、：:]|因为|所以|还有就是|我想说的是|听我说[，,]?)$/u.test(text)?3600:mergeDelay
}
export class NaturalChat {
  #rooms=new Map()
  #timer
  #active
  #due
  #running
  #serial=0
  constructor(deliver){this.deliver=deliver}
  settings(id){return this.#rooms.get(id)}
  enable(id,room,limit,minutes,quiet=false){
    if(!id||![5,20,50].includes(limit)||![0,5,20,60].includes(minutes))throw Error('请选择接话次数与间隔')
    if(minutes&&room.members.length!==1)throw Error('仅私聊可开启主动来信')
    this.disable(id)
    this.#rooms.set(id,{left:limit,minutes,quiet,invited:false})
  }
  disable(id){
    if(this.#active===id)this.interrupt()
    this.#rooms.delete(id)
  }
  interrupt(){
    clearTimeout(this.#timer)
    this.#timer=undefined
    this.#due=undefined
    this.#serial++
    this.#running?.abort()
    this.#running=undefined
  }
  destroy(){this.interrupt();this.#rooms.clear()}
  visit(id,room){
    if(this.#active!==id){this.interrupt();this.#active=id}
    const auth=this.settings(id)
    if(!auth)return
    auth.unread=false
    if(!this.#running&&!this.#due)this.idle(id,room)
  }
  sent(id,room){
    const auth=this.settings(id)
    if(!auth||!auth.left||this.#active!==id||room.messages.at(-1)?.[0]!=='self')return
    auth.invited=false
    const text=room.messages.at(-1)[1]
    if(stopThread.test(text)){auth.listening=false;this.interrupt();return false}
    if(hold.test(text)||midTyping.test(text)||inParts.test(text)||moreComing.test(text)||stillSending.test(text)||typingMore.test(text)||pauseToFinish.test(text.trim())||splitTurn.test(text.trim()))auth.listening=true
    else if(finishedTurn(text)||yourTurn.test(text)||handOver.test(text.trim())||goodbye.test(text))auth.listening=false
    if(auth.listening||noReply(text)){this.interrupt();return false}
    this.#schedule(id,room,'reply',replyDelay(room))
  }
  resume(id,room){
    const auth=this.settings(id),last=room.messages.at(-1)
    if(!auth?.listening||!auth.left||id!==this.#active||last?.[0]!=='self'||room.forgotten?.includes(last[2]))return false
    auth.listening=false
    this.#schedule(id,room,'reply',mergeDelay)
    return true
  }
  // A new keystroke delays only a pending reply. Never start a model call
  // from a draft, a remote sync, or an interrupted/finished request.
  typing(id,room,composing=false,hasDraft=false){
    const job=this.#due
    if(!job||job.id!==id||job.kind!=='reply'||!this.current(job,room))return
    if(composing||hasDraft){
      clearTimeout(this.#timer)
      this.#timer=undefined
    }else this.#schedule(id,room,'reply',replyDelay(room))
  }
  idle(id,room){
    const auth=this.settings(id), last=room?.messages.at(-1)
    if(this.#active!==id||!auth?.minutes||auth.listening||auth.invited||!auth.left||!last||last[0]==='self')return
    if(room.members.length!==1)return
    const previous=room.messages.findLast(m=>m[0]==='self'&&!room.forgotten?.includes(m[2]))
    if(!previous||goodbye.test(previous[1])||noReply(previous[1])||stopThread.test(previous[1]))return
    this.#schedule(id,room,'hello',auth.minutes*60000)
  }
  #schedule(id,room,kind,delay){
    this.interrupt()
    const job={id,kind,last:room.messages.at(-1)?.[2],serial:this.#serial}
    if(!job.last)return
    this.#due=job
    this.#timer=setTimeout(()=>{
      if(!this.current(job,room)){
        if(this.#due===job)this.#due=this.#timer=undefined
        return
      }
      this.#due=undefined
      this.#timer=undefined
      this.deliver(job)
    },delay)
  }
  current(job,room){
    return this.#active===job.id&&job.serial===this.#serial&&!!this.settings(job.id)&&
      room?.messages.at(-1)?.[2]===job.last
  }
  // Reserve only after durable save and visibility checks. Never retry an ambiguous charge.
  start(job,room,hour=new Date().getHours()){
    const auth=this.settings(job.id)
    if(!this.current(job,room)||this.#running||auth.listening||!auth.left||room.forgotten?.includes(job.last))return
    if(job.kind==='hello'){
      if(!auth.minutes||auth.invited||room.members.length!==1)return
      if(auth.quiet&&(hour>=22||hour<8))return
      auth.invited=true
    }
    auth.left--
    this.#running=new AbortController()
    return this.#running.signal
  }
  finish(job){if(job.serial===this.#serial){this.#running=undefined;this.#serial++}}
  get pending(){return this.#due?.kind}
  get running(){return !!this.#running}
}
