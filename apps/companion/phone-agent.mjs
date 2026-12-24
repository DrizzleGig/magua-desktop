import {phoneLocal} from './phone-local.mjs'
if(typeof window!=='undefined')window.MaguaLocal=phoneLocal
// Keep reasoning-only tags out of both streamed text and persisted replies.
export function visibleAnswer(input,streaming=false){
 const text=String(input??'').replace(/<(think|reasoning|analysis)(?:\s[^>]*)?>[\s\S]*?(?:<\/\1\s*>|$)/gi,'')
 return (streaming?text.replace(/<[^>]*$/,''):text).trimStart()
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
     button('agent:new',icon('plus')+'新对话','primary')+'<section id="talkMatches"></section>')
   const filter=()=>{
     query=$('#talkSearch').value.trim().toLocaleLowerCase()
     let rows=''
     book.threads.forEach((t,index)=>{
       const line=t.lines.find(([,text])=>text.toLocaleLowerCase().includes(query))
       if(!line)return
       const start=Math.max(0,line[1].toLocaleLowerCase().indexOf(query)-12)
       const snippet=line[1].slice(start,start+72)
       rows+=button('agent:resume','<span>'+esc(t.lines[0][1].slice(0,42))+'<small>'+esc((journal.draft(t.id)?'[草稿] ':'')+snippet)+'</small></span>','listing',index)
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
  const prompt=editor?'和麻瓜聊这一段…':'问麻瓜，或交代一件事…'
  return '<div class="agentBar">'+buttonIcon(editor?'partner':'agent:tools',editor?'roleplay':'plus',editor?'本章对话记录':'工具与常用操作')+
   '<textarea id="'+name+'" rows="1" aria-label="'+prompt+'" placeholder="'+prompt+'" maxlength="6000" enterkeyhint="enter" autocomplete="off">'+esc(draft)+'</textarea>'+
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
 function say(who,line){
  const self=who==='我'
  return '<div class="talkLine '+(self?'sent':'')+'">'+(self?'':'<img src="magua.png" alt="麻瓜" width="32" height="32">')+'<div>'+esc(self?line:visibleAnswer(line))+'</div></div>'
 }
 function show(){
  parent='';sourcePage='chat'
  const lines=thread?.lines||[]
  const excerpt=lines.slice(-80)
  const info=working?'<div id="liveReply" role="status">正在回复…</div>'+button('agent:stop','停止生成','flat'):''
  sheet('麻瓜', '<div class="talkActions">'+button('agent:history',icon('history')+'对话记录','flat')+button('agent:new',icon('plus')+'新对话','flat')+'</div>'+
    '<div class="talkLog">'+(lines.length>80?'<small>显示最近 80 条</small>':'')+excerpt.map(row=>say(...row)).join('')+
    (!lines.length&&!working?'<div class="talkBlank"><b>说说你想做什么</b><p>这里的聊天单独保存。要讨论书稿，请到作品内提问。</p></div>':'')+
    (working?say('我',entry):'')+info+'</div><small class="talkHint '+(warning?'talkWarning':'')+'">'+esc(warning||(getKey()?'DeepSeek · 发送将使用模型额度':'本机工具可直接用，聊天需配置模型'))+'</small>'+bar(working?'':entry))
  $('#sheet').classList.add('talkPage')
  if(working)for(const el of document.querySelectorAll('#sheet [data-do^="agent:"],#agentDraft'))el.disabled=el.dataset.do!=='agent:stop'
  const log=$('.talkLog')
  log.scrollTop=log.scrollHeight
 }
 function stop(){working?.abort();working=null}
 function reset(){stop();book=thread=undefined;entry=next=warning=parent=query=sourcePage=''}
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
      const log=$('.talkLog')
      if(log)log.scrollTop=log.scrollHeight
    },controller.signal)
    if(working!==controller)return
    const reply=visibleAnswer(answer).trim()
    if(!reply)throw Error('没有收到回复')
    await commit([['我',q],['麻瓜',reply]],source)
    if(working===controller)entry=''
  }catch(e){
    if(working===controller)warning='未完成，输入已保留。请检查网络、密钥和存储后重试。'
  }finally{
    if(working===controller){working=null;show()}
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
    return sheet('常用操作',button('agent:phone',icon('phone')+'操作手机')+button('agent:todos',icon('pen')+'我的待办')+button('agent:history',icon('history')+'最近对话')+button('agent:config',icon('settings')+'模型与密钥')+button('phone:continue',icon('pen')+'回到上次写作'))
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
  bar,act,stop,reset,show,busy:()=>!!working,
  input:remember,
  back(){
    if(!parent)return false
    next=''
    show()
    return true
  },
  configured(){if(next==='chat'){next='';warning='密钥已就绪，确认文字后发送即可';show();return true}return false},
  leaving(){next=parent=sourcePage='';stop();const el=$('#screen #homePrompt');if(el)el.value=journal.draft('home')},
  enterFromHome(value){entry=value;thread=null;warning=sourcePage=parent=''}
 }
}
