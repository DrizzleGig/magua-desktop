// Candidate for apps/companion/account/entry.mjs. The host supplies the existing
// availability and login functions. This module never receives a storage path or URL from a view.
const modes = new Set(['novel', 'roleplay'])
const failure = (code, message) => Object.assign(new Error(message), { code })
const stale = () => failure('ACCOUNT_CHANGED', '登录状态已改变，请在当前账号重新打开')
const expired = () => failure('ACCOUNT_REAUTH_REQUIRED', '请重新登录原账号，本机内容已保留')

export function createAccountEntry({ availability, login, endpoint, cache, previous, device, canConfirm }) {
  if (endpoint && endpoint !== 'magua-lab/account/v1' &&
      !/^http:\/\/127\.0\.0\.1:(?:[1-9]\d{0,4})\/account\/v1$/.test(endpoint)) {
    throw failure('INVALID_ENDPOINT', '账号服务地址不符合本版配置')
  }
  if (previous && !(previous.uid && previous.id)) throw stale()
  let identity = previous ? { uid: previous.uid, id: previous.id } : null
  let client = null, version = 0, phase = identity ? previous.reauth ? 'reauth' : 'locked' : 'guest'
  let authBusy = false, probeId = 0, access = endpoint ? 'unchecked' : 'local-only'
  const inFlight = new Map()
  // A locked keychain may reject the first write after a 401. Never upload
  // while waiting for the device to make local storage available again.
  let pendingInvalidation = false, retrying
  async function invalidate() {
    pendingInvalidation = true
    await device.invalidate({...identity})
    pendingInvalidation = false
  }
  function retryInvalidation() {
    if (retrying) return retrying
    if (!pendingInvalidation || phase !== 'reauth' || authBusy) return Promise.resolve()
    authBusy = true
    retrying = invalidate().finally(() => { authBusy = false; retrying = undefined })
    return retrying
  }
  const status = () => Object.freeze({
    phase, access, id: identity?.id ?? null, localAvailable: true,
    canRegister: !authBusy && !identity && access === 'signup',
    cacheWarning: Boolean(client?.cacheWarning)
  })
  // Invoked only by a deliberate account action. Failure never resets an active shelf.
  async function probe() {
    if (!endpoint) return status()
    const request = ++probeId
    let next
    try {
      const result = await availability(endpoint)
      next = result.signup === true ? 'signup' : 'login-only'
    } catch { next = 'unreachable' }
    if (request === probeId) access = next
    return status()
  }
  function activate(active, name) {
    if (!active?.uid || active.id !== name || (identity && active.uid !== identity.uid)) throw stale()
    version++
    inFlight.clear()
    client = active
    pendingInvalidation = false
    identity = { uid: active.uid, id: active.id }
    phase = active.offline ? 'offline' : 'online'
    return status()
  }
  // Only a trusted host can open a device ticket. No secret passes through enter().
  async function resume() {
    if (phase === 'reauth') throw expired()
    if (!endpoint || !device?.open || !identity || phase !== 'locked') throw stale()
    if (authBusy) throw failure('BUSY', '请先完成当前账号操作')
    authBusy = true
    try {
      const ticket = await device.open({...identity})
      if (!ticket || ticket.uid !== identity.uid || ticket.name !== identity.id ||
          ticket.url !== endpoint || !Number.isSafeInteger(ticket.until) ||
          !ticket.deviceKey || !ticket.token) throw stale()
      if (ticket.until <= Date.now()) {
        phase = 'reauth'
        await invalidate()
        throw expired()
      }
      const active = await login(endpoint, identity.id, '', false, {
        resume: ticket, expectedUid: identity.uid, cache: null
      })
      return activate(active, identity.id)
    } finally { authBusy = false }
  }
  async function enter({ id, password, action = 'login', remember = false }) {
    if (!endpoint) throw failure('LOCAL_ONLY', '本版提供本机模式')
    if (authBusy || (client && phase === 'online')) throw failure('BUSY', '请先完成当前账号操作')
    if (!['login','register','unlock'].includes(action)) throw failure('INVALID_ACTION','请选择登录方式')
    if (typeof id !== 'string') throw failure('INVALID_ACTION','请填写账号')
    const name = id.trim().toLowerCase()
    if (identity && name !== identity.id) throw failure('OTHER_ACCOUNT', '请先退出当前账号再切换')
    if (action === 'register' && !status().canRegister) throw failure('SIGNUP_CLOSED', '暂未开放注册，已有账号仍可登录')
    if (action === 'unlock' && phase === 'reauth') throw expired()
    if (action === 'unlock' && phase !== 'locked') throw stale()
    authBusy = true
    try {
      const protect = device?.protect && action !== 'unlock' ? async ticket => {
        if (!ticket.uid || ticket.name !== name || (identity && ticket.uid !== identity.uid)) throw stale()
        await device.protect({...ticket, url:endpoint, until:Date.now()+7*86400000})
      } : undefined
      const active = await login(endpoint, name, password, action === 'register', {
        offline: action === 'unlock', expectedUid: identity?.uid, remember, cache, protect,
        confirmRegistration:action==='register' && !identity ?
          ()=>authBusy && !identity && (!canConfirm || canConfirm()===true) : undefined
      })
      return activate(active, name)
    } finally { authBusy = false }
  }
  // The host, never a model, supplies a shelf bound to the signed-in uid.
  // 'apply' is a synchronous compare-and-swap in the host. A changed generation
  // leaves the new local edit intact for the next merge.
  // A native bridge instead supplies commitNative. The host transaction must
  // compare the account, device revision, space and shelf generation on disk.
  async function sync({ owner, db, makeId, journal, apply, commitNative, canRead, inbound }) {
    if (phase === 'reauth') throw expired()
    if (!client || owner !== client.uid || !modes.has(db?.mode)) throw stale()
    if (authBusy || inFlight.has(db.mode)) throw failure('BUSY', '此空间正在同步')
    if (phase === 'offline') return { state: 'offline' }
    const active = client, captured = version, mode = db.mode, generation = db.generation
    const native = commitNative !== undefined
    if (!Number.isSafeInteger(generation) || generation < 0 ||
        (native ? typeof commitNative !== 'function' || apply !== undefined :
          typeof apply !== 'function' || apply.constructor?.name === 'AsyncFunction')) throw stale()
    const lock = Symbol(mode)
    inFlight.set(mode, lock)
    try {
      const guard = () => {
        if (captured !== version || phase !== 'online' || inFlight.get(mode) !== lock) throw stale()
      }
      const wrap = fn => async (...args) => {
        guard()
        const result = await fn.apply(journal, args)
        guard()
        return result
      }
      const safeJournal = journal && {inbound,load:wrap(journal.load),save:wrap(journal.save),
        canRead:canRead && (()=>captured===version && phase==='online' && inFlight.get(mode)===lock && canRead()===true),
        transfer:journal.transfer && wrap(journal.transfer),maxBytes:journal.maxBytes}
      const result = await active.sync(db, makeId, safeJournal)
      if (captured !== version || phase !== 'online') throw stale()
      if (db.generation !== generation || db.mode !== mode) return { state: 'local-changed' }
      if (!result) return { state: 'current' }
      if (result.need) return { state: 'load-chapters', need: result.need }
      if (result.next?.mode !== mode) throw stale()
      const change = { owner, mode, generation, next: result.next }
      guard()
      const receipt = native ? await commitNative(change) : apply(change)
      guard()
      if (!native && typeof receipt?.then === 'function') {
        // An accidental asynchronous write has an unknown result. Do not retry it.
        Promise.resolve(receipt).catch(()=>{})
        throw failure('COMMIT_UNCONFIRMED','本机保存尚未确认，请核对原稿')
      }
      if (receipt === false) return { state: 'local-changed' }
      if (receipt !== true) throw failure('COMMIT_UNCONFIRMED','本机保存尚未确认，请核对原稿')
      if (native && (db.generation !== generation || db.mode !== mode)) return { state: 'local-changed' }
      return { state: result.conflict ? 'conflict' : result.retry ? 'retry' : 'updated' }
    } catch (error) {
      if (captured !== version) throw stale()
      if (error?.code === 'ACCOUNT_REAUTH_REQUIRED' || active.reauthRequired) {
        await requireLogin()
      }
      throw error
    } finally {
      if (inFlight.get(mode) === lock) inFlight.delete(mode)
    }
  }
  async function requireLogin() {
    phase = 'reauth'
    version++
    inFlight.clear()
    if (device) {
      const held = authBusy
      authBusy = true
      try { await invalidate() } finally { authBusy = held }
    }
    throw expired()
  }
  // Account actions are explicit. Never retry an uncertain request or borrow
  // a shelf just to detect that this device has itself been revoked.
  async function revokeOthers() {
    if (phase === 'reauth') throw expired()
    if (phase !== 'online' || !identity || client?.uid !== identity.uid ||
        typeof client.revokeOthers !== 'function') throw stale()
    if (authBusy || inFlight.size) throw failure('BUSY', '请先完成当前账号操作')
    const active = client, captured = version
    authBusy = true
    try {
      await active.revokeOthers()
      if (captured !== version || phase !== 'online') throw stale()
      if (active.reauthRequired) throw expired()
      return {done:true}
    } catch (error) {
      if (captured !== version) throw stale()
      if (error?.code === 'ACCOUNT_REAUTH_REQUIRED' || active.reauthRequired) await requireLogin()
      throw error
    } finally { authBusy = false }
  }
  async function leave() {
    if (authBusy) throw failure('BUSY', '请先完成当前账号操作')
    const old = client
    version++
    probeId++
    inFlight.clear()
    authBusy = true
    try {
      if (identity) {
        phase = 'reauth'
        if (device) await device.forget({...identity})
      }
      if (old) await old.logout()
      client = identity = null
      pendingInvalidation = false
      phase = 'guest'
    } finally { authBusy = false }
    return status()
  }
  // Host-internal only. Never expose the UID, token or storage handle to content.
  const binding = () => client && ['online','offline'].includes(phase) ? { uid: client.uid, id: client.id } : null
  // Drop a partially activated client. Retain the protected slot and require
  // explicit authentication before the user can open a partition again.
  function relock() {
    if (authBusy || !identity || !['online','offline'].includes(phase)) throw stale()
    version++
    inFlight.clear()
    client = null
    phase = 'locked'
  }
  return Object.freeze({ status, probe, enter, resume, leave, revokeOthers, sync, binding, retryInvalidation, relock })
}
