/** Global accent preference and document-level accent override. */
import type { MaguaWorkspaceMode } from './onboarding/state.ts'

/** Color scheme keys of the design accent pairs. */
export type AccentColorScheme = 'light' | 'dark'

/** Browser key for the workspace accent preference. */
export const ACCENT_PREFERENCE_KEY = 'magua.accentColor'

/** Window event announcing an accent preference write. */
export const ACCENT_CHANGED_EVENT = 'magua:accent-changed'

/** CSS custom property consumed by Magua's scope token. */
export const ACCENT_CSS_VARIABLE = '--magua-accent-override'

/** Explicit accent preset IDs from the design kit. */
export const ACCENT_PRESET_IDS = ['novel', 'fanfic', 'roleplay', 'creative', 'amber'] as const

/** One explicit accent preset ID. */
export type AccentPresetId = (typeof ACCENT_PRESET_IDS)[number]

/** `auto` follows the active workspace mode; the others pin one preset. */
export type AccentPreference = 'auto' | AccentPresetId

/** Design accent pairs, light then dark, from tokens.json theme.modeAccent. */
export const ACCENT_PALETTES: Readonly<Record<AccentPresetId, Readonly<Record<AccentColorScheme, string>>>> = {
  novel: { light: '#7054c0', dark: '#bca7ff' },
  fanfic: { light: '#386cb1', dark: '#93bcff' },
  roleplay: { light: '#a14e6b', dark: '#f4aec4' },
  creative: { light: '#187561', dark: '#71d2bd' },
  amber: { light: '#b06725', dark: '#ffd091' },
}

/** Minimal storage face needed to read and verify the accent preference. */
export interface AccentStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Minimal root element face needed to apply the accent override. */
export interface AccentRoot {
  style: {
    setProperty(name: string, value: string): void
    removeProperty(name: string): void
  }
}

/**
 * Read the workspace accent preference without writing another value.
 * @param storage - browser storage for this renderer, or undefined outside the browser.
 * @returns a known preference; missing, corrupt, or unreadable values fall back to `auto`.
 */
export function readAccentPreference(storage: Pick<AccentStorage, 'getItem'> | undefined): AccentPreference {
  if (storage === undefined) return 'auto'
  let value: string | null
  try {
    value = storage.getItem(ACCENT_PREFERENCE_KEY)
  } catch {
    return 'auto'
  }
  return value === 'auto' || ACCENT_PRESET_IDS.includes(value as AccentPresetId)
    ? value as AccentPreference
    : 'auto'
}

/**
 * Persist an accent preference only after reading the exact stored value back.
 * @param storage - browser storage for this renderer.
 * @param value - preference selected by the author.
 * @returns whether the exact value was read back from storage.
 */
export function writeAccentPreference(storage: AccentStorage | undefined, value: AccentPreference): boolean {
  if (storage === undefined) return false
  try {
    storage.setItem(ACCENT_PREFERENCE_KEY, value)
    return storage.getItem(ACCENT_PREFERENCE_KEY) === value
  } catch {
    return false
  }
}

/**
 * Resolve which palette an accent preference names for one workspace mode.
 * @param preference - stored preference, `auto` follows the mode.
 * @param mode - active Magua workspace mode, or null before one is chosen.
 * @returns the resolved preset ID, or null when `auto` has no mode to follow.
 */
export function effectiveAccentPreset(
  preference: AccentPreference,
  mode: MaguaWorkspaceMode | null,
): AccentPresetId | null {
  return preference === 'auto' ? mode : preference
}

/**
 * Resolve one accent preference to the design token color for the active scheme.
 * @param preference - stored preference.
 * @param mode - active Magua workspace mode, or null before one is chosen.
 * @param scheme - resolved active theme color scheme.
 * @returns a CSS color, or null when `auto` has no mode to follow.
 */
export function accentColorFor(
  preference: AccentPreference,
  mode: MaguaWorkspaceMode | null,
  scheme: AccentColorScheme,
): string | null {
  const preset = effectiveAccentPreset(preference, mode)
  return preset === null ? null : ACCENT_PALETTES[preset][scheme]
}

/**
 * Apply or clear the document accent override without writing storage.
 * @param root - document root whose inline custom property is updated.
 * @param preference - stored accent preference.
 * @param mode - active Magua workspace mode, or null before one is chosen.
 * @param scheme - resolved active theme color scheme.
 */
export function applyAccentColor(
  root: AccentRoot,
  preference: AccentPreference,
  mode: MaguaWorkspaceMode | null,
  scheme: AccentColorScheme,
): void {
  const color = accentColorFor(preference, mode, scheme)
  if (color === null) root.style.removeProperty(ACCENT_CSS_VARIABLE)
  else root.style.setProperty(ACCENT_CSS_VARIABLE, color)
}
