// WKWebView owns the safe area and keyboard frame. Only the bundled phone UI loads this adapter.
;(() => {
  'use strict'
  window.MaguaNative.phoneJournal = () => true
  const input = node => node?.matches?.('textarea,input,select')
  const active = () => document.activeElement?.shadowRoot?.activeElement || document.activeElement
  const chat = () => document.querySelector('.handsetChat')?.shadowRoot
  const dialog = () => chat()?.querySelector('dialog[open]') || document.querySelector('#sheet[open]')
  let client, composing, blockedTap
  const edited = new WeakSet()
  const commits = new WeakMap()
  const touchesAction = event => event.composedPath().some(node => node.matches?.('button'))

  // Candidate text must not advance the manuscript revision or trigger a phone command.
  document.addEventListener('compositionstart', event => {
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
    commits.delete(node)
    const panel = node.closest('dialog')
    if (panel && !['agentDraft','input','memory','draft','longText','sample'].includes(node.id)) edited.add(panel.firstElementChild)
  }, true)
  document.addEventListener('compositionend', event => {
    const node = event.composedPath()[0]
    composing = null
    if (!input(node) || !node.isConnected) return
    node.dispatchEvent(new Event('input',{bubbles:true,composed:true}))
    commits.set(node,node.value)
  }, true)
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

  function fit() {
    const field = active()
    if (!input(field) || composing) return
    if (field.id==='draft' && field.getRootNode()===chat()) {
      field.style.height='auto'
      field.style.height=Math.min(112,field.scrollHeight+2)+'px'
    }
    const bounds = field.getBoundingClientRect()
    if (bounds.bottom > innerHeight || bounds.top < 0) field.scrollIntoView({block:'nearest'})
  }
  window.addEventListener('resize',()=>requestAnimationFrame(fit))
  document.addEventListener('focusin',()=>requestAnimationFrame(fit))
  window.maguaIPhone = {connect(api){client=api},back,shortcut,tools}
})()
