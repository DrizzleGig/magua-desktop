import { describe, expect, it, vi } from 'vitest'
import { planGlobalPreferenceUpdate, type GlobalPreferenceSnapshot, type GlobalPreferenceUpdateResult } from '@magua/workspace-core/preferences'
import {
  createGlobalPreferenceClient,
  desktopGlobalPreferencePort,
  type GlobalPreferenceStorage,
  type SubscribableGlobalPreferencePort,
} from '../src/client/settings/preference-port.ts'

function memoryStorage(initial: Record<string, string>): GlobalPreferenceStorage & { readonly values: Map<string, string> } {
  const values = new Map(Object.entries(initial))
  return {
    values,
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => { values.set(key, value) },
  }
}

function memoryPort(initial?: GlobalPreferenceSnapshot) {
  let snapshot: GlobalPreferenceSnapshot = initial ?? { schemaVersion: 1, revision: 0, values: {} }
  const listeners = new Set<(value: GlobalPreferenceSnapshot) => void>()
  const updates: Array<{ key: string; value: string; expectedRevision: number }> = []
  const port: SubscribableGlobalPreferencePort = {
    read: vi.fn(async () => snapshot),
    update: vi.fn(async (update): Promise<GlobalPreferenceUpdateResult> => {
      updates.push(update)
      const result = planGlobalPreferenceUpdate(snapshot, update)
      if (result.ok) snapshot = result.snapshot
      return result
    }),
    subscribe: vi.fn((listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }),
  }
  return {
    port,
    updates,
    current: () => snapshot,
    broadcast() { for (const listener of [...listeners]) listener(snapshot) },
    setExternal(next: GlobalPreferenceSnapshot, notify = true) {
      snapshot = next
      if (notify) for (const listener of [...listeners]) listener(next)
    },
  }
}

describe('renderer global preference client', () => {
  it('uses valid adopted legacy values in browser fallback and leaves other local keys untouched', async () => {
    const storage = memoryStorage({ 'magua.locale': 'ja', 'magua.editorFontSize': '19', 'magua.editorLineHeight': 'bad' })
    const client = createGlobalPreferenceClient({ storage, keys: ['magua.locale'] })
    expect(await client.hydrate()).toEqual({ schemaVersion: 1, revision: 0, values: { 'magua.locale': 'ja' } })
    expect(storage.values.get('magua.editorFontSize')).toBe('19')
    expect(storage.values.get('magua.editorLineHeight')).toBe('bad')
    const listener = vi.fn()
    client.subscribe(listener)
    const invalid = await client.update('magua.locale', 'xx')
    expect(invalid).toMatchObject({ ok: false, reason: 'invalid-value' })
    expect(listener).not.toHaveBeenCalled()
    const valid = await client.update('magua.locale', 'en')
    expect(valid).toMatchObject({ ok: true, changed: true, snapshot: { revision: 1, values: { 'magua.locale': 'en' } } })
    expect(storage.values.get('magua.locale')).toBe('en')
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('imports adopted legacy values once when the shared document is empty', async () => {
    const backend = memoryPort()
    const storage = memoryStorage({ 'magua.locale': 'ja', 'magua.editorFontSize': '19', 'magua.editorLineHeight': '999' })
    const client = createGlobalPreferenceClient({
      port: backend.port, storage, keys: ['magua.locale', 'magua.editorFontSize', 'magua.editorLineHeight'],
    })
    const snapshot = await client.hydrate()
    expect(backend.updates).toEqual([
      { key: 'magua.locale', value: 'ja', expectedRevision: 0 },
      { key: 'magua.editorFontSize', value: '19', expectedRevision: 1 },
    ])
    expect(snapshot.values).toEqual({ 'magua.locale': 'ja', 'magua.editorFontSize': '19' })
    expect(storage.values.get('magua.editorLineHeight')).toBe('999')
    expect(backend.port.subscribe).toHaveBeenCalledTimes(1)
    expect(await client.update('magua.locale', 'en')).toMatchObject({ ok: true, snapshot: { revision: 3 } })
  })

  it('keeps a newer broadcast committed after the last migration write', async () => {
    const backend = memoryPort()
    const storage = memoryStorage({ 'magua.locale': 'ja', 'magua.editorFontSize': '19' })
    const originalUpdate = backend.port.update
    let injected = false
    backend.port.update = vi.fn(async (update) => {
      const result = await originalUpdate(update)
      if (result.ok) backend.broadcast()
      if (!injected && update.key === 'magua.editorFontSize' && update.value === '19') {
        injected = true
        const other = planGlobalPreferenceUpdate(backend.current(), {
          key: 'magua.locale', value: 'ko', expectedRevision: 2,
        })
        if (!other.ok) throw new Error('expected the concurrent update to commit')
        backend.setExternal(other.snapshot)
      }
      return result
    })
    const client = createGlobalPreferenceClient({
      port: backend.port, storage, keys: ['magua.locale', 'magua.editorFontSize'],
    })
    const snapshot = await client.hydrate()
    expect(backend.current()).toMatchObject({
      revision: 3, values: { 'magua.locale': 'ko', 'magua.editorFontSize': '19' },
    })
    expect(snapshot).toEqual(backend.current())
    expect(client.snapshot()).toEqual(backend.current())
  })

  it('mirrors an existing authoritative snapshot over stale local values without migrating', async () => {
    const backend = memoryPort({ schemaVersion: 1, revision: 4, values: { 'magua.locale': 'ko' } })
    const storage = memoryStorage({ 'magua.locale': 'ja', 'magua.editorFontSize': '19' })
    const client = createGlobalPreferenceClient({ port: backend.port, storage, keys: ['magua.locale'] })
    expect(await client.hydrate()).toEqual({ schemaVersion: 1, revision: 4, values: { 'magua.locale': 'ko' } })
    expect(backend.updates).toEqual([])
    expect(storage.values.get('magua.locale')).toBe('ko')
    expect(storage.values.get('magua.editorFontSize')).toBe('19')
  })

  it('publishes a successful update and keeps the prior mirror and listeners on invalid input', async () => {
    const backend = memoryPort()
    const storage = memoryStorage({})
    const client = createGlobalPreferenceClient({ port: backend.port, storage, keys: ['magua.locale'] })
    await client.hydrate()
    const listener = vi.fn()
    client.subscribe(listener)
    const invalid = await client.update('magua.locale', 'not-a-locale')
    expect(invalid).toMatchObject({ ok: false, reason: 'invalid-value', snapshot: { revision: 0 } })
    expect(storage.values.has('magua.locale')).toBe(false)
    expect(listener).not.toHaveBeenCalled()
    const valid = await client.update('magua.locale', 'ja')
    expect(valid).toMatchObject({ ok: true, changed: true, receipt: { key: 'magua.locale', value: 'ja', revision: 1 } })
    expect(storage.values.get('magua.locale')).toBe('ja')
    expect(listener).toHaveBeenCalledWith({ schemaVersion: 1, revision: 1, values: { 'magua.locale': 'ja' } })
  })

  it('adopts the latest snapshot after a stale write and then permits an update at the new revision', async () => {
    const backend = memoryPort()
    const client = createGlobalPreferenceClient({ port: backend.port, keys: ['magua.locale'] })
    await client.hydrate()
    backend.setExternal({ schemaVersion: 1, revision: 1, values: { 'magua.locale': 'en' } }, false)
    const stale = await client.update('magua.locale', 'ja')
    expect(stale).toMatchObject({ ok: false, reason: 'revision-mismatch', snapshot: { revision: 1 } })
    expect(client.snapshot()).toEqual({ schemaVersion: 1, revision: 1, values: { 'magua.locale': 'en' } })
    expect(await client.update('magua.locale', 'ja')).toMatchObject({ ok: true, snapshot: { revision: 2 } })
  })

  it('applies a newer broadcast from Desktop and ignores an older one', async () => {
    const backend = memoryPort({ schemaVersion: 1, revision: 2, values: { 'magua.locale': 'ja' } })
    const storage = memoryStorage({})
    const client = createGlobalPreferenceClient({ port: backend.port, storage, keys: ['magua.locale'] })
    await client.hydrate()
    const listener = vi.fn()
    client.subscribe(listener)
    backend.setExternal({ schemaVersion: 1, revision: 3, values: { 'magua.locale': 'en' } })
    expect(client.snapshot()).toEqual({ schemaVersion: 1, revision: 3, values: { 'magua.locale': 'en' } })
    expect(storage.values.get('magua.locale')).toBe('en')
    backend.setExternal({ schemaVersion: 1, revision: 1, values: { 'magua.locale': 'ko' } })
    expect(client.snapshot()).toMatchObject({ revision: 3, values: { 'magua.locale': 'en' } })
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('detaches the Desktop subscription when disposed and handles a missing bridge', async () => {
    const backend = memoryPort()
    const client = createGlobalPreferenceClient({ port: backend.port, keys: ['magua.locale'] })
    await client.hydrate()
    client.dispose()
    backend.setExternal({ schemaVersion: 1, revision: 1, values: { 'magua.locale': 'en' } })
    expect(client.snapshot().revision).toBe(0)
    vi.stubGlobal('window', {})
    expect(desktopGlobalPreferencePort()).toBeUndefined()
    vi.stubGlobal('window', { dshDesktop: { preferences: backend.port } })
    expect(desktopGlobalPreferencePort()).toBe(backend.port)
    vi.unstubAllGlobals()
  })
})
