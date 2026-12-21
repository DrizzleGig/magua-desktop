/** Persisted first-run state for the Magua onboarding flow. */

/** The four product modes the launcher offers. */
export type MaguaWorkspaceMode = 'novel' | 'fanfic' | 'roleplay' | 'creative'

/** Answers collected on the last onboarding page. */
export interface OnboardingSurvey {
  /** What the author mainly wants to write. */
  goal?: 'serial' | 'fanfic' | 'roleplay' | 'experiment'
  /** How much writing experience the author reports. */
  experience?: 'new' | 'daily' | 'casual'
}

/** The whole persisted onboarding state. */
export interface OnboardingState {
  version: 1
  /** Cached credential state; the guard still asks the host at boot. */
  hasApiKey: boolean
  hasCompletedOnboarding: boolean
  activeMode: MaguaWorkspaceMode | null
  completedAt?: string
  survey?: OnboardingSurvey
}

/** Which surface the guard renders. */
export type OnboardingStep = 'api-key' | 'intro' | 'launcher' | 'workspace'

/** localStorage key holding {@link OnboardingState}. */
export const ONBOARDING_STORAGE_KEY = 'magua.onboarding.v1'
/** localStorage key holding the latest {@link OnboardingSurvey}. */
export const SURVEY_STORAGE_KEY = 'magua.survey.v1'
/** localStorage key holding the opt-in to show the mode hub on every startup. */
export const START_MODE_PICKER_KEY = 'magua.startModePicker.v1'

/** Window event emitted after the active mode changes. */
export const MODE_CHANGED_EVENT = 'magua:mode-changed'

/** Tell sidebar listeners that {@link OnboardingState.activeMode} moved. */
export function notifyModeChanged(): void {
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MODE_CHANGED_EVENT))
}
/** The four modes in launcher order. */
export const WORKSPACE_MODES: readonly MaguaWorkspaceMode[] = ['novel', 'fanfic', 'roleplay', 'creative']

/** Agent preset each workspace mode starts new sessions with. */
export const MODE_PRESET: Record<MaguaWorkspaceMode, 'long-form' | 'fanfic' | 'character-chat' | 'creative'> = {
  novel: 'long-form',
  fanfic: 'fanfic',
  roleplay: 'character-chat',
  creative: 'creative',
}

/** The minimal storage surface the module needs. */
export interface OnboardingStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
  removeItem(key: string): void
}

/** @returns the state of a browser that has never completed a step. */
export function defaultOnboardingState(): OnboardingState {
  return { version: 1, hasApiKey: false, hasCompletedOnboarding: false, activeMode: null }
}

/**
 * Read persisted state without throwing on corrupt or older values.
 * @param storage - browser storage, or undefined during server rendering.
 * @returns the parsed state, or the default state.
 */
export function readOnboardingState(storage: OnboardingStorage | undefined): OnboardingState {
  const fallback = defaultOnboardingState()
  if (storage === undefined) return fallback
  const raw = storage.getItem(ONBOARDING_STORAGE_KEY)
  if (raw === null || raw.trim() === '') return fallback
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return fallback
  }
  return normalizeOnboardingState(parsed)
}

/**
 * Coerce one persisted value into a usable state.
 * @param parsed - value read from storage.
 * @returns a state whose every field is valid.
 */
export function normalizeOnboardingState(parsed: unknown): OnboardingState {
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return defaultOnboardingState()
  const record = parsed as Record<string, unknown>
  const mode = record.activeMode
  const survey = readSurvey(record.survey)
  return {
    version: 1,
    hasApiKey: record.hasApiKey === true,
    hasCompletedOnboarding: record.hasCompletedOnboarding === true,
    activeMode: typeof mode === 'string' && (WORKSPACE_MODES as readonly string[]).includes(mode)
      ? mode as MaguaWorkspaceMode
      : null,
    ...(typeof record.completedAt === 'string' && record.completedAt !== '' ? { completedAt: record.completedAt } : {}),
    ...(survey === undefined ? {} : { survey }),
  }
}

function readSurvey(value: unknown): OnboardingSurvey | undefined {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return undefined
  const record = value as Record<string, unknown>
  const goal = record.goal
  const experience = record.experience
  const survey: OnboardingSurvey = {}
  if (goal === 'serial' || goal === 'fanfic' || goal === 'roleplay' || goal === 'experiment') survey.goal = goal
  if (experience === 'new' || experience === 'daily' || experience === 'casual') survey.experience = experience
  return Object.keys(survey).length === 0 ? undefined : survey
}

/**
 * Persist the whole state, ignoring storage failures so a blocked
 * localStorage never breaks the app.
 * @param storage - browser storage.
 * @param state - state to write.
 */
export function writeOnboardingState(storage: OnboardingStorage | undefined, state: OnboardingState): void {
  if (storage === undefined) return
  try {
    storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(state))
    if (state.survey !== undefined) storage.setItem(SURVEY_STORAGE_KEY, JSON.stringify(state.survey))
  } catch {
    // Storage is optional: the next boot falls back to the default state.
  }
}

/**
 * Read the opt-in that shows the mode hub at startup instead of the last workspace.
 * @param storage - browser storage, or undefined during server rendering.
 * @param fallback - default for authors who have not selected a startup preference.
 * @returns whether the mode picker should appear at startup.
 */
export function readStartWithModePicker(storage: Pick<OnboardingStorage, 'getItem'> | undefined, fallback = false): boolean {
  if (storage === undefined) return fallback
  try {
    const value = storage.getItem(START_MODE_PICKER_KEY)
    return value === '1' || (value !== '0' && fallback)
  } catch {
    return fallback
  }
}

/**
 * Persist and read back the startup mode-picker preference.
 * @param storage - browser storage.
 * @param enabled - whether the mode hub should show at startup.
 * @returns whether the exact value was read back from storage.
 */
export function writeStartWithModePicker(storage: OnboardingStorage | undefined, enabled: boolean): boolean {
  if (storage === undefined) return false
  const value = enabled ? '1' : '0'
  try {
    storage.setItem(START_MODE_PICKER_KEY, value)
    return storage.getItem(START_MODE_PICKER_KEY) === value
  } catch {
    return false
  }
}

/**
 * Decide which surface the guard renders.
 * @param state - persisted onboarding state.
 * @param keyConfigured - live credential check from the host.
 * @returns the surface to render.
 */
export function onboardingStep(state: OnboardingState, keyConfigured: boolean): OnboardingStep {
  if (!keyConfigured) return 'api-key'
  if (!state.hasCompletedOnboarding) return 'intro'
  if (state.activeMode === null) return 'launcher'
  return 'workspace'
}

/** @param state - current state. @param hasApiKey - live credential result. @returns updated state. */
export function withApiKey(state: OnboardingState, hasApiKey: boolean): OnboardingState {
  return state.hasApiKey === hasApiKey ? state : { ...state, hasApiKey }
}

/**
 * Refresh the cached credential flag from the live host result.
 *
 * The cached flag never clears intro completion: a transient credential
 * failure must not send a returning author through the tour again.
 * @param state - current state.
 * @param hasApiKey - live credential result.
 * @returns state with the fresh key flag.
 */
export function syncApiKey(state: OnboardingState, hasApiKey: boolean): OnboardingState {
  return withApiKey(state, hasApiKey)
}

/**
 * Record the intro/survey completion.
 * @param state - current state.
 * @param survey - answers, or undefined when the author skipped the survey.
 * @param now - completion timestamp source.
 * @returns completed state.
 */
export function completeOnboarding(state: OnboardingState, survey: OnboardingSurvey | undefined, now: Date): OnboardingState {
  return {
    ...state,
    hasCompletedOnboarding: true,
    completedAt: now.toISOString(),
    ...(survey === undefined ? {} : { survey }),
  }
}

/** @param state - current state. @param mode - workspace the author chose. @returns state entering that mode. */
export function selectMode(state: OnboardingState, mode: MaguaWorkspaceMode): OnboardingState {
  return { ...state, activeMode: mode }
}

/** @param state - current state. @returns state back at the launcher. */
export function clearMode(state: OnboardingState): OnboardingState {
  return { ...state, activeMode: null }
}

/** @param mode - workspace mode. @returns the preset new sessions start with. */
export function presetOfMode(mode: MaguaWorkspaceMode): (typeof MODE_PRESET)[MaguaWorkspaceMode] {
  return MODE_PRESET[mode]
}
