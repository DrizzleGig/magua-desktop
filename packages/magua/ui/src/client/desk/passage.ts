/** Local scene notebooks are partition-local. Only an explicit decision can edit a chapter. */
import { repetitiveTakes } from '@magua/novel-core'
import type { Chapter, SceneReport } from '@magua/novel-core/types'
import type { Words } from './words.ts'

export type PickIndex = 0 | 1
export type Pair = [string,string]
export type Reader = 'he'|'zhou'
export interface SceneRecord extends SceneReport {
  question: string
  candidate: string
  preferences: string[]
  createdAt: string
  insert: boolean
}
export interface Passage {
  reports?: SceneRecord[]
  reviewed?: string | undefined
  book: string
  chapter: string
  created: string
  revision: number
  original: string
  start: number
  end: number
  quote: string
  insert: boolean
  ferry: boolean
  model: boolean
  drafts: Pair
  pick?: PickIndex | undefined
  reason: string
  notes: {question:string;answer:string}[]
  preferences?: Partial<Record<Reader,string>>
  question?: string
  opinions: Partial<Record<Reader,string>>
  status: 'open'|'kept'|'written'
  recorded: boolean
  applied?: number | undefined
}

/** @param chapter - current chapter. @returns A key in the active Electron partition. */
export function passageKey(chapter:Chapter):string {
  return 'magua.passage.v1.'+JSON.stringify([chapter.bookId,chapter.id,chapter.createdAt])
}

const isPair=(value:unknown):value is Pair=>Array.isArray(value)&&value.length===2&&
  value.every(text=>typeof text==='string'&&text.length<=12000)

/** @param raw - provider output. @returns Two distinct passages, without interpreting markup. */
export function parseTakes(raw:string):Pair|null{
  let value:unknown
  try { value=JSON.parse(raw.trim()) } catch (_invalidJson) {return null}
  return isPair(value)&&value.every(s=>s.trim())&&!repetitiveTakes(value[0],value[1])?value:null
}

/** @param c - open chapter. @returns Only a complete, self-consistent local scene. */
export function loadPassage(c:Chapter):Passage|undefined{
  const raw=localStorage.getItem(passageKey(c))
  if(!raw)return
  const v:Passage=JSON.parse(raw)
  if(!v||v.book!==c.bookId||v.chapter!==c.id||v.created!==c.createdAt||!Number.isSafeInteger(v.revision)||v.revision<1
    ||typeof v.original!=='string'||!Number.isSafeInteger(v.start)||!Number.isSafeInteger(v.end)
    ||v.start<0||v.end<=v.start||v.end>v.original.length||v.original.slice(v.start,v.end)!==v.quote||v.quote.length>12000
    ||!isPair(v.drafts)||(v.pick!==undefined&&v.pick!==0&&v.pick!==1)||typeof v.reason!=='string'
    ||typeof v.insert!=='boolean'||typeof v.model!=='boolean'||typeof v.ferry!=='boolean'||typeof v.recorded!=='boolean'
    ||!Array.isArray(v.notes)||!v.notes.every(note=>note&&typeof note.question==='string'&&typeof note.answer==='string')
    ||(v.question!==undefined&&typeof v.question!=='string')
    ||(v.preferences!==undefined&&(!v.preferences||typeof v.preferences!=='object'||Object.values(v.preferences).some(s=>typeof s!=='string')))
    ||(v.reports!==undefined&&(!Array.isArray(v.reports)||v.reports.some(r=>!validSceneRecord(r))))
    ||!v.opinions||typeof v.opinions!=='object'||!Object.values(v.opinions).every(op=>typeof op==='string')
    ||!['open','written','kept'].includes(v.status)||(v.status==='written'&&(v.applied!==v.revision+1||v.pick===undefined))){
    throw new TypeError('Invalid scene')
  }
  return v
}

/**
 * @param c - Host revision matching the editor.
 * @param a - first selected character, or null for the closing paragraphs.
 * @param b - exclusive end.
 * @param ferry - enable the hand-written Backwater options for the ferry scene only.
 * @param w - localized actions and sample prose.
 * @returns A detached scene. Offsets refer to the captured version including repeated quotes.
 */
export function beginPassage(c:Chapter,a:number|null,b:number,ferry:boolean,w:Words):Passage{
  const paragraph=b>420?c.content.lastIndexOf('\n\n',b-420):-1
  const start=a??Math.max(paragraph>=0?paragraph+2:0,b-1200)
  const quote=c.content.slice(start,b)
  const example=ferry&&/票价表|票剪|爸。|十一年/.test(quote)
  return {book:c.bookId,chapter:c.id,created:c.createdAt,revision:c.revision,original:c.content,
    start,end:b,quote,insert:a===null||example,ferry:example,model:false,
    drafts:example?[w.firstDraft,w.secondDraft]:[quote,''],reason:'',notes:[],opinions:{},status:'open',recorded:false}
}

/** @param v - scene. @param c - saved head. @returns Whether the captured text can be edited. */
export function ownsPassage(v:Passage,c:Chapter):boolean {
  return v.book===c.bookId&&v.chapter===c.id&&v.created===c.createdAt&&v.revision===c.revision
    &&v.original===c.content&&v.quote===c.content.slice(v.start,v.end)&&v.status==='open'
}

/** @param v - selected trial. @returns Full reviewed text preserving everything outside the selection. */
export function withTake(v:Passage):string{
  if(v.pick===undefined||!v.drafts[v.pick].trim())return v.original
  return v.original.slice(0,v.start)+(v.insert?v.quote+'\n\n':'')+v.drafts[v.pick]+v.original.slice(v.end)
}

/**
 * @param text - current take or selected text.
 * @param reader - chosen taste.
 * @param w - local reading prompts.
 * @returns A quoted line and its labeled local response. Model responses are stored separately.
 */
export function localReading(text:string,reader:Reader,w:Words,example=false){
  const lines=text.split(/\n+/).map(s=>s.trim()).filter(Boolean)
  const speech=lines.find(s=>/^["“「『]/.test(s))
  const gesture=lines.filter(s=>!/^[“"「『]/.test(s)).at(-1)
  const quiet=reader==='he'
  const coin=example&&text===w.secondDraft
  const cup=example&&text===w.firstDraft
  const quote=coin?lines.find(s=>s.includes(quiet?'手心里':'少找我五毛')):
    cup?lines.find(s=>s.includes(quiet?'又答应了一声':'搪瓷缸')):quiet?gesture:speech
  const line=quote||lines.at(-1)||''
  return {quote:line.slice(0,140),number:text.split('\n').findIndex(s=>s.trim()===line)+1,reaction:quiet?
    coin?w.coinHe:cup?w.cupHe:w.readDetail:coin?w.coinZhou:cup?w.cupZhou:speech?w.readSpeech:w.readQuiet}
}

function validSceneRecord(r:SceneRecord):boolean {
  return !!r&&typeof r.runId==='string'&&typeof r.model==='string'&&['discuss','pair','read'].includes(r.kind)
    &&typeof r.question==='string'&&typeof r.candidate==='string'&&Array.isArray(r.preferences)
    &&r.preferences.every(s=>typeof s==='string')&&Number.isInteger(r.requests)&&typeof r.createdAt==='string'
    &&Array.isArray(r.turns)&&r.turns.every(t=>t&&typeof t.text==='string'&&typeof t.role==='string')
    &&Array.isArray(r.sources)&&r.sources.every(s=>s&&typeof s.id==='string'&&typeof s.title==='string'&&typeof s.excerpt==='string')
    &&Array.isArray(r.lookups)&&r.lookups.every(l=>l&&typeof l.query==='string'&&Array.isArray(l.excerpts)
      &&l.excerpts.every(x=>x&&typeof x.title==='string'&&typeof x.text==='string'))
}
