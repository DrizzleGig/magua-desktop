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
// The smoke driver can withhold an acknowledgement after a real offline
// edit. Only a read of the next durable generation may settle that edit.
let local
window.startEditCheck=mode=>{
  if(local||!['novel','roleplay'].includes(mode))throw Error('invalid edit probe')
  local={mode,op:mode==='novel'?'pageCommit':'save',base:null,read:false,repeated:false}
  return 'armed'
}
window.finishEditCheck=()=>local?.read&&!local.repeated?'observed':'missing'
async function exchange(op,args){
  if(receipt?.staged&&!receipt.interrupted&&op==='save'&&args.mode==='roleplay'){
    receipt.interrupted=true
    return bridge.postMessage({op,...args,testLoss:'chat-before-write'})
  }
  if(local&&args.mode===local.mode&&op===local.op){
    if(local.base===null){
      local.base=Number(args.base)
      return bridge.postMessage({op,...args,testLoss:'after-edit'})
    }
    if(!local.read||Number(args.base)===local.base)local.repeated=true
  }
  // Preserve an opaque WebKit rejection. The editor can verify its exact
  // snapshot, while the sync host separately guards uncertain publication.
  const value=await bridge.postMessage({op,...args})
  if(local&&local.base!==null&&args.mode===local.mode&&op==='load'&&value&&
     JSON.parse(value).generation===local.base+1)local.read=true
  if(receipt&&op==='proofWrite'&&args.mode==='roleplay'&&value==='ok')receipt.staged=true
  return value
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
