import { useCallback,useEffect,useRef,useState } from 'react'
import { syncBooks,type Exchange } from './book-sync.ts'
import { Dialog,type DeskProps,type Page } from './Foundation.tsx'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import type { Words } from './words.ts'

type Reply = { name?:string; signup?:boolean; target?:string; restart?:boolean; error?:string }
type Invoke = (action:string,body?:unknown)=>Promise<Reply|null>
function channel(){
  return (window as Window & { dshDesktopWorkspace?:{ account?:Invoke } }).dshDesktopWorkspace?.account
}

export function useDesktopAccount(api:DeskProps,page:Page,w:Words,fail:(e:unknown)=>void){
  const [bridge]=useState(()=>channel())
  const [name,setName]=useState<string>()
  const [checking,check]=useState(!!bridge)
  const [notice,label]=useState('')
  const [epoch,refresh]=useState(0)
  const [show,dialog]=useState(false)
  const active=useRef(false)
  const queued=useRef(false)
  const alive=useRef(true)
  const canApply=useRef(true)
  canApply.current=page==='home'
  const exchange=useCallback<Exchange>(async (data)=>{
    if(!bridge)throw Error('offline')
    const answer=await bridge('sync',data)
    if(answer?.error)throw Error(answer.error)
    return answer as Awaited<ReturnType<Exchange>>
  },[bridge])
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const run=useCallback(async(background=false)=>{
    if(!alive.current||!name||api.mode!=='novel')return
    // Keep one trailing save, reconnect or return home. A slow poll alone must not keep us in a loop.
    if(active.current){
      if(!background)queued.current=true
      return
    }
    queued.current=false
    active.current=true
    let retry=false
    try{
      if(canApply.current&&!await runLeaveGuard())return
      if(!alive.current)return
      label(w.syncing)
      const status=await syncBooks({ books:api.books,rename:api.files.renameBook,store:localStorage,exchange,
        canApply:()=>alive.current&&canApply.current })
      if(!alive.current)return
      retry=status==='retry'||status==='conflict'
      if(canApply.current&&(status==='updated'||retry))refresh(n=>n+1)
      if(status==='conflict')fail(w.syncConflict)
      if(status==='waiting')label(w.syncWait)
      else if(!retry&&!queued.current)label(w.inSync)
    }catch(error){
      if(alive.current){
        const reason=error instanceof Error?error.message:''
        label(reason==='missing-projection'?w.syncMissing:reason==='limit'?w.syncLimit:reason.includes('登录')?w.signAgain:w.syncLater)
      }
    }finally{
      active.current=false
      if(alive.current){
        if(retry||queued.current){
          clearTimeout(timer.current)
          label(w.syncPending)
          timer.current=setTimeout(()=>void run(),200)
        }
      }
    }
  },[name,api,exchange,w])
  useEffect(()=>{
    let live=true
    alive.current=true
    if(bridge)void bridge('state').then((v)=>{if(live&&typeof v?.name==='string')setName(v.name)})
      .catch(()=>{if(live)label(w.syncLater)}).finally(()=>{if(live)check(false)})
    return ()=>{live=false;alive.current=false;clearTimeout(timer.current)}
  },[bridge,w])
  const linked=!!name&&api.mode==='novel'
  useEffect(()=>{
    if(!linked)return
    const sync=()=>void run()
    const pending=()=>{
      label(w.syncPending)
      clearTimeout(timer.current)
      if(active.current)queued.current=true
      else timer.current=setTimeout(sync,1300)
    }
    const poll=setInterval(()=>{if(!document.hidden)void run(true)},15000)
    window.addEventListener('online',sync)
    window.addEventListener('focus',sync)
    window.addEventListener('magua:chapter-saved',pending)
    return ()=>{
      clearInterval(poll)
      clearTimeout(timer.current)
      window.removeEventListener('focus',sync)
      window.removeEventListener('online',sync)
      window.removeEventListener('magua:chapter-saved',pending)
    }
  },[linked,run,w])
  useEffect(()=>{if(linked&&canApply.current)void run()},[page,linked,run])
  return {
    waiting:checking,
    bridge:name===undefined?undefined:bridge,
    epoch,
    status:linked?notice:'',
    button:name!==undefined?<button type="button" className="m-account" onClick={()=>dialog(true)}>
      {name||w.accountLogin}{linked&&notice?' · '+notice:''}
    </button>:null,
    popup:show&&bridge?<AccountDialog bridge={bridge} name={name||''} w={w} close={()=>dialog(false)} sync={run} status={linked?notice:undefined}/>:null,
  }
}

function AccountDialog({ bridge,name,w,close,sync,status }:{ bridge:Invoke;name:string;w:Words;close:()=>void;sync:()=>Promise<void>;status:string|undefined }){
  const [busy,setBusy]=useState(false)
  const [message,report]=useState('')
  const [signup,allow]=useState<boolean>()
  const user=useRef<HTMLInputElement>(null)
  const pass=useRef<HTMLInputElement>(null)
  const action=async (verb:string)=>{
    setBusy(true);report('')
    try{
      if(verb!=='check'&&!await runLeaveGuard())throw Error(w.blocked)
      if(verb==='logout')await sync()
      const credentials=verb==='register'||verb==='login'
      const result=await bridge(verb,credentials?{ name:user.current?.value,password:pass.current?.value }:undefined)
      if(result?.error||!result)throw Error(result?.error||w.syncLater)
      if(verb==='check')allow(!!result.signup)
      else if(verb==='revoke')report(w.revoked)
      if(result.restart){report(w.restartAccount);return}
    }catch(e){report(verb==='check'?w.serviceClosed:e instanceof Error?e.message:w.syncLater)}
    finally{if(pass.current)pass.current.value=''}
    setBusy(false)
  }
  useEffect(()=>{if(!name)void action('check')},[])
  return <Dialog title={name||w.accountLogin} close={()=>{if(!busy)close()}}>
    {name ? <>
      <p>{w.linkedInfo}</p>
      {status!==undefined&&<button type="button" disabled={busy||status===w.syncing} onClick={()=>void sync()}>{w.syncNow}</button>}
      <button disabled={busy} onClick={()=>void action('revoke')}>{w.revoke}</button>
      <button disabled={busy} onClick={()=>void action('logout')}>{w.logoutAccount}</button>
    </> : signup===undefined ? <>
      {!busy&&<button onClick={()=>void action('check')}>{w.retry}</button>}
      <button disabled={busy} onClick={close}>{w.stayLocal}</button>
    </> : <form className="m-account-form" onSubmit={(e)=>{e.preventDefault();void action('login')}}>
      <label>{w.userName}<input ref={user} autoComplete="username" required minLength={4} maxLength={32}/></label>
      <label>{w.passwordLabel}<input type="password" ref={pass} autoComplete="current-password" required minLength={12} maxLength={128}/></label>
      <small>{w.accountScope}</small>
      <button className="m-solid" disabled={busy}>{w.loginAccount}</button>
      {signup?<button type="button" disabled={busy} onClick={()=>void action('register')}>{w.registerAccount}</button>:<small>{w.registrationClosed}</small>}
    </form>}
    <span role="status">{message||(busy?w.loading:status)}</span>
  </Dialog>
}
