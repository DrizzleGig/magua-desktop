// Limit the staged renderer to one typed channel. No file paths or process arguments cross it.
const {contextBridge,ipcRenderer}=require('electron')
ipcRenderer.on('magua:chunk',(_event,id,text,done)=>contextBridge.executeInMainWorld({
  func:(id,text,done)=>done?window.maguaResult(id,true,text):window.maguaChunk(id,text),args:[id,text,done]}))
contextBridge.exposeInMainWorld('MaguaNative',{
  embedded:process.argv.includes('--desktop-link'),macOS:process.platform==='darwin',windows:process.platform==='win32'&&!process.argv.includes('--phone-ui'),simulated:process.argv.includes('--phone-ui'),isCompanion:()=>true,deviceCredentials:()=>true,
  postMessage:raw=>{
    const request=JSON.parse(raw)
    const respond=(ok,result)=>contextBridge.executeInMainWorld({func:(id,success,data)=>window.maguaResult(id,success,data),args:[request.id,ok,result??null]})
    ipcRenderer.invoke('magua:preview',request).then(v=>{if(request.op!=='modelStream')respond(true,v)},()=>respond(false,
      request.op==='relay'?'未连接到测试服务，请检查连接':request.op.startsWith('model')?'未收到完整回复，请检查网络、密钥和余额':'未完成操作，原稿已保留'))
  }
})
