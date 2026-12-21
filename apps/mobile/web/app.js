;(function () {
'use strict'
const $ = selector => document.querySelector(selector)
const screenRoot = $('#screen'), modal = $('#sheet')
const esc = s => String(s ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const space = {
  novel:['长篇小说','续写一个章节','作品','章节','保存正文，和麻瓜推敲下一段。'],
  fanfic:['同人小说','让故事分岔','同人作品','分支','原作只供对照，改写保存在分支。'],
  roleplay:['角色对话','赴一场约会','角色','场景','从一句话开始，记住彼此的约定。'],
  creative:['创造模式','编写 Skill','Skill 项目','文件','写指令，放入样本，核对展开结果。']
}
const paths = {
  novel:'M12 6Q8 3 2 5v14q6-2 10 1 4-3 10-1V5q-6-2-10 1v14',
  fanfic:'M6 4v12a4 4 0 0 0 4 4h0M6 14c0-6 12-2 12-9M14 7l4-4 4 4M3 17l3 3 3-3',
  roleplay:'M4 16a8 8 0 0 1-2-5c0-5 4-8 10-8s10 3 10 8-4 8-10 8q-2 0-4-1l-5 3zM8 11h.1M12 11h.1M16 11h.1',
  creative:'m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z',
  plus:'M12 4v16M4 12h16', back:'m15 5-7 7 7 7',next:'m9 5 7 7-7 7',close:'M5 5l14 14M19 5 5 19'
}
const icon = key => '<svg aria-hidden="true" viewBox="0 0 24 24"><path d="'+paths[key]+'"/></svg>'
const button = (action,text,cls='',index='') => '<button type="button" data-do="'+action+'" data-index="'+index+'" class="'+cls+'">'+text+'</button>'
const listing = (action,title,subtitle,i) => button(action,'<span>'+esc(title)+'<small>'+esc(subtitle)+'</small></span>'+icon('next'),'listing',i)
const field = (name,label,value='',multi=false) => '<label>'+esc(label)+(multi?'<textarea id="'+name+'">'+esc(value)+'</textarea>':'<input id="'+name+'" maxlength="80" value="'+esc(value)+'">')+'</label>'
let mode, db, project, current, key='', working=false
let pending=0, writing=false, fault='', firstChange=true, session=0, request=0
const replies = new Map()
window.maguaResult = (id,ok,response) => {
  const done = replies.get(id)
  if (!done) return
  replies.delete(id)
  if (ok) done.resolve(response)
  else done.reject(Error(response || '操作失败，请重试'))
}
function call(op,data={}) {
  return new Promise((resolve,reject)=>{
    const bridge=window.MaguaNative || window.webkit?.messageHandlers?.magua
    if(!bridge) throw Error('未连接本机存储')
    const id=++request
    replies.set(id,{resolve,reject})
    try { bridge.postMessage(JSON.stringify({id,mode,op,...data})) }
    catch(e){replies.delete(id);reject(e)}
  })
}
function error(text) {
  const node = modal.open ? $('#sheetError') : $('#error')
  node.textContent=text
  node.hidden=!text
}
function status(){
  const el=$('#status')
  if(el) el.textContent=fault?'保存失败':pending?'保存中':'已存本机'
  if($('#count')) $('#count').textContent=Array.from(current.text).length+' 字'
}
let saving=Promise.resolve()
async function persist(){
  if(writing) return saving
  writing=true
  saving=(async()=>{
    while(pending) {
      const tick=pending
      const generation=db.generation+1
      const text=JSON.stringify({...db,generation})
      await call('save',{text,base:db.generation})
      db.generation=generation
      if(tick===pending) pending=0
      fault=''
    }
  })().catch(()=>{fault='保存失败，文字仍在本页。请复制保留或点此重试';error(fault)})
    .finally(()=>{writing=false;status()})
  return saving
}
function dirty(){pending++;status();void persist()}
async function flush(){
  if(pending) await persist()
  if(pending) throw Error(fault || '请等本次保存结束')
}
function sheet(title,body){
  modal.innerHTML='<div class="row"><h2 class="fill">'+esc(title)+'</h2>'+button('close',icon('close')+'关闭','flat')+'</div><div class="stack">'+body+'<small class="bad" id="sheetError" role="alert" hidden></small></div>'
  if(!modal.open)modal.showModal()
  modal.scrollTop=0
}
function closeSheet(){
  review=incoming=null
  modal.close()
  modal.innerHTML=''
  if(fault) error(fault)
  if(current && $('[data-do="proposal"]'))$('[data-do="proposal"]').textContent=current.proposal?'查看候选':'写候选稿'
}
function top(title,back='首页'){
  return '<nav>'+button('back',icon('back')+back,'flat')+'<span>'+esc(title)+'</span><small id="status"></small></nav>'
}
const modes=Book.modes
function home(){
  ++session
  mode=db=project=current=undefined
  key=''
  screenRoot.innerHTML='<div class="brand"><img alt="" src="magua.png">Magua<small>手机测试版</small></div><section class="home"><h1>今天，想从哪里开始？</h1><p class="muted">选一个创作空间，接着上次写。</p><div class="tiles">'+modes.map((m,i)=>
    button('enter','<i class="art '+m+'"></i><span>'+icon(m)+space[m][0]+'</span><small>'+space[m][1]+'</small>','tile',i)).join('')+'</div><small>四个空间独立保存 · 资料仅在本机</small></section>'
  window.scrollTo(0,0)
}
async function enter(i){
  mode=modes[i]
  try{db=Book.open(mode,await call('load'))}
  catch{mode=undefined;throw Error('无法读取这个空间，已停止写入并保留原文件')}
  catalogue()
}
function catalogue(){
  ++session
  project=current=undefined
  const [name,,object,,caption]=space[mode]
  screenRoot.innerHTML=top(name)+'<i class="art hero '+mode+'"></i><h1>'+name+'</h1><p class="muted">'+caption+'</p><div class="row">'+button('new',icon('plus')+'新建'+object,'primary')+button('connect','模型与连接','flat')+button('transfer','导入和备份','flat')+'</div>'+
    (db.records.length?db.records.map((r,i)=>listing('open',r.title,r.units.find(u=>u.id===r.current).name+' · '+r.units.length+' 个'+space[mode][3],i)).join(''):
    '<div class="empty"><h2>还没有'+object+'</h2><p class="muted">可以先离线创作，不需要配置模型。</p></div>')
  status(); window.scrollTo(0,0)
}
function createForm(){
  const label=space[mode][2]
  sheet('新建'+label,field('title',label+'名称')+
    (mode==='fanfic'?field('source','粘贴原作片段，创建后只读','',true):
      mode==='roleplay'?field('source','人物设定与边界','',true):'')+button('create','开始','primary'))
}
const toolbar=()=>'<div class="row foot">'+button('partner','和麻瓜讨论')+button('proposal',current.proposal?'查看候选':'写候选稿')+button('history','历史','flat')+'</div>'
function room(){
  ++session
  firstChange=true
  current=project.units.find(u=>u.id===project.current)
  const u=current,kind=space[mode][3],role=mode==='roleplay'
  const messages = u.messages.map(([who,text],i)=>'<div class="bubble '+(who==='我'?'mine':'')+'"><small>'+esc(who)+'</small>'+esc(text)+(role?button('fork','从这里分线','flat',i):'')+'</div>').join('')
  const tabs='<div class="row">'+button('units',esc(u.name)+' · '+kind,'fill')+button('add',icon('plus')+'新'+kind,'flat')+'</div>'
  let content=''
  if(role){
    content='<details><summary>人物设定</summary>'+esc(project.source||'自由对话')+'</details>'+
    button('memory','关系记忆','flat')+(messages||'<p class="muted">写下第一句，也可以代角色说话。</p>')+
    field('input','还未发送',u.input,true)+'<div class="row">'+button('say','我说','primary')+button('act','角色说')+button('reply','请角色回应')+'</div>'
  } else {
    content=(mode==='fanfic'?'<details open><summary>原作 · 只读</summary>'+esc(project.source)+'</details>':'')+
      '<textarea aria-label="'+(mode==='creative'?'文件内容':'正文')+'" class="page" id="page">'+esc(u.text)+'</textarea>'+
      '<div class="row"><small class="fill" id="count"></small>'+button('rename','改名','flat')+
      (mode==='creative'?button('trial','试跑指令'):button('export','导出','flat'))+'</div>'+toolbar()
  }
  screenRoot.innerHTML=top(project.title,'返回')+'<div class="stack">'+tabs+content+'</div>'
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
  sheet('模型与连接','<small>DeepSeek · deepseek-flash</small><p>密钥仅在当前空间本次停留期间使用，回到首页即清除。手写和试跑指令无需联网。</p>'+
    '<label>API Key<input id="key" type="password" autocomplete="off" placeholder="粘贴 DeepSeek 密钥"></label>'+
    button('setKey','本次使用','primary')+(key?button('forget','清除密钥'):''))
}
function chat(){
  sheet('和麻瓜讨论',current.messages.map(([who,text])=>'<div class="bubble"><small>'+esc(who)+'</small>'+esc(text)+'</div>').join('')+
    field('input','想问什么？',current.input,true)+'<div class="row">'+button('note','记下想法')+button('ask','讨论')+button('suggest','试写候选','primary')+'</div>')
  modal.scrollTop=modal.scrollHeight
}
let review,incoming
function preview(kind){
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
  const answer=await call('model',{text:r.text,key})
  if(session!==r.session || !modal.open || !answer?.trim())return
  if(r.kind==='suggest')u.proposal={...r.base,text:answer}
  if(r.q)u.messages.push(['我',r.q])
  u.messages.push([r.kind==='reply'?project.title:'Magua',answer])
  u.input=''
  dirty()
  closeSheet()
  if(r.kind==='suggest')proposal()
  else if(r.kind==='reply')room()
  else chat()
}
async function dispatch(action,i){
  error('')
  switch(action){
    case 'close': closeSheet();return
    case 'enter': await enter(i);return
    case 'back':
      if(modal.open){closeSheet();return}
      await flush()
      if(project)catalogue()
      else home()
      return
    case 'new': return createForm()
    case 'create':{
      const title=$('#title').value.trim(),source=$('#source')?.value||''
      if(!title || (mode==='fanfic'&&!source.trim()))throw Error('请补全名称和原作内容')
      project=Book.record(mode,title,source)
      db.records.unshift(project);dirty();break
    }
    case 'open':project=db.records[i];break
    case 'units':
      sheet(space[mode][3]+'目录',project.units.map((u,j)=>listing('switch',u.name,
        mode==='roleplay'?u.messages.length+' 条消息':u.text.slice(0,50)||'空白',j)).join(''));return
    case 'switch':await flush();project.current=project.units[i].id;dirty();break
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
      dirty();break
    }
    case 'proposal':return proposal()
    case 'accept':case 'append':case 'keep':{
      const text=$('#draft').value
      if(!text.trim())throw Error('候选内容为空')
      if(!current.proposal)current.proposal={...Book.baseline(mode,project,current),text}
      else current.proposal.text=text
      if(action!=='keep')Book.accept(mode,project,current,action==='append')
      dirty();break
    }
    case 'discard':sheet('放弃这份候选？','<p>当前内容保持不变。</p>'+button('confirmDiscard','放弃候选'));return
    case 'confirmDiscard':current.proposal=null;dirty();break
    case 'history':
      sheet('最近十次修改',current.history.map((text,j)=>'<div class="block">'+esc(text||'空白')+'</div>'+button('restore','恢复此版','',j)).join('')||'<p>尚无历史版本</p>');return
    case 'restore':Book.change(current,current.history[i],true);dirty();break
    case 'transfer':{
      const allow=mode!=='roleplay'
      sheet('导入和备份','<small>本区最多保存 8 MiB。快照包含本区全部内容，包括对话、历史和未发送文字。明文文件请妥善保管。</small>'+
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
      await call('export',{name:'Magua-'+mode+'-'+db.generation+'.json',text:JSON.stringify(db)})
      return
    case 'export':
      await flush()
      await call('export',{text:current.text,name:(project.title+'-'+current.name).replace(/[^a-zA-Z0-9_\u3400-\u9fff-]/g,'_').slice(0,56)+'.md'})
      return
    case 'trial':
      sheet('本地试跑','<small>只展开 {{样本}}，不执行脚本，不联网。</small>'+field('sample','样本文字',current.notes,true)+button('render','查看展开结果')+'<div class="block" id="result"></div>');return
    case 'render':
      if(!current.text.trim())throw Error('请先编写指令')
      $('#result').textContent=current.text.includes('{{样本}}')?current.text.split('{{样本}}').join(current.notes):current.text+'\n\n'+current.notes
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
      current.input='';dirty()
      if(action==='note')return chat()
      break
    case 'connect':return connection()
    case 'setKey':
      key=$('#key').value.trim()
      if(!key)throw Error('请输入密钥')
      closeSheet();return
    case 'forget':key='';closeSheet();return
    case 'partner':return chat()
    case 'suggest':case 'ask':case 'reply':return preview(action)
    case 'send':return send()
    default:return
  }
  closeSheet()
  room()
}
document.addEventListener('input',e=>{
  const {id,value}=e.target
  if(!current)return
  if(id==='draft'){
    if(current.proposal?.external)return
    if(!current.proposal)current.proposal={...Book.baseline(mode,project,current),text:value}
    else current.proposal.text=value
  }else if(id==='page'){
    Book.change(current,value,firstChange)
    firstChange=false
  }else if(id==='sample'||id==='memory')current.notes=value
  else if(id==='input')current.input=value
  else return
  dirty()
})
async function run(action,i){
  if(working){
    if(action==='close'&&modal.open&&!$('#sheet [data-do="read"]')){session++;closeSheet()}
    return
  }
  working=true
  try{await dispatch(action,i)}catch(e){error(e.message)}
  finally{working=false}
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button')
  if(b)void run(b.dataset.do,Number(b.dataset.index))
})
modal.addEventListener('cancel',e=>{e.preventDefault();void run('close')})
$('#error').onclick=async()=>{error('');if(pending)await persist()}
window.maguaBack=()=>{
  if(modal.open)void run('close')
  else if(mode)void run('back')
  else return false
  return true
}
home()

})()
