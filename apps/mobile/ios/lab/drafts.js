// Simulator-only, using the real guest shelf and a separate temporary simulator.
let trace='start'
try{
 const pause=ms=>new Promise(r=>setTimeout(r,ms))
 const wait=async f=>{for(let i=0;i<220;i++){const v=await f();if(v)return v;await pause(65)}throw Error()}
 let token=960000
 const storage=(op,text='')=>new Promise((resolve,reject)=>{
   const parent=window.maguaResult,id=++token
   window.maguaResult=(n,ok,value)=>{
     if(n!==id)return parent(n,ok,value)
     window.maguaResult=parent
     if(ok)resolve(value);else reject(Error())
   }
   window.webkit.messageHandlers.magua.postMessage(JSON.stringify({op,mode:'roleplay',id,text,base:0}))
 })
 const read=async()=>JSON.parse(await storage('load'))
 const after=await read()
 const A='甲的草稿',B='乙的旧草稿'
 if(!after){
   trace='seed-drafts'
   const progress={chapter:1,max:1,limit:1,rate:0,day:Math.floor(Date.now()/86400000)}
   const room=(id,name,changed)=>({name,members:[id],changed,bg:'mist',time:'',messages:[[id,name+'来信','m-'+id]],evidence:{}})
   const state={mode:'roleplay',format:1,records:[],generation:1,friends:{
     people:{a:{name:'裴舟',book:'合成测试',...progress,sourceId:'s1'},b:{name:'阿宁',book:'合成测试',...progress,sourceId:'s2'}},
     rooms:{a:room('a','裴舟',400),b:room('b','阿宁',100)},drafts:{a:A,b:B},pics:{},sources:{s1:['第一章'],s2:['第二章']}
   },chatDevice:{a:{cursor:2,read:'m-a',quotes:{}},b:{cursor:1,read:'m-b',quotes:{}}}}
   await storage('save',JSON.stringify(state))
 }
 trace='enter'
 const selector=after?'[data-do="phone:lastChat"]':'[data-do="enter"][data-index="2"]'
 ;(await wait(()=>document.querySelector(selector))).click()
 const root=await wait(()=>Array.from(document.body.children).find(x=>x.shadowRoot)?.shadowRoot)
 const field=()=>root.querySelector('#draft')
 const tap=async name=>{(await wait(()=>root.querySelector('[data-act="'+name+'"]'))).click();await pause(200)}
 if(!after){
   trace='friend-a'
   await tap('open:a')
   await wait(()=>field()?.value===A)
   await tap('back')
   trace='friend-b'
   await tap('open:b')
   await wait(()=>field()?.value===B)
   field().focus()
   field().setSelectionRange(4,4)
   field().dispatchEvent(new Event('select',{bubbles:true,composed:true}))
   document.dispatchEvent(new Event('selectionchange'))
   trace='selection'
   await wait(async()=>{const db=await read();return db.chatDevice?.b?.resumeHere&&db.chatDevice.b.cursor===4&&db.friends.drafts?.a===A})
   return 'saved'
 }
 trace='restore'
 await wait(()=>field()?.value===B&&field().selectionStart===4&&root.querySelector('#messages')?.textContent.includes('阿宁来信'))
 const edit=field()
 edit.focus()
 edit.setSelectionRange(4,4)
 edit.dispatchEvent(new CompositionEvent('compositionstart',{bubbles:true,composed:true}))
 edit.setRangeText('新',4,4,'end')
 edit.dispatchEvent(new CompositionEvent('compositionend',{bubbles:true,composed:true,data:''}))
 trace='first-input'
 await wait(async()=>{const db=await read();return db.friends.drafts.b==='乙的旧草新稿'&&db.chatDevice.b.cursor===5&&db.friends.drafts.a===A&&db.chatDevice.a.cursor===2})
 return 'reopened'
}catch{return 'draft-'+trace}
