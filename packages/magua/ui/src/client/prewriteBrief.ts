/** Pre-writing brief: chapter summary, relevant memories, canon, voice profile, and persona. */
import type { CanonEntry, ChapterMeta, ContextOverrides, Material, NarrativePerson } from '@magua/novel-core/types'
import { selectContext, selectRecentChapterSummaries, type RecentChapterSummary } from '@magua/novel-core/context-select'

/** Persona fields the brief shows before writing. */
export interface PrewritePersonaInput {
  readonly protagonist: string
  readonly person: NarrativePerson
  readonly voice: string
  readonly constraints: string
}

/** Matched context terms per selected item id. */
export type ContextReasons = Readonly<Record<string, readonly string[]>>

/** Materials the workbench shows before the author writes. */
export interface PrewriteBrief {
  readonly summary?: Material
  readonly memories: readonly Material[]
  readonly canon: readonly Material[]
  readonly canonEntries: readonly CanonEntry[]
  readonly voice?: Material
  readonly persona?: PrewritePersonaInput
  readonly memoryReasons?: ContextReasons
  readonly canonReasons?: ContextReasons
  readonly canonEntryReasons?: ContextReasons
  /** Previous chapters that already have summaries, oldest first. */
  readonly recentSummaries?: readonly RecentChapterSummary[]
}

function kindOf(material: Material): string {
  return material.kind ?? 'note'
}

function newestFirst(left: Material, right: Material): number {
  return right.updatedAt.localeCompare(left.updatedAt)
}

function reasonsFor(
  items: readonly { readonly id: string }[],
  reasons: Readonly<Record<string, readonly string[]>>,
): ContextReasons {
  const selected: Record<string, readonly string[]> = {}
  for (const item of items) {
    const matched = reasons[item.id]
    if (matched !== undefined && matched.length > 0) selected[item.id] = matched
  }
  return selected
}

/**
 * Collect the materials a chapter's brief needs.
 *
 * Relevant canon and memories rank ahead of newer unrelated records; without a
 * usable signal the selection falls back to newest-first.
 * @param chapterTitle - selected chapter title, or null before a chapter is open.
 * @param bookId - selected book id; library-wide materials stay visible.
 * @param materials - every library material.
 * @param persona - the book persona fields, or null when none are set.
 * @param canonEntries - the book's structured canon entries.
 * @param chapterContent - current chapter prose used to rank context, when available.
 * @param chapters - the book's chapters in order, used for previous summaries.
 * @param chapterId - current chapter id.
 * @param overrides - material/canon ids excluded for this chapter.
 * @returns this book's summary, ranked memories/canon, ranked entries, previous summaries, voice, persona, and match reasons.
 */
export function buildPrewriteBrief(
  chapterTitle: string | null,
  bookId: string | null,
  materials: readonly Material[],
  persona?: PrewritePersonaInput | null,
  canonEntries?: readonly CanonEntry[] | null,
  chapterContent = '',
  chapters: readonly ChapterMeta[] = [],
  chapterId = '',
  overrides?: ContextOverrides,
): PrewriteBrief {
  const selection = selectContext({
    title: chapterTitle ?? '',
    content: chapterContent,
    materials,
    canonEntries: canonEntries ?? [],
    bookId,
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
  const scoped = materials.filter(material => bookId === null || material.bookId === null || material.bookId === bookId)
  const voice = scoped.filter(material => kindOf(material) === 'voice').sort(newestFirst)[0]
  const personaSet = persona !== undefined && persona !== null
    && (persona.protagonist !== '' || persona.voice !== '' || persona.constraints !== '')
  const recentSummaries = selectRecentChapterSummaries(
    chapters,
    materials.filter(material => !(overrides?.materialIds ?? []).includes(material.id)),
    chapterId,
    3,
  )
  const memoryReasons = reasonsFor(selection.memories, selection.reasons)
  const canonReasons = reasonsFor(selection.canonNotes, selection.reasons)
  const canonEntryReasons = reasonsFor(selection.canonEntries, selection.reasons)
  return {
    ...(selection.summary === undefined ? {} : { summary: selection.summary }),
    memories: selection.memories,
    canon: selection.canonNotes,
    canonEntries: selection.canonEntries,
    ...(recentSummaries.length === 0 ? {} : { recentSummaries }),
    ...(voice === undefined ? {} : { voice }),
    ...(personaSet ? { persona } : {}),
    ...(Object.keys(memoryReasons).length === 0 ? {} : { memoryReasons }),
    ...(Object.keys(canonReasons).length === 0 ? {} : { canonReasons }),
    ...(Object.keys(canonEntryReasons).length === 0 ? {} : { canonEntryReasons }),
  }
}
