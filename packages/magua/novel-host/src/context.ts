/** Compile the model-facing context payload returned by `novel_chapter_read`. */
import {
  compileWritingContext,
  resolveWritingRoute,
  type BookPersona,
  type CanonEntry,
  type Chapter,
  type ChapterMeta,
  type ContextBudget,
  type ContextCitation,
  type ContextOverrides,
  type ContextSectionKind,
  type ContextSources,
  type Material,
  type WritingRoutePolicy,
  type WritingStage,
} from '@magua/novel-core'

/** Inputs already loaded by the host service for one chapter read. */
export interface ToolWritingContextInput {
  readonly mode: string
  readonly chapter: Chapter
  readonly persona: BookPersona | null
  readonly materials: readonly Material[]
  readonly canonEntries: readonly CanonEntry[]
  readonly chapters: readonly ChapterMeta[]
  readonly overrides: ContextOverrides
  readonly sources?: ContextSources
  readonly budgetTokens?: number
}

/** JSON-safe context trace returned alongside the legacy chapter context. */
export interface ToolWritingContext {
  readonly mode: string
  readonly stage: WritingStage
  readonly route: WritingRoutePolicy
  readonly sectionKinds: readonly ContextSectionKind[]
  readonly citations: readonly ContextCitation[]
  readonly budget: ContextBudget
  readonly gaps: readonly string[]
  readonly text: string
  readonly textTruncated: boolean
}

/** Prompt-clipping limit for one tool result. */
const TEXT_LIMIT = 12_000

/** Clip at a code-point boundary so an emoji is not split into a lone surrogate. */
function clipText(text: string, limit: number): string {
  if (text.length <= limit) return text
  let end = limit
  if (end > 0) {
    const code = text.charCodeAt(end - 1)
    if (code >= 0xD800 && code <= 0xDBFF) end -= 1
  }
  return `${text.slice(0, end)}…`
}

/** Render sections until the next whole section would exceed the prompt limit. */
function renderClippedSections(sections: readonly { readonly text: string }[]): { text: string; truncated: boolean } {
  const parts: string[] = []
  let used = 0
  for (const section of sections) {
    const separator = parts.length === 0 ? 0 : 2
    const remaining = TEXT_LIMIT - used - separator
    if (remaining <= 0) return { text: parts.join('\n\n'), truncated: true }
    if (section.text.length <= remaining) {
      parts.push(section.text)
      used += separator + section.text.length
      continue
    }
    parts.push(clipText(section.text, remaining))
    return { text: parts.join('\n\n'), truncated: true }
  }
  return { text: parts.join('\n\n'), truncated: false }
}

/**
 * Compile the ordered context and clip its rendered prompt for one tool result.
 * @param input - chapter, persona, library evidence, and context overrides.
 * @returns context trace; `textTruncated` is true when the rendered prompt was clipped.
 */
export function buildToolWritingContext(input: ToolWritingContextInput): ToolWritingContext {
  const bundle = compileWritingContext({
    mode: input.mode,
    stage: 'draft',
    goal: `继续写《${input.chapter.title}》`,
    title: input.chapter.title,
    content: input.chapter.content,
    bookId: input.chapter.bookId,
    chapterId: input.chapter.id,
    baseRevision: input.chapter.revision,
    persona: input.persona,
    materials: input.materials,
    canonEntries: input.canonEntries,
    chapters: input.chapters,
    overrides: input.overrides,
    ...(input.budgetTokens === undefined ? {} : { budgetTokens: input.budgetTokens }),
  }, input.sources)
  const rendered = renderClippedSections(bundle.sections)
  return {
    mode: bundle.mode,
    stage: bundle.stage,
    route: resolveWritingRoute(bundle.stage, bundle.mode),
    sectionKinds: bundle.sections.map(section => section.kind),
    citations: bundle.citations,
    budget: bundle.budget,
    gaps: rendered.truncated ? [...bundle.gaps, 'prompt.truncated'] : bundle.gaps,
    text: rendered.text,
    textTruncated: rendered.truncated,
  }
}
