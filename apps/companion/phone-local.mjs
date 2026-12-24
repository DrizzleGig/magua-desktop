/** The Android journal is private to a device and an account. No book, selected text, model key or reply. */
export function phoneLocal(call, owner, onFault) {
  const stores = new Map()
  function current(){
    const vault=owner()
    if(stores.has(vault))return stores.get(vault)
    const durable=window.MaguaNative?.phoneJournal?.()===true
    const state={drafts:{},todos:[],plan:null}
    const store={state,version:0,written:0}
    const loaded=async()=>{
      if(!durable)return
      const raw=await call('load',{mode:'pocket',vault})
      if(!raw)return
      const data=JSON.parse(raw)
      if(data?.mode!=='pocket'||!Number.isSafeInteger(data.generation)||data.generation<1||
         !Array.isArray(data.todos)||data.todos.some(t=>typeof t?.text!=='string'||typeof t.done!=='boolean')||
         !data.drafts||typeof data.drafts!=='object'||Array.isArray(data.drafts)||
         Object.values(data.drafts).some(value=>typeof value!=='string'||value.length>6000))throw Error('本机草稿损坏')
      store.generation=data.generation
      state.todos=data.todos
      state.plan=data.plan
      state.drafts={...data.drafts,...state.drafts}
    }
    store.generation=0
    store.ready=loaded().catch(()=>{
      store.blocked=true
      if(owner()===vault)onFault('本机草稿无法读取，保留了原文件。请先复制新输入')
    })
    async function write(){
      await store.ready
      if(store.blocked)throw Error('暂时无法保存草稿，请先复制保留')
      while(store.written!==store.version){
        const tick=store.version, base=store.generation
        const text=JSON.stringify({mode:'pocket',generation:base+1,...state})
        if(durable)await call('save',{mode:'pocket',vault,base,text})
        store.generation++
        store.written=tick
      }
    }
    store.flush=()=>{
      if(!store.active)store.active=write().finally(()=>{store.active=null})
      return store.active.then(()=>store.written!==store.version?store.flush():undefined)
    }
    store.change=()=>{store.version++;return store.flush()}
    stores.set(vault,store)
    return store
  }
  return {
    current,
    draft(id){return current().state.drafts[id]||''},
    setDraft(id,value){
      const store=current(),vault=owner()
      if(!value)delete store.state.drafts[id]
      else store.state.drafts[id]=value
      store.change().catch(()=>{
        if(owner()===vault)onFault('草稿尚未保存，请保留输入并重试')
      })
    }
  }
}

/** A resumed step is always a preview, even when the previous Android activity returned. */
export function recoveredPlan(plan){
  if(!Array.isArray(plan?.steps)||plan.steps.length<2||plan.steps.length>4||
     !Number.isInteger(plan.step)||plan.step<0||plan.step>=plan.steps.length||
     !['review','uncertain','returned','skipped'].includes(plan.phase))throw Error('无法恢复，请重新安排操作')
  const steps=plan.steps.map(item=>{
    const task=item?.task
    if(!['open','search','timer','calendar','web','map'].includes(task))throw Error('只恢复不含分享内容的操作')
    const out={task}
    for(const key of ['app','query','title']){
      if(item[key]===undefined)continue
      if(typeof item[key]!=='string'||item[key].length>(key==='app'?40:80))throw Error('请重新检查操作字段')
      out[key]=item[key]
    }
    if(['open','search'].includes(task)&&!out.app||['search','web','map'].includes(task)&&!out.query)throw Error('请补充应用或关键词')
    if(task==='map')out.route=item.route===true
    if(task==='calendar'){
      out.date=new Date(item.date)
      if(!out.title||!Number.isFinite(out.date.getTime()))throw Error('请重新检查日程')
    }
    if(task==='timer'||task==='calendar'&&item.minutes!==undefined){
      if(!Number.isInteger(item.minutes)||item.minutes<1||item.minutes>180)throw Error('请检查时长')
      out.minutes=item.minutes
    }
    return out
  })
  return {steps,step:plan.step,phase:plan.phase}
}
