// Friend and manuscript cold-start test, only bundled in the verification app.
// Use the real Swift disk bridge with synthetic namespaces. No live account or provider.
let checkpoint='bootstrap'
try{
if(!window.maguaHandset||!window.MaguaPhone||window.MaguaAccount)return 'client-missing'
const previous=window.maguaResult
let n=900000
async function store(op,vault,text){
 const id=++n
 return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{window.maguaResult=previous;reject(Error('storage timeout'))},25000)
   window.maguaResult=(key,ok,value)=>{
     if(key!==id)return previous(key,ok,value)
     clearTimeout(timer)
     window.maguaResult=previous
     resolve({ok,value})
   }
   window.webkit.messageHandlers.magua.postMessage(JSON.stringify({id,op,vault,mode:'novel',text,base:0}))
 })
}
const A='875b0ab9-b07b-4653-b102-1143844690b1',B='a37ad01c-d640-409c-b2bd-522f59d6a313'
const record=JSON.stringify({format:1,generation:1,mode:'novel',records:[]})
if((await store('load','../guest')).ok||(await store('load',null)).ok)return 'invalid-account-accepted'
const other=await store('load',B)
if(!other.ok||other.value!==null)return 'second-account-not-empty'
const first=await store('load',A)
if(!first.ok)return 'account-inaccessible'
if(first.value===null&&!(await store('save',A,record)).ok)return 'account-write-failed'
if((await store('load',A)).value!==record||(await store('load',B)).value!==null)return 'account-isolation-failed'
const sleep=()=>new Promise(resolve=>setTimeout(resolve,60))
async function until(fn){
 for(let i=0;i<375;i++){
  const v=fn()
  if(v)return v
  await sleep()
 }
 throw Error("required control did not appear")
}
const q=s=>document.querySelector(s)
const facesRight=img=>img && new DOMMatrix(getComputedStyle(img).transform).a===-1
async function click(s){(await until(()=>q(s))).click();await sleep()}
const d=name=>'[data-do="'+name+'"]'
const extended=typeof extraScreens!=='undefined' && extraScreens===true
const text='渡船靠岸时，雨停了。\n\n阿宁把船票翻了个面，背后的日期竟是明天。'
const fiveLines='第一行风向\n第二行天气\n第三行天色\n第四行船票\n第五行渡口'
const multiline='这条只属于渡口的对话\n'+fiveLines
async function checkComposer(field) {
 const frame=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
 const update=value=>{
   field.value=value
   field.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
 }
 const prior=field.value
 update(fiveLines)
 await frame()
 const height=field.offsetHeight
 const line=parseFloat(getComputedStyle(field).lineHeight)
 if(Math.abs(field.clientHeight-5*line)>1)return false
 if(height<138||height>142||field.scrollHeight>field.clientHeight+1)return false
 update(fiveLines+'\n船靠岸了')
 await frame()
 if(field.offsetHeight!==height||field.scrollHeight<=field.clientHeight)return false
 if(Math.abs(field.scrollHeight-field.clientHeight-line)>1)return false
 // The resize callback may fire while the user is reading the first line.
 // Check WKWebView itself, without depending on a physical IME being present.
 field.scrollTop=0
 await frame()
 const start=field.selectionStart,end=field.selectionEnd,value=field.value
 const originalTop=field.scrollTop
 const w=innerWidth,h=innerHeight
 let changed=false
 const observer=new MutationObserver(()=>{changed=true})
 observer.observe(field,{attributes:true,attributeFilter:['style']})
 try{
   for(let i=0;i<3;i++)window.dispatchEvent(new Event('resize'))
   await frame()
 }finally{observer.disconnect()}
 if(w===innerWidth&&h===innerHeight&&(changed||Math.abs(field.scrollTop-originalTop)>1))return false
 if(field.value!==value||field.selectionStart!==start||field.selectionEnd!==end)return false
 const button=field.closest('.agentBar,.composer').querySelector('[data-act="send"],[data-do="agent:send"]')
 field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
 let entered=false
 const enter=()=>{entered=true}
 field.addEventListener('keydown',enter)
 try{
   field.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',isComposing:true,bubbles:true,composed:true,cancelable:true}))
 }finally{field.removeEventListener('keydown',enter)}
 if(entered)return false
 if(button.dispatchEvent(new Event('touchstart',{bubbles:true,cancelable:true,composed:true})))return false
 field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true}))
 update(prior)
 await frame()
 return true
}
async function capture(stage){
 checkpoint='capture-'+stage
 await document.fonts.ready
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
 const response=await store('capture',undefined,stage)
 if(!response.ok)throw Error('capture')
}
if(first.value===null){
 await capture('home')
 if(!facesRight(q('.welcome img[src="magua.png"]')))return 'home-mascot-mismatch'
 await click(d('phone:settings'))
 await capture('settings')
 await click(d('phone:display'))
 q('input[name=font][value=large]').click()
 await capture('style')
 await click(d('phone:saveStyle'))
 await until(()=>q(d('phone:display')))
 await click(d('close'))
 await click(d('phone:tools'))
 await click(d('phone:routine'))
 await until(()=>q('.steps'))
 await capture('tools')
 await click(d('phone:cancel'))
 checkpoint='journal'
 if(!window.MaguaNative.phoneJournal?.()||!window.maguaIPhone)return 'iphone-missing'
 const draft=await until(()=>q('#homePrompt'))
 if(!await checkComposer(draft))return 'home-height-mismatch'
 draft.value='周五的草稿'
 draft.dispatchEvent(new Event('input',{bubbles:true}))
 if(await window.maguaIPhone.shortcut('focus')!==false)return 'shortcut-mismatch'
 await click('.iphoneNotice button')
}else if(document.documentElement.dataset.font!=='large')return 'style-not-restored'
if(first.value!==null){
 checkpoint='journal-reopen'
 await until(()=>q('#homePrompt')?.value==='第二天继续')
}
await click('[data-do="enter"][data-index="2"]')
const root=await until(()=>Array.from(document.body.children).find(x=>x.shadowRoot)?.shadowRoot)
const f=selector=>root.querySelector(selector)
async function tap(action){(await until(()=>f('[data-act="'+action+'"]'))).click();await sleep()}
await until(()=>f('#inbox'))
checkpoint='friend-mascot'
const badge=document.createElement('span')
badge.className='avatar mm'
badge.style.cssText='position:absolute;visibility:hidden'
root.append(badge)
try{
 await until(()=>getComputedStyle(badge,'::before').backgroundImage.includes('magua.png'))
 const scale=style=>style.transform==='none'?1:new DOMMatrix(style.transform).a
 if(scale(getComputedStyle(badge))*scale(getComputedStyle(badge,'::before'))!==-1)return 'double-mirror'
 badge.append(document.createElement('img'))
 if(scale(getComputedStyle(badge))!==1||getComputedStyle(badge,'::before').backgroundImage.includes('magua.png'))return 'portrait-mismatch'
}finally{badge.remove()}
const existing=!!f('.chatrow')
if(existing!==(first.value!==null))return 'incomplete-relaunch'
if(!existing){
 await tap('add')
 await until(()=>f('#book'))
 f('#name').value='裴舟'
 await tap('confirmAdd')
 await until(()=>f('#draft'))
 if(!await checkComposer(f('#draft')))return 'friend-height-mismatch'
 checkpoint='chat-tools'
 const more=await until(()=>f('.chatTools summary'))
 more.click()
 const tray=await until(()=>f('.chatTools[open]'))
 if(tray.querySelectorAll('button[data-act]').length!==3||f('#draft').getBoundingClientRect().width<innerWidth*.54)return 'chat-layout-mismatch'
 if(extended)await capture('chattools')
 more.click()
 await tap('pace')
 await capture('pace')
 checkpoint='credential-write'
 if(!f('#keepChat')?.checked)return 'vault-missing'
 f('#sessionKey').value='fixture-only'
 await tap('enableNatural')
 await until(()=>f('[data-pace]')?.textContent.includes('自动')||root.textContent.includes('系统钥匙串不可用'))
 if(!f('[data-pace]')?.textContent.includes('自动'))return 'keychain-failed'
 checkpoint='first-turn'
 for(const msg of ['明天去渡口吗？','我有两张船票。']){
   const field=f('#draft')
   field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
   field.value=msg
   if(!f('.composer [data-act="send"]').disabled)return 'send-during-preedit'
   field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true,data:msg}))
   await until(()=>f('.composer [data-act="send"]:enabled'))
   await tap('send')
   await until(()=>f('#draft')?.value==='')
 }
 await until(()=>f('#messages').textContent.includes('我在老地方等你'))
 if(f('#overlay').open||f('#messages').querySelectorAll('.message').length!==3)return 'wrong-turns'
 await capture('chat')
}else{
 if(!f('#rows').textContent.includes('我在老地方等你'))return 'friend-mismatch'
 f('.chatrow').click()
 await until(()=>f('#draft'))
 checkpoint='authorization'
 await until(()=>f('[data-pace]')?.textContent.includes('自动'))
 checkpoint='second-turn'
 f('#draft').value='明天去渡口吗？我有两张船票。'
 f('#draft').dispatchEvent(new Event('input',{bubbles:true}))
 await tap('send')
 await until(()=>f('#messages').querySelectorAll('.message:not(#incoming)').length===5)
 await tap('pace')
 checkpoint='forget'
 await tap('clearSession')
 await until(()=>f('[data-pace]')?.textContent==='开启接话')
 if(f('[data-pace]').textContent!=='开启接话')return 'forget-mismatch'
}
checkpoint='agent'
await tap('home')
if(!existing){
 const entry=await until(()=>q('#homePrompt'))
 entry.value='明天去渡口吗？我有两张船票。'
 entry.dispatchEvent(new Event('input',{bubbles:true}))
 await click(d('agent:send'))
 // The streaming text is visible before the Agent's file commit. Only the
 // completed message owns an avatar, so measure that row after it is mounted.
 await until(()=>!q('#liveReply')&&q('#agentDraft:not([disabled])')&&
   q('.talkLog .talkLine:not(.sent)')?.textContent.includes('老地方等你'))
 const avatar=q('.talkLog .talkLine:not(.sent) img[src="magua.png"]')
 if(!q('#sheet>.row .talkActions')||q('#sheet>.row h2 img')||!facesRight(avatar)||
    avatar.getBoundingClientRect().width!==32||avatar.nextElementSibling.getBoundingClientRect().left<=avatar.getBoundingClientRect().right||
    q('.talkLog .talkLine.sent img'))return 'agent-layout-mismatch'
 await capture('agent')
 const unsent=await until(()=>q('#agentDraft:not([disabled])'))
 if(!await checkComposer(unsent))return 'agent-height-mismatch'
 unsent.value=multiline
 unsent.dispatchEvent(new Event('input',{bubbles:true}))
 if(extended){
   // UIKit rotates the scene. Composition events here are synthetic.
   const button=unsent.closest('.agentBar').querySelector('[data-do="agent:send"]')
   const visible=node=>{
     const b=node.getBoundingClientRect()
     return b.width>0&&b.height>0&&b.left>=-1&&b.right<=innerWidth+1&&b.top>=-1&&b.bottom<=innerHeight+1
   }
   // Match a user editing an existing draft. Starting composition in the
   // same frame as setup would freeze the empty field's one-line height.
   checkpoint='rotation-focus'
   unsent.focus({preventScroll:true})
   await until(()=>document.activeElement===unsent&&unsent.offsetHeight>=90)
   const caret=multiline.indexOf('第四行')+1
   // Each line of this short fixture fits even at the narrowest test width.
   const rowVisible=()=>{
     const style=getComputedStyle(unsent)
     const line=parseFloat(style.lineHeight)
     const row=multiline.slice(0,caret).split('\n').length-1
     const top=parseFloat(style.paddingTop)+row*line-unsent.scrollTop
     return document.activeElement===unsent&&top>=-1&&top+line<=unsent.clientHeight+1
   }
   unsent.setSelectionRange(caret,caret)
   unsent.scrollTop=0
   unsent.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'du'}))
   for(const direction of ['landscape','portrait']){
     checkpoint='rotate-'+direction
     const wide=direction==='landscape'
     if(!(await store('testOrientation',undefined,direction)).ok)return 'orientation-request-failed'
     await until(()=>(wide?innerWidth>innerHeight:innerHeight>innerWidth)&&visible(unsent)&&visible(button))
     await new Promise(done=>setTimeout(done,500))
     if(!(wide?innerWidth>innerHeight:innerHeight>innerWidth)||!visible(unsent)||!visible(button))return 'rotation-layout-failed'
     const line=parseFloat(getComputedStyle(unsent).lineHeight)
     const rows=unsent.clientHeight/line
     if(rows<1||rows>5||!Number.isInteger(rows))return 'rotation-partial-row'
     if(!rowVisible())return 'rotation-row-clipped'
     const offset=unsent.scrollTop
     window.dispatchEvent(new Event('resize'))
     await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
     if(Math.abs(unsent.scrollTop-offset)>1||!rowVisible())return 'rotation-row-jump'
     if(unsent!==q('#agentDraft')||unsent.value!==multiline||unsent.selectionStart!==caret||unsent.selectionEnd!==caret)return 'rotation-draft-mismatch'
     if(button.dispatchEvent(new Event('touchstart',{bubbles:true,cancelable:true,composed:true})))return 'rotation-send-unprotected'
     if(wide){
       await capture('landscape')
       // A keyboard can end a changed composition without a payload or final input.
       unsent.setRangeText('湖',caret,caret,'end')
       unsent.scrollTop=0
       unsent.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}))
       await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
       if(!rowVisible()||unsent.selectionStart!==caret+1||unsent.value!==multiline.slice(0,caret)+'湖'+multiline.slice(caret))return 'empty-commit-hidden'
       unsent.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,data:'du'}))
       unsent.setRangeText('',caret,caret+1,'end')
       unsent.setSelectionRange(caret,caret)
     }
   }
   // Simulate a keyboard leaving the active line offscreen on confirmation.
   unsent.scrollTop=0
   unsent.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:'渡'}))
   const settleDraft=()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
   await settleDraft()
   if(!rowVisible()||unsent.selectionStart!==caret||unsent.selectionEnd!==caret||unsent.value!==multiline)return 'commit-row-hidden'
   unsent.setSelectionRange(multiline.length,multiline.length)
   await settleDraft()
   unsent.scrollTop=0
   await settleDraft()
   if(unsent.scrollHeight<=unsent.clientHeight||unsent.scrollTop>1)return 'draft-scroll-setup'
   // Run the keyboard layout pass with an unchanged five-line field.
   window.maguaIPhone.fitChatDraft()
   await settleDraft()
   if(Math.abs(unsent.scrollTop)>1||document.activeElement!==unsent||unsent.value!==multiline||
      unsent.selectionStart!==multiline.length||unsent.selectionEnd!==multiline.length)return 'draft-scroll-jump'
   unsent.setSelectionRange(caret,caret)
   await settleDraft()
   await capture('multiline')
   unsent.blur()
 }
 await click(d('close'))
 q('#homePrompt').value='第二天继续'
 q('#homePrompt').dispatchEvent(new Event('input',{bubbles:true}))
}else{
 await click(d('agent:history'))
 await click(d('agent:resume'))
 await until(()=>facesRight(q('.talkLog .talkLine:not(.sent) img[src="magua.png"]')))
 if(!q('.talkLog')?.textContent.includes('老地方等你'))return 'agent-mismatch'
 if(q('#agentDraft')?.value!==multiline)return 'thread-draft-mismatch'
 await click(d('close'))
 if(q('#homePrompt')?.value!=='第二天继续')return 'home-draft-mismatch'
}
checkpoint='book'
if(!existing){
 await click('[data-do="enter"][data-index="0"]')
 const shelf=await until(()=>q('#screen.shelf .empty'))
 const box=shelf.getBoundingClientRect()
 if(Math.abs((box.left+box.right)/2-innerWidth/2)>3)return 'shelf-layout-mismatch'
 if(extended)await capture('library')
 await click(d('back'))
 await until(()=>q('#homePrompt'))
}
await click(d('phone:continue'))
if(existing){
 if((await until(()=>q('#page'))).value!==text)return 'mismatch'
 await capture('relaunch')
 // Only the disposable offline fixture gets a second chapter.
 checkpoint='dense-create'
 await click(d('add'))
 const title=await until(()=>q('#title'))
 title.value='尾声'
 await click(d('addUnit'))
 const editor=await until(()=>q('#page')?.value===''&&q('#page'))
 const body='甲'.repeat(8191)+'过河😀'+'乙'.repeat(144000)+'行\n'.repeat(19000)+'尾声'
 editor.value=body
 editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertFromPaste'}))
 checkpoint='dense-segment'
 await until(()=>q('#chapterParts')&&!q('#chapterParts').hidden)
 if(editor.value.length>9216)return 'unsplit-editor'
 await until(()=>q('#status')?.textContent==='已存本机')
 await click(d('choosePart'))
 await click(d('findChapter'))
 const input=await until(()=>q('#chapterQuery'))
 input.value='过河'
 await click('#sheet '+d('findForward'))
 checkpoint='dense-replace'
 if(editor.value.slice(editor.selectionStart,editor.selectionEnd)!=='过河')return 'crossing-mismatch'
 editor.setRangeText('长夜归舟',editor.selectionStart,editor.selectionEnd,'end')
 editor.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertReplacementText'}))
 await until(()=>q('#status')?.textContent==='已存本机')
 await click(d('endFind'))
 await click(d('choosePart'))
 await click(d('lastPart'))
 if(!editor.value.endsWith('尾声')||editor.selectionStart!==editor.value.length)return 'end-caret-mismatch'
 checkpoint='dense-back'
 await click(d('back'))
 await until(()=>q('#screen.shelf'))
 await click(d('back'))
 await until(()=>q('#homePrompt'))
 await click(d('phone:continue'))
 const tail=await until(()=>q('#page'))
 await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
 if(!tail.value.endsWith('尾声')||tail.selectionStart!==tail.value.length)return 'end-resume-mismatch'
 return 'reopened'
}
await until(()=>q('#title'))
q('#title').value='月河来信'
await click(d('create'))
const page=await until(()=>q('#page'))
checkpoint='ime-commit'
page.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
page.value='duchuan'
page.dispatchEvent(new InputEvent('input',{isComposing:true,bubbles:true}))
if(window.maguaIPhone.back()!==false||q('#count').textContent.trim()!=='0 字')return 'ime-candidate-mismatch'
page.value=text
// No trailing input event. A cold relaunch must read back this exact text.
page.dispatchEvent(new CompositionEvent('compositionend',{data:text,bubbles:true}))
if(q('#count').textContent.trim()==='0 字')return 'ime-commit-mismatch'
await until(()=>q('#status').textContent==='已存本机')
if(!q('#bookQuestion'))return 'composer-missing'
if(!q('.editorTitle #status')||!q('.editorTools')||q('#page').getBoundingClientRect().height<48)return 'editor-layout-mismatch'
await capture('writing')
await click('.editorTools '+d('phone:more'))
await until(()=>q('#sheet[open] .actionList'))
if(extended)await capture('actions')
await click(d('close'))
if(q('#page')?.value!==text)return 'toolbar-mismatch'
return 'saved'
}catch{return checkpoint+'-failed'}
