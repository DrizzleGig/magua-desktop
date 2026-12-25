import { useEffect, useRef, useState, type Ref } from 'react'
import type { BookSearchResult } from '@magua/novel-core/types'
import { useDesk } from './Foundation.tsx'
import { runLeaveGuard } from '../workspace/leave-guard.ts'

export type TextTarget = { chapterId:string; offset:number; query:string }

/** Search one saved book on demand. The parent keys this component by book and literal query. */
export function BookTextSearch({bookId,query,open,submit}:{bookId:string;query:string;open(hit:TextTarget):void;submit?:Ref<HTMLButtonElement>}){
  const {api,w}=useDesk()
  const {t}=api
  const [page,setPage]=useState<BookSearchResult>()
  const [position,setPosition]=useState(0)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  const live=useRef(true)
  useEffect(()=>{live.current=true;return ()=>{live.current=false}},[])
  const search=async(offset:number)=>{
    if(busy||!query)return
    setBusy(true)
    setError('')
    try{
      if(!await runLeaveGuard()){if(live.current)setError(w.stop);return}
      if(!live.current)return
      let found=await api.books.searchBook(bookId,query,20,offset)
      if(!live.current||found.query!==query)return
      if(offset&&!found.hits.length){
        offset=0
        if(found.total)found=await api.books.searchBook(bookId,query,20,0)
      }
      if(live.current&&found.query===query){setPosition(offset);setPage(found)}
    }catch{
      if(live.current)setError(w.retry)
    }finally{if(live.current)setBusy(false)}
  }
  const load=(offset:number)=>void search(offset)
  let summary=error
  if(!summary&&page)summary=page.total ? (position+1)+'–'+(position+page.hits.length)+' / '+page.total+' '+t('bodySearchHitUnit') : t('bodySearchNoHits')
  if(busy)summary=t('bodySearching')
  return <>
    <div className="m-row">
      <button type="button" ref={submit} className="m-outline" disabled={busy||!query} onClick={()=>load(0)}>{t('bodySearch')}</button>
      <small role="status">{summary}</small>
    </div>
    {!busy&&!error&&page&&<>
      {page.hits.map(hit=><button type="button" key={hit.chapterId+'-'+hit.offset} className="m-list"
        onClick={()=>open({chapterId:hit.chapterId,offset:hit.offset,query})}>
        <span>{hit.chapterTitle}<small style={{whiteSpace:'normal',overflowWrap:'anywhere'}}>{hit.snippet}</small></span>
      </button>)}
      <div className="m-row">
        {position>0&&<button className="m-outline" onClick={()=>load(position-20)}>{w.back}</button>}
        {page.truncated&&<button className="m-outline" onClick={()=>load(position+20)}>{t('bodySearchMore')}</button>}
      </div>
    </>}
  </>
}
