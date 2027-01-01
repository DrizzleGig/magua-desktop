// Body of a WKWebView.callAsyncJavaScript injected only in a fresh simulator.
// Do not bootstrap a missing library on the second or third launch.
let step='entry'
try {
  if (!window.maguaIPhone || !window.maguaHandset || window.MaguaAccount) return 'wrong-target'
  const old=window.maguaLocalPieces!==1||typeof upgradeStage==='string'&&upgradeStage==='seeded'
  const stage=typeof upgradeStage==='string'?upgradeStage:''
  if(stage&&stage!=='seeded'&&(!Book.localPages()||old))return 'unexpected-storage'
  const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  const wait=async (check,attempts=160)=>{
    for(let i=0;i<attempts;i++){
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
  // A snapshot can issue three reads at once. Route by id, including when
  // replies arrive in submission order. Forward unrelated UI replies.
  const pendingReads=new Map(),parent=window.maguaResult
  function route(key,ok,value){
    const complete=pendingReads.get(key)
    if(!complete)return parent(key,ok,value)
    complete(ok,value)
  }
  const fetchLocal = (op,mode,text,base) => new Promise((resolve,reject)=>{
    const id=++next
    const timer=setTimeout(()=>finish(false,null,'TimeoutError'),15000)
    function finish(ok,value,kind){
      if(!pendingReads.delete(id))return
      clearTimeout(timer)
      if(!pendingReads.size&&window.maguaResult===route)window.maguaResult=parent
      if(ok)resolve(value)
      else reject(Object.assign(Error('native storage'),{name:kind||'StorageError'}))
    }
    pendingReads.set(id,finish)
    window.maguaResult=route
    try{
      window.webkit.messageHandlers.magua.postMessage(JSON.stringify({op,mode,id,text,base}))
    }catch{finish(false)}
  })
  const evidence=async label=>{
    if(typeof captureUpgradeView==='undefined'||!captureUpgradeView)return
    step='snapshot-'+label
    await document.fonts.ready
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    if(await fetchLocal('capture',undefined,label)!=='captured')throw Error('missing snapshot')
  }
  const load=async mode=>{
    let raw=await fetchLocal('load',mode)
    if(raw==null)return null
    let db=JSON.parse(raw)
    if(mode!=='novel'||![2,3].includes(db.format))return db
    // A save can retire one of the pages after the probe read the index.
    // Only retry a superseded index. An unreadable current page is a failure.
    for(let attempt=0;;attempt++){
      const reader=Book.pageStorage((op,data)=>fetchLocal(op,data.mode,data.text))
      try{return await reader.snapshot(Book.pageIndex(raw))}
      catch(err){
        if(attempt>=3)throw err
        const next=await fetchLocal('load',mode)
        const updated=JSON.parse(next)
        if(![2,3].includes(updated?.format)||!(updated.generation>db.generation))throw err
        db=updated
        raw=next
      }
    }
  }
  // The 20010 chat ignores taps during its asynchronous native save. A
  // visible message (or a hidden dialog left in the DOM) isn't a receipt.
  const savedRoom=async check=>wait(async()=>{
    const rooms=Object.values((await load('roleplay'))?.friends?.rooms||{})
    return rooms.length===1&&check(rooms[0])
  })
  const closed=()=>wait(()=>!find('#overlay[open]'))
  // A save may flush a second generation for cursor and read state. Probe
  // only read-only navigation while the chat finishes. Never replay edits.
  const openPanel=async (key,field)=>{
    await closed()
    await wait(()=>{
      if(find('#overlay[open]'))return find('#overlay[open] '+field)
      if(key==='memory'&&!find('.chatTools[open]'))find('.chatTools summary')?.click()
      find('[data-act="'+key+'"]')?.click()
    })
  }
  const memory=()=>openPanel('memory','#memo')
  const closeMemory=async()=>{
    const panel=await wait(()=>find('#overlay[open] [data-act^="learn:"]'))
    await act('close')
    await wait(()=>!panel.isConnected||!find('#overlay[open]'))
    if(find('#overlay[open] #memo'))await act('close')
    await closed()
  }
  const one='邮差又走过那条旧街。', two='这封信迟了十五年。', extra='\n补记：桥边那棵树长高了。'
  const author='小舟',note='会把回信留在码头。',alias='老朋友'
  const draft='明天我想去看海。\n还有一句没写完，\n等我回来。'
  const lost='我喜欢冰咖啡。',kept='我喜欢看海。'
  const before=await load('novel')
  const prior=await load('roleplay')
  if(old&&(before||prior))return 'unexpected-seed'
  if(!old&&(!before||!prior))return 'missing-predecessor'
const recovered='\n最后的回信还在码头。\n我明天回来。'
  const tail='\n港口又亮了一盏灯。'
  const blocked='\n这句只能另存。'
  const longText=one+'\n'+Array.from({length:12000},(_,i)=>'第'+i+'天，邮差沿着长长的河堤走过，街上的孩子正等着回信。\n').join('')+'落款'
  const io=(op,data)=>fetchLocal(op,data.mode,data.text,data.base)
  const novel=()=>load('novel')
  if(stage==='increment'||stage==='continued'){
    step='delta'
    let expected='风'.repeat(28000)+longText+tail+'港'.repeat(28000)
    const history=[]
    const readIndex=()=>fetchLocal('load','novel').then(Book.pageIndex)
    for(let i=0;i<5;i++){
      const insert='第'+i+'次小舟又回到那座红桥'
      const at=[0,expected.indexOf('第6000天'),expected.length,expected.indexOf('第3000天'),0][i]
      if(at<0||insert.length!==12)return 'delta-fixture'
      const text=expected.slice(0,at)+insert+expected.slice(at)
      if(stage==='increment'){
        step='delta-load'
        const db=await readIndex(),book=db.records[0]
        const previous=book.units[0].page
        const writes=[]
        const store=Book.pageStorage((op,data)=>{
          if(op==='pagePut')writes.push(data.text.split('\n',1)[0])
          return io(op,data)
        })
        const unit=await store.load(book,book.units[0])
        if(unit.text!==expected)return 'delta-source'
        const segments=Book.textPages(expected,true)
        const cursor=segments.locate(at), value=segments.value
        Book.change(unit,segments.edit(value.slice(0,cursor)+insert+value.slice(cursor)),true)
        store.edited(unit,expected,segments)
        if(unit.text!==text)return 'delta-text'
        step='delta-save'
        const generation=db.generation
        await store.save(db,generation)
        const saved=await readIndex()
        if(saved.generation!==generation+1)return 'delta-generation'
        const current=saved.records[0].units[0].page
        const keys=page=>page.layout[0].map(k=>page.parts[k][0])
        const prior=new Set(keys(previous))
        const reused=keys(current).filter(key=>prior.has(key)).length
        // The fourth edit also absorbs a neighboring 12-character span.
        // Verify the real writes, including the descriptor and the old revision.
        const removed=[0,1,1,2,0][i], added=[1,2,1,2,1][i]
        const changed=keys(current).filter(key=>!prior.has(key))
        const historyKeys=current.layout[1].map(k=>current.parts[k][0])
        if(reused!==prior.size-removed||changed.length!==added||
           historyKeys.join()!==keys(previous).join())return 'delta-reuse'
        if(writes.length!==added+1||!writes.includes(current.key)||
           changed.some(key=>!writes.includes(key)))return 'delta-writes'
      }
      history.unshift(expected)
      expected=text
    }
    step='delta-read'
    const unit=(await novel()).records[0].units[0]
    if(unit.text!==expected||unit.history.length!==10||history.some((text,i)=>unit.history[i]!==text))return 'delta-history'
    return stage
  }
  if(['sparse','sparsecheck'].includes(stage)){
    step=stage
    const original=longText+tail
    const expected='风'.repeat(28000)+original+'港'.repeat(28000)
    const store=Book.pageStorage(io)
    const db=Book.pageIndex(await fetchLocal('load','novel'))
    const book=db.records[0],unit=await store.load(book,book.units[0])
    if(unit.text!==original)return 'unexpected-original'
    if(stage==='sparse'){
      Book.change(unit,expected,true)
      if(!await store.backup(unit,db.generation,28004))return 'sparse-write-failed'
    }
    const journal=JSON.parse(await fetchLocal('pageDraftGet','novel',''))
    const ranges=JSON.parse(journal[1])
    if(ranges.format!=='ranges-1'||ranges.edits.length!==2)return 'sparse-format'
    // Read the durable base through a separate reader, outside the editing session.
    const item=await Book.pageStorage(io).review(Book.pageIndex(await fetchLocal('load','novel')))
    if(item?.text!==expected||item.cursor!==28004)return 'sparse-readback'
    if(stage==='sparsecheck'){
      await action('phone:continue')
      await wait(()=>get('[data-do="rescueApply"]'))
      await action('rescueApply')
      await wait(async()=> (await novel()).records[0].units[0].text===expected)
      if(await fetchLocal('pageDraftGet','novel',''))return 'sparse-retained'
      // The 20016 path adopts the journal on the old binary before upgrading.
      if(typeof installedBuild!=='undefined' && installedBuild===20016)return stage
      step='restored-book-question'
      await wait(()=>{
        const q=get('#screen.writing #bookQuestion')
        return q?.value==='未发问题\n第二行仍留在本机。' && q.clientHeight>=48 &&
          q.scrollHeight<=q.clientHeight+1 && q.getBoundingClientRect().bottom<=innerHeight+1
      })
      await evidence('writing')
    }
    return stage
  }
  if(['review','restore'].includes(stage)){
    step='draft-proof'
    if(!await fetchLocal('pageDraftGet','novel',''))return 'missing-recovery-journal'
    step='draft-entry'
    await tap(()=>get('[data-do="phone:continue"]:not([disabled])'))
    step='draft-panel'
    await wait(()=>get('#sheet [data-do="rescueApply"]'),320)
    if(!get('#sheet').textContent.includes('我明天回来'))return 'draft-not-present'
    if(stage==='review'){
      await evidence('relaunch')
      step='draft-export'
      await action('rescueExport')
      await tap(()=>get('#sheet [data-do="close"]'))
      await wait(()=>get('#homePrompt'))
      return stage
    }
    await action('rescueApply')
    const field=await wait(()=>get('#page'))
    if(field.value!==two+extra+recovered)return 'draft-lost'
    await wait(async()=> (await novel()).records[0].units[1].text===two+extra+recovered)
    return stage
  }
  if(['limited','restored','blocked','checked'].includes(stage)){
    step='draft-'+stage
    await action('phone:continue')
    const field=await wait(()=>get('#page'))
    if(stage==='limited'){
      if(field.value!==two+extra&&field.value!==two)return 'draft-start'
      const starting=field.value
      await type(()=>field,two+extra+recovered)
      await wait(()=>get('#status').textContent.includes('恢复稿已存'))
      if((await novel()).records[0].units[1].text!==starting)return 'draft-replaced-original'
      return stage
    }
    if(stage==='restored'){
      if(field.value!==two+extra+recovered)return 'draft-duplicate'
      await action('units')
      await tap(()=>get('#sheet [data-do="switch"][data-index="0"]'))
      step='long-reader'
      await wait(()=>get('#page')!==field&&get('#chapterParts')&&!get('#chapterParts').hidden&&get('#status').textContent.includes('已存本机'))
      step='goto-end'
      await action('choosePart')
      await action('lastPart')
      const end=await wait(()=>get('#page')?.value.endsWith('落款')&&get('#page'))
      step='incremental-save'
      await type(()=>end,end.value+tail)
      await wait(async()=> (await novel()).records[0].units[0].text===longText+tail)
      return stage
    }
    if(!field.value.endsWith('落款'+tail)||field.value.length>18432)return 'wrong-tail'
    if(stage==='blocked'){
      await type(()=>field,field.value+blocked)
      await wait(()=>get('#status').textContent.includes('保存失败'))
      await action('exportPending')
      if(!get('#status').textContent.includes('保存失败')||!field.value.endsWith(blocked))return 'export-marked-saved'
    }
    const units=(await novel()).records[0].units
    if(units[0].text!==longText+tail||units[1].text!==two+extra+recovered)return 'original-changed'
    return stage
  }
  if(['nospace','interrupted','committed'].includes(stage)){
    step='migration-read'
    const raw=await fetchLocal('load','novel')
    const db=before
    if(db.format!==1||db.records.length!==1||db.records[0].units.length!==2||
       db.records[0].units[0].text!==longText||db.records[0].units[1].text!==two)return 'original-mismatch'
    let attempted=false
    const storage=Book.pageStorage((op,data)=>{
      if(op==='pageCommit')attempted=true
      return fetchLocal(op,data.mode,data.text,data.base)
    })
    step='migration-save'
    try{
      await storage.save(db,db.generation)
      return 'cut-missed'
    }catch(err){
      if(stage!=='nospace'||!attempted)return 'migration-failed'
      if(await fetchLocal('load','novel')!==raw)return 'shelf-changed'
      return 'nospace'
    }
  }
  const last=before?.records[0]?.units[1]?.text
  const reopened=last===two+extra
  if(!old&&(!reopened&&last!==two||before.records[0].units[0].text!==longText))return 'old-text-mismatch'
  step='chapters'
  if(reopened){
    step='restore-selection'
    if(before.phonePosition?.cursor!==2 || before.phonePosition.unit!==before.records[0].units[1].id)
      return 'checkpoint-missing'
    const selected=await new Promise(resolve=>{
      const watcher=new MutationObserver(()=>{
        const field=get('#page')
        if(!field)return
        watcher.disconnect()
        queueMicrotask(()=>{
          field.focus()
          field.setSelectionRange(0,field.value.length)
          requestAnimationFrame(()=>requestAnimationFrame(()=>{
            // Replacing with the same text must not duplicate it or alter the old fixture.
            const intact=field.value===last&&field.selectionStart===0&&field.selectionEnd===last.length
            if(intact)field.setRangeText(last)
            resolve(intact&&field.value===last)
          }))
        })
      })
      watcher.observe(document.body,{childList:true,subtree:true})
      get('[data-do="phone:continue"]').click()
    })
    if(!selected)return 'selection-collapsed'
  }else await action('phone:continue')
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
  step='chapter-readback'
  await wait(async()=> (await load('novel'))?.records[0]?.units[1]?.text===(old?two:two+extra))
  if(!old&&!reopened){
    step='checkpoint'
    await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)))
    const editor=get('#page')
    editor.focus()
    editor.setSelectionRange(2,2)
    editor.dispatchEvent(new Event('select'))
    window.dispatchEvent(new CustomEvent('maguaForeground',{detail:false}))
    await wait(async()=> (await load('novel'))?.phonePosition?.cursor===2)
  }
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
    step='card-save'
    await savedRoom(room=>room.card?.address==='宁宁')
    step='remark'
    await openPanel('settings','#remark')
    await type(()=>find('#remark'),alias)
    await prefix('apply')
    await closed()
    await savedRoom(room=>room.remark===alias)
    step='note'
    await memory()
    await type(()=>find('#memo'),note)
    await prefix('rememberNote')
    await closed()
    await savedRoom(room=>room.memo===note)
    step='enable-learning'
    await memory()
    await prefix('growth')
    const disabled=await wait(()=>find('#overlay[open] [data-act^="learn:"]'))
    await prefix('learn')
    // growthPanel replaces the button only after flush() resolves.
    await wait(()=>!disabled.isConnected&&find('#overlay[open] [data-act^="learn:"]'))
    await savedRoom(room=>room.learning==='begin')
    step='leave-learning'
    await closeMemory()
    for(const msg of [lost,kept]){
      step=msg===lost?'send-first':'send-second'
      await type(()=>find('#draft'),msg)
      await act('send')
      await wait(()=>find('#messages')?.textContent.includes(msg))
      await savedRoom(room=>room.messages?.at(-1)?.[1]===msg)
      if(msg===lost){
        await memory()
        if(find('#memo').value!==note)return 'note-mismatch'
        await act('close')
        await closed()
      }
    }
    step='withdraw'
    await memory()
    await prefix('growth')
    await tap(()=>[...find('#overlay').querySelectorAll('.pane,.factEntry')].find(el=>el.textContent.includes(lost))?.querySelector('[data-act^="forgetFact:"]'))
    await wait(()=>!find('#overlay')?.textContent.includes(lost))
    await savedRoom(room=>room.forgotten?.includes(room.messages[0][2]))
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
  step='check-growth'
  await prefix('growth')
  const shown=await wait(()=>find('#overlay')?.textContent.includes(kept)&&find('#overlay').textContent)
  if(shown.includes(lost))return 'withdrawal-lost'
  await closeMemory()
  if(old){
    step='legacy-seed'
    const shelf=await novel()
    const book=shelf.records[0],u=book.units[0]
    if(u.text!==one||book.units[1].text!==two)return 'legacy-text'
    u.text=longText
    u.revision++
    u.notes='批注：核对落款。'
    u.input='未发问题\n第二行仍留在本机。'
    u.history=Array.from({length:10},(_,i)=>'旧正文第'+i+'版。')
    u.proposal={...Book.baseline('novel',book,u),text:'候选：沿着河堤慢慢走。'}
    if(typeof Book.pageStorage==='function')await Book.pageStorage(io).save(shelf,shelf.generation)
    else await fetchLocal('save','novel',JSON.stringify({...shelf,generation:shelf.generation+1}),shelf.generation)
    const seeded=(await novel()).records[0].units[0]
    if(seeded.text!==longText||seeded.history.length!==10||seeded.input!==u.input)return 'legacy-readback'
  }
  return old?'seeded':reopened?'reopened':'upgraded'
}catch{
  return step+'-failed'
}
