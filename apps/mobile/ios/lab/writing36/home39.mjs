// Only the simulator's private world can start this transport fixture.
import {fetch as post, oneLogin} from '../transport.mjs'

// Delay a successful loopback reply in this private world. The page must stay
// locked until the user explicitly enters the password again.
let slow
window.startLoginCheck=()=>{
  if(slow)throw Error('already active')
  slow={attempts:0,expired:false,arrived:false,late:false}
  return 'armed'
}
window.finishLoginCheck=()=>slow?.attempts===2&&slow.expired&&slow.arrived&&slow.late?'recovered':'missing'

let probe
window.startHomeCheck=()=>{
  if(probe)throw Error('already active')
  const dispatch=window.writing36
  probe={blocked:false,closed:false,drops:0,resumes:0,wakes:0,reads:0,ok:false}
  window.writing36=async message=>{
    const [op,arg]=message
    if(op==='resumePending'&&arg===null&&probe.closed){
      probe.blocked=false
      probe.resumes++
    }
    if(op==='lifecycle'&&arg&&probe.sleep){
      probe.sleep=false
      probe.wakes++
    }
    const result=await dispatch(message)
    if(result.ok&&op==='refresh'&&arg==='manual'&&['current','updated'].includes(result.status.results.roleplay))probe.reviewed=true
    if(result.ok&&probe.reviewed&&op==='lifecycle'&&!arg)probe.sleep=true
    if(result.ok&&op==='lifecycle'&&arg&&probe.wakes===2&&probe.reads===3&&
       ['updated','current'].includes(result.status.results.roleplay))probe.ok=true
    if(result.ok&&!probe.resumes){
      if(op==='save')probe.blocked=true
      if(op==='close'&&probe.blocked)probe.closed=true
    }
    return result
  }
  return 'armed'
}
window.finishHomeCheck=()=>probe?.drops>=2&&probe.closed&&probe.resumes===1?'recovered':'missing'

window.finishWakeCheck=()=>probe?.ok?'recovered':'missing'

export async function fetch(url,request){
  if(probe?.wakes&&!probe.ok&&request.body.length<65536){
    const fields=JSON.parse(request.body)
    if(fields.action==='syncRoleplay'){
      if('data' in fields)throw Error('unexpected foreground chat write')
      probe.reads++
      if(probe.wakes===1)throw new TypeError('联测服务不可用')
    }
  }
  if(probe?.blocked){
    probe.drops++
    throw new TypeError('联测服务不可用')
  }
  if(slow&&request.body.length<=2048&&JSON.parse(request.body).action==='login'){
    if(++slow.attempts===1){
      const signal=request.signal
      try{
        return await oneLogin(signal,async()=>{
          const result=await post(url,request)
          if(!result.ok||signal.aborted)throw Error('expected a successful response')
          slow.arrived=true
          await new Promise(resolve=>signal.addEventListener('abort',resolve,{once:true}))
          slow.late=true
          return result
        })
      }catch(error){
        slow.expired=signal.aborted&&error?.name==='TimeoutError'
        throw error
      }
    }
    if(!slow.expired||!slow.late||slow.attempts!==2)throw Error('unexpected login')
  }
  return post(url,request)
}
