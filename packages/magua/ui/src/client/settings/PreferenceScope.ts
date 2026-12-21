/** Preference scopes and the explicit allowlist shared with the Desktop preference store. */
import {
  GLOBAL_PREFERENCE_KEYS,
  isGlobalPreferenceKey,
  type GlobalPreferenceKey,
} from '@magua/workspace-core/preferences'

/**
 * Where a preference value belongs. `global` values are basic preferences that
 * may be shared across workspaces; `workspace` values stay in their own
 * Electron partition or browser storage and are never copied between areas.
 */
export type PreferenceScope = 'global' | 'workspace'

/**
 * Existing localStorage keys whose raw values may participate in an explicit
 * global share. The same list is enforced by the Desktop store; this module
 * only classifies and reads values and performs no synchronization.
 */
export const GLOBAL_SHARED_PREFERENCE_KEYS = GLOBAL_PREFERENCE_KEYS

/** One key allowed on the global sharing path. */
export type GlobalSharedPreferenceKey = GlobalPreferenceKey

/**
 * Settings keys that stay workspace-scoped. Any key outside
 * {@link GLOBAL_SHARED_PREFERENCE_KEYS} — including credentials, provider
 * secrets, session content, and unknown future keys — is classified as
 * workspace-scoped, so it never reaches the global sharing path by default.
 */
export const WORKSPACE_PREFERENCE_KEYS = [
  'magua.autosave',
  'magua.trashKeep',
  'magua.trashMaxAge',
  'magua.backupKeep',
] as const

/** One known workspace-only preference key. */
export type WorkspacePreferenceKey = (typeof WORKSPACE_PREFERENCE_KEYS)[number]

/**
 * Check whether a storage key is on the global sharing allowlist.
 * @param key - raw localStorage key.
 * @returns true when the key is an explicitly allowed basic preference.
 */
export function isGlobalSharedPreferenceKey(key: string): key is GlobalSharedPreferenceKey {
  return isGlobalPreferenceKey(key)
}

/**
 * Classify a storage key without reading or changing its value.
 * Unknown keys are workspace-scoped so unlisted content cannot be shared.
 * @param key - raw localStorage key.
 * @returns the key's scope.
 */
export function preferenceScopeOf(key: string): PreferenceScope {
  return isGlobalSharedPreferenceKey(key) ? 'global' : 'workspace'
}

/** Minimal read-only storage face needed by the preference readers. */
export interface PreferenceReader {
  getItem(key: string): string | null
}

/** One allowlisted preference value exactly as it is stored. */
export interface SharedPreferenceValue {
  readonly key: GlobalSharedPreferenceKey
  readonly value: string
}

/**
 * Read allowlisted global preference values without changing them.
 *
 * The returned strings are the raw stored values. This function never writes,
 * deletes, migrates, or copies values, does not read credentials or session
 * content, and does not synchronize preferences across workspaces; the
 * desktop partition remains the owner of localStorage. Legacy values stay in
 * place, so a multi-workspace restart migration is intentionally not claimed.
 * @param storage - read-only localStorage-like source for the current renderer.
 * @returns present allowlisted entries in allowlist order; missing keys are omitted.
 */
export function readSharedPreferences(storage: PreferenceReader): readonly SharedPreferenceValue[] {
  const values: SharedPreferenceValue[] = []
  for (const key of GLOBAL_SHARED_PREFERENCE_KEYS) {
    const value = storage.getItem(key)
    if (value !== null) values.push({ key, value })
  }
  return values
}

/**
 * Read one allowlisted preference exactly as stored.
 * @param storage - read-only localStorage-like source for the current renderer.
 * @param key - raw localStorage key; non-allowlisted keys are not read.
 * @returns the raw stored value, or null when absent or not allowlisted.
 */
export function readSharedPreference(storage: PreferenceReader, key: string): string | null {
  return isGlobalSharedPreferenceKey(key) ? storage.getItem(key) : null
}
