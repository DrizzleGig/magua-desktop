/**
 * Deterministic context selection for a chapter.
 *
 * Canon names/aliases that appear in the chapter title or prose rank entries
 * and notes; newer items break ties. Focus terms rank above prose matches, and
 * 主:/次: prefixes make primary terms outrank secondary ones. With no usable
 * signal, selection falls back to newest-first, preserving the pre-ranking
 * behavior.
 */
import type { CanonEntry, ChapterMeta, Material } from './types.ts'

/** Selected context plus the terms that matched each item. */
export interface ContextSelection {
  /** Chapter summary material, when one exists for this title. */
  readonly summary?: Material
  /** Memories ranked by relevance to the chapter. */
  readonly memories: readonly Material[]
  /** Canon notes ranked by relevance to the chapter. */
  readonly canonNotes: readonly Material[]
  /** Structured canon entries ranked by relevance to the chapter. */
  readonly canonEntries: readonly CanonEntry[]
  /** Matched terms by item id; items without a match are omitted. */
  readonly reasons: Readonly<Record<string, readonly string[]>>
}

/** One previous chapter with its saved summary. */
export interface RecentChapterSummary {
  /** Previous chapter id. */
  readonly chapterId: string
  /** Previous chapter title. */
  readonly title: string
  /** The saved `${title} 摘要` memory. */
  readonly summary: Material
}

/** Input for one chapter's context selection. */
export interface SelectContextInput {
  /** Current chapter title. */
  readonly title: string
  /** Current chapter prose, used to rank context. */
  readonly content?: string
  /** Every library material. */
  readonly materials: readonly Material[]
  /** The book's structured canon entries. */
  readonly canonEntries: readonly CanonEntry[]
  /** Book id used to scope materials and find the summary. */
  readonly bookId: string | null
  /** Optional characters or subjects to boost; prefix a term with 主: or 次: to weight it. */
  readonly focus?: string
  /** Maximum memories; defaults to 3. */
  readonly memoryLimit?: number
  /** Maximum canon notes and entries; defaults to 3. */
  readonly canonLimit?: number
  /** Material ids excluded for this chapter. */
  readonly excludeMaterialIds?: readonly string[]
  /** Canon entry ids excluded for this chapter. */
  readonly excludeCanonIds?: readonly string[]
  /** Material ids forced into this chapter's context. */
  readonly includeMaterialIds?: readonly string[]
  /** Canon entry ids forced into this chapter's context. */
  readonly includeCanonIds?: readonly string[]
}

function kindOf(material: Material): string {
  return material.kind ?? 'note'
}

function newestFirst(left: Material, right: Material): number {
  return right.updatedAt.localeCompare(left.updatedAt)
}

function pinnedFirst(left: Material, right: Material): number {
  return Number(right.pinned === true) - Number(left.pinned === true)
}

function belongsToBook(material: Material, bookId: string | null): boolean {
  return bookId === null || material.bookId === null || material.bookId === bookId
}

function baseName(name: string): string {
  return name.replace(/[（(][^（）()]*[）)]$/u, '').trim()
}

/** Weights for a focus term in canon ranking. */
const FOCUS_PRIMARY_ENTRY_WEIGHT = 50
const FOCUS_SECONDARY_ENTRY_WEIGHT = 25
/** Weights for a focus term in material ranking. */
const FOCUS_PRIMARY_MATERIAL_WEIGHT = 3
const FOCUS_SECONDARY_MATERIAL_WEIGHT = 2

/** One parsed focus term; `primary` terms outrank secondary ones. */
interface FocusTerm {
  readonly term: string
  readonly primary: boolean
}

function focusTerms(value: string): FocusTerm[] {
  const terms = new Map<string, boolean>()
  for (const raw of value.split(/[，,、]/u)) {
    let token = raw.trim()
    let primary = true
    const marked = /^(主|次)\s*[:：]\s*/u.exec(token)
    if (marked !== null) {
      primary = marked[1] === '主'
      token = token.slice(marked[0].length).trim()
    }
    if (token.length < 2) continue
    const current = terms.get(token)
    if (current === undefined || (primary && !current)) terms.set(token, primary)
  }
  return [...terms].map(([term, primary]) => ({ term, primary }))
}

function entryTerms(entry: CanonEntry): string[] {
  return [...new Set([entry.name, ...(entry.aliases ?? []), baseName(entry.name)]
    .map(term => term.trim())
    .filter(term => term.length >= 2))]
}

function matchedEntryTerms(entry: CanonEntry, title: string, content: string): string[] {
  return entryTerms(entry).filter(term => title.includes(term) || content.includes(term))
}

interface ScoredEntry {
  readonly entry: CanonEntry
  readonly index: number
  readonly score: number
  readonly reasons: readonly string[]
}

interface ScoredMaterial {
  readonly material: Material
  readonly index: number
  readonly score: number
  readonly reasons: readonly string[]
}

/** One material match term and how much a hit contributes. */
interface WeightedTerm {
  readonly term: string
  readonly weight: number
}

function selectEntries(
  entries: readonly CanonEntry[],
  title: string,
  content: string,
  focuses: readonly FocusTerm[],
  limit: number,
  priorityIds: readonly string[] = [],
): { items: CanonEntry[]; reasons: Record<string, readonly string[]> } {
  const priority = new Set(priorityIds)
  const prioritized = entries.filter(entry => priority.has(entry.id)).slice(0, limit)
  const remaining = limit - prioritized.length
  if (prioritized.length > 0) {
    const rest = selectEntries(entries.filter(entry => !priority.has(entry.id)), title, content, focuses, remaining)
    return { items: [...prioritized, ...rest.items], reasons: rest.reasons }
  }
  if (title === '' && content === '' && focuses.length === 0) {
    return { items: entries.slice(0, limit), reasons: {} }
  }
  const scored: ScoredEntry[] = entries.map((entry, index) => {
    const titleTerms = entryTerms(entry).filter(term => title.includes(term))
    const contentTerms = entryTerms(entry).filter(term => content.includes(term))
    const occurrences = contentTerms.reduce((sum, term) => {
      const count = content.split(term).length - 1
      return sum + Math.min(count, 5)
    }, 0)
    const matchedFocus = focuses.filter(focus => entryTerms(entry)
      .some(term => term === focus.term || term.includes(focus.term) || focus.term.includes(term)))
    const focusBonus = matchedFocus.some(focus => focus.primary) ? FOCUS_PRIMARY_ENTRY_WEIGHT
      : matchedFocus.length > 0 ? FOCUS_SECONDARY_ENTRY_WEIGHT : 0
    const focusReasons = [...matchedFocus]
      .sort((left, right) => Number(right.primary) - Number(left.primary))
      .map(focus => focus.term)
    return {
      entry,
      index,
      score: titleTerms.length * 20 + occurrences * 3 + focusBonus,
      reasons: [...new Set([...titleTerms, ...contentTerms, ...focusReasons])],
    }
  })
  scored.sort((left, right) => right.score - left.score || left.index - right.index)
  const selected = scored.slice(0, limit)
  const reasons: Record<string, readonly string[]> = {}
  for (const item of selected) {
    if (item.reasons.length > 0) reasons[item.entry.id] = item.reasons
  }
  return { items: selected.map(item => item.entry), reasons }
}

function selectMaterials(
  materials: readonly Material[],
  terms: readonly WeightedTerm[],
  limit: number,
  priorityIds: readonly string[] = [],
): { items: Material[]; reasons: Record<string, readonly string[]> } {
  const priority = new Set(priorityIds)
  const prioritized = materials.filter(material => priority.has(material.id)).slice(0, limit)
  if (prioritized.length > 0) {
    const rest = selectMaterials(
      materials.filter(material => !priority.has(material.id)),
      terms,
      limit - prioritized.length,
    )
    return { items: [...prioritized, ...rest.items], reasons: rest.reasons }
  }
  const needles = terms.filter(item => item.term.length >= 2)
  if (needles.length === 0) {
    return {
      items: [...materials]
        .sort((left, right) => pinnedFirst(left, right) || newestFirst(left, right))
        .slice(0, limit),
      reasons: {},
    }
  }
  const scored: ScoredMaterial[] = materials.map((material, index) => {
    const matched = needles
      .filter(item => `${material.title}\n${material.body}`.includes(item.term))
      .sort((left, right) => right.weight - left.weight)
    return {
      material,
      index,
      score: matched.reduce((sum, item) => sum + item.weight, 0),
      reasons: matched.map(item => item.term),
    }
  })
  const order = (left: ScoredMaterial, right: ScoredMaterial): number => pinnedFirst(left.material, right.material)
    || right.score - left.score
    || right.material.updatedAt.localeCompare(left.material.updatedAt)
    || left.index - right.index
  const matched = scored.filter(item => item.score > 0).sort(order)
  const rest = scored
    .filter(item => item.score === 0)
    .sort((left, right) => pinnedFirst(left.material, right.material)
      || newestFirst(left.material, right.material)
      || left.index - right.index)
  const selected = [...matched, ...rest]
    .sort(order)
    .slice(0, limit)
  const reasons: Record<string, readonly string[]> = {}
  for (const item of selected) {
    if (item.reasons.length > 0) reasons[item.material.id] = item.reasons
  }
  return { items: selected.map(item => item.material), reasons }
}

/**
 * Select the memories, canon notes, and canon entries most relevant to a chapter.
 * @param input - chapter title/content, materials, entries, and limits.
 * @returns selected items and matched terms; falls back to newest-first without signals.
 */
export function selectContext(input: SelectContextInput): ContextSelection {
  const title = input.title
  const content = input.content ?? ''
  const memoryLimit = input.memoryLimit ?? 3
  const canonLimit = input.canonLimit ?? 3
  const excludedMaterials = new Set(input.excludeMaterialIds ?? [])
  const excludedCanon = new Set(input.excludeCanonIds ?? [])
  const includedMaterials = input.includeMaterialIds ?? []
  const includedCanon = input.includeCanonIds ?? []
  const scoped = input.materials.filter(material => belongsToBook(material, input.bookId)
    && !excludedMaterials.has(material.id))
  const canonEntries = input.canonEntries.filter(entry => !excludedCanon.has(entry.id))
  const memory = scoped.filter(material => kindOf(material) === 'memory' && material.archived !== true)
  const summaryTitle = title === '' ? null : `${title} 摘要`
  const summary = summaryTitle === null
    ? undefined
    : memory.find(material => material.bookId === input.bookId
      && material.title === summaryTitle
      && material.archived !== true)
  const focuses = focusTerms(input.focus ?? '')
  const entrySelection = selectEntries(canonEntries, title, content, focuses, canonLimit, includedCanon)
  const termWeights = new Map<string, number>()
  const addTerm = (term: string, weight: number): void => {
    const current = termWeights.get(term)
    if (current === undefined || weight > current) termWeights.set(term, weight)
  }
  for (const focus of focuses) {
    addTerm(focus.term, focus.primary ? FOCUS_PRIMARY_MATERIAL_WEIGHT : FOCUS_SECONDARY_MATERIAL_WEIGHT)
  }
  for (const entry of canonEntries) {
    for (const term of matchedEntryTerms(entry, title, content)) addTerm(term, 1)
  }
  const terms = [...termWeights].map(([term, weight]) => ({ term, weight }))
  const memorySelection = selectMaterials(
    memory.filter(material => !material.title.endsWith(' 摘要')),
    terms,
    memoryLimit,
    includedMaterials,
  )
  const canonSelection = selectMaterials(
    scoped.filter(material => kindOf(material) === 'canon' && material.archived !== true),
    terms,
    canonLimit,
    includedMaterials,
  )
  return {
    ...(summary === undefined ? {} : { summary }),
    memories: memorySelection.items,
    canonNotes: canonSelection.items,
    canonEntries: entrySelection.items,
    reasons: {
      ...memorySelection.reasons,
      ...canonSelection.reasons,
      ...entrySelection.reasons,
    },
  }
}

/**
 * Select the chapters immediately before the current one that already have summaries.
 * @param chapters - chapters in book order.
 * @param materials - every library material.
 * @param currentChapterId - chapter being written.
 * @param limit - maximum previous chapters; defaults to 3.
 * @returns previous chapters with their book-scoped summary, oldest first.
 */
export function selectRecentChapterSummaries(
  chapters: readonly ChapterMeta[],
  materials: readonly Material[],
  currentChapterId: string,
  limit = 3,
): RecentChapterSummary[] {
  const index = chapters.findIndex(chapter => chapter.id === currentChapterId)
  if (index <= 0) return []
  const previous = chapters.slice(Math.max(0, index - limit), index)
  const selected: RecentChapterSummary[] = []
  for (const chapter of previous) {
    const title = `${chapter.title} 摘要`
    const candidates = materials.filter(material => kindOf(material) === 'memory'
      && material.title === title
      && material.archived !== true
      && (material.bookId === chapter.bookId || material.bookId === null))
    const summary = candidates.find(material => material.bookId === chapter.bookId) ?? candidates[0]
    if (summary !== undefined) selected.push({ chapterId: chapter.id, title: chapter.title, summary })
  }
  return selected
}
