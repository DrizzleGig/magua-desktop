/** Author-maintained per-model prices for the Magua widget. */

/** CNY price per one million tokens. */
export interface ModelPrice {
  /** Prompt-side price per million tokens. */
  prompt: number
  /** Completion-side price per million tokens. */
  completion: number
}

/** Model id to price. */
export type PriceBook = Record<string, ModelPrice>

/** Browser storage key for the local price book. */
export const PRICE_BOOK_KEY = 'magua.modelPrices'

/** Minimal storage surface so tests can avoid the browser. */
export interface PriceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Read the price book; malformed or absent storage reads as empty. */
export function loadPriceBook(storage: PriceStorage): PriceBook {
  const raw = storage.getItem(PRICE_BOOK_KEY)
  if (raw === null) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    const book: PriceBook = {}
    for (const [model, price] of Object.entries(value)) {
      if (price === null || typeof price !== 'object') continue
      const record = price as Record<string, unknown>
      if (typeof record.prompt !== 'number' || typeof record.completion !== 'number') continue
      if (!Number.isFinite(record.prompt) || !Number.isFinite(record.completion)) continue
      if (record.prompt < 0 || record.completion < 0) continue
      book[model] = { prompt: record.prompt, completion: record.completion }
    }
    return book
  } catch {
    return {}
  }
}

/** Persist the price book. */
export function savePriceBook(storage: PriceStorage, book: PriceBook): void {
  storage.setItem(PRICE_BOOK_KEY, JSON.stringify(book))
}

/**
 * Estimate one session's cost.
 * @param inputTokens - prompt-side tokens, cache included.
 * @param outputTokens - completion tokens.
 * @param price - CNY price per million tokens.
 * @returns CNY cost, or null when no price is set.
 */
export function estimateCost(
  inputTokens: number,
  outputTokens: number,
  price: ModelPrice | undefined,
): number | null {
  if (price === undefined) return null
  return (inputTokens * price.prompt + outputTokens * price.completion) / 1_000_000
}
