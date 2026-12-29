/** Match the request's provider and complete model id. A provider alias can
 * be explicitly bound as provider::model. Unknown routes have no fallback.
 * @param source - Actual DSH model route.
 * @param models - Device rate cards without account balances.
 * @param builtin - Built-in route id and rate tables, supplied by the host.
 * @returns The matching rate card or an unpriced route.
 */
export function priceFor(source, models, builtin) {
  const model = String(source?.model || '').trim()
  const provider = String(source?.provider || '').trim()
  if (!model || !provider) return {}
  if (provider === 'deepseek') {
    const table = Object.hasOwn(builtin.tables, model) ? builtin.tables[model] : undefined
    return { table, apiId: builtin.id, rate: 1 }
  }
  const matches = []
  const bound = []
  for (const m of models) {
    if (!m?.id || m.id === builtin.id || m.builtin) continue
    const ids = m.matchIds?.length ? m.matchIds : [m.id, m.name]
    if (!Array.isArray(ids)) continue
    if (ids.includes(provider + '::' + model)) bound.push(m)
    else if ((m.id === provider || m.provider === provider) && ids.includes(model)) matches.push(m)
  }
  const routes = bound.length ? bound : matches
  if (routes.length !== 1) return {}
  const { id: apiId, price } = routes[0]
  if (!price) return { apiId }
  const cur = String(price.cur || 'CNY').toUpperCase()
  const rate = cur === 'CNY' ? 1 : price.rate
  if (!['CNY','USD'].includes(cur) || !Number.isFinite(rate) || rate <= 0 || rate > 1000) return { apiId }
  const pair = n => [n, n]
  return { apiId, rate, table: { hit: pair(price.hit), miss: pair(price.miss), out: pair(price.out), write: pair(price.write) } }
}

/** @param table - Model tariff. @returns Whether any complete unit price varies by period. */
export function timePriced(table) {
  return !!table && Object.values(table).some(pair => Array.isArray(pair) &&
    pair.length === 2 && pair.every(n => Number.isFinite(n) && n >= 0) && pair[0] !== pair[1])
}

/**
 * Price disjoint DSH token counts once. Reasoning is part of output.
 * @param usage - Normalized DSH TokenUsage for a committed result.
 * @param price - Rate per million for each component, converted at the explicit rate.
 * @param peak - Whether this call was in the host's peak period.
 * @returns Null for malformed counters. A null cost denotes unpriced usage.
 */
export function estimateUsage(usage, price, peak) {
  const counts = [usage?.inputTokens, usage?.outputTokens, usage?.cacheReadTokens ?? 0, usage?.cacheWriteTokens ?? 0]
  if (counts.some(n => !Number.isSafeInteger(n) || n < 0)) return null
  const tokens = counts.reduce((sum, n) => sum + n, 0)
  if (!Number.isSafeInteger(tokens)) return null
  const unknown = { tokens, cost: null }
  if (!price.table || (usage.totalTokens !== undefined && usage.totalTokens !== tokens) ||
      (usage.reasoningTokens !== undefined && (!Number.isSafeInteger(usage.reasoningTokens) ||
       usage.reasoningTokens < 0 || usage.reasoningTokens > usage.outputTokens))) return unknown
  const period = timePriced(price.table) && peak ? 1 : 0
  let total = 0
  for (const [i, key] of ['miss', 'out', 'hit', 'write'].entries()) {
    if (!counts[i]) continue
    const unit = price.table[key]?.[period]
    if (!Number.isFinite(unit) || unit < 0 || unit > 1000000) return unknown
    total += counts[i] * unit
  }
  const units = Math.round(total * price.rate * 100)
  if (!Number.isSafeInteger(units) || units < 0) return unknown
  return { tokens, cost: units / 100000000 }
}

/**
 * Accept only committed model results belonging to the local Magua host.
 * @param session - The session emitting the event.
 * @param event - DSH assistant/message. Inherited replay has a foreign sequence.
 * @returns True only for an attributable usage sample.
 */
export function localModelCall(session, event) {
  const source = event?.data?.message?.source
  return event?.type === 'assistant/message' && !!session?.id && !!event.data?.usage &&
    event.sourceEventSeqs === undefined &&
    (event.origin === undefined || event.origin === 'magua') &&
    Number.isSafeInteger(event.data.turn) && event.data.turn >= 0 &&
    Number.isSafeInteger(event.seq) && event.seq > 0 &&
    typeof session.isOwnSeq === 'function' && session.isOwnSeq(event.seq) === true &&
    source?.kind === 'model' && typeof source.model === 'string' && !!source.model.trim() &&
    typeof source.provider === 'string' && !!source.provider.trim()
}

// Project a host-owned receipt stream, never messages supplied by the model.
// The host tags the job and the tariff period at dispatch. A replay has the
// same session/seq. Two different receipts for that key require reconciliation.
export function splitModelUsage(receipts,models,builtin){
  const jobs=new Set(['writing','chat','summary','title','memory','review'])
  const unique=new Map(),groups=new Map()
  let ignored=0,duplicates=0,conflicts=0
  for(const {session,event,task,peak} of receipts){
    if(!localModelCall(session,event)){ignored++;continue}
    const {model,provider}=event.data.message.source
    const key=JSON.stringify([session.id,event.seq])
    const price=priceFor({provider,model},models,builtin)
    const estimate=estimateUsage(event.data.usage,price,peak)
    if(!estimate){ignored++;continue}
    const timed=timePriced(price.table)
    const usage=event.data.usage
    const row={task:jobs.has(task)?task:'unassigned',provider,model,
      period:timed?(typeof peak==='boolean'?(peak?'peak':'offPeak'):'unknown'):null,
      tokens:estimate.tokens,cost:timed&&typeof peak!=='boolean'?null:estimate.cost}
    const stamp=JSON.stringify([row,event.data.turn,event.data.step,usage.inputTokens,usage.outputTokens,
      usage.cacheReadTokens??0,usage.cacheWriteTokens??0,usage.reasoningTokens??0])
    if(!unique.has(key))unique.set(key,{stamp,row})
    else if(unique.get(key)?.stamp===stamp)duplicates++
    else if(unique.get(key)){unique.set(key,null);conflicts++}
  }
  for(const sample of unique.values()){
    if(!sample)continue
    const {task,provider,model,period,tokens,cost}=sample.row
    const group=JSON.stringify([task,provider,model,period])
    const line=groups.get(group)??{task,provider,model,period,calls:0,tokens:0,unpriced:0,units:0}
    line.calls++
    line.tokens+=tokens
    if(cost===null)line.unpriced++
    else line.units+=Math.round(cost*100000000)
    if(!Number.isSafeInteger(line.units)||!Number.isSafeInteger(line.tokens))throw Error('汇总超出精确范围，请分时段核对')
    groups.set(group,line)
  }
  const rows=Array.from(groups.values(),({units,...line})=>({...line,pricedCost:line.unpriced===line.calls?null:units/100000000}))
  return {rows,ignored,duplicates,conflicts}
}
