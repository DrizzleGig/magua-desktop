/** A book and chapter selector over the existing revision-aware editor. */
import { windowsPosition } from './windows-chapter-position.ts'
import { WindowsChapterHistory } from './windows-chapter-history.ts'
import { chapterField, chapterView, chapterSlice, editChapterView, turnChapter, reviewPage, largeChapter, type ChapterView } from './windows-chapter-view.ts'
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
import { pageJournal, type HeldPage } from './branchDraft.ts'
import { useManuscriptRecovery } from './ManuscriptRecovery.tsx'
import { usePassage } from './usePassage.tsx'
import { Partner } from './Partner.tsx'
import { BranchRoom } from './BranchRoom.tsx'
import { BookTextSearch, type TextTarget } from './BookTextSearch.tsx'
import { chapterTail, editedWords, manuscriptHitHeight } from './manuscript-preview.ts'

type PageRead = NonNullable<import('../writing/useChapterSession.ts').ChapterSessionServices['readChapterPage']>
type PagePreview = { row: ChapterMeta; part: Awaited<ReturnType<PageRead>>; tail?: string }
type CoverAction = { question: string } | { trial: 'discuss' | 'read' | 'blind' }

async function loadPage(read: PageRead, row: ChapterMeta, index: number, history=0): Promise<PagePreview> {
  const part = await read(row.bookId, row.id, row.revision, index, history)
  if (part.bookId !== row.bookId || part.chapterId !== row.id || part.revision !== row.revision ||
      part.index !== (index === -1 ? part.last : index) || part.start < 0 || part.end > part.total ||
      part.end - part.start !== part.text.length || part.text.length > 40960) throw Error('Chapter changed')
  return { row, part }
}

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
  const [landingPage,setLandingPage] = useState<PagePreview>()
  const [browse,setBrowse] = useState<ChapterMeta>()
  const [past,previewPast] = useState<number>()
  const [launch,setLaunch] = useState<CoverAction>()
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
  const [toolsOpen,tools] = useState(false)
  const panels=desktopEditor()&&api.mode==='novel'
    ? { threshold:largeChapter,history:modal==='history',tools:toolsOpen }
    : undefined
  const s = useChapterSession({ ...api.books,t:api.t },status?.root ?? '',setStatus,list,setChapters,unchanged,panels)
  const { chapter,selectedBookId:id } = s
  const book = books.find(b => b.id===id)
  const bound = useRef(s)
  bound.current = s
  useEffect(() => addLeaveGuard(async () => ({ ...await bound.current.drainCurrent(),coverage:'editor' })),[])
  const landing=(action:string)=>!fan&&action==='selectCopy'?'selectCopy':action==='shelf'?'shelf':!fan&&action==='notes'?'note':!fan&&action==='people'?'cast':''
  const choose = (target:string, chapterId?:string,edit=false,after='',match?:TextTarget,catalogue=books,handoff=false,expected?:ChapterMeta,action?:CoverAction) => {
    s.select('open',async (token) => {
      const to = chapterId || localStorage.getItem(lastChapter(target))
      // Read the expected chapter alongside its directory. Only a matching,
      // current revision can be used. A stale selection falls back to the directory.
      const ids=windowsDesktop()&&!fan?catalogue.find(b=>b.id===target)?.chapterIds:undefined
      const candidate=to&&ids?.includes(to)?to:!to?ids?.at(-1):undefined
      // Do not speculatively fetch all prose on a read-only landing.
      const peek = !edit && !after && !s.chapterRef.current && !!panels && api.books.chapterPages?.() && api.books.readChapterPage
      const [rows,early]=await Promise.all([
        api.books.listChapters(target),
        candidate&&!peek?api.books.readChapter(target,candidate).catch(()=>null):null,
      ])
      if(token!==s.selectionToken.current)return
      const meta = rows.find(row => row.id===to) ?? (chapterId?undefined:rows.at(-1))
      if(chapterId&&!meta)throw Error(w.missingTarget)
      if (expected && (expected.bookId!==target || expected.id!==meta?.id || expected.revision!==meta.revision)) throw Error(w.snapshotChanging)
      if(peek && meta && meta.wordCount>=500000 && meta.bookId===target && rows.every(row=>row.bookId===target)){
        const last=await loadPage(peek,meta,-1)
        if(last.part.index>0 && last.part.text.length<480 && token===s.selectionToken.current){
          const prior=await loadPage(peek,meta,last.part.index-1)
          if(prior.part.end!==last.part.start || prior.part.total!==last.part.total)throw Error(w.snapshotChanging)
          last.tail=prior.part.text.slice(-480)+last.part.text
        }
        if(token!==s.selectionToken.current || !await s.flushCurrent() || token!==s.selectionToken.current)return
        s.switchBook(target)
        setChapters(rows)
        setLandingPage(last)
        setLaunch(undefined)
        write(false)
        panel('')
        show(false)
        return
      }
      const next = !meta ? null : early?.bookId===target&&early.id===meta.id&&early.revision===meta.revision
        ? early : await api.books.readChapter(target,meta.id)
      if(token!==s.selectionToken.current) return
      if(rows.some(row=>row.bookId!==target)||(next&&(next.bookId!==target||next.id!==meta?.id))) throw Error(w.missingTarget)
      if(expected && next?.revision!==expected.revision)throw Error(w.snapshotChanging)
      // Keep the old book and chapter together until edits made during the reads have drained.
      if(!await s.flushCurrent()||token!==s.selectionToken.current) return
      if(!next||s.bookRef.current!==target) s.installChapter(null)
      s.switchBook(target)
      setChapters(rows)
      setLaunch(action)
      if(next) await s.showChapter(next,token)
      if(token!==s.selectionToken.current||s.chapterRef.current?.id!==next?.id) return
      if(handoff&&next&&api.mode==='novel'&&desktopEditor()){
        localStorage.setItem('magua.selectedBook',target)
        localStorage.setItem(lastChapter(target),next.id)
        queueWritingPosition(target,next.id)
      }
      setLandingPage(undefined)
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
      if(landingPage){choose(landingPage.row.bookId,landingPage.row.id,true);return}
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
    const selected=chapter??landingPage?.row
    if(selected) localStorage.setItem(lastChapter(book.id),selected.id)
    if(landingPage&&!chapter)localStorage.setItem('magua.selectedChapter',landingPage.row.id)
    if(!fan) remember(book.id,book.title,selected?.title ?? '')
  },[book?.id,book?.title,chapter?.id,chapter?.title,landingPage])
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
  const openPage=(row:ChapterMeta,action?:CoverAction,after='')=>
    choose(row.bookId,row.id,true,after,undefined,books,true,row,action)
  const props:BookRoom = { s,book,chapters,panel,syncStatus,edit:()=>write(true) }
  const error = s.error && <p role="alert" className="m-error">{s.error}</p>
  const query=q.trim()
  const visible = modal==='shelf'?books.filter(b=>!b.archived && b.title.includes(query)):[]
  const load = loading && !s.error
  return <>
    {load ? <div className="m-busy">{w.loading}</div> : fan ? <BranchRoom key={id+'-'+chapter?.id} {...props}/> :
      <NovelRoom key={id+'-'+chapter?.id} {...props} landing={landingPage} launch={launch} openPage={openPage} observeTools={tools} hit={hit} writing={editing && !!chapter} cover={() => write(false)}/>}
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
      {chapters.map((row,i)=>row.title.includes(query)&&<div key={row.id} className="m-row">
        <button data-active={row.id===chapter?.id} className="m-list"
        onClick={()=>void act(async()=>choose(row.bookId,row.id,true,'',undefined,books,true))}><span>{String(i+1).padStart(2,'0')}　{row.title}</span><Icon name="next"/></button>
        {panels&&api.books.chapterPages?.()&&api.books.readChapterPage&&row.wordCount>=500000&&row.id!==chapter?.id&&
          <button className="m-outline" onClick={()=>{setBrowse(row);panel('pages')}}>{w.readParts}</button>}
      </div>)}{error}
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
    {((modal==='pages'&&browse)||(modal==='recap'&&landingPage))&&api.books.readChapterPage&&
      <PageReader key={modal} row={modal==='pages'?browse!:landingPage!.row} read={api.books.readChapterPage}
        initial={modal==='recap'?landingPage:undefined} error={error} open={row=>openPage(row)}
        root={status?.root??''} save={status?.root&&api.books.pageWriter?.()?api.books.writeChapterPage:undefined}
        saved={next=>{
          setChapters(rows=>rows.map(row=>row.id===next.id&&row.bookId===next.bookId?next:row))
          setBrowse(next)
          if(landingPage?.row.id===next.id&&landingPage.row.bookId===next.bookId){
            setLandingPage(undefined)
            panel('')
            choose(next.bookId,next.id)
          }else panel('chapters')
          void api.books.listBooks().then(rows=>list(rows.filter(b=>!b.archived)),fail)
        }}
        close={()=>panel(modal==='pages'?'chapters':'')}/>}
    {modal==='recap' && chapter && <Dialog title={w.lookBack} close={close}>
      <h3>{chapter.title}</h3><p className="m-paper">{s.content.slice(-1800) || w.noText}</p>
      <button className="m-solid" onClick={()=>{close();write(true)}}>{w.openBook}</button>
    </Dialog>}
    {modal==='past' && chapter && past && api.books.readChapterPage &&
      <PageReader row={chapter} read={api.books.readChapterPage} history={past} root={status?.root??''}
        error={error} close={()=>panel('history')}/>}
    {modal==='history' && chapter && <Dialog title={w.history} close={close}>
      {s.revisions.map(r=><div className="m-row" key={r.revision}>
        <button className="m-list"  disabled={!!s.busy || r.revision>=chapter.revision}
        onClick={()=>{if(window.confirm(w.restore+'?')){s.onRestoreRevision(r);close()}}}>
        <span>{w.revision} {r.revision} · {r.source}<small>{r.at}</small></span>{w.restore}
      </button>
        {api.books.pageWriter?.()&&api.books.readChapterPage&&r.revision<chapter.revision&&
          <button className="m-outline" onClick={()=>{previewPast(r.revision);panel('past')}}>{w.pagePreview}</button>}
      </div>)}{!s.revisions.length && (s.chapterParts.revisions==='loading'?w.loading:
        s.chapterParts.revisions==='failed'?w.snapshotChanging:w.empty)}{error}
    </Dialog>}
    {modal==='drafts' && chapter && <Dialog title={w.candidates} close={close} wide>
      {!s.drafts.length&&!s.previews.length&&<small>{s.chapterParts.drafts==='loading'?w.loading:s.busy?w.thinking:w.empty}</small>}
      {s.chapterParts.drafts==='failed'&&<p role="alert">{w.snapshotChanging}</p>}
      {s.previews.length>0&&api.books.readProposalPage&&<ProposalPages current={s.content} rows={s.previews}
        read={api.books.readProposalPage} full={s.openProposal} pending={!!s.busy||s.chapterParts.drafts==='loading'}/>}
      {s.drafts.map((d)=>{
        const allowed = reviewEligibility(chapter,d)
        const editable = allowed.apply && !s.unverified.has(d.id) && d.revisionScope!=='source' && !s.saveReview &&
          !s.chapterParts.drafts && s.content===chapter.content
        return <section key={d.id} className="m-stack">
          <div className="m-row"><b>{w.review} · {d.createdAt}</b><span className="m-fill"/>
            {editable ? <button className="m-solid" disabled={!!s.busy} onClick={()=>{s.decideDraft(d,'apply');close()}}>{w.use}</button>
              : <small>{w.oldDraft}</small>}</div>
          <ReviewColumns current={s.content} other={d.content} label={w.review}/>
        </section>
      })}{error}
    </Dialog>}
    {s.saveReview && modal==='conflict' && <Dialog title={w.conflict} close={close} wide>
      {s.saveReview.latest
        ? <ReviewColumns current={s.content} other={s.saveReview.latest.content} label={w.disk}/>
        : <p role="status">{document.documentElement.dataset.platform==='darwin'?w.macReviewPending:w.diskUnverified}</p>}
      <button className="m-outline" onClick={()=>download((chapter?.title ?? w.current)+'.md',s.content)}>{w.export}</button>
      {s.saveReview.latest && <button onClick={() => {
        const check=s.saveReview
        if(check?.latest&&s.acceptReview(check)){s.updateContent(check.latest.content);close()}
      }}>{w.reload}</button>}
    </Dialog>}
  </>
}

type PageWrite = NonNullable<import('../writing/useChapterSession.ts').ChapterSessionServices['writeChapterPage']>

function PageReader({ row, read, initial, open, close, error, history=0, save, root, saved }:{
  row:ChapterMeta;read:PageRead;initial?:PagePreview|undefined;open?(row:ChapterMeta):void;close():void
  error:React.ReactNode;history?:number;save?:PageWrite|undefined;root:string
  saved?(chapter:ChapterMeta):void
}){
  const { w }=useDesk()
  const [index,go]=useState(initial?.part.index??0)
  const [part,show]=useState(initial?.part)
  const [failed,fail]=useState(false)
  const [retry,reload]=useState(0)
  const [draft,edit]=useState<string>()
  const [recovery,hold]=useState<HeldPage>()
  const [blocked,block]=useState(false)
  const [readyToEdit,enable]=useState(false)
  const [saving,wait]=useState(false)
  const [message,report]=useState('')
  const busy=useRef(false)
  const composing=useRef(false)
  const previous=useRef<string|undefined>(undefined)
  const mounted=useRef(true)
  const dirty=useRef(false)
  const editing=draft!==undefined
  const mac=document.documentElement.dataset.platform==='darwin'
  const [marked,preview]=useState<string|null>(null)
  const deferred=useRef<number|undefined>(undefined)
  const discardMarked=()=>{
    if(!composing.current)return
    window.clearTimeout(deferred.current)
    composing.current=false
    preview(null)
  }
  useLayoutEffect(()=>{
    if(!editing)return
    const hide=()=>{if(document.hidden)discardMarked()}
    window.addEventListener('blur',discardMarked)
    window.addEventListener('pagehide',discardMarked)
    window.addEventListener('beforeunload',discardMarked)
    document.addEventListener('visibilitychange',hide)
    return ()=>{
      window.removeEventListener('blur',discardMarked)
      window.removeEventListener('pagehide',discardMarked)
      window.removeEventListener('beforeunload',discardMarked)
      document.removeEventListener('visibilitychange',hide)
      discardMarked()
    }
  },[editing,row.id,row.revision,index])
  const journal=!!save&&!history
  useEffect(()=>{
    mounted.current=true
    return ()=>{mounted.current=false}
  },[])
  useEffect(()=>addLeaveGuard(async()=>!busy.current&&!dirty.current),[])
  useEffect(()=>{
    if(!journal)return
    let active=true
    void pageJournal(root,row).then(state=>{
      if(!active)return
      previous.current=state.page?.token
      hold(state.page)
      block(state.full)
      enable(true)
      if(state.page?.revision===row.revision&&state.page.index>=0&&(!initial||state.page.index<=initial.part.last))go(state.page.index)
    },()=>{if(active)report(w.pageRisk)})
    return ()=>{active=false}
  },[journal,root,row,w.pageRisk,initial])
  // Recover a known section before requesting the default opening page.
  // An unavailable journal must never prevent a read-only preview.
  const [allowPreview,resumePreview]=useState(false)
  const locate=windowsDesktop()&&journal&&!initial&&!readyToEdit&&!message&&!allowPreview
  useEffect(()=>{
    if(!locate)return
    // Keep the normal one-read resume, but bound the blank wait if IndexedDB
    // is stalled. Editing still requires the journal and its ownership token.
    const fallback=window.setTimeout(()=>resumePreview(true),32)
    return ()=>window.clearTimeout(fallback)
  },[locate])
  useEffect(()=>{
    if(locate)return
    fail(false)
    if(part?.index===index&&part.revision===row.revision)return
    let current=true
    void loadPage(read,row,index,history).then(page=>{
      if(current)show(page.part)
    },()=>{if(current)fail(true)})
    return ()=>{current=false}
  },[row,index,read,retry,part,history,locate])
  const ready=part?.index===index&&part.revision===row.revision
  const matching=!!part&&!!recovery&&recovery.revision===row.revision&&
    recovery.index===part.index&&recovery.tag===part.tag
  const enqueue=(next?:HeldPage)=>{
    const task=pageJournal(root,row,next?{next}:{},previous)
    void task.catch(()=>{if(mounted.current)report(w.pageRisk)})
    return task
  }
  const change=(text:string)=>{
    if(!part?.tag||busy.current||text===draft)return
    edit(text)
    dirty.current=true
    void enqueue({token:crypto.randomUUID(),revision:row.revision,index,tag:part.tag,text})
  }
  const cancel=async()=>{
    if(busy.current||composing.current)return
    if((dirty.current||recovery)&&!window.confirm(w.pageLeave))return
    busy.current=true
    wait(true)
    try{
      if(dirty.current||recovery)await enqueue()
      dirty.current=false
      edit(undefined)
      hold(undefined)
      report('')
    }catch{report(w.pageRisk)}
    finally{busy.current=false;wait(false)}
  }
  const commit=async()=>{
    if(!save||!part?.tag||!ready||draft===undefined||draft===part.text||draft.length>65536||
        busy.current||composing.current||blocked)return
    busy.current=true
    wait(true)
    report('')
    try{
      // Make the local recovery durable before sending a command that might lose its reply.
      await enqueue({token:crypto.randomUUID(),revision:row.revision,index,tag:part.tag,text:draft})
      const result=await save(row.bookId,row.id,{baseRevision:row.revision,index,start:part.start,
        end:part.end,tag:part.tag,text:draft})
      const next=result.chapter
      if(next.id!==row.id||next.bookId!==row.bookId||next.createdAt!==row.createdAt||
          next.revision!==row.revision+1||result.start!==part.start||result.text!==draft)throw Error(w.saveFailed)
      try{await enqueue()}catch{ /* keep a newer or unconfirmed recovery for explicit review */ }
      dirty.current=false
      notifySave()
      if(mounted.current)saved?.(next)
    }catch{if(mounted.current)report(w.saveFailed)}
    finally{busy.current=false;if(mounted.current)wait(false)}
  }
  const leave=()=>{if(!busy.current&&!editing)close()}
  return <Dialog title={row.title+' · '+(history?w.revision+' '+history:editing?w.editPage:w.readParts)} close={leave} wide>
    {failed?<p role="alert">{w.snapshotChanging}<button onClick={()=>{fail(false);reload(n=>n+1)}}>{w.retry}</button></p>:
      !ready?<p>{w.loading}</p>:<>
        {!editing&&<div className="m-row">
          <button disabled={!index} onClick={()=>go(0)}>{w.chapterStart}</button>
          <button disabled={!index} onClick={()=>go(index-1)}>{w.prevPart}</button>
          <small>{index+1} / {part.last+1}</small>
          <input type="range" aria-label={w.readParts} min={0} max={part.last} value={index}
            onChange={e=>go(e.currentTarget.valueAsNumber)} className="m-fill"/>
          <button disabled={index===part.last} onClick={()=>go(index+1)}>{w.nextPart}</button>
          <button disabled={index===part.last} onClick={()=>go(part.last)}>{w.chapterEnd}</button>
        </div>}
        {editing?<textarea className="m-paper" rows={12} aria-label={w.editPage} value={marked??chapterField(draft).value}
          data-magua-page-editor={mac?'':undefined} readOnly={saving} onBlur={discardMarked}
          onKeyDownCapture={e=>{
            if(e.altKey||e.shiftKey||e.defaultPrevented)return
            if(mac?(!e.metaKey||e.ctrlKey):(!e.ctrlKey||e.metaKey))return
            const key=e.key.toLowerCase()
            const pending=composing.current||e.nativeEvent.isComposing||e.keyCode===229
            if(key!=='s'&&!(key==='f'&&pending))return
            e.preventDefault()
            e.stopPropagation()
            if(!pending&&!e.repeat&&document.activeElement===e.currentTarget)void commit()
          }}
          onCompositionStart={()=>{
            window.clearTimeout(deferred.current)
            composing.current=true
          }}
          onCompositionEnd={e=>{
            if(!composing.current)return
            const field=e.currentTarget
            if(e.data===''||document.hidden||document.activeElement!==field){discardMarked();return}
            const confirm=()=>{
              discardMarked()
              if(field.isConnected&&document.activeElement===field&&!document.hidden)
                change(chapterField(draft).change(field.value))
            }
            // Chromium may end a marked range synchronously just before blur.
            if(mac&&field.value===marked)deferred.current=window.setTimeout(confirm,0)
            else confirm()
          }}
          onChange={e=>{
            if(composing.current){preview(e.currentTarget.value);return}
            if((e.nativeEvent as InputEvent).isComposing)return
            change(chapterField(draft).change(e.currentTarget.value))
          }}/>:
          <p className="m-paper" key={index} style={{whiteSpace:'pre-wrap',maxHeight:'55vh',overflow:'auto'}}>{part.text}</p>}
        {editing?<div className="m-row">
          <button disabled={saving||draft===part.text||draft.length>65536} className="m-solid" onClick={()=>void commit()}>{w.savePage}</button>
          <button disabled={saving} onClick={()=>void cancel()}>{w.cancel}</button>
          <button onClick={()=>download(row.title+'.txt',draft)}>{w.export}</button>
          {draft.length>65536&&<small>{w.pageLimit}</small>}
        </div>:journal&&readyToEdit&&<>
          {blocked&&<small>{w.pageFullDraft}</small>}
          {recovery?<div className="m-row">
            <small>{matching?w.pageHeld:w.pageOlder}</small>
            {matching&&!blocked&&<button onClick={()=>{dirty.current=true;edit(recovery.text)}}>{w.restorePage}</button>}
            <button onClick={()=>download(row.title+'.txt',recovery.text)}>{w.export}</button>
            <button disabled={saving} onClick={()=>void cancel()}>{w.discard}</button>
          </div>:!blocked&&part.tag&&<button onClick={()=>edit(part.text)}>{w.editPage}</button>}
        </>}
      </>}
    {open&&!editing&&<button disabled={!ready||failed||saving||!!(recovery&&!blocked)} className="m-solid" onClick={()=>open(row)}>{w.openBook}</button>}
    {message&&<p role="alert">{message}</p>}{error}
  </Dialog>
}

type ProposalRead = NonNullable<import('../writing/useChapterSession.ts').ChapterSessionServices['readProposalPage']>
type Preview = Parameters<ProposalRead>[0]

function ProposalPages({current,rows,read,full,pending}:{
  current:string;rows:Preview[];read:ProposalRead;full(row:Preview):void;pending:boolean
}){
  const {w}=useDesk()
  const [selected,pick]=useState('')
  const row=rows.find(r=>r.id===selected)??rows.find(r=>r.status==='proposed')??rows[0]!
  const [position,go]=useState(0)
  const last=Math.max(0,Math.ceil(Math.max(current.length,row.size)/32768)-1)
  const page=Math.min(position,last)
  const [view,show]=useState<{row:Preview;page:number;data?:Awaited<ReturnType<ProposalRead>>}>()
  const [attempt,retry]=useState(0)
  const left=useMemo(()=>reviewPage(current,'',page).left,[current,page])
  useEffect(()=>{
    let live=true
    show(undefined)
    if(page*32768>=row.size&&page>0){
      show({row,page,data:{...row,total:row.size,index:page,start:row.size,end:row.size,text:''}})
      return
    }
    void read(row,page).then(data=>{
      if(!live)return
      const valid=data.bookId===row.bookId&&data.chapterId===row.chapterId&&data.id===row.id&&
        data.tag===row.tag&&data.revision===row.revision&&data.index===page&&data.total===row.size&&
        data.start>=0&&data.end<=row.size&&data.end-data.start===data.text.length&&data.text.length<=36864
      show(valid?{row,page,data}:{row,page})
    },()=>{if(live)show({row,page})})
    return ()=>{live=false}
  },[read,row,page,attempt])
  const ready=view?.row===row&&view.page===page
  const part=ready?view.data:undefined
  return <section className="m-stack">
    <div className="m-row">
      <select aria-label={w.candidates} value={row.id} onChange={e=>{pick(e.target.value);go(0)}}>
        {rows.map((item,i)=><option key={item.id} value={item.id}>{i+1} · {item.createdAt}</option>)}
      </select>
      <button disabled={pending||!part} onClick={()=>full(row)}>{w.checkProposal}</button>
    </div>
    <div className="m-row" data-review-page={page}>
      <small>{w.compareParts} · {page+1} / {last+1}</small>
      <button disabled={!page} onClick={()=>go(0)}>{w.chapterStart}</button>
      <button disabled={!page} onClick={()=>go(page-1)}>{w.prevPart}</button>
      <input type="range" min={0} max={last} aria-label={w.compareParts} value={page}
        onChange={e=>go(e.currentTarget.valueAsNumber)} className="m-fill"/>
      <button disabled={page===last} onClick={()=>go(page+1)}>{w.nextPart}</button>
      <button disabled={page===last} onClick={()=>go(last)}>{w.chapterEnd}</button>
    </div>
    {!ready?<small>{w.loading}</small>:!part?<p role="alert">{w.snapshotChanging}
      <button onClick={()=>retry(n=>n+1)}>{w.retry}</button></p>:
      <div className="m-duo" key={row.id+':'+page}>
        <article><small>{w.current} · {current.length<=page*32768?current.length:left.start} / {current.length}</small>
          <p>{current.length>page*32768?left.visible:''}</p></article>
        <article><small>{w.review} · {part.start}–{part.end} / {part.total}</small><p>{part.text}</p></article>
      </div>}
  </section>
}

function ReviewColumns({ current, other: compared, label }:{ current:string; other:string | undefined; label:string }) {
  const { w } = useDesk()
  const other = compared ?? ''
  const [page,go] = useState(0)
  const sliced = Math.max(current.length,other.length)>=largeChapter
  useEffect(()=>go(0),[current,other])
  const view = useMemo(()=>sliced ? reviewPage(current,other,page) : null,[sliced,current,other,page])
  const column = (title:string, text:string, part?:ReturnType<typeof reviewPage>['left'], missing=false) => {
    const visible = part ? part.visible : text
    // An unread version is not an empty manuscript. Keep status outside the prose.
    const hint = !visible && (missing ? w.macReviewPending : text ? w.chapterEnd : w.noText)
    return <article>
      <small>{title}{part && !missing && <> · {part.start}–{part.end} / {text.length}</>}</small>
      {hint ? <small role="status">{hint}</small> : <p>{visible}</p>}
    </article>
  }
  return <>
    {view && <div className="m-row" data-review-page={view.page} style={{flexWrap:'wrap'}}>
      <small>{w.compareParts} · {view.page+1} / {view.last+1}</small>
      <button disabled={!view.page} onClick={()=>go(0)}>{w.chapterStart}</button>
      <button disabled={!view.page} onClick={()=>go(view.page-1)}>{w.prevPart}</button>
      <input type="range" aria-label={w.compareParts} min={0} max={view.last} value={view.page}
        onChange={e=>go(e.currentTarget.valueAsNumber)} className="m-fill"/>
      <button disabled={view.page===view.last} onClick={()=>go(view.page+1)}>{w.nextPart}</button>
      <button disabled={view.page===view.last} onClick={()=>go(view.last)}>{w.chapterEnd}</button>
    </div>}
    <div className="m-duo" key={view?.page}>
      {column(w.current,current,view?.left)}
      {column(label,other,view?.right,compared===undefined)}
    </div>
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

function NovelRoom(room: BookRoom & {
  landing: PagePreview|undefined;launch:CoverAction|undefined;openPage(row:ChapterMeta,action?:CoverAction,after?:string):void
  observeTools(open:boolean):void;writing:boolean;cover():void;hit:TextTarget|undefined }) {
  const { s,book,panel,edit,writing,cover }=room
  const { page }=useDesk()
  const { api,w,go,intent } = useDesk()
  const localImport=api.mode==='novel'&&!!book?.sourceHash
  const [focus,hide] = useState(false)
  const [more,menu] = useState(false)
  const { observeTools } = room
  useEffect(()=>{
    if(!more||!desktopEditor()||api.mode!=='novel')return
    observeTools(true)
    return ()=>observeTools(false)
  },[more,observeTools,api.mode])
  const [question,seed] = useState(room.launch && 'question' in room.launch ? room.launch.question : '')
  const [talk,discuss] = useState(intent.action==='talk'||!!(room.launch&&'question' in room.launch))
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
      const complete=history.edit(content,slice,shown,next,caret,typing?performance.now():undefined,chars)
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
    if(room.landing){room.openPage(room.landing.row,{trial:view});return}
    if(!chapter) {panel(book?'newChapter':'newBook');return}
    hide(false)
    trial.begin(view)
  }
  const initialTrial=useRef(room.launch&&'trial' in room.launch?room.launch.trial:undefined)
  useEffect(()=>{
    if(!writing||!chapter||trial.busy||!initialTrial.current)return
    const requested=initialTrial.current
    initialTrial.current=undefined
    start(requested)
  },[writing,trial.busy,chapter?.id])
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
  const resume=()=>{if(room.landing)room.openPage(room.landing.row);else if(chapter)edit();else panel(book?'newChapter':'newBook')}
  const send=(q:string)=>{if(room.landing){room.openPage(room.landing.row,{question:q});return}trial.back();seed(q);discuss(true);hide(false);resume()}
  const first = book?.title ?? w.emptyBook
  const latest = chapter?.title ?? room.landing?.row.title ?? (book ? w.newChapter : w.emptySub)
  const marked = s.drafts.filter(d=>d.status==='proposed').length + s.previews.filter(d=>d.status==='proposed').length
  const dirty=!!chapter && chapter.content!==content
  const chars=useMemo(()=>{
    if(!writing)return 0
    if(!dirty&&chapter)return chapter.wordCount
    const local=win&&slice?history.wordCount(content):undefined
    if(local!==undefined)return local
    return desktopEditor()&&chapter?editedWords(chapter.content,chapter.wordCount,content):countWords(content)
  },[content,writing,dirty,chapter?.wordCount,chapter?.content,win,slice,history])
  const preview=useMemo(()=>writing ? chapterTail(content,1,150) :
    chapterTail(room.landing?.tail??room.landing?.part.text??content,2,480),[content,writing,room.landing])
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
            <Icon name="pen"/>{chapter||room.landing?w.openBook:w.beginWriting}<Icon name="arrow"/></button>
          {(chapter||room.landing) && <Tool icon="time" name={w.lookBack} run={()=>panel('recap')} label/>}</div>
        </div>
      </section>
      <section className="m-brief">
        <div className="m-row"><i className="m-mark"/><b>{w.brand}</b><span className="m-fill">{w.thinkSub}</span></div>
        <CoverPrompt latest={latest} send={send} open={panel} hasChapter={!!chapter||!!room.landing}/>
        <div className="m-tags">
          <Tool icon="branch" label name={w.plot} run={()=>room.landing?room.openPage(room.landing.row,undefined,'decision'):chapter ? panel('decision'):resume()}/>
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
        <Tool icon="undo" name={win && (s.undo?.source==='undo'||s.undo?.source==='redo')?api.t('undoStepChange'):w.undo}
          disabled={!s.undo?.canUndo || dirty} label run={()=>{menu(false);s.onUndoAgent(1)}}/>
        <Tool icon="sheet" name={w.export+' Markdown'} label run={()=>download(chapter.title+'.md','# '+chapter.title+'\n\n'+content)}/>
        {win && s.undo?.canUndoAuthor && <Tool icon="undo" name={api.t('undoAuthorChange')}
          disabled={dirty||!!s.busy||!!s.saveReview||s.hasRevision||recovery.locked}
          label run={()=>{menu(false);s.onUndoAuthor()}}/>}
        {win && s.redo?.canRedo && <Tool icon="time" name={api.t('redoAgentChange')}
          disabled={dirty||!!s.busy||!!s.saveReview||s.hasRevision||recovery.locked}
          label run={()=>{menu(false);s.onRedoAgent()}}/>}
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
