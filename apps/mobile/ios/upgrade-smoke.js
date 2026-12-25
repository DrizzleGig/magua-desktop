// Body of a WKWebView.callAsyncJavaScript injected only in a fresh simulator.
// Do not bootstrap a missing library on the second or third launch.
let step='entry'
try {
  if (!window.maguaIPhone || !window.maguaHandset || window.MaguaAccount) return 'wrong-target'
  const old=typeof window.maguaIPhone.trackReading!=='function'
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const wait=async check=>{
    for(let i=0;i<160;i++){
      const item=await check()
      if(item)return item
      await pause(90)
    }
    throw Error('timeout')
  }
  const get=selector=>document.querySelector(selector)
  const find=selector=>get('.handsetChat')?.shadowRoot?.querySelector(selector)
  const tap=async lookup=>{(await wait(lookup)).click();await pause(85)}
  const action=key=>tap(()=>get('[data-do="'+key+'"]'))
  const act=key=>tap(()=>find('[data-act="'+key+'"]'))
  const prefix=key=>tap(()=>find('[data-act^="'+key+':"]'))
  const type=async (lookup,value)=>{
    const field=await wait(lookup)
    field.value=value
    field.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
  }
  let next=950000
  const load=async mode=>{
    const value=await new Promise((resolve,reject)=>{
      const id=++next,parent=window.maguaResult
      const timeout=setTimeout(()=>{window.maguaResult=parent;reject(Error('storage timeout'))},15000)
      window.maguaResult=(key,ok,value)=>{
        if(key!==id)return parent(key,ok,value)
        clearTimeout(timeout)
        window.maguaResult=parent
        if(ok)resolve(value)
        else reject(Error('read failed'))
      }
      window.webkit.messageHandlers.magua.postMessage(JSON.stringify({op:'load',mode,id}))
    })
    return value==null?null:JSON.parse(value)
  }
  const memory=async()=>{
    if(!find('.chatTools[open]'))await tap(()=>find('.chatTools summary'))
    await act('memory')
    await wait(()=>find('#memo'))
  }
  const closeMemory=async()=>{
    await act('close')
    if(find('#overlay[open] #memo'))await act('close')
    await wait(()=>!find('#overlay[open]'))
  }
  const one='邮差又走过那条旧街。', two='这封信迟了十五年。', extra='\n补记：桥边那棵树长高了。'
  const author='小舟',note='会把回信留在码头。',alias='老朋友'
  const draft='明天我想去看海。\n还有一句没写完，\n等我回来。'
  const lost='我喜欢冰咖啡。',kept='我喜欢看海。'
  const before=await load('novel')
  const prior=await load('roleplay')
  if(old&&(before||prior))return 'unexpected-seed'
  if(!old&&(!before||!prior))return 'missing-predecessor'
  const last=before?.records[0]?.units[1]?.text
  const reopened=last===two+extra
  if(!old&&(!reopened&&last!==two||before.records[0].units[0].text!==one))return 'old-text-mismatch'
  step='chapters'
  await action('phone:continue')
  if(old){
    await type(()=>get('#title'),'街角邮局')
    await action('create')
    await type(()=>get('#page'),one)
    await wait(async()=> (await load('novel'))?.records[0]?.units[0]?.text===one)
    await action('add')
    await type(()=>get('#title'),'第二章')
    await action('addUnit')
    await type(()=>get('#page'),two)
  }else{
    if((await wait(()=>get('#page'))).value!==last)return 'resume-mismatch'
    if(!reopened)await type(()=>get('#page'),two+extra)
  }
  await wait(async()=> (await load('novel'))?.records[0]?.units[1]?.text===(old?two:two+extra))
  await action('back')
  await wait(()=>get('#screen.shelf'))
  await action('back')
  await wait(()=>get('#homePrompt'))
  step='chat'
  await action('phone:lastChat')
  if(old){
    await act('card')
    await type(()=>find('#cardName'),author)
    await type(()=>find('#rel-persona'),'每年夏天都会回到这座小城。')
    await type(()=>find('#rel-address'),'宁宁')
    await act('saveCard:')
    await wait(()=>find('#draft'))
    await act('settings')
    await type(()=>find('#remark'),alias)
    await prefix('apply')
    await memory()
    await type(()=>find('#memo'),note)
    await prefix('rememberNote')
    await memory()
    await prefix('growth')
    await prefix('learn')
    await closeMemory()
    for(const msg of [lost,kept]){
      await type(()=>find('#draft'),msg)
      await act('send')
      await wait(()=>find('#messages')?.textContent.includes(msg))
    }
    step='withdraw'
    await memory()
    await prefix('growth')
    await tap(()=>[...find('#overlay').querySelectorAll('.pane,.factEntry')].find(el=>el.textContent.includes(lost))?.querySelector('[data-act^="forgetFact:"]'))
    await wait(()=>!find('#overlay')?.textContent.includes(lost))
    await closeMemory()
    await type(()=>find('#draft'),draft)
  }
  step='verify'
  if((await wait(()=>find('#draft'))).value!==draft)return 'draft-mismatch'
  const shelf=await wait(async()=>{
    const friends=(await load('roleplay'))?.friends
    return friends&&Object.values(friends.drafts||{}).includes(draft)?friends:null
  })
  const keys=Object.keys(shelf.people)
  if(keys.length!==1||shelf.people[keys[0]].name!==author)return 'friend-mismatch'
  const r=shelf.rooms[keys[0]]
  if(r.memo!==note||r.remark!==alias||r.messages.length!==2||r.messages[0][1]!==lost||
     r.messages[1][1]!==kept||!r.forgotten?.includes(r.messages[0][2]))return 'chat-mismatch'
  await memory()
  if(find('#memo').value!==note)return 'note-mismatch'
  await prefix('growth')
  const shown=await wait(()=>find('#overlay')?.textContent.includes(kept)&&find('#overlay').textContent)
  if(shown.includes(lost))return 'withdrawal-lost'
  await closeMemory()
  return old?'seeded':reopened?'reopened':'upgraded'
}catch{
  return step+'-failed'
}
