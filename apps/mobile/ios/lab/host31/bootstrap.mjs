import {openIPhone31} from './phone.mjs'
// This script must ONLY be injected into the private world by the simulator host.
const bridge=window.webkit.messageHandlers.magua31
window.maguaLocalPages=window.maguaLocalPieces=1
let phone
window.iphone31=async function(action,input={}){
  try{
    if(!phone&&action==='lifecycle')return {state:'idle'}
    if(!phone)phone=openIPhone31((op,args)=>bridge.postMessage({op,...args})).catch(e=>{phone=null;throw e})
    const host=await phone
    switch(action){
      case 'lifecycle':return await host.lifecycle(input.active)
      case 'probe':return await host.probe()
      case 'status':return host.status()
      case 'enter':return await host.enter(input)
      case 'leave':return await host.leave()
      case 'wake':return await host.wake(input.mode,input.reason)
    }
  }catch(e){
    const safe=['SYNC_INTERRUPTED','READ_UNCONFIRMED','RECOVERY_PENDING','DEVICE_STORE_UNAVAILABLE','LOCAL_ONLY','OTHER_ACCOUNT','ACCOUNT_CHANGED','ACCOUNT_REAUTH_REQUIRED','BUSY','STORAGE']
    return {error:safe.includes(e?.code)?e.code:'CHECK_ACCOUNT_OR_STORAGE'}
  }
  return {error:'INVALID_ACTION'}
}
