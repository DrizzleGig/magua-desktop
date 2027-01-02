window.maguaPublicTest=true;
window.maguaIPhoneChatVersion=2;
const legacyReadBase=new WeakMap()
;(function () {
'use strict'
const $ = selector => document.querySelector(selector)
// iPhone's native toolbar adapter owns its existing markup and safe-area layout.
const appleUI=!!window.maguaIPhone
const screenRoot = $('#screen'), modal = $('#sheet')
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const space = {
  novel:['长篇小说','续写一个章节','作品','章节','保存正文，和麻瓜推敲下一段。'],
  fanfic:['同人小说','让故事分岔','同人作品','分支','原作只供对照，改写保存在分支。'],
  roleplay:['角色对话','找好友，接着聊','角色','场景','从一句话开始，记住彼此的约定。'],
  creative:['创造模式','编写 Skill','Skill 项目','文件','写指令，放入样本，核对展开结果。']
}
const paths = {
  inbox:'M4 6h16M4 12h11M4 18h7',
  compose:'M11 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-5M10 11l8-8a2 2 0 0 1 3 3l-8 8-4 1z',
  guide:'M12 22a10 10 0 1 1 0-20 10 10 0 0 1 0 20M16 8l-2 6-6 2 2-6z',
  storage:'M3 5h18v4H3zM5 9v11h14V9M10 13h4',
  model:'M3 7l9-5 9 5-9 5zM3 12l9 5 9-5M3 17l9 5 9-5',
  type:'M3 6h12m-6 0v14m-3 0h6m2-9h8m-4 0v9',
  sync:'M2 11a10 10 0 0 1 17-6l2 2m-5 0h5V2M22 13a10 10 0 0 1-17 6l-2-2m0 5v-5h5',
  novel:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  fanfic:'M6 4v12a4 4 0 0 0 4 4h0M6 14c0-6 12-2 12-9M14 7l4-4 4 4M3 17l3 3 3-3',
  roleplay:'M4 16a8 8 0 0 1-2-5c0-5 4-8 10-8s10 3 10 8-4 8-10 8q-2 0-4-1l-5 3zM8 11h.1M12 11h.1M16 11h.1',
  creative:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  settings:'M4 6h4m4 0h8M4 12h9m4 0h3M4 18h3m4 0h9M12 6a2 2 0 1 1-4 0 2 2 0 1 1 4 0M17 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0M11 18a2 2 0 1 1-4 0 2 2 0 1 1 4 0',
  profile:'M4 21v-2a5 5 0 0 1 5-5h6a5 5 0 0 1 5 5v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
  phone:'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2M10 18h4',
  pen:'m4 16 12-12a3 3 0 0 1 4 4L8 20l-5 1 1-5m10-10 4 4',
  history:'M3 12a9 9 0 1 0 2-6L3 8m0-5v5h5m4-1v6l4 2',arrow:'M12 20V4m-7 7 7-7 7 7',
  world:'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM2 12h20M12 2c6 5 6 15 0 20M12 2c-6 5-6 15 0 20',
  more:'M5 12h.1M12 12h.1M19 12h.1',
  plus:'M12 4v16M4 12h16', back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',close:'M5 5l14 14M19 5 5 19'
}
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>'
const button = (action,text,cls='',index='') => '<button type="button" data-do="'+action+'" data-index="'+index+'" class="'+cls+'">'+text+'</button>'
const listing = (action,title,subtitle,i) => {
  if(appleUI)return button(action,'<span>'+esc(title)+'<small>'+esc(subtitle)+'</small></span>'+icon('next'),'listing',i)
  const glyph={'phone:display':'type','phone:modelSettings':'model','phone:tools':'phone','phone:profile':'profile','phone:replies':'roleplay','cloud:devices':'sync','phone:storage':'storage','phone:timer':'history','phone:clockGuide':'guide','phone:cityGuide':'world','phone:boatGuide':'guide','phone:displayGuide':'phone','phone:brightnessGuide':'settings','phone:calendar':'compose','phone:open':'phone','phone:map':'guide','phone:share':'fanfic','phone:web':'model','phone:resume':'arrow'}[action]
  return button(action,(glyph?'<i class="settingIcon">'+icon(glyph)+'</i>':'')+'<span>'+esc(title)+'<small>'+esc(subtitle)+'</small></span>'+icon('next'),'listing',i)
}
const field = (name,label,value='',multi=false) => '<label>'+esc(label)+(multi?'<textarea id="'+name+'">'+esc(value)+'</textarea>':'<input id="'+name+'" maxlength="80" value="'+esc(value)+'">')+'</label>'
let mode, db, project, current, key='', working=false, friends
let pending=0, writing=false, fault='', firstChange=true, session=0, request=0
const replies = new Map()
const shelfFailures=new Map([
  ['LOW_SPACE','手机存储空间不足。新内容仍在本页，请先复制保留，腾出空间后点此重试。'],
  ['PAGE_DRAFT','整章保存失败，已保留本次正文改动。重开后可查看恢复稿。'],
  ['SPACE_DRAFT','存储空间不足。已另存正文恢复稿，批注等改动仍需保留。腾出空间后点此重试。'],
  ['TOO_LARGE','这个工作区超过本机保存上限。请先复制保留本次修改，原文件未替换。'],
  ['CHANGED','本机已有不同版本，已停止覆盖。请先复制本页修改，再重新打开核对。'],
  ['WRITE_FAILED','暂时无法确认保存。请先复制保留，再点此重试。']
])
window.maguaResult = (id,ok,response) => {
  const done = replies.get(id)
  if (!done) return
  replies.delete(id)
  if (ok) done.resolve(response)
  else if(done.shelf&&shelfFailures.has(response))done.reject(Object.assign(Error(shelfFailures.get(response)),{code:response}))
  else done.reject(Error(response || '操作失败，请重试'))
}
window.maguaChunk=(id,part)=>replies.get(id)?.chunk?.(part)
// A private port lets Android receive large saves without a synchronous bridge copy.
// Always wait for the same disk acknowledgement, including when leaving the editor.
let shelfWriter,rangeWriter=false,segmentWriter=false,pageWriter=false
const acknowledged=new WeakMap()
function prepareFirstEdit(shelf,raw){
  if(!rangeWriter||shelf.mode!=='novel'||!raw||raw.length<262144||raw.length>4194304||
     !window.requestIdleCallback||!window.crypto?.subtle)return
  const generation=shelf.generation
  const unchanged=()=>shelf===db&&!pending&&!writing&&!fault&&generation===db.generation&&!acknowledged.has(shelf)
  // Skip the optimization if input wins the race. Native storage still
  // checks the generation AND the digest before reusing any text.
  let retries=3
  const schedule=()=>requestIdleCallback(prepare,{timeout:900})
  async function prepare(idle){
    if(idle.didTimeout||!unchanged())return
    if(idle.timeRemaining()<Math.min(40,12+raw.length/160000)){
      if(retries>0){retries--;setTimeout(schedule,120)}
      return
    }
    try{
      const literals=Book.androidBase(shelf,raw)
      if(!literals?.size)return
      const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))
      if(unchanged())acknowledged.set(shelf,{generation,literals,stamp:btoa(String.fromCharCode(...new Uint8Array(bytes)))})
    }catch{ /* Fall through to the normal full save. */ }
  }
  schedule()
}
if(typeof window.MaguaNative?.saveShelf==='function'){
  window.addEventListener('message',e=>{
    if(e.source!==null||!['magua-shelf-v1','magua-shelf-v2','magua-shelf-v3','magua-shelf-v4'].includes(e.data)||e.ports.length!==1)return
    shelfWriter?.close()
    shelfWriter=e.ports[0]
    pageWriter=e.data==='magua-shelf-v4'
    if(pageWriter&&window.MaguaNative.chapterStorage?.()===1){
      const port=shelfWriter
      port.onmessage=event=>{
        if(port!==shelfWriter||typeof event.data!=='string')return
        const end=event.data.indexOf('\n'),id=Number(event.data.slice(0,end))
        if(end>0&&end<=16&&replies.get(id)?.chapterRead)window.maguaResult(id,true,event.data.slice(end+1))
      }
    }
    segmentWriter=pageWriter||e.data==='magua-shelf-v3'
    rangeWriter=segmentWriter||e.data==='magua-shelf-v2'
  })
}
function call(op,data={},chunk,signal) {
  return new Promise((resolve,reject)=>{
    const bridge=window.MaguaNative || window.webkit?.messageHandlers?.magua
    if(!bridge) throw Error('未连接本机存储')
    const id=++request
    if(signal?.aborted)return reject(Error('已停止'))
    const shelf=op==='save'&&typeof window.MaguaNative?.saveShelf==='function'
    replies.set(id,{resolve,reject,chunk,shelf:shelf||op.startsWith('page')})
    signal?.addEventListener('abort',()=>{
      if(!replies.delete(id))return
      void call('cancelReply',{target:id}).catch(()=>{})
      reject(Error('已停止，本次回复未记入聊天'))
    },{once:true})
    try {
      const msg={id,mode,op,vault:identity?.uid,...data}
      const read=op==='pageRead'&&typeof shelfWriter?.onmessage==='function'
      if((op==='pagePut'||op==='pageRescuePut'||read)&&pageWriter&&shelfWriter&&msg.mode==='novel'){
        if(read)replies.get(id).chapterRead=true
        shelfWriter.postMessage(JSON.stringify({id,op,mode:msg.mode,vault:msg.vault??'',base:msg.base})+'\n'+msg.text)
      }else if(op==='chatFrame')bridge.chatFrame(id)
      else if(shelf&&shelfWriter&&(msg.text.length>=65536||msg.from!==undefined)){
        const header=JSON.stringify({id,mode:msg.mode,vault:msg.vault??'',base:msg.base,from:msg.from})
        shelfWriter.postMessage(header+'\n'+msg.text)
      }else if(shelf)bridge.saveShelf(id,msg.mode,msg.vault??'',msg.base,msg.text)
      else bridge.postMessage(JSON.stringify(msg))
    }
    catch(e){replies.delete(id);reject(e)}
  })
}
function error(text) {
  if(friends && text)return friends.fault(text)
  const node = modal.open ? $('#sheetError') : $('#error')
  node.textContent=text
  if(text&&text===fault&&pending&&mode==='novel'&&typeof current?.text==='string'&&$('#page')){
    const save=document.createElement('button')
    save.type='button'
    save.dataset.do='exportPending'
    save.textContent='另存本章全文'
    const copy=document.createElement('button')
    copy.type='button'
    copy.dataset.do='copyPending'
    copy.textContent='分段复制'
    const retry=document.createElement('button')
    retry.type='button'
    retry.textContent='重试'
    retry.onclick=event=>{
      event.stopPropagation()
      error('')
      if(pending)void persist()
    }
    const actions=document.createElement('div')
    actions.className='row'
    actions.append(save,retry,copy)
    node.append(actions)
  }
  node.hidden=!text
  if(text && phone && modal.open)node.scrollIntoView({block:'nearest'})
}
const counts=new WeakMap()
function status(){
  const el=$('#status')
  const label=!fault&&mode==='novel'&&preedit?.isConnected?'待确认':fault?(fault===shelfFailures.get('PAGE_DRAFT')||fault===shelfFailures.get('SPACE_DRAFT')?'恢复稿已存':'保存失败'):pending?'保存中':nativeShelf?nativeText(mode):accountAPI&&identity&&notices[mode]?notices[mode]:current?.sync?.automatic?
    current.sync.blocked?'请检查同步':current.sync.queued?'本机已存 · 待同步':'已同步':'已存本机'
  if(el&&el.textContent!==label)el.textContent=label
  const count=$('#count')
  if(count){
    if(!counts.has(count))counts.set(count,Book.characterCounter())
    const value=(segments.get($('#page'))?.count??counts.get(count)(current.text))+' 字'
    if(count.textContent!==value)count.textContent=value
  }
}
let localPages,rescue
function pageStore(scope,uid){
  if(scope==='novel'&&Book.localPages?.())return Book.pageStorage(call,uid)
}
async function selectPage(book,u){
  if(!u)throw Error('请重新打开目录')
  if(u.text!==null)return u
  const opened=db,owner=identity,screen=pageNo
  const value=await localPages.load(book,u)
  if(opened!==db||owner!==identity||screen!==pageNo||!db.records.includes(book))throw Error('目录已更新，请重新选择')
  return value
}
let saving=Promise.resolve()
let saveTimer,sideTimer,sideBusy,firstPending=0,lastSide=0
function cancelBatch(){
  clearTimeout(saveTimer)
  clearTimeout(sideTimer)
  saveTimer=sideTimer=undefined
  firstPending=lastSide=0
}
function protectInput(){
  sideTimer=undefined
  if(!pending||mode!=='novel'||!localPages?.canProtect?.(current))return
  lastSide=Date.now()
  if(sideBusy?.store===localPages){
    sideBusy.again=true
    return
  }
  const unit=current,shelf=db,store=localPages,tick=pending
  const request=sideBusy={store,again:false}
  const cursor=db.phonePosition?.cursor??db.resume?.cursor
  // A side write can fail while a full save still fits. Only the full
  // commit clears pending or permits the workspace to change.
  void store.backup(unit,shelf.generation,cursor).then(ok=>{
    if(!ok&&shelf===db&&tick===pending&&!writing)void persist()
  },()=>{
    if(shelf===db&&tick===pending&&!writing)void persist()
  }).finally(()=>{
    if(sideBusy!==request)return
    sideBusy=undefined
    if(request.again&&shelf===db&&unit===current&&pending)protectInput()
  })
}
function batchInput(){
  const now=Date.now()
  if(!firstPending)firstPending=now
  clearTimeout(saveTimer)
  saveTimer=setTimeout(()=>void persist(),Math.max(0,Math.min(480,firstPending+2400-now)))
  if(sideTimer===undefined){
    const wait=lastSide+140-now
    if(wait<=0)protectInput()
    else sideTimer=setTimeout(protectInput,wait)
  }
}
async function persist(){
  cancelBatch()
  if(writing) return saving
  writing=true
  saving=(async()=>{
    // Finish the write loop and release its lock in the same turn.
    try{
      while(pending) {
        const tick=pending
        const generation=db.generation+1
        if(nativeShelf){
          if(await nativeShelf.save(db)!==true)throw Error('未能确认本机保存')
          nativeIdle()
        }else if(mode==='novel'&&localPages){
          const committed=await localPages.save(db,db.generation,current,true)
          if(committed===false){
            if(saveTimer!==undefined)break
            continue
          }
        }else if(rangeWriter&&mode==='novel'&&db.records.reduce((sum,b)=>b.units.reduce((n,u)=>n+u.text.length,sum),0)>=262144){
          const parts=segmentWriter&&segments.get($('#page'))
          const packed=Book.androidShelf(db,acknowledged.get(db),parts&&current?{key:current.id,parts}:null)
          const stamp=await call('save',{text:packed.text,from:packed.from,base:db.generation})
          if(stamp)acknowledged.set(db,{generation,literals:packed.literals,stamp})
        }else{
          acknowledged.delete(db)
          const text=JSON.stringify({...db,generation})
          await call('save',{text,base:db.generation})
        }
        db.generation=generation
        if(tick===pending){
          pending=0
          if(mode==='novel')localPages?.release(db,current)
        }
        if(fault&&$('#error').firstChild?.textContent===fault)error('')
        fault=''
        if(saveTimer!==undefined)break
      }
    }catch(e){
      // A retry must work even if the previous write committed just before its read-back failed.
      acknowledged.delete(db)
      if(mode==='novel'&&current&&localPages&&(['TOO_LARGE','PAGE_DRAFT','LOW_SPACE','WRITE_FAILED'].includes(e.code))){
        // Protect the latest input even if another keystroke arrived during native I/O.
        let at,ok
        do{
          at=pending
          ok=await localPages.backup(current,db.generation,db.phonePosition?.cursor??db.resume?.cursor??0).catch(()=>false)
        }while(at!==pending)
        if(ok)e={code:(e.cause?.code??e.code)==='LOW_SPACE'?'SPACE_DRAFT':'PAGE_DRAFT'}
        else if(e.code==='PAGE_DRAFT')e=e.cause||{}
      }
      fault=shelfFailures.get(e.code)||(nativeShelf&&e.code?nativeError(e.code):'')||'保存失败，文字仍在本页。请复制保留或点此重试'
      error(fault)
    }finally{writing=false;status()}
  })()
  return saving
}
// Device-only chat navigation uses the same ordered save and retry path.
function saveChatPosition(){
  pending++
  status()
  void persist()
}
function dirty(typing=false){
  if(accountAPI&&identity&&scopes.includes(mode)){
    lastEdit=Date.now()
    if(notices[mode]!=='待同步')report(mode,'待同步')
    const delay=mode==='novel'?pageDelay():0
    if(!delay)soon()
    else if(preedit!==writingPage)soon(delay)
  }
  pending++
  if(typing&&mode==='novel'&&(nativeShelf||localPages?.canProtect?.(current))){
    if(fault&&$('#error').firstChild?.textContent===fault)error('')
    fault=''
    status()
    batchInput()
  }else{
    status()
    void persist()
  }
}
if(window.maguaBrowser)window.addEventListener('beforeunload',event=>{
  if(!pending)return
  event.preventDefault()
  event.returnValue=true
})
async function flush(){
  while(pending){
    await persist()
    if(fault)throw Error(fault)
  }
}
function sheet(title,body){
  agent?.release()
  modal.classList.remove('talkPage','bookDiscussion')
  phone?.clear()
  pageNo++;clearTimeout(pulse)
  modal.innerHTML='<div class="row"><h2 class="fill">'+esc(title)+'</h2>'+button('close',icon('close')+'关闭','flat')+'</div><div class="stack">'+body+'<small class="bad" id="sheetError" role="alert" hidden></small></div>'
  if(phone){
    const head=modal.firstElementChild
    const back=head.querySelector('button')
    back.innerHTML=icon('back')
    back.setAttribute('aria-label','返回')
    back.classList.add('goBack')
    head.prepend(back)
  }
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function closeSheet(){
  storyReview=undefined
  inspection=undefined
  agent?.leaving()
  agent?.release()
  modal.classList.remove('talkPage','bookDiscussion')
  phone?.reset()
  pageNo++;clearTimeout(pulse)
  chosen=null
  readingShelf=undefined
  review=incoming=null
  modal.close()
  modal.innerHTML=''
  if(fault) error(fault)
  if(current&&$('#bookQuestion')){$('#bookQuestion').value=current.input;agent.fit($('#bookQuestion'))}
  if(current && $('[data-do="proposal"]'))$('[data-do="proposal"]').textContent=current.proposal?'查看候选':'写候选稿'
}
function top(title,back='首页'){
  if(phone)return '<nav>'+button('back',icon('back')+back,'flat')+'<span>'+esc(title)+'</span>'+button('phone:settings',icon('settings')+'设置','flat')+'</nav>'
  return '<nav>'+button('back',icon('back')+back,'flat')+'<span>'+esc(title)+'</span><small id="status"></small></nav>'
}
// A signed-in test account owns a separate shelf in each workspace.
// A sync unit is one chapter or one dialogue branch. Unsent text never travels.
const companion=window.MaguaNative?.isCompanion?.()===true
const windows=companion&&window.MaguaNative.windows===true
let identity=null, view=[], chosen=null, dashboard=null, pulse, pageNo=0, remembered=false
// Public account shelves run separately from the historical pairing service.
const accountAPI=window.MaguaAccount
const scopes=['novel','roleplay']
// Build-time private adapter. Ordinary distributions never consult a device account.
const nativeWriting=null // trusted writing host
let nativeSession,nativeShelf,nativeTimer,nativeVisibility=0
const nativeReady=nativeWriting&&Promise.resolve(nativeWriting).then(session=>{
  nativeSession=session
  nativeIndicator()
  return session
},()=>null)
const nativeLabels={
  current:'已同步',updated:'已同步',pending:'本机已存 · 待同步',offline:'已存本机 · 离线',
  conflict:'两份稿件均已保留',recover:'先核对恢复稿',waiting:'稍后同步',
  changed:'版本有变化，请重开',unconfirmed:'本机保存未确认',reauth:'请重新登录',
  blocked:'同步暂停，请核对',paused:'同步暂停','load-chapters':'需先读取章节'
}
function nativeText(s=mode){
  const info=nativeSession?.status()
  if(!info)return ''
  if(info.phase==='locked')return '请登录或离线解锁'
  if(info.phase==='reauth')return '请重新登录'
  if(info.phase==='offline')return nativeLabels.offline
  if(info.phase!=='online')return ''
  if(!s)return info.spaces.map(k=>space[k][0]+' · '+nativeText(k)).join(' / ')||'未选择同步空间'
  return nativeLabels[info.results[s]]||'待核对'
}
function nativeChatHold(){
  const state=nativeSession?.status()
  return state?.phase==='online'&&['updated','current'].includes(state.results.roleplay)?'':
    '请回首页核对好友同步，再重新打开对话'
}
function nativeGuidance(state){
  const held=key=>state.spaces.includes(key)&&['recover','unconfirmed'].includes(state.results[key])
  const book=held('novel'), chat=held('roleplay'), review=book||chat
  let detail='退出后回到本机游客资料。重新登录可调整同步范围。'
  if(book&&chat)detail='请先核对本机正文、恢复稿、好友和已发消息。确认后再同步这两个空间。未发出的草稿仍留在本机。'
  else if(chat)detail='请先核对本机好友和已发消息。未发出的草稿仍留在本机。'
  else if(book)detail='请先核对本机正文和恢复稿。确认后再同步，未发出的草稿仍留在本机。'
  return {review,detail}
}
function nativeIndicator(){
  if(!nativeSession)return
  const accountNote=$('#nativeAccountNote')
  if(accountNote&&!mode){
    accountNote.textContent=nativeText()
    // A delayed local receipt can change while this panel stays open.
    const {review,detail}=nativeGuidance(nativeSession.status())
    const note=$('#nativeAccountDetail'),action=$('[data-do="cloud:refresh"]')
    if(note)note.textContent=detail
    if(action)action.textContent=review?'核对后同步':'立即同步'
  }
  const note=$('#accountStatus')
  if(note&&!mode){
    note.textContent=nativeText()
    note.hidden=!note.textContent
  }
  if(nativeShelf){
    status()
    if(mode==='roleplay')friends?.progress(nativeText('roleplay'),nativeChatHold())
  }
}
// The host already makes a short recovery attempt. At home the page
// has no editor timer, and some WebViews never dispatch an online event.
let homeRetry, nativeForeground=true
function stopHomeRetry(){
  clearTimeout(homeRetry)
  homeRetry=undefined
}
function retryHome(attempt=0){
  stopHomeRetry()
  const host=nativeSession,screen=session
  const canRetry=()=>{
    if(!nativeForeground||document.hidden||mode||nativeShelf||screen!==session||
        host!==nativeSession||typeof host?.resumePending!=='function')return false
    const info=host.status()
    return info.phase==='online'&&info.spaces.some(k=>info.results[k]==='pending')
  }
  if(!canRetry())return
  const timer=homeRetry=setTimeout(async()=>{
    if(timer!==homeRetry||screen!==session||mode||!nativeForeground||document.hidden)return
    if(!canRetry()){nativeIndicator();return}
    try{await host.resumePending()}catch{return}
    if(timer!==homeRetry||screen!==session||mode||!nativeForeground||document.hidden)return
    nativeIndicator()
    if(attempt<1)retryHome(attempt+1)
  },attempt?15000:5000)
}
function nativeIdle(attempt=0){
  clearTimeout(nativeTimer)
  const shelf=nativeShelf
  if(!shelf||!nativeForeground||document.hidden)return
  nativeTimer=setTimeout(async()=>{
    if(shelf!==nativeShelf||!nativeForeground||document.hidden||fault||pending||writing)return
    if(preedit||working){nativeIdle(attempt);return}
    try{await shelf.checkpoint()}catch(error){
      if(shelf!==nativeShelf)return
      nativeIndicator()
      if(mode==='roleplay')friends?.progress('待核对','请核对好友同步')
      // Retry only an interrupted observation of an already settled merge.
      if(error?.code!=='READ_UNCONFIRMED')return
    }
    if(shelf!==nativeShelf)return
    nativeIndicator()
    // Give host-side settlement time to finish. Reconcile the current
    // generation, never resend a cached upload or credentials. A newer
    // edit owns its timer and must not be delayed by a previous result.
    if(timer===nativeTimer&&attempt<2&&!document.hidden&&!pending&&!writing&&!fault){
      const info=nativeSession.status()
      if(info.phase==='online'&&info.results[mode]==='pending')nativeIdle(attempt+1)
    }
  },[1700,5000,15000][attempt])
  const timer=nativeTimer
}
function nativeError(code){
  switch(code){
    case 'ACCOUNT_REAUTH_REQUIRED':return '登录已失效，请重新登录原账号'
    case 'LOGIN_TIMEOUT':return '登录超时。请检查网络后重试，本机资料已保留'
    case 'NOT_SELECTED':return '此空间未授权。请在首页重新登录并选择要同步的空间'
    case 'OFFLINE_RETAINED':return '连接失败，仍可离线编辑原来的资料'
    case 'RECOVERY_PENDING':return '有未确认的恢复稿，请先核对原稿'
    case 'SHELF_CHANGED':return '本机已有新版。请复制当前输入后再核对，未覆盖新版'
    case 'ACCOUNT_CHANGED':return '账号或设备状态已变化，请先保留当前输入再重新登录'
    case 'BUSY':return '正在核对资料，请稍后再试'
    default:return '未能完成操作，请核对网络、账号和本机存储'
  }
}
// The original button is the sole source of a continuation intent.
// Keep it on this particular form, never in persistent settings or a URL.
async function nativePanel(action,intent=''){
  if(mode)return
  const session=await nativeReady
  if(!session)throw Error('本机账号存储暂不可用，请稍后重试')
  if(action==='logout'){
    stopHomeRetry()
    await session.leave()
    closeSheet()
    return home()
  }
  if(action==='refresh'){
    await session.refresh()
    nativeIndicator()
    retryHome()
  }
  if(['login','offline','register'].includes(action)){
    const password=$('#loginPassword'),name=$('#loginName')
    if(!password||!name)return
    const spaces=scopes.filter(k=>$(k==='novel'?'#syncNovel':'#syncRoleplay').checked)
    const resume=name.dataset.resume
    if(resume&&!spaces.includes(resume==='continue'?'novel':'roleplay'))
      throw Error(resume==='continue'?'接着写需要勾选长篇作品':'接着聊需要勾选好友和已发消息')
    if(!spaces.length)throw Error('请至少选择一个要打开的空间')
    const input={id:name.value.trim(),password:password.value,action:action==='offline'?'unlock':action,
      remember:$('#rememberOffline').checked,spaces}
    password.value=''
    if(!input.id||input.password.length<12)throw Error('请填写账号和至少 12 位密码')
    const visibility=nativeVisibility
    const wasOffline=session.status().phase==='offline'
    try{await session.enter(input)}catch(e){
      nativeIndicator()
      if(wasOffline&&session.status().phase==='locked'&&modal.open&&name.isConnected){
        await nativePanel('devices',resume)
        throw Error('重新登录未成功。可用原账号和密码离线解锁，本机稿件已保留')
      }
      throw Error(nativeError(e.code))
    }
    const proceed=modal.open&&name.isConnected&&!document.hidden&&nativeForeground&&
      visibility===nativeVisibility&&['online','offline'].includes(session.status().phase)
    if(!name.isConnected||mode){nativeIndicator();retryHome();return}
    closeSheet()
    home()
    if(proceed&&(resume==='continue'||resume==='lastChat'))return handsetAction(resume)
    return
  }
  const state=session.status()
  const {review,detail}=nativeGuidance(state)
  if(state.phase==='online')return sheet('我的账号',
    '<p id="nativeAccountNote" role="status">'+esc(nativeText())+'</p><small id="nativeAccountDetail">'+detail+'</small>'+
    button('cloud:refresh',review?'核对后同步':'立即同步','primary wide')+button('cloud:logout','退出账号','flat'))
  const info=state.phase==='guest'?await session.probe():state
  const pick=(key,label,checked)=>'<label class="row"><input type="checkbox" id="'+key+'"'+
    (checked?' checked':'')+'><span class="fill">'+label+'</span></label>'
  sheet(info.phase==='guest'?'登录与同步':info.phase==='offline'?'重新联网':'登录原账号',
    '<p>'+(intent==='continue'?'登录或解锁后回到上次写作的位置。':intent==='lastChat'?
      '登录或解锁后回到上次的对话。':'选择要在这台设备上接着写或聊的内容。')+'未发送的草稿保留在本机。</p>'+
    '<label>账号<input id="loginName" autocomplete="username" autocapitalize="none" maxlength="32"></label>'+
    '<label>密码<input type="password" id="loginPassword" autocomplete="current-password" maxlength="128"></label>'+
    pick('syncNovel','长篇作品和阅读位置',info.spaces.includes('novel'))+
    pick('syncRoleplay','好友、已发消息和记忆',info.spaces.includes('roleplay'))+
    pick('rememberOffline','允许此设备离线解锁七天',false)+
    button('cloud:login','登录并继续','primary wide')+
    (info.canRegister?button('cloud:register','注册并登录'):'')+
    (info.phase==='locked'?button('cloud:offline','离线解锁'):'')+
    (info.phase!=='guest'?button('cloud:logout','退出账号','flat'):''))
  if(intent)$('#loginName').dataset.resume=intent
}
async function nativeLifecycle(visible){
  if(!nativeWriting)return
  nativeForeground=visible
  stopHomeRetry()
  const tag=++nativeVisibility
  if(!visible){
    clearTimeout(nativeTimer)
    nativeTimer=undefined
    // Queue confirmed input before the private bridge suspends. A later
    // event listener may run only after the next microtask checkpoint.
    if(nativeShelf)pauseWriting()
  }
  try{
    const session=await nativeReady
    if(!session||tag!==nativeVisibility)return
    if(!visible&&writing)await saving
    if(tag!==nativeVisibility)return
    await session.lifecycle(visible)
    if(tag!==nativeVisibility)return
    if(visible&&nativeShelf&&!pending)nativeIdle()
    if(visible&&!mode)retryHome()
    nativeIndicator()
  }catch{ /* Never fall back to a different shelf on a lifecycle failure. */ }
}
if(nativeWriting){
  window.addEventListener('online',()=>{
    if(!nativeForeground||document.hidden)return
    if(nativeShelf){nativeIdle();return}
    void nativeSession?.refresh('online').then(()=>{nativeIndicator();retryHome()},()=>{})
  })
  window.addEventListener('pageshow',()=>void nativeLifecycle(!document.hidden))
  document.addEventListener('visibilitychange',()=>void nativeLifecycle(!document.hidden))
  window.addEventListener('pagehide',()=>void nativeLifecycle(false))
  window.addEventListener('maguaForeground',e=>void nativeLifecycle(e.detail===true))
}

const notices={novel:'',roleplay:''}
let scheduled,activeSync,lastEdit=0
// Never delay a local save. Avoid cloning and sealing a large open shelf
// between keystrokes. A long session still gets periodic confirmed snapshots.
let writingPage,preedit,quietUntil=0,snapshotDue=0
function pageDelay(){
  if(!writingPage?.isConnected||writingPage!==document.activeElement)return 0
  if(preedit===writingPage)return 1400
  return Math.max(0,Math.min(quietUntil,snapshotDue)-Date.now())
}
let chatHold=''
const bridgeHold='这台设备的聊天组件需要一起更新。请保留本机资料，更新应用后重试'
let expiredOwner=null
const waiting=new Map()
const delays=[1500,4000,10000,20000,40000,60000]
function paused(owner){
  return owner&&(expiredOwner===owner||owner.reauthRequired===true)
}
function requireLogin(owner){
  if(identity!==owner)return
  expiredOwner=owner
  clearTimeout(scheduled)
  waiting.clear()
  report('novel','请重新登录')
  report('roleplay','请重新登录','请回首页点「我的账号」重新登录，核对记忆后再接话')
}
function incompatibleChat(owner){
  if(owner.roleplaySync===2)return false
  report('roleplay','聊天组件需更新 · 本机已保留',bridgeHold)
  return true
}
function report(scope,text,hold){
  if(paused(identity)&&text!=='请重新登录')return
  if(scope==='roleplay'&&hold!==undefined)chatHold=hold
  notices[scope]=text
  if(mode===scope){status();friends?.progress(text,hold)}
  const warning=$('#renewAccount')
  if(warning)warning.hidden=!paused(identity)
  const badge=$('#accountStatus')
  if(badge&&identity)badge.textContent=scopes.map(k=>space[k][0]+' · '+notices[k]).join(' / ')
}
let due=0
function soon(ms=800){
  if(!accountAPI||!identity||paused(identity))return
  const at=Date.now()+ms
  if(scheduled&&due<=at)return
  clearTimeout(scheduled)
  due=at
  scheduled=setTimeout(()=>{scheduled=undefined;void cycle()},ms)
}
function reconnect(){
  if(!identity||paused(identity))return
  waiting.clear()
  soon(40)
}
async function exchange(owner,scope){
  if(identity!==owner||paused(owner))return
  if(scope==='roleplay'&&incompatibleChat(owner))return
  const active=mode===scope,viewAtSend=db
  // A failed local save must finish before a fresh cloud exchange.
  if(active&&pending&&!writing&&fault)await flush()
  if(identity!==owner||active!==(mode===scope)||active&&(db!==viewAtSend||!db||db.mode!==scope||pending||writing)){soon();return}
  if(active&&scope==='novel'){
    const wait=pageDelay()
    if(wait){
      if(preedit!==writingPage)soon(wait)
      return
    }
    snapshotDue=0
  }
  const raw=active?null:await call('load',{mode:scope,vault:owner.uid})
  if(owner!==identity||paused(owner))return
  const store=active&&scope==='novel'?localPages:pageStore(scope,owner.uid)
  // Avoid flattening every history of the open chapter on an idle sync.
  const source=active?(store?store.copyShelf(db):JSON.parse(JSON.stringify(db))):
    store?Book.pageIndex(raw):Book.open(scope,raw)
  if(scope==='novel'&&(active?rescue:await store?.recovery?.(source,true))){
    report(scope,'长章有恢复稿，请先打开书架处理')
    return
  }
  let generation=source.generation
  let opened=source
  // Save an encrypted proof alongside the exact local shelf before upload.
  // Never use the device-unlock ticket for this. A native generation check
  // protects a newly opened workspace and edits made while sealing.
  const currentShelf=()=>owner===identity&&!paused(owner)&&active===(mode===scope)&&
    (!active||(db===viewAtSend&&!pending&&!writing&&db?.generation===generation))
  const ensureCurrent=()=>{
    if(!currentShelf())throw Object.assign(Error('本机资料已变化'),{code:'SHELF_CHANGED'})
  }
  const journal={
    maxBytes:scope==='novel'?(Book.shelfLimit?.(scope)??8*1024*1024):undefined,
    load:()=>opened.pendingUpload,
    async save(value){
      ensureCurrent()
      if(active){
        db.pendingUpload=value
        pending++
        await flush()
      }else{
        if(store)await store.save({...source,pendingUpload:value},generation)
        else{
          const text=JSON.stringify({...opened,pendingUpload:value,generation:generation+1})
          await call('save',{text,mode:scope,vault:owner.uid,base:generation})
        }
      }
      generation++
      ensureCurrent()
    }
  }
  let result
  const required=new Set()
  for(;;){
    if(store)opened=await store.snapshot(source,owner.novelPages,required)
    ensureCurrent()
    try{result=await owner.sync(opened,Book.id,journal)}
    catch(e){
      if(e.code!=='NOVEL_LOAD')throw e
      result={need:e.need}
    }
    if(!result?.need)break
    if(!store||!Array.isArray(result.need)||!result.need.length||result.need.some(id=>!opened.reuse?.[id]))throw Error('书架索引已变化')
    // No writes are attempted before the service requests these bodies.
    if(required.size)for(const id of Object.keys(opened.reuse))required.add(id)
    for(const id of result.need)required.add(id)
    ensureCurrent()
  }
  if(identity!==owner||paused(owner))return
  if(typeof navigator!=='undefined'&&navigator.onLine===false){disconnected();return}
  if(active!==(mode===scope)||(active&&(db!==viewAtSend||pending||writing||db?.generation!==generation))){
    if(scope==='roleplay'&&result?.updated)report(scope,'有新内容，结束编辑后更新','正在核对记忆，请先结束编辑')
    // Our write reached the server while the user kept typing. Save only
    // its receipt on this same open shelf. Never apply a stale remote merge.
    if(active&&mode===scope&&db===viewAtSend&&result&&!result.updated&&
      result.next.online.rev===(db.online?.rev||0)+1){
      db.online=result.next.online
      delete db.pendingUpload
      pending++
      await flush()
    }
    soon();return
  }
  if(!result){report(scope,'已同步','');return}
  const {next,updated,conflict}=result
  // Do not replace the active editor with data the installed native bridge
  // cannot persist. History and local drafts count towards the on-disk size.
  const candidate={...next,pendingUpload:undefined,generation:generation+1}
  if(scope==='novel'&&(store?!Book.fitsPages(candidate):new TextEncoder().encode(JSON.stringify(candidate)).length>(Book.shelfLimit?.(scope)??8*1024*1024))){
    report(scope,'本机容量不足 · 原稿已保留')
    if(active)error(store?'单章含历史和草稿最多 40 MiB，书架共 160 MiB。请保留本机原稿，可在账号页按章在线阅读。':'书架含历史和草稿，超过本机容量。请保留本机资料，检查应用版本和可用空间。')
    return
  }
  if(active&&updated&&(modal.open||friends?.editing()||Date.now()-lastEdit<1400||
    document.activeElement?.matches('textarea,input'))){
    report(scope,'有新内容，结束编辑后更新','正在核对记忆，请先结束编辑')
    soon(2400);return
  }
  if(store&&active&&updated&&project){
    const b=next.records.find(b=>b.id===project.id)
    const unit=b?.units.find(u=>u.id===b.current)
    if(unit?.text===null){
      await store.load(b,unit)
      ensureCurrent()
      if(working||modal.open||project?.id!==b.id||document.activeElement?.matches('textarea,input')){soon();return}
    }
  }
  if(active){
    if(updated){
      if(scope==='novel'){
        const id=project?.id
        db.records=next.records
        db.resume=next.resume
        db.phonePosition=next.phonePosition
        project=id?db.records.find(b=>b.id===id):undefined
        if(project)room();else catalogue()
      }else if(friends)friends.refresh(next.friends)
      else db.friends=next.friends
    }
    db.online=next.online
    delete db.pendingUpload
    pending++
    await flush()
  }else if(store){
    await store.save({...next,pendingUpload:undefined},generation)
  }else{
    const text=JSON.stringify({...next,pendingUpload:undefined,generation:generation+1})
    await call('save',{text,mode:scope,vault:owner.uid,base:generation})
  }
  if(identity!==owner||paused(owner))return
  if(conflict){
    const message='两台设备都有改动。分歧的章节或聊天已另存，个人资料以本机为准。'
    if(mode===scope&&friends)friends.notify(message);else error(message)
  }
  if(result.retry){
    report(scope,'待同步','正在确认合并结果，请稍候')
    soon(120)
  }else report(scope,'已同步','')
}
function disconnected(){
  if(!identity||paused(identity))return
  report('novel','离线 · 仅本机')
  if(!incompatibleChat(identity))report('roleplay','离线 · 仅本机','恢复连接并核对记忆后再接话')
}
async function cycle(){
  if(!accountAPI||!identity)return
  if(paused(identity)){requireLogin(identity);return}
  if(navigator.onLine===false){disconnected();return}
  if(activeSync){soon(1500);return activeSync}
  const owner=identity
  activeSync=Promise.all(scopes.map(async scope=>{
    const previous=waiting.get(scope)
    if(previous&&previous.until>Date.now()){soon(previous.until-Date.now());return}
    try{
      await exchange(owner,scope)
      if(owner===identity)waiting.delete(scope)
    }catch(e){
      if(owner!==identity)return
      if(scope==='novel'&&e.code==='NOVEL_SHELF_LIMIT'){
        report(scope,'同步容量超限 · 本机稿已保留')
        return
      }
      if(scope==='novel'&&['PAGE_INVALID','CHANGED','TOO_LARGE','LOW_SPACE','WRITE_FAILED'].includes(e.code)){
        report(scope,'本机存储需检查 · 已暂停同步')
        return
      }
      if(scope==='novel'&&e.code==='NOVEL_DEVICE_LIMIT'){
        report(scope,'本机空间不足 · 在账号中按章阅读')
        return
      }
      if(e.code==='SHELF_CHANGED'){soon();return}
      if(e.code==='ACCOUNT_REAUTH_REQUIRED'||e.message==='账号或密码不正确，或登录已过期'||paused(owner)){requireLogin(owner);return}
      if(scope==='roleplay'&&e.code==='ROLEPLAY_UPGRADE_REQUIRED'){
        report(scope,'聊天同步需更新 · 本机已保留','聊天同步服务尚未更新，稍后会自动重试')
        return
      }
      const step=Math.min((previous?.step??-1)+1,delays.length-1)
      const ms=delays[step]
      waiting.set(scope,{step,until:Date.now()+ms})
      report(scope,'本机保留 · 待重试','连接恢复并核对记忆后再接话')
      soon(ms)
    }
  })).finally(()=>{activeSync=null})
  return activeSync
}
if(accountAPI){
  setInterval(()=>{if(document.visibilityState==='visible'&&!paused(identity))void cycle()},15000)
  window.addEventListener('maguaForeground',event=>{if(event.detail===true)soon(40)})
  window.addEventListener('offline',disconnected)
  window.addEventListener('online',reconnect)
  window.addEventListener('focus',()=>soon(40))
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)soon(40)})
}
let readingShelf
async function readCloud(action,i){
  const owner=identity,at=pageNo
  const valid=()=>owner===identity&&pageNo===at&&!mode
  if(!owner?.openNovel||paused(owner))return account('devices')
  try{
    if(action==='library'){
      const view=await owner.openNovel()
      if(!valid())return
      readingShelf={owner,view}
      const books=view?.books.map((book,index)=>listing('cloud:contents',book.title,book.chapters.length+' 章',index)).join('')
      return sheet('云端书架','<p>按章在线阅读。只读，不会改动本机稿。</p>'+(books||'<p>还没有分章书稿。</p>'))
    }
    if(readingShelf?.owner!==owner||!readingShelf.view)return account('devices')
    const {view}=readingShelf
    if(action==='contents')readingShelf.selected=i
    const index=readingShelf.selected
    const book=view.books[index]
    if(!book)return
    const ids=book.chapters
    if(action==='contents'||action==='moreChapters'){
      const start=action==='contents'?Math.max(0,Math.floor(ids.indexOf(book.current)/50)*50):i
      const rows=ids.slice(start,start+50).map((id,n)=>listing('cloud:readChapter','第 '+(start+n+1)+' 章',book.current===id?'上次打开':'在线阅读',start+n)).join('')
      return sheet(book.title,button('cloud:library','返回书架','flat')+
        (start?button('cloud:moreChapters','前 50 章','flat',Math.max(0,start-50)):'')+
        rows+(start+50<ids.length?button('cloud:moreChapters','更多章节','flat',start+50):''))
    }
    if(!ids[i])return
    const unit=await view.read(book.id,ids[i])
    if(!valid())return
    sheet(unit.name,'<small>云端只读 · '+esc(book.title)+'</small><div id="remoteProse" class="bubble"></div>'+
      button('cloud:moreChapters','返回目录','flat',Math.floor(i/50)*50)+
      (i?button('cloud:readChapter','上一章','flat',i-1):'')+
      (i+1<ids.length?button('cloud:readChapter','下一章','primary',i+1):''))
    const prose=$('#remoteProse')
    const parts=phone?Book.textPages(unit.text):null
    if(!parts){prose.textContent=unit.text;return}
    // Bind navigation to this read-only sheet. No second request, cache
    // entry or write to the local chapter when changing sections.
    const nav=document.createElement('div')
    nav.className='row cloudParts'
    nav.innerHTML='<button type="button" class="flat">上一段</button><small class="fill"></small><button type="button" class="flat">下一段</button>'
    const [prev,label,next]=nav.children
    const show=index=>{
      prose.textContent=parts.select(index)
      prev.disabled=index===0
      next.disabled=index+1===parts.size
      label.textContent='第 '+(index+1)+' / '+parts.size+' 段'
      modal.scrollTop=0
    }
    prev.onclick=()=>show(parts.index-1)
    next.onclick=()=>show(parts.index+1)
    prose.before(nav)
    show(0)
  }catch(error){
    if(!valid())return
    if(paused(owner)){requireLogin(owner);return account('devices')}
    sheet('暂时无法读取','<p>请检查网络，重新打开最新目录。本机内容没有改变。</p>'+button('cloud:library','重新打开书架','primary'))
  }
}
async function account(action,i){
  if(mode)return
  if(['library','contents','moreChapters','readChapter'].includes(action))return readCloud(action,i)
  if(action==='revoke'&&identity){
    return sheet('让其他设备重新登录','<p>其他设备登录后才能继续同步。这不会清除其本机书稿或离线解锁记录。当前设备继续使用。</p>'+button('cloud:confirmRevoke','退出其他设备的在线会话','primary wide'))
  }
  if(action==='confirmRevoke'&&identity){
    const from=pageNo
    const current=identity
    try{await current.revokeOthers()}
    catch(e){if(e.code==='ACCOUNT_REAUTH_REQUIRED'){requireLogin(current);return account('devices')}throw e}
    if(pageNo===from)sheet('其他在线会话已退出','<p>这台设备可以继续写作和聊天。</p>')
    return
  }
  if(action==='devices'||action==='renewDialog'||action==='localUnlock'){
    if(paused(identity)&&typeof identity.reauthRequired!=='boolean')return sheet('请更新登录组件',
      '<p>本机资料已保留。请更新应用后重新登录原账号。</p>'+button('close','稍后再说','flat')+button('cloud:logout','退出账号','flat'))
    if(paused(identity))return sheet('重新登录 · '+esc(identity.id),
      '<p>本机书稿和聊天已保留。请验证原账号，恢复后会自动核对两台设备的修改。</p>'+
      '<label>密码<input id="loginPassword" type="password" autocomplete="current-password" maxlength="128" placeholder="至少 12 位"></label>'+
      '<label class="row"><input type="checkbox" id="rememberOffline"><span class="fill">允许在此设备离线解锁七天</span></label>'+
      button('cloud:renew','重新登录并同步','primary wide')+button('close','稍后再说','flat')+button('cloud:logout','退出账号','flat'))
    if(identity)return sheet('我的账号 · '+identity.id,'<p>长篇整书、已发聊天、备注、私聊记忆、个人昵称与头像自动同步。原著、未发草稿、模型密钥都留在本机。</p>'+
      '<small>退出后只显示本机游客书架，登录同一账号后可继续。其他设备的离线缓存不受退出操作影响。</small>'+(identity.novelPages&&identity.openNovel?button('cloud:library','按章阅读云端书稿','primary wide'):'')+button('cloud:revoke','管理其他设备','flat')+button('cloud:logout','退出账号','wide'))
    let signup=false
    if(action==='devices'){
      sheet('登录与同步','<p role="status">正在检查麻瓜账号服务…</p>')
      const from=pageNo
      try{
        if(navigator.onLine===false)throw Error()
        signup=(await window.MaguaAvailability()).signup
      }catch{
        if(from!==pageNo)return
        return sheet('账号服务暂不可用','<p>服务尚未开放或网络不可用。无需登录，仍可在本机写作和聊天。已开启离线解锁的账号可以使用本机缓存。</p>'+
          button('cloud:devices','重新检查','primary')+button('cloud:localUnlock','离线解锁','flat')+button('close','继续用本机书架','flat'))
      }
      if(from!==pageNo)return
    }
    const offlineOnly=action==='localUnlock'
    return sheet(offlineOnly?'离线解锁':'登录麻瓜','<label>账号<input id="loginName" autocomplete="username" autocapitalize="none" maxlength="32" placeholder="4 至 32 位英文、数字或下划线"></label>'+
      '<label>密码<input id="loginPassword" type="password" autocomplete="current-password" maxlength="128" placeholder="至少 12 位"></label>'+
      (offlineOnly?'<small>只有曾在此设备开启离线解锁的账号才可使用。解锁时密码留在本机。联网后会尝试同步，在线会话过期需重新登录。</small>':'<small>请用虚构内容和独立密码。账号书架会自动同步长篇正文、章节笔记、聊天、个人资料与好友记忆。游客书架、原著、未发草稿和密钥留在本机。退出后仍有缓存。密码暂不能找回。</small>')+
      (offlineOnly?'':('<label class="row"><input type="checkbox" id="rememberOffline"><span class="fill">允许在此设备离线解锁，七天内有效。每次解锁需输入密码。</span></label>'+
      button('cloud:login','登录','primary')+(signup?button('cloud:register','注册并开启同步','flat'):'<small>注册暂未开放，已有账号可以登录。</small>')))+button('cloud:offline',offlineOnly?'解锁本机资料':'断网时解锁本机资料',offlineOnly?'primary':'flat'))
  }
  if(action==='logout'&&identity){
    clearTimeout(scheduled)
    await cycle()
    if(scopes.some(k=>notices[k]==='待同步'))await cycle()
    const owner=identity
    identity=expiredOwner=null
    waiting.clear()
    agent?.reset();device?.reset()
    closeSheet();home()
    void owner.logout().catch(()=>error('未能清除本机离线凭据，请在此设备重新登录并退出'))
    return
  }
  const renewal=action==='renew'&&paused(identity)&&identity.reauthRequired===true
  if(!renewal&&(identity||!['login','register','offline'].includes(action)))return
  const view=pageNo,previous=identity
  if(renewal&&activeSync)await activeSync
  if(view!==pageNo||identity!==previous)return
  const pass=$('#loginPassword')
  const flags={offline:action==='offline',remember:!!$('#rememberOffline')?.checked}
  if(renewal)flags.expectedUid=previous.uid
  let owner
  try{owner=await accountAPI(renewal?previous.id:$('#loginName').value,pass.value,action==='register',flags)}
  finally{if(renewal||owner)pass.value=''}
  if(view!==pageNo||identity!==previous){void owner.logout().catch(()=>{});return}
  if(renewal&&(owner.uid!==previous.uid||owner.id!==previous.id))throw Error('账号不符，已保留原账号资料')
  agent?.reset();device?.reset()
  clearTimeout(scheduled)
  scheduled=undefined
  waiting.clear()
  expiredOwner=null
  identity=owner
  chatHold='正在核对记忆，请稍候'
  for(const k of scopes)notices[k]='正在同步'
  closeSheet();home()
  if(owner.cacheWarning)error('无法更新离线解锁设置，请检查本机存储')
  if(owner.offline){
    report('novel','本机已解锁 · 等待联网')
    if(!incompatibleChat(owner))report('roleplay','本机已解锁 · 等待联网')
    soon();return
  }
  await cycle()
}
function accountLabel(){
  if(nativeWriting)return ['online','offline'].includes(nativeSession?.status().phase)?'我的账号':'登录与同步'
  if(accountAPI)return identity?'我的账号 · '+identity.id:'登录与同步'
  if(window.maguaPublicTest)return '公开测试说明'
  return identity?'我的设备 · '+identity.id.slice(0,6):'我的内容与设备'
}
function cloudRow(){
  if(window.maguaPublicTest||!companion||!['novel','roleplay'].includes(mode))return ''
  return '<div class="row">'+button('cloud:open',identity?'跨设备继续':'登录后可同步','flat')+
    (current?.sync?.automatic?button('cloud:pause','停止自动同步','flat'):'')+'</div>'
}
function resetAccount(){
  remembered=false
  void call('forget').catch(()=>{})
  identity=null
  clearTimeout(beat)
  waitCount=0
  board=[];reviewPost=undefined;copies=[]
  view=[];chosen=dashboard=null
  closeSheet()
  home()
}
async function service(action,data={}){
  const auth=identity
  const raw=await call('relay',{activation:$('#activation')?.value.trim(),request:{action,...data,session:action==='resume'?data.session:auth?.token,kind:windows?'windows':'android'}})
  const reply=JSON.parse(raw)
  if(reply.error){
    if(reply.error==='请重新登录'&&auth&&auth===identity&&action!=='heartbeat'){
      await flush()
      resetAccount()
    }
    throw Error(reply.error)
  }
  if(auth!==identity)throw Error('账号已切换')
  return reply.data
}
function connectionPage(){
  sheet('在另一台设备继续',
    '<p>新用户先创建测试账号，已有账号请使用同一个登录码。只同步你选中的内容。测试库仅供虚构作品使用。</p>'+
    '<div id="previousSession"></div>'+
    (window.privateAlpha?'<label>本机首次连接 · 32 位内测连接码<input id="activation" type="password" maxlength="32" autocomplete="off"></label><small>每台设备只需填写一次。新用户填好后直接创建账号，第二台设备还需要输入同一个登录码。</small>':'')+
    '<label>登录码<input id="loginCode" type="password" maxlength="32" autocomplete="off"></label>'+
    button('cloud:login','登录','primary')+button('cloud:rescue','忘记登录码','flat')+
    (window.privateAlpha?'<input type="hidden" id="invitation">':'<label>测试邀请（本机演示可留空）<input id="invitation" type="password" maxlength="48" autocomplete="off"></label>')+
    button('cloud:signup','创建测试账号')+
    '<small>登录后打开独立书架。请保存登录码。可在我的设备里选择记住本机。</small>')
  const previous=$('#previousSession')
  call('remembered').then(value=>{
    if(value==='yes'&&previous?.isConnected)previous.innerHTML=button('cloud:resume','继续上次登录','primary')+button('cloud:forget','忘记本机登录','flat')
  }).catch(()=>{})
}
function codes(code,recovery){
  return '<label>登录码<input id="createdCode" readonly value="'+esc(code)+'"></label>'+
    '<label>恢复码<input id="rescueCode" readonly value="'+esc(recovery)+'"></label>'+
    '<small>登录码用于换设备。恢复码能重置登录并退出所有设备，请分开保管，不要截图发给别人。</small>'
}
let beat,waitCount=0,copies=[]
async function heartbeat(auth){
  clearTimeout(beat)
  if(!auth||auth!==identity)return
  try{
    const reply=await service('heartbeat')
    if(auth!==identity)return
    waitCount=reply.waiting
    const prompt=$('#waiting')
    if(prompt)prompt.textContent=waitCount?'有 '+waitCount+' 份手机请求，请打开我的设备':''
  }catch{/* The next foreground action reports connectivity. */}
  if(auth===identity)beat=setTimeout(()=>heartbeat(auth),15000)
}
window.addEventListener('online',()=>{if(identity&&!accountAPI)void heartbeat(identity)})
const phaseName={waiting:'等电脑同意',running:'电脑试填中',stopped:'已停止',failed:'未完成，请检查电脑',verified:'已试填并逐字核对',expired:'任务已过期'}
const short=id=>esc(id.slice(0,6))
async function devices(){
  if(!identity)return connectionPage()
  const old=pageNo
  const state=await service('status')
  if(pageNo!==old)return
  dashboard=state
  const pair=state.links.map((l,i)=>{
    if(l.phase==='invited')return ''
    const target=windows?l.phone:l.pc
    return '<div class="block">'+(windows?'安卓手机 ':'Windows ')+short(target)+' · '+
      (l.phase==='pending'?'等电脑确认':'已连接 · '+(state.devices.find(d=>d.id===target)?.recent?'最近在线':'暂未收到回应'))+'</div><div class="row">'+
      (l.phase==='pending'&&windows?button('cloud:approve','允许手机发起草稿请求','primary',i):'')+
      button('cloud:unlink','断开','flat',i)+'</div>'
  }).join('')
  const jobs=state.jobs.map((j,i)=>{
    const pending=['waiting','running'].includes(j.phase)
    const label=j.phase==='saving'?'正在保存，无法再撤回':j.archive&&j.phase==='verified'?'已核对并存入电脑草稿箱':phaseName[j.phase]
    return '<div class="row"><span class="fill">'+(j.archive?'存副本':'试填')+' · 第 '+j.rev+' 版 · '+esc(label)+'</span>'+
      (j.phase==='waiting'&&windows?button('cloud:inspect','查看请求','',i):'')+
      (pending?button('cloud:stop','停止','flat',i):'')+'</div>'
  }).join('')
  sheet('我的设备 · '+identity.id.slice(0,6),'<small>测试账号 '+short(identity.uid)+'　·　只上传你选择的章节或对话</small>'+
    (remembered?button('cloud:forget','不再记住这台设备','flat'):button('cloud:remember','记住这台设备（最多 7 天）','flat'))+
    '<small>仅在私人设备使用，其他能解锁本机的人也能继续登录。到期后请用登录码。</small>'+
    '<div class="row">'+button('cloud:invite',windows?'连接手机':'连接电脑','primary')+button('cloud:devices','刷新','flat')+'</div>'+
    (windows?button('cloud:archives','这台电脑的联动草稿箱'):'')+
    (windows&&window.MaguaNative.embedded?button('cloud:receive','查看桌面发来的章节副本'):'')+
    '<div id="tasks">'+pair+jobs+'</div>'+
    '<small>退出会保留这台设备的独立书架。收回授权后，这台设备需要重新登录。</small>'+
    state.devices.map((d,i)=>listing('cloud:revoke',(d.kind==='windows'?'Windows ':'安卓 ')+short(d.id),d.id===identity.id?'退出本机':'退出此设备',i)).join(''))
  const ticket=pageNo
  const update=async()=>{
    if(ticket!==pageNo||!modal.open||!$('#tasks'))return
    if(!working){
      try{
        const latest=await service('status')
        if(ticket!==pageNo||!modal.open)return
        if(JSON.stringify(latest)!==JSON.stringify(state)){await devices();return}
        error('')
      }catch{if(ticket===pageNo&&modal.open)error('连接中断，正在尝试重连')}
    }
    if(ticket===pageNo)pulse=setTimeout(update,2500)
  }
  pulse=setTimeout(update,2500)
}
// Only a user-selected unit may upload. Dirty markers are saved with the shelf,
// so a closed window can resume interrupted work when that unit is reopened.
let uploadTimer, uploading
function queueSync(){
  const unit=current
  if(!identity||!unit?.sync?.automatic||!unit.sync.queued||unit.sync.blocked)return
  clearTimeout(uploadTimer)
  uploadTimer=setTimeout(()=>{
    if(current!==unit||!unit.sync.automatic||!unit.sync.queued)return
    if(working||uploading||pageDelay()){queueSync();return}
    uploading=syncUnit(unit).finally(()=>{uploading=null})
  },1400)
}
function changed(typing=false){
  if(current?.sync?.automatic){
    current.sync.queued=true
    current.sync.blocked=false
    queueSync()
  }
  dirty(typing)
}
async function syncUnit(unit){
  const shelf=db, token=identity, ref=unit.sync
  try{
    await flush()
    if(current!==unit||!ref.automatic||token!==identity||shelf!==db)return
    if(pageDelay()){queueSync();return}
    const content=snap(),sent=JSON.stringify(content)
    const reply=JSON.parse(await call('relay',{request:{action:'save',session:token.token,doc:ref.doc,base:ref.rev,content}}))
    if(shelf!==db||unit.sync!==ref||identity!==token)return
    if(reply.error){
      ref.blocked=true
      dirty()
      if(current===unit)error(reply.error)
      return
    }
    ref.rev=reply.data.rev
    ref.queued=current!==unit||JSON.stringify(snap())!==sent
    ref.blocked=false
    if($('#error').textContent==='本机已存，网络恢复后自动重试。')$('#error').hidden=true
    dirty()
    if(current===unit&&ref.queued)queueSync()
  }catch{
    if(current===unit&&shelf===db&&token===identity){
      error('本机已存，网络恢复后自动重试。')
      clearTimeout(uploadTimer)
      uploadTimer=setTimeout(()=>{if(current===unit&&shelf===db&&identity===token)queueSync()},10000)
    }
  }
}
window.addEventListener('online',queueSync)
function snap(){
  const common={mode,title:project.title,name:current.name}
  return mode==='novel'?{...common,text:current.text}:
    {...common,source:project.source,notes:current.notes,messages:current.messages}
}
function localCopy(meta){
  if(mode!=='novel')return
  for(const book of db.records){
    const unit=book.units.find(u=>u.sync?.doc===meta.doc)
    if(unit)return {book,unit}
  }
}
function showSnapshot(s){
  return '<div class="block">'+esc(s.title)+' · '+esc(s.name)+'<hr>'+esc(s.mode==='novel'?s.text:
    [s.source,s.notes,...s.messages.map(([a,b])=>a+'　'+b)].join('\n'))+'</div>'
}
async function library(){
  if(uploading)await uploading
  await flush()
  if(!identity)return sheet('先登录','<p>请回到首页，打开「我的内容与设备」。本机内容不会自动上传。</p>')
  const tag=pageNo
  if(current?.sync?.automatic&&current.sync.queued&&!current.sync.blocked)queueSync()
  view=await service('list',{mode})
  if(tag!==pageNo)return
  const label=mode==='novel'?'本章':'这条对话'
  sheet('跨设备继续',(current?'<small>'+label+'在本机保存。点同步后才上传'+(mode==='novel'?'标题和正文。':'人物设定、当前分线的已发消息和关系记忆。')+'</small>'+
    button('cloud:save','同步'+label,'primary')+
    (current.sync?.automatic?button('cloud:pause','停止自动同步'):
      button('cloud:auto','同步并自动跟进这份内容'))+
    (current.sync?button('cloud:fork','另存云端副本','flat'):''):'')+
    '<small>账号 '+short(identity.uid)+' · '+space[mode][0]+' · 选择一项预览</small>'+
    (view.map((s,i)=>listing('cloud:preview',s.title,s.name+' · 第 '+s.rev+' 版',i)).join('')||'<p>还没有已同步内容。</p>'))
}
async function cloud(action,i){
  if(nativeWriting)return nativePanel(action)
  if(accountAPI)return account(action,i)
  if(window.maguaBrowser)return sheet('网页体验版','<p>仅在当前浏览器中保存。无痕模式、清除数据或浏览器回收空间可能让记录消失，请及时导出备份。建议只用虚构内容。</p><p>长篇在书架点「导入和备份」，好友在聊天列表点「备份」。支持在 Safari 的分享菜单中选择「添加到主屏幕」。进入后请先用虚构内容试写，主屏幕版的资料可能与原浏览器分开。本版没有云同步。自备密钥后，每次点确认才会把预览的内容直接发送给 DeepSeek，可能产生费用。</p>')
  if(phone&&window.maguaPublicTest){
    const fromSettings=!!modal.querySelector('[data-do="phone:display"]')
    return phone.offline(fromSettings)
  }
  if(window.maguaPublicTest)return sheet('2.0 公开测试版','<p>这里的作品和角色聊天都保存在这台设备上。无需注册，可以直接开始写作或添加好友。使用 AI 回复时，请先填写自己的模型密钥。</p><p>账号、跨设备同步和配对暂未开放。请在卸载前备份重要内容。长篇在书架点「导入和备份」，好友在聊天列表点「备份」。</p>')
  if(!companion)throw Error('此版本不支持设备连接')
  const from=pageNo
  const link=dashboard?.links[i],job=dashboard?.jobs[i]
  if(action==='forget'){
    await call('forget')
    remembered=false
    return devices()
  }
  if(action==='remember'&&identity&&!mode){
    await call('remember',{token:identity.token})
    remembered=true
    return devices()
  }
  if(action==='resume'&&!identity&&!mode){
    const token=await call('resume')
    let info
    try{info=await service('resume',{session:token})}
    catch(e){
      if(e.message==='请重新登录'){await call('forget');connectionPage()}
      throw e
    }
    if(from!==pageNo||identity||mode)return
    identity={uid:info.uid,id:info.id,token}
    remembered=true
    closeSheet();home();void heartbeat(identity)
    return
  }
  if(action==='signup'||action==='login'){
    if(identity||mode)throw Error('请先回首页退出账号')
    const info=await service(action,action==='signup'?{invitation:$('#invitation').value.trim()}:{code:$('#loginCode').value.trim()})
    if(from!==pageNo)return
    identity={uid:info.uid,id:info.id,token:info.token}
    remembered=false
    void call('forget').catch(()=>{})
    beat=setTimeout(()=>heartbeat(identity),15000)
    closeSheet();home()
    if(info.code)return sheet('请保存两份凭证',codes(info.code,info.recovery)+button('cloud:devices','已保存，继续','primary'))
    return devices()
  }
  if(!identity&&!mode&&action==='rescue'){
    const next=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
    return sheet('用恢复码找回账号','<label>旧恢复码<input id="oldRescue" type="password" maxlength="32" autocomplete="off"></label>'+
      '<p>请先保存下面两份新凭证。确认后所有旧设备都会退出，需要重新配对。旧账号如果没有恢复码，请继续用原登录码。</p>'+
      codes(next(),next())+button('cloud:recover','已保存新凭证，确认重置','primary'))
  }
  if(!identity&&!mode&&action==='recover'){
    await service('recover',{code:$('#oldRescue').value.trim(),codeNext:$('#createdCode').value,rescueNext:$('#rescueCode').value})
    if(from===pageNo)sheet('已退出旧设备','请用刚才保存的新登录码登录。'+button('cloud:devices','去登录','primary'))
    return
  }
  if(action==='devices')return devices()
  if(action==='open')return library()
  if(!identity)throw Error('请先登录')
  if(action==='archives'&&windows){
    const result=await call('archives',{session:identity.token})
    if(from!==pageNo)return
    copies=result
    return sheet('电脑草稿箱','<small>仅存放在这台电脑上。若中途断网，可在这里核对是否已经保存。</small>'+
      (copies.map((c,j)=>listing('cloud:copy',c.title,c.name+' · 第 '+c.rev+' 版 · '+new Date(c.at).toLocaleString(),j)).join('')||'尚未保存副本。')+button('cloud:devices','返回设备','flat'))
  }
  if(action==='copy'&&windows){
    const c=await call('archives',{session:identity.token,copyId:copies[i].id})
    if(from===pageNo)sheet('已核对的副本 · 第 '+c.rev+' 版',showSnapshot(c)+button('cloud:archives','返回草稿箱'))
    return
  }
  if(action==='receive'&&windows){
    const incoming=await call('desktopChapter')
    if(!incoming)throw Error('请在桌面打开已保存的章节，从菜单发送本章副本')
    if(from!==pageNo)return
    const content={...JSON.parse(incoming),mode:'novel'}
    chosen={content}
    return sheet('确认同步到账号 '+short(identity.uid),showSnapshot(content)+
      '<small>仅上传这份已选副本，原书保持不变。</small>'+button('cloud:receiveSave','同步副本','primary'))
  }
  if(action==='receiveSave'&&windows){
    const saved=await service('save',{content:chosen.content,base:0})
    if(from!==pageNo)return
    chosen=null
    return sheet('已同步第 '+saved.rev+' 版','<p>在安卓端用同一账号进入长篇小说，点「跨设备继续」。</p>')
  }
  if(action==='invite'){
    if(!windows)return sheet('连接电脑','<p>在同一个账号的电脑上点「连接手机」，拍下二维码或输入配对码。</p>'+
      (window.MaguaNative.simulated?'':button('cloud:scan','拍摄配对二维码'))+field('pin','8 位配对码')+button('cloud:pair','请求配对','primary'))
    const {pin}=await service('invite')
    const svg=await call('qr',{pin})
    if(from!==pageNo)return
    return sheet('用安卓手机扫描','<div class="paircode">'+svg+'</div><h2>'+esc(pin)+'</h2><small>两分钟内有效，仅可使用一次。手机提交后在电脑上核对设备编号。</small>'+button('cloud:devices','查看配对请求','primary'))
  }
  if(action==='scan'||action==='pair'){
    const pin=action==='scan'?await call('scan'):$('#pin').value.trim()
    if(!pin||from!==pageNo)return
    await service('pair',{pin})
  }else if(action==='approve'||action==='unlink'){
    await service(action,{link:link.id,phone:link.phone})
  }else if(action==='revoke'){
    const d=dashboard.devices[i]
    return sheet('退出设备 '+short(d.id),'该设备将断开连接，保留已经下载的本机副本。'+button('cloud:confirmRevoke','确认退出','primary',i))
  }else if(action==='confirmRevoke'){
    const d=dashboard.devices[i]
    await service('revoke',{device:d.id})
    if(d.id===identity.id)return resetAccount()
  }else if(action==='pause'){
    clearTimeout(uploadTimer)
    if(uploading)await uploading
    current.sync.automatic=false
    dirty();await flush()
    if(modal.open)closeSheet()
    room();return
  }else if(action==='save'||action==='auto'||action==='fork'){
    clearTimeout(uploadTimer)
    if(uploading)await uploading
    await flush()
    const unit=current, content=snap(), ref=action==='fork'?null:unit.sync
    if(!unit||from!==pageNo)return
    const saved=await service('save',{content,doc:ref?.doc,base:ref?.rev||0})
    if(from!==pageNo||unit!==current)return
    unit.sync={doc:saved.doc,rev:saved.rev,automatic:action==='auto'||!!ref?.automatic,queued:false,blocked:false}
    dirty();await flush()
    if(from!==pageNo)return
    room()
    return sheet('已同步第 '+saved.rev+' 版','<p>可用同一登录码在另一台设备打开这份内容。</p>'+button('cloud:open','查看已同步内容','primary'))
  }else if(action==='preview'){
    const meta=view[i], content=await service('get',{mode,doc:meta.doc,rev:meta.rev})
    if(from!==pageNo)return
    chosen={meta,content}
    const options=mode==='novel'&&!windows?await service('status'):null
    if(from!==pageNo)return
    const choices=options?.links.map((l,j)=>l.phase==='paired'?
      '<small>电脑 '+short(l.pc)+' · '+(options.devices.find(d=>d.id===l.pc)?.recent?'最近在线':'可能已离线')+'，需在电脑确认，5 分钟后失效。</small>'+
      button('cloud:keep','请电脑核对并保存副本','',j)+button('cloud:offer','仅试填，不保存','flat',j):'').join('')
    if(options)dashboard=options
    const local=localCopy(meta)
    const existing=local&&await selectPage(local.book,local.unit)
    const same=!!existing&&existing.text===content.text&&existing.name===content.name&&local.book.title===content.title
    const localText=existing&&!same?'<b>本机稿 · 保留原文</b>'+showSnapshot({mode,title:local.book.title,...existing})+'<b>另一台设备</b>':''
    const note=same?'已在本机保存相同内容，直接打开。':'会新建本机副本，原有文字和分线都保留。'
    return sheet('预览第 '+meta.rev+' 版',localText+showSnapshot(content)+
      '<small>'+note+'</small>'+button('cloud:take',same?'打开已有章节':'在本机继续','primary')+
      (local&&!same?button('cloud:local','继续本机稿','flat'):'')+(choices||''))
  }else if(action==='take'||action==='local'){
    const {meta,content:s}=chosen
    if(s.mode!==mode)throw Error('请重新选择')
    await flush()
    if(from!==pageNo)return
    const existing=localCopy(meta)
    if(existing){
      const {book}=existing
      const unit=await selectPage(book,existing.unit)
      const same=unit.text===s.text&&unit.name===s.name&&book.title===s.title
      if(same||action==='local'){
        if(same&&unit.sync.rev<meta.rev)unit.sync={doc:meta.doc,rev:meta.rev}
        project=book;book.current=unit.id;dirty();await flush();closeSheet();room();return
      }
    }
    const r=Book.record(mode,s.title,s.source),u=r.units[0]
    Object.assign(u,{name:s.name,text:s.text||'',messages:s.messages||[],notes:s.notes||'',sync:{doc:meta.doc,rev:meta.rev}})
    const size=new TextEncoder().encode(JSON.stringify({...db,records:[r,...db.records]})).length
    if(localPages?!Book.fitsPages({...db,records:[r,...db.records],generation:db.generation+1}):size>(Book.shelfLimit?.(mode)??8*1024*1024)-128)throw Error('本区空间不足，未改动原稿')
    db.records.unshift(r);project=r;dirty();closeSheet();room();return
  }else if(action==='offer'||action==='keep'){
    await service('offer',{link:link.id,doc:chosen.meta.doc,rev:chosen.meta.rev,archive:action==='keep'})
  }else if(action==='inspect'){
    const s=await service('inspect',{job:job.id})
    if(from!==pageNo)return
    return sheet(s.archive?'核对并保存第 '+s.rev+' 版':'仅在专用窗口试填',showSnapshot(s)+'<small>'+
      (s.archive?'核对后在本机联动草稿箱保存独立副本。进入保存时无法再撤回。':'在专用窗口试填，读回核对后关闭。')+'不会改动原稿或对外发表。</small>'+
      button('cloud:execute',s.archive?'核对并另存':'同意本次试填','primary',i)+button('cloud:stop','拒绝','',i))
  }else if(action==='execute'){
    const access=identity
    sheet('正在核对草稿','<p>只操作 Magua 测试窗口。可以随时停止。</p>'+button('cloud:stop','停止','',i))
    const ticket=pageNo
    call('draft',{session:access.token,job:job.id}).then(()=>{
      if(access===identity&&ticket===pageNo)void run('cloud:devices')
    },()=>{if(ticket===pageNo)error('操作已停止或未能核对，请返回我的设备查看。')})
    return
  }else if(action==='stop'){
    if(windows)await call('stop',{job:job.id})
    await service('stop',{job:job.id})
  }else throw Error('未知操作')
  if(from===pageNo)return devices()
}
// The board exchanges only reviewed text. No model, script, sample or private shelf crosses this boundary.
let board=[],reviewPost
const wishLabel={open:'等待认领',claimed:'有人在做',ready:'可以试用',done:'已采纳'}
const aliasField=()=>field('aliasTerms','同一个人的称呼，用逗号分开','林老师，小林')
async function wishes(verb,i){
  if(!companion||!identity||mode!=='creative'||current)throw Error('请登录后从创造模式打开工具市场')
  const ticket=pageNo,item=board[i]
  const back=button('market:list','返回愿望板','flat')
  const notice='<small>只在这组测试账号之间分享。请用虚构例子，别填私聊、原稿、账号和密钥。</small>'
  const request=(verb,data={})=>service('market',{verb,...data})
  if(verb==='list'){
    const records=await request('list')
    if(ticket!==pageNo)return
    board=records
    reviewPost=undefined
    const entry=(w,j)=>listing('market:read',w.wish,(w.mine?'我提出的 · ':w.claimed?'我认领的 · ':'')+
      wishLabel[w.state]+' · '+short(w.id),j)
    return sheet('创作工具市场','<small>测试组愿望板 · 只分享文字指令。不会自动发到 GitHub。</small>'+
      '<div class="row">'+button('market:new','提个愿望','primary')+button('market:list','刷新','flat')+'</div>'+
      (records.map(entry).join('')||'<p>还没有愿望。写下你最想省掉的一步，让其他人帮你做成小工具。</p>'))
  }
  if(verb==='new')return sheet('想让麻瓜帮你做什么？',notice+
    field('wish','用 200 字以内描述期望的结果',reviewPost||'',true)+button('market:preview','预览愿望','primary')+back)
  if(verb==='preview'){
    reviewPost=$('#wish').value.trim()
    if(!reviewPost||reviewPost.length>200)throw Error('请输入 1 到 200 个字')
    return sheet('确认分享这些文字',notice+'<div class="block">'+esc(reviewPost)+'</div>'+
      button('market:post','发给测试组','primary')+button('market:new','返回修改','flat'))
  }
  if(verb==='post'){
    await request('post',{wish:reviewPost})
    reviewPost=undefined
  }else{
    if(!item)throw Error('请刷新愿望板')
    const ref={id:item.id,version:item.version}
    const heading='愿望 '+short(item.id)+' · '+wishLabel[item.state]
    const description='<div class="block">'+esc(item.wish)+'</div>'
    if(verb==='read')return sheet(heading,description+
      (item.feedback==='retry'?'<small>发起人试过了，希望再改一版。</small>':'')+
      (item.tool?'<div class="block">'+esc(item.tool)+'</div>'+button('market:try','用虚构样本试用','primary',i):'')+
      (item.state==='open'&&!item.mine?button('market:claim','我来做','primary',i):'')+
      (item.state==='claimed'&&item.claimed?button('market:build','交付文字指令','primary',i)+button('market:release','让其他人接手','flat',i):'')+
      (item.mine?button('market:remove','撤下愿望','flat',i):!item.claimed?button('market:flag','举报并隐藏','flat',i):'')+back)
    if(verb==='remove'||verb==='flag')return sheet(heading,description+
      (verb==='remove'?'撤下后测试组将看不到这份愿望和交付，已另存的副本保留。':'记录举报并在你的账号下隐藏此愿望。')+
      (verb==='remove'?button('market:withdraw','确认撤下','primary',i):button('market:report','确认举报','primary',i))+back)
    if(verb==='build')return sheet('为这个愿望写指令',description+notice+
      '<label>试用方式<select id="recipe"><option value="template">展开文字指令</option><option value="names">附带本机称呼核对工具</option></select></label>'+
      field('tool','600 字以内，用 {{样本}} 标记放入文字的位置','请检查这段里的称呼是否一致，列出疑点，不改原文。\n{{样本}}',true)+
      button('market:review','预览交付','primary',i)+back)
    if(verb==='review'){
      const tool=$('#tool').value.trim()
      if(tool.length>600||tool.split('{{样本}}').length!==2)throw Error('指令须在 600 字以内，并且只包含一个 {{样本}}')
      return sheet('确认交付给测试组',notice+($('#recipe').value==='names'?'<small id="withNames">附带本机称呼核对工具</small>':'')+
        '<div class="block" id="reviewTool">'+esc(tool)+'</div>'+
        button('market:deliver','确认交付','primary',i)+back)
    }
    if(verb==='try'){
      return sheet('本机试用','<small>样本不上传，不执行投稿代码或调用模型。</small>'+
        (item.aliasCheck?aliasField():'')+field('example','虚构样本','林老师在门口等他。小林抬起了头。',true)+
        button('market:run',item.aliasCheck?'核对称呼':'查看展开结果','primary',i)+
        '<div class="block" id="expansion" hidden></div><div id="response" hidden>'+
        button('market:collect','另存到本机创造模式','',i)+
        (item.mine&&item.state==='ready'?'<small>反馈只发送你选择的结果。</small><div class="row">'+
          button('market:useful','能用了','primary',i)+button('market:retry','再改一下','',i)+'</div>':'')+'</div>'+back)
    }
    if(verb==='run'){
      const sample=$('#example').value
      if(sample.length>5000)throw Error('试用样本最多 5000 字')
      $('#expansion').textContent=item.aliasCheck?Book.aliasReport($('#aliasTerms').value,sample):item.tool.replace('{{样本}}',()=>sample)
      $('#expansion').hidden=$('#response').hidden=false
      $('#expansion').scrollIntoView({block:'center'})
      return
    }
    if(verb==='collect'){
      const record=Book.record('creative','愿望 '+item.id.slice(0,6))
      record.units[0].text=item.tool
      if(item.aliasCheck)record.units[0].aliasCheck=true
      if(new TextEncoder().encode(JSON.stringify({...db,records:[record,...db.records]})).length>(Book.shelfLimit?.(mode)??8*1024*1024)-128)throw Error('本区空间不足，未另存')
      db.records.unshift(record)
      dirty();await flush()
      if(ticket===pageNo){
        catalogue()
        const control=$('[data-do="market:collect"]')
        control.disabled=true
        control.textContent='已保存指令，样本未保存'
      }
      return
    }
    if(verb==='deliver')await request(verb,{...ref,tool:$('#reviewTool').textContent,aliasCheck:!!$('#withNames')})
    else if(verb==='useful'||verb==='retry')await request('feedback',{...ref,result:verb})
    else await request(verb,ref)
  }
  if(ticket===pageNo)return wishes('list')
}
const modes=Book.modes
const journal=window.MaguaPhone?window.MaguaLocal(call,()=>identity?.uid,error):null
const guide=window.MaguaPhone?window.MaguaGuide(screenRoot,modal):null
function refreshTasks(){
 const action=$('#screen [data-do="phone:tools"] small')
 if(action){const plan=journal.current().state.plan;action.textContent=plan?'待核对':'';action.hidden=!plan}
}
const phone=window.MaguaPhone?.({sheet,button,listing,call,esc,flush,close:closeSheet,journal,refreshTasks,selection(){
  const page=$('#page')
  if(!page||!current||!['novel','fanfic'].includes(mode))return ''
  return page.value.slice(page.selectionStart,page.selectionEnd).trim()
}})
const device=phone?window.MaguaDeviceModel(call):null
const agent=phone?window.MaguaAgent({call,button,icon,esc,sheet,close:closeSheet,phone,journal,device,configure:connection,getKey:()=>key||device.key}):null
async function loadModel(){
 if(!device)return
 try{await device.load()}
 catch{device.reset();error('无法读取本机模型设置，手动写作仍可用')}
}
if(phone)document.documentElement.classList.add('handset')
if(phone&&!appleUI){
  document.documentElement.classList.add('compactPhone')
  // The first tap can open a shadow root before its stylesheet is cached.
  if(!document.querySelector('link[rel=preload][href="friends.css"]')){
    const style=document.createElement('link')
    style.rel='preload';style.as='style';style.href='friends.css'
    document.head.append(style)
  }
}

function phonePreferences(){
  phone.settings(!!mode,nativeWriting||accountAPI||!window.maguaPublicTest?accountLabel():'账号与同步 · 当前仅本机')
}
function phoneHome(){
  guide.end()
  const store=journal.current()
  const status=identity?(accountAPI?scopes.map(k=>space[k][0]+' · '+notices[k]).join(' / '):'已登录'):'资料存于本机'
  screenRoot.className='landing'
  if(appleUI){
    const tiles=modes.map((m,i)=>button('enter',icon(m)+'<span>'+space[m][0]+'</span><small>'+space[m][1]+'</small>','tile',i)).join('')
    screenRoot.innerHTML='<header class="brand"><img alt="" src="magua.png">麻瓜'+
      button('agent:history',icon('history')+'记录','flat')+button('phone:settings',icon('settings')+'设置','flat')+'</header>'+
      '<section class="home"><div class="welcome"><h1>今天，想写点什么？</h1><p>可以直接和我聊，也可以打开一本书。</p></div>'+
      '<div class="shortcuts">'+button('phone:continue',icon('pen')+'接着写','primary')+button('phone:lastChat',icon('roleplay')+'接着聊')+'</div>'+
      '<h2>创作空间</h2><div class="tiles">'+tiles+'</div>'+
      '<div class="utility">'+button('phone:tools',icon('phone')+'<span>手机助手<small>计时、日程与应用</small></span>'+icon('next'),'listing')+
      button('cloud:devices',icon('profile')+'<span>'+(nativeWriting||accountAPI||!window.maguaPublicTest?esc(accountLabel()):'账号与同步')+'<small id="accountStatus" role="status">'+status+'</small></span>'+icon('next'),'listing')+
      button('phone:guide',icon('pen')+'<span>带我操作<small>一步步找到写作、好友和工具</small></span>'+icon('next'),'listing')+'</div></section>'+
      '<footer class="homeTalk">'+agent.bar(journal.draft('home')).replace('id="agentDraft"','id="homePrompt"')+'</footer>'
  }else{
    const tiles=modes.map((m,i)=>button('enter','<i>'+icon(m)+'</i><span>'+space[m][0]+'</span>','portal',i)).join('')
    const tool=(action,key,label)=>'<button class="topIcon" data-do="'+action+'" type="button" aria-label="'+esc(label)+'">'+icon(key)+'</button>'
    screenRoot.innerHTML='<header class="chatHead">'+tool('agent:history','inbox','对话记录')+'<strong>麻瓜</strong>'+
      (accountAPI&&identity?'<button type="button" id="renewAccount" data-do="cloud:renewDialog"'+(paused(identity)?'':' hidden')+'>重新登录</button>':'')+
      tool('phone:settings','settings','设置')+tool('cloud:devices','profile',accountLabel()||'账号与同步')+'</header>'+
      '<section class="home startSpace"><div class="greeting"><img src="magua.png" alt=""><h1>今天想聊点什么？</h1>'+
      '<div class="resumeRow">'+button('phone:continue',icon('pen')+'接着写')+button('phone:lastChat',icon('roleplay')+'接着聊')+'</div></div>'+
      '<button type="button" class="showEntries" aria-label="收起键盘，显示全部入口">'+icon('back')+'全部入口</button>'+
      '<div class="portalRow">'+tiles+'</div>'+
      '<div class="quickTools">'+button('phone:tools',icon('phone')+'手机助手<small hidden></small>')+
      button('phone:guide',icon('guide')+'带我操作')+'</div>'+
      '<small id="accountStatus" role="status" '+(identity?'':'hidden')+'>'+esc(status)+'</small></section>'+
      '<footer class="homeTalk">'+agent.bar(journal.draft('home')).replace('id="agentDraft"','id="homePrompt"')+'</footer>'
  }
  const field=$('#homePrompt')
  const entries=screenRoot.querySelector('.showEntries')
  if(entries){
    field.addEventListener('focus',()=>screenRoot.classList.add('typingHome'))
    field.addEventListener('blur',()=>screenRoot.classList.remove('typingHome'))
    entries.onclick=()=>field.blur()
  }
  void store.ready.then(()=>{
    if(!field.isConnected||store!==journal.current())return
    if(!field.value)field.value=journal.draft('home')
    agent.fit(field)
    refreshTasks()
  })
}
// On a busy WebView two touch-down events can arrive before the first click.
// Only honour the second one if the same shortcut actually opens the room.
// An early touch can still land on the non-interactive background while
// the selected room is loading. Keep only a preceding explicit field tap.
// Never consume the gap event, infer its key or replay a touch.
function rememberChatPress(press,e,field){
  const elapsed=e.timeStamp-press.fieldAt
  if(press.focus===true&&e.pointerType==='touch'&&elapsed>=0&&elapsed<=240&&
     e.clientY>=innerHeight*.54&&e.target.matches('section.home.startSpace')&&
     document.elementFromPoint(e.clientX,e.clientY)===e.target)return
  press.focus=touchesComposer(e,field)
  press.fieldAt=press.focus===true&&e.pointerType==='touch'?e.timeStamp:undefined
  if(press.focus&&e.cancelable)e.preventDefault()
}
let chatPress
function touchesComposer(e,field){
  if(e.target===field)return true
  if(e.clientY<=innerHeight-94)return false
  // WebView may snap a touch in the gap to a nearby home action. Never
  // turn a direct button tap into a focus request. Recheck the raw point
  // against the actual chat field after the transition.
  if(document.elementFromPoint(e.clientX,e.clientY)?.closest('button'))return false
  return {x:e.clientX,y:e.clientY}
}
if(phone&&!appleUI){
  screenRoot.addEventListener('pointerdown',e=>{
    if(mode||!e.isTrusted||!e.isPrimary)return
    const shortcut=e.target.closest('[data-do="phone:lastChat"]')
    if(shortcut){chatPress={shortcut,at:e.timeStamp};return}
    if(!chatPress)return
    const elapsed=e.timeStamp-chatPress.at
    if(elapsed>=0&&elapsed<=240){
      rememberChatPress(chatPress,e,$('#homePrompt'))
    }
    else chatPress=undefined
  },true)
  screenRoot.addEventListener('pointercancel',()=>{chatPress=undefined},true)
}
async function handsetAction(name){
  if(!mode&&nativeWriting&&(name==='continue'||name==='lastChat')){
    const account=nativeSession||await nativeReady
    if(!account)throw Error('账号存储暂不可用，本机资料已保留')
    if(['locked','reauth'].includes(account.status().phase)){
      chatPress=undefined
      return nativePanel('devices',name)
    }
  }
  if(name==='guide'&&!mode)return sheet('带我操作',
    '<p>选一件事，我会跟着页面标出下一步。只识别麻瓜里的按钮和输入框，由你操作。按返回可随时结束。</p>'+
    Object.entries({account:'登录与同步',write:'开始写一本书',chat:'和角色聊天',tools:'连续操作手机应用',settings:'找到设置'}).map(([key,label])=>button('phone:guide-'+key,label,'listing')).join(''))
  if(name.startsWith('guide-')&&!mode){closeSheet();return guide.start(name.slice(6))}
  if(name==='settings')return phonePreferences()
  if(name==='agentReturn')return agent.show()
  if(name==='modelSettings'){
    await loadModel()
    connection()
    return phone.backToSettings()
  }
  if(name==='tools'){await journal.current().ready;return phone.tools('',modal.open?'settings':'')}
  if(name==='source')return sheet('原作 · 只读','<div class="block">'+esc(project.source||'未添加原作')+'</div>')
  if(name==='inspect')return inspectWriting()
  if(name==='shelfHelp'){
    const hint={novel:'从新作品开始，或选一本书接着写。',fanfic:'粘贴一份只读原作，分支可以各写各的。',creative:'用 {{样本}} 标出需要替换的位置，试跑前先检查指令。'}
    return sheet('麻瓜 · '+space[mode][0],'<p>'+esc(hint[mode])+'</p><p>进入作品后，底部可以直接提问。点「本机检查」能查找重复段和待补内容。</p>'+
      button('new','新建'+space[mode][2],'primary')+button('phone:tools','打开手机助手','flat'))
  }
  if(name==='discuss'){
    const command=$('#input').value.trim()
    phone.tools(command,'partner')
    if(command)await phone.handle('parse')
    return
  }
  if(name==='continue'&&!mode){
    await enter(0)
    if(rescue)return
    if(db.resume){
      const r=db.records.find(b=>b.id===db.resume.book)
      if(r?.units.some(u=>u.id===db.resume.unit&&u.revision===db.resume.revision&&Number.isInteger(db.resume.cursor)&&db.resume.cursor>=0&&db.resume.cursor<=(u.text===null?u.page.length:u.text.length)))return dispatch('resumeBook')
    }
    if(!db.records.length)return createForm()
    return
  }
  if(['profile','replies','lastChat'].includes(name)&&!mode){
    if(modal.open)closeSheet()
    if(name==='lastChat'&&appleUI)return enter(2,true)
    if(name==='lastChat'&&!appleUI){
      // A second tap can still hit the landing page while the local chat is being read.
      // Remember only a request for focus, never a message or a send action.
      const intent=chatPress?.shortcut.isConnected?chatPress:{}
      chatPress=undefined
      const field=$('#homePrompt')
      const request=e=>{
        if(!e.isTrusted||!field?.isConnected||!e.isPrimary)return
        rememberChatPress(intent,e,field)
      }
      const cancel=()=>{intent.focus=false}
      const background=e=>{if(e.detail===false||document.hidden)cancel()}
      const back=e=>{if(intent.focus&&e.cancelable){cancel();e.preventDefault()}}
      screenRoot.addEventListener('pointerdown',request,true)
      screenRoot.addEventListener('pointercancel',cancel,true)
      window.addEventListener('blur',cancel)
      window.addEventListener('maguaForeground',background)
      window.addEventListener('maguaDraftOpeningBack',back)
      document.addEventListener('visibilitychange',background)
      try{
        await enter(2,true)
        if(intent.focus&&!document.hidden)friends?.focusDraft(intent.focus)
      }finally{
        screenRoot.removeEventListener('pointerdown',request,true)
        screenRoot.removeEventListener('pointercancel',cancel,true)
        window.removeEventListener('blur',cancel)
        window.removeEventListener('maguaForeground',background)
        window.removeEventListener('maguaDraftOpeningBack',back)
        document.removeEventListener('visibilitychange',background)
      }
      return
    }
    if(name==='lastChat')return enter(2,true)
    await enter(2)
    return friends?.start(name)
  }
  if(name==='sharePosition'){
    const field=$('#page')
    if(!field||!accountAPI||!identity||mode!=='novel'||!current||preedit||rescue)return
    const owner=identity,unit=current,book=project,view=db
    if(field.value!==(segments.get(field)?.value??unit.text)||field.selectionStart!==field.selectionEnd){
      throw Error('请先在正文中点一下要继续写的位置')
    }
    const cursor=mapCursor(field)
    await flush()
    if(owner!==identity||view!==db||book!==project||unit!==current||!field.isConnected||preedit)return
    db.resume={book:book.id,unit:unit.id,revision:unit.revision,cursor}
    const segment=segments.get(field)?.start
    const scroll=segment==null?Math.max(0,Math.min(1,field.scrollTop/Math.max(1,field.scrollHeight-field.clientHeight))):Math.max(0,field.scrollTop)
    db.phonePosition={unit:unit.id,revision:unit.revision,cursor,scroll,...(segment==null?{}:{segment})}
    dirty()
    await flush()
    closeSheet()
    if(activeSync)await activeSync
    if(owner===identity&&view===db)await cycle()
    return
  }
  if(name==='more'){
    const kind=space[mode][3]
    if(appleUI){
      return sheet(kind+'工具',button('units',kind+'目录')+button('add','新建'+kind)+
        (mode==='novel'&&accountAPI&&identity?button('phone:sharePosition','同步当前落笔处'):'')+
        (mode==='fanfic'?button('phone:source','查看只读原作'):'')+
        (mode==='novel'?button('findChapter','查找本章'):'')+button('phone:inspect','本机检查')+button('partner','和麻瓜讨论')+button('proposal','候选稿')+
        button('phone:toolsFromPage','手机助手')+button('rename','重命名')+
        (mode==='creative'?button('trial','试跑指令'):button('export','导出当前章节'))+
        button('history','查看历史')+button('connect','模型与连接'))
    }
    const item=(action,label,glyph)=>button(action,icon(glyph)+'<span>'+label+'</span>','flat')
    return sheet(kind+'工具','<div class="bookTools">'+item('units',kind+'目录','inbox')+item('add','新建'+kind,'plus')+
      (mode==='fanfic'?item('phone:source','只读原作','novel'):'')+
      (mode==='novel'?item('findChapter','查找本章','novel'):'')+item('phone:inspect','本机检查','guide')+item('partner','和麻瓜讨论','roleplay')+item('proposal','候选稿','pen')+
      item('phone:toolsFromPage','手机助手','phone')+item('rename','重命名','compose')+
      (mode==='creative'?item('trial','试跑指令','creative'):item('export','导出章节','storage'))+
      item('history','查看历史','history')+item('connect','模型与连接','model')+'</div>')
  }
  if(name==='toolsFromPage')return phone.tools('','more')
  await phone.handle(name)
  if(name==='saveStyle')phonePreferences()
}
function home(){
  if(nativeShelf){
    clearTimeout(nativeTimer)
    const previous=nativeShelf
    nativeShelf=undefined
    void previous.close().then(()=>{nativeIndicator();if(!mode)retryHome()},()=>error('本机提交尚未确认，请核对保存状态'))
  }
  window.MaguaSpeech?.stop()
  friends?.destroy()
  friends=undefined
  screenRoot.inert=false
  ++session
  agent?.reset();device?.reset()
  clearTimeout(uploadTimer)
  localPages=rescue=undefined
  mode=db=project=current=undefined
  key=''
  screenRoot.className=''
  if(phone)phoneHome()
  else screenRoot.innerHTML='<div class="brand"><img alt="" src="magua.png">麻瓜<small>'+(window.maguaPlatform||'2.0 · 联动测试')+'</small></div><section class="home"><h1>今天，想从哪里开始？</h1><p class="muted">'+(window.maguaBrowser&&!accountAPI?'作品留在本机。可手写，也可自备密钥请角色回复。':'选一个创作空间，接着上次写。')+'</p><div class="tiles">'+modes.map((m,i)=>
    button('enter','<span>'+icon(m)+space[m][0]+icon('next')+'</span><small>'+space[m][1]+'</small>','tile',i)).join('')+'</div>'+(companion?'<div class="row account">'+button('cloud:devices',accountLabel())+(identity&&windows&&window.MaguaNative.embedded?button('cloud:receive','查看桌面副本','flat'):'')+'<small id="accountStatus" role="status">'+(identity?(accountAPI?scopes.map(k=>space[k][0]+' · '+notices[k]).join(' / '):'账号 '+short(identity.uid)+' · 手动同步'):'本机书架')+'</small></div>':'<small>四个空间独立保存 · 资料仅在本机</small>')+'</section>'
  if(window.maguaBrowser){
    const links=document.createElement('p')
    links.className='web-links'
    links.innerHTML='<a href="../">返回官网</a><a href="../?device=iphone#feedback">反馈体验</a>'
    screenRoot.querySelector('.home').append(links)
  }
  if(nativeWriting){nativeIndicator();retryHome()}
  if(identity&&!accountAPI){
    const panel=document.createElement('div')
    panel.className='row account'
    panel.innerHTML=button('recentNovel','取回已同步章节','flat')+button('recentChat','取回已同步聊天','flat')
    screenRoot.querySelector('.home').append(panel)
  }
  if(identity&&!accountAPI&&windows){
    const hint=document.createElement('small')
    hint.id='waiting'
    hint.setAttribute('role','status')
    hint.textContent=waitCount?'有 '+waitCount+' 份手机请求，请打开我的设备':''
    screenRoot.querySelector('.home').append(hint)
  }
  window.scrollTo(0,0)
}
async function enter(i,resumeChat=false){
  stopHomeRetry()
  if(journal&&journal.current().version!==journal.current().written)await journal.current().flush()
  agent?.reset()
  if(modal.open)closeSheet()
  if(accountAPI&&identity&&activeSync)await activeSync
  mode=modes[i]
  try{
    if(nativeWriting&&scopes.includes(mode)){
      const session=await nativeReady
      if(!session)throw Error('账号未就绪')
      nativeShelf=await session.open(mode)
    }
    const [,data]=await Promise.all([loadModel(),nativeShelf?null:call('load')])
    localPages=nativeShelf?undefined:pageStore(mode,identity?.uid)
    db=nativeShelf?nativeShelf.db:localPages?Book.pageIndex(data):Book.open(mode,data)
    rescue=await localPages?.review?.(db)
    if(!rescue&&localPages&&window.maguaReadingFile&&db.records.some(b=>b.units.some(u=>typeof u.text==='string'))){
      legacyReadBase.set(db,db.generation)
      try{
        const memo=JSON.parse(await call('pageReadingGet'))
        const mark=memo?.position
        const row=db.records.find(b=>b.id===memo?.book)?.units.find(u=>u.id===mark?.unit)
        if(row&&memo.generation===db.generation&&validPosition(mark,row)&&
           Number.isFinite(mark.scroll)&&mark.scroll>=0&&Number.isInteger(mark.segment)&&
           mark.segment>=0&&mark.segment<=row.text.length)db.phonePosition=mark
      }catch{} // A missing optional reading position cannot block the original.
    }
    if(!nativeShelf&&!localPages)prepareFirstEdit(db,data)
  }
  catch(e){
    mode=undefined
    const prior=nativeShelf
    nativeShelf=undefined
    await prior?.close().catch(()=>{})
    throw Error(nativeWriting&&e.code?nativeError(e.code):'无法读取这个空间，已停止写入并保留原文件')
  }
  if(mode==='roleplay'&&companion&&window.MaguaFriends){
    friends=window.MaguaFriends({db,guide,call,service,device,resumeChat,save:dirty,saveDevice:saveChatPosition,flush,authenticated:!!identity&&!accountAPI,automatic:nativeShelf?nativeText(mode):accountAPI&&identity?notices[mode]:'',syncHold:nativeShelf?nativeChatHold():accountAPI&&identity?chatHold:'',makeId:Book.id,
      leave:target=>{
        friends.destroy()
        friends=undefined
        screenRoot.inert=false
        if(target==='old')catalogue()
        else {
          home()
          if(target==='settings'&&phone)phonePreferences()
        }
      }})
    if(friends.ready){
      const opening=friends
      await opening.ready
      if(friends!==opening)return
    }
    screenRoot.inert=true
    if(resumeChat)return friends.start('lastChat')
    return
  }
  catalogue()
  if(rescue)showRescue()
}
function showRescue(confirm=false){
  if(rescue.damaged)return sheet('无法核对恢复稿',
    '<p>已保留原文件，自动同步已暂停。请先导出书架和恢复记录，核对后再处理。</p>'+
    (confirm?'<p>只移除这条无法核对的恢复记录，保留已保存的正文和历史。</p>'+button('rescueDrop','移除恢复记录')+button('rescueReview','返回查看','primary'):
      button('rescueShelf','导出已保存的完整书架','primary')+button('rescueRaw','导出恢复记录')+
      button('rescueConfirm','只保留已保存的书架','flat')+button('close','稍后处理','flat')))
  const {book,u,text,at}=rescue
  const excerpt=esc(text.slice(Math.max(0,at-48),at+100))
  sheet(confirm?'只保留上次保存的正文？':'找到未保存的长章改动',
    '<p>'+esc(book.title)+' · '+esc(u.name)+'</p>'+
    (confirm?'<p>这会移除本机恢复稿。已保存的正文和历史会保留。</p>'+button('rescueDrop','移除恢复稿')+button('rescueReview','返回查看','primary'):
      '<p>改动附近</p><blockquote>'+excerpt+'</blockquote><p>恢复后会保存整章并保留原稿历史。空间不足时请先导出。</p>'+
      button('rescueExport','导出完整恢复稿')+button('rescueApply','恢复到编辑器','primary')+
      button('rescueConfirm','只保留原稿','flat')+button('close','稍后处理','flat')))
}
async function handleRescue(action){
  const item=rescue
  if(item.damaged){
    if(action==='rescueShelf')return call('export',{name:'Magua-saved-'+db.generation+'.json',text:JSON.stringify({...await localPages.snapshot(db),friends:undefined})})
    if(action==='rescueRaw')return call('export',{name:'Magua-draft-'+db.generation+'.txt',text:item.raw})
    if(action==='rescueApply'||action==='rescueExport')return
  }
  if(action==='rescueReview')return showRescue()
  if(action==='rescueConfirm')return showRescue(true)
  if(action==='rescueExport')return call('export',{name:'Magua-recovery-'+db.generation+'.txt',text:item.text})
  if(action==='rescueDrop'){
    await item.dismiss()
    rescue=undefined
    closeSheet()
    return catalogue()
  }
  if(action==='rescueApply'){
    const {book,row,u,text,cursor}=item
    const index=book.units.indexOf(row)
    if(index<0)throw Error('目录已更新，请重新打开')
    book.units[index]=u
    book.current=u.id
    project=book
    Book.change(u,text,true)
    db.resume={book:book.id,unit:u.id,revision:u.revision,cursor}
    db.phonePosition={unit:u.id,revision:u.revision,cursor}
    rescue=undefined
    closeSheet()
    room()
    firstChange=false
    changed()
    return
  }
  if(action==='close'||action==='back'){
    closeSheet()
    return home()
  }
}
function catalogue(){
  window.MaguaSpeech?.stop()
  ++session
  project=current=undefined
  if(!pending&&!writing)localPages?.release(db,null)
  screenRoot.className=phone?'shelf':''
  const [name,,object,,caption]=space[mode]
  const last=mode==='novel'&&db.resume&&db.records.find(b=>b.id===db.resume.book)
  const chapter=last&&last.units.find(u=>u.id===db.resume.unit&&u.revision===db.resume.revision&&Number.isInteger(db.resume.cursor)&&db.resume.cursor>=0&&db.resume.cursor<=(u.text===null?u.page.length:u.text.length))
  screenRoot.innerHTML=top(name)+'<i class="art hero '+mode+'"></i><h1>'+name+'</h1><p class="muted">'+caption+'</p><div class="row">'+button('new',icon('plus')+'新建'+object,'primary')+button('connect','模型与连接','flat')+button('transfer','导入和备份','flat')+cloudRow()+'</div>'+
    (companion&&!window.maguaPublicTest&&mode==='creative'?button('market:list',identity?'创作工具市场 · 许愿与试用':'创作工具市场 · 请先在首页登录'):'')+
    (chapter?listing('resumeBook','接着写 · '+last.title,chapter.name+' · 回到上次落笔处',0):'')+
    (db.records.length?db.records.map((r,i)=>phone&&chapter&&r===last?'':listing('open',r.title,r.units.find(u=>u.id===r.current).name+' · '+r.units.length+' 个'+space[mode][3],i)).join(''):
    '<div class="empty"><h2>还没有'+object+'</h2><p class="muted">可以先离线创作，不需要配置模型。</p></div>')
  if(phone){
    const heading=screenRoot.querySelector('h1')
    const description=screenRoot.querySelector('p.muted')
    const row=screenRoot.querySelector('.row')
    if(!appleUI)screenRoot.querySelector('.hero')?.remove()
    heading.remove()
    description.remove()
    row.querySelector('[data-do="connect"]').remove()
    row.querySelector('[data-do="transfer"]').className='flat'
    if(mode!=='roleplay')row.insertAdjacentHTML('beforeend',button('phone:shelfHelp',icon('roleplay')+'麻瓜','flat'))
    if(!db.records.length){
      const empty=screenRoot.querySelector('.empty')
      if(!appleUI){
        const heading=empty.querySelector('h2')
        heading.textContent=mode==='creative'?'创建第一个 Skill':mode==='fanfic'?'从一条新分支开始':'开始写第一本书'
        heading.insertAdjacentHTML('beforebegin','<i class="shelfMark '+mode+'">'+icon(mode)+'</i>')
        empty.querySelector('p').textContent='支持离线创作，随时接入模型。'
        if(mode==='creative')row.querySelector('[data-do="new"]').innerHTML=icon('plus')+'新建 Skill 项目'
      }
      empty.prepend(description)
      empty.append(row)
    }
  }
  status(); window.scrollTo(0,0)
}
function createForm(){
  const label=space[mode][2]
  sheet('新建'+label,field('title',label+'名称')+
    (mode==='fanfic'?field('source','粘贴原作片段，创建后只读','',true):
      mode==='roleplay'?field('source','人物设定与边界','',true):'')+button('create','开始','primary'))
}
// Only jump to a finding while the inspected revision is still open.
let inspection,storyReview
function checkStory(scan=false){
  const page=$('#page')
  if(mode!=='novel'||!page||!current||preedit===page||typeof window.MaguaStory!=='function')throw Error('请打开本章并完成输入')
  const person=scan?$('#storyPerson').value.trim():''
  const word=scan?$('#storyWord').value.trim():''
  const earlier=scan&&$('#storyEarlier').checked
  const result=window.MaguaStory({book:project,unit:current,cursor:mapCursor(page),person,word,earlier})
  storyReview={result,db,session}
  const scope=result.limited?'超长章只检查光标附近最多 8 万字，窗口不含章首时不推断人物知情。':'默认只读本章。'
  const hint=person?'只列出可能亲历、听说或本人言行的原句。未找到不代表不知道。':'根据原句提示可能的剧情变化、埋线与回收。相同词再次出现不能证明已经回收。'
  sheet('剧情与伏笔','<small>'+esc(current.name)+' · 本机检查，不发给模型。'+scope+'</small>'+
    '<label>人物姓名（选填）<input id="storyPerson" maxlength="24" autocomplete="off"></label>'+
    '<label>线索词（选填）<input id="storyWord" maxlength="48" autocomplete="off" placeholder="例如，铜钥匙"></label>'+
    '<label class="row"><input type="checkbox" id="storyEarlier">按线索词同时查前三章已加载的正文</label>'+
    button('scanStory','核对原句','primary')+'<small>'+hint+'每章最多列 24 条。'+
    (result.skipped?'有 '+result.skipped+' 章超出检查范围或未载入。':'')+'</small>'+
    (result.hits.map((h,i)=>listing('storySource',(h.here?'本章':h.title)+' · '+h.kind,h.quote,i)).join('')||
      '<p>没有找到符合条件的原句。可以换一个物件、地名或人物姓名。</p>')+
    button('partner','回到讨论','flat'))
  $('#storyPerson').value=person
  $('#storyWord').value=word
  $('#storyEarlier').checked=earlier
}
function locateStory(i){
  if(!storyReview||storyReview.db!==db||storyReview.session!==session||mode!=='novel')throw Error('请在原来的书中重新检查')
  const hit=storyReview.result.locate(project,current,i)
  if(!hit.here){
    const item=project.units[hit.chapter-1]
    const quote=item.text.slice(hit.start,hit.end)
    const detail=document.createElement('div')
    detail.className='block'
    const focus=document.createElement('mark')
    focus.textContent=quote
    detail.append(item.text.slice(Math.max(0,hit.start-56),hit.start),focus,item.text.slice(hit.end,hit.end+56))
    const row=modal.querySelector('[data-do="storySource"][data-index="'+i+'"]')
    modal.querySelector('#storyExcerpt')?.remove()
    detail.id='storyExcerpt'
    row.after(detail)
    detail.scrollIntoView({block:'nearest'})
    return
  }
  const page=$('#page')
  if(!page||preedit===page||page.value!==(segments.get(page)?.value??current.text))throw Error('编辑内容已改变，请重新检查')
  closeSheet()
  page.focus({preventScroll:true})
  selectWriting(page,hit.start,hit.end)
  revealPosition(page)
  rememberWritingPosition()
}
function inspectWriting(){
  const hits=[],seen=new Set()
  for(const line of current.text.matchAll(/[^\r\n]+/gu)){
    const text=line[0].trim()
    if(!text)continue
    let reason=''
    if(/待补|待定|TODO|\?\?\?/iu.test(text))reason='待补内容'
    else if(text.length>=8&&seen.has(text))reason='重复段落'
    seen.add(text)
    if(reason)hits.push({offset:line.index,length:line[0].length,reason,excerpt:text.slice(0,60)})
    if(hits.length>=20)break
  }
  inspection={id:current.id,revision:current.revision,book:project,unit:current,text:current.text,hits}
  sheet('本机检查','<p>'+esc(current.name)+' · '+hits.length+' 处可核对</p><small>检查待补标记和逐字重复的段落，最多列出 20 处。点一处回到原文，不联网，不改稿。</small>'+
    hits.map((h,i)=>listing('locateWriting',h.reason,h.excerpt,i)).join('')+
    (mode==='novel'&&window.MaguaStory?button('story','剧情与伏笔','flat'):'')+
    (mode==='creative'?button('trial','试跑当前指令','primary'):button('partner','和麻瓜讨论','primary')))
}
const toolbar=()=>'<div class="row foot">'+button('partner','和麻瓜讨论')+button('proposal',current.proposal?'查看候选':'写候选稿')+button('history','历史','flat')+'</div>'
const segments=new WeakMap()
function mapCursor(page){
  return segments.get(page)?.absolute(page.selectionStart)??page.selectionStart
}
function segmentLabel(page){
  const parts=segments.get(page)
  if(!parts)return
  const bar=$('#chapterParts')
  bar.hidden=parts.size<=1
  bar.querySelector('[data-do=previousPart]').disabled=parts.index===0
  bar.querySelector('[data-do=nextPart]').disabled=parts.index===parts.size-1
  bar.querySelector('[data-do=choosePart]').textContent='第 '+(parts.index+1)+' / '+parts.size+' 段  ▾'
}
function selectWriting(page,cursor,end=cursor,preferred){
  const parts=segments.get(page)
  if(!parts){page.setSelectionRange(cursor,end);return}
  const at=parts.locate(cursor,preferred,end)
  if(page.value!==parts.value)page.value=parts.value
  segmentLabel(page)
  page.setSelectionRange(at,parts.local(end))

}
const searches=new WeakMap()
function findChapter(action){
  const page=$('#page')
  if(!page||mode!=='novel'||preedit===page)return
  const query=searches.get(page)||''
  if(action==='findChapter'){
    sheet('查找本章','<label>输入要查找的原文<input autocomplete="off" id="chapterQuery" maxlength="512"></label>'+
      '<div class="row">'+button('findBack','上一处')+button('findForward','下一处','primary')+'</div>')
    const el=$('#chapterQuery')
    el.value=query
    el.onkeydown=e=>{
      if(e.key==='Enter'&&!e.isComposing&&e.keyCode!==229){e.preventDefault();void run('findForward')}
    }
    el.focus()
    el.select()
    return
  }
  const needle=$('#chapterQuery')?.value??query
  if(!needle)throw Error('请输入要查找的原文')
  const parts=segments.get(page)
  const end=parts?.absolute(page.selectionEnd)??page.selectionEnd
  const at=Book.findInChapter(current.text,needle,mapCursor(page),end,action==='findBack')
  if(at<0)throw Error('本章没有找到这段文字')
  searches.set(page,needle)
  if(modal.open)closeSheet()
  const bar=$('#findBar')
  bar.hidden=false
  bar.querySelector('button').textContent=needle
  page.focus({preventScroll:true})
  selectWriting(page,at,at+needle.length)
  revealPosition(page)
  rememberWritingPosition()
}
// Measure only the visible prefix. Setting selection alone need not scroll a
// WebView, especially when two hits have identical surrounding text.
function revealPosition(page){
  const before=page.cloneNode(false)
  before.removeAttribute('id')
  before.setAttribute('aria-hidden','true')
  Object.assign(before.style,{position:'absolute',visibility:'hidden',height:'0',minHeight:'0',width:page.offsetWidth+'px',overflow:'hidden'})
  before.value=page.value.slice(0,page.selectionStart)+'字'
  page.after(before)
  try{page.scrollTop=Math.max(0,before.scrollHeight-page.clientHeight/2)}
  finally{before.remove()}
}
function arrangeParts(page){
  const parts=Book.textPages(current.text,true)
  if(!parts)return
  const at=mapCursor(page)
  segments.set(page,parts)
  selectWriting(page,at)
  revealPosition(page)
}
function movePart(action){
  const page=$('#page'),parts=segments.get(page)
  if(!parts||preedit===page)return
  if(action==='choosePart'){
    return sheet('定位本章','<p>全文分 '+parts.size+' 段显示，仍按一章保存。全选只选中当前段。</p>'+
      button('findChapter','查找本章')+'<div class="row">'+button('firstPart','章首')+button('lastPart','到章末续写')+'</div>'+
      '<label>跳到第几段<input id="partNumber" inputmode="numeric" type="number" min="1" max="'+parts.size+'" value="'+(parts.index+1)+'"></label>'+button('toPart','跳转','primary'))
  }
  const index=action==='toPart'?Number($('#partNumber').value)-1:
    action==='firstPart'?0:action==='lastPart'?parts.size-1:parts.index+(action==='previousPart'?-1:1)
  if(!Number.isInteger(index)||index<0||index>=parts.size)throw Error('请输入 1 到 '+parts.size+' 之间的段数')
  if(modal.open)closeSheet()
  const tail=action==='lastPart'
  page.value=parts.select(index)
  segmentLabel(page)
  const at=tail?page.value.length:0
  page.setSelectionRange(at,at)
  if(tail)page.focus({preventScroll:true})
  page.scrollTop=tail?page.scrollHeight:0
  writingScroll=page.scrollTop
  followingTail=tail
  rememberWritingPosition()
}
function room(){
  window.MaguaSpeech?.stop()
  ++session
  firstChange=true
  current=project.units.find(u=>u.id===project.current)
  if(!current.sync?.blocked)queueSync()
  const u=current,kind=space[mode][3],role=mode==='roleplay'
  screenRoot.className=phone&&!role?'writing':''
  const messages = u.messages.map(([who,text],i)=>'<div class="bubble '+(who==='我'?'mine':'')+'"><small>'+esc(who)+'</small>'+esc(text)+(role?button('fork','从这里分线','flat',i):'')+'</div>').join('')
  const tabs='<div class="row">'+button('units',esc(u.name)+' · '+kind,'fill')+button('add',icon('plus')+'新'+kind,'flat')+'</div>'
  let content=''
  const segmentsForUnit=phone&&mode==='novel'?Book.textPages(u.text,true):null
  if(role){
    content='<details><summary>人物设定</summary>'+esc(project.source||'自由对话')+'</details>'+
    button('memory','关系记忆','flat')+(messages||'<p class="muted">写下第一句，也可以代角色说话。</p>')+
    field('input','还未发送',u.input,true)+'<div class="row">'+button('say','我说','primary')+button('act','角色说')+button('reply','请角色回应')+'</div>'
  } else if(!phone){
    content=(mode==='fanfic'?'<details open><summary>原作 · 只读</summary>'+esc(project.source)+'</details>':'')+
      '<textarea aria-label="'+(mode==='creative'?'文件内容':'正文')+'" class="page" id="page">'+esc(u.text)+'</textarea>'+
      '<div class="row"><small class="fill" id="count"></small>'+(window.MaguaSpeech&&(window.MaguaSpeech.android||window.speechSynthesis)?button('listen','朗读','flat'):'')+
        (window.MaguaSpeech&&'processLocally' in ((window.SpeechRecognition||window.webkitSpeechRecognition)?.prototype||{})?button('dictate','听写','flat'):'')+
        button('rename','改名','flat')+
      (mode==='creative'?button('trial','试跑指令'):button('export','导出','flat'))+'</div>'+toolbar()
  }
  if(phone&&!role){
    const voice=(window.MaguaSpeech?.android||window.speechSynthesis)?button('listen','朗读','flat'):''
    const dictate=window.MaguaSpeech&&'processLocally' in ((window.SpeechRecognition||window.webkitSpeechRecognition)?.prototype||{})?button('dictate','听写','flat'):''
    const tool=(action,title,glyph)=>'<button type="button" class="flat writeTool" data-do="'+action+'" aria-label="'+title+'" title="'+title+'">'+icon(glyph)+'</button>'
    content=(mode==='fanfic'?'<details class="source"><summary>原作 · 只读</summary>'+esc(project.source)+'</details>':'')+
      (mode==='novel'&&localPages?.legacyDraft?.(u)?
        (localPages.legacyDraft(u).damaged?'<small role="alert">草稿读取失败，已保留原文件。当前显示已保存的正文。</small>':
          button('rescue','发现本章未写入的草稿 · 查看','flat')):'')+
      (mode==='novel'?'<div id="findBar" class="row" hidden>'+button('findChapter','','flat fill')+button('findBack','上一处','flat')+button('findForward','下一处','flat')+button('endFind','完成','flat')+'</div>'+
        '<div id="chapterParts" class="row" hidden>'+button('previousPart','上一段','flat')+button('choosePart','','flat fill')+button('nextPart','下一段','flat')+'</div>':'')+
      '<textarea aria-label="'+(mode==='creative'?'文件内容':'正文')+'" placeholder="从这里开始写…" class="page" id="page"></textarea>'+
      (appleUI?
        '<div class="row metrics"><small id="count"></small><small class="fill" id="status"></small>'+voice+dictate+button('phone:more','更多','flat')+'</div>'+
        '<div class="row foot">'+button('partner',icon('roleplay')+'对话记录','flat')+button('proposal',current.proposal?'查看候选':'写候选稿','flat')+
        (mode==='creative'?button('trial','试跑指令'):button('phone:tools',icon('phone')+'手机助手','flat'))+'</div>':
        '<div class="row metrics"><small id="count"></small><small class="fill" id="status"></small>'+voice+dictate+
        (current.proposal?button('proposal','看候选','flat reviewDraft'):tool('proposal','写候选稿','pen'))+
        (mode==='creative'?tool('trial','试跑指令','creative'):tool('phone:tools','手机助手','phone'))+
        tool('phone:more','更多'+space[mode][3]+'工具','more')+'</div>')+agent.bar(u.input,true)
  }
  screenRoot.innerHTML=top(project.title,'返回')+'<div class="stack">'+tabs+content+cloudRow()+'</div>'
  if(phone&&!role){
    const nav=screenRoot.querySelector('nav')
    nav.lastElementChild.insertAdjacentHTML('beforebegin',button('phone:more',space[mode][3]+'工具','flat compactTools'))
    const page=$('#page')
    if(segmentsForUnit){segments.set(page,segmentsForUnit);segmentLabel(page)}
    page.value=segmentsForUnit?.value??u.text
    page.setSelectionRange(0,0)
    // iPhone injects its one-field reading adapter at the mark below.
    // Segmented text uses source offsets and must never receive local offsets.
    if(!segmentsForUnit){
      const mark=db.phonePosition
    const shelf=db, editor=$('#page')
    window.maguaIPhone?.trackReading(editor,mark,u.id,()=>u.revision,position=>{
      if(shelf!==db || current!==u || !editor.isConnected || editor.value!==u.text ||
         u.revision!==position.revision || fault)return
      db.phonePosition=position
      pending++
      void persist()
    })
      if(validPosition(mark,u)){
        selectWriting(page,mark.cursor)
        if(!window.maguaIPhone?.trackReading&&Number.isFinite(mark.scroll)&&mark.scroll>=0)page.scrollTop=mark.scroll
      }
    }else if(validPosition(db.phonePosition,u)){
      restorePosition(page,db.phonePosition)
    }
    if(mode==='novel'){
      let timer
      const checkpoint=()=>{
        clearTimeout(timer)
        if(page.isConnected&&preedit!==page&&(segments.has(page)||!appleUI))rememberWritingPosition()
      }
      for(const name of ['scroll','keyup','pointerup','selectionchange','select']){
        page.addEventListener(name,()=>{
          if(preedit===page||page.selectionStart!==page.selectionEnd)return
          if(segments.has(page)||!appleUI&&(name==='keyup'||name==='pointerup'||document.activeElement===page)){
            clearTimeout(timer)
            timer=setTimeout(checkpoint,500)
          }
        })
      }
      page.addEventListener('maguaReadingCheckpoint',checkpoint)
    }
    if(page&&!appleUI){
      writingScroll=page.scrollTop
      followingTail=page.scrollHeight-page.clientHeight-writingScroll<=2
      page.addEventListener('scroll',()=>{
        if(!page.isConnected)return
        writingScroll=page.scrollTop
        followingTail=page.scrollHeight-page.clientHeight-writingScroll<=2
      },{passive:true})
    }
  }
  status()
  window.scrollTo(0,role?document.body.scrollHeight:0)
}
function proposal(){
  const p=current.proposal
  const valid=p && Book.eligible(mode,project,current)
  const stale=p&&(p.external||(!valid&&p.text?.trim()))
  sheet('候选与原文','<small>当前内容 · 第 '+current.revision+' 版</small><div class="block">'+esc(current.text)+'</div>'+
    (stale?'<small>无法核实当前版本，以下候选只供对照</small><div class="block">'+esc(p.text)+'</div>':
    field('draft','候选全文',p?.text||'',true))+
    '<div class="row">'+(!stale?button('keep','存为候选')+button('accept','替换原文','primary')+button('append','接到末尾'):'')+
    (p?button('discard','放弃候选','flat'):'')+'</div>')
}
function connection(){
  if(phone){
    const saved=device.saved
    return sheet('模型与密钥','<h3>DeepSeek · deepseek-flash</h3><p>发送对话会使用你的模型额度。写作时可先检查发出的资料，手机工具在本机识别。</p>'+
     '<label>API Key<input id="key" type="password" maxlength="256" autocomplete="off" placeholder="'+(saved?'已保存，留空可沿用':'输入你的模型密钥')+'"></label>'+
     (device.supported?'<label class="vaultToggle"><input id="autoChat" type="checkbox" '+(device.limit||!saved?'checked':'')+'>角色收到消息后自动接话</label><small>仅存于此设备的当前账号，供普通对话、写作及角色使用。每次进入角色空间每段聊天最多 '+(device.limit||20)+' 次。主动来信另选。</small>'+button('rememberKey','加密保存到本机','primary'):'')+
     button('setKey','只在本次使用',device.supported?'flat':'primary')+((key||saved)?button('forget','清除本机密钥并关闭接话','flat'):''))
  }
  sheet('模型与连接','<small>DeepSeek · deepseek-flash</small><p>密钥仅在当前空间本次停留期间使用，回到首页即清除。确认后由本机直连服务商，可能产生费用。手写和试跑指令无需联网。</p>'+
    '<label>API Key<input id="key" type="password" autocomplete="off" placeholder="粘贴 DeepSeek 密钥"></label>'+
    button('setKey','本次使用','primary')+(key?button('forget','清除密钥'):''))
}
function chat(){
  storyReview=undefined
  inspection=undefined
  const story=mode==='novel'&&window.MaguaStory?button('story','剧情与伏笔','flat'):''
  if(phone){
    const lines=current.messages.map(([who,text])=>who==='我'||who==='Magua'||who==='麻瓜'?agent.say(who,text):
      '<div class="block"><small>'+esc(who)+'</small><div>'+esc(text)+'</div></div>').join('')
    sheet(mode==='fanfic'?'讨论这条分支':'和麻瓜讨论','<small class="talkHint">'+esc(project.title)+' · '+esc(current.name)+'</small>'+
      '<div class="talkLog">'+(lines||'<div class="talkBlank"><b>想怎么往下写？</b><p>可以讨论剧情，也可以试写一段。候选稿需你确认后才会写进正文。</p></div>')+'</div>'+
      '<div class="talkActions">'+story+button('note','记下想法','flat')+button('phone:discuss','手机助手','flat')+button('suggest','试写候选','flat')+'</div>'+
      '<div class="agentBar"><textarea rows="1" id="input" enterkeyhint="enter" aria-label="输入讨论内容" placeholder="问问麻瓜…">'+esc(current.input)+'</textarea><button data-do="ask" class="primary talkSend" aria-label="发送">'+icon('arrow')+'</button></div>')
    modal.classList.add('talkPage','bookDiscussion')
    $('.talkLog').scrollTop=$('.talkLog').scrollHeight
    return
  }
  sheet('和麻瓜讨论',current.messages.map(([who,text])=>'<div class="bubble"><small>'+esc(who)+'</small>'+esc(text)+'</div>').join('')+
    story+field('input','想问什么？',current.input,true)+(phone?button('phone:discuss',icon('phone')+'用手机助手预览操作','flat'):'')+'<div class="row">'+button('note','记下想法')+button('ask','讨论')+button('suggest','试写候选','primary')+'</div>')
  modal.scrollTop=modal.scrollHeight
}
let review,incoming
function preview(kind){
  if(!key&&device?.key)key=device.key
  if(!key)return connection()
  if(kind==='suggest' && current.proposal) throw Error('请先处理现有候选')
  const q=current.input.trim()
  if(!q && kind!=='reply') throw Error('请先写下你的要求')
  const action=kind==='reply'?'以角色身份接话，只写角色的回复。':kind==='suggest'?'按作者要求写候选，只写可供采用的文本。':'讨论作者的问题，不改正文。'
  const text=[action,project.title,current.name,project.source,current.text,current.notes,
    ...current.messages.slice(-6).map(([name,t])=>name+'：'+t),q].filter(Boolean).join('\n\n')
  if(text.length>24000)throw Error('上下文过长，请先缩短本段材料')
  review={kind,text,q,base:Book.baseline(mode,project,current),session}
  sheet('发送前确认','<small>下列内容将发送给 DeepSeek · deepseek-flash，服务商可能计费。只请求一次。</small><div class="block">'+esc(text)+'</div>'+button('send','确认发送','primary'))
}
async function send(){
  const r=review
  if(!r || r.session!==session)throw Error('已离开原位置，请重新确认')
  review=null
  const u=current
  sheet('正在等待回复','<small>离开后将忽略本次回复，已发送的请求可能计费。</small>')
  const response=await call('model',{text:r.text,key})
  const answer=agent&&r.kind==='ask'?agent.visibleAnswer(response):response
  if(session!==r.session || !modal.open || !answer?.trim())return
  if(r.kind==='suggest')u.proposal={...r.base,text:answer}
  if(r.q)u.messages.push(['我',r.q])
  u.messages.push([r.kind==='reply'?project.title:'Magua',answer])
  u.input=''
  changed()
  closeSheet()
  if(r.kind==='suggest')proposal()
  else if(r.kind==='reply')room()
  else chat()
}
async function dispatch(action,i){
  if(rescue)return handleRescue(action)
  if(action==='copyPending'){
    if(mode!=='novel'||!pending||!fault||typeof current?.text!=='string'||!$('#page'))return
    const parts=Book.textPages(current.text,true)
    if(parts)parts.locate(Math.min(current.text.length,db.resume?.cursor??0))
    // Keep the text local. The author decides where to paste each section.
    sheet('分段复制','<small>本章尚未保存。请先复制到安全的位置，再返回重试。复制时换行按系统格式处理。</small>'+
      '<strong id="copyIndex"></strong><textarea readonly id="pendingSection" aria-label="待复制正文" rows="8"></textarea>'+
      '<div class="row">'+button('previousCopy','上一段')+button('selectCopy','选中本段','primary')+button('nextCopy','下一段')+'</div>')
    const area=$('#pendingSection'),back=modal.querySelector('[data-do=previousCopy]'),forward=modal.querySelector('[data-do=nextCopy]')
    function show(n){
      area.value=parts?parts.select(n):current.text
      area.scrollTop=0
      const size=parts?.size??1
      $('#copyIndex').textContent='第 '+(n+1)+' 段，共 '+size+' 段'
      back.disabled=n===0
      forward.disabled=n+1>=size
    }
    show(parts?.index??0)
    // Local actions must not enter the normal dispatcher or flush a full disk.
    for(const [button,step] of [[back,-1],[forward,1],[modal.querySelector('[data-do=selectCopy]'),0]]){
      button.onclick=e=>{
        e.stopPropagation()
        if(step)show(parts.index+step)
        else{area.focus();area.select()}
      }
    }
    return
  }
  if(action==='exportPending'){
    if(mode!=='novel'||!pending||!fault||typeof current?.text!=='string'||!$('#page'))return
    const unit=current,text=unit.text
    try{
      // The device may have space on a different volume. Never require
      // another successful shelf write before an emergency export.
      await call('export',{name:'Magua-unsaved-'+unit.id+'.txt',text})
    }catch{
      if(pending&&current===unit)error(fault)
    }
    return
  }
  if(agent&&action?.startsWith('agent:')){
    const job=action.slice(6)
    if(job==='ask'){
      if(!current?.input?.trim())return chat()
      if(phone.recognizes(current.input)){phone.tools(current.input,'partner');return phone.handle('parse')}
      return preview('ask')
    }
    await journal.current().ready
    if(!modal.open)agent.enterFromHome($('#homePrompt')?.value||'')
    await loadModel()
    return agent.act(job,i)
  }
  error('')
  if(action?.startsWith('cloud:'))return cloud(action.slice(6),i)
  if(action?.startsWith('market:'))return wishes(action.slice(7),i)
  if(phone&&action?.startsWith('phone:'))return handsetAction(action.slice(6))
  if(action==='close'&&phone?.parent()){
    const parent=phone.parent()
    if(parent==='partner')return chat()
    if(parent==='tools')return phone.returnToTools()
    return handsetAction(parent)
  }
  if(action==='close'&&agent?.back())return
  switch(action){
    case 'findChapter':case 'findBack':case 'findForward':return findChapter(action)
    case 'endFind':$('#findBar').hidden=true;return
    case 'rescue':case 'useRescue':{
      const draft=localPages?.legacyDraft?.(current)
      if(!draft||draft.damaged||mode!=='novel')throw Error('章节已变化，请重新打开')
      if(action==='rescue'){
        const around=draft.text.slice(Math.max(0,draft.cursor-140),draft.cursor+100)
        sheet('上次未写入的草稿','<p>以下是光标附近的文字。载入后请先核对，超限时仅保留本机草稿。</p><div class="block">'+esc(around)+'</div>'+button('useRescue','载入草稿','primary'))
        return
      }
      closeSheet()
      Book.change(current,draft.text,true)
      db.resume={book:project.id,unit:current.id,revision:current.revision,cursor:draft.cursor}
      db.phonePosition={...db.resume,scroll:0}
      room()
      firstChange=false
      selectWriting($('#page'),draft.cursor)
      revealPosition($('#page'))
      changed()
      return
    }
    case 'choosePart':case 'firstPart':case 'lastPart':case 'nextPart':case 'previousPart':case 'toPart':return movePart(action)
    case 'story':return checkStory()
    case 'scanStory':return checkStory(true)
    case 'storySource':return locateStory(i)
    case 'locateWriting':{
      const hit=inspection?.hits[i]
      if(!hit||inspection.book!==project||inspection.unit!==current||inspection.id!==current.id||
        current.revision!==inspection.revision||inspection.text!==current.text)throw Error('内容有变化，请重新检查')
      closeSheet()
      const el=$('#page')
      el.focus()
      selectWriting(el,hit.offset,hit.offset+hit.length)
      revealPosition(el)
      rememberWritingPosition()
      return
    }
    case 'close': closeSheet();return
    case 'recentNovel':
      if(!identity||mode)return
      await enter(0);if(!rescue)return library();return
    case 'recentChat':
      if(!identity||mode)return
      await enter(2);return friends?.inboxSync()
    case 'enter':
      if(!mode&&nativeWriting&&scopes.includes(modes[i])){
        const account=nativeSession||await nativeReady
        if(['locked','reauth'].includes(account?.status().phase))return nativePanel('devices')
      }
      await enter(i);return
    case 'back':
      if(modal.open){closeSheet();return}
      await flush()
      if(project){
        catalogue()
        if(nativeShelf)nativeIdle()
      }else home()
      return
    case 'listen':{
      const page=$('#page')
      return window.MaguaSpeech.read(page.value.slice(page.selectionStart,page.selectionEnd)||current.text,$('[data-do="listen"]'),error,call)
    }
    case 'dictate':return window.MaguaSpeech.dictation($('#page'),error)
    case 'new': return createForm()
    case 'create':{
      const title=$('#title').value.trim(),source=$('#source')?.value||''
      if(!title || (mode==='fanfic'&&!source.trim()))throw Error('请补全名称和原作内容')
      project=Book.record(mode,title,source)
      db.records.unshift(project)
      if(phone&&mode==='novel')db.resume={book:project.id,unit:project.current,revision:1,cursor:0}
      dirty();break
    }
    case 'resumeBook':{
      const mark=db.resume
      const book=mode==='novel'&&mark&&db.records.find(b=>b.id===mark.book)
      const row=book&&book.units.find(u=>u.id===mark.unit)
      const u=row&&await selectPage(book,row)
      if(!u||db.resume!==mark||!validPosition(mark,u))throw Error('章节已更新，请从目录打开')
      project=book
      if(book.current!==u.id){book.current=u.id;dirty()}
      room()
      const page=$('#page')
      page.focus({preventScroll:true})
      // room() already restored a valid device reading position. Avoid
      // laying out the same long segment and measuring its prefix twice.
      if(!validPosition(db.phonePosition,u))restorePosition(page,mark)
      else if(!segments.has(page)&&!appleUI)selectWriting(page,mark.cursor)
      return
    }
    case 'open':{
      const book=db.records[i]
      await selectPage(book,book.units.find(u=>u.id===book.current))
      project=book;break
    }
    case 'units':
      sheet(space[mode][3]+'目录',project.units.map((u,j)=>listing('switch',u.name,
        mode==='roleplay'?u.messages.length+' 条消息':u.text===null?'第 '+u.revision+' 版':u.text.slice(0,50)||'空白',j)).join(''));return
    case 'switch':{
      await flush()
      const chosen=await selectPage(project,project.units[i])
      project.current=chosen.id
      if(phone&&!appleUI&&mode==='novel'){
        const prior=db.phonePosition
        db.resume={book:project.id,unit:chosen.id,revision:chosen.revision,cursor:validPosition(prior,chosen)?prior.cursor:0}
      }
      dirty()
      break
    }
    case 'add':case 'rename':
      sheet((action==='add'?'新建':'重命名')+space[mode][3],field('title','名称',action==='rename'?current.name:'')+
        button(action==='add'?'addUnit':'renameUnit','确定','primary'));return
    case 'renameUnit':case 'addUnit':{
      const name=$('#title').value.trim()
      if(!name||project.units.some(u=>u.name===name && (action==='addUnit'||u!==current)))throw Error('请输入不同的名称')
      if(action==='renameUnit')current.name=name
      else{
        const u=Book.unit(name,mode==='fanfic'?current.text:'')
        project.units.push(u);project.current=u.id
      }
      if(action==='renameUnit')changed()
      else dirty()
      break
    }
    case 'proposal':return proposal()
    case 'accept':case 'append':case 'keep':{
      const text=$('#draft').value
      if(!text.trim())throw Error('候选内容为空')
      if(!current.proposal)current.proposal={...Book.baseline(mode,project,current),text}
      else current.proposal.text=text
      if(action!=='keep'){Book.accept(mode,project,current,action==='append');changed()}
      else dirty()
      break
    }
    case 'discard':sheet('放弃这份候选？','<p>当前内容保持不变。</p>'+button('confirmDiscard','放弃候选'));return
    case 'confirmDiscard':current.proposal=null;dirty();break
    case 'history':
      sheet('最近十次修改',current.history.map((item,j)=>{
        const text=Book.revisionText(item)
        if(text===undefined)return '<div class="block">暂不能读取，已保留原记录</div>'
        const preview=phone&&text.length>4096?text.slice(0,140)+' … '+text.slice(-140):text||'空白'
        return '<div class="block">'+esc(preview)+'</div>'+button('restore','恢复此版','',j)
      }).join('')||'<p>尚无历史版本</p>');return
    case 'restore':{
      const text=Book.revisionText(current.history[i])
      if(text===undefined)throw Error('此历史版本格式无法读取，原稿已保留')
      Book.change(current,text,true);changed();break
    }
    case 'transfer':{
      const allow=mode!=='roleplay'
      sheet('导入和备份','<small>本区最多保存 '+((Book.shelfLimit?.(mode)??8*1024*1024)/1048576)+' MiB。'+(localPages?'单章连同历史和草稿最多 40 MiB。':'')+'快照包含对话、历史和未发送文字。'+(db.friends?'旧分线快照不含好友、群聊和好友原著。':'')+'明文文件请妥善保管。</small>'+
        button('read',allow?'导入 TXT、Markdown 或本区快照':'导入本区快照')+
        (db.records.length?button('backup','导出本区快照'):''))
      return
    }
    case 'read':{
      await flush()
      const raw=await call('pick')
      if(!raw)return
      const file=JSON.parse(raw)
      incoming=Book.previewImport(mode,file,db)
      const first=incoming[0]
      const snippet=(first.source||first.units[0].text||first.title).slice(0,300)
      sheet('导入预览','<small>'+esc(file.name)+' · '+space[mode][0]+'</small>'+
        '<div class="block">'+esc(snippet)+'</div><p>新建 '+incoming.length+' 个'+space[mode][2]+'，保留现有内容。快照中的候选仅供对照。</p>'+
        button('import','确认导入','primary'))
      return
    }
    case 'import':{
      if(!incoming?.length)throw Error('请重新选择文件')
      db.records=[...incoming,...db.records]
      incoming=null
      dirty()
      closeSheet()
      catalogue()
      return
    }
    case 'backup':
      await flush()
      await call('export',{name:'Magua-'+mode+'-'+db.generation+'.json',text:JSON.stringify({...(localPages?await localPages.snapshot(db):db),friends:undefined})})
      return
    case 'export':
      await flush()
      await call('export',{text:current.text,name:(project.title+'-'+current.name).replace(/[^a-zA-Z0-9_\u3400-\u9fff-]/g,'_').slice(0,56)+'.md'})
      return
    case 'trial':
      if(current.aliasCheck===true)return sheet('本机称呼核对','<small>逐字匹配，最多列出前五行。不会改写样本或调用模型。</small>'+
        aliasField()+field('example','仅本次使用的样本','',true)+button('names','核对称呼','primary')+'<div class="block" id="result"></div>')
      sheet('本地试跑','<small>只展开 {{样本}}，不执行脚本，不联网。</small>'+field('sample','样本文字',current.notes,true)+button('render','查看展开结果')+'<div class="block" id="result"></div>');return
    case 'names':
      $('#result').textContent=Book.aliasReport($('#aliasTerms').value,$('#example').value)
      $('#result').scrollIntoView({block:'center'});return
    case 'render':
      if(!current.text.trim())throw Error('请先编写指令')
      $('#result').textContent=current.text.includes('{{样本}}')?current.text.split('{{样本}}').join(current.notes):current.text+'\n\n'+current.notes
      $('#sample')?.blur()
      $('#result').scrollIntoView({block:'center'})
      return
    case 'memory':sheet('本场关系记忆',field('memory','仅本场使用',current.notes,true)+button('close','完成','primary'));return
    case 'fork':{
      const u=Book.unit(current.name+' · 分线 '+project.units.length)
      u.messages=current.messages.slice(0,i+1)
      project.units.push(u);project.current=u.id;dirty();break
    }
    case 'say':case 'act':case 'note':
      if(!current.input.trim()) throw Error('先写下一句话')
      current.messages.push([action==='act'?project.title:'我',current.input])
      current.input='';changed()
      if(action==='note')return chat()
      break
    case 'connect':return connection()
    case 'rememberKey':{
      const next=$('#key').value.trim()||device.key
      if(!next)throw Error('请先填写密钥')
      await device.remember(next,$('#autoChat').checked?device.limit||20:0)
      key=device.key
      if(agent.configured())return
      if(phone.parent()==='settings')return phonePreferences()
      if(current)return chat()
      closeSheet();return
    }
    case 'setKey':
      key=$('#key').value.trim()
      if(!key||key==='@magua:on-device')throw Error('请输入密钥')
      if(agent?.configured())return
      if(phone?.parent()==='settings')return phonePreferences()
      closeSheet();return
    case 'forget':
      if(device?.supported)await device.forget()
      key=''
      if(phone?.parent()==='settings')return phonePreferences()
      closeSheet();return
    case 'partner':return chat()
    case 'ask':
      if(phone?.recognizes($('#input').value))return handsetAction('discuss')
      return preview(action)
    case 'suggest':case 'reply':return preview(action)
    case 'send':return send()
    default:return
  }
  closeSheet()
  room()
}
// Avoid forcing layout in an IME input callback. Follow an insertion at the very
// end only. Editing the middle of a chapter must not snap to its final line.
let writingScroll=0,tailFrame,followingTail=false
function followEnd(page){
  cancelAnimationFrame(tailFrame)
  tailFrame=requestAnimationFrame(()=>{
    if(page.isConnected&&page!==preedit&&page===document.activeElement&&
       page.selectionStart===page.value.length&&page.selectionEnd===page.selectionStart){
      const bottom=page.scrollHeight-page.clientHeight
      if(bottom-page.scrollTop>1)page.scrollTop=bottom
      followingTail=true
    }
  })
}
if(phone&&!appleUI)window.addEventListener('resize',()=>{
  const page=$('#page')
  // Closing the keyboard while rereading above an end caret must not jump
  // back down. Typing at that caret explicitly resumes following.
  if(page&&followingTail&&page===document.activeElement)followEnd(page)
})
// A caret move without a keystroke should survive leaving the editor.
function validPosition(mark,u){
  return mark?.unit===u.id&&mark.revision===u.revision&&Number.isInteger(mark.cursor)&&mark.cursor>=0&&mark.cursor<=u.text.length
}
function restorePosition(page,mark){
  selectWriting(page,mark.cursor,mark.cursor,mark.segment)
  if(mark.segment===segments.get(page)?.start&&Number.isFinite(mark.scroll)&&mark.scroll>=0)page.scrollTop=mark.scroll
  else revealPosition(page)
}
function rememberWritingPosition(){
  // The iPhone adapter owns its local scroll ratio, independently of the shared writing cursor.
  const page=$('#page')
  if(!page||preedit===page||window.maguaIPhone?.trackReading&&!segments.has(page))return
  if(!phone||(!window.MaguaNative&&!appleUI)||!current||!project||!page||mode!=='novel'||page.value!==(segments.get(page)?.value??current.text))return
  const cursor=mapCursor(page),scroll=page.scrollTop,segment=segments.get(page)?.start
  const mark=db.phonePosition
  if(mark?.unit===current.id&&mark.revision===current.revision&&mark.cursor===cursor&&mark.scroll===scroll&&mark.segment===segment)return
  db.phonePosition={unit:current.id,revision:current.revision,cursor,scroll,...(segment!=null?{segment}:{})}
  const moved=!appleUI&&(db.resume?.book!==project.id||db.resume.unit!==current.id||
    db.resume.revision!==current.revision||db.resume.cursor!==cursor)
  if(appleUI&&segment!=null&&legacyReadBase.get(db)===db.generation&&
     !pending&&!writing&&!fault&&!rescue&&db.generation>0){
    const text=JSON.stringify({generation:db.generation,book:project.id,position:db.phonePosition})
    void call('pageReadingPut',{text}).catch(()=>{})
    return
  }
  if(!appleUI)db.resume={book:project.id,unit:current.id,revision:current.revision,cursor}
  if(moved&&accountAPI&&identity)soon(Math.max(500,pageDelay()))
  pending++
  if(saveTimer===undefined)void persist()
}
document.addEventListener('focusout',e=>{if(e.target.id==='page')rememberWritingPosition()})
function pauseWriting(){
  rememberWritingPosition()
  if(pending&&mode==='novel'){
    if(!nativeShelf&&saveTimer!==undefined){clearTimeout(sideTimer);protectInput()}
    void persist()
  }
}
function pauseLocalWriting(){
  if(!nativeShelf)pauseWriting()
}
window.addEventListener('maguaForeground',e=>{if(e.detail===false)pauseLocalWriting()})
window.addEventListener('pagehide',pauseLocalWriting)
document.addEventListener('visibilitychange',()=>{if(document.hidden)pauseLocalWriting()})
document.addEventListener('input',e=>{
  const {id,value}=e.target
  if(['bookQuestion','agentDraft','homePrompt','input'].includes(id)&&phone){
    const node=e.target
    if(node.closest('.agentBar'))agent.fit(node)
    if(id==='homePrompt'){journal.setDraft('home',value);return}
    if(id==='agentDraft'){agent.input(value);return}
  }
  if(!current)return
  if(id==='draft'){
    if(current.proposal?.external)return
    if(!current.proposal)current.proposal={...Book.baseline(mode,project,current),text:value}
    else current.proposal.text=value
  }else if(id==='page'){
    if(phone&&mode==='novel'&&(preedit===e.target||e.isComposing))return
    finishingIME.delete(e.target)
    let parts=segments.get(e.target)
    const previous=current.text
    // Some keyboards emit another input after compositionend with no change.
    if(phone&&mode==='novel'&&value===(parts?.value??previous))return
    if(firstChange)screenRoot.querySelector('[data-do="rescue"]')?.remove()
    Book.change(current,parts?parts.edit(value):value,firstChange)
    if(mode==='novel')localPages?.edited?.(current,previous,parts)
    if(phone&&mode==='novel'&&!e.isComposing&&preedit!==e.target&&
       (parts?value.length>18432:value.length>131072||e.inputType==='insertFromPaste'&&value.length>8192)){
      arrangeParts(e.target)
      parts=segments.get(e.target)
    }
    const cursor=mapCursor(e.target)
    if(mode==='novel')db.resume={book:project.id,unit:current.id,revision:current.revision,cursor}
    if(phone&&!appleUI){
      if(mode==='novel'&&identity){
        if(writingPage!==e.target||!snapshotDue)snapshotDue=Date.now()+12000
        writingPage=e.target
        quietUntil=Date.now()+1400
      }
      if(preedit!==e.target&&!e.isComposing)followEnd(e.target)
    }
    if(phone)db.phonePosition={unit:current.id,revision:current.revision,cursor,...(parts?{segment:parts.start}:{}),scroll:appleUI?e.target.scrollTop:writingScroll}
    firstChange=false
  }else if(id==='sample'||id==='memory')current.notes=value
  else if(id==='input'||id==='bookQuestion'){
    current.input=value
    const inline=$('#bookQuestion')
    if(inline&&inline!==e.target)inline.value=value
  }
  else return
  if(id==='page'||id==='memory')changed(id==='page'&&mode==='novel'&&(!!segments.get(e.target)||current.text.length>=131072))
  else dirty()
})
async function run(action,i){
  if(working){
    if(action==='agent:stop')return agent?.act('stop')
    if(action==='close'&&!$('#sheet [data-do^="phone:run-"]')&&modal.open&&!$('#sheet [data-do="read"]')){session++;closeSheet()}
    return
  }
  working=true
  try{await dispatch(action,i)}catch(e){error(e.message)}
  finally{working=false;guide?.update()}
}
// Some keyboards blur the editor before delivering the final
// compositionend. Keep no candidate text and never infer a missing key.
const finishingIME=new WeakMap()
let composing=false
for(const type of ['compositionstart','compositionend','focusout']){
  document.addEventListener(type,e=>{
    if(phone&&e.target.id==='page'){
      if(type==='compositionstart'){
        finishingIME.delete(e.target)
        preedit=e.target
        if(mode==='novel')status()
        cancelAnimationFrame(tailFrame)
      }else{
        const prior=finishingIME.get(e.target)
        const late=type==='compositionend'&&prior?.session===session&&prior.id===current?.id&&
          prior.revision===current?.revision&&typeof e.data==='string'&&e.data.length>0
        if(type==='compositionend')finishingIME.delete(e.target)
        if(preedit===e.target||late){
          if(type==='focusout'&&mode==='novel'&&current)
            finishingIME.set(e.target,{session,id:current.id,revision:current.revision})
          preedit=undefined
          if(mode==='novel')status()
          // Some WebViews only deliver the final value on compositionend.
          if(type==='compositionend'&&mode==='novel'&&current&&e.target.isConnected&&
            e.target.value!==(segments.get(e.target)?.value??current.text.replace(/\r\n?/g,'\n'))){
            e.target.dispatchEvent(new Event('input',{bubbles:true}))
          }
        }
        if(type==='compositionend'){
          if(!appleUI)followEnd(e.target)
          if(mode==='novel'&&e.target.value.length>(segments.has(e.target)?18432:131072)){
            const field=e.target
            setTimeout(()=>{if(field.isConnected&&preedit!==field){arrangeParts(field);rememberWritingPosition()}},0)
          }
          if(writingPage===e.target)soon(pageDelay()||800)
        }
        if(type==='focusout'&&writingPage===e.target){
          writingPage=undefined
          soon()
        }
      }
      return
    }
    if(!e.target.closest('.agentBar textarea'))return
    composing=type==='compositionstart'
    if(!appleUI){
      e.target.toggleAttribute('data-composing',composing)
      const send=e.target.closest('.agentBar').querySelector('[data-do="agent:send"],[data-do="agent:ask"]')
      if(send)send.disabled=composing||send.dataset.do==='agent:send'&&!e.target.value.trim()
    }
  })
}
document.addEventListener('mousedown',e=>{
  if(e.target.closest('.agentBar button.primary')&&document.activeElement?.closest('.agentBar'))e.preventDefault()
})
document.addEventListener('click',e=>{
  const b=e.target.closest('button[data-do]')
  if(!b)return
  if(composing&&b.closest('.agentBar'))return
  void run(b.dataset.do,Number(b.dataset.index))
})
modal.addEventListener('click',e=>{
  if(e.target===modal&&modal.querySelector('.actionList')&&e.clientY<modal.getBoundingClientRect().top)void run('close')
})
modal.addEventListener('cancel',e=>{e.preventDefault();void run('close')})
$('#error').onclick=async event=>{
  if(event.target.closest('[data-do="exportPending"],[data-do="copyPending"]'))return
  error('')
  if(pending)await persist()
}
window.maguaBack=()=>{
  if(guide?.back())return true
  if(friends){friends.back();return true}
  if(agent?.collapse())return true
  if(modal.open)void run('close')
  else if(mode)void run('back')
  else return false
  return true
}
// An Android selection may propose local steps. Never replace a sheet, touch the editor or send a model request.
if(phone)window.maguaSelection=text=>{
  if(working||friends||modal.open||document.hidden||mode||typeof text!=='string')return false
  if(!text.trim()||text.length>240||/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(text))return false
  phone.tools(text.trim(),'',true)
  return true
}
home()
if(phone&&!appleUI)window.MaguaNative?.homeMounted?.()
if(phone)window.maguaIPhone?.connect({
  back:window.maguaBack, run, busy:()=>working||!!fault||!!pending,
  onHome:()=>!mode&&!modal.open&&!working&&!friends,
  ready:()=>journal.current().ready,
  endGuide:()=>guide.back(),
})

})()
