/**
 * Separate explicit code trials from literal text checks and model sample reads.
 * Neither the conversation nor the project store receives temporary excerpts.
 */
import { useEffect, useRef, useState } from 'react'
import type { TrialCopy } from '../desktop-workspace.ts'
import { runLeaveGuard } from '../workspace/leave-guard.ts'
import { checkLines, type LineReport } from '../studio/sample-rule.ts'
import { Dialog, Icon, Tool, download, useDesk } from './Foundation.tsx'

import { trialWorker } from './toolRuntime.ts'
type Input={chapters:TrialCopy['chapters'];term:string;skip:boolean}

function countMatches(input:Input,match:typeof checkLines):LineReport{
  const examples:string[]=[]
  let hits=0
  for(const part of input.chapters){
    const lines=match(part.text,input.term,input.skip)
    hits+=lines.hits
    for(const line of lines.examples){
      if(examples.length===6)break
      examples.push((part.title?part.title.slice(0,60)+' · ':'')+line)
    }
  }
  return {examples,hits}
}

function matchWorker(){
  const source='self.onmessage = event => self.postMessage(('+countMatches.toString()+')(event.data,('+checkLines.toString()+')))'
  const url=URL.createObjectURL(new Blob([source],{type:'text/javascript'}))
  try{return new Worker(url)}finally{URL.revokeObjectURL(url)}
}

function rulesOf(rules:string|undefined,term:string){
  if(rules===undefined)return {term,skipDialogue:false,expected:''}
  try{
    const data:unknown=JSON.parse(rules)
    if(data&&typeof data==='object'&&'term' in data&&typeof data.term==='string'&&'skipDialogue' in data&&typeof data.skipDialogue==='boolean'){
      return {term:data.term,skipDialogue:data.skipDialogue,
        expected:'expected' in data&&typeof data.expected==='number'&&Number.isSafeInteger(data.expected)&&data.expected>=0?String(data.expected):''}
    }
  }catch(_invalidRule){return null}
  return null
}

/** One project owns the temporary input. Switching projects destroys the worker and all excerpts. */
export function TextLab({samples,checked,rules,receive=false,code,files,skill,project,valid,expand}:{
  samples:Readonly<Record<string,string>>;checked:string;rules:string|undefined;receive?:boolean
  files?:Record<string,string>|undefined;code?:string|undefined;skill?:string|undefined;project?:string;valid?:boolean;expand?:()=>void
}){
  const {w,api,model,inherited}=useDesk()
  const loaded=files?JSON.stringify(files):''
  const [path,pick]=useState('')
  const samplePath=samples[path]!==undefined?path:Object.keys(samples)[0]??''
  const sample=samples[samplePath]??''
  const [reading,read]=useState('')
  const [type,kind]=useState<'trial'|'skill'|''>('')
  const [executed,mark]=useState(false)
  const revision=useRef(0)
  const limit=useRef<ReturnType<typeof setTimeout>|undefined>(undefined)
  const clear=()=>{clearTimeout(limit.current);work.current?.terminate();work.current=undefined}
  const initial=rulesOf(rules,w.token)
  const [real,source]=useState(false)
  const [fileKey,renew]=useState(0)
  const [copy,load]=useState<TrialCopy>()
  const [term,search]=useState(initial?.term??'')
  const [expected,expect]=useState('')
  const [skip,omit]=useState(initial?.skipDialogue??false)
  const [error,warn]=useState('')
  const [running,wait]=useState(false)
  const [result,publish]=useState<LineReport>()
  const work=useRef<Worker|undefined>(undefined)
  const incoming=useRef<Promise<TrialCopy|null>|undefined>(undefined)
  const live=useRef(true)
  useEffect(()=>{
    live.current=true
    let active=true
    if(receive&&api.startInside&&window.dshDesktopWorkspace?.claimTrial){
      incoming.current??=window.dshDesktopWorkspace.claimTrial()
      void incoming.current.then(trial=>{
        if(trial&&active){source(true);load(trial)}
        incoming.current=undefined
      },()=>{if(active)warn(w.ruleError)})
    }
    return ()=>{active=false;live.current=false;clear();revision.current++}
  },[])
  useEffect(()=>{
    publish(undefined);warn('')
    const next=rulesOf(rules,w.token)
    if(next){search(next.term);omit(next.skipDialogue);expect(real?'':next.expected)}
  },[rules,real])
  useEffect(()=>{
    publish(undefined);warn('');read('');kind('');revision.current++
    if(work.current){clear();wait(false)}
  },[real,copy,term,skip,sample,samplePath,code,loaded,skill,project,rules])
  const reset=()=>{load(undefined);publish(undefined);renew(n=>n+1);warn('')}
  const file=async(f:File)=>{
    reset();wait(true)
    try{
      if(!/\.(txt|md|markdown)$/i.test(f.name)||f.size>12*1024*1024)throw Error()
      const text=new TextDecoder('utf-8',{fatal:true}).decode(await f.arrayBuffer())
      if(live.current)load({title:f.name,chapters:[{title:f.name,revision:0,text}]})
    }catch(_invalidText){warn(w.sampleBad)}
    finally{wait(false)}
  }
  const select=async()=>{
    wait(true);warn('')
    try{
      if(!await runLeaveGuard()){warn(w.saveFirst);return}
      if(!await window.dshDesktopWorkspace?.selectTrial?.())warn(w.blocked)
    }catch(_switchFailed){warn(w.blocked)}
    finally{wait(false)}
  }
  const trySkill=async()=>{
    if(!skill||real||!sample||running||!valid)return
    const token=revision.current
    wait(true);read('');warn('');kind('')
    try{
      const selection=model??inherited
      const reply=await api.studio.consult({kind:'explain',label:'SKILL.md · '+samplePath,text:sample,
        question:w.skillQ+'\n'+skill,previous:'',...(selection&&{modelSelection:selection})})
      if(token===revision.current&&live.current)read(reply)
    }catch(e){if(token===revision.current&&live.current)warn(String(e))}
    finally{if(live.current)wait(false)}
  }
  const run=(execute=false)=>{
    if(running||!initial||!term.trim()||(real&&!copy))return
    if(execute&&(!valid||!code))return
    wait(true);warn('');publish(undefined);kind('');mark(execute)
    try{
      const worker=execute?trialWorker():matchWorker()
      work.current=worker
      const settle=(report?:LineReport,error?:string)=>{
        worker.terminate()
        if(work.current!==worker||!live.current)return
        clearTimeout(limit.current);work.current=undefined
        wait(false)
        if(report)publish(report)
        else warn(error||w.ruleError)
      }
      limit.current=setTimeout(()=>settle(undefined,w.vmTimeout),5500)
      worker.onmessage=(e:MessageEvent<LineReport|{error:string}>)=>'error' in e.data?settle(undefined,e.data.error):settle(e.data)
      worker.onmessageerror=worker.onerror=()=>settle()
      const chapters=real&&copy?copy.chapters:[{title:samplePath,revision:0,text:sample}]
      worker.postMessage({chapters,term:term.trim(),skip,...(execute?{files}:{})})
    }catch(_workerFailed){clear();warn(w.ruleError);wait(false)}
  }
  return <div className="m-stack">
    <div className="m-row"><Icon name="test"/><b>{w.labTitle}</b><span className="m-fill"/><small>{checked||w.unrun}</small>
      {expand&&<Tool name={w.hideTest} icon="x" run={expand}/>}</div>
    {!skill&&<div className="m-tabs"><button data-active={!real} disabled={running} onClick={()=>{reset();source(false)}}>{w.sample}</button>
      <button data-active={real} disabled={running} onClick={()=>source(true)}>{w.realBook}</button></div>}
    {real?copy?<section className="m-testing">
      <div className="m-row"><strong className="m-fill">{copy.title}</strong>
        <Tool icon="x" name={w.releaseCopy} disabled={running} run={reset}/></div>
      <small>{w.temporary} · {copy.chapters.length} {w.chapter}</small>
      <details><summary>{w.selectTrial}</summary>{copy.chapters.map((c,i)=><small key={i}>{c.title} {c.revision?' · '+w.revision+' '+c.revision:''}</small>)}</details>
    </section>:<>
      <button className="m-outline" disabled={running} onClick={()=>void select()}><Icon name="lib"/>{w.pickFromShelf}</button>
      <small>{w.switchNotice}</small>
      <input type="file" key={fileKey} aria-label={w.pickBook} disabled={running} accept=".txt,.md,.markdown"
        onChange={e=>{const f=e.target.files?.[0];if(f)void file(f)}}/>
    </>:<>
      <select aria-label={w.projectSample} value={samplePath} onChange={e=>pick(e.target.value)} disabled={running}>
        {Object.keys(samples).map(k=><option key={k}>{k}</option>)}</select>
      <p className="m-excerpt">{sample.slice(0,180)}</p>
      {skill && <button className="m-solid" disabled={!sample||running||!valid} onClick={()=>kind('skill')}>{w.skillRun}</button>}
      {reading&&<article className="m-wrap">{reading}</article>}
    </>}
    {(skill||code)&&!valid&&<small>{w.vmSave}</small>}
    {!skill&& (initial?<><input maxLength={256} aria-label={w.term} placeholder={w.term} value={term} disabled={running} onChange={e=>search(e.target.value)}/>
      <label><input type="checkbox" checked={skip} disabled={running} onChange={e=>omit(e.target.checked)}/> {w.exclude}</label>
      <input placeholder={w.expect} type="number" min={0} value={expected} onChange={e=>expect(e.target.value)}/>
      {code&&<button className="m-solid" disabled={!term.trim()||running||!valid||(real?!copy:!sample)} onClick={()=>kind('trial')}><Icon name="play"/>{running?w.wait:w.VM}</button>}
      <button className="m-outline" disabled={!term.trim()||running||(real?!copy:!sample)} onClick={()=>run()}><Icon name="play"/>{running?w.wait:w.testStart}</button>
    </>:<small className="m-error">{w.ruleInvalid}</small>)}
    {type&&<Dialog title={type==='trial'?w.VM:w.skillRun} close={()=>kind('')}>
      <b>{project} · {real?copy?.title:samplePath}</b>
      {type==='trial'?<>
        <small>{w.vmInfo}</small><small>{w.vmContract}</small>{Object.entries(files??{}).map(([path,body])=><details key={path}><summary>{path}</summary><pre className="m-code">{body}</pre></details>)}
        <button className="m-solid" onClick={()=>run(true)}>{w.vmTrial}</button>
      </>:<><p>{w.skillNotice}</p><small>{(model??inherited)?.model??w.autoModel}</small><pre className="m-code">{skill}</pre>
        <button className="m-solid" onClick={()=>void trySkill()}>{w.skillRun}</button></>}
    </Dialog>}
    {error&&<small role="alert" className="m-error">{error}</small>}
    {result&&<div className="m-stack m-results"><small>{executed?w.vmDone:w.test} · {real?copy?.title:samplePath}</small><b>{w.matches} · {result.hits} {expected===''?'':result.hits===Number(expected)?w.passed:w.failed}</b>
      {result.examples.map((line,i)=><small key={i}>{line}</small>)}
      <button onClick={()=>download('trial-report.json',JSON.stringify({
        project,engine:executed?'QuickJS':'literal',hits:result.hits,expected:expected===''?null:Number(expected),skipDialogue:skip,
        input:real?copy?.chapters.map(c=>({title:c.title,revision:c.revision})):samplePath
      },null,2))}><Icon name="sheet"/>{w.trialExport}</button>
      <small>{w.trialPrivate}</small></div>}
    <small>{skill?w.skillMechanism:code?w.isolatedTest:w.test}</small>
  </div>
}
