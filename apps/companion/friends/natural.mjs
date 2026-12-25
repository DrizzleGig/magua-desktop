// An authorization lives only in this visit, for one room. No tokens, messages or tasks are persisted.
export const mergeDelay=1400
const goodbye=/(?:晚安|先睡了|我睡了|明天再聊|改天再聊|先不聊了|先忙了|等我消息|别打扰我|别主动找我|不用回了)[呀啦吧哦哈噢啊喽了。！!～~\s]*$/u
export const noReply=text=>/(?:^|[，,。！!\s])(?:这条|这句|这次|先)?(?:不用回(?:复)?|不要回(?:复)?|别回复|不用接话|先别回|等我说完|我还没说完|先别接话|别打断我|让我说完|等我发完|我还没发完|先听我说完)(?:我|消息)?[了啊哦啦哈。！!～~\s]*$/u.test(text)
// "这条不用回" applies once. A request to finish a story spans sends in this visit.
const hold=/(?:^|[，,。！!\s])(?:我分几条(?:发|说)|我还没(?:说|发)完|先?等我(?:说|发|讲)完(?:再(?:说|回|回复|接话))?|先?让我(?:说|发|讲)完|先听我说完|别打断我)[了呀啊哈。！!～~\s]*$/u
const release=/(?:^|[，,。！!\s])(?:我?(?:说|讲|发)完了|(?:现在)?可以(?:说|回|回复|接话)(?:我)?了|你说吧|你觉得呢|你怎么看|换你说|轮到你了|就这些)[啦呀啊哈。！？?!～~\s]*$/u
const midTyping=/(?:^|[，,。！!\s])(?:我还(?:在打字|没打完|有(?:一|两|几)句(?:话)?(?:要说|没说完)?)|我(?:再|还要)补充?(?:一句|一点|几句)|先等一下我|等我打完(?:字)?(?:再(?:回|说|回复|接话))?|让我(?:把话|把这段)说完)[了呀啊哈。！!～~\s]*$/u
const stopThread=/(?:^|[，,。！!\s])(?:不用回了|回头聊|我先去忙了|先忙去了|晚点再聊|改天再说吧|别打扰我|等我消息|别主动找我|先不说了|这事先不聊了)[呀啦吧哦啊。！!～~\s]*$/u
const inParts=/(?:^|[，,。！!\s])(?:先别急着回|我(?:得|想|要)?分(?:两|三|几)条(?:发|说|讲)|我还没(?:讲|写)完|还有半句|等我一下[，, ]*我接着说|先让我说完)(?:呢|啦|呀|哈|啊)?[。！!～~\s]*$/u
const moreComing=/(?:^|[，,。！!\s])(?:等下|等等|等一下|先别回(?:复)?|别急)[，,\s]*(?:我)?(?:还有|再发|再说|还要发|还想补)(?:一|两|三|几)(?:句|段|条|点)(?:话|没发完|没说完|要说|要发)?[呢啊哈。！!～~\s]*$/u
const handOver=/^(?:我|这下我?)?(?:讲完了|说完了|发完了|都说完啦|说完啦|讲完啦|发完啦)[，,。\s]+(?:你(?:会|觉得我该|说我该|觉得该)怎么办|你有什么建议|给我点建议|帮我(?:捋一捋|想想)|你接着说|换你|该你啦)[吧呀。！？?!～~\s]*$/u
export const finishedTurn=text=>release.test(text.trim())||/^(?:(?:好了|好啦|行了)[，, ]*)?(?:这下说完了|我?(?:讲|发|说)完啦|我打完了|可以回了|轮到你啦|你说|你来吧|你接着说|换你啦)[。！!～~\s]*$/u.test(text.trim())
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
    if(hold.test(text)||midTyping.test(text)||inParts.test(text)||moreComing.test(text))auth.listening=true
    else if(finishedTurn(text)||handOver.test(text.trim())||goodbye.test(text))auth.listening=false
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
