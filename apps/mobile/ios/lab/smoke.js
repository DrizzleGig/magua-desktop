// Two independent v1 clients, ephemeral service, then a new process with transport disabled.
let phase = 'boot'
try {
  const $ = selector => document.querySelector(selector)
  const button = name => $('[data-do="'+name+'"]')
  const pause = () => new Promise(done=>setTimeout(done,70))
  async function wait(read, polls=650) {
    for (let i=0;i<polls;i++) {
      if (read()) return
      await pause()
    }
    throw Error(phase)
  }
  async function tap(name) {
    await wait(()=>button(name))
    button(name).click()
    await pause()
  }
  if (!window.webkit?.messageHandlers?.maguaLab) return 'lab-handler-missing'
  if (!window.MaguaAccount || !window.MaguaAvailability) return 'lab-script-missing'
  if (!window.crypto?.subtle) return 'lab-crypto-missing'
  if (window.maguaIPhoneChatVersion!==2) return 'lab-version-mismatch'
  const offline = window.maguaTestOffline === true
  // Each CI run owns a new loopback database. A lost register reply may
  // mean the account already exists. Never replay registration. One login
  // with the same test identity must succeed before any shelf is written.
  async function createFixture(user) {
    const connect = create => window.MaguaAccount(user,password,create,{remember:false})
    try { return await connect(true) }
    catch (error) {
      if (error?.name!=='TimeoutError' && error?.message!=='MAGUA_LAB_REGISTER_TIMEOUT') throw error
      const prior=phase
      phase+='-confirm'
      const account=await connect(false)
      phase=prior
      return account
    }
  }
  const name = 'fiction_author', password = 'simulator-only-20010'
  const initial = '桥头的第二盏灯亮了。', added = '小舟把伞推向林溪。'
  // Independent fixture. Exercise the real Swift file bridge and upload cache
  // across simctl terminate; only the temporary lab can request these stages.
  if (window.maguaTestTransfer) {
    const seed = window.maguaTestTransfer === 'seed'
    phase = 'transfer-login'
    const connect = create => window.MaguaAccount('novel_transfer',password,create,{remember:false})
    if (!seed) {
      const other = await connect(false)
      await other.revokeOthers()
      if (await other.sync(Book.open('novel',null),Book.id)) return 'partial-visible'
    }
    const writer = seed ? await createFixture('novel_transfer') : await connect(false)
    if (!writer.novelLarge || !writer.novelPages || !Book.localPages() || Book.shelfLimit('novel')!==160*1024*1024 ||
        Book.shelfLimit('roleplay')!==8*1024*1024) return 'wrong-capacity'
    const text='1'+'波'.repeat(3100001)
    let token=960000
    // A snapshot can issue three reads at once. Route by id, including when
    // replies arrive in submission order. Forward unrelated UI replies.
    const pendingReads=new Map(),parent=window.maguaResult
    function route(key,ok,value){
      const complete=pendingReads.get(key)
      if(!complete)return parent(key,ok,value)
      complete(ok,value)
    }
    const native = (op,fields={}) => new Promise((resolve,reject)=>{
      const id=++token
      const timer=setTimeout(()=>finish(false,null,'TimeoutError'),45000)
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
        window.webkit.messageHandlers.magua.postMessage(JSON.stringify({id,op,mode:'novel',vault:writer.uid,...fields}))
      }catch{finish(false)}
    })
    const pages=Book.pageStorage((op,data)=>native(op,data),writer.uid)
    if (seed) {
      phase='transfer-save'
      if (await native('load')) return 'unexpected-library'
      const shelf=Book.open('novel',null)
      const story=Book.record('novel','潮汐')
      const unit=story.units[0]
      unit.text=text
      unit.revision=1
      unit.input='留在本机的草稿'
      shelf.records.push(story)
      await pages.save(shelf,0)
    }
    phase='transfer-'+(seed?'seed':'resume')+'-index'
    const raw=await native('load')
    const index=JSON.parse(raw)
    if (index?.format!==3 || !index.records[0].units[0].page.parts?.length) return 'page-index-missing'
    phase='transfer-'+(seed?'seed':'resume')+'-pieces'
    const shelf=await pages.snapshot(Book.pageIndex(raw))
    const unit=shelf.records[0].units[0]
    if (unit.text!==text || unit.input!=='留在本机的草稿') return 'local-mismatch'
    phase='transfer-upload'
    const reply=await writer.sync(shelf,Book.id)
    if (seed) return 'interruption-missed'
    if (reply?.next?.online?.rev!==1) return 'revision-mismatch'
    phase='transfer-readback'
    const reader=await connect(false)
    const result=await reader.sync(Book.open('novel',null),Book.id)
    const book=result?.next?.records[0]
    if (book?.id!==shelf.records[0].id || book.units[0]?.id!==unit.id ||
        book.units[0].text!==text || book.units[0].input) return 'reread-mismatch'
    return 'resumed'
  }
  const line='周五傍晚，林溪带着雨伞来到了桥边。😀\r\n'
  const lead=line.repeat(3571)
  const marker='红桥😀回信'
  const long=lead+marker+line.repeat(54000)
  const startAt=lead.length, nextAt=startAt+'红桥😀'.length
  let peer, base
  if (!offline) {
    phase = 'lab-readiness'
    // Cold simulator only. A late native response may arrive after the
    // JS deadline. Require a fresh, normally timed availability response.
    for(let check=0;;check++){
      try {
        if(!(await window.MaguaAvailability()).signup)return 'lab-signup-disabled'
        break
      }catch(e){
        const timedOut=e?.name==='TimeoutError'
        if(!timedOut&&(e?.message??e)!=='联测服务不可用')throw e
        // An extra observation is only for an expired third probe.
        if(check>=3||(check===2&&!timedOut))throw e
        await new Promise(done=>setTimeout(done,500*(check+1)))
      }
    }
    phase = 'seed-account'
    peer = await createFixture(name)
    phase = 'seed-book'
    const db = Book.open('novel',null)
    const story = Book.record('novel','桥边的灯')
    story.units[0].text = long
    const chapter = Book.unit('第二章',initial)
    story.units.push(chapter)
    story.current = chapter.id
    db.records.push(story)
    const first=story.units[0]
    db.resume = {book:story.id,unit:first.id,revision:first.revision,cursor:startAt}
    phase='seed-upload'
    base = (await peer.sync(db,Book.id)).next
    if(base.records[0].current!==chapter.id||base.resume.unit!==first.id||long.length<1100000)return 'seed-position'
  }
  phase = offline?'offline':'login'
  await tap('cloud:devices')
  if (offline) await tap('cloud:localUnlock')
  await wait(()=>$('#loginName'))
  $('#loginName').value = name
  $('#loginPassword').value = password
  if (!offline) $('#rememberOffline').checked = true
  await tap(offline?'cloud:offline':'cloud:login')
  await wait(()=>button('cloud:devices')?.textContent.includes(name))
  if (!offline) await wait(()=>$('#accountStatus').textContent.match(/已同步/g)?.length === 2)
  phase = 'resume'
  await tap('phone:continue')
  await wait(()=>$('#page'))
  if(!offline){
    phase='cursor-arrive'
    const field=$('#page')
    const local=field.value.indexOf(marker)
    if(local<0||field.selectionStart!==local||field.selectionEnd!==local)return 'source-offset-mismatch'
    field.setSelectionRange(local+4,local+4)
    field.dispatchEvent(new Event('select'))
    await tap('phone:more')
    phase='cursor-share'
    await tap('phone:sharePosition')
    // A pair of 15 s shelf reads can time out twice, with backoff, before
    // the device can confirm the cursor. Observe recovery without another tap.
    // Keep the exact peer checks below and fail closed on a persistent outage.
    await wait(()=>!$('#sheet[open]')&&$('#status').textContent==='已同步',1300)
    phase='cursor-readback'
    for(let i=0;i<12;i++){
      const update=await peer.sync(base,Book.id)
      if(update?.next)base=update.next
      if(base.resume?.cursor===nextAt)break
      await new Promise(done=>setTimeout(done,600))
    }
    const first=base.records[0].units[0]
    if(first.text!==long||base.resume?.unit!==first.id||base.resume.cursor!==nextAt||
       first.revision!==base.resume.revision)return 'peer-offset-mismatch'
    // Alternate authors inside the same long chapter. Move across both
    // a CRLF boundary and a surrogate pair, then read back the entire text.
    const id=first.id, bookId=base.records[0].id, rev=first.revision
    const a='手机接写第一句。', b='对端续上雨声。😀', c='我把伞收了。'
    const offset=nextAt+a.length, incoming=offset+b.length
    const before=long.slice(0,nextAt), after=long.slice(nextAt)
    function insert(node,t){
      node.setRangeText(t,node.selectionStart,node.selectionEnd,'end')
      node.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:t}))
    }
    async function checkPeer(expected,cursor,r){
      for(let k=0;k<18;k++){
        // Exercise exactly one lost *read* response. All original assertions
        // on chapter identity, content, revision and cursor remain mandatory.
        const withhold = phase==='relay-resume' && k===0
        if(withhold)window.maguaHoldOnePeerRead=true
        const update=await peer.sync(base,Book.id)
        if(withhold){
          const held=window.maguaHoldOnePeerRead==='withheld'
          delete window.maguaHoldOnePeerRead
          if(!held)throw Error('missing read interruption')
        }
        if(update?.next)base=update.next
        const book=base.records[0], row=book.units[0], mark=base.resume
        if(base.records.length!==1||book.units.length!==2||book.id!==bookId||row.id!==id)throw Error('fork')
        if(row.text===expected&&row.revision===r&&mark?.cursor===cursor&&mark.unit===id&&mark.revision===r)return
        await new Promise(done=>setTimeout(done,500))
      }
      throw Error('relay')
    }
    phase='relay-phone'
    insert(field,a)
    await wait(()=>$('#status').textContent==='已同步')
    await checkPeer(before+a+after,offset,rev+1)
    phase='relay-peer'
    const remote=base.records[0], unit=remote.units[0]
    Book.change(unit,before+a+b+after,true)
    remote.current=id
    remote.updated=Date.now()
    base.resume={book:bookId,unit:id,revision:unit.revision,cursor:incoming}
    const pushed=await peer.sync(base,Book.id)
    if(!pushed?.next||pushed.conflict)return 'relay-peer-mismatch'
    base=pushed.next
    field.blur()
    window.dispatchEvent(new CustomEvent('maguaForeground',{detail:true}))
    phase='relay-arrive'
    await wait(()=>$('#page')?.value.includes(a+b))
    const fresh=$('#page'), caret=fresh.value.indexOf(a+b)+a.length+b.length
    if(fresh.selectionStart!==caret||fresh.selectionEnd!==caret||fresh.value.slice(caret,caret+2)!=='回信')return 'relay-cursor-mismatch'
    phase='relay-resume'
    insert(fresh,c)
    await wait(()=>$('#status').textContent==='已同步')
    await checkPeer(before+a+b+c+after,incoming+c.length,rev+3)
    phase='cursor-return'
    await tap('units')
    await wait(()=>$('#sheet [data-do="switch"][data-index="1"]'))
    $('#sheet [data-do="switch"][data-index="1"]').click()
    await wait(()=>$('#page')!==fresh&&$('#page')?.value===initial)
  }
  if ($('#page').value !== initial+(offline?added:'')) return 'resume-mismatch'
  if (!offline) {
    phase = 'upload'
    $('#page').value += added
    $('#page').dispatchEvent(new Event('input',{bubbles:true}))
    await wait(()=>$('#status').textContent === '已同步')
    const received = (await peer.sync(base,Book.id))?.next
    const units = received?.records[0]?.units
    if (units?.length!==2 || units[1].text!==initial+added || !units[0].text.includes('红桥😀手机接写第一句。对端续上雨声。😀我把伞收了。回信')) return 'peer-mismatch'
  }
  phase = 'friends'
  await tap('back')
  await wait(()=>$('#screen.shelf'))
  await tap('back')
  await wait(()=>$('#homePrompt'))
  const root=()=>$('.handsetChat')?.shadowRoot
  const find=selector=>root()?.querySelector(selector)
  async function act(action) {
    const selector='[data-act="'+action+'"]'
    await wait(()=>find(selector))
    find(selector).click()
    await pause()
  }
  // Rendering a card or message precedes the native flush. Only retry
  // navigation if it was ignored while saving. Never repeat a write.
  async function openMemory() {
    await wait(()=>{
      if(find('#overlay[open]'))return find('#overlay[open] #memo')
      if(!find('.chatTools[open]'))find('.chatTools summary')?.click()
      find('[data-act="memory"]')?.click()
    })
  }
  async function leaveRoom() {
    await wait(()=>{
      if(!root())return $('#homePrompt')
      if(!find('#overlay[open]'))find('[data-act="home"]')?.click()
    })
  }
  const receivedLine='周六我在桥边等你。', receivedNote='带蓝伞，周六见。'
  if (!offline) {
    await tap('phone:lastChat')
    await act('card')
    await wait(()=>find('#cardName'))
    find('#cardName').value='季青'
    find('#rel-persona').value='说话简短，记得约定。'
    find('#rel-address').value='舟舟'
    await act('saveCard:')
    await wait(()=>find('#draft'))
    phase='friend-note'
    await openMemory()
    find('#memo').value='周五在桥边碰面。'
    find('[data-act^="rememberNote:"]').click()
    await wait(()=>!find('#overlay').open)
    phase='friend-send'
    find('#draft').value='带伞吗？'
    find('#draft').dispatchEvent(new Event('input',{bubbles:true,composed:true}))
    await act('send')
    await wait(()=>find('.message.mine'))
    await leaveRoom()
    phase='friend-upload'
    await wait(()=>$('#accountStatus').textContent.match(/已同步/g)?.length===2)
    let copy,key
    for (let attempt=0;attempt<18;attempt++) {
      const remote=await peer.sync({format:1,generation:0,records:[],mode:'roleplay'},Book.id)
      copy=remote?.next
      key=Object.keys(copy?.friends?.people||{}).find(k=>copy.friends.people[k].name==='季青')
      if (key && copy.friends.rooms[key].messages.some(m=>m[1]==='带伞吗？')) break
      await new Promise(resolve=>setTimeout(resolve,650))
    }
    const room=copy?.friends?.rooms[key]
    if (room?.card.address!=='舟舟'||room.memo!=='周五在桥边碰面。'||room.messages.length!==1||room.messages[0]?.[1]!=='带伞吗？') return 'friend-mismatch'
    phase='friend-return'
    room.memo=receivedNote
    room.messages.push([key,receivedLine,Book.id()])
    room.changed=Date.now()
    await peer.sync(copy,Book.id)
    window.dispatchEvent(new CustomEvent('maguaForeground',{detail:true}))
  }
  phase = offline?'friend-reopen':'friend-pull'
  await tap('phone:lastChat')
  await wait(()=>find('#draft'))
  await wait(()=>[...root().querySelectorAll('#messages .bubble')].some(b=>b.textContent===receivedLine))
  await openMemory()
  await wait(()=>find('#memo')?.value===receivedNote)
  await act('close')
  await leaveRoom()
  await tap('phone:continue')
  await wait(()=>$('#page'))
  if ($('#page').value!==initial+added) return 'shelf-mismatch'
  return offline?'reopened':'saved'
} catch (e) {
  const kind=e?.name==='TimeoutError'?'timeout':e?.name==='AbortError'?'aborted':'failed'
  return phase+'-'+kind
}
