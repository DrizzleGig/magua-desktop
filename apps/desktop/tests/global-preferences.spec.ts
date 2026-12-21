import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { GlobalPreferenceStore, GlobalPreferenceStoreError, globalPreferencesPath } from '../src/global-preferences.ts'

async function fixture(raw?: string) {
  const root = await mkdtemp(join(tmpdir(), 'magua-global-preferences-'))
  onTestFinished(() => rm(root, { recursive: true, force: true }))
  const path = globalPreferencesPath(join(root, 'renderer-storage'), join(root, 'user-data'))
  if (raw !== undefined) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, raw)
  }
  return { root, path, store: new GlobalPreferenceStore(path) }
}

it('resolves the global file below renderer storage and uses userData only in legacy mode', () => {
  expect(globalPreferencesPath('/r/renderer-storage', '/r/user')).toBe(join('/r/renderer-storage', 'magua-preferences', 'global.json'))
  expect(globalPreferencesPath(undefined, '/r/user')).toBe(join('/r/user', 'magua-preferences', 'global.json'))
})

it('reads a missing document as revision 0 without creating a file', async () => {
  const { path, store } = await fixture()
  expect(await store.read()).toEqual({ schemaVersion: 1, revision: 0, values: {} })
  await expect(readFile(path, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
})

it('commits one update atomically and reloads it from a new store instance', async () => {
  const { path, store } = await fixture()
  const result = await store.update({ key: 'magua.editorFontSize', value: '19', expectedRevision: 0 })
  expect(result).toEqual({
    ok: true,
    changed: true,
    snapshot: { schemaVersion: 1, revision: 1, values: { 'magua.editorFontSize': '19' } },
    receipt: { key: 'magua.editorFontSize', value: '19', revision: 1 },
  })
  expect(JSON.parse(await readFile(path, 'utf8'))).toEqual({
    schemaVersion: 1, revision: 1, values: { 'magua.editorFontSize': '19' },
  })
  expect(await new GlobalPreferenceStore(path).read()).toEqual(result.snapshot)
})

it('rejects stale revisions without rewriting the file or notifying subscribers', async () => {
  const { path, store } = await fixture()
  await store.update({ key: 'magua.editorFontSize', value: '19', expectedRevision: 0 })
  const raw = await readFile(path, 'utf8')
  const listener = vi.fn()
  store.subscribe(listener)
  const stale = await store.update({ key: 'magua.locale', value: 'ja', expectedRevision: 0 })
  expect(stale).toEqual({
    ok: false,
    reason: 'revision-mismatch',
    snapshot: { schemaVersion: 1, revision: 1, values: { 'magua.editorFontSize': '19' } },
  })
  expect(await readFile(path, 'utf8')).toBe(raw)
  expect(listener).not.toHaveBeenCalled()
})

it('returns structured rejections for malformed, unknown, and invalid updates without a file', async () => {
  const { path, store } = await fixture()
  const listener = vi.fn()
  store.subscribe(listener)
  expect(await store.update(null)).toEqual({ ok: false, reason: 'invalid-request', snapshot: null })
  expect(await store.update({ key: 'DEEPSEEK_API_KEY', value: 'secret', expectedRevision: 0 }))
    .toMatchObject({ ok: false, reason: 'unsupported-key', snapshot: { revision: 0 } })
  expect(await store.update({ key: 'magua.editorFontSize', value: '999', expectedRevision: 0 }))
    .toMatchObject({ ok: false, reason: 'invalid-value', snapshot: { revision: 0 } })
  await expect(readFile(path, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  expect(listener).not.toHaveBeenCalled()
})

it('does not publish or advance revision for an identical value', async () => {
  const { path, store } = await fixture()
  const first = await store.update({ key: 'magua.locale', value: 'zh-CN', expectedRevision: 0 })
  expect(first.ok).toBe(true)
  const raw = await readFile(path, 'utf8')
  const listener = vi.fn()
  store.subscribe(listener)
  expect(await store.update({ key: 'magua.locale', value: 'zh-CN', expectedRevision: 1 })).toEqual({
    ok: true,
    changed: false,
    snapshot: first.ok && first.snapshot,
    receipt: { key: 'magua.locale', value: 'zh-CN', revision: 1 },
  })
  expect(await readFile(path, 'utf8')).toBe(raw)
  expect(listener).not.toHaveBeenCalled()
})

it('serializes concurrent stores so only one update at one revision wins', async () => {
  const { path } = await fixture()
  const first = new GlobalPreferenceStore(path)
  const second = new GlobalPreferenceStore(path)
  const results = await Promise.all([
    first.update({ key: 'magua.editorFontSize', value: '19', expectedRevision: 0 }),
    second.update({ key: 'magua.locale', value: 'ja', expectedRevision: 0 }),
  ])
  expect(results.filter(result => result.ok)).toHaveLength(1)
  expect(results.filter(result => !result.ok)).toMatchObject([{ reason: 'revision-mismatch' }])
  const document = JSON.parse(await readFile(path, 'utf8')) as { revision: number; values: Record<string, string> }
  expect(document.revision).toBe(1)
  expect(Object.keys(document.values)).toHaveLength(1)
})

it('records sequential updates against the committed revision and notifies until unsubscribed', async () => {
  const { store } = await fixture()
  const listener = vi.fn()
  const unsubscribe = store.subscribe(listener)
  const first = await store.update({ key: 'magua.editorFontSize', value: '19', expectedRevision: 0 })
  if (!first.ok) throw new Error('expected first update')
  const second = await store.update({ key: 'magua.editorLineHeight', value: '2.1', expectedRevision: 1 })
  expect(second).toMatchObject({
    ok: true,
    changed: true,
    snapshot: { revision: 2, values: { 'magua.editorFontSize': '19', 'magua.editorLineHeight': '2.1' } },
    receipt: { revision: 2 },
  })
  expect(listener).toHaveBeenCalledTimes(2)
  unsubscribe()
  await store.update({ key: 'magua.editorFontFamily', value: 'serif', expectedRevision: 2 })
  expect(listener).toHaveBeenCalledTimes(2)
  expect(await store.read()).toMatchObject({ revision: 3, values: { 'magua.editorFontFamily': 'serif' } })
})

it.each([
  ['malformed JSON', '{broken'],
  ['unknown persisted key', JSON.stringify({ schemaVersion: 1, revision: 2, values: { 'magua.unknown': 'x' } })],
  ['invalid persisted value', JSON.stringify({ schemaVersion: 1, revision: 2, values: { 'magua.locale': 'xx' } })],
])('refuses to replace an invalid persisted document: %s', async (_label, raw) => {
  const { path, store } = await fixture(raw)
  await expect(store.read()).rejects.toBeInstanceOf(GlobalPreferenceStoreError)
  await expect(store.update({ key: 'magua.locale', value: 'en', expectedRevision: 0 }))
    .rejects.toBeInstanceOf(GlobalPreferenceStoreError)
  expect(await readFile(path, 'utf8')).toBe(raw)
})
