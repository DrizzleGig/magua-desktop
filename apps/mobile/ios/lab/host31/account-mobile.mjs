import {createAccountHost} from './account-host.mjs'

const changed=()=>Object.assign(Error('设备登录记录已改变，请重新打开账号'),{code:'ACCOUNT_CHANGED'})
const unavailable=()=>Object.assign(Error('请检查设备安全存储后重试'),{code:'DEVICE_STORE_UNAVAILABLE'})
const valid=({uid,id})=>typeof uid==='string' && /^[a-f0-9-]{36}$/.test(uid) &&
  typeof id==='string' && /^[a-z0-9_]{4,32}$/.test(id)

// One private device slot per app installation. Store implementations must replace
// the selector and encrypted shortcut together, using a monotonic revision even for logout.
// The server origin is fixed by the host. Never use the device slot as a URL source.
export async function openMobileHost({endpoint, sessions, login, availability, makeId, shelves, onSettlement, canConfirm, reviewChat = false }) {
  // An offline-only distribution does not consult or mutate any account selector.
  if (!endpoint) return createAccountHost({makeId,shelves,device:{
    invalidate(){throw unavailable()},forget(){throw unavailable()}
  }})
  let row=await sessions.read()
  if (!row || !Number.isSafeInteger(row.revision) || row.revision<0 ||
      (row.identity !== null && (!row.identity || !valid(row.identity) ||
       row.identity.origin!==endpoint || typeof row.identity.reauth!=='boolean')) ||
      (row.ticket!==null && (!row.identity || row.identity.reauth || !validTicket(row.ticket,row.identity.uid))))
    throw unavailable()
  function validTicket(ticket,uid) {
    return ticket?.uid===uid && typeof ticket.salt==='string' && ticket.salt.length===43 &&
      typeof ticket.cipher==='string' && ticket.cipher.length>16 && ticket.cipher.length<=4096 &&
      Object.keys(ticket).sort().join(',')==='cipher,salt,uid'
  }
  async function replace(identity,ticket) {
    const expected=row.revision
    if (!Number.isSafeInteger(expected+1)) throw unavailable()
    const next={revision:expected+1,identity,ticket}
    if (await sessions.replace(expected,next)!==true) throw changed()
    row=next
  }
  const matched=({uid,id})=>row.identity?.uid===uid && row.identity.id===id
  async function current() {
    const latest=await sessions.read()
    return latest?.revision===row.revision && latest.identity?.reauth===false &&
      matched(latest.identity) && latest.ticket?.cipher===row.ticket?.cipher
  }
  const device={
    async invalidate(who) {
      if (!matched(who)) throw changed()
      await replace({...row.identity,reauth:true},null)
    },
    async forget(who) {
      if (!matched(who)) throw changed()
      await replace(null,null)
    }
  }
  async function connect(url,name,password,register,options) {
    const offline=options.offline
    if (offline && (!row.ticket || row.identity?.id!==name || row.identity.reauth)) throw unavailable()
    let staged,finished=false
    const cache=async (_key,record)=>{
      // logout() of the original client requests a second removal. The atomic
      // forget above already handled it. Never clear a newer login here.
      if (finished) return
      if (record===undefined && offline) return row.ticket
      if (offline || staged!==undefined) throw unavailable()
      staged=record
    }
    const active=await login(url,name,password,register,{...options,cache})
    finished=true
    if (!valid(active) || active.id!==name || (row.identity && !matched(active))) throw changed()
    if (offline) {
      if (!active.offline || !await current()) throw changed()
      return active
    }
    try {
      if (active.offline || active.cacheWarning || (options.remember ? !validTicket(staged,active.uid) : staged!==null)) throw unavailable()
      await replace({uid:active.uid,id:name,origin:endpoint,reauth:false},staged)
      staged=null
      return active
    } catch(error) {
      // Only this newly issued ticket is revoked. Leave the existing device slot unchanged.
      await active.logout({preserveTransfer:true}).catch(()=>{})
      throw error
    }
  }
  return createAccountHost({endpoint,previous:row.identity,device,login:connect,availability,onSettlement,reviewChat,
    makeId,cache:null,canConfirm,shelves:{
      async checkCurrent(uid) {
        if (row.identity?.uid!==uid || !await current()) throw changed()
      },
      async capture(uid,mode) {
        if (row.identity?.uid!==uid || !await current()) throw changed()
        // The native host must recheck this revision in the same commit as generation.
        return shelves.capture(uid,mode,row.revision)
      }
    }})
}
