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
    (event.origin === undefined || event.origin === 'magua') &&
    Number.isSafeInteger(event.data.turn) && event.data.turn >= 0 &&
    Number.isSafeInteger(event.seq) && event.seq > 0 &&
    typeof session.isOwnSeq === 'function' && session.isOwnSeq(event.seq) === true &&
    source?.kind === 'model' && typeof source.model === 'string' && !!source.model.trim() &&
    typeof source.provider === 'string' && !!source.provider.trim()
}
