// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { BookTextSearch } from '../src/client/desk/BookTextSearch.tsx'
import { chapterTail, editedWords, manuscriptHitHeight } from '../src/client/desk/manuscript-preview.ts'
import { useDesk } from '../src/client/desk/Foundation.tsx'
import { runLeaveGuard } from '../src/client/workspace/leave-guard.ts'

vi.mock('../src/client/desk/Foundation.tsx',()=>({useDesk:vi.fn()}))
vi.mock('../src/client/workspace/leave-guard.ts',()=>({runLeaveGuard:vi.fn()}))
afterEach(()=>{cleanup();vi.resetAllMocks()})

function mount(){
  const open=vi.fn()
  const searchBook=vi.fn()
  const stub={api:{t:(key:string)=>key,books:{searchBook}},w:{stop:'stop',back:'back',retry:'retry'}}
  vi.mocked(useDesk).mockReturnValue(Object.assign(Object.create(null),stub))
  vi.mocked(runLeaveGuard).mockResolvedValue(true)
  const view=(query:string)=><BookTextSearch key={query} bookId="a" query={query} open={open}/>
  const {rerender}=render(view('灯'))
  return {open,searchBook,update:(query:string)=>rerender(view(query))}
}
const search=()=>fireEvent.click(screen.getByText('bodySearch'))
const hit={chapterId:'ch1',chapterTitle:'渡口',offset:1000001,snippet:'灯火'}
it('keeps a bounded excerpt and avoids a broken surrogate at the cutoff',()=>{
  expect(chapterTail('甲\n\n乙\n\n丙 \n',2,480)).toBe('乙\n丙')
  expect(chapterTail('河'.repeat(1100000)+'🌉渡口',1,3)).toBe('渡口')
  expect(chapterTail('河'.repeat(1100000),2,480)).toHaveLength(480)
  expect(chapterTail('\n \n',1,150)).toBe('')
})
it('does not query on Chinese composition or on a denied editor drain',async()=>{
  const {searchBook,update}=mount()
  update('灯塔')
  expect(searchBook).not.toHaveBeenCalled()
  vi.mocked(runLeaveGuard).mockResolvedValue(false)
  search()
  expect(await screen.findByText('stop')).toBeTruthy()
  expect(searchBook).not.toHaveBeenCalled()
})
it('discards results when the query changes and preserves UTF-16 offsets for selection',async()=>{
  const {open,searchBook,update}=mount()
  const old=Promise.withResolvers<object>()
  searchBook.mockReturnValueOnce(old.promise)
  search()
  await waitFor(()=>expect(searchBook).toHaveBeenCalledWith('a','灯',20,0))
  update('灯火')
  await act(async()=>old.resolve({query:'灯',hits:[hit],total:1,truncated:false}))
  expect(screen.queryByText('渡口')).toBeNull()
  searchBook.mockResolvedValue({query:'灯火',hits:[hit],total:1,truncated:false})
  search()
  fireEvent.click(await screen.findByText('渡口'))
  expect(open).toHaveBeenCalledWith({chapterId:'ch1',query:'灯火',offset:1000001})
})
it('uses bounded pages and can return to the start of the same book',async()=>{
  const {searchBook}=mount()
  searchBook.mockImplementation(async(_b:string,query:string,_cap:number,offset:number)=>({
    query,hits:Array.from({length:offset?1:20},(_,i)=>({...hit,offset:i+offset})),total:21,truncated:!offset,
  }))
  search()
  fireEvent.click(await screen.findByText('bodySearchMore'))
  fireEvent.click(await screen.findByText('back'))
  await waitFor(()=>expect(searchBook.mock.calls.map(args=>args[3])).toEqual([0,20,0]))
})

it('counts appended words without changing the library rules on mixed Unicode and replacements',()=>{
  const count=(s:string)=>[...s.replace(/\s/gu,'')].length
  const saved='河'.repeat(1_100_000)+'🌉渡口'
  for(const [before,after] of [[saved,saved+' 归来\n🌉　'],[saved,saved.slice(0,-1)],['灯','船'],
    ['\uD800 ','\uD800 \n\uDC00'],['\uD800','\uD800🌉'],['甲','甲\t\t'],['','🌉\n乙']] as const){
    expect(editedWords(before,count(before),after)).toBe(count(after))
  }
})

it('measures a late search hit from its hard line without laying out half a million characters',()=>{
  const text='船上的人还没有回来。\n'.repeat(51000)+'楼上的灯亮了。明天\n渡口'
  const laidOut:number[]=[]
  const height=(s:string)=>s.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/4))*41.5,15)
  const end=text.indexOf('明天')
  const result=manuscriptHitHeight(text,end,height(text),part=>{laidOut.push(part.length);return height(part)})
  expect(result).toBe(height(text.slice(0,end)))
  expect(Math.max(...laidOut)).toBeLessThan(20)
  expect(manuscriptHitHeight(text,text.length,123,()=>{throw Error('no probe')})).toBe(123)
})

it('handles a wrapped paragraph, blank lines, a final newline and a hit in the middle of a line',()=>{
  const height=(s:string)=>s.split('\n').reduce((n,line)=>n+Math.max(1,Math.ceil(line.length/7))*31,7)
  for(const text of ['灯塔'.repeat(120),'第一章\n\n\n窗外的那艘船\n','开头\n船'.repeat(21)+'\n\n']){
    for(let end=1;end<=text.length;end++){
      expect(manuscriptHitHeight(text,end,height(text),height)).toBe(height(text.slice(0,end)))
    }
  }
})
