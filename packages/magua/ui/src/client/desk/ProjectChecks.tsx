/** Author-controlled test, revision, and transfer flows for the creative space. */
import {useEffect,useRef,useState} from 'react'
import type {CreativeProjectInput as Project} from '@magua/api-novel/types'
import type {TrialTool} from '@magua/workspace-core/tool-transfer'
import {Dialog,Icon,download,useDesk,modes,type Mode} from './Foundation.tsx'
import {ModelPicker} from './ModelPicker.tsx'
import {sameProject} from './projectComparison.ts'
import {artifact, fingerprint, reportKey, runPlugin, sendTo, skillPlan, stamp, testCases, tested, type Receipt} from './toolRuntime.ts'
import {addLeaveGuard} from '../workspace/leave-guard.ts'

export function RuntimeList({tool}:{tool:TrialTool}){
  const {w}=useDesk()
  return <section className="m-package">
    <div className="m-row"><Icon name={tool.kind==='plugin'?'code':'spark'}/><b className="m-fill">{tool.name}</b>
      <small>{w[tool.kind]} · {tool.version}</small></div>
    <p>{tool.description}</p>
    <small>{tool.kind==='plugin'?w.trialMechanism:w.skillMechanism}</small>
    <details><summary>{w.runtimeList} · {Object.keys(tool.files).length}</summary>
      {Object.entries(tool.files).map(([path,text])=><details key={path}><summary>{path}</summary>
        <pre className="m-code">{text}</pre></details>)}</details>
  </section>
}

type Check={path:string;ok:boolean;actual:string;loaded:string[];output:string}
export function ProjectChecks({p,close,offer,onPass}:{p:Project;close():void;offer:boolean;onPass():void}){
  const {w,api,model,inherited}=useDesk()
  const selection=model??inherited
  const [error,report]=useState('')
  const [tool,set]=useState<TrialTool>()
  const [cases,list]=useState<ReturnType<typeof testCases>>([])
  const [plan,instructions]=useState<ReturnType<typeof skillPlan>>()
  const [passed,approve]=useState<Receipt>()
  const [results,save]=useState<Check[]>([])
  const [running,wait]=useState(false)
  const [target,choose]=useState<Mode>('novel')
  const [picking,pick]=useState(false)
  const [sending,send]=useState(false)
  const [stage,proceed]=useState(offer)
  const active=useRef<AbortController|undefined>(undefined)
  const saved=async()=>{
    const disk=await api.project.readCreativeProject!(p.manifest.name)
    if(!sameProject(disk,p))throw Error(w.reloadProject)
  }
  useEffect(()=>{
    let live=true
    void (async()=>{
      const input=artifact(p)
      const suite=testCases(p,input)
      const expanded=input.kind==='skill'?skillPlan(input):undefined
      await saved()
      const prior=await tested(p)
      if(live){set(input);list(suite);instructions(expanded);approve(prior);if(!prior)proceed(false)}
    })().catch(e=>{if(live)report(String(e))})
    return ()=>{live=false;active.current?.abort()}
  },[p])
  useEffect(()=>addLeaveGuard(async()=>!running),[running])
  const run=async()=>{
    if(!tool||running)return
    const controller=new AbortController()
    const signal=controller.signal
    active.current=controller
    wait(true);report('');approve(undefined);save([])
    const rows:Check[]=[]
    try{
      await saved()
      localStorage.removeItem(reportKey+tool.name)
      for(const row of cases){
        signal.throwIfAborted()
        if(plan){
          const output=await api.studio.consult({kind:'explain',label:'SKILL.md · '+row.path,text:row.sample,
            question:w.skillQ+'\n'+plan.instructions,previous:'',...(selection&&{modelSelection:selection})})
          signal.throwIfAborted()
          rows.push({path:row.path,ok:!!output.trim()&&row.contains.every(term=>output.includes(term)),
            actual:row.contains.length?row.contains.join(' · '):w.sampleOnly,output,loaded:plan.loaded})
        }else{
          const r=await runPlugin(tool,[{title:row.path,text:row.sample,revision:0}],signal,w)
          rows.push({path:row.path,ok:row.hits===undefined||row.hits===r.hits,actual:w.matches+' '+r.hits+' / '+(row.hits??w.sampleOnly),
            output:r.examples.join('\n'),loaded:r.loaded})
        }
        save([...rows])
      }
      if(rows.some(r=>!r.ok))throw Error(w.badTest)
      await saved()
      const receipt={digest:await fingerprint(tool),stamp:await stamp(p),at:new Date().toISOString(),count:rows.length}
      signal.throwIfAborted()
      localStorage.setItem(reportKey+tool.name,JSON.stringify(receipt))
      approve(receipt);onPass()
    }catch(e){report(signal.aborted?w.cancel:String(e))}
    finally{wait(false);active.current=undefined}
  }
  const submit=async()=>{
    if(!tool||!passed||sending)return
    send(true);report('')
    try{
      await saved()
      if((await tested(p))?.digest!==passed.digest)throw Error(w.badOffer)
      await sendTo(target,{type:'offer',tool,digest:passed.digest},w)
    }catch(e){report(String(e));send(false)}
  }
  return <Dialog title={stage?w.trialTo:w.suite} wide close={()=>{if(!running&&!sending)close()}}>
    {tool&&<RuntimeList tool={tool}/>}
    {tool&&stage&&passed?<><p>{w.offerScope}</p>
      <label className="m-row">{w.targetSpace}
        <select className="m-fill" value={target} disabled={sending} onChange={e=>choose(e.target.value as Mode)}>
          {modes.filter(m=>m!=='creative').map(m=><option key={m} value={m}>{w[m]}</option>)}</select></label>
      <small>{w.measured} · {passed.count} · {new Date(passed.at).toLocaleString()} · {passed.digest.slice(0,12)}</small>
      <button className="m-solid" disabled={sending} onClick={()=>void submit()}>{sending?w.wait:w.handoff}</button>
    </>:tool&&<>
      <details><summary>{w.testDetails} · {cases.length}</summary>
        {cases.map(row=><details key={row.path}><summary>{row.path}　{row.hits??(row.contains.join(' · ')||w.sampleOnly)}</summary>
          <pre className="m-code">{row.sample}</pre></details>)}
      </details>
      {plan&&<><details><summary>{w.assemble} · {plan.loaded.join(' / ')}</summary><pre className="m-code">{plan.instructions}</pre></details>
        <button className="m-outline" onClick={()=>pick(!picking)} disabled={running}>{w.model} · {selection?.model??w.autoModel}</button>
        {picking&&<ModelPicker compact close={()=>pick(false)}/>}
        <small>{w.suiteSkill}</small></>}
      {results.map(row=><section className="m-package" key={row.path}>
        <div className="m-row"><b className="m-fill">{row.path}</b><strong className={row.ok?'':'m-error'}>{row.ok?w.passed:w.failed}</strong></div>
        <small>{row.actual}　·　{w.loadedFiles}　{row.loaded.join(' / ')}</small>
        <p className="m-wrap">{row.output}</p></section>)}
      {passed?<small>{w.measured} · {passed.count} · {new Date(passed.at).toLocaleString()} · {passed.digest.slice(0,12)}</small>:<small>{w.testFirstHint}</small>}
      <div className="m-tags">
        {running?<button onClick={()=>active.current?.abort()}>{w.stopBatch}</button>:
          <button onClick={()=>void run()}><Icon name="play"/>{w.suiteGo} · {cases.length}</button>}
        {!!results.length&&<button disabled={running} onClick={()=>download(tool.name+'-checks.json',JSON.stringify({
          tool:tool.name,version:tool.version,receipt:passed,results:results.map(({path,ok,loaded})=>({path,ok,loaded}))
        },null,2))}>{w.exportSuite}</button>}
        {passed&&<button onClick={()=>proceed(true)}><Icon name="box"/>{w.trialTo}</button>}
      </div>
    </>}
    {error&&<p className="m-error" role="alert">{error}</p>}
  </Dialog>
}
