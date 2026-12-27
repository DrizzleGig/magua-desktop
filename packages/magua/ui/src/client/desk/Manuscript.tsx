/** A book and chapter selector over the existing revision-aware editor. */
import { windowsPosition } from './windows-chapter-position.ts'
import { WindowsChapterHistory } from './windows-chapter-history.ts'
import { chapterField, chapterView, chapterSlice, editChapterView, turnChapter, largeChapter, type ChapterView } from './windows-chapter-view.ts'
import { UseTrial } from './ToolMarket.tsx'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { countWords } from '@magua/novel-core'
import type { Book, ChapterMeta, ChapterDecision, Material } from '@magua/novel-core/types'
import type { NovelStatus } from '@magua/api-novel/types'
import { useChapterSession } from '../writing/useChapterSession.ts'
import { reviewEligibility } from '../writing/draftReviews.ts'
import { addLeaveGuard, runLeaveGuard } from '../workspace/leave-guard.ts'
import { editorFontFamilyCss, readEditorFontFamily } from '../editor-typography.ts'
import { Brand, Composer, Dialog, Icon, Modes, NameForm, Prefs, Tool, download, useDesk } from './Foundation.tsx'
import { TrialPicker } from './TrialPicker.tsx'
import { useManuscriptRecovery } from './ManuscriptRecovery.tsx'
import { usePassage } from './usePassage.tsx'
import { Partner } from './Partner.tsx'
import { BranchRoom } from './BranchRoom.tsx'
import { BookTextSearch, type TextTarget } from './BookTextSearch.tsx'
import { chapterTail, editedWords, manuscriptHitHeight } from './manuscript-preview.ts'

export type Session = ReturnType<typeof useChapterSession>
export interface BookRoom {
  syncStatus?:string
  s: Session
  book: Book | undefined
  chapters: ChapterMeta[]
  panel(id: string):void
  edit():void
}
const unchanged = () => {}
const windowsDesktop = () => document.documentElement.dataset.platform==='win32'
const desktopEditor = () => windowsDesktop()||document.documentElement.dataset.platform==='darwin'
const notifySave = () => window.dispatchEvent(new Event('magua:chapter-saved'))
function queueWritingPosition(book:string,unit:string){
  const at=localStorage.getItem('magua.author.position.'+unit)
  localStorage.setItem('magua.author.handoff.v1',JSON.stringify([book,unit,at]))
  window.dispatchEvent(new Event('magua:writing-position'))
}
const lastChapter = (book: string) => 'magua.author.chapter.'+book
export function Manuscript({ syncStatus='' }:{ syncStatus?:string }={}) {
  const { api, w, intent, remember,fail } = useDesk()
  const fan = api.mode==='fanfic'
  const [status,setStatus] = useState<NovelStatus|null>(null)
  const [books,list] = useState<Book[]>([])
  const [chapters,setChapters] = useState<ChapterMeta[]>([])
  const [modal,panel] = useState('')
  const [editing,write] = useState(intent.action==='talk'||intent.action==='tool')
  const [q,search] = useState('')
  const submitSearch = useRef<HTMLButtonElement>(null)
  const [hit,locate] = useState<TextTarget>()
  const [preview,inspect] = useState<Awaited<ReturnType<typeof api.files.previewTextBook>>>()
  const [title,name] = useState('')
  const [decisions,decide] = useState<ChapterDecision[]>([])
  const [notes,keep] = useState<Material[]>([])
  const [memo,note] = useState('')
  const [loading,show] = useState(true)
  const s = useChapterSession({ ...api.books,t:api.t },status?.root ?? '',setStatus,list,setChapters,unchanged)
  const { chapter,selectedBookId:id } = s
  const book = books.find(b => b.id===id)
  const bound = useRef(s)
  bound.current = s
  useEffect(() => addLeaveGuard(async () => ({ ...await bound.current.drainCurrent(),coverage:'editor' })),[])
  const landing=(action:string)=>!fan&&action==='selectCopy'?'selectCopy':action==='shelf'?'shelf':!fan&&action==='notes'?'note':!fan&&action==='people'?'cast':''
  const choose = (target:string, chapterId?:string,edit=false,after='',match?:TextTarget,catalogue=books,handoff=false) => {
    s.select('open',async (token) => {
      const to = chapterId || localStorage.getItem(lastChapter(target))
      // Read the expected chapter alongside its directory. Only a matching,
      // current revision can be used. A stale selection falls back to the directory.
      const ids=windowsDesktop()&&!fan?catalogue.find(b=>b.id===target)?.chapterIds:undefined
      const candidate=to&&ids?.includes(to)?to:!to?ids?.at(-1):undefined
      const [rows,early]=await Promise.all([
        api.books.listChapters(target),
        candidate?api.books.readChapter(target,candidate).catch(()=>null):null,
      ])
      if(token!==s.selectionToken.current)return
      const meta = rows.find(row => row.id===to) ?? (chapterId?undefined:rows.at(-1))
      if(chapterId&&!meta)throw Error(w.missingTarget)
      const next = !meta ? null : early?.bookId===target&&early.id===meta.id&&early.revision===meta.revision
        ? early : await api.books.readChapter(target,meta.id)
      if(token!==s.selectionToken.current) return
      if(rows.some(row=>row.bookId!==target)||(next&&(next.bookId!==target||next.id!==meta?.id))) throw Error(w.missingTarget)
      // Keep the old book and chapter together until edits made during the reads have drained.
      if(!await s.flushCurrent()||token!==s.selectionToken.current) return
      if(!next||s.bookRef.current!==target) s.installChapter(null)
      s.switchBook(target)
      setChapters(rows)
      if(next) await s.showChapter(next,token)
      if(token!==s.selectionToken.current||s.chapterRef.current?.id!==next?.id) return
      if(handoff&&next&&api.mode==='novel'&&desktopEditor()){
        localStorage.setItem('magua.selectedBook',target)
        localStorage.setItem(lastChapter(target),next.id)
        queueWritingPosition(target,next.id)
      }
      locate(match)
      write(edit && !!next)
      panel(next||after==='selectCopy'||after==='shelf'?after:'')
      search('')
      show(false)
    })
  }
  useEffect(() => {
    let current=true
    const init = async () => {
      // loadStatus may reopen the remembered library. Read its catalogue only afterwards.
      const info = await api.books.loadStatus()
      if(!current)return
      const rows = (await api.books.listBooks()).filter(b=>!b.archived)
      if(!current)return
      setStatus(info);list(rows)
      const key = intent.target ?? localStorage.getItem('magua.selectedBook')
      const selected = rows.find(b => b.id===key) ?? rows[0]
      if(intent.target&&selected?.id!==intent.target){show(false);panel('shelf');fail(w.missingTarget);return}
      const enter=['talk','tool','recent','task'].includes(intent.action)
      if(selected) choose(selected.id,intent.chapter,enter,landing(intent.action),undefined,rows)
      else {show(false);panel(landing(intent.action)||(enter&&!fan?'shelf':''))}
    }
    void init().catch((e) => {if(current){show(false);fail(e)}})
    return () => {current=false}
  },[api])
  useEffect(() => {
    if(loading)return
    if(intent.action==='talk'||intent.action==='tool'){
      if(!chapter&&!fan)panel(book?'newChapter':'newBook')
      else write(true)
    }
    const next=landing(intent.action)
    if(next)panel(chapter?next:'shelf')
    if((intent.action==='recent'||intent.action==='task')&&intent.target){
      const target=intent.target
      if(target===id&&(!intent.chapter||intent.chapter===chapter?.id)){write(true);panel('');return}
      void runLeaveGuard().then(ok=>ok?choose(target,intent.chapter,true):fail(w.stop))
    }
  },[intent.id])
  useEffect(() => {
    if(!book) return
    localStorage.setItem('magua.selectedBook',book.id)
    if(chapter) localStorage.setItem(lastChapter(book.id),chapter.id)
    if(!fan) remember(book.id,book.title,chapter?.title ?? '')
  },[book?.id,book?.title,chapter?.id,chapter?.title])
  useEffect(() => {
    let current=true
    if(modal==='decision' && chapter) void api.books.listDecisions(chapter.bookId,chapter.id).then((rows) => {if(current)decide(rows)},fail)
    if(modal==='note' && id) void api.books.listMaterials().then((rows) => {if(current)keep(rows.filter(r => r.bookId===id))},fail)
    return () => {current=false}
  },[modal,chapter?.id,id])
  const act = async (fn:()=>Promise<void>) => {
    if(s.busy) return
    if(!await runLeaveGuard()) { fail(w.stop);return }
    await s.run('book',fn)
  }
  const addBook = async (text:string) => {
    const b = await api.books.createBook(text)
    list(old=>[b,...old])
    const first = await api.books.createChapter(b.id,w.first)
    choose(b.id,first.id,true)
  }
  const close = () => {panel('');inspect(undefined);search('');note('')}
  const localNovel = api.mode==='novel'
  const props:BookRoom = { s,book,chapters,panel,syncStatus,edit:()=>write(true) }
  const error = s.error && <p role="alert" className="m-error">{s.error}</p>
  const query=q.trim()
  const visible = modal==='shelf'?books.filter(b=>!b.archived && b.title.includes(query)):[]
  const load = loading && !s.error
  return <>
    {load ? <div className="m-busy">{w.loading}</div> : fan ? <BranchRoom key={id+'-'+chapter?.id} {...props}/> :
      <NovelRoom key={id+'-'+chapter?.id} {...props} hit={hit} writing={editing && !!chapter} cover={() => write(false)}/>}
    {!modal && error && <div className="m-toast">{error}<Tool name={w.close} icon="x" run={() => s.setError(null)}/></div>}
    {modal==='selectCopy'&&!fan&&<TrialPicker books={books} close={close}/>}
    {modal==='shelf' && <Dialog title={fan?w.origin:w.shelf} close={close}>
      <div className="m-row"><input className="m-fill" value={q} onChange={e=>search(e.target.value)} placeholder={w.search}/>
        <Tool icon="folder" name={w.importFile} label run={()=>panel('import')}/>
        {!fan && <Tool icon="plus" name={w.newBook} label run={()=>panel('newBook')}/>}
      </div>
      {visible.map(b=><button className="m-list" key={b.id} data-active={b.id===id}
        onClick={()=>void act(async()=>choose(b.id))}><span>{b.title}<small>{b.chapterCount} {w.chapter} · {b.wordCount} {w.count}{localNovel&&b.sourceHash&&' · '+w.bookOnDevice}</small></span><Icon name="next"/></button>)}
      {!visible.length && <small>{w.emptyBook}</small>}{error}
    </Dialog>}
    {modal==='chapters' && <Dialog title={book?.title ?? w.chapters} close={close}>
      <div className="m-row"><input className="m-fill" value={q} onChange={e=>search(e.target.value)} placeholder={w.search}
        onKeyDown={e=>{
          if(fan||!desktopEditor()||e.key!=='Enter'||e.defaultPrevented||e.repeat||e.nativeEvent.isComposing||
             e.keyCode===229||e.altKey||e.ctrlKey||e.metaKey||e.shiftKey||!q.trim())return
          e.preventDefault()
          submitSearch.current?.click()
        }}/>
        <Tool icon="lib" name={fan?w.origin:w.shelf} run={()=>{search('');panel('shelf')}} label/>
        {!fan && <Tool icon="plus" name={w.newChapter} run={()=>panel('newChapter')} label/>}
      </div>
      {!fan&&id&&<BookTextSearch submit={submitSearch} key={JSON.stringify([id,query])} bookId={id} query={query}
        open={match=>void act(async()=>{
          if(desktopEditor()&&editing&&chapter?.id===match.chapterId&&s.chapterRef.current===chapter){
            panel('');search('');locate(match)
          }else choose(id,match.chapterId,true,'',match)
        })}/>}
      {chapters.map((row,i)=>row.title.includes(query)&&<button data-active={row.id===chapter?.id} key={row.id} className="m-list"
        onClick={()=>void act(async()=>choose(row.bookId,row.id,true,'',undefined,books,true))}><span>{String(i+1).padStart(2,'0')}　{row.title}</span><Icon name="next"/></button>)}{error}
    </Dialog>}
    {(modal==='newBook'||modal==='newChapter'||modal==='rename') && <Dialog title={w[modal]} close={close}>
      <NameForm name={modal==='rename'?w.rename:w.create} disabled={!!s.busy} value={modal==='rename'?chapter?.title ?? '':''} submit={text=>void act(async()=>{
        if(modal==='newBook') await addBook(text)
        else if(id && modal==='newChapter') choose(id,(await api.books.createChapter(id,text)).id,true)
        else if(id && chapter) {await api.books.renameChapter(id,chapter.id,text);choose(id,chapter.id,true)}
        if(api.mode==='novel'&&windowsDesktop())notifySave()
      })}/>{error}
    </Dialog>}
    {modal==='import' && <Dialog title={fan?w.newSource:w.importFile} close={close}>
      <p>{w.importHelp}</p>
      {localNovel&&<p>{w.importLocal}</p>}
      <input type="file" accept=".txt,.md,.markdown" disabled={!!s.busy} onChange={(e)=>{
        const f = e.target.files?.[0]
        if(!f) return
        const path = window.__DSH_HOST_PATHS__?.pathFor(f)
        inspect(undefined)
        if(!path) {s.setError(api.t('library.importPathUnavailable'));return}
        void s.run('preview',async()=>{const check=await api.files.previewTextBook(path);inspect(check);name(check.title)})
      }}/>
      {preview && <>
        <input aria-label={w.title} value={title} onChange={e=>name(e.target.value)}/>
        <small>{preview.chapterCount} {w.chapter} · {preview.totalChars} {w.count}</small>
        <button className="m-solid" disabled={!!s.busy||!title.trim()} onClick={()=>void act(async()=>{
          const { book:b }=await api.files.importTextBook({
            path:preview.path,sourceHash:preview.sourceHash,title:title.trim(),allowDuplicate:false,
          })
          list(old=>[b,...old]);inspect(undefined);choose(b.id,b.chapterIds[0])
          if(api.mode==='novel'&&windowsDesktop())notifySave()
        })}>{w.importFile}</button>
      </>}{error}
    </Dialog>}
    {modal==='cast' && id && <Cast bookId={id} close={close}/>}
    {(modal==='decision'||modal==='note') && chapter && <Dialog title={modal==='decision'?w.plot:w.note} close={close}>
      {modal==='note'&&<small>{w.teamScopeJournal}</small>}
      <textarea rows={4} value={memo} placeholder={modal==='decision'?w.plotHint:w.notes} onChange={e=>note(e.target.value)}/>
      <button className="m-solid" disabled={!memo.trim() || !!s.busy} onClick={()=>void act(async()=>{
        if(modal==='decision') {
          const row = await api.books.recordDecision(chapter.bookId,chapter.id,'approved',memo)
          decide(old=>[row,...old])
        } else {
          const row = await api.books.saveMemory(chapter.title,memo,chapter.bookId)
          keep(old=>[row,...old])
        }
        note('')
      })}>{w.save}</button>
      {modal==='decision'?decisions.map(d=><article key={d.id} className="m-record">
        <small>{w.revision} {d.revision} · {new Date(d.createdAt).toLocaleString()}</small>
        <p>{d.note}</p>{d.options?.map(o=><small key={o.id}>{o.id===d.chosenOptionId?w.use+' · ':''}{o.label}　{o.cost}</small>)}
      </article>):notes.map(n=><article key={n.id} className="m-record">
        <div className="m-row"><b className="m-fill">{n.title}</b>{n.archived&&<small>{w.teamOff}</small>}
          {n.kind==='memory'&&api.studio.scenes&&<button disabled={!!s.busy} onClick={()=>void act(async()=>{
            if(!api.studio.scenes)return
            const saved=await api.studio.scenes.archive(n.id,!n.archived)
            keep(old=>old.map(m=>m.id===n.id?saved:m))
          })}>{n.archived?w.teamRestore:w.teamArchive}</button>}
        </div>
        <p>{n.body}</p>
      </article>)}{error}
    </Dialog>}
    {modal==='recap' && chapter && <Dialog title={w.lookBack} close={close}>
      <h3>{chapter.title}</h3><p className="m-paper">{s.content.slice(-1800) || w.noText}</p>
      <button className="m-solid" onClick={()=>{close();write(true)}}>{w.openBook}</button>
    </Dialog>}
    {modal==='history' && chapter && <Dialog title={w.history} close={close}>
      {s.revisions.map(r=><button className="m-list" key={r.revision} disabled={!!s.busy || r.revision>=chapter.revision}
        onClick={()=>{if(window.confirm(w.restore+'?')){s.onRestoreRevision(r);close()}}}>
        <span>{w.revision} {r.revision} · {r.source}<small>{r.at}</small></span>{w.restore}
      </button>)}{!s.revisions.length && w.empty}{error}
    </Dialog>}
    {modal==='drafts' && chapter && <Dialog title={w.candidates} close={close} wide>
      {!s.drafts.length && <small>{s.busy?w.thinking:w.empty}</small>}
      {s.drafts.map((d)=>{
        const allowed = reviewEligibility(chapter,d)
        const editable = allowed.apply && !s.unverified.has(d.id) && d.revisionScope!=='source' && !s.saveReview &&
          !s.chapterParts.drafts && s.content===chapter.content
        return <section key={d.id} className="m-stack">
          <div className="m-row"><b>{w.review} · {d.createdAt}</b><span className="m-fill"/>
            {editable ? <button className="m-solid" disabled={!!s.busy} onClick={()=>{s.decideDraft(d,'apply');close()}}>{w.use}</button>
              : <small>{w.oldDraft}</small>}</div>
          <div className="m-duo"><article><small>{w.current}</small><p>{s.content}</p></article><article><small>{w.review}</small><p>{d.content}</p></article></div>
        </section>
      })}{error}
    </Dialog>}
    {s.saveReview && modal==='conflict' && <Dialog title={w.conflict} close={close} wide>
      <div className="m-duo"><article><small>{w.current}</small><p>{s.content}</p></article><article><small>{w.disk}</small><p>{s.saveReview.latest?.content}</p></article></div>
      <button className="m-outline" onClick={()=>download((chapter?.title ?? w.current)+'.md',s.content)}>{w.export}</button>
      {s.saveReview.latest && <button onClick={() => {
        const check=s.saveReview
        if(check?.latest&&s.acceptReview(check)){s.updateContent(check.latest.content);close()}
      }}>{w.reload}</button>}
    </Dialog>}
  </>
}

function Cast({ bookId,close }:{ bookId:string;close():void }){
  const { api,w,fail }=useDesk()
  const [people,list]=useState<Awaited<ReturnType<typeof api.books.listCanon>>>()
  useEffect(()=>{let live=true;void api.books.listCanon(bookId).then((rows)=>{if(live)list(rows)},fail)
    return ()=>{live=false}},[bookId,api])
  return <Dialog title={w.characters} close={close}>
    {people?.map(item=><article key={item.id}><h3>{item.name}</h3><p>{item.detail}</p></article>)}
    {!people?w.loading:!people.length&&w.empty}
  </Dialog>
}

function NovelRoom(room: BookRoom & { writing:boolean;cover():void;hit:TextTarget|undefined }) {
  const { s,book,panel,edit,writing,cover }=room
  const { page }=useDesk()
  const { api,w,go,intent } = useDesk()
  const localImport=api.mode==='novel'&&!!book?.sourceHash
  const [focus,hide] = useState(false)
  const [more,menu] = useState(false)
  const [question,seed] = useState('')
  const [talk,discuss] = useState(intent.action==='talk')
  const [size,resize] = useState(1)
  const [style,refresh] = useState(0)
  useEffect(()=>{
    const sync=()=>refresh(n=>n+1)
    window.addEventListener('magua:editor-style',sync)
    return ()=>window.removeEventListener('magua:editor-style',sync)
  },[])
  const editor = useRef<HTMLTextAreaElement>(null)
  const { chapter,content } = s
  const recovery=useManuscriptRecovery(s,writing)
  const segmented=desktopEditor()&&api.mode==='novel'&&!!chapter&&chapter.content.length>=largeChapter
  const [view,move]=useState<ChapterView|null>(()=>{
    if(!segmented||!chapter)return null
    const at=Number(localStorage.getItem('magua.author.position.'+chapter.id))
    return chapterView(content,at)
  })
  const slice=view&&view.start+view.tail<=content.length?view:null
  const base=slice?.start??0
  const shown=slice?chapterSlice(content,slice):content
  const fieldMap=useMemo(()=>chapterField(shown),[shown])
  const shownRef=useRef(shown)
  useLayoutEffect(()=>{shownRef.current=shown},[shown])
  const absolute=(at:number)=>base+fieldMap.source(at)
  const trial=usePassage(room,editor,absolute)
  const composing=useRef(false)
  const [history]=useState(()=>new WindowsChapterHistory())
  const [preeditText,previewComposition]=useState<string|null>(null)
  const win=windowsDesktop()&&api.mode==='novel'
  const mac=document.documentElement.dataset.platform==='darwin'&&api.mode==='novel'
  const protectInput=win||mac
  const refocus=useRef(false)
  const changedHere=useRef(false)
  const savedRevision=useRef(chapter?.revision)
  useEffect(()=>{
    if(!win||!chapter||!segmented||savedRevision.current===chapter.revision)return
    savedRevision.current=chapter.revision
    if(!changedHere.current||chapter.content!==content)return
    changedHere.current=false
    const at=localStorage.getItem('magua.author.position.'+chapter.id)
    if(at!==null)void windowsPosition(chapter,Number(at)).catch(()=>{})
  },[chapter,content,segmented,win])
  useEffect(()=>{
    const field=editor.current
    if(!win||!writing||!slice||!chapter||!field||room.hit||recovery.locked||chapter.content!==content)return
    const savedKey='magua.author.position.'+chapter.id
    if(localStorage.getItem(savedKey)!==null)return
    let active=true
    void windowsPosition(chapter).then(at=>{
      if(!active||at===undefined||composing.current||editor.current!==field||
         localStorage.getItem(savedKey)!==null||field.selectionStart!==0||field.selectionEnd!==0)return
      localStorage.setItem(savedKey,String(at))
      move(chapterView(content,at))
    }).catch(()=>{})
    return ()=>{active=false}
  },[win,writing,chapter,content,view,room.hit,recovery.locked])
  useLayoutEffect(()=>{history.observe(content)},[content,history])
  const acceptInput=(el:HTMLTextAreaElement,typing=false)=>{
    if(!chapter||s.chapterRef.current?.id!==chapter.id||recovery.locked||
       editor.current!==el||el.value===fieldMap.value)return
    followEnd.current=el.selectionStart===el.value.length
    trial.resetSelection()
    const next=fieldMap.change(el.value)
    if(win&&slice){
      const caret=chapterField(next).source(el.selectionStart)
      const complete=history.edit(content,slice,shown,next,caret,typing?performance.now():undefined)
      localStorage.setItem('magua.author.position.'+chapter.id,String(base+caret))
      changedHere.current=true
      recovery.type(complete)
    }else{
      recovery.type(slice?editChapterView(content,slice,shown,next):next)
    }
  }
  // Chromium can finish a marked range synchronously before dispatching blur.
  // Keep that range out of the recovery draft until the focus change settles.
  const deferred=useRef<number|undefined>(undefined)
  const discardPreedit=()=>{
    if(!mac||!composing.current)return
    window.clearTimeout(deferred.current)
    deferred.current=undefined
    composing.current=false
    previewComposition(null)
  }
  useLayoutEffect(()=>{
    if(!mac||!writing||page!=='room')return
    const hide=()=>{if(document.hidden)discardPreedit()}
    window.addEventListener('blur',discardPreedit)
    window.addEventListener('pagehide',discardPreedit)
    window.addEventListener('beforeunload',discardPreedit)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      window.removeEventListener('blur',discardPreedit)
      window.removeEventListener('pagehide',discardPreedit)
      window.removeEventListener('beforeunload',discardPreedit)
      document.removeEventListener('visibilitychange',hide)
      discardPreedit()
    }
  },[mac,writing,page,chapter?.id])
  const jump=(part:ChapterView|null,at:number)=>{
    if(!chapter||composing.current||s.busy||recovery.locked)return
    trial.resetSelection()
    localStorage.setItem('magua.author.position.'+chapter.id,String(at))
    if(api.mode==='novel'&&desktopEditor())queueWritingPosition(chapter.bookId,chapter.id)
    move(part)
  }
  const turn=(direction:-1|1)=>{
    if(!slice)return
    const next=turnChapter(content,slice,direction)
    jump(next,next.start)
  }
  const start=(view:'discuss'|'read'|'blind')=>{
    if(!chapter) {panel(book?'newChapter':'newBook');return}
    hide(false)
    trial.begin(view)
  }
  const opening=useRef(-1)
  useEffect(()=>{
    if(!chapter||trial.busy||opening.current===intent.id)return
    opening.current=intent.id
    if(intent.action==='tool')start('read')
    if(intent.action==='talk'){trial.back();hide(false);discuss(true);seed('')}
  },[intent.id,trial.busy,chapter?.id])
  useLayoutEffect(()=>{
    const field=editor.current
    if(!field||!chapter||api.mode!=='novel')return
    if(refocus.current){
      refocus.current=false
      field.focus({preventScroll:true})
    }
    const key='magua.author.position.'+chapter.id
    const at=localStorage.getItem(key)
    if(slice){
      if(!nativeSize)fit()
      const scroll=field.closest<HTMLElement>('.m-scroll')
      if(scroll)scroll.scrollTop=0
    }
    if(at!==null&&/^\d+$/.test(at)){
      const cursor=fieldMap.local(Number(at)-base)
      field.setSelectionRange(cursor,cursor)
      if(slice&&cursor>0&&cursor<field.value.length&&room.hit?.chapterId!==chapter.id){
        const scroll=field.closest<HTMLElement>('.m-scroll')
        const measure=document.createElement('textarea')
        if(scroll&&field.parentElement){
          measure.readOnly=true
          measure.tabIndex=-1
          measure.setAttribute('aria-hidden','true')
          Object.assign(measure.style,{position:'absolute',visibility:'hidden',height:'0px',minHeight:'0px',width:field.offsetWidth+'px',font:getComputedStyle(field).font,lineHeight:getComputedStyle(field).lineHeight})
          measure.value=field.value.slice(0,cursor)
          field.parentElement.appendChild(measure)
          try{scroll.scrollTop+=field.getBoundingClientRect().top-scroll.getBoundingClientRect().top+measure.scrollHeight-scroll.clientHeight*0.4}
          finally{measure.remove()}
        }
      }
      // Restore a writer at the end without measuring the whole chapter again.
      if(desktopEditor()&&cursor>0&&cursor===field.value.length&&room.hit?.chapterId!==chapter.id){
        const scroll=field.closest<HTMLElement>('.m-scroll')
        if(scroll){
          const below=field.getBoundingClientRect().bottom-scroll.getBoundingClientRect().bottom+24
          if(below>0)scroll.scrollTop+=below
        }
      }
    }
    let previous=localStorage.getItem(key)
    const capture=(event:Event)=>{
      if(!field.isConnected||editor.current!==field||composing.current||
         (event as KeyboardEvent).isComposing||(event as KeyboardEvent).keyCode===229)return
      // The native input event arrives before React updates the content.
      const current=chapterField(shownRef.current)
      const source=field.value===current.value?current:chapterField(current.change(field.value))
      const next=String(base+source.source(field.selectionStart))
      localStorage.setItem(key,next)
      if(desktopEditor()&&event.type!=='input'&&field.selectionStart===field.selectionEnd&&
          document.activeElement===field&&next!==previous&&s.chapterRef.current?.id===chapter.id)
        queueWritingPosition(chapter.bookId,chapter.id)
      previous=next
    }
    field.addEventListener('select',capture)
    field.addEventListener('keyup',capture)
    field.addEventListener('input',capture)
    field.addEventListener('pointerup',capture)
    return ()=>{for(const type of ['select','keyup','input','pointerup'])field.removeEventListener(type,capture)}
  },[writing,chapter?.id,api.mode,view])
  const lastRevision=useRef(chapter?.revision)
  useEffect(()=>{
    if(api.mode==='novel'&&chapter&&(!windowsDesktop()||chapter.revision!==lastRevision.current))notifySave()
    lastRevision.current=chapter?.revision
  },[api.mode,chapter?.id,chapter?.revision])
  const handledHit=useRef<TextTarget|undefined>(undefined)
  useEffect(()=>{
    const field=editor.current
    const hit=room.hit
    if(!writing||!field||!hit||hit===handledHit.current||chapter?.id!==hit.chapterId)return
    if(slice&&(hit.offset<base||hit.offset+hit.query.length>base+shown.length)&&
       content.slice(hit.offset,hit.offset+hit.query.length).toLocaleLowerCase()===hit.query.toLocaleLowerCase()){
      move(chapterView(content,hit.offset,hit.query.length))
      return
    }
    handledHit.current=hit
    const start=fieldMap.local(hit.offset-base)
    const end=fieldMap.local(hit.offset-base+hit.query.length)
    if(hit.offset<base||hit.offset+hit.query.length>base+shown.length||field.value.slice(start,end).toLocaleLowerCase()!==hit.query.toLocaleLowerCase()){
      s.setError(w.snapshotChanging)
      return
    }
    field.focus({preventScroll:true})
    field.setSelectionRange(start,end)
    localStorage.setItem('magua.author.position.'+chapter.id,String(hit.offset))
    const scroll=field.closest<HTMLElement>('.m-scroll')
    if(!scroll)return
    // A hit at the end already has an exact layout. Avoid cloning a full chapter.
    if(desktopEditor()&&end===field.value.length){
      scroll.scrollTop+=field.getBoundingClientRect().bottom-scroll.getBoundingClientRect().top-scroll.clientHeight*0.65
      return
    }
    // The textarea expands with the prose. Measure the actual wrapped prefix only on navigation.
    const measured=desktopEditor()&&nativeSize&&field.value.length>=16384
    const prefix=measured?document.createElement('textarea'):field.cloneNode(false)
    if(!(prefix instanceof HTMLTextAreaElement)||!field.parentElement)return
    if(measured)Object.assign(prefix.style,{cssText:field.style.cssText,fieldSizing:'fixed'})
    prefix.setAttribute('aria-hidden','true')
    prefix.tabIndex=-1
    Object.assign(prefix.style,{position:'absolute',visibility:'hidden',height:'0px',minHeight:'0px',width:field.offsetWidth+'px'})
    field.parentElement.appendChild(prefix)
    try{
      const height=(part:string)=>{prefix.value=part;return prefix.scrollHeight}
      const top=measured?manuscriptHitHeight(field.value,end,field.scrollHeight,height):height(field.value.slice(0,end))
      scroll.scrollTop+=field.getBoundingClientRect().top-scroll.getBoundingClientRect().top+top-scroll.clientHeight*0.4
    }finally{prefix.remove()}
  },[room.hit,writing,chapter?.id,view])
  const nativeSize=desktopEditor()&&typeof CSS!=='undefined'&&CSS.supports?.('field-sizing','content')
  const followEnd=useRef(false)
  const fit = () => {
    const el=editor.current
    if(!el)return
    const scroll=el.closest<HTMLElement>('.m-scroll')
    const top=scroll?.scrollTop ?? 0
    el.style.height='0px'
    el.style.height=(el.scrollHeight+15)+'px'
    if(scroll)scroll.scrollTop=top
  }
  useLayoutEffect(() => {
    if(!nativeSize)fit()
    const el=editor.current
    const scroll=el?.closest<HTMLElement>('.m-scroll')
    if(followEnd.current&&el&&scroll&&document.activeElement===el){
      const below=el.getBoundingClientRect().bottom-scroll.getBoundingClientRect().bottom+24
      if(below>0)scroll.scrollTop+=below
    }
    followEnd.current=false
  },[content,focus,writing,size,style,page,chapter?.id,view])
  useEffect(()=>{
    const container=editor.current?.closest('.m-scroll')
    if(!writing||!container||nativeSize)return
    const resize=new ResizeObserver(fit)
    resize.observe(container)
    return ()=>resize.disconnect()
  },[writing,chapter?.id])
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{
      if(!writing||(mac&&e.defaultPrevented)||document.querySelector('dialog[open],[aria-modal=true]')) return
      // A Mac IME may still own the draft when a shortcut arrives without isComposing.
      if(mac&&editor.current&&e.target===editor.current&&(composing.current||e.isComposing||e.keyCode===229)){
        if(e.metaKey&&['s','f'].includes(e.key.toLowerCase()))e.preventDefault()
        return
      }
      if(win&&editor.current&&e.target===editor.current){
        const k=e.key.toLowerCase()
        if(composing.current||e.isComposing||e.keyCode===229){
          if(e.ctrlKey&&(k==='f'||k==='s'))e.preventDefault()
          return
        }
        if(slice&&e.ctrlKey&&!e.metaKey&&!e.altKey&&!e.defaultPrevented&&(k==='z'||k==='y')){
          e.preventDefault()
          if(!chapter||s.chapterRef.current?.id!==chapter.id||recovery.locked||s.busy||s.saveReview)return
          const result=history.step(content,k==='y'||e.shiftKey)
          if(!result)return
          trial.resetSelection()
          localStorage.setItem('magua.author.position.'+chapter.id,String(result.caret))
          refocus.current=true
          changedHere.current=true
          recovery.type(result.text)
          move(chapterView(result.text,result.caret))
          return
        }
      }
      if(desktopEditor()&&api.mode==='novel'&&page==='room'&&editor.current&&e.target===editor.current&&
         (windowsDesktop()?e.ctrlKey&&!e.metaKey:e.metaKey&&!e.ctrlKey)&&!e.altKey&&!e.shiftKey&&e.key.toLowerCase()==='f'&&!e.defaultPrevented&&
         !e.isComposing&&e.keyCode!==229){
        e.preventDefault()
        if(!e.repeat)panel('chapters')
        return
      }
      if(e.key==='Escape')hide(false)
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();if(chapter)s.onSave()}
    }
    if(document.querySelector('[data-page=room]')) window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  })
  const resume=()=>{if(chapter)edit();else panel(book?'newChapter':'newBook')}
  const send=(q:string)=>{trial.back();seed(q);discuss(true);hide(false);resume()}
  const first = book?.title ?? w.emptyBook
  const latest = chapter?.title ?? (book ? w.newChapter : w.emptySub)
  const marked = s.drafts.filter(d=>d.status==='proposed').length
  const dirty=!!chapter && chapter.content!==content
  const chars=useMemo(()=>{
    if(!writing)return 0
    if(!dirty&&chapter)return chapter.wordCount
    return desktopEditor()&&chapter?editedWords(chapter.content,chapter.wordCount,content):countWords(content)
  },[content,writing,dirty,chapter?.wordCount,chapter?.content])
  const preview=useMemo(()=>writing ? chapterTail(content,1,150) : chapterTail(content,2,480),[content,writing])
  const typography = {
    ...(nativeSize?{fieldSizing:'content' as const,paddingBottom:15}:{}),
    fontFamily:localStorage.getItem('magua.editorFontFamily') ? editorFontFamilyCss(readEditorFontFamily(localStorage)):'var(--book)',
    fontSize:(Number(localStorage.getItem('magua.editorFontSize') || 20)*size)+'px',
    lineHeight:Number(localStorage.getItem('magua.editorLineHeight')||2.1),
  }
  if(!writing || !chapter) return <main className="m-page m-book">
    <header className="m-bar">
      <Tool icon="side" name={w.home} run={()=>go('home')}/><Brand/><Modes/><span className="m-fill"/>
      <Tool icon="spark" name={w.newDraft} active label run={()=>send('')}/>
      <Tool icon="lib" name={w.shelf} label run={()=>panel('shelf')}/>
      <Tool icon="folder" name={w.importFile} label run={()=>panel('import')}/>
      <button className="m-outline" onClick={()=>panel('newBook')}><Icon name="plus"/>{w.newBook}</button>
      <Prefs theme={false}/><i className="m-landscape"/>
    </header>
    <div className="m-scroll">
      <section className="m-opening">
        <div><small>{book?w.last:w.novel}{localImport&&' · '+w.bookOnDevice}</small><h1>{first}</h1><h3>{latest}</h3>
          <p>{preview || book?.description}</p>
          <div className="m-row"><button className="m-solid" onClick={resume} data-action="write">
            <Icon name="pen"/>{chapter?w.openBook:w.beginWriting}<Icon name="arrow"/></button>
          {chapter && <Tool icon="time" name={w.lookBack} run={()=>panel('recap')} label/>}</div>
        </div>
      </section>
      <section className="m-brief">
        <div className="m-row"><i className="m-mark"/><b>{w.brand}</b><span className="m-fill">{w.thinkSub}</span></div>
        <CoverPrompt latest={latest} send={send} open={panel} hasChapter={!!chapter}/>
        <div className="m-tags">
          <Tool icon="branch" label name={w.plot} run={()=>chapter ? panel('decision'):resume()}/>
          <Tool icon="book" label name={w.learn} run={()=>send(w.learnQ)}/>
          <Tool icon="chat" label name={w.sceneTalk} run={()=>start('discuss')}/>
          <Tool icon="side" label name={w.compareWays} run={()=>start('blind')}/>
          <Tool icon="people" label name={w.reader} run={()=>start('read')}/>
        </div>
      </section>
    </div>
  </main>
  return <main className="m-page m-book">
    <header className="m-bar">
      <Tool icon="side" name={w.home} run={()=>go('home')}/>
      <Tool icon="back" name={w.cover} run={cover}/>
      <button className="m-bookmenu" aria-label={w.chapters} title={w.chapters} onClick={()=>panel('chapters')}>
        <Icon name="outline"/><span>{first}</span><Icon name="down" size={14}/>
      </button>
      <small>{chars} {w.count}</small>
      <button onClick={()=>s.saveReview?panel('conflict'):s.onSave()} disabled={!!s.busy}>
        <small>{s.saveReview?w.conflict:s.busy?w.wait:s.saveState==='error'?w.saveFailed:dirty?w.dirty:w.saved}</small>
      </button>
      <span className="m-fill"/>
      {localImport&&<small className="m-sync-status" role="status" title={w.importLocal}>{w.bookOnDevice}</small>}
      {room.syncStatus&&(!localImport||![w.inSync,w.textSynced,w.syncing].includes(room.syncStatus))&&
        <small className="m-sync-status" role="status">{room.syncStatus}</small>}
      {recovery.status}
      {trial.undoButton}
      {!!marked && <Tool icon="files" name={w.review+' '+marked} label run={()=>panel('drafts')}/>}
      <Tool icon="spark" name={trial.selection?w.stageScene:w.newDraft} label active={!focus} run={()=>{if(trial.selection)start('discuss');else{hide(false);discuss(true)}}}/>
      <Tool icon="tune" name={w.formats} run={()=>api.preferences('appearance')}/>
      <Tool icon="dots" name={w.more} run={()=>menu(true)}/>
      <Tool icon="expand" label name={focus?w.exitFocus:w.focus} run={()=>hide(!focus)}/>
    </header>
    {recovery.dialog}
    <section className="m-deskPaper" data-focus={focus}>
      <div className="m-scroll" key={chapter.id}>
        {(segmented||slice)&&<div className="m-row" data-chapter-view={base} style={{position:"sticky",top:0,zIndex:2,background:"var(--bg)",padding:"6px 16px",flexWrap:"wrap"}}>
          {slice&&<>
            <small>{w.sectionEdit} · {base}–{base+shown.length} / {content.length}</small>
            <span className="m-fill"/>
            <button disabled={!base} onClick={()=>jump(chapterView(content,0),0)}>{w.chapterStart}</button>
            <button disabled={!base} onClick={()=>turn(-1)}>{w.prevPart}</button>
            <button disabled={!slice.tail} onClick={()=>turn(1)}>{w.nextPart}</button>
            <button disabled={!slice.tail} onClick={()=>jump(chapterView(content,content.length),content.length)}>{w.chapterEnd}</button>
          </>}
          <button onClick={()=>{
            const at=absolute(editor.current?.selectionStart??0)
            jump(slice?null:chapterView(content,at),at)
          }}>{slice?w.wholeChapter:w.sectionMode}</button>
        </div>}
        <div className="m-sheet">
          <small>{first}</small>
          <button className="m-heading" onClick={()=>panel('rename')} title={w.rename}>{chapter.title}</button>
          <textarea ref={editor} key={slice?base+"-"+slice.tail:"full"} aria-label={w.current} placeholder={w.emptyBook} value={protectInput&&preeditText!==null?preeditText:fieldMap.value}
            onKeyDownCapture={e=>{
              if(!mac||!e.metaKey||e.ctrlKey||e.altKey||e.shiftKey||e.defaultPrevented)return
              const key=e.key.toLowerCase()
              if(key!=='s'&&key!=='f')return
              e.preventDefault()
              if(composing.current||e.nativeEvent.isComposing||e.keyCode===229||e.repeat||
                 page!=='room'||document.activeElement!==e.currentTarget||e.currentTarget.closest('[inert]'))return
              if(key==='f')panel('chapters')
              else s.onSave()
            }}
            onBlur={discardPreedit}
            onCompositionStart={()=>{
              window.clearTimeout(deferred.current)
              composing.current=true
            }} onCompositionEnd={e=>{
              if(mac){
                const field=e.currentTarget
                if(!composing.current)return
                if(e.data===''||document.hidden||document.activeElement!==field){
                  discardPreedit()
                  return
                }
                const confirm=()=>{
                  discardPreedit()
                  if(field.isConnected&&document.activeElement===field&&!document.hidden)acceptInput(field)
                }
                if(field.value===preeditText)deferred.current=window.setTimeout(confirm,0)
                else confirm()
                return
              }
              composing.current=false
              if(protectInput){
                previewComposition(null)
                acceptInput(e.currentTarget)
              }
            }} readOnly={s.busy==='passage'||recovery.locked}
            onSelect={trial.capture} onMouseUp={trial.capture} onChange={(e)=>{
              if(mac&&!composing.current&&(e.nativeEvent as InputEvent).isComposing)return
              if(protectInput&&composing.current){
                previewComposition(e.currentTarget.value)
                return
              }
              acceptInput(e.currentTarget,(e.nativeEvent as InputEvent).inputType==='insertText')
            }} style={typography}/>
          {trial.selection&&<div className="m-tags m-selection">
            <Tool name={w.stageScene} label icon="quote" disabled={trial.busy} run={()=>start('discuss')}/>
            <Tool name={w.compareWays} label icon="side" disabled={trial.busy} run={()=>start('blind')}/>
            <Tool name={w.reader} label icon="people" disabled={trial.busy} run={()=>start('read')}/>
            <UseTrial busy={trial.busy} excerpt={()=>editor.current?fieldMap.value.slice(editor.current.selectionStart,editor.current.selectionEnd):''}/>
          </div>}
          {trial.place}
          <div className="m-row"><button onClick={()=>{hide(false);if(trial.available)trial.resume();else start('discuss')}}><i className="m-mark"/>{trial.available?w.inProgress:w.invite}</button>
            <span className="m-fill"/><Tool icon="plus" label name={w.nextChapter} run={()=>panel('newChapter')}/></div>
        </div>
      </div>
      <aside hidden={focus} className="m-margin">
        <div className="m-row"><i className="m-mark"/><b>{w.brand}</b><small>{w.think}</small><span className="m-fill"/>
          <Tool icon="side" name={w.focus} run={()=>hide(true)}/></div>
        {trial.panel}
        <div className="m-partner" hidden={trial.active}>
          <Partner scope={JSON.stringify(['novel',chapter.bookId,chapter.id,chapter.createdAt])} key={chapter.id+'-'+String(talk)+'-'+question} label={latest} text={content} initial={question} busy={!!s.busy}
            generate={(stage,q,model)=>{s.onGenerateDraft(stage,q,model);panel('drafts')}}
            excerpt={()=>fieldMap.value.slice(editor.current?.selectionStart,editor.current?.selectionEnd)}
            tools={<Tool icon="leaf" name={w.note} run={()=>panel('note')}/>}
            lead={<div className="m-reading"><small>{w.invite}</small><h2>{w.thinkTitle}</h2>
              {preview && <blockquote>{preview}</blockquote>}
              <p>{w.thinkSub}</p>
              {trial.available&&<button className="m-list" onClick={trial.resume}>{w.inProgress}<Icon name="next"/></button>}
              {([['discuss',w.sceneTalk],['blind',w.compareWays],['read',w.reader]] as const).map(([view,title])=>
                <button key={view} className="m-list" disabled={trial.busy} onClick={()=>start(view)}>{title}<Icon name="next" size={14}/></button>)}
            </div>}
          />
        </div>
      </aside>
    </section>
    {trial.overlay}
    {more && <Dialog title={w.more} close={()=>menu(false)}>
      <div className="m-tags">
        <Tool icon="pen" name={w.rename} label run={()=>{menu(false);panel('rename')}}/>
        <Tool icon="leaf" name={w.note} label run={()=>{menu(false);panel('note')}}/>
        <Tool icon="flag" name={w.plot} label run={()=>{menu(false);panel('decision')}}/>
        <Tool icon="files" name={w.candidates} label run={()=>{menu(false);panel('drafts')}}/>
        <Tool icon="time" name={w.history} label run={()=>{menu(false);panel('history')}}/>
        {recovery.status}
        {trial.undoButton}
        <Tool icon="undo" name={w.undo} disabled={!s.undo?.canUndo || dirty} label run={()=>{menu(false);s.onUndoAgent(1)}}/>
        <Tool icon="sheet" name={w.export+' Markdown'} label run={()=>download(chapter.title+'.md','# '+chapter.title+'\n\n'+content)}/>
      </div>
      <input aria-label={w.formats} type="range" value={size} onChange={e=>resize(Number(e.target.value))} min=".85" max="1.4" step=".05"/>
    </Dialog>}
  </main>
}
function CoverPrompt({ latest,send,open,hasChapter }:{ latest:string;send(q:string):void;open(id:string):void;hasChapter:boolean }) {
  const { w }=useDesk()
  const [text,set]=useState('')
  return <Composer value={text} set={set} submit={()=>send(text)} hint={w.thinkHint}>
    <Tool icon="leaf" name={w.note} label run={()=>open(hasChapter?'note':'newBook')}/>
    <Tool icon="book" name={latest} label run={()=>open(hasChapter?'chapters':'shelf')}/>
  </Composer>
}
