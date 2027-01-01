// Only the simulator's private world can start this transport fixture.
import {fetch as post} from '../transport.mjs'

let probe
window.startHomeCheck=()=>{
  if(probe)throw Error('already active')
  const dispatch=window.writing36
  probe={blocked:false,closed:false,drops:0,resumes:0}
  window.writing36=async message=>{
    const [op,arg]=message
    if(op==='resumePending'&&arg===null&&probe.closed){
      probe.blocked=false
      probe.resumes++
    }
    const result=await dispatch(message)
    if(result.ok&&!probe.resumes){
      if(op==='save')probe.blocked=true
      if(op==='close'&&probe.blocked)probe.closed=true
    }
    return result
  }
  return 'armed'
}
window.finishHomeCheck=()=>probe?.drops>=2&&probe.closed&&probe.resumes===1?'recovered':'missing'

export async function fetch(url,request){
  if(probe?.blocked){
    probe.drops++
    throw new TypeError('联测服务不可用')
  }
  return post(url,request)
}
