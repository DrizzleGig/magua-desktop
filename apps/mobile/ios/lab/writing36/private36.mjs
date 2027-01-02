// Bundled only into the isolated WKContentWorld of the review export.
import Book from '../../../web/book.js'
import {bindPageEditor} from '../../../../companion/account/page-editor.mjs'
import {createWritingSession} from '../../../../companion/account/writing-session.mjs'
import {bindWritingPort} from './writing-port.mjs'

const bridge=window.webkit.messageHandlers.magua31
// Only the native smoke driver can enable this private-world fixture.
// Reject the first chat publication after its local journal is durable.
let receipt
window.startReceiptCheck=()=>{
  if(receipt)throw Error('already active')
  receipt={staged:false,interrupted:false}
  return 'armed'
}
window.finishReceiptCheck=()=>receipt?.interrupted?'interrupted':'missing'
let port,retired=false
const denied={ok:false,code:'ACCOUNT_CHANGED'}
window.maguaLocalPages=window.maguaLocalPieces=1
async function exchange(op,args){
  try{
    if(receipt?.staged&&!receipt.interrupted&&op==='save'&&args.mode==='roleplay'){
      receipt.interrupted=true
      return await bridge.postMessage({op,...args,testLoss:'chat-before-write'})
    }
    const value=await bridge.postMessage({op,...args})
    if(receipt&&op==='proofWrite'&&args.mode==='roleplay'&&value==='ok')receipt.staged=true
    return value
  }
  catch(error){
    // WKScriptMessageHandlerWithReply can reject with an untyped error.
    // A missing commit receipt leaves the outcome unknown until review.
    if((op==='save'||op==='pageCommit')&&!error?.code){
      throw Object.assign(Error('本机保存尚未确认'),{code:'STORAGE'})
    }
    throw error
  }
}
function connect(){
  if(!port)port=bindPageEditor({Book,endpoint:'magua-lab/account/v1',
    send:exchange
  }).then(editor=>bindWritingPort(createWritingSession(editor))).catch(error=>{port=undefined;throw error})
  return port
}
window.writing36=async request=>{
  if(retired)return denied
  const view=await connect()
  if(retired)return denied
  const result=await view.dispatch(request)
  return retired?denied:result
}
// Native foreground/background notifications share a single session with the page.
window.iphone31=async (op,input)=>{
  if(op!=='lifecycle'||typeof input?.active!=='boolean')return denied
  return window.writing36(['lifecycle',input.active])
}
window.addEventListener('pagehide',event=>{
  if(event.persisted)return
  retired=true
  void port?.then(view=>view.detach()).catch(()=>{})
},{capture:true})
