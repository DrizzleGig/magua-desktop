import { describe, expect, it } from 'vitest'
import {
  estimateCost, loadPriceBook, savePriceBook, type PriceStorage,
} from '../src/client/modelPrices.ts'

function memoryStorage(): PriceStorage & { value: string | null } {
  return {
    value: null,
    getItem() { return this.value },
    setItem(_key, value) { this.value = value },
  }
}

describe('model price book', () => {
  it('round-trips valid prices and drops invalid rows', () => {
    const storage = memoryStorage()
    savePriceBook(storage, { 'model-a': { prompt: 2, completion: 8 } })
    expect(loadPriceBook(storage)).toEqual({ 'model-a': { prompt: 2, completion: 8 } })
    storage.value = '{"bad":{"prompt":-1,"completion":3}}'
    expect(loadPriceBook(storage)).toEqual({})
  })

  it('estimates cost per million tokens', () => {
    expect(estimateCost(1_000_000, 500_000, { prompt: 2, completion: 8 })).toBe(6)
    expect(estimateCost(100, 100, undefined)).toBeNull()
  })
})
