/** Translate the active desktop library through its normal revision-aware RPCs.
 * The index contains links, revision counters and phone annotations. It never stores a second manuscript.
 */
import type { DeskProps } from './Foundation.tsx'

type Library = Pick<DeskProps['books'],'listBooks'|'createBook'|'listChapters'|'readChapter'|'createChapter'|'writeChapter'|'renameChapter'>
type Unit = { id:string; name:string; text:string; notes:string; revision:number;history:string[] }
type Project = { id:string; title:string; current:string; units:Unit[] }
type RecordSet = { mode:'novel'; records:Project[]; online?:{ rev:number;hashes:Record<string,string> }; resume?:{ book:string;unit:string;revision:number;cursor:number }|null }
type Result = { next:RecordSet; updated:boolean; conflict:boolean; retry?:boolean }
type Link = { remote:string; base:number; revision:number; notes:string }
type Index = {
  version:1
  online?:RecordSet['online']
  titles:Record<string,string>
  units:Record<string,Link>
  cursor?:RecordSet['resume']
}
export type Exchange = (data:RecordSet)=>Promise<Result|null>
type Local = Pick<Storage,'getItem'|'setItem'>
const chapterKey=(id:string)=>'magua.author.chapter.'+id
const indexKey='magua.author.sync.v1'
const wire=(id:string)=>{
  const value=id.replaceAll('-','')
  if(!/^[a-f0-9]{32}$/.test(value))throw Error('invalid-id')
  return value
}
function indexFor(store:Local):Index{
  const saved=store.getItem(indexKey)
  if(!saved)return { version:1,titles:{},units:{} }
  const data=JSON.parse(saved) as Index
  if(data?.version!==1||!data.units||!data.titles)throw Error('invalid-index')
  return data
}
type Input={ books:Library;rename:DeskProps['files']['renameBook'];store:Local; exchange:Exchange; canApply:()=>boolean }
export async function syncBooks({ books,rename,store,exchange,canApply }:Input) {
  const index=indexFor(store)
  const save=()=>store.setItem(indexKey,JSON.stringify(index))
  const records:Project[]=[]
  const titles=new Map<string,string>()
  const units=new Map<string,{ book:string;id:string;revision:number;content:string;title:string }>()
  const active=store.getItem('magua.selectedBook')
  let resume:RecordSet['resume']=null
  const all=await books.listBooks()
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
      const ch=await books.readChapter(book.id,meta.id,'settle')
      if(ch.bookId!==book.id||ch.id!==meta.id||ch.revision!==meta.revision)throw Error('changed')
      const link=index.units[ch.id]
      const key=link?.remote??wire(ch.id)
      if(units.has(key))throw Error('duplicate-chapter')
      const revision=link ? link.revision+Math.max(0,ch.revision-link.base) : ch.revision
      units.set(key,{ book:book.id,id:ch.id,revision:ch.revision,content:ch.content,title:ch.title })
      chapters.push({ id:key,name:ch.title,text:ch.content,notes:link?.notes??'',revision,history:[] })
      if(selected===ch.id){
        current=key
        if(active===book.id){
          const cursor=Number(store.getItem('magua.author.position.'+ch.id))
          resume={ book:id,unit:key,revision,cursor:Number.isSafeInteger(cursor)?Math.max(0,Math.min(cursor,ch.content.length)):0 }
        }
      }
    }
    records.push({ id,title:book.title,current:current||chapters.at(-1)?.id||'',units:chapters })
  }
  // Neither an archive nor a failed/partial scan is permission to erase phone data.
  for(const key of Object.keys(index.online?.hashes??{})){
    const id=key.split(':',1)[0]!
    if(id!=='resume'&&!titles.has(id)&&!units.has(id))throw Error('missing-projection')
  }
  const payload:RecordSet={ mode:'novel',records,resume,...(index.online?{ online:index.online }:{}) }
  if(new TextEncoder().encode(JSON.stringify(payload)).length>8*1024*1024)throw Error('limit')
  const result=await exchange(payload)
  if(!result)return 'synced'
  const { next }=result
  if(!next.online||next.mode!=='novel')throw Error('invalid-response')
  if(result.updated){
    if(!canApply())return 'waiting'
    const guard=()=>{if(!canApply())throw Error('changed')}
    for(const project of next.records){
      guard()
      let local=titles.get(project.id)
      if(!local){
        const existing=Object.keys(index.titles).find(k=>index.titles[k]===project.id)
        if(existing&&all.some(b=>b.id===existing&&(b.archived||b.sourceHash)))continue
        local=existing&&all.some(b=>b.id===existing)?existing:(await books.createBook(project.title)).id
        index.titles[local]=project.id
        titles.set(project.id,local)
        save()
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
        let dest=known
        if(!dest){
          const created=await books.createChapter(local,chapter.name)
          dest={ id:created.id,book:local,title:created.title,revision:created.revision,content:created.content }
          index.units[dest.id]={ remote:chapter.id,base:dest.revision,revision:chapter.revision,notes:chapter.notes }
          save()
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
        index.units[dest.id]={ remote:chapter.id,base:dest.revision,revision:chapter.revision,notes:chapter.notes }
        if(chapter.id===project.current)store.setItem(chapterKey(local),dest.id)
        if(next.resume?.book===project.id&&next.resume.unit===chapter.id){
          store.setItem('magua.selectedBook',local)
          store.setItem(chapterKey(local),dest.id)
          store.setItem('magua.author.position.'+dest.id,String(next.resume.cursor))
        }
      }
    }
  }
  index.online=next.online
  save()
  return result.conflict?'conflict':result.retry?'retry':result.updated?'updated':'synced'
}
