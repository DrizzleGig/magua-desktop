import { test } from 'node:test'
import assert from 'node:assert/strict'
import { priceFor, timePriced, estimateUsage, localModelCall } from './agent-usage.mjs'

const table = { miss: [2, 4], hit: [1, 2], out: [5, 10] }
const builtin = { id: 'official', tables: { sample: table } }
const model = 'sample'
const card = { id: 'flat', provider: 'custom', matchIds: [model], price: { miss: 2, hit: 1, out: 3, write: 4 } }
const price = (provider, models = [card], name = model) => priceFor({ model: name, provider }, models, builtin)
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
