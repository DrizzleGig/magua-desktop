// WKWebView owns the safe area and keyboard frame. Only the bundled phone UI loads this adapter.
;(() => {
  'use strict'
  window.MaguaNative.phoneJournal = () => true
  const input = node => node?.matches?.('textarea,input,select')
  const active = () => document.activeElement?.shadowRoot?.activeElement || document.activeElement
  const chat = () => document.querySelector('.handsetChat')?.shadowRoot
  const dialog = () => chat()?.querySelector('dialog[open]') || document.querySelector('#sheet[open]')
  let client, composing, blockedTap, endingPage
  const edited = new WeakSet()
  const commits = new WeakMap()
  const touchesAction = event => event.composedPath().some(node => node.matches?.('button'))

  // Candidate text must not advance the manuscript revision or trigger a phone command.
  document.addEventListener('compositionstart', event => {
    endingPage = null
    composing = event.composedPath()[0]
    commits.delete(composing)
  }, true)
  document.addEventListener('keydown', event => {
    if ((event.isComposing || composing || event.keyCode === 229) && event.key === 'Enter') {
      event.stopImmediatePropagation()
    }
  }, true)
  document.addEventListener('input', event => {
    const node = event.composedPath()[0]
    if (!input(node)) return
    if (event.isComposing || composing === node || commits.get(node) === node.value) {
      event.stopImmediatePropagation()
      return
    }
    if (node === endingPage) commits.set(node,node.value)
    else commits.delete(node)
    const panel = node.closest('dialog')
    if (panel && !['agentDraft','input','memory','draft','longText','sample'].includes(node.id)) edited.add(panel.firstElementChild)
  }, true)
  document.addEventListener('compositionend', event => {
    const node = event.composedPath()[0]
    composing = null
    if (!input(node) || !node.isConnected) return
    // The novel editor clears its own preedit marker on document bubble.
    // An earlier synthetic input would be rejected, then mask the real commit.
    if (node.id === 'page') { endingPage = node; return }
    node.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
    commits.set(node,node.value)
  }, true)
  window.addEventListener('compositionend', event => {
    const node = event.composedPath()[0]
    if (!endingPage || node !== endingPage) return
    endingPage = null
    // Other writing modes may not generate their own final input.
    if (!node.isConnected || commits.get(node) === node.value) return
    node.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
    commits.set(node,node.value)
  })
  document.addEventListener('pointerdown', event => {
    blockedTap = !!composing && touchesAction(event)
  }, true)
  document.addEventListener('click', event => {
    const blocked = (composing || blockedTap) && touchesAction(event)
    blockedTap = false
    if (blocked) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  }, true)

  function notice(text, discard) {
    const host = dialog() || document.body
    host.querySelector('.iphoneNotice')?.remove()
    const box = document.createElement('aside')
    box.className = 'iphoneNotice'
    box.setAttribute('role','status')
    box.textContent = text
    const action = (label, done) => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.onclick = event => {event.stopPropagation();box.remove();done?.()}
      box.append(b)
    }
    action(discard?'继续编辑':'知道了')
    if (discard) action('放弃返回', discard)
    host.append(box)
  }

  function back() {
    if (!client || composing) return false
    saveReading()
    const tools = chat()?.querySelector('.chatTools[open]')
    if (tools) { tools.open = false; return true }
    if (client.endGuide()) return true
    const field = active()
    if (input(field)) { field.blur(); return true }
    const panel = dialog()
    if (panel && edited.has(panel.firstElementChild)) {
      const content = panel.firstElementChild
      notice('本页有未确认的修改。', () => {
        if (panel === dialog() && panel.firstElementChild === content) client.back()
      })
      return true
    }
    return client.back()
  }

  async function shortcut(route) {
    const target = new Map([['write','phone:continue'],['chat','phone:lastChat'],['focus','phone:tools']]).get(route)
    if (!target || !client) return false
    await client.ready()
    if (composing || client.busy() || !client.onHome() || document.querySelector('#homePrompt')?.value) {
      notice('当前页面已保留。回到首页后再打开快捷指令。')
      return false
    }
    client.endGuide()
    await client.run(target)
    if (route === 'focus' && document.querySelector('#sheet[open] #instruction')) await client.run('phone:timer')
    return true
  }

  async function tools(action,{call,page,button,flush}) {
    if (action === 'shortcuts') {
      page('在快捷指令中使用麻瓜',
        '<p>打开 iPhone 的「快捷指令」，在 App 列表中找到麻瓜。可选「接着写」「接着聊」或「准备写作计时」。</p>'+
        '<p>从麻瓜首页进入最近的章节或聊天。计时会先让你核对分钟数。正在编辑时保留当前页面。</p>','tools')
      return
    }
    const sheet = dialog()
    const original = sheet?.firstElementChild
    const stillOpen = () => sheet && sheet === dialog() && sheet.firstElementChild === original
    await flush()
    if (!stillOpen()) return
    if (action === 'notificationSettings') {
      await call('phoneAction',{task:'notificationSettings'})
      return
    }
    const end = sheet.querySelector('#focusEnd')?.dataset.end
    const remove = action === 'cancelReminder'
    const result = await call('phoneAction',remove?{task:'cancelTimer',end}:{task:'timerStatus'})
    if (!stillOpen()) return
    let status = result === 'removed' ? '<p>已请求取消本机提醒。</p>' : '<p>目前没有待触发的专注提醒。</p>'
    if (/^\d{13}$/.test(result)) {
      const when = new Date(Number(result)).toLocaleString('zh-CN',{month:'long',day:'numeric',hour:'2-digit',minute:'2-digit'})
      status = '<p id="focusEnd" data-end="'+result+'">预计于 '+when+' 提醒你休息。</p>'+button('phone:cancelReminder','取消这条提醒')
    } else if (!['none','removed'].includes(result)) throw Error('无法读取提醒，请重试')
    page('专注提醒',status+button('phone:notificationSettings','打开麻瓜的通知设置','flat'),'tools')
  }

  // The shared view writes its own draft height during input. Measure after it
  // finishes, including the last IME commit and a restored draft on first paint.
  const composers = new WeakSet()
  let layoutFrame
  function scheduleDraft() {
    if (layoutFrame) return
    layoutFrame=requestAnimationFrame(()=>{
      layoutFrame=0
      fitChatDraft()
    })
  }
  // Keyboard and rotation can leave the selection at the clipped edge of a
  // textarea. Measure wrapped rows only when the visible field changes size.
  const draftSizes = new WeakMap()
  const editedDrafts = new WeakSet()
  const confirmedDrafts = new WeakSet()
  function visibleOffset(field,offset) {
    const style=getComputedStyle(field)
    const line=parseFloat(style.lineHeight)
    const height=field.clientHeight-parseFloat(style.paddingTop)-parseFloat(style.paddingBottom)
    const width=field.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight)
    if (height<line || width<=0) return offset
    const measure=document.createElement('div')
    measure.style.cssText='position:fixed;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:break-word;padding:0;border:0;margin:0'
    measure.style.width=width+'px'
    for (const key of ['fontFamily','fontSize','fontWeight','lineHeight','letterSpacing','wordBreak','tabSize']) measure.style[key]=style[key]
    document.body.append(measure)
    try {
      const row=at=>{
        measure.textContent=field.value.slice(0,at)+'\u200b'
        return Math.max(0,measure.offsetHeight-line)
      }
      const first=row(field.selectionStart)
      const end=field.selectionEnd
      const last=end===field.selectionStart?first:row(field.value[end-1]==='\n'?end-1:end)
      const low=last+line-height
      if (low>first) return field.selectionDirection==='backward'?first:low
      return Math.min(first,Math.max(low,Math.round(offset/line)*line))
    } finally {
      measure.remove()
    }
  }
  function fitDraft(field,thread) {
    if (!field || !field.clientWidth) return
    if (composing===field) {
      // Rotation can reduce a five-line draft to one line. Only scroll the
      // focused textarea. Rewriting its height or selection can cancel preedit.
      const size=field.clientWidth+'x'+field.clientHeight
      if (active()===field && size!==draftSizes.get(field) && field.clientHeight) {
        draftSizes.set(field,size)
        if (field.scrollHeight>field.clientHeight) {
          const offset=visibleOffset(field,field.scrollTop)
          if (offset!==field.scrollTop) field.scrollTop=offset
        }
      }
      return
    }
    const pinned=thread && thread.scrollHeight-thread.scrollTop-thread.clientHeight<24
    const offset=field.scrollTop
    const tail=field.selectionStart===field.value.length && active()===field
    field.style.height='44px'
    const border=field.offsetHeight-field.clientHeight
    field.style.height=Math.min(140,field.scrollHeight+border)+'px'
    const size=field.clientWidth+'x'+field.clientHeight
    // A keyboard can scroll the draft during confirmation without resizing
    // the field or emitting another input. Reveal the committed row once.
    const confirmed=confirmedDrafts.delete(field)
    const reveal=active()===field && (confirmed || size!==draftSizes.get(field)) && field.scrollHeight>field.clientHeight
    draftSizes.set(field,size)
    // A candidate bar can resize the viewport without resizing the field.
    // Keep a manually scrolled draft in place until typing or reflow.
    const edited=editedDrafts.delete(field)
    field.scrollTop=tail && (edited || reveal) ? field.scrollHeight : reveal ? visibleOffset(field,offset) : offset
    if (pinned) thread.scrollTop=thread.scrollHeight
  }
  function fitChatDraft() {
    const root=chat()
    fitDraft(root?.querySelector('#room .compactChat #draft'),root?.querySelector('#messages'))
    fitDraft(document.querySelector('#agentDraft'),document.querySelector('#sheet .talkLog'))
    fitDraft(document.querySelector('#homePrompt'))
    // The same book question is rendered in the editor and the discussion sheet.
    fitDraft(document.querySelector('#screen.writing .agentBar #bookQuestion'))
    fitDraft(document.querySelector('#sheet.bookDiscussion[open] .agentBar #input'),document.querySelector('#sheet .talkLog'))
  }
  // The shared room keeps the keyboard open while it flushes a sent line.
  // Keep typing available, but never queue or replay a tap on the user's behalf.
  const guardedRooms=new WeakSet()
  function guardFriendSend(root) {
    if (guardedRooms.has(root)) return
    guardedRooms.add(root)
    let saving
    const refresh=field=>{
      const button=field.closest('.composer')?.querySelector('[data-act="send"]')
      if (button) button.disabled=saving?.field===field || composing===field || !field.value.trim()
    }
    // iOS owns this composer. Re-evaluate after both edits and candidate
    // confirmation, even if the preceding save ended with an empty field.
    for (const type of ['input','compositionstart','compositionend']) {
      root.addEventListener(type,event=>{
        if (event.target.id==='draft') refresh(event.target)
      })
    }
    root.addEventListener('click',event=>{
      const button=event.target.closest('[data-act="send"]')
      const field=button?.closest('.composer')?.querySelector('#draft')
      // Listen after the room: only an accepted send clears this draft.
      if (!field || field.value || !client?.busy() || saving?.button===button) return
      const current=saving={field,button}
      button.disabled=true
      button.setAttribute('aria-busy','true')
      let delay=16
      function settle() {
        if (saving!==current) return
        if (button.isConnected && client.busy()) {
          delay=Math.min(delay*2,500)
          setTimeout(settle,delay)
          return
        }
        saving=undefined
        button.removeAttribute('aria-busy')
        if (field.isConnected) refresh(field)
      }
      setTimeout(settle,delay)
    })
  }
  function watchDraft(field) {
    if (!field || composers.has(field)) return
    composers.add(field)
    const bar=field.closest('.agentBar,.composer')
    if (field.id==='draft') guardFriendSend(field.getRootNode())
    // Suppress a send tap before blur commits the marked text. A tap on the
    // narrow gutter beside a focused draft must not dismiss the keyboard.
    bar.addEventListener('touchstart',event=>{
      if (event.touches?.length>1) return
      const control=event.target.closest('button,summary,input,textarea,a')
      if ((!control && active()===field) ||
          (composing===field && control?.matches('[data-act="send"],[data-do="agent:send"],[data-do="agent:ask"],[data-do="ask"]'))) event.preventDefault()
    },{passive:false})
    // Some keyboards end composition with an empty payload. Compare the
    // actual draft, but leave a canceled preedit and manual scroll alone.
    let beforeComposition
    field.addEventListener('compositionstart',()=>{beforeComposition=field.value})
    const changed=event=>{
      if (event.type==='compositionend') {
        if (event.data || (beforeComposition!==undefined && beforeComposition!==field.value)) confirmedDrafts.add(field)
        beforeComposition=undefined
      }
      editedDrafts.add(field)
      scheduleDraft()
    }
    field.addEventListener('input',changed)
    field.addEventListener('compositionend',changed)
    let width
    const observer=new ResizeObserver(([entry])=>{
      if (!field.isConnected) { observer.disconnect(); return }
      if (entry.contentRect.width===width) return
      width=entry.contentRect.width
      scheduleDraft()
    })
    observer.observe(field)
    scheduleDraft()
  }
  function fit() {
    fitChatDraft()
    const field = active()
    if (!input(field) || composing) return
    const bounds = field.getBoundingClientRect()
    if (bounds.bottom > innerHeight || bounds.top < 0) field.scrollIntoView({block:'nearest'})
  }
  // The host already fits WKWebView to UIKeyboardLayoutGuide. Candidate
  // changes can report the old size first. Measuring a scrolled textarea
  // again would snap it to its caret before the new viewport arrives.
  let viewportWidth=innerWidth,viewportHeight=innerHeight
  let viewportFrame=0,focusPending=false
  function requestFit(event) {
    if (event.type==='focusin') focusPending=true
    if (viewportFrame) return
    viewportFrame=requestAnimationFrame(()=>{
      viewportFrame=0
      if (!focusPending && innerWidth===viewportWidth && innerHeight===viewportHeight) return
      focusPending=false
      viewportWidth=innerWidth
      viewportHeight=innerHeight
      fit()
    })
  }
  window.addEventListener('resize',requestFit)
  document.addEventListener('focusin',requestFit)
  function saveReading(){
    document.getElementById('page')?.dispatchEvent(new Event('maguaReadingCheckpoint'))
  }
  function trackReading(field,mark,unit,version,save) {
    if (!field) return
    const restored = mark?.unit===unit && mark.revision===version() &&
      Number.isInteger(mark.cursor) && mark.cursor>=0 && mark.cursor<=field.value.length &&
      Number.isFinite(mark.scroll) && mark.scroll>=0 && mark.scroll<=1
    let timer, ready=false, changed=false, current=restored?mark:null
    const height = () => Math.max(0,field.scrollHeight-field.clientHeight)
    const remember = () => {
      clearTimeout(timer)
      if (!ready || !changed || !field.isConnected || composing || field.clientHeight===0) return
      const scroll=Math.min(1,Math.max(0,field.scrollTop/Math.max(1,height())))
      const cursor=field.selectionStart
      changed=false
      const revision=version()
      if (current && current.revision===revision && current.cursor===cursor && Math.abs(current.scroll-scroll)*height()<1) return
      current={unit,revision,cursor,scroll}
      save(current)
    }
    const schedule = () => {
      if (!ready || composing) return
      changed=true
      clearTimeout(timer)
      timer=setTimeout(remember,550)
    }
    // Limit listeners to the actual editor. Do not retain a previous vault after leaving.
    field.addEventListener('maguaReadingCheckpoint',remember)
    for (const name of ['scroll','keyup','pointerup','select','input','selectionchange']) field.addEventListener(name,schedule)
    field.addEventListener('blur',remember)
    // The normal resume route focuses the editor and sets the shared cursor first.
    // Never take focus or move the caret after the user has started typing.
    let interrupted=false
    for(const name of ['beforeinput','compositionstart','pointerdown','keydown']) {
      field.addEventListener(name,()=>{interrupted=true},{once:true})
    }
    // Finish caret restoration in the opening task, after the shared cursor.
    // A later frame must never collapse a new selection before paste/replace.
    const canRestore = () => field.isConnected && restored && !interrupted &&
      !composing && version()===mark.revision && field.selectionStart===field.selectionEnd
    queueMicrotask(()=>{
      if (canRestore()) field.setSelectionRange(mark.cursor,mark.cursor)
    })
    requestAnimationFrame(()=>{
      if (!field.isConnected) return
      if (canRestore() && field.selectionStart===mark.cursor) {
        field.scrollTop=Math.round(height()*mark.scroll)
      }
      requestAnimationFrame(()=>{ready=true})
    })
  }
  window.addEventListener('maguaForeground',event=>{if(event.detail===false)saveReading()})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)saveReading()})
  document.addEventListener('pointerdown',event=>{if(touchesAction(event))saveReading()},true)
  // v1 could upload a conflict copy before its first message. The shared
  // history check has no message id to compare in that case. Only extend
  // the reversible list filter. Never merge rooms or modify saved data.
  function foldEmptyBackups(state,device,folded) {
    const suffix=' · 另一台设备'
    const {rooms,people}=state
    const groups=new Set(),bySource=new Map()
    for (const [id,room] of Object.entries(rooms)) {
      if (room.members.length!==1) {
        for (const member of room.members) groups.add(member)
        continue
      }
      const source=people[id]?.sourceId
      if (!source || room.members[0]!==id) continue
      if (!bySource.has(source)) bySource.set(source,[])
      bySource.get(source).push(id)
    }
    for (const ids of bySource.values()) {
      if (ids.length!==2 || ids.some(k=>groups.has(k)||people[k].guest||folded.has(k))) continue
      const [id,other]=rooms[ids[0]].messages.length?ids:[ids[1],ids[0]]
      const original=rooms[id],copy=rooms[other],person=people[other]
      if (!original.messages.length || copy.messages.length || original.name.endsWith(suffix) ||
          copy.name!==original.name.slice(0,28)+suffix || !(copy.changed<=original.changed)) continue
      if (!copy.card || JSON.stringify(copy.card)!==JSON.stringify(original.card) ||
          copy.bg!==original.bg || person.limit!=null || person.rate!==0 ||
          ['name','book','chapter','max'].some(k=>people[id][k]!==person[k])) continue
      if (state.drafts?.[other] || state.pics?.[other] || device?.[other]?.draft ||
          Object.keys(device?.[other]?.quotes||{}).length || copy.time || copy.pins?.length ||
          copy.forgotten?.length || Object.keys(copy.evidence||{}).length) continue
      // Keep a separate row for any added metadata, including future fields.
      if (Object.keys(person).some(k=>!['id','name','book','chapter','max','day','rate','sourceId','art'].includes(k))) continue
      if (Object.keys(copy).some(k=>!['name','members','bg','time','changed','evidence','card','messages','pins','forgotten'].includes(k))) continue
      folded.set(other,id)
    }
  }

  window.maguaIPhone = {foldEmptyBackups,connect(api){client=api},back,shortcut,tools,trackReading,fitChatDraft,watchDraft,
    recovered(){notice('麻瓜已重新打开。请从首页继续上次保存的写作或聊天。')}}
})()

// Keep presentation on the iPhone side. Move existing controls so the shared
// controller still owns actions, disabled states, text selection and drafts.
;(() => {
  'use strict'
  const glyph = (paths) => '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round" stroke-width="1.85" aria-hidden="true"><path d="'+paths+'"/></svg>'
  const up = glyph('M12 20V4M5 11l7-7 7 7')
  const pencil = glyph('M13 4H6a3 3 0 0 0-3 3v11a3 3 0 0 0 3 3h11a3 3 0 0 0 3-3v-7M16.5 4.5l3 3M10 11l8.3-8.3a2.12 2.12 0 0 1 3 3L13 14l-4 1z')
  const add = glyph('M5 12h14M12 5v14')
  function compact(button, label, symbol) {
    if (!button || button.classList.contains('iosIcon')) return
    button.setAttribute('aria-label',label)
    button.title = label
    button.classList.add('iosIcon')
    if (symbol) button.innerHTML = symbol
    else for (const node of [...button.childNodes]) if (node.nodeType===3) node.remove()
  }
  function observe(node, render) {
    if (!node) return
    const observer = new MutationObserver(render)
    observer.observe(node,{childList:true})
    render()
  }

  const screen = document.getElementById('screen')
  const sheet = document.getElementById('sheet')
  document.addEventListener('keydown',event=>{
    if (event.key==='Tab') document.documentElement.classList.add('keyboardNav')
  },true)
  document.addEventListener('pointerdown',()=>document.documentElement.classList.remove('keyboardNav'),true)
  function editorTools() {
    const metrics=screen.querySelector('.metrics')
    const title=screen.querySelector('nav span')
    const foot=screen.querySelector('.foot')
    const count=metrics?.querySelector('#count')
    const state=metrics?.querySelector('#status')
    if (!title || !foot || !count || !state) return
    const line=document.createElement('span')
    line.className='editorTitle'
    title.replaceWith(line)
    line.append(title,metrics)
    if (screen.querySelector('.agentBar [data-do="partner"]')) foot.querySelector('[data-do="partner"]')?.remove()
    const listen=metrics.querySelector('[data-do="listen"]')
    const dictate=metrics.querySelector('[data-do="dictate"]')
    // The speech controller replaces the label when playback starts and ends.
    const more=metrics.querySelector('[data-do="phone:more"]')
    compact(more,'更多',glyph('M4 12h.6m7.1 0h.6m7.1 0h.6').replace('1.85','3.3'))
    for(const control of [listen,dictate,more]) if(control) foot.append(control)
    foot.classList.add('editorTools')
  }
  const settingIcons = {
    display:'M2 18l6-13 6 13M4 14h8M15 10h7M18.5 10v8',
    modelSettings:'M14.5 14.5a6.5 6.5 0 1 0-5-5L2 17v5h5v-3h3v-3l1.8-1.8M16 8h.3',
    tools:'M8 2h8q3 0 3 3v14q0 3-3 3H8q-3 0-3-3V5q0-3 3-3M11 18h2',
    profile:'M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4 21a8 7 0 0 1 16 0',
    replies:'M4 17a8 8 0 0 1-1-5c0-5 4-9 9-9s9 4 9 9-4 9-9 9a9 9 0 0 1-5-1l-4 1zM8 10h8m-8 4h5',
    devices:'M6 18a4.5 4.5 0 0 1-.5-9 7 7 0 0 1 13.5 1 4 4 0 0 1-1 8M12 11v10m-4-6 4-4 4 4',
    storage:'M3 4h18v5H3zM5 9v11h14V9M10 13h4'
  }
  const pageIcons = {
    units:'M4 6h.5M4 12h.5M4 18h.5M9 6h11M9 12h11M9 18h11',
    source:'M12 6Q7 3 2 5v14q5-2 10 1 5-3 10-1V5q-5-2-10 1v14',
    inspect:'M16 10a6 6 0 1 1-12 0 6 6 0 1 1 12 0M15 15l6 6M8 10l1.4 1.5L12 9',
    partner:settingIcons.replies,
    proposal:'M7 3h8l4 4v14H5V3zM14 3v5h5M9 12h6m-6 4h5',
    toolsFromPage:settingIcons.tools,
    export:'M4 11v10h16V11M12 15V3m-4 4 4-4 4 4',
    trial:'M6 4l13 8-13 8z',
    history:'M3 4v5h5M4 8a9 9 0 1 1 0 8m8-9v5l3 2',
    connect:settingIcons.modelSettings
  }
  function arrangeActions() {
    const list=sheet.querySelector(':scope>.stack')
    if (!list?.querySelector(':scope>[data-do="units"], :scope>[data-do="agent:phone"]')) return
    list.classList.add('actionList')
    for(const row of list.querySelectorAll(':scope>button')) {
      if(row.querySelector('svg')) continue
      const name=row.dataset.do.split(':').at(-1)
      let icon=''
      if(name==='add') icon=add
      else if(name==='rename') icon=pencil
      else if(Object.hasOwn(pageIcons,name)) icon=glyph(pageIcons[name])
      if (icon) row.insertAdjacentHTML('afterbegin',icon)
    }
  }
  const spaceIcons=new Map()
  function decorateSettings() {
    if(!sheet.querySelector('[data-do="phone:display"]')) return
    for(const row of sheet.querySelectorAll('.listing')) {
      const name=row.dataset.do?.split(':').at(-1)
      const shape=Object.hasOwn(settingIcons,name) && settingIcons[name]
      if (!shape || row.querySelector('.settingIcon')) continue
      const icon=document.createElement('span')
      icon.className='settingIcon'
      icon.setAttribute('aria-hidden','true')
      icon.innerHTML=glyph(shape)
      row.prepend(icon)
    }
  }
  observe(screen,()=>{
    window.maguaIPhone.watchDraft(screen.querySelector('#homePrompt'))
    const header = screen.querySelector('.brand')
    if (header) {
      for(const tile of screen.querySelectorAll('.tile')) {
        const icon=tile.querySelector('svg')
        const label=tile.querySelector('span')?.textContent
        if(icon && label)spaceIcons.set(label,icon.cloneNode(true))
      }
      compact(header.querySelector('[data-do="agent:history"]'),'对话记录')
      compact(header.querySelector('[data-do="phone:settings"]'),'设置')
      const mark=header.querySelector('img')
      if (mark) screen.querySelector('.welcome')?.prepend(mark)
      const home=screen.querySelector('#homePrompt')
      if (home) home.placeholder='给麻瓜发消息'
    }
    if (screen.classList.contains('writing')) {
      compact(screen.querySelector('nav button:first-child'),'返回')
      compact(screen.querySelector('nav [data-do="phone:settings"]'),'设置')
      window.maguaIPhone.watchDraft(screen.querySelector('.agentBar #bookQuestion'))
      editorTools()
    } else if (screen.querySelector('nav [data-do="back"]')) {
      compact(screen.querySelector('nav [data-do="back"]'),'首页')
      compact(screen.querySelector('nav [data-do="phone:settings"]'),'设置')
      const empty=screen.querySelector('.empty')
      const icon=spaceIcons.get(screen.querySelector('nav span')?.textContent)
      if(empty && icon && !empty.querySelector('.spaceMark')) {
        const mark=icon.cloneNode(true)
        mark.classList.add('spaceMark')
        empty.prepend(mark)
      }
    }
  })
  observe(sheet,()=>{
    window.maguaIPhone.watchDraft(sheet.querySelector('#agentDraft'))
    const head=sheet.firstElementChild
    if (!head?.matches('.row')) return
    const prev=head.querySelector('button')
    if (prev?.querySelector('svg')) compact(prev,'返回')
    if (!sheet.classList.contains('talkPage')) { decorateSettings(); arrangeActions(); return }
    const bar=sheet.querySelector('.agentBar')
    if (sheet.classList.contains('bookDiscussion')) {
      window.maguaIPhone.watchDraft(bar?.querySelector('#input'))
      compact(bar?.querySelector('[data-do="ask"]'),'发送',up)
      return
    }
    const actions=sheet.querySelector('.talkActions')
    if (!actions || actions.parentNode===head) return
    compact(actions.querySelector('[data-do="agent:history"]'),'对话记录')
    compact(actions.querySelector('[data-do="agent:new"]'),'新对话',pencil)
    head.append(actions)
    const draft=bar?.querySelector('textarea')
    if (draft) draft.placeholder='给麻瓜发消息'
    const log=sheet.querySelector('.talkLog')
    if (log) log.scrollTop=log.scrollHeight
  })

  const friendRoot = () => document.querySelector('.handsetChat')?.shadowRoot
  const seen = new WeakSet()
  function prepareTools(room) {
    const bar=room.querySelector('.composer')
    if (!bar || bar.querySelector('.chatTools')) return
    const send=bar.querySelector('[data-act="send"]')
    const controls=[...bar.querySelectorAll('button[data-act]')].filter(button=>
      ['stickers','expandDraft','memory','members'].includes(button.dataset.act))
    if (!send || controls.length!==3) return
    const menu=document.createElement('details')
    menu.className='chatTools'
    menu.innerHTML='<summary aria-label="聊天工具" title="聊天工具">'+add+'</summary><div class="chatOptions"></div>'
    const tray=menu.lastElementChild
    for(const button of controls) {
      const name=button.getAttribute('aria-label')||button.title
      if (name) button.append(document.createTextNode(name))
      tray.append(button)
    }
    menu.addEventListener('toggle',()=>{
      if (menu.open && bar.querySelector('textarea')===friendRoot()?.activeElement) bar.querySelector('textarea').blur()
    })
    tray.addEventListener('click',event=>{
      if(event.target.closest('button')&&!event.defaultPrevented) menu.open=false
    })
    bar.append(menu)
    bar.classList.add('compactChat')
    compact(send,'发送',up)
    window.maguaIPhone.watchDraft(bar.querySelector('#draft'))
    const css=room.getRootNode().querySelector('link[rel="stylesheet"]')
    if (css && !css.sheet) css.addEventListener('load',window.maguaIPhone.fitChatDraft,{once:true})
  }
  observe(document.body,()=>{
    const root = friendRoot()
    if (!root || seen.has(root)) return
    seen.add(root)
    const app=root.getElementById('app')
    function decorate() {
      const room=root.getElementById('room')
      if (room) prepareTools(room)
    }
    const observer=new MutationObserver(records=>{
      if (records.some(record=>record.target===app || record.target.id==='room' ||
          [...record.addedNodes].some(node=>node.nodeType===1 && (node.id==='room'||node.matches('.composer')||node.querySelector('.composer'))))) decorate()
    })
    observer.observe(app,{childList:true,subtree:true})
    decorate()
  })
  document.addEventListener('pointerdown',event=>{
    const menu=friendRoot()?.querySelector('.chatTools[open]')
    if (menu && !event.composedPath().includes(menu)) menu.open=false
  },true)
  document.addEventListener('keydown',event=>{
    if (event.key!=='Escape') return
    const menu=friendRoot()?.querySelector('.chatTools[open]')
    if (menu) {
      event.stopImmediatePropagation()
      event.preventDefault()
      menu.open=false
      menu.querySelector('summary').focus()
    }
  },true)
})()
