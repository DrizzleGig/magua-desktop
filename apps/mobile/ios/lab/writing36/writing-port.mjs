// Only callable from a trusted, navigation-scoped native message handler.
// Bind once per document in the private content world. All transport, endpoint,
// access checks and editor construction stay on that side of the bridge.
export function bindWritingPort(session){
  let view,key,active=true
  const allowedErrors=new Set(['ACCOUNT_CHANGED','LOGIN_TIMEOUT','BUSY','OFFLINE_RETAINED','RECOVERY_PENDING',
    'SHELF_CHANGED','NOT_SELECTED','READ_UNCONFIRMED','COMMIT_UNCONFIRMED','INVALID_SCOPE','ACCOUNT_REAUTH_REQUIRED'])
  function reject(){throw Object.assign(Error('当前视图已失效'),{code:'ACCOUNT_CHANGED'})}
  async function handle([op,value]){
    if(!active)reject()
    switch(op){
      case 'status':return session.status()
      case 'probe':return session.probe()
      case 'resumePending':
        if(value!==null||view)reject()
        return session.resumePending()
      case 'refresh':
        if(value!=null&&!['online','manual'].includes(value))reject()
        return session.refresh(value)
      case 'lifecycle':
        if(typeof value!=='boolean')reject()
        return session.lifecycle(value)
      case 'enter':{
        const {id,password,action,spaces,remember}=value
        if(!['login','register','unlock'].includes(action)||typeof remember!=='boolean'||
           typeof id!=='string'||id.length>32||typeof password!=='string'||password.length>128||
           !Array.isArray(spaces)||!spaces.length||spaces.length>2||
           Object.keys(value).some(k=>!['id','password','action','spaces','remember'].includes(k)))reject()
        return session.enter({id,password,action,spaces,remember})
      }
      case 'leave':return session.leave()
      case 'open':{
        const next=await session.open(value)
        if(!next)return null
        if(!active)reject()
        view=next
        key=crypto.randomUUID()
        return {db:next.db,serial:key}
      }
      case 'save':
      case 'checkpoint':
      case 'close':{
        if(!view||!key||value?.serial!==key)reject()
        const current=view
        if(op==='save')return current.save(value.arg)
        if(op==='checkpoint')return current.checkpoint()
        await current.close()
        if(current===view){view=undefined;key=undefined}
        return true
      }
      default:reject()
    }
  }
  const expired={ok:false,code:'ACCOUNT_CHANGED'}
  async function dispatch(message){
    if(!active||!Array.isArray(message)||message.length!==2)return expired
    try{
      const value=await handle(message)
      return active?{ok:true,value:value??null,status:session.status()}:expired
    }catch(error){
      if(!active)return expired
      return {ok:false,code:allowedErrors.has(error?.code)?error.code:'CHECK_ACCOUNT_OR_STORAGE',status:session.status()}
    }
  }
  async function detach(){
    active=false
    key=view=undefined
    await session.lifecycle(false)
  }
  return Object.freeze({dispatch,detach})
}
