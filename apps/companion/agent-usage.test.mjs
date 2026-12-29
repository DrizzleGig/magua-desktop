import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceFor, timePriced, estimateUsage, localModelCall, splitModelUsage } from './agent-usage.mjs'

const table = { miss: [2, 4], hit: [1, 2], out: [5, 10] }
const builtin = { id: 'official', tables: { sample: table } }
const model = 'sample'
const card = { id: 'flat', provider: 'custom', matchIds: [model], price: { miss: 2, hit: 1, out: 3, write: 4 } }
const price = (provider, models = [card], name = model) => priceFor({ model: name, provider }, models, builtin)
function receipt(seq,task,provider='custom',peak){
 const source={kind:'model',provider,model}
 return {session:{id:'local',isOwnSeq:n=>n>1},event:{type:'assistant/message',seq,data:{turn:3,step:1,message:{source},usage}},task,peak}
}
test('正文、记忆和标题分账，重放不再计费，外来或继承事件不能混入',()=>{
 const foreign=receipt(8,'title');foreign.event.origin='other'
 const replay=receipt(9,'chat');replay.event.sourceEventSeqs=[2]
 const items=[receipt(2,'writing'),receipt(3,'memory'),receipt(4,'title','no-price'),receipt(2,'writing'),foreign,replay,receipt(1,'chat')]
 const result=splitModelUsage(items,[card],builtin)
 assert.deepEqual(result.rows.map(r=>[r.task,r.calls,r.pricedCost,r.unpriced,r.period]),[
  ['writing',1,2.7,0,null],['memory',1,2.7,0,null],['title',1,null,1,null]])
 assert.equal(result.duplicates,1);assert.equal(result.ignored,3)
 assert.deepEqual(splitModelUsage([...items,...items],[card],builtin).rows,result.rows)
})
test('费率时段未知不能猜谷价，冲突回执隔离，同一模型的实际重试按独立序号记录',()=>{
 const samples=[receipt(2,'summary'),receipt(2,'review'),receipt(3,'summary'),receipt(4,'summary')]
 for(const peak of [true,false,undefined]){
  const item=receipt(samples.length+10,'title','deepseek',peak)
  item.event.data.usage={inputTokens:1000000,outputTokens:0}
  samples.push(item)
 }
 const result=splitModelUsage(samples,[card],builtin)
 assert.equal(result.conflicts,1)
 assert.deepEqual(result.rows.map(r=>[r.calls,r.period,r.pricedCost]),[[2,null,5.4],[1,'peak',4],[1,'offPeak',2],[1,'unknown',null]])
})
const usage = { inputTokens: 100000, outputTokens: 200000, reasoningTokens: 4000,
  cacheReadTokens: 300000, cacheWriteTokens: 400000, totalTokens: 1000000 }

test('固定价分别计算缓存读写和输入输出，不重复收取推理费', () => {
  assert.equal(timePriced(price('custom').table), false)
  for (const peak of [true,false]) assert.deepEqual(estimateUsage(usage, price('custom'), peak), {tokens: 1000000, cost: 2.7})
  assert.equal(timePriced(price('deepseek').table), true)
  assert.equal(timePriced(price('deepseek', [], 'other').table), false)
  assert.equal(estimateUsage(usage, price('deepseek'), true).cost, null)
  assert.equal(estimateUsage({inputTokens:100000,outputTokens:0},price('deepseek'),true).cost,0.4)
})
test('同名代理、相似名、歧义与指定路由只在明确匹配时估价', () => {
  for (const quote of [price('proxy'),price(''),price('custom',[card,card]),price('custom',[card],'SAMPLE'),
    price('custom',[card],'sample-preview')]) {
    assert.equal(timePriced(quote.table), false)
    assert.equal(estimateUsage(usage,quote,false).cost, null)
  }
  const bound = {...card, matchIds:['relay::sample'], price:{ ...card.price, cur:'USD', rate:7 }}
  assert.equal(estimateUsage(usage,price('relay',[bound]),true).cost,18.9)
  assert.equal(estimateUsage(usage,price('custom',[bound]),false).cost,null)
})
test('未定价、异常用量和明确免费区分处理',()=>{
  for(const cur of ['USD','other'])assert.equal(estimateUsage(usage,price('flat',[{...card,price:{...card.price,cur}}]),false).cost,null)
  for(const data of [{totalTokens:1},{reasoningTokens:900000}]){
    assert.equal(estimateUsage({...usage,...data},price('custom'),false).cost,null)
  }
  assert.equal(estimateUsage({...usage,cacheWriteTokens:-1},price('custom'),false),null)
  assert.equal(estimateUsage({inputTokens:10,outputTokens:0},price('custom',[{...card,price:{miss:0}}]),false).cost,0)
})
test('只接受本会话有独立序号的模型用量，不把其他应用和历史继承算成新调用',()=>{
  const session={id:'local',isOwnSeq:n=>n>1}
  const event={type:'assistant/message',seq:2,data:{turn:1,message:{source:{kind:'model',provider:'custom',model}},usage}}
  assert.equal(localModelCall(session,event),true)
  assert.equal(localModelCall({id:'old'},event),false)
  for(const fields of [{seq:1},{seq:undefined},{origin:'external'},{type:'assistant/attempt'},{data:{...event.data,message:{}}}]){
    assert.equal(localModelCall(session,{...event,...fields}),false)
  }
})
