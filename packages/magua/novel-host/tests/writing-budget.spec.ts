import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WritingBudgetStore, writingBudgetStop } from '../src/writing-budget.ts'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'magua-budget-'))
  file = join(dir, 'budget.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('WritingBudgetStore', () => {
  it('defaults, persists, and reports remaining characters', async () => {
    const store = new WritingBudgetStore(file)
    expect(await store.get()).toBe(120_000)
    expect(await store.set(1_000)).toBe(1_000)
    expect((await new WritingBudgetStore(file).get())).toBe(1_000)
    expect(store.status(250)).toEqual({ limit: 1_000, used: 250, remaining: 750 })
    expect(store.status(2_000).remaining).toBe(0)
    expect(store.status(-1).used).toBe(0)
  })

  it('supports an unlimited zero and rejects invalid budgets', async () => {
    const store = new WritingBudgetStore(file)
    await store.set(0)
    expect(store.status(999).remaining).toBe(0)
    await expect(store.set(-1)).rejects.toThrow(/预算/u)
    await expect(store.set(1_000_001)).rejects.toThrow(/预算/u)
    await expect(store.set(1.5)).rejects.toThrow(/预算/u)
  })

  it('stops exactly when usage reaches the limit and never when unlimited', () => {
    expect(writingBudgetStop(1_000, 999)).toBeUndefined()
    expect(writingBudgetStop(1_000, 1_000)).toContain('1000/1000')
    expect(writingBudgetStop(1_000, 1_200)).toContain('1200/1000')
    expect(writingBudgetStop(0, 999_999)).toBeUndefined()
  })
})
