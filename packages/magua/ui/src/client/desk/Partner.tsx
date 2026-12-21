/** One conversation is scoped to a chapter, a branch or one project file. */
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { addLeaveGuard } from '../workspace/leave-guard.ts'
import { Composer, Icon, Tool, useDesk } from './Foundation.tsx'
import { Team, type TeamContext } from './Team.tsx'
import type { ModelSelection } from '@magua/api-novel/types'

type Action = 'ask' | 'draft' | 'revise' | 'editCode' | 'writeMore' | 'adjustCanon'
interface Turn { question: string; answer: string; base:string; change:boolean; append:boolean; replace?:boolean;range?:[number,number] }
interface PartnerProps {
  team?: TeamContext
  initial?: string
  scope?: string
  references?: [string,string][]
  command?(text:string):boolean
  review?(text:string,append:boolean,range?:[number,number]):void
  range?():{value:string;range:[number,number]}|undefined
  label: string
  text: string
  lead?: ReactNode
  tools?: ReactNode
  busy?: boolean
  brief?: boolean
  prompts?: readonly [string,string][]
  excerpt?(): string
  generate?(stage: 'draft'|'revise', question:string, model?: ModelSelection):void
  apply?(s: string):void
}
export function Partner(p: PartnerProps) {
  const {api,w,model,inherited,fail,intent} = useDesk()
  const [action,choose] = useState<Action>('ask')
  const slot=p.scope && 'magua.author.talk.'+p.scope
  const [saved]=useState(()=>{
    if(!slot)return
    try{
      const parsed=JSON.parse(localStorage.getItem(slot)??'null')
      if(typeof parsed?.question==='string'&&Array.isArray(parsed.history))return parsed as {history:Turn[];question:string}
    }catch{ /* A damaged transcript must not block the editor. */ }
  })
  const [question,ask] = useState(p.initial || saved?.question || '')
  const [history,record] = useState<Turn[]>(saved?.history??[])
  useEffect(()=>{
    if(slot)try{
      if(history.length||question)localStorage.setItem(slot,JSON.stringify({history,question}))
      else localStorage.removeItem(slot)
    }catch(e){fail(e)}
  },[slot,history,question])
  const [candidate,edit]=useState<{index:number;value:string}>()
  const [waiting,wait] = useState(false)
  useEffect(()=>waiting?addLeaveGuard(async()=>false):undefined,[waiting])
  const [keys,select]=useState<string[]>([])
  const refs=p.references?.filter(([key])=>keys.includes(key))??[]
  const [include,attach] = useState(false)
  const [clip,set] = useState<{base:string;value:string;range?:[number,number]}>()
  const log = useRef<HTMLDivElement>(null)
  const code = api.mode === 'creative'
  const fan = api.mode === 'fanfic'
  const last = history.at(-1)
  const reset = () => { if(!waiting){record([]);edit(undefined);ask('');select([]);attach(false);choose('ask');set(undefined)} }
  useEffect(() => { if(!slot && intent.action === 'talk') reset() },[intent.id])
  useEffect(() => { if (log.current) log.current.scrollTop = history.length||waiting?log.current.scrollHeight:0 },[history,waiting])
  const busy = !!p.busy || waiting
  const submit = async () => {
    if (busy || !question.trim()) return
    if(p.command?.(question.trim())){choose('ask');ask('');return}
    const selection = model ?? inherited
    if (action === 'draft' || action === 'revise') {
      p.generate?.(action,question,selection)
      return
    }
    const text = code&&refs.length?JSON.stringify({current:{file:p.label,content:p.text},references:Object.fromEntries(refs)}):clip?.value ?? p.text
    if(clip && clip.base !== p.text) {fail(w.newer);return}
    if(text.length>12000) {fail(w.long);return}
    const previous = include && last ? JSON.stringify([last.question,last.answer]) : ''
    if(previous.length>6000) { fail(api.t('studio.long')); return }
    wait(true)
    try {
      const change = action === 'editCode'
      const replace=!!clip?.range||action==='adjustCanon'||question===w.adjustQ||question===w.diaQ
      const answer = await api.studio.consult({kind:code ? (change?'change':'explain') : fan?'fanfic':'novel',
        label:p.label,text,question:code&&refs.length?w.refGuard+'\\n'+question:clip?.range?(question===w.excerptAsk?question:question+'\n'+w.excerptAsk):action==='writeMore'?question+'\n'+w.moreQ:replace?question+'\n'+w.fanComplete:question,previous,...(selection && {modelSelection:selection})})
      if(!answer.trim())throw Error(w.emptyReply)
      edit(undefined)
      record(rows => [...rows,{question,answer,base:p.text,change,replace,...(clip?.range&&{range:clip.range}),append:fan && (action==='writeMore'||question===w.moreQ || question===w.diaQ)}].slice(-24))
      ask('')
      attach(false)
      set(undefined)
    } catch(e) {fail(e)}
    finally {wait(false)}
  }
  const actions: Action[] = code?['ask','editCode']:p.generate?['ask','draft','revise']:fan&&p.review?['ask','writeMore','adjustCanon']:['ask']
  return <section className="m-partner" data-brief={p.brief}>
    <div ref={log} className="m-log">
      {!history.length && !waiting && p.lead}
      {history.map((row,i) => <div key={i} className="m-turn">
        <p>{row.question}</p>
        <div className="m-row"><i className="m-mark"/><b>{w.brand}</b>
          <span className="m-fill"/><Tool icon="files" name={w.copy} run={() => void navigator.clipboard.writeText(row.answer).catch(fail)}/>
        </div>
        {row.change && <small>{w.confirmCode}</small>}
        {row.change?<div className="m-duo m-codeCompare"><article><small>{w.current}</small><p>{row.base}</p></article>
          <article><small>{w.review}</small><p>{row.answer}</p></article></div>:<article className="m-wrap">{row.answer}</article>}
        {p.review && (row.base===p.text
          ? <button className="m-outline" disabled={busy} onClick={()=>p.review?.(row.answer,!row.replace,row.range)}>{row.append||row.replace?w.fanReview:w.chooseFan}</button>
          : <small>{w.newer}</small>)}
        {p.apply && (row.change || row.append) && (row.base === p.text ?<>
          {row.append&&<textarea rows={6} aria-label={w.branchText} value={candidate?.index===i?candidate.value:row.answer}
            onChange={e=>edit({index:i,value:e.target.value})}/>}
          <button className="m-solid" onClick={()=>p.apply?.(candidate?.index===i?candidate.value:row.answer)}
            disabled={busy||(candidate?.index===i&&!candidate.value.trim())}>{row.change?w.fileUse:w.append}</button></>:<small>{w.newer}</small>)}
      </div>)}
      {waiting && <small>{w.thinking}</small>}
    </div>
    {(p.team || p.prompts && (!history.length || fan)) && <div className="m-tags">
      {p.team&&<Team {...p.team} disabled={busy} question={question}/>}
      {(!history.length||fan)&&p.prompts?.map(([label,msg]) =>
      <button key={label} onClick={() => {choose(label===w.adjustCanon?'adjustCanon':'ask');ask(msg);set(undefined)}} disabled={busy}><Icon name="spark" size={14}/>{label}</button>)}</div>}
    {last && <div className="m-row">
      <Tool icon="chat" name={w.include} active={include} label run={() => attach(!include)}/>
      <span className="m-fill"/><Tool icon="plus" name={w.newMsg} run={reset}/>
    </div>}
    {!!p.references?.length&&<details className="m-refPicker">
      <summary>{w.chooseSupport} · {refs.length}</summary>
      <small>{w.refHint}</small>
      {p.references.map(([key])=><label key={key}><input type="checkbox" disabled={busy} checked={keys.includes(key)}
        onChange={e=>select(e.target.checked?[...keys,key]:keys.filter(k=>k!==key))}/>{key}</label>)}
    </details>}
    {clip && <button className="m-clip" onClick={() => set(undefined)}><Icon name="quote"/><span>{clip.value.slice(0,36)}</span><Icon name="x"/></button>}
    <Composer value={question} set={ask} submit={() => void submit()} busy={busy} hint={code?w.codeHint:fan?w.fanHint:w.thinkHint}>
      {actions.length>1 && <select aria-label={w.pick} value={action} disabled={busy} onChange={e => {choose(e.target.value as Action);set(undefined)}}>
        {actions.map(a => <option key={a} value={a}>{w[a]}</option>)}
      </select>}
      {p.tools}
      {fan&&p.review&&p.range&&<Tool name={w.useExcerpt} icon="edit" label disabled={busy} run={()=>{
        const chosen=p.range?.()
        if(!chosen){fail(w.sendBounds);return}
        set({...chosen,base:p.text});choose('ask');ask(w.excerptAsk)
      }}/>}
      {p.excerpt && action==='ask' && <Tool name={w.useSelection} icon="quote" run={() => {
        const value = p.excerpt?.()
        if(value) set({value,base:p.text})
        else fail(w.selectHint)
      }}/>}
      {!p.generate && <span className="m-scope" title={p.label}>{p.label}</span>}
    </Composer>
  </section>
}
