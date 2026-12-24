// An authorization lives only in this visit, for one room. No tokens, messages or tasks are persisted.
export const mergeDelay=1400
const goodbye=/(?:晚安|先睡了|我睡了|明天再聊|改天再聊|先不聊了|先忙了|等我消息|别打扰我|别主动找我|不用回了)[呀啦吧哦哈噢啊喽了。！!～~\s]*$/u
export const noReply=text=>/(?:^|[，,。！!\s])(?:这条|这句|这次|先)?(?:不用回(?:复)?|不要回(?:复)?|别回复|不用接话|先别回|等我说完|我还没说完|先别接话|别打断我|让我说完|等我发完|我还没发完|先听我说完)(?:我|消息)?[了啊哦啦哈。！!～~\s]*$/u.test(text)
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
    if(noReply(room.messages.at(-1)[1])){this.interrupt();return false}
    this.#schedule(id,room,'reply',replyDelay(room))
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
    if(this.#active!==id||!auth?.minutes||auth.invited||!auth.left||!last||last[0]==='self')return
    if(room.members.length!==1)return
    const previous=room.messages.findLast(m=>m[0]==='self'&&!room.forgotten?.includes(m[2]))
    if(!previous||goodbye.test(previous[1])||noReply(previous[1]))return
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
    if(!this.current(job,room)||this.#running||!auth.left||room.forgotten?.includes(job.last))return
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
