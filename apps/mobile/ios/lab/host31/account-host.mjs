import { createAccountEntry } from './account-entry.mjs'

const changed = () => Object.assign(new Error('账号或资料库已改变'), {code:'ACCOUNT_CHANGED'})
const modes = new Set(['novel', 'roleplay'])
const events = new Set(['login', 'online', 'foreground', 'manual', 'saved'])

// Host-side only. The renderer never supplies the identity, db, URL or journal.
// device owns durable ticket invalidation. shelves.capture returns a committed
// snapshot, its own bound journal and a synchronous transactional compare-and-swap.
export function createAccountHost({device, shelves, makeId, onSettlement, ...options}) {
  for (const fn of [device?.forget,device?.invalidate,shelves?.capture,makeId]) {
    if (typeof fn !== 'function') throw new TypeError('缺少账号存储适配器')
  }
  const entry = createAccountEntry({...options,device})
  const work = new Map()
  const timers = new Map()
  let session = 0
  function cancelPending(mode) {
    clearTimeout(timers.get(mode))
    timers.delete(mode)
  }
  function reset() {
    session++
    for (const mode of timers.keys()) cancelPending(mode)
    work.clear()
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
      const view = await shelves.capture(uid,mode)
      if (!current() || view?.owner !== uid || view.db?.mode !== mode ||
          typeof view.apply !== 'function' || typeof view.journal?.load !== 'function' ||
          typeof view.journal?.save !== 'function') throw changed()
      const outcome = await entry.sync({
        owner:uid, db:view.db, makeId, journal:view.journal,
        apply:change => current() && view.apply(change),
        commitNative:view.commitNative && (change => current() && view.commitNative(change))
      })
      if (!current()) throw changed()
      if (outcome.state === 'load-chapters' || outcome.state === 'conflict') return outcome
      const retry = batch.again || ['retry','local-changed'].includes(outcome.state)
      if (!retry) return outcome
    }
    return {state:'pending'}
  }
  function settle(mode,uid,epoch) {
    // One delayed drain after a two-pass merge. Never schedule from the drain itself.
    const timer=setTimeout(async()=>{
      if (timers.get(mode)!==timer) return
      timers.delete(mode)
      if (epoch!==session || entry.binding()?.uid!==uid) return
      let state
      try { state=(await start(mode,'saved',false)).state }
      catch (error) {
        if (error?.code==='ACCOUNT_CHANGED') return
        state=entry.status().phase==='reauth'?'reauth':'pending'
      }
      if (epoch===session && onSettlement) onSettlement({mode,state})
    },1200)
    timer.unref?.()
    timers.set(mode,timer)
  }
  function start(mode,reason,automatic) {
    if (!modes.has(mode) || !events.has(reason)) return Promise.reject(changed())
    const phase = entry.status().phase
    if (phase !== 'online') return Promise.resolve({state:phase})
    const uid = entry.binding()?.uid
    if (!uid) return Promise.reject(changed())
    cancelPending(mode)
    const active = work.get(mode)
    if (active) {
      if (reason === 'saved' || reason === 'online') active.again = true
      return active.promise
    }
    const batch = {again:false}, epoch = session
    work.set(mode,batch)
    batch.promise = Promise.resolve().then(()=>reconcile(mode,uid,epoch,batch)).then(outcome=>{
      if (automatic && outcome.state==='pending' && epoch===session && entry.binding()?.uid===uid)
        settle(mode,uid,epoch)
      return outcome
    }).finally(()=>{
      if (work.get(mode) === batch) work.delete(mode)
    })
    return batch.promise
  }
  const wake=(mode,reason)=>start(mode,reason,true)
  return Object.freeze({status:entry.status, probe:entry.probe, enter, resume, leave, wake, cancelPending})
}
