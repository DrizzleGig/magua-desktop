import test from 'node:test'
import assert from 'node:assert/strict'
import {readCompletion} from './stream.mjs'

const sse=(delta,reason=null)=>'data: '+JSON.stringify({choices:[{delta,finish_reason:reason}]})+'\r\n\r\n'
const body=text=>new ReadableStream({start(c){
  const bytes=new TextEncoder().encode(text)
  for(let n=0;n<bytes.length;n+=3)c.enqueue(bytes.slice(n,n+3))
  c.close()
}})
test('拆分 UTF-8 与事件行不丢字，只显示文字且必须有结束标记',async()=>{
 const start=': heartbeat\n'+sse({reasoning_content:'隐藏'})+sse({content:'你好'})+sse({content:'，渡口！'})
 const chunks=[]
 const done='data: [DONE]\n\n'
 const text=await readCompletion(body(start+sse({},'stop')+done),s=>chunks.push(s))
 assert.equal(text,'你好，渡口！')
 assert.equal(chunks.join(''),text)
 await assert.rejects(readCompletion(body(start+sse({},'stop')),()=>{}))
 await assert.rejects(readCompletion(body(start+sse({},'length')+done),()=>{}))
 await assert.rejects(readCompletion(body(start+done),()=>{}))
})
