import {recoverFriends} from './recovery.mjs'
import {phoneChat,chatSearchPage,chatExcerpt,searchPageSize} from './phone-chat.mjs'
import {parsePersona,privateCard,fields} from './persona.mjs'
import {phoneGuide} from '../phone-guide.mjs'
window.MaguaGuide=phoneGuide
import {phoneAgent,measureDraft} from '../phone-agent.mjs'
window.MaguaAgent=phoneAgent
import {deviceModel,storedModel} from '../device-model.mjs'
import {visibleAnswer} from '../phone-dialog.mjs'
window.MaguaDeviceModel=deviceModel
import {NaturalChat,noReply} from './natural.mjs'
import {phoneUI} from '../handset.mjs'
import * as speech from './speech.mjs'
import {growth,conversationPace,listeningStyle,supportStyle,forget,stopLearning,nextSpeaker,relationship,recentFeedback} from './growth.mjs'
import {albumEntries,caption as stickerName,changeStar,imageOK} from './album.mjs'
import {stickers,sticker} from './stickers.mjs'
import {backup,openBackup} from './backup.mjs'
import {icons} from './icons.mjs'
import {empty,advance,chapters,sourceId,suggestions,storyEvidence,newRoom,today,snapshot,restore,prompt,memorySuggestions} from './library.mjs'
import {inspectStory} from './story.mjs'
import {roleNotes} from './role-task.mjs'
window.MaguaStory=inspectStory
import {append,runtime,provenance,replay,liveReply} from './runtime.mjs'

if(window.MaguaNative?.phoneTools?.()===true)window.MaguaPhone=phoneUI
window.MaguaSpeech=speech
/** One shadow root and one roleplay vault per visit. The old branching editor keeps its records. */
window.MaguaFriends=({db,call,device,authenticated,automatic,syncHold='',service,save,flush,leave,makeId,guide,resumeChat=false})=>{
 const host=document.createElement('div')
 const mobile=Boolean(window.MaguaPhone)
 const compactChat=mobile&&!window.maguaIPhone
 if(mobile)host.className='handsetChat'
 if(compactChat)host.classList.add('compactPhone')
 const root=host.attachShadow({mode:'open'})
 // While the shadow stylesheet is pending a tap at the future draft can
 // hit a completely different message in the unstyled thread. Keep the
 // landing page as the only hit target until the room can be laid out.
 const deferRoom=compactChat&&resumeChat
 if(deferRoom)host.style.display='none'
 root.innerHTML='<link rel="stylesheet" href="friends.css"><main id="app"></main><dialog id="overlay"></dialog><div id="toast" role="status"></div>'
 // The shadow stylesheet loads independently of the restored chat and its draft.
 const styled=compactChat&&new Promise(resolve=>{
   const sheet=root.querySelector('link')
   sheet.addEventListener('load',()=>{
     const input=root.querySelector('#draft')
     if(host.isConnected&&input&&expanded)fitDraft(input)
     resolve()
   },{once:true})
   sheet.addEventListener('error',resolve,{once:true})
 })
 document.body.append(host)
 const state=db.friends??=empty()
 const {people,rooms,drafts,pics,sources}=state
 const local=mobile?phoneChat(db):null
 let composing=false,compositionDraft,returnPanel,menuMessage
 // Keep the reference local. A model request can only resolve the current room.
 const chatPrompt=(state,id,who,history,kind)=>prompt(state,id,who,history,kind)+(local?.context(id,rooms[id],people)||'')
 let imported
 let newPicture,fromPreferences=false
 const natural=new NaturalChat(deliver)
 let keepBottom=true,viewportHeight=0,viewportWidth=0
 const followSize=mobile&&typeof ResizeObserver!=='undefined'?new ResizeObserver(([entry])=>{
   if(!entry.target.isConnected)return
   const height=entry.target.clientHeight,width=entry.target.clientWidth
   // Opening the observer after the initial bottom layout fires once even
   // when the viewport hasn't changed. Avoid a second forced scroll.
   if(compactChat&&height===viewportHeight&&width===viewportWidth)return
   viewportHeight=height
   viewportWidth=width
   if(keepBottom)entry.target.scrollTop=entry.target.scrollHeight
   positionLatest(entry.target)
 }):null
 let foreground=true
 const names={self:state.nickname||'我'}
 // Fold the list, not the underlying records. Every copy can be opened again.
 let folded=new Map(),showCopies=false
 function repairCopies(){
   const result=recoverFriends(state,db.chatDevice)
   folded=result.folded
   if(result.state===state)return
   for(const [id,next] of Object.entries(result.state.rooms)){
     if(next===rooms[id])continue
     rooms[id].forgotten=next.forgotten
     rooms[id].pins=next.pins
   }
   save()
 }
 repairCopies()
 const visible=id=>showCopies||!folded.has(id)
 const recents=()=>Object.entries(rooms).filter(([id])=>visible(id)).sort((a,b)=>b[1].changed-a[1].changed)
 let selected=recents()[0]?.[0],tab='chat',filter='all',expanded=false,onlyHere=false
 let apiKey=device?.key||'',busy=false,incoming,waiting,remote=[],closed=false,replyControl
 const updateNames=()=>{for(const [k,p] of Object.entries(people))names[k]=p.name}
 updateNames()
 const captionFor=id=>names[id]+(people[id]&&Object.keys(people).some(k=>k!==id&&visible(k)&&names[id]===names[k])?' · '+people[id].book:'')
const $=q=>root.querySelector(q), app=$('#app'), modal=$('dialog')
const safe=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const icon=k=>icons[k]||''
const btn=(id,label,cls='',title='')=>'<button type="button" class="'+cls+'" data-act="'+id+'" '+(title?'title="'+safe(title)+'" aria-label="'+safe(title)+'"':'')+'>'+label+'</button>'
const ic=(a,k,t,cls='')=>btn(a,icon(k),'ic '+cls,t)
const bgNames={mist:'水岸晨雾',plain:'素纸',night:'夜雨茶亭',rose:'浅粉'}
const nickname=k=>rooms[k]?.remark||rooms[k]?.name||names[k]
const group=k=>rooms[k].members.length>1

 const avatar=(id,cls='')=>{
   const photo=pics[id]
   const image=photo&&/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo)?'<img alt="" src="'+photo+'">':''
   return '<span class="avatar '+safe(people[id]?.art||'self')+' '+cls+'">'+(image||(id==='self'?safe(Array.from(names.self)[0]):''))+'</span>'
 }
const picture=id=>group(id)?'<span class="avatar group">'+[...rooms[id].members,'self'].slice(0,4).map(k=>avatar(k)).join('')+'</span>':avatar(id)
function notice(t){
 const p=$('#toast');p.textContent=t;p.className='show';clearTimeout(notice.timer)
 notice.timer=setTimeout(()=>p.className='',3000)
}
const notes=roleNotes()
let evidencePage
function sheet(title,body){
 notes.revoke()
 evidencePage=undefined
 modal.classList.remove('messageMenu','longDraft')
 menuMessage=null
 modal.innerHTML='<div class="row head"><h2 class="fill">'+safe(title)+'</h2>'+ic('close','x','关闭')+'</div><div class="stack">'+body+'<small id="issue" role="alert" hidden></small></div>'
 if(mobile){
   const head=modal.querySelector('.head')
   const back=head.querySelector('button')
   back.innerHTML=icon('back')+'返回'
   back.title='返回'
   back.setAttribute('aria-label','返回')
   head.prepend(back)
 }
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
function error(t){const p=$('#issue');p.hidden=false;p.textContent=t;p.scrollIntoView({block:'nearest'})}
const pausedNow=new Set()
function restoreAutomatic(id){
 const limit=device?.automatic(id)
 if(limit&&apiKey===storedModel&&!pausedNow.has(id)&&!natural.settings(id)){
   natural.enable(id,rooms[id],limit,0)
   natural.visit(id,rooms[id])
 }
}
function go(id,anchor){
 restoreAutomatic(id)
 speech.stop()
 natural.visit(id,rooms[id])
 returnPanel=undefined
 if(local?.read(id,rooms[id]))save()
 selected=id;expanded=true;onlyHere=false
 tab='chat';filter='all';modal.close();render(anchor,true)
}
const nav=(a,k,title)=>btn(a,icon(k)+title,'nav '+(tab===a?'active':''))
function rail(){
 if(compactChat&&onlyHere)return ''
 return '<aside>'+btn('home','','logo pc','返回四个空间')+nav('chat','chat','聊天')+nav('friends','people','通讯录')+nav('discover','layers',mobile?'设置':'发现')+

  '<div class="fill"></div>'+(window.maguaPublicTest?nav('archive','data','备份'):nav('sync','data','同步'))+nav('home','tile','首页')+'</aside>'
}
function inbox(){
 if(onlyHere){
   return '<section id="inbox" class="findHere"><div class="row">'+ic('exitFind','back','返回这段聊天')+
    '<label class="search fill">'+icon('search')+'<input id="search" type="search" autocomplete="off" aria-label="搜索当前聊天" placeholder="只查当前聊天"></label></div>'+
    '<small id="searchInfo" role="status"></small><div id="rows" class="scroll fill"></div></section>'
 }
 return '<section id="inbox"><div class="ibhead"><div class="row"><h1 class="fill">'+(({chat:'角色对话',friends:'通讯录',discover:mobile?'设置':'发现'})[tab])+'</h1>'+
   (mobile&&tab==='discover'?'':ic('group','people','发起群聊')+ic('add','plus','添加朋友','tint'))+
   '</div>'+(tab!=='discover'?'<label class="search">'+icon('search')+'<input id="search" type="search" autocomplete="off" placeholder="搜索好友、群聊和聊天记录"></label>':'')+'</div>'+
   (tab==='chat'?'<div class="row filters">'+[['all','全部'],['one','好友'],['many','群聊']].map(([id,t])=>btn('filter:'+id,t,filter===id?'active':'')).join('')+'</div>':'')+
   '<div id="rows" class="scroll fill"></div><small class="footnote">'+(automatic?safe(automatic):authenticated?'已登录 · 按聊天同步':window.maguaPublicTest?'仅在本机':'仅在本机 · 未登录')+'</small></section>'
}
let searchHits=[]
function messageResults(entries,q,offset){
 const scope=tab==='friends'?'one':filter
 const options=onlyHere?{only:selected,offset}:{scope,offset}
 const {hits,count}=chatSearchPage(entries,q,options)
 searchHits=hits
 if(onlyHere)$('#searchInfo').textContent=nickname(selected)+' · '+(q?'找到 '+count+' 条':'查找聊天记录')+
    (rooms[selected].forgotten?.length?' · 含已从记忆排除的原话':'')
 let html=offset>0?btn('matchPage:'+(offset-searchPageSize),'上一页','wide lite'):''
 for(const {id,index,at} of hits){
   const [author,text]=rooms[id].messages[index]
   const [before,match,after]=chatExcerpt(text,at,q).map(safe)
   const line=before+'<mark>'+match+'</mark>'+after
   const where=onlyHere?'':safe(nickname(id))+' · '
   const caption=where+safe(captionFor(author))+' · 第 '+(index+1)+' 条消息'
   const action='locate:'+id+':'+index
   if(onlyHere&&compactChat)html+=btn(action,'<small>'+caption+'</small><span>'+line+'</span>','hit')
   else html+=btn(action,'<div class="fill"><b>'+caption+'</b><span class="preview">'+line+'</span></div>','chatrow hit')
 }
 if(offset+searchPageSize<count)html+=btn('matchPage:'+(offset+searchPageSize),'下一页 · 共 '+count+' 条','wide lite')
 return html
}
function list(q=$('#search')?.value.trim()||'',offset=0){
 searchHits=[]
 const target=$('#rows')
 if(!target)return
 const option=(a,i,t)=>btn(a,icon(i)+t,'wide')
 if(tab==='discover'){

  target.innerHTML=option('me','people','我的昵称与头像')+(device?.supported||mobile?option('replies','spark','接话与模型设置'):'')+option('archive','data','备份与恢复')+option('old','branch','旧分线与关系记忆')+(window.maguaPublicTest?'':option('sync','data','从其他设备接着聊'))+option('about','spark','关于与诊断')
  return
 }
 const entries=recents()
 if(onlyHere){
   q=$('#search').value.trim()
   target.innerHTML=messageResults(entries,q,offset)||'<div class="empty">'+(q?'没有找到这句话':'输入关键词，点结果回到原话')+'</div>'
   target.scrollTop=0
   return
 }
 let out=''
 const toggle=folded.size&&!onlyHere&&filter!=='many'
   ?btn('toggleCopies',(showCopies?'收起重合记录':'查看重合记录')+' · '+folded.size,'wide lite')
   :''
 for(const [id,r] of entries){
   if(offset)break
   if(((tab==='friends'||filter==='one')&&group(id))||(filter==='many'&&!group(id)))continue
   const title=nickname(id)+(people[id]&&Object.keys(people).some(other=>other!==id&&visible(other)&&names[other]===names[id])?' · '+people[id].book:'')
   if(q&&!title.includes(q)&&!names[id]?.includes(q)&&!people[id]?.book.includes(q))continue
   const unread=local?.unread(id,r)||0
   const badge=unread?'<b class="unread" aria-label="'+unread+' 条未读">'+(unread>99?'99+':unread)+'</b>':''
   const row=(a,desc,time)=>btn(a,picture(id)+'<div class="fill"><div class="row"><b class="fill">'+safe(title)+'</b><span class="when">'+badge+safe(time)+'</span></div><span class="preview">'+safe(desc)+'</span></div>','chatrow '+(id===selected?'sel':''))
   if(q)out+=row('open:'+id,group(id)?'群聊':'好友','')
   else{
    const last=r.messages.at(-1)
    out+=row('open:'+id,tab==='friends'?friendDetail(id):(drafts[id]?.trim()||local?.draft(id,r))?'[草稿] '+(drafts[id]?.trim()||'引用回复').slice(0,58):last?(group(id)?captionFor(last[0])+'：':'')+last[1]:'开始聊天',tab==='friends'?'':r.time)
   }
 }
 if(q){out+=messageResults(entries,q,offset);target.scrollTop=0}
 target.innerHTML=toggle+(tab==='friends'&&!q?option('add','plus','添加朋友')+option('group','people','发起群聊'):'')+(out||'<div class="empty">'+(q?'没有找到匹配内容':'这里还没有聊天。<br>选一本书，认识第一位朋友。')+'</div>')+
 (tab==='chat'&&!q&&(!mobile||!Object.keys(rooms).length)?'<div class="row actions">'+btn('add',icon('plus')+'添加朋友','tint')+btn('group',icon('people')+'发起群聊','lite')+'</div>':'')
}

function ownPicture(key){
 const image=state.album?.[key]
 if(!image||!imageOK(image.image)||!/^[a-f0-9]{32}$/.test(key))return ''
 return btn('starMenu:'+key,'<img class="stamp" loading="lazy" src="'+image.image+'" alt="'+safe(image.name)+'">','stampLink','查看表情 '+image.name)
}
function friendDetail(id){
 const p=people[id]
 if(p.book==='原创角色')return rooms[id].card?.relationship||p.book
 return '《'+p.book+'》 · 第 '+p.chapter+' 章'
}
function quoteLabel(line){
 return safe((line[0]==='self'?'我':names[line[0]])+'：'+line[1].slice(0,80))
}
function draftQuote(){
 const target=local?.draft(selected,rooms[selected])
 if(!target)return ''
 return '<div class="draftQuote">'+btn('origin:'+selected+':'+target[2],quoteLabel(target),'clip','查看引用原话')+ic('unquote','x','取消引用')+'</div>'
}
function positionLatest(thread){
 const jump=$('#latestLine')
 if(!jump)return
 jump.hidden=keepBottom||thread.clientHeight<100
 if(jump.hidden)return
 jump.style.bottom=($('.composer').offsetHeight+($('#holdTurn')?.offsetHeight||0)+10)+'px'
}
function fitDraft(el,previous,mount=false){
 if(!compactChat){
   el.style.height='auto'
   el.style.height=Math.min(112,el.scrollHeight+2)+'px'
   return
 }
 const bar=el.closest('.composer')
 // A WebView tap can commit the current candidate on blur, re-enable the
 // button and then generate a click for the same finger. Cancel before blur.
 if(!bar.ontouchstart)bar.ontouchstart=e=>{
   if(composing&&e.target.closest('[data-act="send"]'))e.preventDefault()
 }
 const value=el.value,empty=!value.trim()
 const top=mount?0:el.scrollTop,tail=el.selectionStart===value.length
 const lines=value.includes('\n')
 // Three hard lines can wrap to five at phone width. Keep the same cap
 // through the IME resize and the incremental tail path.
 const android=typeof window.MaguaNative?.chatFrame==='function'
 const limit=android?130:112
 bar.classList.toggle('androidDraft',android)
 bar.classList.toggle('emptyDraft',empty)
 bar.querySelector('[data-act="send"]').disabled=composing||empty
 // Pinyin candidates replace an existing span, often in the middle of a
 // multi-line draft. Let the IME own the caret until the commit arrives.
 if(composing&&!mount)return
 // Keep the existing width and scroll position when appending to a multiline
 // draft. Collapsing it to 44px for every IME update also resizes the thread.
 if(tail&&previous&&value.startsWith(previous)&&bar.classList.contains('longLine')){
   const height=el.scrollHeight
   if(height>el.clientHeight){
     const next=Math.min(limit,height+2)+'px'
     if(el.style.height!==next)el.style.height=next
     if(!composing)el.scrollTop=height
   }
   return
 }
 bar.classList.toggle('longLine',lines)
 const height=measureDraft(el,limit,h=>{if(h>48)bar.classList.add('longLine')})
 if(!composing)el.scrollTop=tail?height:top
 // Measuring soft wraps can clamp the thread scroll offset. When the draft
 // returns to its old height ResizeObserver won't see the intermediate size.
 if(!mount&&keepBottom&&(!followSize||height>46)){
   const thread=$('#messages')
   if(thread)thread.scrollTop=thread.scrollHeight
 }
}
function message([who,m,mid],i,r,multi,media) {
 const target=local?.quoted(selected,r,mid)
 const link=target?btn('origin:'+selected+':'+target[2],quoteLabel(target),'quoteLink','查看被引用的消息'):''
 const content=sticker(m)
 const plain=content||'<div class="bubble">'+safe(m)+'</div>'
 const bubble=mobile?btn('message:'+mid,content||safe(m),content?'stampLink':'bubble',content?'表情操作':undefined):plain
 return '<div id="m'+i+'" class="message '+(who==='self'?'mine':'')+'">'+btn(who==='self'?'me':'person:'+who,avatar(who),'avatar',names[who])+
    '<div class="say'+(link?' quotedLine':'')+'">'+(multi&&who!=='self'?'<div class="sender">'+safe(captionFor(who))+'</div>':'')+
    (ownPicture(media.get(mid))||bubble)+link+(!multi&&r.pins?.includes(mid)?'<small>已记住</small>':'')+
    (!mobile&&who!=='self'&&(window.speechSynthesis||speech.android)?btn('listen:'+i,'朗读','listen'):'')+'</div></div>'
}
function messageMenu(mid){
 const room=rooms[selected], index=room.messages.findIndex(m=>m[2]===mid)
 if(index<0)return
 const [author,text]=room.messages[index]
 const forgotten=relationship(room).hidden.has(mid)
 const pin=room.pins?.includes(mid)
 sheet('消息操作','<div class="messageExcerpt">'+safe(text.slice(0,240))+'</div>'+
   (forgotten?'<small>已从记忆排除</small>':btn('quote:'+mid,'引用回复','wide primary')+
    (group(selected)?'':btn('pinLine:'+mid,pin?'取消记住':'记住这句话','wide tint')))+
   (speech.android||window.speechSynthesis?btn('listen:'+index,'朗读','wide lite'):'')+
   '<small>引用在此设备保留。接话时只带上本聊天的原话。</small>')
 modal.classList.add('messageMenu')
 menuMessage=mid
}
function expandDraft(){
 const el=$('#draft')
 const caret=el.selectionStart
 sheet('编辑消息','<textarea id="longText" class="field" maxlength="12000" placeholder="写完后返回聊天发送…" aria-label="长消息">'+safe(el.value)+'</textarea>'+
   '<small>返回时保留草稿，回到聊天再发送。</small>'+btn('close','完成编辑','primary wide'))
 modal.classList.add('longDraft')
 const input=$('#longText')
 input.focus()
 input.setSelectionRange(caret,caret)
}
// Keep indexes absolute for search, quotes, pins and speech. Only the DOM is paged.
const threadPage=60
function earlierButton(start){
 return start?btn('earlier','查看更早的消息','earlier'):''
}
function prependMessages(){
 const thread=$('#messages'),room=rooms[selected]
 if(!thread||!room||!expanded)return
 const end=Number(thread.dataset.start)
 if(!end)return
 const first=$('#m'+end),button=thread.querySelector('.earlier')
 if(!first||!button)return
 const top=first.getBoundingClientRect().top
 const start=Math.max(0,end-threadPage),media=new Map(room.media),multi=group(selected)
 keepBottom=false
 thread.dataset.start=String(start)
 button.outerHTML=earlierButton(start)+room.messages.slice(start,end).map((line,i)=>message(line,start+i,room,multi,media)).join('')
 thread.scrollTop+=first.getBoundingClientRect().top-top
 positionLatest(thread)
}
function body(anchor){
 if(!selected)return '<section id="room" class="thread mist"><div class="start"><div class="logo"></div><h1>想和谁说说话？</h1><p>导入一本小说，选一个角色。每位好友都有独立的记忆。</p>'+btn('add',icon('plus')+'添加朋友','primary')+'</div></section>'
 const r=rooms[selected], multi=group(selected), p=people[selected]
 // On a quick resume, mount the visible tail plus overscan. Searches and
 // explicit history requests still load a full page around the selection.
 const amount=deferRoom&&resumeChat&&anchor===undefined?20:threadPage
 const start=compactChat?Math.max(0,Math.min(anchor??r.messages.length,r.messages.length)-amount):0
 const media=new Map(r.media)
 const caption=multi?(r.members.length+1)+' 人 · 只共享群内消息':(r.card?.relationship|| (p.book==='原创角色'?'原创角色':'《'+p.book+'》 · 已读到第 '+p.chapter+' 章'))
 const pace=btn('pace','<span data-pace>'+paceLabel()+'</span>','tint','接话设置')
 const title='<h2><span>'+safe(nickname(selected))+'</span>'+(mobile?icon(multi?'people':'leaf'):'')+'</h2><small>'+safe(caption)+'</small>'
 const contact=compactChat?btn(multi?'members':'memory','<span>'+title+'</span>','contactTitle',nickname(selected)+(multi?' · 群成员':' · 角色知道什么')):'<div class="fill">'+title+'</div>'
 const details=(mobile?pace:'')+(authenticated?ic('sync','data','同步这段聊天'):'')+ic('find','search','查聊天记录')+ic('settings','dots','聊天设置')
 return '<section id="room"><div class="row top">'+ic('back','back','返回聊天列表','phone')+btn('settings',picture(selected),'avatar pc','聊天资料')+
  contact+
  (p?.book==='原创角色'?btn('settings','好友设置','online'):multi?'<span class="online">'+icon('people')+'自由聊天</span>':btn('settings',icon('book')+(p.rate?'每天读 '+p.rate+' 章':'暂停阅读'),'online'))+details+

  '</div><div class="thread scroll fill '+safe(r.bg)+'" id="messages" data-start="'+start+'">'+(multi?'<div class="date">私聊不会带进群里</div>':mobile?'':'<div class="date">只有你和这位朋友</div>')+
  earlierButton(start)+r.messages.slice(start).map((line,i)=>message(line,start+i,r,multi,media)).join('')+
  (!r.messages.length?'<div class="empty">'+(natural.settings(selected)?.left?'说句开场白吧。':'开启自然接话后，发完消息就能等对方回。')+'</div>':'')+'</div>'+
  '<div id="holdTurn"'+(natural.settings(selected)?.listening?'':' hidden')+'><span>等你说完</span>'+btn('resumeTurn','说完了，让对方接话','lite')+'</div>'+
  (compactChat?'<button id="latestLine" hidden type="button" data-act="latestLine">回到最新</button>':'')+
  '<div class="composer'+(local?.draft(selected,r)?' quoting':'')+'">'+draftQuote()+
  '<textarea id="draft" maxlength="12000" rows="1" enterkeyhint="enter" autocomplete="off" aria-label="输入消息" placeholder="'+safe(multi?'发群消息…':'发消息…')+'">'+safe(drafts[selected])+'</textarea><div class="row">'+
  (ic('stickers','smile','发表情包')+(mobile?'':ic('settings','swatch','聊天背景'))+(mobile?ic('expandDraft','pen','展开编辑','expandDraft'):'')+(compactChat?'':multi?ic('members','people','群成员'):ic('memory','leaf','角色知道什么')))+

  '<div class="fill"></div>'+(mobile?'':pace)+(!mobile?ic('reply','spark','预览一次回复'):'')+
  (compactChat?ic('chatTools','plus','聊天工具'):'')+btn('send','发送'+(mobile?'':icon('send')),'primary')+'</div></div></section>'
}
// A sync replaces the thread DOM. Follow new messages only if the reader was at the end.
function macReadingPosition(){
 if(window.MaguaNative?.macOS!==true||!selected)return
 const thread=$('#messages'),lines=rooms[selected]?.messages
 if(!thread||!lines?.length||thread.clientHeight===0||
   thread.scrollHeight-thread.scrollTop-thread.clientHeight<24)return
 const top=thread.getBoundingClientRect().top
 let low=0,high=lines.length
 while(low<high){
   const i=Math.floor((low+high)/2)
   const row=$('#m'+i)
   if(!row)return
   if(row.getBoundingClientRect().bottom<=top+1)low=i+1
   else high=i
 }
 const row=$('#m'+low)
 if(row&&lines[low])return {room:selected,id:lines[low][2],offset:row.getBoundingClientRect().top-top,scroll:thread.scrollTop}
}
function restoreMacReading(position){
 if(!position||selected!==position.room)return
 const thread=$('#messages')
 if(!thread)return
 const i=rooms[selected].messages.findIndex(line=>line[2]===position.id)
 const row=i>=0&&$('#m'+i)
 if(!row){thread.scrollTop=position.scroll;return}
 thread.scrollTop+=row.getBoundingClientRect().top-thread.getBoundingClientRect().top-position.offset
}
// A tap queued on the home page must not open the keyboard over the old
// surface. Keep a single focus request tied to this input and this visit.
// During a turn Android can deliver a full landscape frame before the
// resized IME frame. Arm the CSS constraint in portrait, before that frame.
function allowForLandscape(shortSide){
 app.style.setProperty('--rotated-draft',Math.max(116,Math.round(shortSide*.36))+'px')
 app.setAttribute('data-docked','')
}
function clearLandscape(){
 app.style.removeProperty('--rotated-draft')
 app.removeAttribute('data-docked')
}
let stopWatchingDraft
function watchDraftSize(input){
 if(stopWatchingDraft||innerWidth>=480||innerHeight<=innerWidth)return
 const width=innerWidth,full=innerHeight
 let timer
 const stop=()=>{
   clearTimeout(timer)
   clearLandscape()
   window.removeEventListener('resize',size)
   input.removeEventListener('blur',stop)
   stopWatchingDraft=undefined
 }
 const size=()=>{
   if(innerWidth===width){
     if(innerHeight>=full-84){
       clearLandscape()
       return
     }
     allowForLandscape(width)
   }else if(!app.hasAttribute('data-docked')||innerWidth<480||innerHeight<width*.7||innerHeight>width+16){
     stop()
   }else if(!timer){
     // The IME may close during rotation. A missing second resize must
     // not constrain the room indefinitely. No delay before editing.
     timer=setTimeout(stop,1500)
   }
 }
 stopWatchingDraft=stop
 window.addEventListener('resize',size)
 input.addEventListener('blur',stop)
}
if(compactChat)root.addEventListener('focusin',event=>{
 if(event.target.id==='draft'&&typeof window.MaguaNative?.chatFrame==='function')watchDraftSize(event.target)
})
let openingDraft,releaseSpace
function clearSpace(){
 stopWatchingDraft?.()
 releaseSpace?.()
}
function withinDraft(input,request){
 if(request===true)return true
 const b=input.getBoundingClientRect()
 return request&&request.x>=b.left&&request.x<b.right&&request.y>=b.top&&request.y<b.bottom
}
// The IME surface can be drawn while Chromium still displays the previous
// full-height frame. Stage only an explicitly requested quick-entry field,
// then give control back to adjustResize at its first real size change.
function stageDraft(pending,request){
 if(!withinDraft(pending.input,request))return
 pending.focus=true
 const height=innerHeight,width=innerWidth
 const wide=width>=480&&height>=260&&height<=496&&width>height
 if(pending.staged||(!wide&&(height<width||height<420)))return
 pending.staged=true
 // The first IME show can take longer than 1.2s even for an empty draft.
 // Ignore early resize notifications until the viewport actually changes.
 const resized=()=>{
   if(innerHeight!==height||innerWidth!==width)restore()
 }
 // During IME handover the first tap can still belong to the WebView.
 // A press on the empty strip below this room must not blur its editor.
 // Never capture an actual control or try to guess a missing character.
 const protect=e=>{
   if(releaseSpace!==restore||innerHeight!==height||e.composedPath()[0]!==root.host)return
   const point=e.touches?e.touches.length===1&&e.touches[0]:e
   if(point&&point.clientY>=app.getBoundingClientRect().bottom&&e.cancelable)e.preventDefault()
 }
 const restore=()=>{
   if(releaseSpace!==restore)return
   releaseSpace=undefined
   if(wide)clearLandscape()
   else app.style.removeProperty('max-height')
   window.removeEventListener('resize',resized)
   window.removeEventListener('maguaDraftImeCancelled',restore)
   root.host.removeEventListener('touchstart',protect,true)
   root.host.removeEventListener('mousedown',protect,true)
   pending.input.removeEventListener('blur',restore)
   clearTimeout(pending.timer)
 }
 releaseSpace=restore
 window.addEventListener('resize',resized)
 window.addEventListener('maguaDraftImeCancelled',restore)
 root.host.addEventListener('touchstart',protect,{capture:true,passive:false})
 root.host.addEventListener('mousedown',protect,true)
 pending.input.addEventListener('blur',restore)
 // Leave room for the docked keyboard and its candidates. The actual
 // keyboard height wins on resize. Floating keyboards may never resize.
 if(wide)allowForLandscape(height)
 else app.style.maxHeight=Math.round(height*.54)+'px'
 pending.restore=restore
 // If a direct tap arrives after the native frame request, let the resized
 // layout paint concurrently. Do not serialize a second native round trip.
 if(pending.submitting){
   pending.paint=new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
 }
}
function focusDraft(request=true){
 const input=$('#draft')
 if(!input||!expanded||closed||modal.open||document.hidden||!foreground)return
 if(openingDraft?.input===input){
   stageDraft(openingDraft,request)
   return
 }
 if(!withinDraft(input,request))return
 input.focus({preventScroll:true})
}
async function presentDraft(input){
 const pending=openingDraft={input,focus:false}
 const requestFocus=e=>{
   if(openingDraft!==pending||(e.touches?e.touches.length!==1:e.button!==0))return
   stageDraft(pending,true)
   if(e.cancelable)e.preventDefault()
 }
 // The touch can start on the old home surface. WebView may then send
 // the compatibility mousedown to the newly mounted field before commit.
 input.addEventListener('touchstart',requestFocus,{passive:false})
 input.addEventListener('mousedown',requestFocus)
 try{
   await styled
   if(openingDraft!==pending||!input.isConnected)return
   // The caller can hand off a tap from the old landing page on this turn.
   await Promise.resolve()
   pending.submitting=true
   if(await call('chatFrame')==='hidden')pending.focus=false
   else if(pending.paint&&pending.focus&&openingDraft===pending)await pending.paint
 }catch{
   // A missing frame signal must not strand an otherwise editable draft.
 }finally{
   input.removeEventListener('touchstart',requestFocus)
   input.removeEventListener('mousedown',requestFocus)
   if(openingDraft===pending){
     openingDraft=undefined
     if(pending.focus&&input.isConnected&&input===$('#draft')&&root.activeElement!==input)focusDraft()
   }
   if(pending.restore&&releaseSpace===pending.restore){
     // Floating keyboards can leave the viewport unchanged. Limit the
     // reservation only, without delaying focus or composition.
     if(root.activeElement===input)pending.timer=setTimeout(pending.restore,3000)
     else pending.restore()
   }
 }
}
root.addEventListener('pointerdown',e=>{
 if(openingDraft&&e.target!==openingDraft.input){
   openingDraft.focus=false
   clearSpace()
   openingDraft.staged=false
 }
},true)
// Unfolding a phone can expose the side list without leaving the room.
// Mount it separately so the active textarea, selection and IME survive.
const narrowRoom=compactChat?window.matchMedia('(max-width:760px), (max-height:520px)'):null
function restoreInbox(){
 if(!closed&&expanded&&!narrowRoom.matches&&!$('#inbox')){
   app.insertAdjacentHTML('afterbegin',rail()+inbox())
   list()
 }
}
narrowRoom?.addEventListener('change',restoreInbox)
function render(anchor,restoreCaret=false){
 clearSpace()
 openingDraft=undefined
 composing=false
 compositionDraft=undefined
 if(expanded&&local&&selected&&foreground&&!document.hidden&&local.read(selected,rooms[selected]))save()
 speech.stop()
 app.className=expanded?'read':''
 const roomOnly=expanded&&narrowRoom?.matches
 app.innerHTML=(roomOnly?'':rail()+inbox())+body(anchor)
 list()
 const thread=$('#messages')
 const hit=anchor===undefined?null:$('#m'+anchor)
 if(hit)keepBottom=false
 const draft=$('#draft')
 if(local&&expanded&&draft){
   if(restoreCaret){
     const caret=local.caret(selected,draft.value)
     draft.setSelectionRange(caret,caret)
   }
   fitDraft(draft,undefined,true)
   if(restoreCaret&&resumeChat&&compactChat&&typeof window.MaguaNative?.chatFrame==='function'){
     resumeChat=false
     void presentDraft(draft)
   }
 }
 if(thread){
   if(hit){
     hit.scrollIntoView({block:'center',behavior:'instant'})
     if(compactChat)hit.classList.add('marked')
     else hit.animate([{background:'#f9d58c'},{}],1600)
   }else thread.scrollTop=thread.scrollHeight
   if(local&&expanded){
     keepBottom=!hit
     viewportHeight=thread.clientHeight
     viewportWidth=thread.clientWidth
     positionLatest(thread)
     thread.addEventListener('scroll',()=>{
       if(thread.clientHeight!==viewportHeight)return
       keepBottom=thread.scrollHeight-thread.scrollTop-thread.clientHeight<24
       positionLatest(thread)
     })
   }
 }
 followSize?.disconnect()
 if(thread&&expanded)followSize?.observe(thread)
}
function settings(id){
 if(people[id]?.guest)return sheet('群成员','这位好友来自另一台设备。群聊只带来了姓名和作品名。')
 const p=people[id],r=rooms[id]
 const bg='<label>这段聊天的背景<select class="field" id="bg">'+Object.entries(bgNames).map(([key,n])=>'<option value="'+key+'" '+(r.bg===key?'selected':'')+'>'+n+'</option>').join('')+'</select></label>'
 if(group(id))return sheet('群聊设置','<label>群名<input class="field" id="roomName" maxlength="40" value="'+safe(r.name)+'"></label>'+bg+
  btn('apply:'+id,'保存群名和背景','primary wide')+
  '<b>群成员 · '+r.members.length+' 位好友</b>'+
  r.members.map(k=>btn('person:'+k,avatar(k)+safe(captionFor(k))+' · 《'+safe(people[k].book)+'》','option')).join('')+
  btn('regroup:'+id,'另选成员开新群','tint wide')+'<small>原群和消息都会保留，新群从空白对话开始。成员看不到原群记录和其他私聊。</small>')
 sheet('好友设置','<div class="row">'+avatar(id,'lg')+'<div class="fill"><h2>'+safe(names[id])+'</h2><small>《'+safe(p.book)+'》 · 独立好友</small></div>'+
  btn('portrait:'+id,'换头像','tint')+'</div>'+
  btn('card:'+id,'人设与我们的关系'+(r.card?.relationship?' · '+safe(r.card.relationship):''),'wide tint')+
  '<label>好友备注<input class="field" id="remark" maxlength="32" placeholder="仅自己可见，不改变原著名字" value="'+safe(r.remark)+'"></label>'+
  (p.book==='原创角色'?bg+'<div hidden>':mobile?bg+'<details class="advanced"><summary>阅读进度 · 第 '+p.chapter+' 章</summary>':'')+
  '<div class="pane"><div class="row"><b class="fill">原著记忆</b><small>共 '+p.max+' 章</small></div><progress max="'+p.max+'" value="'+p.chapter+'"></progress>'+
  '<b>读到第 '+p.chapter+' 章</b><small id="tomorrow"></small></div>'+
  '<label>当前章节<input class="field" id="progress" type="number" min="1" max="'+p.max+'" value="'+p.chapter+'"></label>'+
  '<label>最多读到第几章<input class="field" id="limit" type="number" min="1" max="'+p.max+'" value="'+(p.limit||p.max)+'"></label>'+
  '<small>回退会另开一段空白私聊，保留旧对话和原有群聊。新私聊不会继承原先的约定。</small>'+
  '<label>每天多读几章<input class="field" id="rate" type="number" min="0" max="100" value="'+p.rate+'"><small>填 0 可暂停。只增加他在原著里知道的事。</small></label>'+
  (p.book==='原创角色'?'</div>':mobile?'</details>':bg)+'<div class="row">'+btn('memory:'+id,'查看记忆','lite fill')+btn('apply:'+id,'保存设置','primary fill')+'</div>'+(p.book==='原创角色'?'':'<small>每天按北京时间推进，读完整本后停止。原著只留在本机。</small>'))
 $('#rate').oninput=()=>{$('#tomorrow').textContent=Number($('#rate').value)>0?'明天读到第 '+Math.min(p.max,$('#limit').valueAsNumber,$('#progress').valueAsNumber+Number($('#rate').value))+' 章，后面的事先不告诉他。':'暂停阅读，保留当前进度。'}
 $('#progress').oninput=$('#limit').oninput=$('#rate').oninput
 $('#rate').oninput()
}
function groupForm(previous){
 sheet(previous?'另选成员开新群':'发起群聊','<label>群名<input id="groupName" class="field" placeholder="给这次相遇起个名字" maxlength="28" value="'+safe(previous?previous.name.slice(0,22)+' · 新群':'')+'"></label><b>从通讯录里选朋友</b>'+
 Object.entries(people).filter(([key,p])=>visible(key)&&!p.guest).map(([k,p])=>'<label class="option"><input type="checkbox" name="invite" value="'+k+'" '+(previous?.members.includes(k)?'checked':'')+'>'+avatar(k)+'<span>'+safe(names[k])+'<small>《'+safe(p.book)+'》 · 第 '+p.chapter+' 章</small></span></label>').join('')+
 '<small>同一人可以有多段关系。群里只看得到加入后发出的消息，个人私聊不会带进来。</small>'+btn('createGroup','邀请进群','primary wide'))
}

const examples=[
 ['灯火渡','第一章 雨落\n裴舟说：“到对岸之前，先把这盏灯看好。”\n阿宁问：“下雨也能渡河吗？”\n第二章 旧信\n裴舟看见桥下压着一封没有署名的信。\n第三章 对岸\n裴舟把信交给阿宁。'],
 ['北纬三十度','第一章 归途\n岑夏说：“我从很远的地方回来，想拍下这里最后一班渡船。”\n南乔问：“你还记得回家的路吗？”\n第二章 黎明\n岑夏把相机交给了南乔。'],
 ['枕河记','第一章 故人\n沈砚说：“这一局棋，我已等了十年。”\n裴舟问：“你也要去下棋吗？”']
]
function editCard(key='',draft){
 if(key&&(!people[key]||group(key)))throw Error('请从单个好友打开人设')
 const card=draft?.card||rooms[key]?.card||{universe:key?'canon':'au'}
 const field=(k,[label,max,hint])=>{
   const value=safe(card[k]),attrs=' class="field" id="rel-'+k+'" maxlength="'+max+'" placeholder="'+hint+'"'
   return '<label>'+label+(max>=300?'<textarea rows="'+(k==='persona'?4:2)+'"'+attrs+'>'+value+'</textarea>':'<input'+attrs+' value="'+value+'">')+'</label>'
 }
 sheet(key?'人设与我们的关系':'认识一位朋友',
  (key?'<b>'+safe(names[key])+'</b>':btn('pickCard',window.MaguaNative?.personaDocx?.()?'从 TXT、JSON 或 DOCX 读取人设':'从 TXT 或 JSON 读取人设','tint wide')+
   '<label>好友名字<input class="field" id="cardName" maxlength="24" placeholder="好友如何自称" value="'+safe(draft?.name)+'"></label>')+
  (draft?'<small>已读取，检查或修改内容后再保存。不会读取工具、系统指令等扩展字段。</small>':'')+
  Object.entries(fields).map(([k,spec])=>field(k,spec)).join('')+
  '<label>世界设定<select class="field" id="universe"><option value="au">平行设定，不引用原著摘录</option><option value="canon" '+(card.universe==='canon'?'selected':'')+'>跟随已读原著</option></select></label>'+
  '<label class="option"><input type="checkbox" id="dialogue" '+(card.dialogue!==false?'checked':'')+'>只说对话，用第二人称，不写旁白</label>'+
  '<small>仅用于这段私聊。登录后随账号同步，接话时会把设定发给所选模型。暂停词在本机匹配，发送后需重新开启接话。</small>'+
  btn('saveCard:'+key,key?'保存关系':'添加并聊天','wide primary')+
  (key&&rooms[key].card?btn('askClear:'+key,'移除这份人设','wide lite'):''))
}
async function saveCard(key){
 const name=key?names[key]:$('#cardName').value.trim()
 if(!name||name.length>24)throw Error('请输入 24 字以内的好友名字')
 const card=privateCard({...Object.fromEntries(Object.keys(fields).map(k=>[k,$('#rel-'+k).value])),universe:$('#universe').value,dialogue:$('#dialogue').checked})
 if(!key&&!card.persona)throw Error('写下角色性格或导入一份人设即可开始')
 checkSize(card)
 if(!key){
   const hash=await sourceId(['原创角色'])
   if(closed)return
   key=makeId()
   people[key]={book:'原创角色',name,chapter:1,max:1,day:today(),rate:0,sourceId:hash,art:'lan'}
   names[key]=name
   rooms[key]=newRoom(name,[key])
 }
 rooms[key].card=card
 rooms[key].changed=Date.now()
 save();go(key);await flush()
}
function add(){
 incoming=null
 sheet('添加朋友',btn('card','手写或导入人设','wide primary')+'<small>已有角色卡？可以跳过选书，直接认识一位朋友。</small><label>选择一本书<select class="field" id="book"><option value="file">导入我的 TXT…</option>'+
  examples.map(([title],i)=>'<option value="'+i+'">试读 · '+title+'</option>').join('')+'</select></label>'+
  '<div id="upload">'+btn('file',icon('book')+'选择小说 TXT','wide tint')+'<small>2 MB 内的 UTF-8 文本。只在本机读取。</small></div>'+
  '<small id="source"></small><label>想和谁聊天？<input class="field" id="name" maxlength="40" placeholder="输入角色名或选择下面的名字"></label><div class="row actions" id="suggest"></div>'+
  (mobile?'<details class="advanced"><summary>阅读进度 · 默认从第 1 章开始</summary>':'')+
  '<label>从第几章的记忆开始<input class="field" id="chapter" type="number" min="1" value="1"></label>'+
  '<label>每天多读几章<input class="field" id="daily" type="number" min="0" max="100" value="0"><small>0 表示暂停，可随时调整。</small></label>'+
  (mobile?'</details>':'')+
  '<small>同名角色也分别保存。只在你确认时把本次聊天用到的摘录发给模型。</small>'+btn('confirmAdd','添加并聊天','primary wide'))
 $('#book').onchange=()=>{
   const value=$('#book').value
   incoming=null
   $('#upload').hidden=value!=='file'
   $('#source').textContent=$('#suggest').textContent=$('#name').value=''
   $('#chapter').value=1
   if(value!=='file')prepare(...examples[Number(value)])
 }
 if(mobile){$('#book').value='0';$('#book').onchange()}
}
function prepare(title,text){
 const parts=chapters(text)
 const names=suggestions(parts)
 incoming={title:title.slice(0,100)||'未命名作品',parts,names}
 $('#source').textContent='《'+incoming.title+'》 · 共 '+parts.length+' 章'
 $('#chapter').max=parts.length
 $('#suggest').innerHTML=names.map((name,i)=>btn('choose:'+i,safe(name),'lite')).join('')
}
async function readFile(){
 const raw=await call('pick')
 if(!raw||closed)return
 const {name,text}=JSON.parse(raw)
 if(!/\.txt$/i.test(name))throw Error('请选择小说 TXT')
 return [name.slice(0,-4),text]
}
function checkSize(extra){
 if(new TextEncoder().encode(JSON.stringify(db)+JSON.stringify(extra)).length>7900000)throw Error('本机角色空间容量不足，请选择较短的作品或较小的头像')
}
async function confirmAdd(){
 const name=$('#name').value.trim(),chapter=Number($('#chapter').value)
 if(!incoming||!name)throw Error('请先选一本书，再填写角色名')
 const {parts,title}=incoming
 if(!Number.isInteger(chapter)||chapter<1||chapter>parts.length)throw Error('请填写书中已有的章节序号')
 const rate=$('#daily').valueAsNumber
 if(!Number.isInteger(rate)||rate<0||rate>100)throw Error('每天阅读章数请填 0 到 100 的整数')
 const hash=await sourceId(parts)
 if(closed)return
 if(!sources[hash])checkSize(parts)
 const key=makeId()
 sources[hash]=parts
 people[key]={book:title,name,chapter,max:parts.length,day:today(),rate,sourceId:hash,art:['pei','lan','shen'][Object.keys(people).length%3]}
 names[key]=name
 rooms[key]=newRoom(name,[key])
 incoming=null
 save();go(key);await flush()
}
function refreshDay(){
 let changed=false
 for(const p of Object.values(people))if(!p.guest&&advance(p))changed=true
 if(changed)save()
 return changed
}
function myStickers(){
 const starred=albumEntries(state.album).filter(item=>item.star)
 const mine=starred.map(item=>btn('stamp:'+item.id,'<img class="stamp" alt="" src="'+item.image+'"><small>'+safe(item.name)+'</small>','tileSticker',item.name)).join('')
 sheet('发表情包',(compactChat?btn('expandDraft',icon('pen')+'展开编辑','option'):'')+'<div class="row"><b class="fill">我的收藏</b>'+btn('newStamp','从图片添加','tint')+'</div>'+
  (mine?'<div class="stickers">'+mine+'</div>':'')+
  '<small>点一下发送。点聊天气泡中的图片可管理收藏。不会发出输入框里的草稿。</small>'+
  '<b>常用表情</b><div class="stickers">'+stickers.map((line,i)=>btn('postSticker:'+i,sticker(line),'tileSticker',line)).join('')+'</div>')
}
function growthPanel(key,offset=0){
 const r=rooms[key]
 if(!r||group(key))throw Error('仅限私聊')
 const context=relationship(r)
 const feedback=recentFeedback(r,context)
 const pace=[conversationPace(r,context),listeningStyle(r,context),feedback?'':supportStyle(r,context)].filter(Boolean).join(' ')
 const facts=context.facts.slice().reverse()
 const details='<details class="advanced"><summary>记忆怎样使用</summary><small>仅此好友使用。每次最多选 8 条相关记忆，在本机整理。忘记后，这句原话和紧接着的角色回复不再作为聊天上下文提供。聊天记录保留，手写记忆单独修改。</small></details>'
 const learned=feedback?'<section class="paceNote"><b>最近的聊天习惯</b><p>'+(feedback.writing?'写作卡住时':'遇到烦心事时')+
   (feedback.mode==='help'?'，一起想一个小办法。':'，先听你说，不急着出主意。')+
   '</p><small>'+(feedback.corrected?'上次你想先说完。这次想一起想办法，随时告诉我。':'根据你最近的反馈临时调整，随时听你的。')+'</small><div class="row">'+btn('origin:'+key+':'+feedback.id,'查看依据','lite')+
   btn('dropFeedback:'+key+':'+feedback.id,'不再参考','lite')+'</div></section>':''
 const note=pace?'<section class="paceNote"><b>'+(feedback?'聊天节奏':'最近的聊天习惯')+'</b><p>'+safe(pace)+'</p><small>你的明确要求优先。关闭自动记忆后停止调整。</small></section>':''
 const intro='<p>只从这段私聊里你新发的话记下称呼、喜好、约定、聊天习惯和写作近况。根据最近几次对话调整回复长短和追问频率。</p>'
 if(!r.learning)return sheet('我们一起记下的事',intro+details+btn('learn:'+key,'从现在开始记住','wide primary')+btn('memory:'+key,'返回角色记忆','wide'))
 const filter=facts.length?'<input class="field" id="factSearch" type="search" placeholder="搜记忆、称呼或约定" aria-label="搜索这位好友的记忆" autocomplete="off"><small id="factCount" role="status"></small>':''
 const kinds=['全部',...new Set(facts.map(f=>f.kind))]
 let kind='全部'
 const categories=kinds.length>2?'<div class="factKinds" aria-label="按内容筛选">'+kinds.map((name,i)=>'<button type="button" data-kind="'+i+'" aria-pressed="'+(!i)+'">'+safe(name)+'</button>').join('')+'</div>':''
 const manage='<details class="advanced"><summary>关闭自动记忆</summary><p>清空自动记忆并停止调整聊天习惯，保留聊天记录和手写记忆。再开启时只从新消息开始。</p>'+btn('learn:'+key,'确认关闭并清空自动记忆','wide lite')+'</details>'
 sheet('我们一起记下的事',filter+categories+learned+'<div id="factResults"></div>'+note+details+manage+btn('memory:'+key,'返回角色记忆','wide'))
 const input=$('#factSearch')
 const draw=page=>{
   const query=input?.value.trim().toLowerCase()||''
   const behavior=$('#overlay [data-act^="dropFeedback:"]')?.closest('.paceNote')
   if(behavior)behavior.hidden=!!query||kind!=='全部'
   const matched=facts.filter(f=>(kind==='全部'||f.kind===kind)&&(!query||(f.kind+' '+f.text).toLowerCase().includes(query)))
   const start=Math.min(Number(page)||0,Math.max(0,Math.floor((matched.length-1)/24)*24))
   const records=matched.slice(start,start+24)
   const content=records.map(f=>'<div class="'+(mobile?'factEntry':'pane')+'"><small>'+f.kind+' · 第 '+(f.index+1)+' 条消息</small><p>'+safe(f.text)+'</p><div class="row">'+
     btn('origin:'+key+':'+f.id,'看原话','lite')+btn('correctFact:'+key+':'+f.id,'更正','lite')+btn('forgetFact:'+key+':'+f.id,'忘记','lite')+'</div></div>').join('')
   const pages=(start>0?btn('growth:'+key+':'+(start-24),'较新的记忆','wide lite'):'')+
     (start+24<matched.length?btn('growth:'+key+':'+(start+24),'更早的记忆','wide lite'):'')
   const empty=r.forgotten?.length?'目前没有自动记忆。已忘记的内容不会再用于接话。':'开启后，聊到称呼、喜好或写作进度时，会在这里显示。'
   $('#factResults').innerHTML=(content||(query?'<p>没有匹配的记忆，试试其他词。</p>':'<p>'+empty+'</p>'))+pages
   if(input)$('#factCount').textContent=(query||kind!=='全部'?'匹配 '+matched.length+' 条':'共 '+facts.length+' 条')+' · 仅限这位好友'
 }
 draw(offset)
 if(input)input.oninput=()=>draw(0)
 const tabs=$('.factKinds')
 if(tabs)tabs.onclick=e=>{
   const target=e.target.closest('button[data-kind]')
   if(!target)return
   kind=kinds[Number(target.dataset.kind)]
   for(const item of tabs.children)item.setAttribute('aria-pressed',String(item===target))
   draw(0)
 }
 $('#factResults').onclick=e=>{
   const action=e.target.closest('button')?.dataset.act
   if(!action?.startsWith('growth:'))return
   e.stopPropagation()
   draw(action.split(':')[2]);modal.scrollTop=0
 }
}
function memory(key){
 const p=people[key],lines=storyEvidence(state,key)
 sheet('角色知道什么','<b>'+safe(captionFor(key))+(p.book==='原创角色'?' · 原创角色':' · 读到第 '+p.chapter+' 章')+'</b>'+
  btn('growth:'+key,'我们一起记下的事 · '+(rooms[key].learning?growth(rooms[key]).length+' 条':'开启自动记忆'),'wide tint')+
  (rooms[key].card?.universe==='au'?'<p>这段私聊使用独立设定，不引用原著。</p>':p.book==='原创角色'?'<p>按这位朋友的人设和你们聊过的事接话。</p>':sources[p.sourceId]?'<small>只从已读章节筛选这位好友亲历或听说的片段，最多 8 条。自动判断可能遗漏或有误，发送前可检查。</small>'+
    (lines.map((s,i)=>'<div class="pane"><small>第 '+s.chapter+' 章 · '+s.kind+'</small>'+safe(s.quote)+
      btn('evidence:'+i,'核对原文与整理笔记','wide lite')+'</div>').join('')||'暂未找到能确认这位好友知情的片段。'):
    '<p>这台设备没有原著。重新选择同一份 TXT 才能读取摘录。</p>'+btn('attach:'+key,'选择原著 TXT','wide tint'))+
    '<label>只让这位好友记住<textarea id="memo" class="field" rows="4" maxlength="1200" placeholder="例如，每周五见面。可以随时改正，清空后保存即可忘记。">'+safe(rooms[key].memo)+'</textarea></label>'+
    btn('rememberNote:'+key,'保存长期记忆','wide primary')+
    '<small>仅限这段私聊。请求回复前可检查，群聊不使用。</small>'+
    btn('promises:'+key,'记住我们说过的话'+(memorySuggestions(rooms[key]).length?' · 有建议':''),'wide tint')+btn('person:'+key,'好友设置','wide'))
 evidencePage={key,lines,room:rooms[key],source:sources[p.sourceId]}
}
function showEvidence(index){
 const page=evidencePage,hit=page?.lines[index]
 if(!hit||page.key!==selected||page.room!==rooms[selected]||page.source!==sources[hit.source]||
    !visible(selected)||!storyEvidence(state,selected).some(e=>e.source===hit.source&&e.chapter===hit.chapter&&
      e.start===hit.start&&e.quote===hit.quote&&e.kind===hit.kind))throw Error('原文已变化，请重新查看')
 if($('#memo')?.value!==(page.room.memo||''))throw Error('请先保存手写记忆，再核对原文')
 const chapter=page.source[hit.chapter-1]
 const start=Math.max(0,hit.start-60),end=Math.min(chapter.length,hit.end+60)
 sheet('核对原文','<b>'+safe(people[selected].book)+' · 第 '+hit.chapter+' 章 · '+hit.kind+'</b>'+
    '<div class="pane">'+safe(chapter.slice(start,hit.start))+'<mark>'+safe(hit.quote)+'</mark>'+safe(chapter.slice(hit.end,end))+'</div>'+
    '<small>前后文只供你核对。笔记只摘录高亮原句，不含聊天和手写记忆。</small>'+
    btn('notePreview:'+index,'让'+safe(nickname(selected))+'整理这句','wide primary')+btn('memory','返回角色记忆','wide'))
 evidencePage=page
}
function previewNote(index){
 const page=evidencePage
 if(!page||page.key!==selected||!visible(selected)||page.room!==rooms[selected])throw Error('请重新选择原文')
 const note=notes.preview(state,selected,page.lines[index])
 const html='<p>只允许本次导出一份笔记。由你选择保存位置，不调用模型，不修改书稿。</p>'+
   '<b>'+safe(note.name)+'</b><div class="pane">'+safe(note.text).replaceAll('\n','<br>')+'</div>'+
   btn('approveNote:'+note.id,'允许一次并选择保存位置','wide primary')+btn('memory','取消','wide')
 modal.querySelector('.head h2').textContent='确认这份笔记'
 modal.querySelector('.stack').innerHTML=html+'<small id="issue" role="alert" hidden></small>'
 modal.scrollTop=0
}
function paceLabel(){
 if(syncHold)return '接话暂停'
 const option=natural.settings(selected)
 if(!option)return '开启接话'
 if(!option.left)return '次数用完'
 return '自动 · '+option.left
}
function setPaceLabel(){
 const btn=$('[data-pace]')
 if(btn)btn.textContent=paceLabel()
 const hold=$('#holdTurn')
 if(hold)hold.hidden=!natural.settings(selected)?.listening
}
function interrupt(){
 natural.interrupt()
 $('#incoming')?.remove()
 setPaceLabel()
}
function showIncoming(room){
 const thread=$('#messages')
 if(!thread)return
 const i=room.messages.length-1
 thread.querySelector('.empty')?.remove()
 thread.insertAdjacentHTML('beforeend',message(room.messages[i],i,room,group(selected),new Map(room.media)))
 if(!mobile||keepBottom)thread.scrollTop=thread.scrollHeight
 else{
   const jump=$('#latestLine')
   jump.textContent='有新消息'
   positionLatest(thread)
 }
}
function sent(){
 if(syncHold){notice('消息已存本机。'+syncHold);return}
 if(selected&&!natural.settings(selected)&&!pausedNow.has(selected)&&apiKey===storedModel){
   restoreAutomatic(selected)
 }
 const option=natural.settings(selected)
 if(option?.left){
   const waiting=natural.sent(selected,rooms[selected])===false
   setPaceLabel()
   if(waiting){
     if(!option.listening)notice('这条已记在聊天里，对方不会接话')
   }else if(drafts[selected]?.trim()||composing)natural.typing(selected,rooms[selected],true)
   return
 }
 if(option)notice('本次接话次数用完了，点「次数用完」可再开启')
 else if(rooms[selected].messages.length===1)notice('消息已保存，开启接话后会自动回复')
}
function available(id){
 return !syncHold&&!closed&&foreground&&id===selected&&!document.hidden&&!modal.open&&tab==='chat'&&!busy&&!replyControl
}
async function deliver(job){
 const {id,kind}=job,room=rooms[id]
 let appended=false
 const valid=()=>available(id)&&natural.current(job,room)&&room===rooms[id]&&!!apiKey
 if(!valid())return
 if(drafts[id]?.trim()||composing||(kind==='hello'&&$('#search')?.value))return
 try{
   await flush()
   if(!valid()||drafts[id]?.trim()||composing)return
   if(room.messages.length>=2000)throw Error('聊天已满，请先备份')
   const who=nextSpeaker(state,room)
   const range=provenance(room)
   const text=chatPrompt(state,id,who,replay(room,range),kind)
   const signal=natural.start(job,room)
   if(!signal)return
   setPaceLabel()
   const thread=$('#messages')
   if(thread&&expanded){
     thread.insertAdjacentHTML('beforeend','<div id="incoming" class="message"><div class="say"><small>'+safe(captionFor(who))+' 正在输入…</small><div class="bubble" id="partial" role="status"></div>'+btn('stopNatural','停止','tint')+'</div></div>')
     if(!mobile||keepBottom)thread.scrollTop=thread.scrollHeight
   }
   const stream=liveReply(value=>{
     if(signal.aborted||closed)return
     const node=$('#incoming #partial')
     if(node){node.textContent=visibleAnswer(value,true);if(keepBottom)thread.scrollTop=thread.scrollHeight}
   })
   const response=await call('modelStream',{key:apiKey,text,natural:true},stream.push,signal)
   if(!valid()||signal.aborted||chatPrompt(state,id,who,replay(room,provenance(room)),kind)!==text)return
   checkSize(response)
   const spoken=visibleAnswer(response).trim()
   if(!spoken)throw Error('没有收到可见回复')
   append(room,who,response,stream)
   room.messages.at(-1)[1]=spoken
   appended=true
   room.evidence[room.messages.at(-1)[2]]=range
    if(mobile&&expanded)local.read(id,room)
   $('#incoming')?.remove()
   natural.finish(job)
   showIncoming(room)
   list($('#search')?.value||'')
   save()
   if(kind==='reply')natural.idle(id,room)
   await flush()
 }catch(e){
   if(!closed&&natural.current(job,room)){
     pausedNow.add(id)
     $('#incoming')?.remove()
     natural.disable(id)
     notice('接话已暂停。你的消息仍在，检查网络和密钥后可重新开启。')
   }else if(!closed&&appended){
     natural.disable(id)
     notice('本机保存失败，已暂停接话，请先保留当前记录')
   }
 }finally{
   if(natural.current(job,room)){
     natural.finish(job)
     $('#incoming')?.remove()
   }
   if(!closed)setPaceLabel()
 }
}
function onForeground(event){
 foreground=event.detail===true
 onVisibility()
}
function onVisibility(){
 if(!foreground||document.hidden){openingDraft=undefined;interrupt();return}
 if(selected&&available(selected))natural.visit(selected,rooms[selected])
}
function replyOptions(forRoom=false){
 const here=forRoom&&!!selected&&!!rooms[selected]
 const keyField='<label>DeepSeek · '+safe(runtime.model)+'<input class="field" id="sessionKey" type="password" autocomplete="off" maxlength="256" placeholder="'+(apiKey?'已设置，留空沿用本次密钥':'输入本次使用的 API Key')+'"></label>'
 const persist=device?.supported?'<label class="vaultToggle"><input type="checkbox" id="keepChat" checked>本机保存密钥，之后自动接话</label><small>仅此账号的私聊和群聊。重新进入角色对话时重置次数，密钥不同步。</small>':''
 const keep=device?.supported?persist+'<small>DeepSeek 按用量计费。可在这里清除已保存的密钥。</small>':'<small>密钥只在本次角色对话中使用，返回首页就清除。模型服务商按用量计费。</small>'
 if(!here)return sheet('接话与模型设置','<p>勾选保存后，在这台设备上进入好友或群聊即可接话。想暂停某一位，可在聊天里单独关闭。</p>'+keyField+keep+btn('sessionKey',device?.supported?'保存聊天设置':'本次使用','wide primary')+
   (apiKey||device?.saved?btn('clearSession','清除本机密钥并停止接话','wide lite'):''))
 if(syncHold)return sheet('接话已暂停','<p>'+safe(syncHold)+'。消息保留在本机，核对完成前不会发给模型。</p>'+
   (natural.settings(selected)?btn('endAuto','关闭这段聊天的自动接话','wide tint'):'')+btn('close','返回聊天','wide'))
 const auth=natural.settings(selected)
 const r=rooms[selected]
 const pending=r.messages.at(-1)?.[0]==='self'&&!r.forgotten?.includes(r.messages.at(-1)[2])&&!noReply(r.messages.at(-1)[1])
 const multi=group(selected)
 const choice=(value,label)=>'<option value="'+value+'" '+(auth?.minutes===value?'selected':'')+'>'+label+'</option>'
 const note=multi?'群内消息会发给模型。每次一人接话，优先选你点名的好友。':'仅使用本段近期消息、已读原著摘录和这位好友的记忆。'
 const previewText=chatPrompt(state,selected,nextSpeaker(state,r),replay(r,provenance(r)))
 const interval=multi?'':'<label>对方主动找我<select class="field" id="helloDelay">'+choice(0,'关闭')+choice(5,'5 分钟后')+choice(20,'20 分钟后')+choice(60,'1 小时后')+'</select></label>'
 const options='<div class="paceOptions"><label>本次最多接话<select id="replyLimit" class="field"><option value="5">5 次</option><option value="20" selected>20 次</option><option value="50">50 次</option></select></label>'+interval+'</div>'
 sheet('自然接话','<div class="paceIntro"><b>'+safe(nickname(selected))+'</b><small>连发合并回复。说「等我说完」后，可连发多条，点「说完了」再接话。'+note+'</small></div>'+
   (auth?btn('endAuto','关闭这段聊天的自动接话','wide tint'):'')+keyField+options+
    (!multi&&mobile?'<label class="vaultToggle" id="quietRow"><input type="checkbox" id="quietNight" '+(auth?.quiet?'checked':'')+'>夜间免打扰 · 22 点至次日 8 点</label>':'')+persist+
   (multi?'':'<small id="helloNote">主动来信仅本次在聊天页或列表生效。每封计一次，等你回应再来。</small>')+
   '<details class="advanced"><summary>查看会发给模型的内容</summary><small>内容随新消息、阅读进度和记忆更新。已发出的请求即使停止也可能计费。</small><pre>'+safe(previewText)+'</pre></details>'+
   (device?.supported?'<small>DeepSeek 按用量计费。可为每段聊天单独关闭。</small>':'<small>DeepSeek 按用量计费。返回首页清除临时密钥。</small>')+
   btn('enableNatural',pending?'开启并接上最后一句':'开启自然接话','wide primary')+
   (r.messages.length?btn('reply','只预览这一次回复','wide lite'):'')+
   (apiKey||device?.saved?btn('clearSession','清除本机密钥并停止全部接话','wide lite'):''))
 if(mobile&&!multi){
   const refresh=()=>{
     const idle=$('#helloDelay').value==='0'
     $('#quietRow').hidden=idle
     $('#helloNote').hidden=idle
   }
   $('#helloDelay').onchange=refresh
   refresh()
 }
}
async function enableNatural(){
 if(syncHold)throw Error(syncHold)
 let key=$('#sessionKey').value.trim()||apiKey
 if(!/^[!-~]{1,256}$/.test(key))throw Error('请先填写本次聊天使用的密钥')
 const room=rooms[selected]
 const limit=Number($('#replyLimit').value)
 const minutes=Number($('#helloDelay')?.value||0)
 if($('#keepChat')?.checked)key=await device.remember(key,limit,selected)
 else if(device?.saved&&device.automatic(selected))await device.remember(storedModel,device.limit,selected,true)
 pausedNow.delete(selected)
 if(apiKey!==key)natural.destroy()
 apiKey=key
 natural.enable(selected,room,limit,minutes,$('#quietNight')?.checked===true)
 natural.visit(selected,room)
 modal.close()
 modal.innerHTML=''
 setPaceLabel()
 if(room.messages.at(-1)?.[0]==='self')sent()
 if(!room.messages.length)render()
}
function requestReply(){
 if(!rooms[selected].messages.length)throw Error('先和好友说句话吧')
 const members=rooms[selected].members
 if(members.length===1)return preview(members)
 sheet('请谁接话？',members.map(k=>btn('speak:'+k,avatar(k)+safe(captionFor(k)),'wide option')).join('')+
  btn('pickSpeaker','自然接话 · '+safe(captionFor(nextSpeaker(state,rooms[selected]))),'wide tint')+
  btn('round','轮流聊一轮','primary wide')+'<small>每人一句。每次请求都可以检查内容或停下来。</small>')
}
function preview(queue){
 if(syncHold)throw Error(syncHold)
 const who=queue[0],room=rooms[selected]
 const range=provenance(room)
 const text=chatPrompt(state,selected,who,replay(room,range))
 waiting={who,queue,range,text,id:selected}
 sheet('请'+captionFor(who)+'回复','<small>DeepSeek · '+runtime.model+' · 按你的账号计费。只发送下方内容，密钥仅在这次进入角色对话期间使用。</small>'+
 '<details><summary>查看这次发给模型的内容</summary><pre id="context">'+safe(text)+'</pre></details>'+
 (!apiKey?'<label>DeepSeek API Key<input type="password" autocomplete="off" id="apiKey" class="field" maxlength="256"></label>':btn('forget','清除本次密钥','lite'))+
 (queue.length===1?'<label class="option"><input type="checkbox" id="follow"><span>接下来自动接话<small>仅限本次聊天。此后每发一条文字，按以上范围发送当时的上下文给 DeepSeek。最多额外 5 次，按次使用你的模型额度，可随时停。群里一次一人，优先选你提到的好友。</small></span></label>':'')+
 btn('generate','确认并请他回复','wide primary')+btn('close','只保留我的消息','wide'))
}
async function generate(){
 if(syncHold)throw Error(syncHold)
 const {who,queue,text,id,range}=waiting
 const follow=!!$('#follow')?.checked
 if(rooms[id]?.messages.length>=2000)throw Error('本段聊天已满，请先备份，换一段对话再继续')
 const room=rooms[id]
 if(id!==selected||chatPrompt(state,id,who,replay(room,provenance(room)))!==text)throw Error('刚才的对话已变化，请重新选择回复')
 const key=apiKey||$('#apiKey')?.value.trim()
 if(!key||!/^[!-~]{1,256}$/.test(key))throw Error('请检查 API Key')
 await flush()
 if(syncHold)throw Error(syncHold)
 if(closed||id!==selected||document.hidden)throw Error('已暂停接话，回到聊天后可手动请求')
 apiKey=key
 const control=new AbortController()
 replyControl=control
 sheet(captionFor(who)+'正在回复','<div id="partial" class="pane" role="status">正在想怎么回答…</div>'+btn('stopReply','停止回复','wide'))
 const stream=liveReply(text=>{
   const node=$('#partial')
   if(!node)return
   node.textContent=visibleAnswer(text,true)
   node.scrollTop=node.scrollHeight
 })
 let reply
 try{reply=await call('modelStream',{key,text},stream.push,control.signal)}
 finally{replyControl=undefined}
 if(closed||selected!==id||waiting?.text!==text)return
 if(control.signal.aborted)throw Error('已停止接话，未保存未完成的回复')
 checkSize(reply)
 const spoken=visibleAnswer(reply).trim()
 if(!spoken)throw Error('没有收到可见回复')
 append(room,who,reply,stream)
 room.messages.at(-1)[1]=spoken
 if(follow){natural.enable(id,room,5,0);natural.visit(id,room)}
 room.evidence[room.messages.at(-1)[2]]=range
 save();modal.close();render()
 await flush()
 if(queue.length>1)preview(queue.slice(1))
}
async function send(){
  if(composing){notice('请先确认输入法候选字');return}
 const text=drafts[selected]?.trim()
 if(!text)throw Error('先写点什么吧')
 checkSize(text)
 const r=rooms[selected]
 if(r.card?.stopWord===text){
   pausedNow.add(selected);natural.disable(selected)
   drafts[selected]='';save();render()
   if(device?.saved)await device.remember(storedModel,device.limit,selected,true)
   await flush();notice('已暂停接话。这条暂停词没有发送。');return
 }
 const old={time:r.time,changed:r.changed}
 append(r,'self',text)
  local?.attach(selected,r)
  local?.read(selected,r)
  local?.cursor(selected,0)
 drafts[selected]=''
 save()
 if(window.maguaBrowser){
   const input=$('#draft'),button=$('[data-act="send"]')
   input.readOnly=true
   button.disabled=true
   button.textContent='保存中…'
   try{
     await flush()
   }catch(e){
      local?.undo(selected,r.messages.at(-1)[2])
     r.messages.pop()
     Object.assign(r,old)
     drafts[selected]=text
     save()
     throw Error('尚未发送，文字留在输入框。请复制保留，检查浏览器空间后重试。')
   }finally{
     if(!closed)render()
   }
   if(!natural.settings(selected)?.left)return
 }else{
   const thread=$('#messages')
   if(mobile&&thread&&Number(thread.dataset.start)+thread.querySelectorAll('.message').length===r.messages.length-1){
     // Leave the live input in place so Android can keep the keyboard open for the next line.
     speech.stop()
     $('#draft').value='';fitDraft($('#draft'))
     $('.draftQuote')?.remove()
     $('.composer').classList.remove('quoting')
     thread.querySelector('.empty')?.remove()
     thread.insertAdjacentHTML('beforeend',message(r.messages.at(-1),r.messages.length-1,r,group(selected),new Map(r.media)))
     thread.scrollTop=thread.scrollHeight
     list()
   }else render()
   await flush()
 }
 return sent()
}
function archive(){
 imported=undefined
 sheet('好友备份与恢复','<p>把好友和群聊带到另一台设备，或留一份可以恢复的副本。</p>'+
 '<small>明文 JSON 包含昵称、头像、角色、已发消息、自动记忆设置、约定、自制表情图片、阅读进度与背景。请只交给自己的设备。原著 TXT、未发草稿、登录信息和模型密钥不在文件里。</small>'+
 (Object.keys(rooms).length?btn('exportFriends','导出好友备份','wide primary'):'')+btn('importFriends','选择备份文件','wide tint'))
}
function profile(){
 sheet('我的昵称与头像','<div class="row">'+avatar('self','lg')+btn('portrait','更换头像','tint')+btn('resetPic','恢复默认','lite')+'</div>'+
 '<label>聊天昵称<input class="field" id="myName" maxlength="30" placeholder="我" value="'+safe(state.nickname||'')+'"></label>'+
 '<small>'+(automatic?'昵称和头像随当前账号同步。':'昵称和头像随本机好友备份保存。')+'不影响市场笔名。</small>'+btn('setName','保存昵称','wide primary'))
}
function promises(id){
 const r=rooms[id]
 if(!r||group(id))throw Error('请选择一段私聊')
 const suggestions=memorySuggestions(r)
 const {hidden}=relationship(r)
 const rows=r.messages.map(([who,line,mid],index)=>({who,line,mid,index})).filter(x=>!hidden.has(x.mid)&&(suggestions.includes(x.mid)||r.pins?.includes(x.mid)||x.index>=r.messages.length-50))
 const row=({who,line,mid,index})=>'<label class="option"><input type="checkbox" name="memory" value="'+safe(mid)+'" '+(r.pins?.includes(mid)?'checked':'')+'><span>'+safe(names[who]+' · '+line.slice(0,300))+'</span></label>'
 sheet('记住我们说过的话','<small>最多勾选 12 条，每次回复可额外带上每条前 300 个字。取消勾选会移出约定，原消息仍然保留。约定仅用于这段私聊。</small>'+
 (suggestions.length?'<b>可能想记住的事</b><small>本机从你说过的话中找到的建议。选中并保存后才成为约定。</small>'+rows.filter(x=>suggestions.includes(x.mid)).reverse().map(row).join(''):'')+
 (rows.some(x=>!suggestions.includes(x.mid))?'<b>已选约定和最近消息</b>'+rows.filter(x=>!suggestions.includes(x.mid)).map(row).join(''):'')+
 btn('keep:'+id,'保存约定','wide primary'))
}
async function sync(){
 if(window.maguaPublicTest)return archive()
 if(!authenticated)return sheet('同步聊天','<p>请先回首页登录。未登录时的聊天保留在本机，与账号分开。</p>'+btn('home','回首页','primary wide'))
 await flush()
 remote=await service('list',{mode:'friend'})
 if(closed)return
 sheet('同步聊天',(selected?'<div class="pane"><b>'+safe(nickname(selected))+'</b><small>'+
  (group(selected)?'仅上传群名、成员姓名与作品名、已发送群消息。':'仅上传姓名、作品名及文件指纹、阅读进度、已发送消息。')+
  '不上传原著、草稿、头像、标记的约定、阅读上限和密钥。</small>'+btn('upload','同步这段聊天','primary wide')+(rooms[selected].link?btn('uploadCopy','另存为独立云端副本','wide'):'')+'</div>':'')+
  '<b>从其他设备接着聊</b><small>有不同版本时保留本机聊天，另存一份。</small>'+
  (remote.map((item,i)=>btn('download:'+i,icon('chat')+safe(item.name)+' · '+safe(item.title)+' · 第 '+item.rev+' 版','wide')).join('')||'<small>还没有同步过聊天。</small>'))
}
async function upload(copy=false){
 const r=rooms[selected],content=snapshot(state,selected)
 if(new TextEncoder().encode(JSON.stringify(content)).length>590000)throw Error('这段对话太长，本机聊天已保留')
 const ref=copy?null:r.link
 const link=await service('save',{content,doc:ref?.doc,base:ref?.rev||0})
 if(closed)return
 r.link=link;save();await flush()
 modal.close();notice('已同步到账号 · 第 '+link.rev+' 版')
}
async function download(item){
 const raw=await service('get',{mode:'friend',doc:item.doc,rev:item.rev})
 if(closed)return
 checkSize(raw)
 const key=restore(state,raw,item,makeId)
 const forked=rooms[key].forked
 delete rooms[key].forked
 updateNames();refreshDay();save();go(key);await flush()
 notice(forked?'两边有不同内容，已分别保留':'已打开账号里的聊天')
}

function pushPanel(){
 const key=$('#memo')?modal.querySelector('[data-act^="growth:"]')?.dataset.act.split(':')[1]:null
 returnPanel={nodes:[...modal.childNodes],top:modal.scrollTop,parent:returnPanel,key}
}
function popPanel(){
 const {nodes,top,key,parent}=returnPanel
 returnPanel=parent
 modal.replaceChildren(...nodes)
 if(key&&rooms[key]){
   const link=modal.querySelector('[data-act^="growth:"]')
   if(link)link.textContent='我们一起记下的事 · '+(rooms[key].learning?growth(rooms[key]).length+' 条':'开启自动记忆')
 }
 modal.scrollTop=top
 newPicture=undefined
}
async function act(a,k,i){
 switch(a){
  case 'message':return messageMenu(k)
  case 'earlier':return prependMessages()
  case 'latestLine':{
    const thread=$('#messages')
    thread.scrollTop=thread.scrollHeight
    keepBottom=true;positionLatest(thread)
    $('#latestLine').textContent='回到最新'
    return
  }
  case 'chatTools':{
    if(!compactChat||!selected)return
    const multi=group(selected)
    const tool=(action,glyph,label)=>btn(action,icon(glyph)+'<span>'+label+'</span>','chatTool')
    sheet('聊天工具','<div class="chatTools">'+tool('expandDraft','pen','写长消息')+
       tool('stickers','smile','表情包')+tool('pace','spark','自然接话')+
       (multi?tool('members','people','群成员'):tool('memory','leaf','角色记忆'))+
       tool('searchHere','search','查找消息')+tool('settings','dots','聊天设置')+'</div>')
    modal.classList.add('messageMenu')
    return
  }
  case 'searchHere':modal.close();return act('find')
  case 'exitFind':return go(selected)
  case 'matchPage':return list($('#search').value.trim(),Number(k))
  case 'expandDraft':return expandDraft()
  case 'unquote':local.select(selected,rooms[selected]);$('.draftQuote')?.remove();$('.composer').classList.remove('quoting');save();return
  case 'quote':{
    const r=rooms[selected]
    if(!local||k!==menuMessage||relationship(r).hidden.has(k)||!r.messages.some(m=>m[2]===k))return
    local.select(selected,r,k)
    save();modal.close();render()
    $('#draft').focus()
    const caret=local.caret(selected,$('#draft').value)
    $('#draft').setSelectionRange(caret,caret)
    return
  }
  case 'pinLine':{
    const r=rooms[selected]
    if(!r||group(selected)||menuMessage!==k||relationship(r).hidden.has(k)||!r.messages.some(line=>line[2]===k))return
    const pins=new Set(r.pins)
    if(pins.has(k))pins.delete(k)
    else if(pins.size>=12)throw Error('已记住 12 条，请先在记忆中取消一条')
    else pins.add(k)
    r.pins=r.messages.map(line=>line[2]).filter(id=>pins.has(id))
    save();await flush();modal.close();render();return
  }
  case 'card':return editCard(k)
  case 'pickCard':{
    const raw=await call('pick',{persona:true})
    if(!raw||closed||!modal.open||!$('#cardName'))return
    const file=JSON.parse(raw)
    const draft=parsePersona(file.docx===undefined?file.text:window.MaguaNative.readPersonaDocx(file.docx))
    if(mobile)pushPanel()
    return editCard('',draft)
  }
  case 'saveCard':return saveCard(k)
  case 'askClear':return sheet('移除人设？','<p>保留这段私聊、已记住的事和好友资料。</p>'+btn('clearCard:'+k,'确认移除','wide primary')+btn('card:'+k,'保留人设','wide lite'))
  case 'clearCard':
    if(!group(k)){delete rooms[k].card;rooms[k].changed=Date.now();save();go(k);await flush()}
    return
  case 'close':
    notes.revoke();evidencePage=undefined
    if($('#longText')){
      const el=$('#draft'),edit=$('#longText')
      el.value=edit.value
      el.setSelectionRange(edit.selectionStart,edit.selectionEnd)
      fitDraft(el);local.cursor(selected,edit.selectionStart)
      save();await flush()
    }
    if(returnPanel)return popPanel()
    if(fromPreferences){await flush();leave('settings');return}
    modal.close();modal.innerHTML='';newPicture=undefined;waiting=imported=null;return
  case 'back':
    if(local&&$('#draft')?.value){local.cursor(selected,$('#draft').selectionStart);save()}
    expanded=false;onlyHere=false;render();return
  case 'home':case 'old':await flush();leave(a);return
  case 'toggleCopies':{
    repairCopies()
    showCopies=!showCopies
    if(!showCopies&&folded.has(selected)){
      interrupt()
      selected=folded.get(selected)
    }
    expanded=false
    render()
    if(showCopies)notice('两份聊天都还在。已忘记的内容不会再用于共同记录的接话。')
    return
  }
  case 'open':go(k);return
  case 'filter':
    filter=k
    for(const item of root.querySelectorAll('.filters button'))item.classList.toggle('active',item.dataset.act==='filter:'+k)
    list($('#search').value.trim());return
  case 'chat':case 'friends':case 'discover':
    tab=a;expanded=false;onlyHere=false;filter='all';render();return
  case 'about':return sheet('关于与诊断','<b>模型与会话基础</b><div class="pane">DSH '+runtime.version+'<small>角色聊天 · 消息组装与会话序号 · 格式 '+runtime.format+'</small></div><small>当前模型 · '+runtime.model+'<br>电脑试填只在 Windows 联动测试窗口使用。</small>')
  case 'find':
    onlyHere=true;tab='chat';expanded=false;render()
    $('#search').placeholder='只查当前聊天'
    $('#search').focus();return
  case 'locate':{
    const index=Number(i)
    const hit=searchHits.find(entry=>entry.id===k&&entry.index===index)
    const room=rooms[k]
    const query=$('#search')?.value.trim()
    if(!hit||!query||!room||!visible(k)||room.messages[index]?.[2]!==hit.mid||
       room.messages[index][1].indexOf(query)!==hit.at||
       (onlyHere?k!==selected:relationship(room).hidden.has(hit.mid))){
      list()
      return notice('聊天记录已更新，请重新选择')
    }
    go(k,index)
    return
  }
  case 'add':return add()
  case 'file':{
    const result=await readFile()
    if(result)prepare(...result)
    return
  }
  case 'attach':{
    const result=await readFile()
    if(!result)return
    const parts=chapters(result[1]),hash=await sourceId(parts)
    if(hash!==people[k].sourceId)throw Error('这份原著和最初选择的版本不同，未替换')
    checkSize(parts)
    sources[hash]=parts;save();await flush();memory(k);return
  }
  case 'choose':$('#name').value=incoming.names[k];return
  case 'confirmAdd':return confirmAdd()
  case 'group':
    if(Object.keys(people).filter(id=>visible(id)&&!people[id].guest).length<2)return sheet('发起群聊','先添加至少两位朋友。'+btn('add','添加朋友','primary wide'))
    return groupForm()
  case 'regroup':return groupForm(rooms[k])
  case 'createGroup':{
    const ids=Array.from(modal.querySelectorAll('[name=invite]:checked'),x=>x.value)
    if(ids.length<2||ids.length>12)throw Error('请选择 2 到 12 位朋友')
    const key=makeId()
    rooms[key]=newRoom($('#groupName').value.trim()||ids.map(id=>names[id]).join('、').slice(0,38),ids)
    save();go(key);return flush()
  }
  case 'settings':case 'members':return settings(selected)
  case 'person':return settings(k)
  case 'archive':return archive()
  case 'exportFriends':{
    await flush()
    const result=await call('export',{name:'Magua-friends-'+today()+'.json',text:backup(state)})
    if(result){modal.close();notice('已交给系统导出，请妥善保管')}
    return
  }
  case 'importFriends':{
    const file=await call('pick')
    if(!file||closed)return
    const data=JSON.parse(file)
    if(!/\.json$/i.test(data.name))throw Error('请选择好友备份 JSON 文件')
    imported=openBackup(data.text,makeId)
    checkSize(imported)
    const list=Object.values(imported.rooms)
    const count=list.filter(r=>r.members.length===1).length
    return sheet('恢复为独立副本','<p>'+count+' 段私聊，'+(list.length-count)+' 个群聊</p><small>保留本机所有对话和未发草稿。再次导入会再创建一份。需要摘录时请重新选择同一份 TXT。</small>'+
      '<label class="row"><input type="checkbox" id="owner">同时使用备份中的个人资料</label>'+btn('confirmImport','确认恢复','wide primary'))
  }
  case 'confirmImport':{
    if(!imported)throw Error('请重新选择备份文件')
    const copy=imported
    imported=undefined
    if($('#owner').checked){
      state.nickname=copy.nickname;names.self=state.nickname||'我'
      if(!copy.pics.self)delete pics.self
    }else delete copy.pics.self
    Object.assign(people,copy.people);Object.assign(rooms,copy.rooms);Object.assign(pics,copy.pics)
    if(copy.album)Object.assign(state.album??={},copy.album)
    updateNames();refreshDay();repairCopies();save();modal.close();render();await flush();notice('已恢复为本机副本');return
  }
  case 'rememberNote':{
    if(!rooms[k]||group(k))throw Error('请选择私聊')
    rooms[k].memo=$('#memo').value.trim().slice(0,1200)
    save();await flush();modal.close();notice(rooms[k].memo?'这位好友会记住':'已清空这段长期记忆');return
  }
  case 'stickers':return myStickers()
  case 'newStamp':{
    const image=await call('portrait')
    if(!image||closed)return
    if(!imageOK(image))throw Error('请选择小一点的图片')
    checkSize(image)
    newPicture=image
    if(mobile)pushPanel()
    return sheet('添加到收藏','<img alt="表情预览" class="stamp" src="'+image+'"><label>表情名称<input id="stampTitle" class="field" maxlength="16" placeholder="例如，接住你了"></label>'+
     '<small>将保存方形静态图片。登录后图片会随账号同步，回复时模型只看到表情名称。</small>'+btn('saveStamp','添加到收藏','primary wide'))
  }
  case 'saveStamp':{
    if(!newPicture)throw Error('请重新选图')
    const name=$('#stampTitle').value.trim()
    if(!name)throw Error('请填写表情名称')
    const id=makeId(),album={...state.album,[id]:{image:newPicture,name,star:true}}
    albumEntries(album);state.album=album;newPicture=undefined;save();await flush();return myStickers()
  }
  case 'starMenu':{
    const item=state.album?.[k]
    if(!item)return
    return sheet(item.name,btn('stamp:'+k,'再发一次','wide primary')+
      btn('toggleStar:'+k,item.star?'取消收藏':'加入收藏','wide tint')+'<small>取消收藏后，已发出的图片仍留在原对话中。</small>')
  }
  case 'toggleStar':changeStar(state,k,!state.album[k].star);save();await flush();modal.close();render();return
  case 'stamp':{
    const r=rooms[selected],item=state.album?.[k]
    if(!item||!r)throw Error('请选择表情')
    const line=stickerName(item)
    checkSize(line);append(r,'self',line)
    ;(r.media??=[]).push([r.messages.at(-1)[2],k])
    local?.attach(selected,r)
    save();await flush();modal.close();render();return sent()
  }
  case 'growth':return growthPanel(k,i)
  case 'learn':{
    const room=rooms[k]
    if(!room||group(k))throw Error('仅限私聊')
    if(room.learning)stopLearning(room)
    else room.learning=room.messages.at(-1)?.[2]||'begin'
    save();await flush();return growthPanel(k)
  }
  case 'correctFact':{
    const room=rooms[k],old=growth(room).find(f=>f.id===i)
    if(!old)return growthPanel(k)
    return sheet('更正记忆','<p>'+safe(old.text)+'</p><label>以后请记住<textarea id="fixFact" class="field" rows="3" maxlength="96"></textarea></label>'+
      '<small>旧消息会留在聊天中，但不再带给模型。更正将加入手写长期记忆。</small>'+btn('fixFact:'+k+':'+i,'保存更正','primary wide'))
  }
  case 'fixFact':{
    const room=rooms[k],value=$('#fixFact').value.trim()
    if(!value||!growth(room).some(f=>f.id===i))throw Error('请填写新内容')
    const note=[room.memo,value].filter(Boolean).join('\n')
    if(note.length>1200)throw Error('请先精简手写记忆，原记忆未变')
    forget(room,i);room.memo=note;repairCopies();save();await flush()
    if(returnPanel?.key===k){
      popPanel()
      const draft=$('#memo')
      if(draft)draft.value=[draft.value,value].filter(Boolean).join('\n')
      return
    }
    return memory(k)
  }
  case 'dropFeedback':{
    if(recentFeedback(rooms[k])?.id!==i)return growthPanel(k)
    return sheet('不再参考这次反馈？','<p>保留原聊天。这次反馈和紧接着的角色回复会从自动接话的上下文中排除。</p>'+
      btn('forgetFact:'+k+':'+i,'确认不再参考','primary wide')+btn('growth:'+k,'取消','wide'))
  }
  case 'forgetFact':forget(rooms[k],i);repairCopies();save();await flush();return growthPanel(k)
  case 'origin':{
    const index=rooms[k].messages.findIndex(m=>m[2]===i)
    if(index<0)throw Error('找不到原话')
    go(k,index)
    if(!compactChat)$('#m'+index)?.classList.add('marked')
    return
  }
  case 'postSticker':{
    const line=stickers[Number(k)]
    if(!line||!rooms[selected])return
    checkSize(line)
    append(rooms[selected],'self',line)
    local?.attach(selected,rooms[selected])
    save();await flush();modal.close();render();return sent()
  }
  case 'promises':return promises(k)
  case 'keep':{
    const r=rooms[k]
    if(!r||group(k))throw Error('请选择私聊')
    const pins=Array.from(modal.querySelectorAll('[name=memory]:checked'),el=>el.value)
    const {hidden}=relationship(r)
    if(pins.some(mid=>hidden.has(mid)||!r.messages.some(m=>m[2]===mid)))throw Error('记忆已变化，请重新选择约定')
    if(pins.length>12)throw Error('最多选择 12 条')
    r.pins=r.messages.filter(m=>pins.includes(m[2])).map(m=>m[2]);save();await flush();modal.close();render();return
  }
  case 'resumeTurn':{
    const id=selected,r=rooms[id],last=r?.messages.at(-1)?.[2]
    if(composing||drafts[id]?.trim())return notice('输入框里还有内容，发完再接话')
    await flush()
    if(!closed&&foreground&&!document.hidden&&id===selected&&rooms[id]===r&&last===r.messages.at(-1)?.[2]&&
       !composing&&!drafts[id]?.trim()&&natural.resume(id,r))setPaceLabel()
    return
  }
  case 'pace':return replyOptions(true)
  case 'enableNatural':return enableNatural()
  case 'replies':return replyOptions()
  case 'sessionKey':{
    let next=$('#sessionKey').value.trim()||apiKey
    if(!/^[!-~]{1,256}$/.test(next))throw Error('请检查 API Key')
    if($('#keepChat')?.checked)next=await device.remember(next,device.limit||20)
    fromPreferences=false;natural.destroy();apiKey=next;if(selected)restoreAutomatic(selected);modal.close();modal.innerHTML='';render();notice('接话设置已保存');return
  }
  case 'clearSession':if(device?.saved)await device.forget();fromPreferences=false;natural.destroy();apiKey='';modal.close();modal.innerHTML='';render();notice('密钥已清除');return
  case 'me':return profile()
  case 'setName':{
    state.nickname=$('#myName').value.trim().slice(0,30)
    names.self=state.nickname||'我';save();await flush()
    if(fromPreferences){leave('settings');return}
    modal.close();render();return
  }
  case 'resetPic':delete pics.self;save();await flush();render();return profile()
  case 'portrait':{
    const image=await call('portrait')
    if(image&&!closed){
      checkSize(image);pics[k||'self']=image;save();render()
      if(k)settings(k);else profile()
      await flush()
    }
    return
  }
  case 'apply':
    if(people[k]){
      const rate=$('#rate').valueAsNumber
      if(!Number.isInteger(rate)||rate<0||rate>100)throw Error('请填 0 到 100 的整数')
      const p=people[k],chapter=$('#progress').valueAsNumber,limit=$('#limit').valueAsNumber
      if(!Number.isInteger(chapter)||!Number.isInteger(limit)||chapter<1||chapter>limit||limit>p.max)throw Error('请检查当前章节和阅读上限')
      if(chapter<p.chapter){
        const id=makeId()
        people[id]={...p,id,chapter,rate,limit,day:today()}
        names[id]=p.name
        rooms[id]=newRoom((p.name+' · 从第'+chapter+'章').slice(0,40),[id])
        rooms[id].bg=$('#bg').value
        save();go(id);await flush();notice('已另开私聊，原对话仍在列表中');return
      }
      rooms[k].remark=$('#remark').value.trim().slice(0,32)
      Object.assign(p,{chapter,limit,rate,day:today()})
    }
    if(group(k)){
      const name=$('#roomName').value.trim()
      if(!name||name.length>40)throw Error('请填写 1 至 40 个字的群名')
      rooms[k].name=name
    }
    rooms[k].bg=$('#bg').value
    save();await flush();modal.close();render();notice('设置已保存');return
  case 'evidence':return showEvidence(Number(k))
  case 'notePreview':return previewNote(Number(k))
  case 'approveNote':{
    if(closed||!modal.open||!visible(selected)||db.friends!==state)throw Error('请重新选择原文')
    const payload=notes.approve(k,state,selected)
    const result=await call('export',payload)
    if(closed)return
    modal.close()
    evidencePage=undefined
    notice(result?'已交给系统导出':'已取消导出')
    return
  }
  case 'memory':return memory(k||selected)
  case 'listen':return speech.read(rooms[selected].messages[Number(k)][1],$('[data-act="listen:'+k+'"]'),notice,call)
  case 'send':return send()
  case 'reply':return requestReply()
  case 'speak':return preview([k])
  case 'round':return preview(rooms[selected].members)
  case 'pickSpeaker':return preview([nextSpeaker(state,rooms[selected])])
  case 'generate':return generate()
  case 'endAuto':if(device?.saved)await device.remember(storedModel,device.limit,selected,true);pausedNow.add(selected);natural.disable(selected);modal.close();modal.innerHTML='';render();return
  case 'forget':natural.destroy();apiKey='';return preview(waiting.queue)
  case 'sync':return sync()
  case 'uploadCopy':return upload(true)
  case 'upload':return upload()
  case 'download':return download(remote[k])
 }
}
async function run(...args){
 if(replyControl&&['close','stopReply','endAuto','back'].includes(args[0])){replyControl.abort();return}
 if(closed)return
 if(args[0]==='stopNatural'){interrupt();notice('已停止这次接话');return}
 if(busy)return
  if(!modal.open)returnPanel=undefined
  if(modal.open&&args[0]==='memory'&&args[1]&&returnPanel?.key===args[1])return popPanel()
  if(mobile&&modal.open&&(
    ($('#remark')&&['memory','card'].includes(args[0]))||
    ($('#memo')&&['growth','promises'].includes(args[0]))||
    ($('#book')&&args[0]==='card')
  ))pushPanel()
 // Returning to the inbox while a response is coming should not discard a paid turn.
 const sameChat=['back','chat','filter','earlier','matchPage'].includes(args[0])||args[0]==='open'&&args[1]===selected
 if(!sameChat)interrupt()
 busy=true
 const button=args[0]==='generate'?modal.querySelector('[data-act="generate"]'):null
 if(button){button.disabled=true;button.textContent='正在等回复…'}
 try{refreshDay();await act(...args)}
 catch(e){
   if(closed)return
   if(args[0]==='generate'){natural.destroy();apiKey='';if(waiting&&modal.open)preview(waiting.queue)}
   if(modal.open)error(e.message)
   else notice(e.message)
 }finally{
   busy=false
   if(!closed)guide?.update()
   if(!closed&&selected&&!modal.open&&tab==='chat'&&expanded&&foreground&&!document.hidden)natural.visit(selected,rooms[selected])
 }
}
root.addEventListener('input',e=>{
 if(e.target.id==='search')list(e.target.value.trim())
  if(e.target.id==='draft'||e.target.id==='longText'){
    const previous=drafts[selected]
    drafts[selected]=e.target.value
    natural.typing(selected,rooms[selected],composing||e.isComposing,!!e.target.value.trim())
    local?.cursor(selected,e.target.selectionStart)
    if(mobile&&e.target.id==='draft')fitDraft(e.target,previous)
    save()
  }
})
for(const event of ['compositionstart','compositionend']){
 root.addEventListener(event,e=>{
   if(e.target.id!=='draft'&&e.target.id!=='longText')return
   composing=event==='compositionstart'
   if(compactChat&&e.target.id==='draft'){
     const send=$('.composer [data-act="send"]')
     if(send)send.disabled=composing||!e.target.value.trim()
     if(composing)compositionDraft=e.target.value
     else{
       fitDraft(e.target,compositionDraft)
       compositionDraft=undefined
     }
   }
   natural.typing(selected,rooms[selected],composing,!!e.target.value.trim())
 })
}
if(compactChat&&local){
 let swipe
 const reset=()=>{if(swipe)swipe.node.style.removeProperty('transform');swipe=null}
 root.addEventListener('pointerdown',e=>{
   reset()
   const node=e.target.closest('#messages .bubble[data-act^="message:"]')
   if(!node||modal.open||!e.isPrimary||e.pointerType!=='touch'||busy||composing||natural.running||e.clientX<=24)return
   swipe={node,x:e.clientX,y:e.clientY,id:selected,pointer:e.pointerId}
 })
 root.addEventListener('pointermove',e=>{
   if(!swipe||e.pointerId!==swipe.pointer)return
   const dx=e.clientX-swipe.x
   if(Math.abs(e.clientY-swipe.y)>22||dx< -8||modal.open)return reset()
   if(dx>10)swipe.node.style.transform='translateX('+Math.min(36,dx/2)+'px)'
 })
 root.addEventListener('pointercancel',reset)
 root.addEventListener('pointerup',e=>{
   if(!swipe||e.pointerId!==swipe.pointer)return
   const {node,x,y,id}=swipe
   reset()
   if(e.clientX-x<58||Math.abs(e.clientY-y)>22||!node.isConnected||modal.open||
      busy||id!==selected||composing||natural.running)return
   menuMessage=node.dataset.act.slice(8)
   void run('quote',menuMessage)
 })
}
if(mobile){
 root.addEventListener('contextmenu',e=>{
   const bubble=e.target.closest('[data-act^="message:"]')
   if(bubble){e.preventDefault();void run(...bubble.dataset.act.split(':'))}
 })
 modal.addEventListener('click',e=>{
   if(e.target!==modal||!modal.classList.contains('messageMenu'))return
   const box=modal.getBoundingClientRect()
   if(e.clientY<box.top)void run('close')
 })
}
root.addEventListener('keydown',e=>{
 if(!mobile&&e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.target.id==='draft'){e.preventDefault();void run('send')}
})
if(mobile)root.addEventListener('mousedown',e=>{
 if(e.target.closest('[data-act="send"]')&&root.activeElement?.id==='draft')e.preventDefault()
})
root.addEventListener('click',e=>{
 const control=e.target.closest('[data-act]')
 if(control)void run(...control.dataset.act.split(':'))
})
document.addEventListener('visibilitychange',onVisibility)
window.addEventListener('maguaForeground',onForeground)
modal.addEventListener('cancel',e=>{e.preventDefault();void run('close')})
refreshDay()
repairCopies()
if(!showCopies&&folded.has(selected))selected=folded.get(selected)
if(selected)restoreAutomatic(selected)
if(!resumeChat||!selected)render()
const clock=setInterval(()=>{if(!busy&&!modal.open&&refreshDay())render()},30000)
return {
 ready:deferRoom?styled.then(()=>{if(!closed)host.style.removeProperty('display')}):undefined,
 progress(label,hold){
   automatic=label
   if($('.footnote'))$('.footnote').textContent=label
   if(hold===undefined||hold===syncHold)return
   syncHold=hold
   if(hold){
     interrupt()
     replyControl?.abort()
   }
   setPaceLabel()
 },
 notify:notice,
 editing:()=>busy||modal.open||root.activeElement?.matches('input,textarea'),
 refresh(next){
   notes.revoke();evidencePage=undefined
   const position=macReadingPosition()
   if(JSON.stringify(rooms[selected])!==JSON.stringify(next.rooms[selected]))interrupt()
   for(const id of Object.keys(pics))if(!next.pics[id])delete pics[id]
   for(const prop of ['people','rooms','pics'])Object.assign(state[prop],next[prop])
   state.nickname=next.nickname
   state.album=next.album
   names.self=state.nickname||'我'
   updateNames()
   repairCopies()
   if(!showCopies&&folded.has(selected)){
     interrupt()
     selected=folded.get(selected)
   }
   selected??=recents()[0]?.[0]
   render()
   restoreMacReading(position)
 },
 start(action){
   fromPreferences=action==='profile'||action==='replies'
   if(action==='profile')return run('me')
   if(action==='replies')return run('replies')
   if(action==='lastChat')return selected?run('open',selected):run('add')
 },
 inboxSync(){return run('sync')},
 focusDraft,
  back(){
    if(onlyHere&&!modal.open){void run('exitFind');return}
    void run(modal.open?'close':expanded?'back':tab==='chat'?'home':'chat')
  },
 destroy(){
   notes.revoke();evidencePage=undefined
   clearSpace()
   speech.stop();followSize?.disconnect();narrowRoom?.removeEventListener('change',restoreInbox);openingDraft=undefined;closed=true;natural.destroy();document.removeEventListener('visibilitychange',onVisibility);window.removeEventListener('maguaForeground',onForeground);replyControl?.abort();apiKey='';clearInterval(clock);clearTimeout(notice.timer);host.remove()},
 fault(message){if(modal.open)error(message);else notice(message)}
}
}
