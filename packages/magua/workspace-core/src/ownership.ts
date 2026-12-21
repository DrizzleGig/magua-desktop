/** Legacy ownership suggestions for sessions and books. */
import { inferModeFromPreset } from './modes.ts'
import type { PresetConfidence } from './modes.ts'
import type { ModeId } from './types.ts'

/** Evidence available when assigning a legacy session to a workspace. */
export interface LegacySessionEvidence {
  /** Legacy session id. */
  readonly sessionId: string
  /** Effective preset projection, when one is known. */
  readonly preset?: string | null
  /** Mode of the parent session, when this session is a child, fork or side chat. */
  readonly parentModeId?: ModeId
  /** Whether the session is referenced by roleplay message storage. */
  readonly roleplayStorage?: boolean
  /** Whether the session points at a creative note. */
  readonly creativeNote?: boolean
}

/** Evidence available when assigning a legacy book to a workspace. */
export interface LegacyBookEvidence {
  /** Legacy book id. */
  readonly bookId: string
  /** Whether a fanfic origin/adaptation record points at the book. */
  readonly hasFanficOrigin?: boolean
  /** Author-selected destination, which always wins. */
  readonly authorChoice?: ModeId
}

/** One suggested owner plus whether the author must confirm it. */
export interface OwnershipSuggestion {
  /** Suggested mode, or undefined when no evidence identifies one. */
  readonly modeId: ModeId | undefined
  /** How strongly the evidence identifies the mode. */
  readonly confidence: PresetConfidence
  /** Whether the migration wizard must ask the author before writing. */
  readonly requiresConfirmation: boolean
  /** Human-readable explanation. */
  readonly reason: string
}

/**
 * Suggest an owner for a legacy session.
 * Parent inheritance and explicit storage markers outrank the effective preset;
 * the historical `long-form` default stays medium confidence.
 * @param evidence - legacy session facts.
 * @returns suggested owner and confirmation requirement.
 */
export function suggestSessionOwnership(evidence: LegacySessionEvidence): OwnershipSuggestion {
  if (evidence.parentModeId !== undefined) {
    return {
      modeId: evidence.parentModeId,
      confidence: 'high',
      requiresConfirmation: false,
      reason: 'child session inherits its parent workspace',
    }
  }
  if (evidence.roleplayStorage === true) {
    return {
      modeId: 'roleplay',
      confidence: 'high',
      requiresConfirmation: false,
      reason: 'session is referenced by roleplay storage',
    }
  }
  if (evidence.creativeNote === true) {
    return {
      modeId: 'creative',
      confidence: 'high',
      requiresConfirmation: false,
      reason: 'session is referenced by a creative note',
    }
  }
  const inference = inferModeFromPreset(evidence.preset)
  return {
    modeId: inference.modeId,
    confidence: inference.confidence,
    requiresConfirmation: inference.confidence !== 'high',
    reason: inference.reason,
  }
}

/**
 * Suggest an owner for a legacy book.
 * An author choice wins. A fanfic-origin record is a suggestion only; an
 * ordinary book has no reliable mode marker and stays unassigned.
 * @param evidence - legacy book facts.
 * @returns suggested owner and confirmation requirement.
 */
export function suggestBookOwnership(evidence: LegacyBookEvidence): OwnershipSuggestion {
  if (evidence.authorChoice !== undefined) {
    return {
      modeId: evidence.authorChoice,
      confidence: 'high',
      requiresConfirmation: false,
      reason: 'author selected the destination workspace',
    }
  }
  if (evidence.hasFanficOrigin === true) {
    return {
      modeId: 'fanfic',
      confidence: 'medium',
      requiresConfirmation: true,
      reason: 'book has a fanfic origin record but no explicit mode binding',
    }
  }
  return {
    modeId: undefined,
    confidence: 'low',
    requiresConfirmation: true,
    reason: 'ordinary book has no reliable mode marker',
  }
}
