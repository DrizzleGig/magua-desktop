import { describe, expect, it } from 'vitest'
import {
  DEFAULT_PALETTE_SHORTCUT,
  commandShortcutConflict,
  formatShortcut,
  loadCommandShortcuts,
  loadPaletteShortcut,
  matchesShortcut,
  saveCommandShortcuts,
  savePaletteShortcut,
} from '../src/client/shortcuts.ts'

const event = (key: string, modifiers: Partial<Record<'ctrlKey' | 'altKey' | 'shiftKey' | 'metaKey', boolean>> = {}) => ({
  key,
  ctrlKey: modifiers.ctrlKey === true,
  altKey: modifiers.altKey === true,
  shiftKey: modifiers.shiftKey === true,
  metaKey: modifiers.metaKey === true,
})

describe('formatShortcut', () => {
  it('formats the default chord', () => {
    expect(formatShortcut(event('p', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl+Shift+P')
  })

  it('rejects bare keys and modifier-only events', () => {
    expect(formatShortcut(event('p'))).toBeNull()
    expect(formatShortcut(event('Control', { ctrlKey: true }))).toBeNull()
  })

  it('rejects keys reserved for typing or cancelling', () => {
    expect(formatShortcut(event('Enter', { ctrlKey: true }))).toBeNull()
    expect(formatShortcut(event('Escape', { ctrlKey: true }))).toBeNull()
  })

  it('supports function keys', () => {
    expect(formatShortcut(event('F9'))).toBeNull()
    expect(formatShortcut(event('F9', { altKey: true }))).toBe('Alt+F9')
  })
})

describe('matchesShortcut', () => {
  it('matches the stored chord ignoring key case', () => {
    expect(matchesShortcut(event('P', { ctrlKey: true, shiftKey: true }), 'Ctrl+Shift+P')).toBe(true)
    expect(matchesShortcut(event('p', { ctrlKey: true }), 'Ctrl+Shift+P')).toBe(false)
  })
})

describe('loadPaletteShortcut', () => {
  it('falls back to the default when nothing is stored', () => {
    expect(loadPaletteShortcut({ getItem: () => null })).toBe(DEFAULT_PALETTE_SHORTCUT)
    expect(loadPaletteShortcut({ getItem: () => '  ' })).toBe(DEFAULT_PALETTE_SHORTCUT)
  })

  it('reads and writes the stored chord', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
    savePaletteShortcut(storage, 'Alt+P')
    expect(loadPaletteShortcut(storage)).toBe('Alt+P')
  })
})

describe('command shortcuts', () => {
  it('loads valid entries and ignores malformed storage', () => {
    expect(loadCommandShortcuts({ getItem: () => null })).toEqual({})
    expect(loadCommandShortcuts({ getItem: () => '{bad json' })).toEqual({})
    expect(loadCommandShortcuts({ getItem: () => JSON.stringify({ save: ' Ctrl+Alt+S ', bad: 1, empty: ' ' }) }))
      .toEqual({ save: 'Ctrl+Alt+S' })
  })

  it('saves and reloads the map', () => {
    const values = new Map<string, string>()
    const storage = {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => { values.set(key, value) },
    }
    saveCommandShortcuts(storage, { save: 'Ctrl+Alt+S' })
    expect(loadCommandShortcuts(storage)).toEqual({ save: 'Ctrl+Alt+S' })
  })

  it('detects palette and other-command conflicts', () => {
    const shortcuts = { save: 'Ctrl+Alt+S', next: 'Ctrl+Alt+N' }
    expect(commandShortcutConflict(shortcuts, 'save', 'Ctrl+Alt+S', 'Ctrl+Shift+P')).toBeNull()
    expect(commandShortcutConflict(shortcuts, 'export', 'Ctrl+Alt+S', 'Ctrl+Shift+P')).toBe('save')
    expect(commandShortcutConflict(shortcuts, 'export', 'Ctrl+Shift+P', 'Ctrl+Shift+P')).toBe('__palette__')
    expect(commandShortcutConflict(shortcuts, 'export', 'Ctrl+Alt+E', 'Ctrl+Shift+P')).toBeNull()
  })
})
