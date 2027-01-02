import { createAccountEntry } from './account-entry.mjs'

const changed = () => Object.assign(new Error('账号或资料库已改变'), {code:'ACCOUNT_CHANGED'})
const modes = new Set(['novel', 'roleplay'])
const events = new Set(['login', 'online', 'foreground', 'manual', 'saved'])

// Host-side only. The renderer never supplies the identity, db, URL or journal.
// device owns durable ticket invalidation. shelves.capture returns a committed
// snapshot, its own bound journal and exactly one guarded commit operation.
export function createAccountHost({device, shelves, makeId, onSettlement, allowRevokeOthers = false, reviewChat = false, ...options}) {
  for (const fn of [device?.forget,device?.invalidate,shelves?.capture,makeId]) {
    if (typeof fn !== 'function') throw new TypeError('缺少账号存储适配器')
  }
  const entry = createAccountEntry({...options,device})
  const work = new Map()
  const timers = new Map()
  // Only a code is retained, never an error, database or request. A lost
  // local acknowledgement needs a deliberate check of a new disk snapshot.
  const review = new Map()
  // First reconciliation after unlock checks the durable inbound fence.
  // Later clean wakes need no extra native read or decryption.
  const inspected = new Set()
  // Older desktop hosts never send a manual chat wake. Only a trusted
  // adapter with a visible recovery action may opt its chat shelf in.
  function inbound(mode) {
    if (mode!=='novel' && reviewChat!==true) return undefined
    if (inspected.has(mode) || review.get(mode)==='COMMIT_UNCONFIRMED') return 'resume'
    return 'inspect'
  }
  function reviewState(code) {
    if (code === 'COMMIT_UNCONFIRMED') return 'unconfirmed'
    if (code === 'RECOVERY_PENDING') return 'recover'
  }
  let session = 0
  function clearTimer(mode) {
    clearTimeout(timers.get(mode))
    timers.delete(mode)
  }
  function cancelPending(mode) {
    clearTimer(mode)
    const active = work.get(mode)
    if (active) {
      active.paused = true
      active.resume = null
    }
  }
  function reset() {
    session++
    for (const mode of timers.keys()) clearTimer(mode)
    work.clear()
    review.clear()
    inspected.clear()
  }
  async function enter(input) {
    const status = await entry.enter(input)
    reset()
    return status
  }
  async function resume() {
    const status = await entry.resume()
    reset()
    return status
  }
  async function leave() {
    const leaving = entry.leave()
    // Even a re-login with the same UID must not reuse a previous promise.
    if (!entry.binding()) reset()
    return leaving
  }
  async function reconcile(mode, uid, epoch, batch) {
    const current = () => session === epoch && entry.binding()?.uid === uid
    // At most one follow-up snapshot per wake. Continuous typing never causes a hot loop.
    for (let pass=0; pass<2; pass++) {
      batch.again = false
      if (!current()) throw changed()
      if (batch.paused) return {state:'pending'}
      const view = await shelves.capture(uid,mode)
      if (batch.paused && current()) return {state:'pending'}
      if (!current() || view?.owner !== uid || view.db?.mode !== mode ||
          typeof view.journal?.load !== 'function' ||
          typeof view.journal?.save !== 'function') throw changed()
      const native = view.commitNative !== undefined
      if (native ? typeof view.commitNative !== 'function' || view.apply !== undefined :
          typeof view.apply !== 'function' || view.apply.constructor?.name === 'AsyncFunction') throw changed()
      const commit = (native ? view.commitNative : view.apply).bind(view)
      const outcome = await entry.sync({
        owner:uid, db:view.db, makeId, journal:view.journal,
        inbound:inbound(mode),
        canRead:()=>current() && !batch.paused,
        [native ? 'commitNative' : 'apply']:change => {
          if (!current()) throw changed()
          // A response may arrive after sleep. Keep its durable journal,
          // but never publish into a partition captured before suspension.
          if (batch.paused) return false
          batch.publishing = true
          return commit(change)
        }
      })
      if (batch.paused && current()) return {state:'pending'}
      batch.publishing = false
      if (current() && outcome.state!=='load-chapters') inspected.add(mode)
      if (shelves.checkCurrent) await shelves.checkCurrent(uid,mode)
      if (!current()) throw changed()
      if (batch.paused) return {state:'pending'}
      if (outcome.state === 'load-chapters' || outcome.state === 'conflict') return outcome
      const retry = batch.again || ['retry','local-changed'].includes(outcome.state)
      if (!retry) return outcome
    }
    return {state:'pending'}
  }
  function settle(mode,uid,epoch,interrupted=false) {
    // Reopen the current shelf, never replay a request body. Each external
    // wake permits one network recovery and one final merge drain at most.
    const timer=setTimeout(async()=>{
      if (timers.get(mode)!==timer) return
      timers.delete(mode)
      if (epoch!==session || entry.binding()?.uid!==uid) return
      let state
      const pending = start(mode,'saved',interrupted ? 'merge' : 'stop')
      const drain = work.get(mode)
      try { state=(await pending).state }
      catch (error) {
        if (error?.code==='ACCOUNT_CHANGED') return
        if (entry.status().phase==='reauth') state='reauth'
        else state=reviewState(review.get(mode) ?? error?.code) ?? 'pending'
      }
      if (epoch===session && !drain?.paused && onSettlement) onSettlement({mode,state})
    },interrupted ? 2500 : 1200)
    timer.unref?.()
    timers.set(mode,timer)
  }
  function start(mode,reason,budget) {
    if (!modes.has(mode) || !events.has(reason)) return Promise.reject(changed())
    const phase = entry.status().phase
    if (phase === 'reauth' && (reason === 'foreground' || reason === 'manual'))
      return entry.retryInvalidation().then(()=>({state:'reauth'}))
    if (phase !== 'online') return Promise.resolve({state:phase})
    const uid = entry.binding()?.uid
    if (!uid) return Promise.reject(changed())
    clearTimer(mode)
    const active = work.get(mode)
    if (active) {
      // A paused operation stays retired. Serialize one fresh capture
      // behind it, even if both foreground and online arrive together.
      if (active.paused) {
        if (active.resume) return active.resume
        const stamp = session
        const resume = error => {
          if (active.resume === next && work.get(mode) === active) work.delete(mode)
          if (stamp !== session || entry.binding()?.uid !== uid) throw changed()
          if (active.resume !== next) return {state:'pending'}
          // A new foreground may take a fresh snapshot after both read
          // attempts failed. A missing publication receipt always wins.
          if (error && (error.commitUnconfirmed || !['SYNC_INTERRUPTED','READ_UNCONFIRMED','ACCOUNT_CHANGED'].includes(error.code))) throw error
          return start(mode,reason,budget)
        }
        const next = active.promise.then(()=>resume(),resume)
        active.resume = next
        return next
      }
      if (reason === 'saved' || reason === 'online') active.again = true
      return active.promise
    }
    const held = review.get(mode)
    if (held && reason !== 'manual') {
      return Promise.reject(Object.assign(new Error('请先核对本机存稿'),{code:held}))
    }
    const batch = {again:false}, epoch = session
    work.set(mode,batch)
    batch.promise = Promise.resolve().then(()=>reconcile(mode,uid,epoch,batch)).then(outcome=>{
      if (held && epoch===session && !batch.paused && entry.binding()?.uid===uid &&
          ['current','updated','conflict'].includes(outcome.state)) review.delete(mode)
      if (!review.has(mode) && budget!=='stop' && !batch.paused && outcome.state==='pending' && epoch===session && entry.binding()?.uid===uid)
        settle(mode,uid,epoch)
      return outcome
    },error=>{
      // Once native publication has started, a broken transport cannot
      // tell us whether the local transaction reached durable storage.
      if (batch.publishing && (['DEVICE_STORE_UNAVAILABLE','STORAGE','SYNC_INTERRUPTED','READ_UNCONFIRMED',
          'TIMEOUT','ETIMEDOUT'].includes(error?.code) || error?.name==='TimeoutError' ||
          typeof error?.code!=='string' || !error.code)) {
        // Keep the storage adapter's error code available to native callers.
        const code = ['DEVICE_STORE_UNAVAILABLE','STORAGE'].includes(error?.code)
          ? error.code : 'COMMIT_UNCONFIRMED'
        error=Object.assign(new Error('本机保存尚未确认，请核对原稿'),{code,commitUnconfirmed:true})
      }
      // A failed manual read must not turn a review into a background
      // retry. Keep the transport code for the adapter, too.
      if (held==='COMMIT_UNCONFIRMED' && ['SYNC_INTERRUPTED','READ_UNCONFIRMED'].includes(error?.code))
        error=Object.assign(new Error('本机保存尚未确认，请重新核对'),{code:error.code,commitUnconfirmed:true})
      // Record this even if sleep raced a native commit. Another wake
      // after the queued resume must still respect the missing receipt.
      const stop = error?.commitUnconfirmed ? 'COMMIT_UNCONFIRMED' : error?.code
      if (reviewState(stop) && epoch===session && entry.binding()?.uid===uid)
        review.set(mode,stop)
      if (!review.has(mode) && budget==='recover' && error?.code==='SYNC_INTERRUPTED' && !batch.paused &&
          epoch===session && entry.binding()?.uid===uid && entry.status().phase==='online') {
        settle(mode,uid,epoch,true)
      }
      throw error
    }).finally(()=>{
      if (work.get(mode) === batch && !batch.resume) work.delete(mode)
    })
    return batch.promise
  }
  const wake=(mode,reason)=>start(mode,reason,'recover')
  function relock(){
    entry.relock()
    reset()
  }
  return Object.freeze({status:entry.status, probe:entry.probe, enter, resume, leave, wake, cancelPending, relock,
    ...(allowRevokeOthers === true ? {revokeOthers:entry.revokeOthers,retryInvalidation:entry.retryInvalidation} : {})})
}
