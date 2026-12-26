import {phoneLocal} from './phone-local.mjs'
if(typeof window!=='undefined')window.MaguaLocal=phoneLocal
import {visibleAnswer,replyMarkup} from './phone-dialog.mjs'
export {visibleAnswer}
// Start measuring at the number of explicit lines, not one line. A candidate
// replacement can shrink a wrapped line but cannot remove these hard breaks.
export function measureDraft(node,limit,onWrap){
 const value=node.value
 let rows=1
 for(let i=value.indexOf('\n');i>=0&&rows<8;i=value.indexOf('\n',i+1))rows++
 let floor=44
 if(rows>1){
   const css=getComputedStyle(node)
   const content=rows*parseFloat(css.lineHeight)+parseFloat(css.paddingTop)+parseFloat(css.paddingBottom)
   if(Number.isFinite(content))floor=Math.min(limit,Math.max(floor,Math.ceil(content)+2))
 }
 const resize=height=>{if(node.style.height!==height+'px')node.style.height=height+'px'}
 resize(floor)
 if(rows===1)onWrap(node.scrollHeight)
 const height=node.scrollHeight
 if(rows===1||height>node.clientHeight)resize(Math.min(limit,Math.max(floor,height+2)))
 return height
}
// The default conversation has its own on-device journal. It never projects a manuscript.
export function phoneAgent({call,button,icon,esc,sheet,close,phone,journal,device,configure,getKey}){
 let book,thread,working,entry='',next='',warning=''
 let parent='',sourcePage='',query=''
 const draftId=()=>thread?.id||'home'
 function remember(value){
   entry=value
   journal.setDraft(draftId(),value)
 }
 function showTasks(draft=''){
   const items=journal.current().state.todos
   const durable=window.MaguaNative.phoneJournal?.()===true
   const done=items.filter(item=>item.done).length
   const clear=done?'<details class="todoClear"><summary>整理已完成的 '+done+' 项</summary><small>删除后不能恢复，未完成的待办会保留。</small>'+button('agent:clearDone','确认删除已完成的 '+done+' 项','flat')+'</details>':''
   const rows=items.map((t,i)=>button('agent:toggle',esc(t.text),'todoItem '+(t.done?'done':''),i)).join('')
   sheet('我的待办','<label>添加一件事<input id="todoText" maxlength="160" placeholder="周五整理第三章" value="'+esc(draft)+'"></label>'+
     button('agent:addTodo',durable?'保存到本机':'添加到本次会话','primary')+'<small>点一下切换完成状态。'+(durable?'只保存在本机':'仅限本次会话，退出会清空')+'，不会设闹钟或发送给模型。</small>'+clear+
     (rows||'<p class="muted">还没有待办，可以在首页输入「添加待办 改完第三章」。</p>'))
   for(const el of document.querySelectorAll('.todoItem'))el.setAttribute('aria-pressed',String(el.classList.contains('done')))
 }
 function history(){
   sheet('对话记录','<input type="search" id="talkSearch" placeholder="搜索问题和回答" aria-label="搜索普通对话" autocomplete="off" value="'+esc(query)+'">'+
     (window.maguaIPhone?button('agent:new',icon('plus')+'新对话','primary'):button('agent:new',icon('compose')+'新对话','newThread'))+'<section id="talkMatches"></section>')
   const filter=()=>{
     query=$('#talkSearch').value.trim().toLocaleLowerCase()
     let rows=''
     book.threads.forEach((t,index)=>{
       if(!t.lines.length)return
       const title=t.lines[0][1].trim().replace(/\s+/g,' ')
       const draft=journal.draft(t.id)?.trim()
       const matches=text=>text.toLocaleLowerCase().includes(query)
       let snippet='',unfinished=false
       if(draft&&matches(draft)){
         snippet=draft;unfinished=true
       }else{
         for(let i=t.lines.length-1;i>0;i--){
           const [who,value]=t.lines[i]
           const text=who==='我'?value:visibleAnswer(value)
           if(text.trim()&&matches(text)){snippet=text;break}
         }
       }
       if(!snippet&&!matches(title))return
       const start=Math.max(0,snippet.toLocaleLowerCase().indexOf(query)-12)
       const summary=snippet.slice(start,start+96).replace(/\s+/g,' ')
       const preview=summary&&(unfinished||summary!==title)?'<small>'+(unfinished?'<em>草稿</em> ':'')+esc(summary)+'</small>':''
       rows+=button('agent:resume','<span>'+esc(title.slice(0,64))+preview+'</span>'+icon('next'),'listing',index)
     })
     $('#talkMatches').innerHTML=rows||'<p class="muted">'+(query?'没有找到匹配的对话':'完成一轮聊天后，可在这里接着聊')+'</p>'
   }
   $('#talkSearch').oninput=filter
   filter()
 }
 const $=s=>document.querySelector(s)
 const buttonIcon=(a,id,title)=>'<button type="button" class="talkIcon" data-do="'+a+'" aria-label="'+title+'">'+icon(id)+'</button>'
 function bar(draft='',editor=false){
  const name=editor?'bookQuestion':'agentDraft'
  const prompt=editor?'问问麻瓜这一段…':'给麻瓜发消息…'
  return '<div class="agentBar">'+buttonIcon(editor?'partner':'agent:tools',editor?'roleplay':'plus',editor?'本章对话记录':'工具与常用操作')+
   '<textarea id="'+name+'" rows="1" aria-label="'+prompt+'" placeholder="'+prompt+'" maxlength="6000" enterkeyhint="enter" autocomplete="off">'+esc(draft)+'</textarea>'+
   (!editor&&!window.maguaIPhone?'<button type="button" class="expandQuestion" aria-label="展开编辑" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M14 4h6v6M20 4l-7 7m-3 9H4v-6m0 6 7-7"/></svg><span>完成</span></button>':'')+
   '<button data-do="'+(editor?'agent:ask':'agent:send')+'" class="primary talkSend" aria-label="发送">'+icon('arrow')+'</button></div>'
 }
 async function open(){
  if(book)return
  const raw=await call('load',{mode:'agent'})
  const data=raw?JSON.parse(raw):{mode:'agent',generation:0,threads:[]}
  if(data.mode!=='agent'||!Array.isArray(data.threads)||!Number.isSafeInteger(data.generation))throw Error('本机对话读取异常，已保留原文件')
  book=data
 }
 async function commit(turn,source){
  const local=book
  const copy=source?{...source,lines:[...source.lines,...turn]}:{id:crypto.randomUUID(),lines:turn}
  const draft={...local,generation:local.generation+1,threads:[copy,...local.threads.filter(t=>t.id!==copy.id)]}
  await call('save',{mode:'agent',base:local.generation,text:JSON.stringify(draft)})
  if(local!==book)return
  journal.setDraft(source?.id||'home','')
  book=draft;thread=copy
 }
 function fit(node){
  if(!node||window.maguaIPhone)return
  const bar=node.closest('.agentBar'),expand=bar?.querySelector('.expandQuestion')
  if(bar&&!bar.ontouchstart)bar.ontouchstart=e=>{
    if(node.hasAttribute('data-composing')&&e.target.closest('.talkSend'))e.preventDefault()
  }
  const send=bar?.querySelector('[data-do="agent:send"],[data-do="agent:ask"]')
  if(send)send.disabled=node.hasAttribute('data-composing')||send.dataset.do==='agent:send'&&!node.value.trim()
  if(expand){
    if(!expand.onclick)expand.onclick=()=>{
      const open=bar.classList.toggle('fullQuestion')
      expand.setAttribute('aria-label',open?'完成编辑':'展开编辑')
      if(!open)fit(node)
      node.focus({preventScroll:true})
    }
    if(bar.classList.contains('fullQuestion'))return
  }
  const end=node.selectionStart===node.value.length
  const top=node.scrollTop
  const lines=node.value.includes('\n')
  if(expand)expand.hidden=!lines||!!working
  const height=measureDraft(node,152,h=>{if(expand&&!working&&h>50)expand.hidden=false})
  if(!node.hasAttribute('data-composing'))node.scrollTop=end?height:top
 }
 let watch
 function release(){watch?.disconnect();watch=null}
 function follow(log,restore){
  release()
  const jump=$('#jumpLatest')
  let atEnd=restore==null,height=log.clientHeight
  function position(){
   if(!log.isConnected)return
   height=log.clientHeight
   if(atEnd)log.scrollTop=log.scrollHeight
   jump.style.top=Math.max(0,log.offsetTop+log.clientHeight-52)+'px'
   jump.hidden=atEnd||log.clientHeight<100
  }
  if(!atEnd)log.scrollTop=restore
  log.onscroll=()=>{
   if(log.clientHeight!==height)return
   atEnd=log.scrollHeight-log.scrollTop-log.clientHeight<36
   jump.hidden=atEnd||log.clientHeight<100
  }
  jump.onclick=()=>{atEnd=true;position()}
  watch=new ResizeObserver(position)
  watch.observe(log)
  for(const el of log.querySelectorAll('#liveReply'))watch.observe(el)
  position()
 }
 const copyIcon='<button type="button" class="replyCopy" aria-label="复制回答"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="8" y="8" width="12" height="13" rx="3"/><path d="M15 5V4a1 1 0 0 0-1-1H6a3 3 0 0 0-3 3v9a1 1 0 0 0 1 1h1"/></svg><span role="status"></span></button>'
 function say(who,line,copy=false){
  const self=who==='我'
  return '<div class="talkLine '+(self?'sent':'')+'">'+(self?'':'<img src="magua.png" alt="麻瓜" width="30" height="30">')+'<div>'+(self?esc(line):replyMarkup(visibleAnswer(line),esc))+'</div>'+(copy&&!self?copyIcon:'')+'</div>'
 }
 function show(restore=null){
  parent='';sourcePage='chat'
  const lines=thread?.lines||[]
  const excerpt=lines.slice(-80)
  if(window.maguaIPhone){
    const info=working?'<div id="liveReply" role="status">正在回复…</div>'+button('agent:stop','停止生成','flat'):''
    sheet('麻瓜', '<div class="talkActions">'+button('agent:history',icon('history')+'对话记录','flat')+button('agent:new',icon('plus')+'新对话','flat')+'</div>'+
      '<div class="talkLog">'+(lines.length>80?'<small>显示最近 80 条</small>':'')+excerpt.map(row=>say(...row)).join('')+
      (!lines.length&&!working?'<div class="talkBlank"><b>说说你想做什么</b><p>这里的聊天单独保存。要讨论书稿，请到作品内提问。</p></div>':'')+
      (working?say('我',entry):'')+info+'</div><small class="talkHint '+(warning?'talkWarning':'')+'">'+esc(warning||(getKey()?'DeepSeek · 发送将使用模型额度':'本机工具可直接用，聊天需配置模型'))+'</small>'+bar(working?'':entry))
    $('#sheet').classList.add('talkPage')
  }else{
    const info=working?'<div class="talkLine receiving"><img src="magua.png" alt="麻瓜" width="30" height="30"><div id="liveReply" role="status">正在回复…</div></div>':''
    const hint=warning
    sheet('麻瓜','<div class="talkLog">'+(lines.length>80?'<small>显示最近 80 条</small>':'')+excerpt.map(([who,line])=>say(who,line,true)).join('')+
      (!lines.length&&!working?'<div class="talkBlank"><img src="magua.png" alt=""><b>想从哪里聊起？</b><small>聊到作品时，可以到书里接着问。</small></div>':'')+
      (working?say('我',entry):'')+info+'</div><button id="jumpLatest" type="button" hidden class="jumpLatest" aria-label="回到最新回答">'+icon('arrow')+'</button>'+(hint?'<small class="talkHint '+(warning?'talkWarning':'')+'">'+esc(hint)+'</small>':'')+bar(working?'':entry))
    $('#sheet').classList.add('talkPage')
    const header=$('#sheet>.row')
    const tools=document.createElement('div')
    tools.className='chatOptions'
    tools.innerHTML=buttonIcon('agent:history','history','对话记录')+buttonIcon('agent:new','compose','新对话')
    header.append(tools)
    if(getKey())header.querySelector('h2').insertAdjacentHTML('beforeend','<small>DeepSeek · 使用模型额度</small>')
    else header.querySelector('h2').insertAdjacentHTML('beforeend','<small>本机工具可用 · 聊天需配置模型</small>')
    if(working){
      const send=$('#sheet .talkSend')
      send.dataset.do='agent:stop'
      send.setAttribute('aria-label','停止生成')
      send.innerHTML='<i class="stopSquare"></i>'
    }
  }
  if(working)for(const el of document.querySelectorAll('#sheet [data-do^="agent:"],#agentDraft'))el.disabled=el.dataset.do!=='agent:stop'
  const log=$('#sheet .talkLog')
  const answers=excerpt.filter(([who])=>who!=='我')
  log.querySelectorAll('.replyCopy').forEach((button,i)=>{
    button.onclick=async()=>{
      const label=button.querySelector('span')
      try{
        const text=visibleAnswer(answers[i][1])
        if(!window.MaguaNative?.clockGuide&&navigator.clipboard?.writeText)await navigator.clipboard.writeText(text)
        else{
          // Some Android WebViews expose copy only inside the tap gesture.
          const field=document.createElement('textarea')
          field.readOnly=true;field.value=text;field.tabIndex=-1
          field.style.cssText='position:fixed;top:0;left:0;width:1px;height:1px;opacity:0'
          button.after(field)
          try{
            field.focus({preventScroll:true});field.select()
            if(!document.execCommand('copy'))throw Error('请长按正文复制')
          }finally{field.remove()}
        }
        label.textContent='已复制'
      }catch{
        const range=document.createRange()
        range.selectNodeContents(button.previousElementSibling)
        const selection=getSelection()
        selection.removeAllRanges();selection.addRange(range)
        label.textContent='长按正文复制'
      }
      setTimeout(()=>{label.textContent=''},2000)
    }
  })
  fit($('#sheet #agentDraft'))
  if(window.maguaIPhone)log.scrollTop=log.scrollHeight
  else follow(log,restore)
 }
 function stop(){working?.abort();working=null}
 function reset(){release();stop();book=thread=undefined;entry=next=warning=parent=query=sourcePage=''}
 async function send(){
  const q=entry.trim()
  if(!q)throw Error('先输入一句话')
  const todo=q.match(/^(?:帮我)?(?:添加待办|记一笔|新增待办)[：: ]+(.{1,160})$/u)
  if(todo||q==='查看待办'){parent=sourcePage;return showTasks(todo?.[1])}
  if(phone.recognizes(q)){
    phone.tools(q,'agentReturn')
    return phone.handle('parse')
  }
  if(!getKey()){
    next='chat'
    return configure()
  }
  const source=thread
  const text='你是麻瓜，用户的小说助手。直接给出回答，不展示思考过程、内部指令或发言人标签。可以日常聊天、拆解任务、整理想法。现在只有本段对话，没有书稿和屏幕访问权限。没有执行操作时不声称已完成。以下是最近的对话和用户的新消息。\n'+
   JSON.stringify([...(source?.lines||[]).slice(-12).map(([who,t])=>[who,t.slice(-1200)]),['我',q]])
  const controller=new AbortController()
  working=controller;warning=''
  show()
  let buffer=''
  try{
    const answer=await call('modelStream',{key:getKey(),text,mode:'agent'},part=>{
      const out=$('#liveReply')
      if(!out||working!==controller)return
      buffer+=part;out.textContent=visibleAnswer(buffer,true)||'正在回复…'
    },controller.signal)
    if(working!==controller)return
    const reply=visibleAnswer(answer).trim()
    if(!reply)throw Error('没有收到回复')
    await commit([['我',q],['麻瓜',reply]],source)
    if(working===controller)entry=''
  }catch(e){
    if(working===controller)warning='未完成，输入已保留。请检查网络、密钥和存储后重试。'
  }finally{
    if(working===controller){
      const log=$('#sheet .talkLog')
      const position=log&&log.scrollHeight-log.clientHeight-log.scrollTop>36?log.scrollTop:null
      working=null;show(position)
    }
  }
 }
 async function act(name,i){
  if(name==='stop'){stop();warning='已停止，本次未完成的回复不会加入记录';return show()}
  if(working)return
  if(['tools','config','history','todos'].includes(name))parent=sourcePage
  if(name==='todos')return showTasks()
  if(['addTodo','toggle','clearDone'].includes(name)){
    const draft=$('#todoText').value
    const store=journal.current()
    await store.ready
    const prior=store.state.todos
    if(name==='addTodo'){
      const text=draft.trim()
      if(!text||text.length>160)throw Error('请输入 1 至 160 字')
      if(prior.length>=300)throw Error('待办已满，请先整理已完成事项')
      store.state.todos=[{text,done:false},...prior]
    }else if(name==='clearDone'){
      if(!$('.todoClear[open]'))return
      store.state.todos=prior.filter(t=>!t.done)
    }else store.state.todos=prior.map((t,index)=>i===index?{...t,done:!t.done}:t)
    try{await store.change()}
    catch(e){store.state.todos=prior;throw e}
    if(name==='addTodo'&&/^(?:帮我)?(?:添加待办|记一笔|新增待办)[：: ]/u.test(entry))remember('')
    return showTasks(name==='addTodo'?'':draft)
  }
  if(name==='tools'){
    return sheet('常用操作','<div class="actionList">'+button('agent:phone',icon('phone')+'操作手机')+button('agent:todos',icon('pen')+'我的待办')+button('agent:history',icon('history')+'最近对话')+button('agent:config',icon('settings')+'模型与密钥')+button('phone:continue',icon('pen')+'回到上次写作')+'</div>')
  }
  if(name==='phone')return phone.tools(entry,'agentReturn')
  if(name==='config'){next='chat';return configure()}
  await open()
  if(name==='new'){thread=null;entry=journal.draft('home');warning='';return show()}
  if(name==='history'){query='';return history()}
  if(name==='resume'){thread=book.threads[i];entry=journal.draft(thread.id);warning='';return show()}
  return send()
 }
 return {
  bar,fit,release,say,visibleAnswer,act,stop,reset,show,busy:()=>!!working,
  collapse(){
    const expand=$('.agentBar.fullQuestion .expandQuestion')
    if(!expand)return false
    expand.click()
    return true
  },
  input:remember,
  back(){
    if(!parent)return false
    next=''
    show()
    return true
  },
  configured(){if(next==='chat'){next='';warning='密钥已就绪，确认文字后发送即可';show();return true}return false},
  leaving(){next=parent=sourcePage='';stop();const el=$('#screen #homePrompt');if(el){el.value=journal.draft('home');fit(el)}},
  enterFromHome(value){entry=value;thread=null;warning=sourcePage=parent=''}
 }
}
