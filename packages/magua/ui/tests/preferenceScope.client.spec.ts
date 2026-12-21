import { describe, expect, it } from 'vitest'
import * as preferenceScope from '../src/client/settings/PreferenceScope.ts'
import {
  GLOBAL_SHARED_PREFERENCE_KEYS,
  WORKSPACE_PREFERENCE_KEYS,
  isGlobalSharedPreferenceKey,
  preferenceScopeOf,
  readSharedPreference,
  readSharedPreferences,
  type PreferenceReader,
} from '../src/client/settings/PreferenceScope.ts'

/** Read-only storage double that records every access and rejects any mutation. */
function recordingStorage(initial: Record<string, string>): PreferenceReader & { readonly reads: string[] } {
  const reads: string[] = []
  return {
    reads,
    getItem(key: string): string | null {
      reads.push(key)
      return initial[key] ?? null
    },
  }
}

describe('preference scope allowlist', () => {
  it('classifies global basics and workspace preferences by an explicit allowlist', () => {
    for (const key of GLOBAL_SHARED_PREFERENCE_KEYS) {
      expect(isGlobalSharedPreferenceKey(key)).toBe(true)
      expect(preferenceScopeOf(key)).toBe('global')
    }
    for (const key of WORKSPACE_PREFERENCE_KEYS) {
      expect(isGlobalSharedPreferenceKey(key)).toBe(false)
      expect(preferenceScopeOf(key)).toBe('workspace')
    }
    expect(GLOBAL_SHARED_PREFERENCE_KEYS).toEqual([
      'magua.locale',
      'magua.editorFontSize',
      'magua.editorLineHeight',
      'magua.editorFontFamily',
      'magua.paletteShortcut',
      'magua.commandShortcuts',
      'magua.advancedTools',
      'magua.accentColor',
      'magua.sceneBackground',
      'magua.interfaceDensity',
      'magua.themePreference',
    ])
    expect(WORKSPACE_PREFERENCE_KEYS).toEqual([
      'magua.autosave', 'magua.trashKeep', 'magua.trashMaxAge', 'magua.backupKeep',
    ])
  })

  it('keeps credentials, session content, and unknown keys off the global path', () => {
    const forbidden = [
      'DEEPSEEK_API_KEY',
      'magua.apiKey',
      'magua.credentials',
      'magua.providerKey',
      'magua.session',
      'magua.characters',
      'magua.characterMessages',
      'magua.characterGroups',
      'magua.characterGroupMessages',
      'magua.selectedBook',
      'magua.selectedChapter',
      'magua.libraryRoot',
      'magua.canon.history',
      'magua.onboarding.v1',
      'magua.workspace.v1',
      'magua.futureUnknownPreference',
    ]
    for (const key of forbidden) {
      expect(isGlobalSharedPreferenceKey(key), key).toBe(false)
      expect(preferenceScopeOf(key), key).toBe('workspace')
    }
    for (const key of GLOBAL_SHARED_PREFERENCE_KEYS) {
      expect(key.toLowerCase()).not.toMatch(/key|token|secret|credential|password|session|character|message|chapter|book|root/)
    }
  })

  it('reads allowlisted raw values without writing, deleting, migrating, or touching other keys', () => {
    const stored: Record<string, string> = {
      'magua.locale': 'zh-TW',
      'magua.editorFontSize': '19',
      'magua.editorLineHeight': '2.1',
      'magua.commandShortcuts': '{"save":"Ctrl+Alt+S"}',
      'DEEPSEEK_API_KEY': 'sk-must-not-be-read',
      'magua.characterMessages': '[{"text":"private draft"}]',
      'magua.autosave': '0',
    }
    const storage = recordingStorage(stored)
    const values = readSharedPreferences(storage)
    expect(values).toEqual([
      { key: 'magua.locale', value: 'zh-TW' },
      { key: 'magua.editorFontSize', value: '19' },
      { key: 'magua.editorLineHeight', value: '2.1' },
      { key: 'magua.commandShortcuts', value: '{"save":"Ctrl+Alt+S"}' },
    ])
    expect([...storage.reads].sort()).toEqual([...GLOBAL_SHARED_PREFERENCE_KEYS].sort())
    expect(storage.reads).not.toContain('DEEPSEEK_API_KEY')
    expect(storage.reads).not.toContain('magua.characterMessages')
    expect(storage.reads).not.toContain('magua.autosave')
    expect(stored).toEqual({
      'magua.locale': 'zh-TW',
      'magua.editorFontSize': '19',
      'magua.editorLineHeight': '2.1',
      'magua.commandShortcuts': '{"save":"Ctrl+Alt+S"}',
      'DEEPSEEK_API_KEY': 'sk-must-not-be-read',
      'magua.characterMessages': '[{"text":"private draft"}]',
      'magua.autosave': '0',
    })
  })

  it('reads one allowlisted preference and refuses every other key without a storage read', () => {
    const storage = recordingStorage({ 'magua.locale': 'ja', 'DEEPSEEK_API_KEY': 'secret' })
    expect(readSharedPreference(storage, 'magua.locale')).toBe('ja')
    expect(readSharedPreference(storage, 'DEEPSEEK_API_KEY')).toBeNull()
    expect(readSharedPreference(storage, 'magua.characters')).toBeNull()
    expect(storage.reads).toEqual(['magua.locale'])
  })

  it('exposes only scope classification and read-only helpers, with no write, delete, or migration surface', () => {
    expect(Object.keys(preferenceScope).filter(name => /set|write|delete|remove|migrate|sync|update/i.test(name))).toEqual([])
    expect(Object.keys(preferenceScope).sort()).toEqual([
      'GLOBAL_SHARED_PREFERENCE_KEYS',
      'WORKSPACE_PREFERENCE_KEYS',
      'isGlobalSharedPreferenceKey',
      'preferenceScopeOf',
      'readSharedPreference',
      'readSharedPreferences',
    ])
  })
})
