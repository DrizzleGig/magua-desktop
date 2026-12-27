import { useCallback,useEffect,useMemo,useRef,useState } from 'react'
import { WindowsBookWatch } from './windows-book-sync.ts'
import { syncBooks,type Exchange } from './book-sync.ts'
import { Dialog,type DeskProps,type Page } from './Foundation.tsx'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import type { Words } from './words.ts'

type Reply = { novelPages?:boolean; novelLarge?:boolean; checkedRevision?:number; name?:string; reauthRequired?:boolean; signup?:boolean; target?:string; restart?:boolean; error?:string }
type Invoke = (action:string,body?:unknown)=>Promise<Reply|null>
function channel(){
  return (window as Window & { dshDesktopWorkspace?:{ account?:Invoke } }).dshDesktopWorkspace?.account
}

export function useDesktopAccount(api:DeskProps,page:Page,w:Words,fail:(e:unknown)=>void){
  const [bridge]=useState(()=>channel())
  const [name,setName]=useState<string>()
  const large=useRef(false)
  const pages=useRef(false)
  const [checking,check]=useState(!!bridge)
  const [notice,label]=useState('')
  const [epoch,refresh]=useState(0)
  const [show,dialog]=useState(false)
  const [expired,setExpired]=useState(false)
  const blocked=useRef(false)
  const failures=useRef(0)
  // Wall-clock corrections after sleep must not extend a brief network backoff.
  const retryAt=useRef(0)
  const timer=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const pause=useCallback(()=>{
    blocked.current=true
    clearTimeout(timer.current)
    setExpired(true)
    label(w.signAgain)
  },[w])
  const active=useRef(false)
  const queued=useRef(false)
  const manual=useRef(false)
  const saved=useRef(false)
  const watch=useMemo(()=>name&&api.mode==='novel'&&document.documentElement.dataset.platform==='win32'
    ? new WindowsBookWatch() : undefined,[name,api.books,api.mode])
  const alive=useRef(true)
  const canApply=useRef(true)
  canApply.current=page==='home'
  const request=useCallback(async (data:unknown)=>{
    if(!bridge)throw Error('offline')
    const answer=await bridge('sync',data)
    if(answer?.novelPages===true)pages.current=true
    if(answer?.novelLarge===true)large.current=true
    if(answer?.reauthRequired){
      if(alive.current)pause()
      throw Error(w.signAgain)
    }
    if(answer?.error)throw Error(answer.error)
    return answer
  },[bridge,pause,w])
  const exchange=useCallback<Exchange>(async data=>await request(data) as Awaited<ReturnType<Exchange>>,[request])
  const probe=useCallback(async (revision:number)=>{
    const rev=(await request({mode:'novel',windowsCheck:revision}))?.checkedRevision
    if(typeof rev!=='number'||!Number.isSafeInteger(rev)||rev<revision)throw Error('invalid-response')
    return rev
  },[request])
  const run=useCallback(async(background=false,explicit=false)=>{
    if(!alive.current||!name||api.mode!=='novel'||blocked.current)return
    if(background&&performance.now()<retryAt.current)return
    if(explicit)manual.current=true
    // Keep one trailing save, reconnect or return home. A slow poll alone must not keep us in a loop.
    if(active.current){
      if(!background)queued.current=true
      return
    }
    queued.current=false
    active.current=true
    let retry=false,delay=0
    try{
      if(canApply.current&&!await runLeaveGuard())return
      if(!alive.current)return
      const sendPosition=manual.current
      const allowProbe=!saved.current
      saved.current=false
      manual.current=false
      if(sendPosition)watch?.invalidate()
      if(!background||!watch)label(w.syncing)
      const status=await syncBooks({ pages:pages.current,large:large.current,books:api.books,rename:api.files.renameBook,store:localStorage,exchange,
        ...(watch&&!sendPosition?{windows:{watch,probe,allowProbe}}:{}),
        sessionActive:()=>alive.current&&!blocked.current,
        canApply:()=>alive.current&&canApply.current })
      if(!alive.current||blocked.current)return
      failures.current=retryAt.current=0
      retry=status==='retry'||status==='conflict'
      if(canApply.current&&(status==='updated'||retry))refresh(n=>n+1)
      if(status==='conflict')fail(w.syncConflict)
      if(status==='waiting')label(w.syncWait)
      else if(!retry&&!queued.current)label(watch&&!sendPosition?w.textSynced:w.inSync)
    }catch(error){
      if(alive.current){
        const reason=error instanceof Error?error.message:''
        if(blocked.current||reason.includes('登录'))pause()
        else if(reason==='missing-projection'||reason==='limit')label(reason==='limit'?w.syncLimit:w.syncMissing)
        else{
          label(w.syncLater)
          delay=Math.min(60000,1500*2**Math.min(failures.current++,6))
          retryAt.current=performance.now()+delay
        }
      }
    }finally{
      active.current=false
      if(alive.current&&!blocked.current){
        if(delay){
          clearTimeout(timer.current)
          timer.current=setTimeout(()=>void run(true),delay)
        }else if(retry||queued.current){
          clearTimeout(timer.current)
          label(w.syncPending)
          timer.current=setTimeout(()=>void run(),200)
        }
      }
    }
  },[name,api,exchange,w,pause,watch,probe])
  useEffect(()=>{
    let live=true
    alive.current=true
    if(bridge)void bridge('state').then((v)=>{
      if(!live||typeof v?.name!=='string')return
      pages.current=v.novelPages===true
      large.current=v.novelLarge===true
      setName(v.name)
      if(v.reauthRequired)pause()
    })
      .catch(()=>{if(live)label(w.syncLater)}).finally(()=>{if(live)check(false)})
    return ()=>{live=false;alive.current=false;clearTimeout(timer.current)}
  },[bridge,w,pause])
  // The separate chat window can be the first to learn that a ticket expired.
  useEffect(()=>{
    if(!bridge||!name||!show||blocked.current)return
    let live=true
    void bridge('state').then(v=>{if(live&&v?.reauthRequired)pause()}).catch(()=>undefined)
    return ()=>{live=false}
  },[bridge,name,show,pause])
  const linked=!!name&&api.mode==='novel'
  useEffect(()=>{
    if(!linked||expired)return
    const sync=()=>void run()
    const focus=()=>{if(performance.now()>=retryAt.current)sync()}
    const pending=()=>{
      if(blocked.current)return
      saved.current=true
      watch?.invalidate()
      label(w.syncPending)
      clearTimeout(timer.current)
      if(active.current)queued.current=true
      else timer.current=setTimeout(sync,Math.max(1300,retryAt.current-performance.now()))
    }
    // A position checkpoint is queued like a save. Flush its debounce on
    // leaving the window, keeping the token if the request cannot finish.
    const leave=()=>{
      if(!localStorage.getItem('magua.author.handoff.v1')||blocked.current||performance.now()<retryAt.current)return
      clearTimeout(timer.current)
      sync()
    }
    window.addEventListener('magua:writing-position',pending)
    window.addEventListener('blur',leave)
    window.addEventListener('pagehide',leave)
    const poll=setInterval(()=>{if(!document.hidden)void run(true)},15000)
    window.addEventListener('online',sync)
    window.addEventListener('focus',focus)
    window.addEventListener('magua:chapter-saved',pending)
    return ()=>{
      clearInterval(poll)
      clearTimeout(timer.current)
      window.removeEventListener('focus',focus)
      window.removeEventListener('online',sync)
      window.removeEventListener('magua:chapter-saved',pending)
      window.removeEventListener('magua:writing-position',pending)
      window.removeEventListener('blur',leave)
      window.removeEventListener('pagehide',leave)
    }
  },[linked,run,w,expired,watch])
  useEffect(()=>{if(linked&&canApply.current)void run()},[page,linked,run])
  return {
    waiting:checking,
    bridge:name===undefined?undefined:bridge,
    epoch,
    status:linked?notice:'',
    button:name!==undefined?<button type="button" className="m-account" onClick={()=>dialog(true)}>
      {name||w.accountLogin}{expired?' · '+w.signAgain:linked&&notice?' · '+notice:''}
    </button>:null,
    popup:show&&bridge?<AccountDialog expired={expired} pause={pause} bridge={bridge} name={name||''} w={w} close={()=>dialog(false)} sync={()=>run(false,true)} status={linked?notice:undefined}/>:null,
  }
}

function AccountDialog({ bridge,name,w,close,sync,status,expired,pause }:{ expired:boolean;pause:()=>void;bridge:Invoke;name:string;w:Words;close:()=>void;sync:()=>Promise<void>;status:string|undefined }){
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
      const result=await bridge(verb,credentials?{ name:name||user.current?.value,password:pass.current?.value }:undefined)
      if(result?.reauthRequired)pause()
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
    {name&&expired ? <form className="m-account-form" onSubmit={e=>{e.preventDefault();void action('login')}}>
      <p>{w.signAgain} · {name}</p>
      <label>{w.passwordLabel}<input type="password" ref={pass} autoComplete="current-password" required minLength={12} maxLength={128}/></label>
      <small>{w.linkedInfo}</small>
      <button type="submit" className="m-solid" disabled={busy}>{w.loginAccount}</button>
      <button type="button" disabled={busy} onClick={()=>void action('logout')}>{w.logoutAccount}</button>
    </form> : name ? <>
      <p>{w.linkedInfo}</p>
      {status!==undefined&&document.documentElement.dataset.platform==='win32'&&<small>{w.positionSync}</small>}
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
