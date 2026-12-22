import * as speech from './speech.mjs'
import {stickers,sticker} from './stickers.mjs'
import {backup,openBackup} from './backup.mjs'
import {icons} from './icons.mjs'
import {empty,advance,chapters,sourceId,suggestions,excerpts,newRoom,today,snapshot,restore,prompt,memorySuggestions} from './library.mjs'
import {append,runtime,provenance,replay,liveReply} from './runtime.mjs'

window.MaguaSpeech=speech
/** One shadow root and one roleplay vault per visit. The old branching editor keeps its records. */
window.MaguaFriends=({db,call,authenticated,automatic,service,save,flush,leave,makeId})=>{
 const host=document.createElement('div')
 const root=host.attachShadow({mode:'open'})
 root.innerHTML='<link rel="stylesheet" href="friends.css"><main id="app"></main><dialog id="overlay"></dialog><div id="toast" role="status"></div>'
 document.body.append(host)
 const state=db.friends??=empty()
 const {people,rooms,drafts,pics,sources}=state
 let imported
 const names={self:state.nickname||'我'}
 const recents=()=>Object.entries(rooms).sort((a,b)=>b[1].changed-a[1].changed)
 let selected=recents()[0]?.[0],tab='chat',filter='all',expanded=false,onlyHere=false
 let apiKey='',busy=false,incoming,waiting,remote=[],closed=false,replyControl
 const updateNames=()=>{for(const [k,p] of Object.entries(people))names[k]=p.name}
 updateNames()
 const captionFor=id=>names[id]+(people[id]&&Object.keys(people).some(k=>k!==id&&names[id]===names[k])?' · '+people[id].book:'')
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
function sheet(title,body){
 modal.innerHTML='<div class="row head"><h2 class="fill">'+safe(title)+'</h2>'+ic('close','x','关闭')+'</div><div class="stack">'+body+'<small id="issue" role="alert" hidden></small></div>'
 if(!modal.open)modal.showModal()
 modal.scrollTop=0
}
function error(t){const p=$('#issue');p.hidden=false;p.textContent=t;p.scrollIntoView({block:'nearest'})}
function go(id){
 speech.stop()
 selected=id;expanded=true;onlyHere=false
 tab='chat';filter='all';modal.close();render()
}
const nav=(a,k,title)=>btn(a,icon(k)+title,'nav '+(tab===a?'active':''))
function rail(){
 return '<aside>'+btn('home','','logo pc','返回四个空间')+nav('chat','chat','聊天')+nav('friends','people','通讯录')+nav('discover','layers','发现')+

  '<div class="fill"></div>'+(window.maguaPublicTest?nav('archive','data','备份'):nav('sync','data','同步'))+nav('home','tile','首页')+'</aside>'
}
function inbox(){
 return '<section id="inbox"><div class="ibhead"><div class="row"><h1 class="fill">'+(({chat:'角色对话',friends:'通讯录',discover:'发现'})[tab])+'</h1>'+
   (ic('group','people','发起群聊')+ic('add','plus','添加朋友','tint'))+
   '</div>'+(tab!=='discover'?'<label class="search">'+icon('search')+'<input id="search" type="search" autocomplete="off" placeholder="搜索好友、群聊和聊天记录"></label>':'')+'</div>'+
   (tab==='chat'?'<div class="row filters">'+[['all','全部'],['one','好友'],['many','群聊']].map(([id,t])=>btn('filter:'+id,t,filter===id?'active':'')).join('')+'</div>':'')+
   '<div id="rows" class="scroll fill"></div><small class="footnote">'+(automatic?safe(automatic):authenticated?'已登录 · 按聊天同步':window.maguaPublicTest?'仅在本机':'仅在本机 · 未登录')+'</small></section>'
}
function list(q=''){
 const target=$('#rows')
 const option=(a,i,t)=>btn(a,icon(i)+t,'wide')
 if(tab==='discover'){

  target.innerHTML=option('me','people','我的昵称与头像')+option('archive','data','备份与恢复')+option('old','branch','旧分线与关系记忆')+(window.maguaPublicTest?'':option('sync','data','从其他设备接着聊'))+option('about','spark','关于与诊断')
  return
 }
 if(onlyHere)q=$('#search').value.trim()
 let out=''
 for(const [id,r] of recents()){
   if((onlyHere&&id!==selected)||(tab==='friends'&&group(id))||(!q&&filter==='one'&&group(id))||(!q&&filter==='many'&&!group(id)))continue
   const title=nickname(id)+(people[id]&&Object.keys(people).some(other=>other!==id&&names[other]===names[id])?' · '+people[id].book:'')
   const row=(a,desc,time)=>btn(a,picture(id)+'<div class="fill"><div class="row"><b class="fill">'+safe(title)+'</b><span class="when">'+safe(time)+'</span></div><span class="preview">'+safe(desc)+'</span></div>','chatrow '+(id===selected?'sel':''))
   if(!q||title.includes(q)||names[id]?.includes(q)||people[id]?.book.includes(q)){
    const last=r.messages.at(-1)
    out+=row('open:'+id,tab==='friends'?'《'+people[id].book+'》 · 第 '+people[id].chapter+' 章':drafts[id]?.trim()?'[草稿] '+drafts[id].trim().slice(0,58):last?(group(id)?captionFor(last[0])+'：':'')+last[1]:'开始聊天',tab==='friends'?'':r.time)
   }
   if(q)r.messages.forEach(([author,m],i)=>{if(m.includes(q))out+=row('locate:'+id+':'+i,captionFor(author)+'：'+m,'聊天记录')})
 }
 target.innerHTML=(tab==='friends'&&!q?option('add','plus','添加朋友')+option('group','people','发起群聊'):'')+(out||'<div class="empty">'+(q?'没有找到匹配内容':'这里还没有聊天。<br>选一本书，认识第一位朋友。')+'</div>')+
 (tab==='chat'&&!q?'<div class="row actions">'+btn('add',icon('plus')+'添加朋友','tint')+btn('group',icon('people')+'发起群聊','lite')+'</div>':'')
}

function body(){
 if(!selected)return '<section id="room" class="thread mist"><div class="start"><div class="logo"></div><h1>想和谁说说话？</h1><p>导入一本小说，选一个角色。每位好友都有独立的记忆。</p>'+btn('add',icon('plus')+'添加朋友','primary')+'</div></section>'
 const r=rooms[selected], multi=group(selected), p=people[selected]
 const caption=multi?(r.members.length+1)+' 人 · 只共享群内消息':'《'+p.book+'》 · 已读到第 '+p.chapter+' 章'
 const details=(authenticated?ic('sync','data','同步这段聊天'):'')+ic('find','search','查聊天记录')+ic('settings','dots','聊天设置')
 return '<section id="room"><div class="row top">'+ic('back','back','返回聊天列表','phone')+btn('settings',picture(selected),'avatar pc','聊天资料')+
  '<div class="fill"><h2>'+safe(nickname(selected))+'</h2><small>'+safe(caption)+'</small></div>'+
  (multi?'<span class="online">'+icon('people')+'自由聊天</span>':btn('settings',icon('book')+(p.rate?'每天读 '+p.rate+' 章':'暂停阅读'),'online'))+details+

  '</div><div class="thread scroll fill '+safe(r.bg)+'" id="messages"><div class="date">'+(multi?'私聊不会带进群里':'只有你和这位朋友')+'</div>'+
  r.messages.map(([who,m,mid],i)=>'<div id="m'+i+'" class="message '+(who==='self'?'mine':'')+'">'+btn(who==='self'?'me':'person:'+who,avatar(who),'avatar',names[who])+
    '<div class="say">'+(multi&&who!=='self'?'<div class="sender">'+safe(captionFor(who))+'</div>':'')+
    (sticker(m)||'<div class="bubble">'+safe(m)+'</div>')+(!multi&&r.pins?.includes(mid)?'<small>已记住</small>':'')+(who!=='self'&&(window.speechSynthesis||speech.android)?btn('listen:'+i,'朗读','listen'):'')+'</div></div>').join('')+
  (!r.messages.length?'<div class="empty">只有这里说过的话会留在这段聊天里。</div>':'')+'</div>'+
  '<div class="composer"><textarea id="draft" aria-label="输入消息" placeholder="'+safe(multi?'发消息给群里的朋友…':'给'+nickname(selected)+'发消息…')+'">'+safe(drafts[selected])+'</textarea><div class="row">'+
  (ic('stickers','smile','发表情包')+ic('settings','swatch','聊天背景')+(multi?ic('members','people','群成员'):ic('memory','leaf','角色知道什么')))+

  '<div class="fill"></div>'+btn('reply',icon('spark')+'请回复','tint')+btn('send','发送'+icon('send'),'primary')+'</div></div></section>'
}
function render(){
 speech.stop()
 app.className=expanded?'read':''
 app.innerHTML=rail()+inbox()+body()
 list()
 if($('#messages'))$('#messages').scrollTop=$('#messages').scrollHeight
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
  '<label>好友备注<input class="field" id="remark" maxlength="32" placeholder="仅自己可见，不改变原著名字" value="'+safe(r.remark)+'"></label>'+
  '<div class="pane"><div class="row"><b class="fill">原著记忆</b><small>共 '+p.max+' 章</small></div><progress max="'+p.max+'" value="'+p.chapter+'"></progress>'+
  '<b>读到第 '+p.chapter+' 章</b><small id="tomorrow"></small></div>'+
  '<label>当前章节<input class="field" id="progress" type="number" min="1" max="'+p.max+'" value="'+p.chapter+'"></label>'+
  '<label>最多读到第几章<input class="field" id="limit" type="number" min="1" max="'+p.max+'" value="'+(p.limit||p.max)+'"></label>'+
  '<small>回退会另开一段空白私聊，保留旧对话和原有群聊。新私聊不会继承原先的约定。</small>'+
  '<label>每天多读几章<input class="field" id="rate" type="number" min="0" max="100" value="'+p.rate+'"><small>填 0 可暂停。只增加他在原著里知道的事。</small></label>'+
  bg+'<div class="row">'+btn('memory:'+id,'查看记忆','lite fill')+btn('apply:'+id,'保存设置','primary fill')+'</div><small>每天按北京时间推进，读完整本后停止。原著只留在本机。</small>')
 $('#rate').oninput=()=>{$('#tomorrow').textContent=Number($('#rate').value)>0?'明天读到第 '+Math.min(p.max,$('#limit').valueAsNumber,$('#progress').valueAsNumber+Number($('#rate').value))+' 章，后面的事先不告诉他。':'暂停阅读，保留当前进度。'}
 $('#progress').oninput=$('#limit').oninput=$('#rate').oninput
 $('#rate').oninput()
}
function groupForm(previous){
 sheet(previous?'另选成员开新群':'发起群聊','<label>群名<input id="groupName" class="field" placeholder="给这次相遇起个名字" maxlength="28" value="'+safe(previous?previous.name.slice(0,22)+' · 新群':'')+'"></label><b>从通讯录里选朋友</b>'+
 Object.entries(people).filter(([,p])=>!p.guest).map(([k,p])=>'<label class="option"><input type="checkbox" name="invite" value="'+k+'" '+(previous?.members.includes(k)?'checked':'')+'>'+avatar(k)+'<span>'+safe(names[k])+'<small>《'+safe(p.book)+'》 · 第 '+p.chapter+' 章</small></span></label>').join('')+
 '<small>同一人可以有多段关系。群里只看得到加入后发出的消息，个人私聊不会带进来。</small>'+btn('createGroup','邀请进群','primary wide'))
}

const examples=[
 ['灯火渡','第一章 雨落\n裴舟说：“到对岸之前，先把这盏灯看好。”\n阿宁问：“下雨也能渡河吗？”\n第二章 旧信\n裴舟看见桥下压着一封没有署名的信。\n第三章 对岸\n裴舟把信交给阿宁。'],
 ['北纬三十度','第一章 归途\n岑夏说：“我从很远的地方回来，想拍下这里最后一班渡船。”\n南乔问：“你还记得回家的路吗？”\n第二章 黎明\n岑夏把相机交给了南乔。'],
 ['枕河记','第一章 故人\n沈砚说：“这一局棋，我已等了十年。”\n裴舟问：“你也要去下棋吗？”']
]
function add(){
 incoming=null
 sheet('添加朋友','<label>选择一本书<select class="field" id="book"><option value="file">导入我的 TXT…</option>'+
  examples.map(([title],i)=>'<option value="'+i+'">试读 · '+title+'</option>').join('')+'</select></label>'+
  '<div id="upload">'+btn('file',icon('book')+'选择小说 TXT','wide tint')+'<small>2 MB 内的 UTF-8 文本。只在本机读取。</small></div>'+
  '<small id="source"></small><label>想和谁聊天？<input class="field" id="name" maxlength="40" placeholder="输入角色名或选择下面的名字"></label><div class="row actions" id="suggest"></div>'+
  '<label>从第几章的记忆开始<input class="field" id="chapter" type="number" min="1" value="1"></label>'+
  '<label>每天多读几章<input class="field" id="daily" type="number" min="0" max="100" value="0"><small>0 表示暂停，可随时调整。</small></label>'+
  '<small>同名角色也分别保存。只在你确认时把本次聊天用到的摘录发给模型。</small>'+btn('confirmAdd','添加并聊天','primary wide'))
 $('#book').onchange=()=>{
   const value=$('#book').value
   incoming=null
   $('#upload').hidden=value!=='file'
   $('#source').textContent=$('#suggest').textContent=$('#name').value=''
   $('#chapter').value=1
   if(value!=='file')prepare(...examples[Number(value)])
 }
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
function memory(key){
 const p=people[key],lines=excerpts(state,key)
 sheet('角色知道什么','<b>'+safe(captionFor(key))+' · 读到第 '+p.chapter+' 章</b>'+
  (sources[p.sourceId]?'<small>只取已读章节内提到这位好友的片段，最多 8 条。点发送时还能逐次检查。</small>'+
    (lines.map(s=>'<div class="pane">'+safe(s)+'</div>').join('')||'暂未找到含此姓名的句子。'):
    '<p>这台设备没有原著。重新选择同一份 TXT 才能读取摘录。</p>'+btn('attach:'+key,'选择原著 TXT','wide tint'))+
    '<label>只让这位好友记住<textarea id="memo" class="field" rows="4" maxlength="1200" placeholder="例如，每周五见面。可以随时改正，清空后保存即可忘记。">'+safe(rooms[key].memo)+'</textarea></label>'+
    btn('rememberNote:'+key,'保存长期记忆','wide primary')+
    '<small>仅限这段私聊。请求回复前可检查，群聊不使用。</small>'+
    btn('promises:'+key,'记住我们说过的话'+(memorySuggestions(rooms[key]).length?' · 有建议':''),'wide tint')+btn('person:'+key,'好友设置','wide'))
}
function requestReply(){
 if(!rooms[selected].messages.length)throw Error('先和好友说句话吧')
 const members=rooms[selected].members
 if(members.length===1)return preview(members)
 sheet('请谁接话？',members.map(k=>btn('speak:'+k,avatar(k)+safe(captionFor(k)),'wide option')).join('')+
  btn('round','轮流聊一轮','primary wide')+'<small>每人一句。每次请求都可以检查内容或停下来。</small>')
}
function preview(queue){
 const who=queue[0],room=rooms[selected]
 const range=provenance(room)
 const text=prompt(state,selected,who,replay(room,range))
 waiting={who,queue,range,text,id:selected}
 sheet('请'+captionFor(who)+'回复','<small>DeepSeek · '+runtime.model+' · 按你的账号计费。只发送下方内容，密钥仅在这次进入角色对话期间使用。</small>'+
 '<details><summary>查看这次发给模型的内容</summary><pre id="context">'+safe(text)+'</pre></details>'+
 (!apiKey?'<label>DeepSeek API Key<input type="password" autocomplete="off" id="apiKey" class="field" maxlength="256"></label>':btn('forget','清除本次密钥','lite'))+
 btn('generate','确认并请他回复','wide primary')+btn('close','只保留我的消息','wide'))
}
async function generate(){
 const {who,queue,text,id,range}=waiting
 if(rooms[id]?.messages.length>=2000)throw Error('本段聊天已满，请先备份，换一段对话再继续')
 const room=rooms[id]
 if(id!==selected||prompt(state,id,who,replay(room,provenance(room)))!==text)throw Error('刚才的对话已变化，请重新选择回复')
 const key=apiKey||$('#apiKey').value.trim()
 if(!key||!/^[!-~]{1,256}$/.test(key))throw Error('请检查 API Key')
 await flush()
 apiKey=key
 const control=new AbortController()
 replyControl=control
 sheet(captionFor(who)+'正在回复','<div id="partial" class="pane" role="status">正在想怎么回答…</div>'+btn('stopReply','停止回复','wide'))
 const stream=liveReply(text=>{
   const node=$('#partial')
   if(!node)return
   node.textContent=text
   node.scrollTop=node.scrollHeight
 })
 let reply
 try{reply=await call('modelStream',{key,text},stream.push,control.signal)}
 finally{replyControl=undefined}
 if(closed||selected!==id||waiting?.text!==text)return
 checkSize(reply)
 append(room,who,reply,stream)
 room.evidence[room.messages.at(-1)[2]]=range
 save();modal.close();render()
 await flush()
 if(queue.length>1)preview(queue.slice(1))
}
async function send(){
 const text=drafts[selected]?.trim()
 if(!text)throw Error('先写点什么吧')
 checkSize(text)
 const r=rooms[selected]
 const old={time:r.time,changed:r.changed}
 append(r,'self',text)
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
     r.messages.pop()
     Object.assign(r,old)
     drafts[selected]=text
     save()
     throw Error('尚未发送，文字留在输入框。请复制保留，检查浏览器空间后重试。')
   }finally{
     if(!closed)render()
   }
   return
 }
 render()
 await flush()
 requestReply()
}
function archive(){
 imported=undefined
 sheet('好友备份与恢复','<p>把好友和群聊带到另一台设备，或留一份可以恢复的副本。</p>'+
 '<small>明文 JSON 包含我的昵称和头像、角色资料和头像、已发消息、标记的约定、阅读进度与背景。请只交给自己的设备。原著 TXT、未发草稿、登录信息和模型密钥不在文件里。</small>'+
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
 const rows=r.messages.map(([who,line,mid],index)=>({who,line,mid,index})).filter(x=>suggestions.includes(x.mid)||r.pins?.includes(x.mid)||x.index>=r.messages.length-50)
 const row=({who,line,mid,index})=>'<label class="option"><input type="checkbox" name="memory" value="'+index+'" '+(r.pins?.includes(mid)?'checked':'')+'><span>'+safe(names[who]+' · '+line.slice(0,300))+'</span></label>'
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

async function act(a,k,i){
 switch(a){
  case 'close':modal.close();waiting=imported=null;return
  case 'back':expanded=false;onlyHere=false;render();return
  case 'home':case 'old':await flush();leave(a);return
  case 'open':go(k);return
  case 'filter':filter=k;render();return
  case 'chat':case 'friends':case 'discover':
    tab=a;expanded=false;onlyHere=false;filter='all';render();return
  case 'about':return sheet('关于与诊断','<b>模型与会话基础</b><div class="pane">DSH '+runtime.version+'<small>角色聊天 · 消息组装与会话序号 · 格式 '+runtime.format+'</small></div><small>当前模型 · '+runtime.model+'<br>电脑试填只在 Windows 联动测试窗口使用。</small>')
  case 'find':
    onlyHere=true;tab='chat';expanded=false;render()
    $('#search').placeholder='只查当前聊天'
    $('#search').focus();return
  case 'locate':go(k);$('#m'+i).scrollIntoView({block:'center'});$('#m'+i).animate([{background:'#f9d58c'},{}],1600);return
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
    if(Object.values(people).filter(p=>!p.guest).length<2)return sheet('发起群聊','先添加至少两位朋友。'+btn('add','添加朋友','primary wide'))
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
    updateNames();refreshDay();save();modal.close();render();await flush();notice('已恢复为本机副本');return
  }
  case 'rememberNote':{
    if(!rooms[k]||group(k))throw Error('请选择私聊')
    rooms[k].memo=$('#memo').value.trim().slice(0,1200)
    save();await flush();modal.close();notice(rooms[k].memo?'这位好友会记住':'已清空这段长期记忆');return
  }
  case 'stickers':return sheet('发表情包','<div class="stickers">'+stickers.map((line,i)=>btn('postSticker:'+i,sticker(line),'tileSticker',line)).join('')+'</div><small>点一下立即发出，输入框里的草稿会保留。</small>')
  case 'postSticker':{
    const line=stickers[Number(k)]
    if(!line||!rooms[selected])return
    checkSize(line)
    append(rooms[selected],'self',line)
    save();await flush();modal.close();render();return
  }
  case 'promises':return promises(k)
  case 'keep':{
    const r=rooms[k]
    if(!r||group(k))throw Error('请选择私聊')
    const pins=Array.from(modal.querySelectorAll('[name=memory]:checked'),el=>r.messages[Number(el.value)][2])
    if(pins.length>12)throw Error('最多选择 12 条')
    r.pins=r.messages.filter(m=>pins.includes(m[2])).map(m=>m[2]);save();await flush();modal.close();render();return
  }
  case 'me':return profile()
  case 'setName':{
    state.nickname=$('#myName').value.trim().slice(0,30)
    names.self=state.nickname||'我';save();await flush();modal.close();render();return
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
  case 'memory':return memory(k||selected)
  case 'listen':return speech.read(rooms[selected].messages[Number(k)][1],$('[data-act="listen:'+k+'"]'),notice,call)
  case 'send':return send()
  case 'reply':return requestReply()
  case 'speak':return preview([k])
  case 'round':return preview(rooms[selected].members)
  case 'generate':return generate()
  case 'forget':apiKey='';return preview(waiting.queue)
  case 'sync':return sync()
  case 'uploadCopy':return upload(true)
  case 'upload':return upload()
  case 'download':return download(remote[k])
 }
}
async function run(...args){
 if(replyControl&&['close','stopReply'].includes(args[0])){replyControl.abort();return}
 if(busy||closed)return
 busy=true
 const button=args[0]==='generate'?modal.querySelector('[data-act="generate"]'):null
 if(button){button.disabled=true;button.textContent='正在等回复…'}
 try{refreshDay();await act(...args)}
 catch(e){
   if(closed)return
   if(args[0]==='generate'){apiKey='';if(waiting&&modal.open)preview(waiting.queue)}
   if(modal.open)error(e.message)
   else notice(e.message)
 }finally{busy=false}
}
root.addEventListener('input',e=>{
 if(e.target.id==='search')list(e.target.value.trim())
 if(e.target.id==='draft'){drafts[selected]=e.target.value;save()}
})
root.addEventListener('keydown',e=>{
 if(e.key==='Enter'&&!e.shiftKey&&!e.isComposing&&e.target.id==='draft'){e.preventDefault();void run('send')}
})
root.addEventListener('click',e=>{
 const control=e.target.closest('[data-act]')
 if(control)void run(...control.dataset.act.split(':'))
})
modal.addEventListener('cancel',e=>{e.preventDefault();void run('close')})
refreshDay()
render()
const clock=setInterval(()=>{if(!busy&&!modal.open&&refreshDay())render()},30000)
return {
 progress(label){automatic=label;if($('.footnote'))$('.footnote').textContent=label},
 notify:notice,
 editing:()=>busy||modal.open||root.activeElement?.matches('input,textarea'),
 refresh(next){
   for(const id of Object.keys(pics))if(!next.pics[id])delete pics[id]
   for(const prop of ['people','rooms','pics'])Object.assign(state[prop],next[prop])
   state.nickname=next.nickname
   names.self=state.nickname||'我'
   updateNames()
   selected??=recents()[0]?.[0]
   render()
 },
 inboxSync(){return run('sync')},
  back(){void run(modal.open?'close':expanded?'back':tab==='chat'?'home':'chat')},
 destroy(){speech.stop();closed=true;replyControl?.abort();apiKey='';clearInterval(clock);clearTimeout(notice.timer);host.remove()},
 fault(message){if(modal.open)error(message);else notice(message)}
}
}
