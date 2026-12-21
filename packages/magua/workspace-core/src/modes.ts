/** Fixed mode ids and their default agent presets. */
import type { ModeId } from './types.ts'

/** Every product mode in canonical order. */
export const MODE_IDS = ['novel', 'fanfic', 'roleplay', 'creative'] as const

/** Default agent preset for each product mode. */
export const MODE_PRESETS: Readonly<Record<ModeId, string>> = {
  novel: 'long-form',
  fanfic: 'fanfic',
  roleplay: 'character-chat',
  creative: 'creative',
}

/** Confidence of a legacy preset inference. */
export type PresetConfidence = 'high' | 'medium' | 'low'

/** Suggested mode for a legacy preset, with the reason it is not certain. */
export interface PresetInference {
  /** Suggested mode, or undefined when the preset cannot identify one. */
  readonly modeId: ModeId | undefined
  /** How strongly the preset identifies the mode. */
  readonly confidence: PresetConfidence
  /** Human-readable explanation. */
  readonly reason: string
}

/**
 * @param value - candidate mode id.
 * @returns whether the value is one of the four fixed modes.
 */
export function isModeId(value: unknown): value is ModeId {
  return value === 'novel' || value === 'fanfic' || value === 'roleplay' || value === 'creative'
}

/**
 * @param mode - product mode.
 * @returns its default agent preset.
 */
export function presetForMode(mode: ModeId): string {
  return MODE_PRESETS[mode]
}

/**
 * @param preset - effective agent preset, possibly null or unknown.
 * @returns the mode that preset normally identifies, if any.
 */
export function modeForPreset(preset: string | null | undefined): ModeId | undefined {
  if (preset === null || preset === undefined) return undefined
  switch (preset) {
    case 'long-form': return 'novel'
    case 'fanfic': return 'fanfic'
    case 'character-chat': return 'roleplay'
    case 'creative': return 'creative'
    default: return undefined
  }
}

/**
 * Suggest an owner for a legacy session from its effective preset.
 * `long-form` stays medium because it is also the historical default, so a
 * missing or changed preset can point at the novel workspace without evidence.
 * @param preset - effective preset projection, not the session creation header.
 * @returns suggested mode plus confidence and reason.
 */
export function inferModeFromPreset(preset: string | null | undefined): PresetInference {
  const modeId = modeForPreset(preset)
  if (modeId === 'fanfic') return { modeId, confidence: 'high', reason: 'effective preset is fanfic' }
  if (modeId === 'roleplay') return { modeId, confidence: 'high', reason: 'effective preset is character-chat' }
  if (modeId === 'creative') return { modeId, confidence: 'high', reason: 'effective preset is creative' }
  if (modeId === 'novel') {
    return { modeId, confidence: 'medium', reason: 'effective preset is long-form, which is also the legacy default' }
  }
  return { modeId: undefined, confidence: 'low', reason: 'no effective preset identifies a workspace' }
}
