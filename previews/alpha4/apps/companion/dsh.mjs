// Adapter for DSH Windows CUA rc.4. Only a locally launched draft form can be addressed.
import {spawn} from 'node:child_process'
import {createHash, randomUUID} from 'node:crypto'
import {readFileSync} from 'node:fs'
import {connect} from 'node:net'
import {createInterface} from 'node:readline'
import {once} from 'node:events'

const runtimeKey='b61f7be46b1a2ac272885975b08742a4c59e5ede58a5b031d0e3c192f98bb991'
const policy={quietForMs:500,maxWaitMs:3000,events:'all'}
const config={maxRequestBytes:512000,maxResponseBytes:4194304,axTimeoutMs:4500,textEventIntervalMs:10,
  screenshotTimeoutMs:4000,timeoutMs:8000,graceMs:1800,pollIntervalMs:50,maxClickHoldMs:500,
  recentActivityWindowMs:'off',inputGap:{show:'off',activate:policy,useSystemInput:policy}}
function launch(file,args){
  const child=spawn(file,args,{windowsHide:true,stdio:['pipe','pipe','ignore']})
  child.stdin.on('error',()=>{})
  child.on('error',()=>{})
  return child
}
function read(stream,signal){
  const iter=createInterface({input:stream,crlfDelay:Infinity})[Symbol.asyncIterator]()
  return async()=>{
    signal.throwIfAborted()
    const reply=await iter.next()
    if(reply.done)throw Error('窗口或辅助程序已退出')
    return reply.value
  }
}
/** Enter one approved text into a fresh, isolated edit control, then read it back. */
export async function fillDraft({helper,box,text,signal,checkpoint=async()=>{}}){
  if(!text.trim()||text.length>12000||text.includes('\0'))throw Error('请使用 1 至 12000 字的草稿')
  if(createHash('sha256').update(readFileSync(helper)).digest('hex')!==runtimeKey)throw Error('辅助程序版本不符')
  const stop=AbortSignal.any([signal,AbortSignal.timeout(35000)])
  stop.throwIfAborted()
  const nonce=randomUUID(), launcherId=randomUUID().replaceAll('-','')
  const form=launch(box,[nonce])
  let lease,pipe
  const dispose=()=>{pipe?.destroy();lease?.stdin.end();form.kill()}
  stop.addEventListener('abort',dispose,{once:true})
  try{
    const output=read(form.stdout,stop)
    if(await output()!=='ready')throw Error('没有打开草稿窗口')
    lease=launch(helper,['--serve','--instance-id',launcherId,'--runtime-key',runtimeKey,'--connect-timeout-ms','10000','--grace-ms','1800'])
    const ready=JSON.parse(await read(lease.stdout,stop)())
    if(ready.launcherId!==launcherId||ready.runtimeKey!==runtimeKey||!ready.endpoint.startsWith('\\\\.\\pipe\\dsh-cua-'))throw Error('连接身份不符')
    pipe=connect(ready.endpoint)
    pipe.on('error',()=>{})
    await once(pipe,'connect',{signal:stop})
    const next=read(pipe,stop)
    async function request(body){
      stop.throwIfAborted()
      pipe.write(JSON.stringify(body)+'\n')
      return JSON.parse(await next())
    }
    const hello=await request({type:'hello',protocol:1,runtimeKey,config})
    if(hello.instanceId!==ready.instanceId||hello.runtimeKey!==runtimeKey)throw Error('辅助程序未就绪')
    async function op(method,params){
      const id=randomUUID(), answer=await request({id,method,params})
      if(answer.id!==id||answer.error)throw Error(answer.error?.code||'操作未完成')
      return answer.result
    }
    const app=await op('getApp',{selector:box})
    const {appHandle}=app
    const windows=await op('listWindows',{appHandle})
    const target=windows.filter(w=>w.title==='Magua Draft '+nonce)
    if(target.length!==1)throw Error('找不到本次草稿窗口')
    const windowId=target[0].windowId
    const get=()=>op('getState',{appHandle,windowId,maxDepth:6,maxElements:80})
    const emptyControl=state=>{
      const edits=[...state.tree.matchAll(/^  - \[([^\]]+)\] Edit (.*)$/gm)]
      if(!state.tree.split('\n')[0].includes('Window "Magua Draft '+nonce+'"')||
        edits.length!==1||!edits[0][2].includes('valueWritable=true')||
        !edits[0][2].includes(' = "" '))throw Error('未找到唯一的空白草稿框')
      return edits[0][1]
    }
    const elementId=emptyControl(await get())
    await checkpoint()
    stop.throwIfAborted()
    const latest=await op('listWindows',{appHandle})
    if(!latest.some(w=>w.windowId===windowId && w.title==='Magua Draft '+nonce))throw Error('目标窗口已改变')
    const confirmed=await get()
    if(emptyControl(confirmed)!==elementId)throw Error('草稿框已改变，请重新确认')
    stop.throwIfAborted()
    await op('setValue',{appHandle,windowId,snapshotId:confirmed.snapshotId,elementId,value:text})
    const receipt=Buffer.from(await output(),'base64').toString('utf8')
    const final=await get()
    if(!final.tree.includes('['+elementId+'] Edit ')||receipt!==text)throw Error('回读不一致')
    stop.throwIfAborted()
    return receipt
  } finally {
    stop.removeEventListener('abort',dispose)
    dispose()
  }
}
