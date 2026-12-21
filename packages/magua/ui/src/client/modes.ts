/** Map the active agent preset to the Magua product surface. */

/** The four product modes plus the pre-preset fallback. */
export type MaguaMode = 'long-form' | 'fanfic' | 'character' | 'creative' | 'unknown'

/** Locale keys for the mode badge. */
export const MODE_LABEL: Record<MaguaMode, 'mode.longForm' | 'mode.fanfic' | 'mode.character' | 'mode.creative' | 'mode.unknown'> = {
  'long-form': 'mode.longForm',
  fanfic: 'mode.fanfic',
  character: 'mode.character',
  creative: 'mode.creative',
  unknown: 'mode.unknown',
}

/**
 * Resolve the product surface from the session's agent-preset id.
 * @param preset - `agentPreset` projection value.
 * @returns the matching product mode.
 */
export function modeOfPreset(preset: string | null | undefined): MaguaMode {
  switch (preset) {
    case 'long-form': return 'long-form'
    case 'fanfic': return 'fanfic'
    case 'character-chat': return 'character'
    case 'creative': return 'creative'
    default: return 'unknown'
  }
}

/**
 * Whether the current mode reads and writes novel books.
 * @param mode - product mode.
 * @returns true for long-form and fanfic.
 */
export function isNovelMode(mode: MaguaMode): boolean {
  return mode === 'long-form' || mode === 'fanfic'
}
