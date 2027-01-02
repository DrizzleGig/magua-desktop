// Synthetic data only. Exercise the real controls and the scoped native channel.
let mark='start'
try{
  const q=s=>document.querySelector(s)
  const wait=async f=>{
    for(let i=0;i<620;i++){
      const value=await f()
      if(value)return value
      await new Promise(r=>setTimeout(r,80))
    }
    throw Error()
  }
  const expect=ok=>{if(!ok)throw Error()}
  const wire=async(op,arg=null)=>JSON.parse(await window.webkit.messageHandlers.maguaWriting36.postMessage([op,arg]))
  const send=async(op,arg=null)=>{
    const reply=await wire(op,arg)
    expect(reply.ok)
    return reply.value
  }
  const tap=async action=>{
    await new Promise(resolve=>requestAnimationFrame(resolve))
    ;(await wait(()=>q('[data-do="'+action+'"]:not([disabled])'))).click()
  }
  const type=(field,text)=>{
    field.focus()
    field.value=text
    field.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText'}))
  }
  const name='novel_36',body='白云与江水。🌙',more='桥边。',draft='码头等你\n一起走。'
  const person='a'.repeat(32)
  mark='world'
  await wait(()=>q('#homePrompt'))
  expect(!window.writing36&&!window.iphone31&&!window.webkit.messageHandlers.magua31&&!window.webkit.messageHandlers.maguaLab)
  expect(!window.startHomeCheck&&!window.finishHomeCheck&&!window.startLoginCheck&&!window.finishLoginCheck)
  expect(!window.startReceiptCheck&&!window.finishReceiptCheck)
  expect(!window.startEditCheck&&!window.finishEditCheck&&!window.finishWakeCheck)
  const state=await send('status')
  expect(!('uid' in state||'token' in state||'ticket' in state))
  expect(state.phase===(step==='registered'?'guest':'locked'))
  mark='denied'
  expect(!(await wire('save',{serial:'old',arg:{}})).ok)
  expect(!(await wire('open','fanfic')).ok)
  const resume=step==='resumed',chat=step==='chatted',register=step==='registered'
  const offline=resume||chat
  mark='panel'
  await tap(offline?resume?'phone:continue':'phone:lastChat':'cloud:devices')
  await wait(()=>q('#loginName'))
  const novel=q('#syncNovel'),friends=q('#syncRoleplay'),remember=q('#rememberOffline')
  mark='grants'
  expect(!remember.checked)
  for(const el of [novel,friends,remember]){
    expect(el.offsetWidth>=20&&el.parentElement.offsetHeight>=44)
  }
  if(offline){
    expect(!novel.checked&&!friends.checked)
    const wrong=resume?friends:novel
    wrong.click()
    await tap('cloud:offline')
    await wait(()=>q('#sheetError')?.textContent?.includes(resume?'长篇':'好友'))
    expect(!q('#page'))
    wrong.click()
  }
  if(!chat&&!novel.checked)novel.click()
  if(!resume&&!friends.checked)friends.click()
  remember.click()
  if(resume){
    mark='wrong-password'
    type(q('#loginName'),name)
    type(q('#loginPassword'),fixture+'x')
    await tap('cloud:offline')
    await wait(()=>!q('#loginPassword').value&&q('#sheetError')?.textContent&&!q('#sheetError').textContent.includes('勾选'))
    expect((await send('status')).phase==='locked')
  }
  if(step==='verified'){
    mark='slow-login'
    type(q('#loginName'),name)
    type(q('#loginPassword'),fixture)
    await tap('cloud:login')
    await wait(()=>!q('#loginPassword')?.value&&q('#sheetError')?.textContent)
    mark='late-login'
    expect(q('#sheetError').textContent.includes('登录超时'))
    expect(q('#loginName')?.value===name&&!q('#loginPassword').value)
    expect((await send('status')).phase==='locked'&&!q('#page'))
    expect(novel.checked&&friends.checked&&remember.checked)
    expect(!(await wire('open','novel')).ok&&!(await wire('open','roleplay')).ok)
  }
  mark='authenticate'
  type(q('#loginName'),name)
  type(q('#loginPassword'),fixture)
  await tap(register?'cloud:register':offline?'cloud:offline':'cloud:login')
  await wait(()=>!q('#loginName'))
  expect((await send('status')).phase===(offline?'offline':'online'))
  if(register||resume){
    if(register){
      mark='create'
      await tap('phone:continue')
      type(await wait(()=>q('#title')),'试写')
      await tap('create')
    }
    mark='editor'
    const el=await wait(()=>q('#page'))
    if(resume){
      mark='caret'
      await wait(()=>el.value===body&&el.selectionStart===body.length&&el.selectionEnd===body.length)
      el.focus()
      el.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true}))
      el.setRangeText(more,body.length,body.length,'end')
      mark='pause-composition'
      const changes=[]
      const observe=e=>changes.push(e.detail)
      const focus=active=>window.dispatchEvent(new CustomEvent('maguaForeground',{detail:active}))
      window.addEventListener('writingLifecycleCheck',observe)
      try{
        el.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,data:''}))
        focus(false)
        mark='pause-save'
        await wait(()=>changes.some(x=>!x.active))
        expect(changes.every(x=>!x.saving)&&el.value===body+more)
        expect(q('#status')?.textContent.includes('离线'))
        mark='pause-resume'
        changes.length=0
        focus(true)
        await wait(()=>changes.some(x=>x.active))
        expect(el.selectionStart===(body+more).length&&el.selectionEnd===el.selectionStart)
      }finally{window.removeEventListener('writingLifecycleCheck',observe)}
    }else{
      mark='scope-refusal'
      expect(!(await wire('resumePending')).ok)
      type(el,body)
    }
    mark='save'
    await wait(()=>q('#status')?.textContent.includes(resume?'离线':'待同步'))
    el.blur()
    await tap('back')
    await wait(()=>!q('#page')&&q('#screen.shelf'))
    await tap('back')
    await wait(()=>q('#homePrompt'))
    if(register){
      mark='pending-home'
      await wait(()=>q('#accountStatus')?.textContent.includes('待同步'))
      let online=false
      const changed=()=>{online=true}
      window.addEventListener('online',changed)
      try{
        expect(!(await wire('resumePending',{mode:'novel'})).ok)
        mark='automatic-home'
        await wait(()=>{
          const text=q('#accountStatus')?.textContent
          return text?.includes('已同步')&&!text.includes('待同步')
        })
        expect(!online)
        const info=await send('status')
        expect(['updated','current'].includes(info.results.novel))
      }finally{window.removeEventListener('online',changed)}
    }
    mark='chapter-check'
    const x=await send('open','novel')
    const text=body+(resume?more:'')
    expect(x.db.records.length===1&&x.db.records[0].units[0].text===text&&x.db.resume.cursor===text.length)
    await send('close',{serial:x.serial})
    if(register){
      mark='chat-seed'
      const {serial,db}=await send('open','roleplay')
      db.friends={
        people:{[person]:{name:'青石',book:'雨',day:Math.floor(Date.now()/86400000),chapter:1,rate:1,max:3,limit:2,sourceId:'3'.repeat(64)}},
        rooms:{[person]:{name:'青石',members:[person],time:'',bg:'mist',changed:100,messages:[['self','明天出发。','b'.repeat(32)]],evidence:{}}},
        drafts:{[person]:draft},pics:{},sources:{}
      }
      db.chatDevice={[person]:{cursor:2,read:'b'.repeat(32),quotes:{},resumeHere:true}}
      await send('save',{serial,arg:db})
      await send('close',{serial})
      expect(!(await wire('save',{serial,arg:db})).ok)
      mark='chat-receipt'
      await wait(async()=>(await send('status')).results.roleplay==='unconfirmed')
      mark='chat-wake'
      // The seed used the native channel directly. Let the home page observe
      // the current receipt through its regular foreground callback.
      window.dispatchEvent(new CustomEvent('maguaForeground',{detail:true}))
      await wait(()=>q('#accountStatus')?.textContent.includes('本机保存未确认'))
      await tap('cloud:devices')
      mark='chat-guidance'
      const action=()=>q('[data-do="cloud:refresh"]')?.textContent
      await wait(()=>action()==='核对后同步')
      expect(q('#nativeAccountDetail').textContent.includes('本机好友和已发消息'))
      expect(!q('#nativeAccountDetail').textContent.includes('本机正文'))
      await send('refresh','online')
      expect((await send('status')).results.roleplay==='unconfirmed')
      mark='chat-manual'
      await tap('cloud:refresh')
      await wait(()=>action()==='立即同步')
      expect(['updated','current'].includes((await send('status')).results.roleplay))
      mark='foreground-read'
      const change=async active=>{
        let seen=false
        const observe=e=>{if(e.detail.active===active)seen=true}
        window.addEventListener('writingLifecycleCheck',observe)
        try{
          window.dispatchEvent(new CustomEvent('maguaForeground',{detail:active}))
          await wait(()=>seen)
        }finally{window.removeEventListener('writingLifecycleCheck',observe)}
      }
      await change(false)
      await change(true)
      expect((await send('status')).results.roleplay==='pending')
      mark='foreground-retry'
      await change(false)
      await change(true)
      expect(['updated','current'].includes((await send('status')).results.roleplay))
    }
  }else if(chat){
    mark='chat-resume'
    const root=await wait(()=>Array.from(document.body.children).find(x=>x.shadowRoot)?.shadowRoot)
    const field=await wait(()=>root.querySelector('#draft'))
    await wait(()=>root.querySelector('#messages')?.textContent.includes('明天出发。')&&field.value===draft&&field.selectionStart===2)
    field.focus()
    field.setSelectionRange(2,2)
    field.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
    field.setRangeText('再',2,2,'end')
    field.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true,data:''}))
    mark='chat-back'
    field.blur()
    const back=()=>root.querySelector('[data-act="back"]')
    ;(await wait(back)).click()
    await wait(()=>!root.querySelector('#draft')?.offsetHeight)
    window.maguaIPhone.back()
    await wait(()=>q('#homePrompt')&&!root.host.isConnected&&!q('#screen').inert)
  }else{
    mark='readback'
    const novel=await send('open','novel')
    expect(novel.db.records.length===1&&novel.db.records[0].units[0].text===body+more&&novel.db.resume.cursor===(body+more).length)
    await send('close',{serial:novel.serial})
    const saved=await send('open','roleplay')
    expect(saved.db.friends.drafts[person]==='码头再等你\n一起走。'&&saved.db.chatDevice[person].cursor===3)
    expect(saved.db.friends.rooms[person].messages.length===1)
    await send('close',{serial:saved.serial})
    mark='logout'
    await tap('cloud:devices')
    mark='logout-tap'
    await tap('cloud:logout')
    mark='logout-wait'
    await wait(()=>!q('#sheet[open]'))
    expect((await send('status')).phase==='guest')
  }
  return step
}catch{return 'failed-'+mark}
