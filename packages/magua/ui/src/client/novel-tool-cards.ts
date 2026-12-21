/** Parse the JSON payloads the novel host tools return for their chat cards. */
import type { BookSummary, Chapter, ChapterMeta, LegacyImportResult, RevisionRecord } from '@magua/novel-core/types'

/** Text block accepted from a settled tool result. */
export interface NovelToolTextBlock {
  readonly type: string
  readonly text?: string
}

/** Recognized payload of one novel tool result. */
export type NovelToolData =
  | { readonly kind: 'books'; readonly books: readonly BookSummary[] }
  | { readonly kind: 'chapters'; readonly chapters: readonly ChapterMeta[] }
  | { readonly kind: 'chapter'; readonly chapter: Chapter }
  | { readonly kind: 'revisions'; readonly revisions: readonly RevisionRecord[] }
  | { readonly kind: 'import'; readonly result: LegacyImportResult }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isBook(value: unknown): value is BookSummary {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.chapterCount === 'number'
    && typeof value.wordCount === 'number'
}

function isChapterMeta(value: unknown): value is ChapterMeta {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.revision === 'number'
    && typeof value.wordCount === 'number'
}

function isChapter(value: unknown): value is Chapter {
  return isChapterMeta(value) && 'content' in value && typeof value.content === 'string'
}

function isRevision(value: unknown): value is RevisionRecord {
  return isRecord(value)
    && typeof value.revision === 'number'
    && typeof value.contentHash === 'string'
    && typeof value.at === 'string'
    && (value.source === 'author' || value.source === 'agent' || value.source === 'import')
}

function isLegacyImport(value: unknown): value is LegacyImportResult {
  return isRecord(value)
    && typeof value.books === 'number'
    && typeof value.chapters === 'number'
    && typeof value.skipped === 'number'
}

/** Read the first JSON text block of a settled tool result. */
function readJson(blocks: readonly NovelToolTextBlock[]): unknown {
  for (const block of blocks) {
    if (block.type !== 'text' || block.text === undefined) continue
    let parsed: unknown
    try {
      parsed = JSON.parse(block.text)
    } catch (_notJson) {
      continue
    }
    return parsed
  }
  return null
}

/**
 * Summarize a novel tool result for its chat card.
 * @param toolName - wire tool name.
 * @param blocks - settled result content blocks.
 * @returns the recognized payload, or null when the result is not a known novel payload.
 */
export function summarizeNovelTool(toolName: string, blocks: readonly NovelToolTextBlock[]): NovelToolData | null {
  const parsed = readJson(blocks)
  if (!isRecord(parsed)) return null
  switch (toolName) {
    case 'novel_book_list': {
      const books = parsed.books
      if (!Array.isArray(books) || !books.every(isBook)) return null
      return { kind: 'books', books }
    }
    case 'novel_chapter_list': {
      const chapters = parsed.chapters
      if (!Array.isArray(chapters) || !chapters.every(isChapterMeta)) return null
      return { kind: 'chapters', chapters }
    }
    case 'novel_chapter_read': {
      const chapter = parsed.chapter
      if (!isChapter(chapter)) return null
      return { kind: 'chapter', chapter }
    }
    case 'novel_revision_list': {
      const revisions = parsed.revisions
      if (!Array.isArray(revisions) || !revisions.every(isRevision)) return null
      return { kind: 'revisions', revisions }
    }
    case 'novel_import_legacy':
      return isLegacyImport(parsed) ? { kind: 'import', result: parsed } : null
    default:
      return null
  }
}

/**
 * Collapse whitespace and cut prose to a short single-line preview.
 * @param content - chapter prose.
 * @param limit - maximum characters before the ellipsis.
 * @returns the preview text.
 */
export function chapterPreview(content: string, limit = 80): string {
  const compact = content.replace(/\s+/gu, ' ').trim()
  const characters = Array.from(compact)
  return characters.length <= limit ? compact : `${characters.slice(0, limit).join('')}…`
}
