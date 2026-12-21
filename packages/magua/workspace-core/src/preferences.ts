/**
 * Fixed schema for the allowlisted preferences shared across Magua workspaces.
 *
 * This module is browser-safe and owns no I/O. Desktop persists the same
 * document atomically, and the renderer classifies keys from this allowlist.
 */

/** Current persisted global-preference document version. */
export const GLOBAL_PREFERENCE_SCHEMA_VERSION = 1 as const

/** Basic preferences that may be shared across workspaces. */
export const GLOBAL_PREFERENCE_KEYS = [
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
] as const

/** One allowlisted global preference key. */
export type GlobalPreferenceKey = (typeof GLOBAL_PREFERENCE_KEYS)[number]

/** Validated values keyed by the fixed global preference list. */
export type GlobalPreferenceValues = Readonly<Partial<Record<GlobalPreferenceKey, string>>>

/** One immutable snapshot of the shared preferences. */
export interface GlobalPreferenceSnapshot {
  readonly schemaVersion: typeof GLOBAL_PREFERENCE_SCHEMA_VERSION
  readonly revision: number
  readonly values: GlobalPreferenceValues
}

/** A renderer request to replace one allowlisted value at an observed revision. */
export interface GlobalPreferenceUpdate {
  readonly key: string
  readonly value: string
  readonly expectedRevision: number
}

/** Persisted confirmation for a successful update or no-op. */
export interface GlobalPreferenceReceipt {
  readonly key: GlobalPreferenceKey
  readonly value: string
  readonly revision: number
}

/** Why an update was not applied. */
export type GlobalPreferenceUpdateRejection =
  | 'invalid-request'
  | 'unsupported-key'
  | 'invalid-value'
  | 'revision-mismatch'
  | 'revision-exhausted'

/** Result of applying one global preference update. */
export type GlobalPreferenceUpdateResult =
  | {
    readonly ok: true
    readonly changed: boolean
    readonly snapshot: GlobalPreferenceSnapshot
    readonly receipt: GlobalPreferenceReceipt
  }
  | {
    readonly ok: false
    readonly reason: GlobalPreferenceUpdateRejection
    /** Latest committed snapshot when one could be read; null for a malformed request. */
    readonly snapshot: GlobalPreferenceSnapshot | null
  }

/** Read/update capability used by a renderer through the Desktop preload. */
export interface GlobalPreferencePort {
  read(): Promise<GlobalPreferenceSnapshot>
  update(update: GlobalPreferenceUpdate): Promise<GlobalPreferenceUpdateResult>
}

const LOCALE_IDS = ['zh-CN', 'zh-TW', 'zh', 'en', 'ja', 'ko'] as const
const FONT_FAMILY_IDS = ['sans', 'serif', 'mono'] as const
const ACCENT_IDS = ['auto', 'novel', 'fanfic', 'roleplay', 'creative', 'amber'] as const
const SCENE_BACKGROUND_IDS = ['auto', 'none', 'night', 'clouds', 'tea', 'workbench'] as const
const INTERFACE_DENSITY_IDS = ['comfortable', 'compact'] as const
const THEME_PREFERENCE_IDS = ['light', 'dark', 'system'] as const
const SHORTCUT_MODIFIERS = ['Ctrl', 'Alt', 'Shift', 'Meta'] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isRevision(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0
}

function isBoundedDecimal(value: string, pattern: RegExp, minimum: number, maximum: number): boolean {
  if (!pattern.test(value)) return false
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= minimum && parsed <= maximum
}

function isShortcutChord(value: string): boolean {
  if (value.length === 0 || value.length > 64 || value.trim() !== value) return false
  const parts = value.split('+')
  const key = parts.at(-1)
  if (key === undefined || key.length === 0 || key.length > 20 || /\s/u.test(key)) return false
  if (SHORTCUT_MODIFIERS.some(modifier => modifier === key)) return false
  let previousModifier = -1
  for (const part of parts.slice(0, -1)) {
    const index = SHORTCUT_MODIFIERS.findIndex(modifier => modifier === part)
    if (index <= previousModifier) return false
    previousModifier = index
  }
  return previousModifier >= 0
}

function isCommandShortcutMap(raw: string): boolean {
  if (raw.length > 16_384) return false
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return false
  }
  if (!isRecord(parsed)) return false
  const entries = Object.entries(parsed)
  if (entries.length > 64) return false
  return entries.every(([command, chord]) =>
    command.length > 0 && command.length <= 128
    && typeof chord === 'string' && isShortcutChord(chord))
}

/**
 * Check whether a raw key belongs to the fixed global preference allowlist.
 * @param value - untrusted key candidate.
 * @returns true only for one of {@link GLOBAL_PREFERENCE_KEYS}.
 */
export function isGlobalPreferenceKey(value: unknown): value is GlobalPreferenceKey {
  return typeof value === 'string' && (GLOBAL_PREFERENCE_KEYS as readonly string[]).includes(value)
}

/**
 * Validate one value against its key's fixed domain without normalizing it.
 * @param key - an allowlisted key.
 * @param value - candidate string value.
 * @returns whether the value is legal for that key.
 */
export function isValidGlobalPreferenceValue(key: GlobalPreferenceKey, value: string): boolean {
  switch (key) {
    case 'magua.locale': return LOCALE_IDS.some(id => id === value)
    case 'magua.editorFontSize': return isBoundedDecimal(value, /^\d{1,2}(?:\.\d{1,2})?$/u, 8, 72)
    case 'magua.editorLineHeight': return isBoundedDecimal(value, /^\d(?:\.\d{1,3})?$/u, 1, 4)
    case 'magua.editorFontFamily': return FONT_FAMILY_IDS.some(id => id === value)
    case 'magua.paletteShortcut': return isShortcutChord(value)
    case 'magua.commandShortcuts': return isCommandShortcutMap(value)
    case 'magua.advancedTools': return value === '0' || value === '1'
    case 'magua.accentColor': return ACCENT_IDS.some(id => id === value)
    case 'magua.sceneBackground': return SCENE_BACKGROUND_IDS.some(id => id === value)
    case 'magua.interfaceDensity': return INTERFACE_DENSITY_IDS.some(id => id === value)
    case 'magua.themePreference': return THEME_PREFERENCE_IDS.some(id => id === value)
  }
}

/**
 * Parse a complete persisted document, rejecting unknown keys and invalid values.
 * @param input - parsed JSON value from disk.
 * @returns a validated snapshot, or null when the document is not schema 1.
 */
export function parseGlobalPreferenceDocument(input: unknown): GlobalPreferenceSnapshot | null {
  if (!isRecord(input)) return null
  const topLevelKeys = Object.keys(input)
  if (topLevelKeys.length !== 3
    || !topLevelKeys.includes('schemaVersion')
    || !topLevelKeys.includes('revision')
    || !topLevelKeys.includes('values')) return null
  if (input.schemaVersion !== GLOBAL_PREFERENCE_SCHEMA_VERSION || !isRevision(input.revision)) return null
  if (!isRecord(input.values)) return null
  const values: Partial<Record<GlobalPreferenceKey, string>> = {}
  for (const [key, value] of Object.entries(input.values)) {
    if (!isGlobalPreferenceKey(key) || typeof value !== 'string' || !isValidGlobalPreferenceValue(key, value)) return null
    values[key] = value
  }
  return { schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION, revision: input.revision, values }
}

/**
 * Validate the structural fields of a renderer update request.
 * @param input - untrusted IPC payload.
 * @returns a typed request candidate, or null when fields have the wrong types.
 */
export function parseGlobalPreferenceUpdate(input: unknown): GlobalPreferenceUpdate | null {
  if (!isRecord(input) || typeof input.key !== 'string' || typeof input.value !== 'string'
    || !isRevision(input.expectedRevision)) return null
  return { key: input.key, value: input.value, expectedRevision: input.expectedRevision }
}

/**
 * Apply one validated update to a snapshot without changing the input.
 * @param current - latest committed snapshot.
 * @param update - structurally valid update request.
 * @returns the next snapshot and receipt, or the rejection with the latest snapshot.
 */
export function planGlobalPreferenceUpdate(
  current: GlobalPreferenceSnapshot,
  update: GlobalPreferenceUpdate,
): GlobalPreferenceUpdateResult {
  if (update.expectedRevision !== current.revision) {
    return { ok: false, reason: 'revision-mismatch', snapshot: current }
  }
  if (!isGlobalPreferenceKey(update.key)) {
    return { ok: false, reason: 'unsupported-key', snapshot: current }
  }
  if (!isValidGlobalPreferenceValue(update.key, update.value)) {
    return { ok: false, reason: 'invalid-value', snapshot: current }
  }
  if (current.values[update.key] === update.value) {
    return {
      ok: true,
      changed: false,
      snapshot: current,
      receipt: { key: update.key, value: update.value, revision: current.revision },
    }
  }
  if (current.revision >= Number.MAX_SAFE_INTEGER) {
    return { ok: false, reason: 'revision-exhausted', snapshot: current }
  }
  const revision = current.revision + 1
  const snapshot: GlobalPreferenceSnapshot = {
    schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION,
    revision,
    values: { ...current.values, [update.key]: update.value },
  }
  return {
    ok: true,
    changed: true,
    snapshot,
    receipt: { key: update.key, value: update.value, revision },
  }
}
