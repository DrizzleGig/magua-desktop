/** Bounded provenance snapshots for generated candidate drafts. */
import type {
  DraftEvidence, DraftEvidenceCitation, DraftEvidenceContext, DraftEvidenceModel, DraftEvidenceStage,
} from './types.ts'
import type { ContextCitation, ContextFreshness, ContextSectionKind } from './writing-context.ts'

/** Size caps applied when freezing or storing one draft provenance snapshot. */
export const DRAFT_EVIDENCE_LIMITS = {
  /** Longest stored author instruction, including a truncation ellipsis. */
  instructionChars: 500,
  /** Most section kinds stored from one compiled context. */
  sectionKinds: 16,
  /** Most citations stored on one draft. */
  citations: 24,
  /** Most context gaps stored on one draft. */
  gaps: 20,
  /** Longest stored gap token, including a truncation ellipsis. */
  gapChars: 200,
  /** Longest stored citation title, including a truncation ellipsis. */
  titleChars: 120,
  /** Longest stored provider, model, or reasoning effort string. */
  routeChars: 200,
} as const

const SECTION_KINDS: ReadonlySet<string> = new Set<ContextSectionKind>([
  'constraint', 'persona', 'current', 'canon', 'memory', 'summary', 'focus', 'style',
])
const SOURCE_KINDS: ReadonlySet<string> = new Set<ContextCitation['sourceKind']>([
  'persona', 'current', 'material', 'canon', 'chapter',
])
const FRESHNESS: ReadonlySet<string> = new Set<ContextFreshness>(['fresh', 'stale', 'unknown'])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isEvidenceModel(value: unknown): value is DraftEvidenceModel {
  return isRecord(value)
    && typeof value.provider === 'string'
    && typeof value.model === 'string'
    && (value.reasoningEffort === undefined || typeof value.reasoningEffort === 'string')
}

function isEvidenceContext(value: unknown): value is DraftEvidenceContext {
  if (!isRecord(value)) return false
  return Array.isArray(value.sectionKinds)
    && value.sectionKinds.every(kind => typeof kind === 'string' && SECTION_KINDS.has(kind))
    && typeof value.sectionCount === 'number' && Number.isInteger(value.sectionCount) && value.sectionCount >= 0
    && typeof value.citationCount === 'number' && Number.isInteger(value.citationCount) && value.citationCount >= 0
}

function isEvidenceCitation(value: unknown): value is DraftEvidenceCitation {
  if (!isRecord(value)) return false
  return typeof value.section === 'string' && SECTION_KINDS.has(value.section)
    && typeof value.sourceKind === 'string' && SOURCE_KINDS.has(value.sourceKind)
    && typeof value.sourceId === 'string'
    && (value.revision === undefined || typeof value.revision === 'number')
    && (value.chapterId === undefined || typeof value.chapterId === 'string')
    && (value.freshness === undefined
      || (typeof value.freshness === 'string' && FRESHNESS.has(value.freshness)))
    && (value.title === undefined || typeof value.title === 'string')
}

/**
 * Whether a persisted value is a complete draft provenance snapshot.
 * @param value - parsed JSON value.
 * @returns true when every required field has the documented type.
 */
export function isDraftEvidence(value: unknown): value is DraftEvidence {
  if (!isRecord(value)) return false
  if (value.stage !== 'draft' && value.stage !== 'revise') return false
  if (typeof value.instruction !== 'string') return false
  if (value.instructionTruncated !== undefined && typeof value.instructionTruncated !== 'boolean') return false
  if (!isEvidenceModel(value.model)) return false
  if (!isEvidenceContext(value.context)) return false
  if (!Array.isArray(value.citations) || !value.citations.every(isEvidenceCitation)) return false
  if (value.citationsTruncated !== undefined && typeof value.citationsTruncated !== 'boolean') return false
  if (!Array.isArray(value.gaps) || !value.gaps.every(gap => typeof gap === 'string')) return false
  if (value.gapsTruncated !== undefined && typeof value.gapsTruncated !== 'boolean') return false
  return typeof value.textTruncated === 'boolean'
}

/** Clip at a code-point boundary; the result takes at most `limit` UTF-16 code units and ends in an ellipsis when clipped. */
function clip(value: string, limit: number): { text: string; truncated: boolean } {
  if (value.length <= limit) return { text: value, truncated: false }
  let end = Math.max(0, limit - 1)
  if (end > 0) {
    const code = value.charCodeAt(end - 1)
    if (code >= 0xD800 && code <= 0xDBFF) end -= 1
  }
  return { text: `${value.slice(0, end)}…`, truncated: true }
}

/**
 * Copy one evidence snapshot keeping only whitelisted fields inside their size caps.
 * @param evidence - snapshot to bound; existing truncation flags are preserved.
 * @returns a stored-value copy that carries no uncapped lists, unknown fields, or extra citation fields.
 */
export function boundDraftEvidence(evidence: DraftEvidence): DraftEvidence {
  const instruction = clip(evidence.instruction, DRAFT_EVIDENCE_LIMITS.instructionChars)
  const provider = clip(evidence.model.provider, DRAFT_EVIDENCE_LIMITS.routeChars)
  const model = clip(evidence.model.model, DRAFT_EVIDENCE_LIMITS.routeChars)
  const effort = evidence.model.reasoningEffort === undefined
    ? undefined
    : clip(evidence.model.reasoningEffort, DRAFT_EVIDENCE_LIMITS.routeChars)
  const citations: DraftEvidenceCitation[] = evidence.citations
    .slice(0, DRAFT_EVIDENCE_LIMITS.citations)
    .map((citation) => {
      const title = citation.title === undefined
        ? undefined
        : clip(citation.title, DRAFT_EVIDENCE_LIMITS.titleChars).text
      return {
        section: citation.section,
        sourceKind: citation.sourceKind,
        sourceId: citation.sourceId,
        ...(citation.revision === undefined ? {} : { revision: citation.revision }),
        ...(citation.chapterId === undefined ? {} : { chapterId: citation.chapterId }),
        ...(citation.freshness === undefined ? {} : { freshness: citation.freshness }),
        ...(title === undefined ? {} : { title }),
      }
    })
  const gaps = evidence.gaps
    .slice(0, DRAFT_EVIDENCE_LIMITS.gaps)
    .map(gap => clip(gap, DRAFT_EVIDENCE_LIMITS.gapChars).text)
  const instructionTruncated = instruction.truncated || evidence.instructionTruncated === true
  const citationsTruncated = evidence.citationsTruncated === true
    || evidence.citations.length > DRAFT_EVIDENCE_LIMITS.citations
  const gapsTruncated = evidence.gapsTruncated === true || evidence.gaps.length > DRAFT_EVIDENCE_LIMITS.gaps
  return {
    stage: evidence.stage,
    instruction: instruction.text,
    ...(instructionTruncated || evidence.instructionTruncated !== undefined ? { instructionTruncated } : {}),
    model: {
      provider: provider.text,
      model: model.text,
      ...(effort === undefined ? {} : { reasoningEffort: effort.text }),
    },
    context: {
      sectionKinds: evidence.context.sectionKinds.slice(0, DRAFT_EVIDENCE_LIMITS.sectionKinds),
      sectionCount: evidence.context.sectionCount,
      citationCount: evidence.context.citationCount,
    },
    citations,
    ...(citationsTruncated || evidence.citationsTruncated !== undefined
      ? { citationsTruncated }
      : {}),
    gaps,
    ...(gapsTruncated || evidence.gapsTruncated !== undefined
      ? { gapsTruncated }
      : {}),
    textTruncated: evidence.textTruncated,
  }
}

/** Compiled context values frozen into one draft provenance snapshot. */
export interface DraftEvidenceContextInput {
  /** Section kinds in rendered order. */
  readonly sectionKinds: readonly ContextSectionKind[]
  /** Citations from the compiled context. */
  readonly citations: readonly ContextCitation[]
  /** Gaps reported for the compiled context. */
  readonly gaps: readonly string[]
  /** Whether the rendered context was clipped before reaching the model. */
  readonly textTruncated: boolean
  /**
   * Optional display titles keyed by `${sourceKind}:${sourceId}` or `${sourceKind}:${chapterId}`.
   * Only titles of cited sources are copied; titles are clipped by the evidence limits.
   */
  readonly titles?: ReadonlyMap<string, string>
}

/** Input for {@link buildDraftEvidence}. */
export interface BuildDraftEvidenceInput {
  /** Generation stage that produced the candidate. */
  readonly stage: DraftEvidenceStage
  /** Author instruction sent with the request. */
  readonly instruction: string
  /** Model route actually used for the generation stream. */
  readonly model: DraftEvidenceModel
  /** Compiled context accounting, citations, gaps, and clipping state. */
  readonly context: DraftEvidenceContextInput
}

function citationTitle(citation: ContextCitation, titles: ReadonlyMap<string, string> | undefined): string | undefined {
  if (titles === undefined) return undefined
  const direct = titles.get(`${citation.sourceKind}:${citation.sourceId}`)
  if (direct !== undefined) return direct
  if (citation.chapterId === undefined) return undefined
  return titles.get(`${citation.sourceKind}:${citation.chapterId}`)
}

/**
 * Freeze the actual generation route and compiled context of one successful draft.
 * @param input - stage, author instruction, resolved model route, and compiled context.
 * @returns bounded provenance evidence safe to store on a candidate draft.
 */
export function buildDraftEvidence(input: BuildDraftEvidenceInput): DraftEvidence {
  const citations: DraftEvidenceCitation[] = input.context.citations.map((citation) => {
    const title = citationTitle(citation, input.context.titles)
    return {
      section: citation.section,
      sourceKind: citation.sourceKind,
      sourceId: citation.sourceId,
      ...(citation.revision === undefined ? {} : { revision: citation.revision }),
      ...(citation.chapterId === undefined ? {} : { chapterId: citation.chapterId }),
      ...(citation.freshness === undefined ? {} : { freshness: citation.freshness }),
      ...(title === undefined || title.trim() === '' ? {} : { title }),
    }
  })
  return boundDraftEvidence({
    stage: input.stage,
    instruction: input.instruction,
    model: {
      provider: input.model.provider,
      model: input.model.model,
      ...(input.model.reasoningEffort === undefined ? {} : { reasoningEffort: input.model.reasoningEffort }),
    },
    context: {
      sectionKinds: [...input.context.sectionKinds],
      sectionCount: input.context.sectionKinds.length,
      citationCount: input.context.citations.length,
    },
    citations,
    gaps: [...input.context.gaps],
    textTruncated: input.context.textTruncated,
  })
}
