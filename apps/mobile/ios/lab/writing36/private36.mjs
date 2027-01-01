// Bundled only into the isolated WKContentWorld of the review export.
import Book from '../../../web/book.js'
import {bindPageEditor} from '../../../../companion/account/page-editor.mjs'
import {createWritingSession} from '../../../../companion/account/writing-session.mjs'
import {bindWritingPort} from './writing-port.mjs'

const bridge=window.webkit.messageHandlers.magua31
let port,retired=false
const denied={ok:false,code:'ACCOUNT_CHANGED'}
window.maguaLocalPages=window.maguaLocalPieces=1
function connect(){
  if(!port)port=bindPageEditor({Book,endpoint:'magua-lab/account/v1',
    send:(op,args)=>bridge.postMessage({op,...args})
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
