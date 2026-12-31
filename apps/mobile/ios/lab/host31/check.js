// Executed only by the isolated simulator harness in the host content world.
// Use the native selector, service, disk and keychain. No ticket leaves this world.
let mark='host-init'
try{
  const ask=window.iphone31
  const native=window.webkit.messageHandlers.magua31
  const selection=async()=>JSON.parse(await native.postMessage({op:'session'}))
  const expect=(ok,label)=>{if(!ok)throw Error(mark=label)}
  const person='a'.repeat(32)
  const first='fixture_first',other='fixture_second'
  const enter=(action,id=first,pass=fixture)=>ask('enter',{action,id,password:pass,remember:true,spaces:['roleplay']})
  const wake=()=>ask('wake',{mode:'roleplay',reason:'manual'})
  const wire=async fields=>{
    const response=await window.webkit.messageHandlers.maguaLab.postMessage({op:'post',body:JSON.stringify(fields)})
    expect(response.status===200,'peer-http')
    return JSON.parse(response.body)
  }
  function io(row,op,text='',base=-1){
    return native.postMessage({op,owner:row.identity.uid,mode:'roleplay',revision:String(row.revision),text,base:String(base)})
  }
  const verifyPrivate=async row=>{
    const shelf=JSON.parse(await io(row,'load'))
    expect(shelf?.friends?.drafts?.[person]==='只在本机\n等你到家。'&&shelf.online?.rev===1,'local-preserved')
    expect((await io(row,'proofRead'))?.length>16,'missing-proof')
  }
  const state=await ask('status')
  expect(!('uid' in state||'ticket' in state||'token' in state),'status-leak')
  if(step==='bound'){
    expect(state.phase==='guest'&&(await ask('probe')).canRegister,'fresh-slot')
    mark='bind'
    expect((await enter('register')).phase==='online','register')
    const row=await selection()
    expect(row.identity.id===first&&row.ticket.uid===row.identity.uid&&row.revision===1,'keychain')
    const data={format:1,mode:'roleplay',generation:1,records:[],friends:{
      people:{[person]:{name:'青石',book:'雨',day:Math.floor(Date.now()/86400000),chapter:1,rate:1,max:3,limit:2,sourceId:'3'.repeat(64)}},
      rooms:{[person]:{name:'青石',members:[person],time:'',bg:'mist',changed:100,messages:[['self','明天出发。','b'.repeat(32)]],evidence:{}}},
      drafts:{[person]:'只在本机\n等你到家。'},pics:{},sources:{}
    }}
    mark='first-save'
    expect(await io(row,'save',JSON.stringify(data),0)==='ok','first-save')
    expect((await wake()).state==='updated','first-upload')
    await verifyPrivate(row)
  }else if(step==='unlocked'){
    expect(state.phase==='locked','locked')
    expect((await enter('unlock',first,fixture+'x')).error,'wrong-password')
    expect((await enter('unlock')).phase==='offline','offline-unlock')
    expect((await wake()).state==='offline','offline-traffic')
    await verifyPrivate(await selection())
  }else if(step==='revoked'){
    expect(state.phase==='locked'&&(await enter('login')).phase==='online','relogin')
    const peer=await wire({action:'login',name:first,password:fixture})
    await wire({action:'revokeOthers',token:peer.token})
    expect((await wake()).error==='ACCOUNT_REAUTH_REQUIRED','reject-revoked')
    const row=await selection()
    expect(row.identity.reauth&&row.ticket===null,'revoke-keychain')
  }else if(step==='switched'){
    expect(state.phase==='reauth'&&(await enter('unlock')).error==='ACCOUNT_REAUTH_REQUIRED','revoked-restart')
    expect((await enter('login',other)).error==='OTHER_ACCOUNT','wrong-account')
    expect((await enter('login')).phase==='online','return-original')
    const a=await selection()
    await verifyPrivate(a)
    expect((await ask('leave')).phase==='guest','logout')
    expect((await ask('probe')).canRegister&&(await enter('register',other)).phase==='online','second-login')
    const b=await selection()
    expect(a.identity.uid!==b.identity.uid&&await io(b,'load')===null&&await io(b,'proofRead')===null,'isolation')
    let denied=false
    try{await io(a,'load')}catch{denied=true}
    expect(denied,'stale-access')
    expect((await ask('leave')).phase==='guest'&&(await enter('login')).phase==='online','switch-back')
    await verifyPrivate(await selection())
    expect((await ask('leave')).phase==='guest','last-exit')
  }else if(step==='cleared'){
    const row=await selection()
    expect(state.phase==='guest'&&row.identity===null&&row.ticket===null&&row.revision>4,'selector-not-cleared')
  }else throw Error()
  return step
}catch{return 'failed-'+mark}
