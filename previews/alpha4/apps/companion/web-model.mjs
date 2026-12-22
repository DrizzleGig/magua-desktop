import {readCompletion} from './stream.mjs'

// Only the isolated /try/ UI can request generation, after its existing review dialog.
const pending=new Map()
window.maguaWebModel=async ({id,op,key,text,target})=>{
 if(op==='cancelReply'){pending.get(target)?.abort();return 'ok'}
 if(!['model','modelStream'].includes(op)||pending.size)throw Error('请等上一条回复结束')
 if(!/^[!-~]{1,256}$/.test(key||'')||typeof text!=='string'||text.length>100000)throw Error('请检查模型密钥或缩短内容')
 const stream=op==='modelStream'
 const control=new AbortController()
 const timer=setTimeout(()=>control.abort(),90000)
 pending.set(id,control)
 try{
   const response=await fetch('https://api.deepseek.com/chat/completions',{
     method:'POST',mode:'cors',redirect:'error',referrerPolicy:'no-referrer',credentials:'omit',cache:'no-store',
     headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},
     signal:control.signal,body:JSON.stringify({model:'deepseek-flash',messages:[{role:'user',content:text}],stream,max_tokens:2048})
   })
   if(!response.ok)throw Error()
   if(stream)return await readCompletion(response.body,part=>window.maguaChunk(id,part))
   const choice=(await response.json()).choices?.[0]
   if(choice?.finish_reason!=='stop'||!choice.message?.content?.trim())throw Error()
   return choice.message.content
 }catch{
   throw Error('没有收到完整回复，请检查网络、密钥和余额。已发出的请求可能计费。')
 }finally{pending.delete(id);clearTimeout(timer)}
}
