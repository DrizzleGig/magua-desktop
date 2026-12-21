/** Workspace TierPlan strict validation and verified browser persistence. */
import { describe, expect, it, vi } from 'vitest'
import {
  createDefaultTierPlan,
  type TierPlan,
} from '../src/client/models/tier-resolver.ts'
import {
  createTierPlanStore,
  parseTierPlan,
  readTierPlan,
  tierPlanStorageKey,
  writeTierPlan,
  type TierPlanStorage,
} from '../src/client/models/tier-plan.ts'

class MemoryStorage implements TierPlanStorage {
  readonly values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

describe('TierPlan storage', () => {
  it('initializes a missing plan from the resolver, saves it per workspace, and reads it back', () => {
    const storage = new MemoryStorage()
    const store = createTierPlanStore(storage)
    store.ensure('workspace/a')
    expect(storage.values.has(tierPlanStorageKey('workspace/a'))).toBe(true)
    expect(tierPlanStorageKey('workspace/a')).toBe('magua.tierPlan.workspace%2Fa')
    const entry = store.source.getSnapshot().entries['workspace/a']
    expect(entry).toEqual({
      plan: createDefaultTierPlan('workspace/a'),
      error: null,
      persisted: true,
    })
  const stored: unknown = JSON.parse(storage.values.get(tierPlanStorageKey('workspace/a')) ?? 'null')
    expect(stored).toEqual(createDefaultTierPlan('workspace/a'))
    expect(JSON.stringify(stored)).not.toMatch(/api[-_]?key|token|secret|password/i)

    store.ensure('workspace/b')
    expect(store.source.getSnapshot().entries['workspace/b']?.plan.workspaceId).toBe('workspace/b')
    expect(readTierPlan(storage, 'workspace/a')).toMatchObject({ stored: true, error: null })
  })

  it('accepts a complete valid plan and rejects wrong versions, fields, ids, and workspace ownership', () => {
    const valid = createDefaultTierPlan('ws-1')
    expect(parseTierPlan(valid, 'ws-1')).toEqual(valid)
    expect(parseTierPlan({ ...valid, selections: { quick: { model: 'only-model' } } }, 'ws-1')).toEqual({
      version: 1,
      workspaceId: 'ws-1',
      defaultTier: 'balanced',
      selections: { quick: { model: 'only-model' } },
    })

    const invalid: unknown[] = [
      null,
      [],
      { ...valid, version: 2 },
      { ...valid, extra: true },
      { ...valid, workspaceId: 'ws-2' },
      { ...valid, defaultTier: 'unknown' },
      { ...valid, selections: [] },
      { ...valid, selections: { impossible: { model: 'm' } } },
      { ...valid, selections: { quick: { model: '' } } },
      { ...valid, selections: { quick: { model: 'm', provider: '   ' } } },
      { ...valid, selections: { quick: { model: 'm', reasoningEffort: 3 } } },
      { ...valid, selections: { quick: { model: 'm', extra: 'x' } } },
      { ...valid, selections: { quick: null } },
    ]
    for (const value of invalid) expect(parseTierPlan(value, 'ws-1')).toBeNull()
    expect(parseTierPlan(valid, 'ws-1')).not.toBe(valid)
  })

  it('uses a fresh default without overwriting corrupt or foreign stored data', () => {
    const storage = new MemoryStorage()
    const key = tierPlanStorageKey('ws-1')
    for (const raw of [
      '{not json',
      JSON.stringify({ ...createDefaultTierPlan('ws-1'), version: 9 }),
      JSON.stringify(createDefaultTierPlan('ws-2')),
    ]) {
      storage.values.set(key, raw)
      const read = readTierPlan(storage, 'ws-1')
      expect(read.error).toBe('invalid')
      expect(read.plan).toEqual(createDefaultTierPlan('ws-1'))
      const store = createTierPlanStore(storage)
      store.ensure('ws-1')
      expect(store.source.getSnapshot().entries['ws-1']).toMatchObject({
        error: 'invalid',
        persisted: false,
        plan: createDefaultTierPlan('ws-1'),
      })
      expect(storage.values.get(key)).toBe(raw)
    }
  })

  it('reports unavailable/read failure without claiming the default was persisted', () => {
    expect(readTierPlan(undefined, 'ws-1')).toMatchObject({ error: 'unavailable', stored: false })
    const failingRead: TierPlanStorage = {
      getItem: () => { throw new Error('blocked') },
      setItem: () => {},
    }
    expect(readTierPlan(failingRead, 'ws-1')).toMatchObject({ error: 'read-failed', stored: false })
    const store = createTierPlanStore(failingRead)
    store.ensure('ws-1')
    expect(store.source.getSnapshot().entries['ws-1']).toMatchObject({
      error: 'read-failed',
      persisted: false,
    })
  })

  it('keeps the previously confirmed plan when storage write fails', () => {
    const storage = new MemoryStorage()
    const store = createTierPlanStore(storage)
    store.ensure('ws-1')
    const confirmed = store.source.getSnapshot().entries['ws-1']?.plan
    storage.setItem = () => { throw new Error('quota exceeded') }

    const candidate: TierPlan = { ...createDefaultTierPlan('ws-1'), defaultTier: 'deep' }
    expect(writeTierPlan(storage, candidate)).toBe('write-failed')
    expect(store.save(candidate)).toBe('write-failed')
    const entry = store.source.getSnapshot().entries['ws-1']
    expect(entry?.plan).toEqual(confirmed)
    expect(entry?.persisted).toBe(true)
    expect(entry?.error).toBe('write-failed')
    expect(store.source.getSnapshot().entries['ws-1']?.plan.defaultTier).toBe('balanced')
  })

  it('rejects a write that the storage did not actually retain', () => {
    const storage: TierPlanStorage = {
      getItem: () => null,
      setItem: () => { /* silently dropped */ },
    }
    const plan = createDefaultTierPlan('ws-1')
    expect(writeTierPlan(storage, plan)).toBe('readback-mismatch')
    const store = createTierPlanStore(storage)
    store.ensure('ws-1')
    expect(store.source.getSnapshot().entries['ws-1']).toMatchObject({
      plan,
      error: 'readback-mismatch',
      persisted: false,
    })
  })

  it('publishes a verified save and makes ensure idempotent', () => {
    const storage = new MemoryStorage()
    const store = createTierPlanStore(storage)
    const listener = vi.fn()
    const unsubscribe = store.source.subscribe(listener)
    store.ensure('ws-1')
    const first = store.source.getSnapshot()
    store.ensure('ws-1')
    expect(store.source.getSnapshot()).toBe(first)
    expect(listener).toHaveBeenCalledTimes(1)

    const next: TierPlan = {
      ...createDefaultTierPlan('ws-1'),
      defaultTier: 'review',
      selections: { ...createDefaultTierPlan('ws-1').selections, quick: { provider: 'explicit', model: 'm', reasoningEffort: 'off' } },
    }
    expect(store.save(next)).toBeNull()
    expect(store.source.getSnapshot().entries['ws-1']).toEqual({ plan: next, error: null, persisted: true })
    expect(readTierPlan(storage, 'ws-1').plan).toEqual(next)
    unsubscribe()
    store.ensure('ws-2')
    expect(listener).toHaveBeenCalledTimes(2)
  })
})
