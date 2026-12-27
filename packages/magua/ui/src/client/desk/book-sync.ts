/** Translate the active desktop library through its normal revision-aware RPCs.
 * The index contains links, revision counters and phone annotations. It never stores a second manuscript.
 */
import type { DeskProps } from './Foundation.tsx'
import { macSyncIndex } from './mac-sync-index.ts'
import { windowsSyncIndex } from './windows-sync-index.ts'
import { librarySignature, type WindowsPolling } from './windows-book-sync.ts'

type Library = Pick<DeskProps['books'],'listBooks'|'createBook'|'listChapters'|'readChapter'|'createChapter'|'writeChapter'|'renameChapter'>
type Reference = {book:string;bytes:number;length:number;hash:string;text:string}
type Hint = {stamp:string;bytes:number;length:number}
type Unit = { id:string; name:string; text:string|null; notes:string; revision:number;history:string[] }
type Project = { id:string; title:string; current:string; units:Unit[] }
type RecordSet = { mode:'novel';reuse?:Record<string,Reference>; windowsAutomatic?:boolean; records:Project[]; online?:{ rev:number;hashes:Record<string,string> }; resume?:{ book:string;unit:string;revision:number;cursor:number }|null }
type Result = { next:RecordSet; updated:boolean; conflict:boolean; retry?:boolean }
type Receipt = { title:string; fingerprint:string; fork:boolean }
type Link = { remote:string; base:number; revision:number; notes:string; receiving?:Receipt }
type Destination = { book:string;id:string;revision:number;content:string|null;title:string }
type Index = {
  version:1
  hints?:Record<string,Hint>
  online?:RecordSet['online']
  titles:Record<string,string>
  units:Record<string,Link>
  creating?:{book:string;ticket:string;link:Link}
  cursor?:RecordSet['resume']
}
export type Exchange = (data:RecordSet)=>Promise<Result|{need:string[]}|null>
type Local = Pick<Storage,'getItem'|'setItem'>
const chapterKey=(id:string)=>'magua.author.chapter.'+id
const indexKey='magua.author.sync.v1'
const wire=(id:string)=>{
  const value=id.replaceAll('-','')
  if(!/^[a-f0-9]{32}$/.test(value))throw Error('invalid-id')
  return value
}
function indexFor(saved:string|null):Index{
  if(!saved)return { version:1,titles:{},units:{} }
  const data=JSON.parse(saved) as Index
  if(data?.version!==1||!data.units||!data.titles)throw Error('invalid-index')
  return data
}
// A new chapter needs two RPCs. Recognize a committed write even if its reply was lost.
async function fingerprint(text:string) {
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))
  return btoa(String.fromCharCode(...new Uint8Array(digest)))
}

function checkSize(records:Project[],resume:RecordSet['resume'],windows:boolean,large:boolean){
  const limit=(large?24:8)*1024*1024
  if(windows){
    // JSON can escape one UTF-16 code unit into at most six ASCII bytes.
    // Already serialized metadata needs at most three UTF-8 bytes per code unit.
    // Most novels fit this conservative bound without a second copy of the prose.
    let prose=0
    const books=records.map(book=>({
      ...book,units:book.units.map(({id,name,text,notes,revision})=>{
        if(text===null)throw Error('missing-projection')
        prose+=text.length
        return {id,name,text:'',notes,revision}
      }),
    }))
    if(prose*6+JSON.stringify({mode:'novel',books,resume}).length*3<=limit)return
  }
  // Count the data encrypted for the server. The local revision index grows after the first upload.
  const books=records.map(book=>({
    ...book,units:book.units.map(({id,name,text,notes,revision})=>({id,name,text,notes,revision})),
  }))
  if(new TextEncoder().encode(JSON.stringify({mode:'novel',books,resume})).length>limit)throw Error('limit')
}

async function desktopCheckpoint(store:Local){
  return await windowsSyncIndex(store,indexKey)??await macSyncIndex(store,indexKey)
}

type Input={ pages?:boolean; large?:boolean; windows?:WindowsPolling; books:Library;rename:DeskProps['files']['renameBook'];store:Local; exchange:Exchange; canApply:()=>boolean; sessionActive?:()=>boolean }
/**
 * Send saved revisions only. Changed or interrupted receives leave the previous online revision in place.
 * @param input - Active novel library, partition storage, account exchange and editor guard.
 * @returns The local outcome. A conflict needs a second exchange to publish both copies.
 */
export async function syncBooks(input:Input) {
  return exchangeLibrary(input,new Set<string>())
}

async function exchangeLibrary(input:Input,required:Set<string>):Promise<'waiting'|'synced'|'conflict'|'retry'|'updated'> {
  const {books,rename,store,exchange,canApply,windows,large=false,pages=false}=input
  // The shelf catalogue and the local receipt are independent reads. Keep
  // all chapter reads behind the durable recovery checkpoint.
  const [durable,catalogue]=await Promise.all([
    desktopCheckpoint(store),windows?books.listBooks():undefined,
  ])
  // A paused or closed account must not consume a position or checkpoint
  // from a late response. The editor may still upload while away from home.
  const activeSession=()=>input.sessionActive?.()??true
  if(!activeSession())return 'waiting'
  const localIndex=indexFor(store.getItem(indexKey))
  const checkpoint=durable?.initial ? indexFor(durable.initial) : undefined
  // Keep upgrades from a newer legacy receipt. On equal revisions the strict
  // transaction may also contain a pending local chapter creation ticket.
  const index=checkpoint&&(checkpoint.online?.rev??0)>=(localIndex.online?.rev??0) ? checkpoint : localIndex
  const save=async()=>{
    if(!activeSession())throw Error('changed')
    const value=JSON.stringify(index)
    if(durable)await durable.write(value)
    if(!activeSession())throw Error('changed')
    if(!durable||store.getItem(indexKey)!==value)store.setItem(indexKey,value)
  }
  if(durable)await save()
  const records:Project[]=[]
  const hints:Record<string,Hint>={}
  const reuse:Record<string,Reference>={}
  const titles=new Map<string,string>()
  const units=new Map<string,Destination>()
  const forks=new Map<string,Destination[]>()
  const received=new Map<string,Link>()
  const forkKey=(book:string,title:string,digest:string,notes:string,revision:number)=>
    JSON.stringify([book,title,digest,notes,revision])
  const active=store.getItem('magua.selectedBook')
  const activeUnit=active&&store.getItem(chapterKey(active))
  const activeCursor=activeUnit&&store.getItem('magua.author.position.'+activeUnit)
  // Only a deliberate move in the editor opts out of passive polling.
  // Retain the exact local token through offline retries and cold starts.
  const keyPosition='magua.author.handoff.v1'
  const token=store.getItem(keyPosition)
  const handoff=!!active&&!!activeUnit&&token===JSON.stringify([active,activeUnit,activeCursor])
  // A completed request may only acknowledge the position captured with
  // its catalogue. A newer explicit move needs a fresh catalogue and reply.
  const newerPosition=()=>{
    const current=store.getItem(keyPosition)
    return !!current&&current!==token
  }
  const acknowledged=()=>{
    if(handoff&&store.getItem(keyPosition)===token)store.setItem(keyPosition,'')
  }
  let resume:RecordSet['resume']=null
  const all=catalogue??await books.listBooks()
  const signature=windows ? librarySignature(all) : ''
  if(!handoff&&windows?.allowProbe&&index.online&&!index.creating&&
    !Object.values(index.units).some(link=>link.receiving)&&windows.watch.matches(signature,index.online.rev)){
    const rev=await windows.probe(index.online.rev)
    if(!activeSession())return 'waiting'
    // A save or reconnect can invalidate the catalogue while this probe
    // is waiting. The server only confirmed the old revision.
    if(newerPosition()||!windows.watch.matches(signature,index.online.rev))return 'retry'
    if(rev===index.online.rev)return 'synced'
    if(!canApply())return 'waiting'
  }
  windows?.watch.invalidate()
  const defer=pages&&index.online&&!index.creating&&!Object.values(index.units).some(link=>link.receiving)
  for(const book of all){
    // A pinned original or archived work cannot enter the account projection.
    if(book.archived||book.sourceHash)continue
    const list=await books.listChapters(book.id)
    if(!list.length)continue
    const id=index.titles[book.id]??wire(book.id)
    if(titles.has(id))throw Error('duplicate-book')
    titles.set(id,book.id)
    const selected=store.getItem(chapterKey(book.id))
    const chapters:Unit[]=[]
    let current=''
    for(const meta of list){
      const prior=index.units[meta.id]
      const remote=prior?.remote??wire(meta.id)
      const number=prior?prior.revision+Math.max(0,meta.revision-prior.base):meta.revision
      const previous=index.hints?.[remote]
      const stamp=pages&&meta.updatedAt?await fingerprint(JSON.stringify([
        id,book.id,meta.id,meta.updatedAt,meta.revision,meta.title,number,prior?.notes??'',
      ])):''
      const hash=index.online?.hashes[remote]
      const text=index.online?.hashes[remote+':text']
      if(defer&&stamp&&previous?.stamp===stamp&&hash&&text&&!required.has(remote)&&
         Number.isSafeInteger(previous.bytes)&&previous.bytes>0&&Number.isSafeInteger(previous.length)&&previous.length>=0){
        if(units.has(remote))throw Error('duplicate-chapter')
        hints[remote]=previous
        reuse[remote]={book:id,bytes:previous.bytes,length:previous.length,hash,text}
        units.set(remote,{book:book.id,id:meta.id,title:meta.title,revision:meta.revision,content:null})
        chapters.push({id:remote,name:meta.title,text:null,notes:prior?.notes??'',revision:number,history:[]})
        if(selected===meta.id){
          current=remote
          if(active===book.id){
            const pos=Number(store.getItem('magua.author.position.'+meta.id))
            resume={book:id,unit:remote,revision:number,cursor:Number.isSafeInteger(pos)?Math.max(0,Math.min(pos,previous.length)):0}
          }
        }
        continue
      }
      const ch=await books.readChapter(book.id,meta.id,'settle')
      if(ch.bookId!==book.id||ch.id!==meta.id||ch.revision!==meta.revision)throw Error('changed')
      const pending=index.creating
      if(pending&&pending.book===book.id&&pending.ticket&&pending.ticket===ch.syncReceipt&&!index.units[ch.id]){
        // The Host saved the chapter but its reply never arrived. A matching title alone is unsafe.
        index.units[ch.id]=pending.link
        delete index.creating
        await save()
      }
      const link=index.units[ch.id]
      const key=link?.remote??wire(ch.id)
      if(units.has(key))throw Error('duplicate-chapter')
      const dest={ book:book.id,id:ch.id,revision:ch.revision,content:ch.content,title:ch.title }
      units.set(key,dest)
      let revision=link ? link.revision+Math.max(0,ch.revision-link.base) : ch.revision
      const receipt=link?.receiving
      if(receipt&&ch.title===receipt.title){
        const placeholder=ch.revision===link.base&&ch.content===''
        const delivered=ch.revision===link.base+1&&await fingerprint(ch.content)===receipt.fingerprint
        if(receipt.fork&&(placeholder||delivered)){
          // A replay allocates a fresh wire id for a conflict. Reuse the local copy only once.
          const pending=forkKey(book.id,ch.title,receipt.fingerprint,link.notes,link.revision)
          const matches=forks.get(pending)??[]
          matches.push(dest)
          forks.set(pending,matches)
          continue
        }
        if(placeholder)continue
        if(delivered)revision=link.revision
      }
      const row={id:key,name:ch.title,text:ch.content,notes:link?.notes??'',revision}
      chapters.push({...row,history:[]})
      if(stamp&&meta.updatedAt===ch.updatedAt&&meta.title===ch.title&&number===revision&&key===remote)
        hints[key]={stamp,bytes:new TextEncoder().encode(JSON.stringify(row)).length,length:ch.content.length}
      if(selected===ch.id){
        current=key
        if(active===book.id){
          const cursor=Number(store.getItem('magua.author.position.'+ch.id))
          resume={ book:id,unit:key,revision,cursor:Number.isSafeInteger(cursor)?Math.max(0,Math.min(cursor,ch.content.length)):0 }
        }
      }
    }
    if(chapters.length)records.push({ id,title:book.title,current:current||chapters.at(-1)?.id||'',units:chapters })
  }
  // Neither an archive nor a failed/partial scan is permission to erase phone data.
  for(const key of Object.keys(index.online?.hashes??{})){
    const id=key.split(':',1)[0]!
    if(id!=='resume'&&!titles.has(id)&&!units.has(id))throw Error('missing-projection')
  }
  if(newerPosition())return 'retry'
  const payload:RecordSet={ mode:'novel',records,resume,...(index.online?{ online:index.online }:{}) }
  if(windows&&!(handoff&&resume))payload.windowsAutomatic=true
  if(!pages)checkSize(records,resume,!!windows,large)
  if(Object.keys(reuse).length)payload.reuse=reuse
  if(!activeSession())return 'waiting'
  const result=await exchange(payload)
  if(!activeSession())return 'waiting'
  if(result&&'need' in result){
    if(!canApply())return 'waiting'
    if(!result.need.length||result.need.some(id=>!reuse[id]))throw Error('invalid-response')
    // A concurrent writer changed a deferred chapter. Read only those chapters
    // before merging. Under repeated contention fall back to the full scan.
    return exchangeLibrary(input,new Set(required.size?[...required,...Object.keys(reuse)]:result.need))
  }
  if(!result){
    if(pages&&index.online&&JSON.stringify(index.hints)!==JSON.stringify(hints)){
      index.hints=hints
      await save()
    }
    if(newerPosition())return 'retry'
    if(!activeSession())return 'waiting'
    if(index.online&&resume)acknowledged()
    if(index.online)windows?.watch.confirm(signature,index.online.rev)
    return 'synced'
  }
  const { next }=result
  if(!next.online||next.mode!=='novel')throw Error('invalid-response')
  if(result.updated){
    if(!canApply())return 'waiting'
    const guard=()=>{if(!activeSession()||!canApply())throw Error('changed')}
    // A later catalog row must not override a validated writing position.
    // Stage navigation until every chapter has actually reached disk.
    const selected=new Map<string,string>()
    let writing:{book:string;unit:string;cursor:number}|undefined
    function remember(project:Project,chapter:Unit,local:string,id:string,length:number){
      if(chapter.id===project.current)selected.set(local,id)
      const mark=next.resume
      if(mark?.book===project.id&&mark.unit===chapter.id&&mark.revision===chapter.revision&&
         Number.isSafeInteger(mark.cursor)&&mark.cursor>=0&&mark.cursor<=length)
        writing={book:local,unit:id,cursor:mark.cursor}
    }
    for(const project of next.records){
      guard()
      let local=titles.get(project.id)
      if(!local){
        const existing=Object.keys(index.titles).find(k=>index.titles[k]===project.id)
        if(existing&&all.some(b=>b.id===existing&&(b.archived||b.sourceHash)))continue
        local=existing&&all.some(b=>b.id===existing)?existing:(await books.createBook(project.title)).id
        index.titles[local]=project.id
        titles.set(project.id,local)
        await save()
      }else{
        const before=all.find(b=>b.id===local)
        if(before&&before.title!==project.title){
          const latest=(await books.listBooks()).find(b=>b.id===local)
          if(!latest||latest.title!==before.title||latest.archived||latest.sourceHash)throw Error('changed')
          guard()
          await rename(local,project.title)
        }
      }
      index.titles[local]=project.id
      for(const chapter of project.units){
        guard()
        const known=units.get(chapter.id)
        if(known&&known.book!==local)throw Error('wrong-book')
        if(chapter.text===null){
          if(!known||known.content!==null||!reuse[chapter.id]||known.title!==chapter.name||
             next.online.hashes[chapter.id]!==reuse[chapter.id]?.hash)throw Error('invalid-response')
          received.set(known.id,{remote:chapter.id,base:known.revision,revision:chapter.revision,notes:chapter.notes})
          remember(project,chapter,local,known.id,reuse[chapter.id]!.length)
          continue
        }
        if(known?.content===null)throw Error('invalid-response')
        let dest=known
        if(!dest){
          const fork=result.conflict&&!next.online.hashes[chapter.id]
          const digest=await fingerprint(chapter.text)
          const key=forkKey(local,chapter.name,digest,chapter.notes,chapter.revision)
          if(fork)dest=forks.get(key)?.shift()
          if(!dest){
            guard()
            // Persist the intent first. Only the Host decides the local id and writes the chapter file.
            const ticket=crypto.randomUUID()
            const link={ remote:chapter.id,base:1,revision:chapter.revision,notes:chapter.notes,
              receiving:{title:chapter.name,fingerprint:digest,fork} }
            index.creating={book:local,ticket,link}
            await save()
            guard()
            const created=await books.createChapter(local,chapter.name,ticket)
            dest={ id:created.id,book:local,title:created.title,revision:created.revision,content:created.content }
            link.base=created.revision
            link.receiving.title=created.title
            index.units[dest.id]=link
            delete index.creating
            await save()
          }
        }
        if(dest.title!==chapter.name||dest.content!==chapter.text){
          guard()
          let live=await books.readChapter(local,dest.id,'settle')
          if(live.revision!==dest.revision||live.title!==dest.title||live.content!==dest.content)throw Error('changed')
          if(live.content!==chapter.text){
            guard()
            live=await books.writeChapter(local,dest.id,chapter.text,live.revision)
            if(live.content!==chapter.text||live.id!==dest.id||live.bookId!==local)throw Error('unconfirmed')
          }
          if(live.title!==chapter.name){
            guard()
            live=await books.renameChapter(local,dest.id,chapter.name)
          }
          dest.revision=live.revision
        }
        guard()
        received.set(dest.id,{ remote:chapter.id,base:dest.revision,revision:chapter.revision,notes:chapter.notes })
        remember(project,chapter,local,dest.id,chapter.text.length)
      }
    }
    guard()
    if(!newerPosition()&&active===store.getItem('magua.selectedBook')&&
       (!active||activeUnit===store.getItem(chapterKey(active)))&&
       (!activeUnit||activeCursor===store.getItem('magua.author.position.'+activeUnit))){
      if(writing){
        selected.set(writing.book,writing.unit)
        store.setItem('magua.author.position.'+writing.unit,String(writing.cursor))
      }
      for(const [book,unit] of selected)store.setItem(chapterKey(book),unit)
      if(writing)store.setItem('magua.selectedBook',writing.book)
    }
  }
  // If the other device changed again, keep any already written fork for the next upload.
  let retry=result.retry
  for(const dest of [...forks.values()].flat()){
    if(dest.content){
      delete index.units[dest.id]!.receiving
      retry=true
    }
  }
  // Commit completed links with the server revision, never in the middle of another chapter's receive.
  for(const [id,link] of received)index.units[id]=link
  if(pages){
    // Only a confirmed upload, or a reference matching the remote catalog,
    // may seed a future sparse read. Never skip an unacknowledged local edit.
    if(result.updated)for(const key of Object.keys(hints)){
      if(!reuse[key]||reuse[key].hash!==next.online.hashes[key])delete hints[key]
    }
    index.hints=hints
  }else delete index.hints
  index.online=next.online
  await save()
  if(!activeSession())return 'waiting'
  if(result.conflict)return 'conflict'
  if(retry||newerPosition())return 'retry'
  if(resume)acknowledged()
  if(!result.updated)windows?.watch.confirm(signature,next.online.rev)
  return result.updated?'updated':'synced'
}
