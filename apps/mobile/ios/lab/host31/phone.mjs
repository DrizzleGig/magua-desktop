// Only bundled into a named WKContentWorld in the simulator experiment.
// No view supplies a path, service, uid, journal, model, commit function or URL.
import Book from '../../../web/book.js'
import {openMobileHost} from './account-mobile.mjs'
import {login,availability} from '../../../../companion/account/client.mjs'
import {digest} from '../../../../companion/account/projection.mjs'
import {clearTransfer,transferStore} from '../../../../companion/account/transfer.mjs'

const origin='magua-lab/account/v1'
const fail=(code='ACCOUNT_CHANGED')=>{throw Object.assign(Error('请重新核对账号和本机资料'),{code})}
const modes=new Set(['novel','roleplay'])
export async function openIPhone31(send) {
  let selected,ready=false,changing=false
  const enabled=new Set()
  let foreground=true
  // The native queue compares the complete prior record as well as its revision.
  const sessions={
    async read(){
      const value=JSON.parse(await send('session'))
      if(!selected)selected=value
      return value
    },
    async replace(expected,next){
      if(selected.revision!==expected)return false
      const result=await send('replace',{prior:JSON.stringify(selected),text:JSON.stringify(next)})
      if(result!=='ok')return false
      selected=next
      return true
    }
  }
  function scope(owner,mode,revision){
    if(!modes.has(mode)||!owner||selected.identity?.uid!==owner||selected.revision!==revision||
      selected.identity.reauth)fail()
    return (op,{text='',base=-1}={})=>send(op,{owner,mode,revision:String(revision),text,base:String(base)})
  }
  const shelves={async capture(owner,mode,revision){
    if(!foreground||!enabled.has(mode)||!ready)fail()
    const io=scope(owner,mode,revision)
    const pages=Book.pageStorage(io,owner,true)
    const raw=await io('load')
    // Never adopt or erase an outstanding recovery draft during a sync.
    if(mode==='novel'&&await io('pageDraftGet'))fail('RECOVERY_PENDING')
    const db=raw&&mode==='novel'&&[2,3].includes(JSON.parse(raw).format)
      ?await pages.snapshot(Book.pageIndex(raw)):Book.open(mode,raw)
    const generation=db.generation
    return {owner,db,journal:{
      maxBytes:mode==='novel'?160*1024*1024:8*1024*1024,
      load:()=>io('proofRead'),
      async save(text){if(await io('proofWrite',{text,base:generation})!=='ok')fail('STORAGE')}
    },
    async commitNative(change){
      if(!ready||!enabled.has(mode)||change.owner!==owner||change.mode!==mode||
         change.generation!==generation||change.next.mode!==mode)fail()
      // All page writes are immutable. Only the final generation CAS publishes them.
      let committed=false
      const publish=async(op,args)=>{
        const answer=await io(op,args)
        if(op==='pageCommit'||op==='save'){
          if(answer!=='ok')fail('STORAGE')
          committed=true
        }
        return answer
      }
      if(mode==='novel'){
        const writer=Book.pageStorage(publish,owner,true)
        await writer.save(change.next,generation)
      }else{
        const text=JSON.stringify({...change.next,generation:generation+1})
        await publish('save',{base:generation,text})
      }
      if(!committed||!ready||selected.revision!==revision||!enabled.has(mode))fail()
      return true
    }}
  }}
  // A registration can commit after WebKit's timeout. Never register twice.
  // A successful login with the original credentials is the only confirmation.
  async function connect(url,id,password,register,options){
    try{return await login(url,id,password,register,options)}
    catch(error){
      if(!register || !foreground || (error?.name!=='TimeoutError' &&
          (error?.message??error)!=='MAGUA_LAB_REGISTER_TIMEOUT'))throw error
      return login(url,id,password,false,options)
    }
  }
  const host=await openMobileHost({endpoint:origin,sessions,login:connect,availability,makeId:Book.id,shelves})
  const status=()=>{
    const state=host.status()
    if(!ready&&['online','offline'].includes(state.phase))return {...state,phase:'locked'}
    return state
  }
  async function account(work){
    if(changing)fail('BUSY')
    changing=true
    try{return await work()}finally{changing=false}
  }
  return Object.freeze({
    async lifecycle(active){
      foreground=active===true
      if(!foreground){
        for(const mode of enabled)host.cancelPending(mode)
        return {state:'paused'}
      }
      // A failed Keychain write after a 401 still needs a foreground wake.
      // The reauth path only drains invalidation. It must never open a shelf.
      if(host.status().phase==='reauth')return host.wake('novel','foreground')
      if(!ready||host.status().phase!=='online')return {state:status().phase}
      // Refresh only the spaces explicitly opted into after login.
      const states=await Promise.all([...enabled].map(mode=>this.wake(mode,'foreground')))
      return {state:states.some(item=>item.state!=='current')?'check':'current'}
    },
    status,probe:async()=>{await host.probe();return status()},
    enter:({action,id,password,remember=false,spaces=[]})=>account(async()=>{
      if(!Array.isArray(spaces)||spaces.some(m=>!modes.has(m))||typeof password!=='string'||typeof remember!=='boolean')fail()
      if(!foreground||ready&&host.status().phase==='online')fail('BUSY')
      ready=false
      enabled.clear()
      await host.enter({id,password,remember,action})
      const {revision,identity}=selected
      // Validate the partition before admitting operations. Do not materialize books on login.
      for(const mode of spaces){
        if(await scope(identity.uid,mode,revision)('select')!=='ok')fail('DEVICE_STORE_UNAVAILABLE')
        enabled.add(mode)
      }
      ready=true
      return status()
    }),
    leave:()=>account(async()=>{
      ready=false
      enabled.clear()
      const owner=selected.identity?.uid
      const value=await host.leave()
      // Locked and offline sessions do not have a network logout. Clear only
      // the disposable ciphertext cache. Never remove proof or shelf files.
      if(owner)await clearTransfer(transferStore(await digest([origin,owner])))
      return value
    }),
    async wake(mode,reason){
      if(!modes.has(mode))fail()
      if(!foreground)return {state:'paused'}
      if(host.status().phase==='reauth'&&reason==='manual')return host.wake(mode,reason)
      if(!ready||!enabled.has(mode))return {state:ready?'disabled':status().phase}
      try{
        const {state}=await host.wake(mode,reason)
        return {state}
      }finally{if(host.status().phase==='reauth'){ready=false;enabled.clear()}}
    }
  })
}
