'use strict';(function(){
window.maguaPlatform='2.0 · 本机测试版'
function portrait(){
 return new Promise((resolve,reject)=>{
   const file=document.createElement('input')
   file.type='file';file.accept='image/jpeg,image/png'
   file.oncancel=()=>resolve(null)
   file.onchange=async()=>{
     try{
       const input=file.files[0]
       if(!input)return resolve(null)
       if(!['image/jpeg','image/png'].includes(input.type)||input.size>8388608)throw Error('请选 8 MB 内的 JPG 或 PNG')
       const image=await createImageBitmap(input)
       const canvas=document.createElement('canvas')
       canvas.width=canvas.height=160
       const side=Math.min(image.width,image.height)
       canvas.getContext('2d').drawImage(image,(image.width-side)/2,(image.height-side)/2,side,side,0,0,160,160)
       image.close()
       resolve(canvas.toDataURL('image/jpeg',0.85))
     }catch(e){reject(e)}
   }
   file.click()
 })
}

window.MaguaNative={
 isCompanion:()=>true,
 apple:true,
 deviceCredentials:()=>window.maguaVault===true,
 phoneTools:()=>window.maguaHandset===true,
 writingStyle:()=>window.maguaWritingStyle||'medium:normal',
 postMessage(json){
   const {id,op}=JSON.parse(json)
   if(op==='portrait'){
     portrait().then(v=>window.maguaResult(id,true,v),()=>window.maguaResult(id,false,'请重新选择头像'))
     return
   }
   window.webkit.messageHandlers.magua.postMessage(json)
 }
}
})()
