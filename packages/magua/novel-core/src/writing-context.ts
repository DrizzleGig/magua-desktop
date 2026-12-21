/**
 * Compile a traceable writing context for one chapter.
 *
 * Hard constraints and the current prose anchor the bundle. Canon, memories,
 * previous summaries, focus, and style are ranked by the existing deterministic
 * selector and carry their source ids and match terms. A token budget trims
 * low-priority sections first; gaps name missing or degraded evidence instead
 * of silently dropping it.
 */
import type { BookPersona, CanonEntry, ChapterMeta, ContextOverrides, Material } from './types.ts'
import { selectContext, selectRecentChapterSummaries } from './context-select.ts'
import type { ContextSelection, RecentChapterSummary } from './context-select.ts'

/** Stage of the writing task that consumes the bundle. */
export type WritingStage = 'draft' | 'revise' | 'review'

/** Ordered kinds of context evidence. */
export type ContextSectionKind =
  | 'constraint'
  | 'persona'
  | 'current'
  | 'canon'
  | 'memory'
  | 'summary'
  | 'focus'
  | 'style'

/** Freshness of a dated source such as a previous-chapter summary. */
export type ContextFreshness = 'fresh' | 'stale' | 'unknown'

/** One source citation attached to a section. */
export interface ContextCitation {
  readonly section: ContextSectionKind
  readonly sourceKind: 'persona' | 'current' | 'material' | 'canon' | 'chapter'
  readonly sourceId: string
  readonly revision?: number
  readonly chapterId?: string
  readonly matchTerms?: readonly string[]
  readonly freshness?: ContextFreshness
}

/** One rendered block of the context bundle. */
export interface ContextSection {
  readonly kind: ContextSectionKind
  readonly priority: number
  readonly title: string
  text: string
  readonly citations: readonly ContextCitation[]
}

/** Token accounting for one compile. */
export interface ContextBudget {
  readonly limit: number
  readonly estimated: number
  readonly trimmed: boolean
  readonly dropped: readonly ContextSectionKind[]
}

/** Compiled context plus source trace and evidence gaps. */
export interface ContextBundle {
  readonly mode: string
  readonly stage: WritingStage
  readonly goal: string
  readonly sections: readonly ContextSection[]
  readonly citations: readonly ContextCitation[]
  readonly budget: ContextBudget
  readonly gaps: readonly string[]
}

/** Persona fields the compiler may cite; `bookId` is optional for UI callers. */
export interface WritingPersona {
  readonly bookId?: string
  readonly protagonist: string
  readonly person: BookPersona['person']
  readonly voice: string
  readonly constraints: string
}

/** Input for {@link compileWritingContext}. */
export interface CompileWritingContextInput {
  /** Workspace mode, copied into the bundle for route policy. */
  readonly mode: string
  /** Stage that will consume the context. */
  readonly stage: WritingStage
  /** Author's task goal; empty records a gap. */
  readonly goal: string
  /** Current chapter title. */
  readonly title: string
  /** Current chapter prose, kept as the largest hard section. */
  readonly content: string
  /** Book id; null keeps library-wide materials visible. */
  readonly bookId: string | null
  /** Current chapter id, used to find previous summaries. */
  readonly chapterId?: string
  /** Base revision of the current prose, copied into its citation. */
  readonly baseRevision?: number
  /** Book persona; missing constraints records a gap. */
  readonly persona?: WritingPersona | null
  /** Every library material. */
  readonly materials: readonly Material[]
  /** Structured canon entries for the book. */
  readonly canonEntries: readonly CanonEntry[]
  /** Chapters in book order, used for previous summaries. */
  readonly chapters?: readonly ChapterMeta[]
  /** Per-chapter exclusions, forced inclusions, and focus. */
  readonly overrides?: ContextOverrides
  /** Maximum estimated tokens; defaults to 6000. */
  readonly budgetTokens?: number
  /** ISO instant used for summary freshness; defaults to now. */
  readonly now?: string
  /** Summaries older than this many days are marked stale; defaults to 90. */
  readonly staleAfterDays?: number
}

/** Priorities: higher survives a tight budget longer. */
const PRIORITY: Readonly<Record<ContextSectionKind, number>> = {
  constraint: 100,
  current: 90,
  persona: 70,
  canon: 50,
  memory: 30,
  focus: 25,
  summary: 20,
  style: 10,
}

const PERSON_LABEL: Readonly<Record<BookPersona['person'], string>> = {
  first: '第一人称',
  'third-limited': '第三人称限知',
  omniscient: '全知',
}

function estimateTokens(text: string): number {
  return Math.ceil(text.length / 2)
}

function freshnessOf(updatedAt: string, cutoff: number): ContextFreshness {
  const parsed = Date.parse(updatedAt)
  if (!Number.isFinite(parsed)) return 'unknown'
  return parsed < cutoff ? 'stale' : 'fresh'
}

function sectionText(title: string, text: string): string {
  return `[${title}]\n${text.trim()}`
}

function citationKey(citation: ContextCitation): string {
  return `${citation.section}:${citation.sourceKind}:${citation.sourceId}:${citation.chapterId ?? ''}`
}

/** Selection already computed for the same inputs, so callers can avoid selecting twice. */
export interface ContextSources {
  readonly selection: ContextSelection
  readonly recentSummaries: readonly RecentChapterSummary[]
}

/**
 * Compile the ordered, budgeted context for one writing task.
 * @param input - task, current prose, library evidence, and budget.
 * @param sources - optional selection computed from the same inputs.
 * @returns sections, per-source citations, budget accounting, and gaps.
 */
export function compileWritingContext(input: CompileWritingContextInput, sources?: ContextSources): ContextBundle {
  const now = Date.parse(input.now ?? new Date().toISOString())
  const staleAfterDays = input.staleAfterDays ?? 90
  const cutoff = now - staleAfterDays * 86_400_000
  const overrides = input.overrides
  const selection = sources?.selection ?? selectContext({
    title: input.title,
    content: input.content,
    materials: input.materials,
    canonEntries: input.canonEntries,
    bookId: input.bookId,
    memoryLimit: 3,
    canonLimit: 3,
    ...(overrides === undefined
      ? {}
      : {
        excludeMaterialIds: overrides.materialIds,
        excludeCanonIds: overrides.canonIds,
        includeMaterialIds: overrides.includeMaterialIds ?? [],
        includeCanonIds: overrides.includeCanonIds ?? [],
        ...(overrides.focus === undefined ? {} : { focus: overrides.focus }),
      }),
  })
  const recentSummaries = sources?.recentSummaries ?? selectRecentChapterSummaries(
    input.chapters ?? [],
    input.materials.filter(material => !(overrides?.materialIds ?? []).includes(material.id)),
    input.chapterId ?? '',
    3,
  )
  const gaps: string[] = []
  if (input.goal.trim() === '') gaps.push('goal.empty')
  if (input.content.trim() === '') gaps.push('current.empty')
  const persona = input.persona ?? null
  if (persona === null || persona.constraints.trim() === '') gaps.push('constraint.missing')
  if (selection.canonEntries.length === 0 && selection.canonNotes.length === 0) gaps.push('canon.empty')
  const canonDetails = new Map<string, Set<string>>()
  for (const entry of input.canonEntries) {
    if ((overrides?.canonIds ?? []).includes(entry.id)) continue
    const name = entry.name.trim()
    if (name === '') continue
    const details = canonDetails.get(name) ?? new Set<string>()
    details.add(entry.detail.trim())
    canonDetails.set(name, details)
  }
  for (const [name, details] of canonDetails) {
    if (details.size > 1) gaps.push(`canon.conflict:${name}`)
  }

  const sections: ContextSection[] = []
  if (persona !== null && persona.constraints.trim() !== '') {
    sections.push({
      kind: 'constraint',
      priority: PRIORITY.constraint,
      title: '硬约束',
      text: sectionText('硬约束', persona.constraints),
      citations: [{ section: 'constraint', sourceKind: 'persona', sourceId: persona.bookId ?? input.bookId ?? '' }],
    })
  }
  if (persona !== null) {
    const lines = [
      persona.protagonist.trim() === '' ? '' : `主角：${persona.protagonist.trim()}`,
      `叙述：${PERSON_LABEL[persona.person]}`,
    ].filter(line => line !== '')
    sections.push({
      kind: 'persona',
      priority: PRIORITY.persona,
      title: '人设',
      text: sectionText('人设', lines.join('\n')),
      citations: [{ section: 'persona', sourceKind: 'persona', sourceId: persona.bookId ?? input.bookId ?? '' }],
    })
  }
  if (input.content.trim() !== '') {
    sections.push({
      kind: 'current',
      priority: PRIORITY.current,
      title: '当前正文',
      text: sectionText('当前正文', input.content),
      citations: [{
        section: 'current',
        sourceKind: 'current',
        sourceId: input.chapterId ?? input.title,
        ...(input.baseRevision === undefined ? {} : { revision: input.baseRevision }),
      }],
    })
  }

  const seenMaterialIds = new Set<string>()
  const seenText = new Set<string>()
  const canonParts: string[] = []
  const canonCitations: ContextCitation[] = []
  for (const entry of selection.canonEntries) {
    canonParts.push(`[${entry.kind}] ${entry.name}：${entry.detail}`)
    canonCitations.push({
      section: 'canon',
      sourceKind: 'canon',
      sourceId: entry.id,
      ...(selection.reasons[entry.id] === undefined ? {} : { matchTerms: selection.reasons[entry.id] }),
    })
  }
  for (const note of selection.canonNotes) {
    const textKey = `${note.title}\n${note.body}`.trim()
    if (seenMaterialIds.has(note.id) || seenText.has(textKey)) continue
    seenMaterialIds.add(note.id)
    seenText.add(textKey)
    canonParts.push(`[Canon] ${note.title}：${note.body}`)
    canonCitations.push({
      section: 'canon',
      sourceKind: 'material',
      sourceId: note.id,
      ...(selection.reasons[note.id] === undefined ? {} : { matchTerms: selection.reasons[note.id] }),
    })
  }
  if (canonParts.length > 0) {
    sections.push({
      kind: 'canon',
      priority: PRIORITY.canon,
      title: 'Canon',
      text: sectionText('Canon', canonParts.join('\n')),
      citations: canonCitations,
    })
  }

  const memoryParts: string[] = []
  const memoryCitations: ContextCitation[] = []
  for (const item of selection.memories) {
    const textKey = `${item.title}\n${item.body}`.trim()
    if (seenMaterialIds.has(item.id) || seenText.has(textKey)) continue
    seenMaterialIds.add(item.id)
    seenText.add(textKey)
    memoryParts.push(`[记忆] ${item.title}：${item.body}`)
    memoryCitations.push({
      section: 'memory',
      sourceKind: 'material',
      sourceId: item.id,
      ...(selection.reasons[item.id] === undefined ? {} : { matchTerms: selection.reasons[item.id] }),
    })
  }
  if (memoryParts.length > 0) {
    sections.push({
      kind: 'memory',
      priority: PRIORITY.memory,
      title: '记忆',
      text: sectionText('记忆', memoryParts.join('\n')),
      citations: memoryCitations,
    })
  }

  const summaryParts: string[] = []
  const summaryCitations: ContextCitation[] = []
  for (const previous of recentSummaries) {
    const freshness = freshnessOf(previous.summary.updatedAt, cutoff)
    const label = freshness === 'stale' ? '前情·可能过期' : '前情'
    summaryParts.push(`[${label}] ${previous.title}：${previous.summary.body}`)
    summaryCitations.push({
      section: 'summary',
      sourceKind: 'chapter',
      sourceId: previous.summary.id,
      chapterId: previous.chapterId,
      freshness,
    })
    if (freshness === 'stale') gaps.push(`summary.stale:${previous.chapterId}`)
  }
  if (summaryParts.length > 0) {
    sections.push({
      kind: 'summary',
      priority: PRIORITY.summary,
      title: '前情摘要',
      text: sectionText('前情摘要', summaryParts.join('\n')),
      citations: summaryCitations,
    })
  }

  const focusParts: string[] = []
  if (overrides?.focus !== undefined && overrides.focus.trim() !== '') {
    focusParts.push(`焦点：${overrides.focus.trim()}`)
  }
  if (overrides?.focusExcerpt !== undefined && overrides.focusExcerpt.trim() !== '') {
    focusParts.push(`作者选段：${overrides.focusExcerpt.trim()}`)
  }
  if (focusParts.length > 0) {
    sections.push({
      kind: 'focus',
      priority: PRIORITY.focus,
      title: '本章焦点',
      text: sectionText('本章焦点', focusParts.join('\n\n')),
      citations: [{ section: 'focus', sourceKind: 'current', sourceId: input.chapterId ?? input.title }],
    })
  }
  const voice = input.materials
    .filter(material => (material.kind ?? 'note') === 'voice'
      && (input.bookId === null || material.bookId === null || material.bookId === input.bookId))
    .sort((left, right) => right.updatedAt.localeCompare(left.updatedAt))[0]
  if (voice !== undefined) {
    sections.push({
      kind: 'style',
      priority: PRIORITY.style,
      title: '文风锚点',
      text: sectionText('文风锚点', `${voice.title}：${voice.body}`),
      citations: [{ section: 'style', sourceKind: 'material', sourceId: voice.id }],
    })
  }

  const limit = Math.max(0, input.budgetTokens ?? 6000)
  let estimated = sections.reduce((total, item) => total + estimateTokens(item.text), 0)
  const dropped: ContextSectionKind[] = []
  if (limit > 0) {
    const removable = [...sections]
      .filter(item => item.priority < PRIORITY.current)
      .sort((left, right) => left.priority - right.priority)
    for (const candidate of removable) {
      if (estimated <= limit) break
      const index = sections.findIndex(item => item.kind === candidate.kind)
      if (index < 0) continue
      sections.splice(index, 1)
      dropped.push(candidate.kind)
      estimated = sections.reduce((total, item) => total + estimateTokens(item.text), 0)
    }
    if (estimated > limit) {
      const current = sections.find(item => item.kind === 'current')
      if (current !== undefined) {
        const allowed = Math.max(0, Math.floor((limit - (estimated - estimateTokens(current.text))) * 2))
        if (allowed < current.text.length) {
          current.text = current.text.slice(0, Math.max(0, allowed))
          gaps.push('budget.current-truncated')
          estimated = sections.reduce((total, item) => total + estimateTokens(item.text), 0)
        }
      }
    }
  }
  if (estimated > limit) {
    gaps.push('budget.over')
  } else if (dropped.length > 0) {
    gaps.push('budget.trimmed')
  }

  const citations: ContextCitation[] = []
  const seen = new Set<string>()
  for (const section of sections) {
    for (const citation of section.citations) {
      const key = citationKey(citation)
      if (seen.has(key)) continue
      seen.add(key)
      citations.push(citation)
    }
  }
  const trimmed = dropped.length > 0 || gaps.includes('budget.current-truncated')
  return {
    mode: input.mode,
    stage: input.stage,
    goal: input.goal,
    sections,
    citations,
    budget: { limit, estimated, trimmed, dropped },
    gaps: [...new Set(gaps)],
  }
}

/**
 * Render the bundle as a model prompt with stable section order.
 * @param bundle - compiled context.
 * @returns section text joined by blank lines.
 */
export function renderWritingContext(bundle: ContextBundle): string {
  return bundle.sections.map(section => section.text).join('\n\n')
}
