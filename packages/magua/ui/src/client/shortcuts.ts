/** One keyboard chord used to open the command palette. */

/** Storage key for the author's command-palette shortcut. */
export const PALETTE_SHORTCUT_STORAGE_KEY = 'magua.paletteShortcut'

/** Storage key for per-command shortcut bindings. */
export const COMMAND_SHORTCUTS_STORAGE_KEY = 'magua.commandShortcuts'

/** Custom event fired after the author changes any shortcut. */
export const SHORTCUTS_CHANGED_EVENT = 'magua:shortcuts-changed'

/** Command id to normalized shortcut chord. */
export type CommandShortcuts = Readonly<Record<string, string>>

/** Shortcut used when the author has not recorded one. */
export const DEFAULT_PALETTE_SHORTCUT = 'Ctrl+Shift+P'

const MODIFIER_KEYS = new Set(['Control', 'Shift', 'Alt', 'Meta'])
const UNSUPPORTED_KEYS = new Set(['Escape', 'Enter', 'Tab', 'Backspace', ' ', 'Dead'])

/** The keyboard fields a shortcut needs. */
export interface ShortcutEvent {
  readonly key: string
  readonly ctrlKey: boolean
  readonly altKey: boolean
  readonly shiftKey: boolean
  readonly metaKey: boolean
}

function shortcutKey(key: string): string {
  if (key.length === 1) return key.toUpperCase()
  return key
}

/**
 * Format a keyboard event as a stored shortcut.
 * @param event - keydown fields.
 * @returns the normalized chord, or null when it cannot be a palette shortcut.
 */
export function formatShortcut(event: ShortcutEvent): string | null {
  if (MODIFIER_KEYS.has(event.key) || UNSUPPORTED_KEYS.has(event.key)) return null
  if (!event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey) return null
  const key = shortcutKey(event.key)
  if (key.length > 12) return null
  const parts: string[] = []
  if (event.ctrlKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  if (event.shiftKey) parts.push('Shift')
  if (event.metaKey) parts.push('Meta')
  parts.push(key)
  return parts.join('+')
}

/**
 * Test whether a keyboard event matches the stored shortcut.
 * @param event - keydown fields.
 * @param shortcut - stored chord such as `Ctrl+Shift+P`.
 * @returns whether the chord matches.
 */
export function matchesShortcut(event: ShortcutEvent, shortcut: string): boolean {
  return formatShortcut(event) === shortcut
}

/**
 * Read the stored palette shortcut.
 * @param storage - local storage with `getItem`.
 * @returns the stored chord, or the default when empty.
 */
export function loadPaletteShortcut(storage: Pick<Storage, 'getItem'>): string {
  const stored = storage.getItem(PALETTE_SHORTCUT_STORAGE_KEY)?.trim() ?? ''
  return stored === '' ? DEFAULT_PALETTE_SHORTCUT : stored
}

/**
 * Persist the palette shortcut.
 * @param storage - local storage with `setItem`.
 * @param shortcut - normalized chord.
 */
export function savePaletteShortcut(storage: Pick<Storage, 'setItem'>, shortcut: string): void {
  storage.setItem(PALETTE_SHORTCUT_STORAGE_KEY, shortcut)
}

/**
 * Read per-command shortcuts, ignoring malformed or empty entries.
 * @param storage - local storage with `getItem`.
 * @returns command id to chord.
 */
export function loadCommandShortcuts(storage: Pick<Storage, 'getItem'>): CommandShortcuts {
  const raw = storage.getItem(COMMAND_SHORTCUTS_STORAGE_KEY)
  if (raw === null) return {}
  try {
    const parsed: unknown = JSON.parse(raw)
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return {}
    const result: Record<string, string> = {}
    for (const [id, value] of Object.entries(parsed)) {
      if (typeof value === 'string' && value.trim() !== '') result[id] = value.trim()
    }
    return result
  } catch {
    return {}
  }
}

/**
 * Persist per-command shortcuts.
 * @param storage - local storage with `setItem`.
 * @param shortcuts - command id to chord.
 */
export function saveCommandShortcuts(storage: Pick<Storage, 'setItem'>, shortcuts: CommandShortcuts): void {
  storage.setItem(COMMAND_SHORTCUTS_STORAGE_KEY, JSON.stringify(shortcuts))
}

/**
 * Find a conflicting shortcut.
 * @param shortcuts - current per-command bindings.
 * @param commandId - command being recorded.
 * @param chord - new chord.
 * @param paletteShortcut - chord that opens the palette.
 * @returns the conflicting command id, `__palette__`, or null when free.
 */
export function commandShortcutConflict(
  shortcuts: CommandShortcuts,
  commandId: string,
  chord: string,
  paletteShortcut: string,
): string | null {
  if (chord === paletteShortcut) return '__palette__'
  for (const [id, value] of Object.entries(shortcuts)) {
    if (id !== commandId && value === chord) return id
  }
  return null
}
