// Two independent v1 clients, ephemeral service, then a new process with transport disabled.
let phase = 'boot'
try {
  const $ = selector => document.querySelector(selector)
  const button = name => $('[data-do="'+name+'"]')
  const pause = () => new Promise(done=>setTimeout(done,70))
  async function wait(read) {
    for (let i=0;i<320;i++) {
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
  if (!window.MaguaAccount || !crypto.subtle) return 'lab-missing'
  const offline = window.maguaTestOffline === true
  const name = 'fiction_author', password = 'simulator-only-20010'
  const initial = '桥头的第二盏灯亮了。', added = '小舟把伞推向林溪。'
  let peer, base
  if (!offline) {
    phase = 'seed'
    peer = await window.MaguaAccount(name,password,true,{remember:false})
    const db = Book.open('novel',null)
    const story = Book.record('novel','桥边的灯')
    story.units[0].text = '周五傍晚，林溪来到了桥边。'
    const chapter = Book.unit('第二章',initial)
    story.units.push(chapter)
    story.current = chapter.id
    db.records.push(story)
    db.resume = {book:story.id,unit:chapter.id,revision:chapter.revision,cursor:initial.length}
    base = (await peer.sync(db,Book.id)).next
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
  if ($('#page').value !== initial+(offline?added:'')) return 'resume-mismatch'
  if (offline) return 'reopened'
  phase = 'upload'
  $('#page').value += added
  $('#page').dispatchEvent(new Event('input',{bubbles:true}))
  await wait(()=>$('#status').textContent === '已同步')
  const received = (await peer.sync(base,Book.id))?.next
  const units = received?.records[0]?.units
  if (units?.length!==2 || units[1].text!==initial+added || !units[0].text.includes('周五')) return 'peer-mismatch'
  return 'saved'
} catch { return phase+'-failed' }
