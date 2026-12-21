/**
 * The only executable code in this Worker is this bundle. Edited source is
 * passed as data into a fresh, disposable QuickJS VM with an in-memory-only module loader and no host bridge.
 */
import { EvalFlags, QuickJS } from 'quickjs-wasi'
import wasm from 'quickjs-wasi/quickjs.wasm'

interface Trial {
  files:Record<string,string>
  chapters:{text:string; title:string; revision:number}[]
  term:string
  skip:boolean
}

self.onmessage=async({data}:{data:Trial})=>{
  const until=performance.now()+3500
  const stop=()=>performance.now()>until
  let vm:QuickJS|undefined
  try{
    const files=data.files
    if(!files?.['index.js']?.trim()||Object.keys(files).length>32||Object.values(files).reduce((n,v)=>n+v.length,0)>1000000 || !data.chapters.length || data.chapters.length>2000
      || data.chapters.reduce((n,c)=>n+c.text.length,0)>12582912 || data.term.length>256)throw Error('input limit')
    const loaded=new Set<string>()
    const moduleLoader={
      normalize(base:string,from:string){
        if(!from.startsWith('./')&&!from.startsWith('../'))throw Error('Only relative project modules · '+from)
        const path=base.split('/').slice(0,-1)
        for(const part of from.split('/')){
          if(part==='.')continue
          if(part==='..'){if(!path.length)throw Error('Outside project');path.pop()}
          else if(!/^[A-Za-z0-9_-][A-Za-z0-9_.-]*$/.test(part))throw Error('Invalid module path')
          else path.push(part)
        }
        const id=path.join('/')
        if(!Object.hasOwn(files,id)||/^(?:samples\/|tests?\/|tests?\.json$)/i.test(id))throw Error('Missing project module · '+id)
        return id
      },
      load(id:string){
        if(!Object.hasOwn(files,id))throw Error('Unknown module')
        const source=files[id]!
        loaded.add(id)
        if(id.endsWith('.js'))return source
        if(id.endsWith('.json'))return 'export default JSON.parse('+JSON.stringify(source)+')'
        if(/\.(md|txt)$/.test(id))return 'export default '+JSON.stringify(source)
        throw Error('Unsupported module type')
      },
    }
    vm=await QuickJS.create({wasm,moduleLoader,memoryLimit:32*1024*1024,maxStackSize:256*1024,
      interruptHandler:stop,wasi:()=>({fd_write:()=>8})})
    const check=vm.evalCode("['require','process','fetch','postMessage','WebSocket','Deno','document','XMLHttpRequest'].every(k => !(k in globalThis))")
    if(check.toString()!=='true')throw Error('VM preflight')
    check.dispose()
    const init=vm.evalCode([
      "import * as entry from './index.js'",
      "if(typeof entry.run==='function')globalThis.__invoke=(text,term,chapter,skipDialogue)=>entry.run({text,term,chapter,skipDialogue})",
      "else if(typeof entry.locate==='function')globalThis.__invoke=entry.locate",
      "else throw Error('index.js must export run or locate')",
    ].join('\n'),'__entry__.mjs',EvalFlags.TYPE_MODULE)
    vm.executePendingJobs()
    const ready=await vm.resolvePromise(init)
    init.dispose()
    if('error' in ready){
      const message=ready.error.toString()
      ready.error.dispose()
      throw Error(message)
    }
    ready.value.dispose()
    const examples:string[]=[]
    let hits=0
    for(const chapter of data.chapters){
      if(stop())throw Error('timeout')
      const text=chapter.text.replace(/\r\n?/g,'\n')
      const args=[text,data.term,chapter.title,data.skip]
      const call='globalThis.__invoke('+args.map(value=>JSON.stringify(value)).join(',')+')'
      const result=vm.evalCode('JSON.stringify((rows=>{if(!Array.isArray(rows)||rows.length>100000)throw Error("locate() → Array");return rows.map(r=>[r.number,r.chapter===undefined?null:String(r.chapter).slice(0,72),String(r.note??"").slice(0,240)])})('+call+'))','trial.js')
      const json=result.toString()
      result.dispose()
      if(json.length>4000000)throw Error('output limit')
      const rows:unknown=JSON.parse(json)
      if(!Array.isArray(rows)||rows.length>100000)throw Error('invalid rows')
      const lines=text.split('\n')
      const seen=new Set<number>()
      for(const item of rows){
        if(!Array.isArray(item)||typeof item[2]!=='string'||item[2].length>240||!Number.isSafeInteger(item[0])||item[0]<1||item[0]>lines.length
          ||(item[1]!==null&&item[1]!==chapter.title.slice(0,72)))throw Error('invalid line or chapter')
        const n:number=item[0]
        const line=lines[n-1]!.trim()
        if(seen.has(n) || (data.skip && /^(?:“.*”|「.*」|".*")$/.test(line)))continue
        seen.add(n)
        hits++
        if(examples.length>=10)continue
        const offset=Math.max(0,line.indexOf(data.term)-32)
        const prefix=[item[1], chapter.revision?'r'+chapter.revision:'',n].filter(Boolean).join(' · ')
        examples.push(prefix+' · '+(offset?'…':'')+line.slice(offset,offset+108)+(item[2]?' · '+item[2]:''))
      }
    }
    self.postMessage({hits,examples,loaded:[...loaded]})
  }catch(e){
    self.postMessage({error:(e instanceof Error?e.message:String(e)).slice(0,220)})
  }finally{vm?.dispose()}
}
