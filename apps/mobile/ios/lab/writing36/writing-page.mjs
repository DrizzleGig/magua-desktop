// Installed only in the packaged writing document. No raw shelf operations.
export async function attachWritingPage(send){
  let state,issued=0,seen=0
  async function call(op,value=null){
    const request=++issued
    const result=await send([op,value])
    if(request>seen&&result?.status){seen=request;state=result.status}
    if(result?.ok!==true)throw Object.assign(Error('请检查账号或本机资料'),{code:result?.code})
    return result.value
  }
  await call('status')
  return Object.freeze({
    status:()=>state,
    probe:()=>call('probe'),
    resumePending:()=>call('resumePending'),
    leave:()=>call('leave'),
    refresh:reason=>call('refresh',reason??'manual'),
    enter:input=>call('enter',input),
    lifecycle:active=>call('lifecycle',active),
    async open(mode){
      const opened=await call('open',mode)
      if(!opened)return null
      const {serial,db}=opened
      return Object.freeze({db,save:arg=>call('save',{serial,arg}),
        checkpoint:()=>call('checkpoint',{serial}),close:()=>call('close',{serial})})
    }
  })
}
