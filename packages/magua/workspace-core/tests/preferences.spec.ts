import { describe, expect, it } from 'vitest'
import {
  GLOBAL_PREFERENCE_KEYS,
  GLOBAL_PREFERENCE_SCHEMA_VERSION,
  isGlobalPreferenceKey,
  isValidGlobalPreferenceValue,
  parseGlobalPreferenceDocument,
  parseGlobalPreferenceUpdate,
  planGlobalPreferenceUpdate,
  type GlobalPreferenceSnapshot,
  type GlobalPreferenceUpdate,
} from '../src/preferences.ts'

const EMPTY: GlobalPreferenceSnapshot = {
  schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION,
  revision: 0,
  values: {},
}

function update(overrides: Partial<GlobalPreferenceUpdate> = {}): GlobalPreferenceUpdate {
  return { key: 'magua.editorFontSize', value: '19', expectedRevision: 0, ...overrides }
}

describe('global preference schema', () => {
  it('keeps a fixed allowlist and rejects unknown keys', () => {
    expect(GLOBAL_PREFERENCE_KEYS).toEqual([
      'magua.locale', 'magua.editorFontSize', 'magua.editorLineHeight', 'magua.editorFontFamily',
      'magua.paletteShortcut', 'magua.commandShortcuts', 'magua.advancedTools',
      'magua.accentColor', 'magua.sceneBackground', 'magua.interfaceDensity',
      'magua.themePreference',
    ])
    for (const key of GLOBAL_PREFERENCE_KEYS) expect(isGlobalPreferenceKey(key)).toBe(true)
    for (const key of ['DEEPSEEK_API_KEY', 'magua.futurePreference', '', null, 3]) {
      expect(isGlobalPreferenceKey(key)).toBe(false)
    }
  })

  it('validates each value against its fixed domain', () => {
    expect(isValidGlobalPreferenceValue('magua.locale', 'zh-TW')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.locale', 'xx')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '19')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '20')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '17.5')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '7')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '73')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorFontSize', '18px')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '2.1')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '2')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '1.75')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '0.9')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '4.01')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorLineHeight', '2.1x')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.editorFontFamily', 'serif')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.editorFontFamily', 'custom')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.advancedTools', '1')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.advancedTools', 'true')).toBe(false)
    for (const value of ['auto', 'novel', 'fanfic', 'roleplay', 'creative', 'amber']) {
      expect(isValidGlobalPreferenceValue('magua.accentColor', value), value).toBe(true)
    }
    for (const value of ['', 'violet', 'auto ']) {
      expect(isValidGlobalPreferenceValue('magua.accentColor', value), value).toBe(false)
    }
    for (const value of ['auto', 'none', 'night', 'clouds', 'tea', 'workbench']) {
      expect(isValidGlobalPreferenceValue('magua.sceneBackground', value), value).toBe(true)
    }
    for (const value of ['', 'forest', 'Night']) {
      expect(isValidGlobalPreferenceValue('magua.sceneBackground', value), value).toBe(false)
    }
    for (const value of ['comfortable', 'compact']) {
      expect(isValidGlobalPreferenceValue('magua.interfaceDensity', value), value).toBe(true)
    }
    for (const value of ['', 'cozy', 'Compact']) {
      expect(isValidGlobalPreferenceValue('magua.interfaceDensity', value), value).toBe(false)
    }
    for (const value of ['light', 'dark', 'system']) {
      expect(isValidGlobalPreferenceValue('magua.themePreference', value), value).toBe(true)
    }
    for (const value of ['', 'auto', 'Dark']) {
      expect(isValidGlobalPreferenceValue('magua.themePreference', value), value).toBe(false)
    }
  })

  it('accepts canonical shortcuts and bounded command maps only', () => {
    expect(isValidGlobalPreferenceValue('magua.paletteShortcut', 'Ctrl+Shift+P')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.paletteShortcut', 'Alt+ArrowLeft')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.paletteShortcut', 'P')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.paletteShortcut', 'Shift+Ctrl+P')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.paletteShortcut', 'Ctrl+P+')).toBe(false)
    expect(isValidGlobalPreferenceValue('magua.commandShortcuts', '{}')).toBe(true)
    expect(isValidGlobalPreferenceValue('magua.commandShortcuts', '{"save":"Ctrl+Alt+S"}')).toBe(true)
    for (const raw of ['not-json', '[]', '{"save":3}', '{"save":"S"}', '{"":"Ctrl+S"}',
      JSON.stringify({ save: 'Ctrl+S', padding: 'x'.repeat(17_000) })]) {
      expect(isValidGlobalPreferenceValue('magua.commandShortcuts', raw), raw).toBe(false)
    }
  })

  it('parses only complete schema 1 documents', () => {
    const valid = { schemaVersion: 1, revision: 4, values: { 'magua.locale': 'ja', 'magua.editorFontSize': '16' } }
    expect(parseGlobalPreferenceDocument(valid)).toEqual(valid)
    for (const raw of [null, [], 'x', { ...valid, schemaVersion: 2 }, { ...valid, revision: -1 },
      { ...valid, revision: 1.5 }, { ...valid, values: [] }, { ...valid, values: { 'magua.locale': 'xx' } },
      { ...valid, values: { 'magua.credential': 'secret' } }, { ...valid, extra: true }]) {
      expect(parseGlobalPreferenceDocument(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('parses structural update payloads without accepting arbitrary domains', () => {
    expect(parseGlobalPreferenceUpdate(update())).toEqual(update())
    expect(parseGlobalPreferenceUpdate({ key: 'magua.unknown', value: 'x', expectedRevision: 0 }))
      .toEqual({ key: 'magua.unknown', value: 'x', expectedRevision: 0 })
    for (const raw of [null, [], {}, { ...update(), value: 19 }, { ...update(), expectedRevision: '0' },
      { ...update(), expectedRevision: -1 }, { ...update(), expectedRevision: Number.MAX_SAFE_INTEGER + 1 }]) {
      expect(parseGlobalPreferenceUpdate(raw), JSON.stringify(raw)).toBeNull()
    }
  })

  it('increments revision once and returns a receipt for a real change', () => {
    const result = planGlobalPreferenceUpdate(EMPTY, update())
    expect(result).toEqual({
      ok: true,
      changed: true,
      snapshot: { schemaVersion: 1, revision: 1, values: { 'magua.editorFontSize': '19' } },
      receipt: { key: 'magua.editorFontSize', value: '19', revision: 1 },
    })
    expect(EMPTY).toEqual({ schemaVersion: 1, revision: 0, values: {} })
  })

  it('treats the same value at the current revision as a receipted no-op', () => {
    const current: GlobalPreferenceSnapshot = { schemaVersion: 1, revision: 2, values: { 'magua.editorFontSize': '19' } }
    expect(planGlobalPreferenceUpdate(current, update({ expectedRevision: 2 }))).toEqual({
      ok: true,
      changed: false,
      snapshot: current,
      receipt: { key: 'magua.editorFontSize', value: '19', revision: 2 },
    })
  })

  it('rejects stale revisions before touching the requested value', () => {
    const current: GlobalPreferenceSnapshot = { schemaVersion: 1, revision: 3, values: { 'magua.locale': 'ja' } }
    expect(planGlobalPreferenceUpdate(current, update({ expectedRevision: 2, key: 'unknown', value: 'bad' })))
      .toEqual({ ok: false, reason: 'revision-mismatch', snapshot: current })
  })

  it('rejects unknown keys and invalid values without changing the snapshot', () => {
    expect(planGlobalPreferenceUpdate(EMPTY, update({ key: 'magua.unknown' })))
      .toEqual({ ok: false, reason: 'unsupported-key', snapshot: EMPTY })
    expect(planGlobalPreferenceUpdate(EMPTY, update({ value: '999' })))
      .toEqual({ ok: false, reason: 'invalid-value', snapshot: EMPTY })
  })

  it('retains earlier values and never mutates the previous snapshot', () => {
    const first = planGlobalPreferenceUpdate(EMPTY, update())
    if (!first.ok) throw new Error('expected first update')
    const second = planGlobalPreferenceUpdate(first.snapshot, update({ key: 'magua.locale', value: 'ko', expectedRevision: 1 }))
    expect(second).toMatchObject({
      ok: true,
      changed: true,
      snapshot: { revision: 2, values: { 'magua.editorFontSize': '19', 'magua.locale': 'ko' } },
    })
    expect(first.snapshot).toEqual({ schemaVersion: 1, revision: 1, values: { 'magua.editorFontSize': '19' } })
  })
})
