/** Global scene background preference for the blank conversation hero. */

/** Browser key for the chosen scene background. */
export const SCENE_BACKGROUND_KEY = 'magua.sceneBackground'

/** Window event announcing a scene background write. */
export const SCENE_BACKGROUND_CHANGED_EVENT = 'magua:scene-background-changed'

/** CSS custom property selecting the scene crop inside the hero. */
export const SCENE_BACKGROUND_POSITION_VARIABLE = '--magua-hero-position'

/** CSS custom property hiding the hero illustration for the no-image choice. */
export const SCENE_BACKGROUND_DISPLAY_VARIABLE = '--magua-hero-display'

/** Explicit scene background choices; `auto` follows the current mode's artwork. */
export const SCENE_BACKGROUND_IDS = ['none', 'night', 'clouds', 'tea', 'workbench'] as const

/** One explicit scene background. */
export type SceneBackgroundId = (typeof SCENE_BACKGROUND_IDS)[number]

/** Stored scene background preference. */
export type SceneBackgroundPreference = 'auto' | SceneBackgroundId

const POSITION: Readonly<Record<Exclude<SceneBackgroundId, 'none'>, string>> = {
  night: '0 0',
  clouds: '100% 0',
  tea: '0 100%',
  workbench: '100% 100%',
}

/** Minimal storage face for the scene background preference. */
export interface SceneBackgroundStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Minimal root element face needed to apply the hero scene variables. */
export interface SceneBackgroundRoot {
  style: {
    setProperty(name: string, value: string): void
    removeProperty(name: string): void
  }
}

/**
 * Read the stored scene background without writing another value.
 * @param storage - browser storage for this renderer, or undefined outside the browser.
 * @returns a known preference; missing, corrupt, or unreadable values fall back to `auto`.
 */
export function readSceneBackground(storage: Pick<SceneBackgroundStorage, 'getItem'> | undefined): SceneBackgroundPreference {
  if (storage === undefined) return 'auto'
  let value: string | null
  try {
    value = storage.getItem(SCENE_BACKGROUND_KEY)
  } catch {
    return 'auto'
  }
  return value === 'auto' || SCENE_BACKGROUND_IDS.includes(value as SceneBackgroundId)
    ? value as SceneBackgroundPreference
    : 'auto'
}

/**
 * Persist a scene background only after reading the exact value back.
 * @param storage - browser storage for this renderer.
 * @param value - preference selected by the author.
 * @returns whether the exact value was read back from storage.
 */
export function writeSceneBackground(
  storage: SceneBackgroundStorage | undefined,
  value: SceneBackgroundPreference,
): boolean {
  if (storage === undefined) return false
  try {
    storage.setItem(SCENE_BACKGROUND_KEY, value)
    return storage.getItem(SCENE_BACKGROUND_KEY) === value
  } catch {
    return false
  }
}

/**
 * Apply or clear the document-level scene variables without writing storage.
 * @param root - document root whose inline custom properties are updated.
 * @param preference - stored scene background preference.
 */
export function applySceneBackground(
  root: SceneBackgroundRoot,
  preference: SceneBackgroundPreference,
): void {
  if (preference === 'auto') {
    root.style.removeProperty(SCENE_BACKGROUND_POSITION_VARIABLE)
    root.style.removeProperty(SCENE_BACKGROUND_DISPLAY_VARIABLE)
    return
  }
  if (preference === 'none') {
    root.style.removeProperty(SCENE_BACKGROUND_POSITION_VARIABLE)
    root.style.setProperty(SCENE_BACKGROUND_DISPLAY_VARIABLE, 'none')
    return
  }
  root.style.setProperty(SCENE_BACKGROUND_DISPLAY_VARIABLE, 'flex')
  root.style.setProperty(SCENE_BACKGROUND_POSITION_VARIABLE, POSITION[preference])
}
