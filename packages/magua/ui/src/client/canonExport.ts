/** Canon result JSON export: one versioned document for single-chapter and whole-book checks. */
import type { CanonCheckResult, CanonIssue, CanonIssueKind } from '@magua/api-novel/types'
import { MAGUA_VERSION } from './version.ts'

/** Canon export document format version; change only when existing fields become incompatible. */
export const CANON_EXPORT_SCHEMA_VERSION = 1

/** Issue filters applied to a whole-book export before serialization. */
export interface CanonExportFilters {
  readonly severity: 'all' | CanonIssue['severity']
  readonly kind: 'all' | CanonIssueKind
}

/** Inputs shared by both canonical export scopes. */
export interface CanonExportInput {
  readonly bookId: string
  readonly bookTitle: string
  readonly fullBook: boolean
  readonly generatedAt: string
  readonly check: Pick<CanonCheckResult, 'checkedEntries' | 'checkedAt' | 'truncated'>
  readonly issues: readonly CanonIssue[]
  readonly chapterId?: string
  readonly chapterTitle?: string
  readonly checkedChapters?: number
  readonly filters?: CanonExportFilters
}

/** Versioned canon export document; `issues` keeps the check's original field set. */
export interface CanonExportDocument {
  readonly schemaVersion: typeof CANON_EXPORT_SCHEMA_VERSION
  readonly generator: { readonly name: 'magua'; readonly version: string }
  readonly generatedAt: string
  readonly scope: 'book' | 'chapter'
  readonly bookId: string
  readonly bookTitle: string
  readonly fullBook: boolean
  readonly chapterId?: string
  readonly chapterTitle?: string
  readonly checkedChapters?: number
  readonly checkedEntries: number
  readonly checkedAt: string
  readonly truncated: boolean
  readonly issueCount: number
  readonly total: number
  readonly filters?: CanonExportFilters
  readonly issues: readonly CanonIssue[]
}

/**
 * Build the export document used by both canon export buttons.
 * @param input - checked result, exported issues, scope ids, filters, and generation time.
 * @returns the versioned document; `issueCount` and `total` both count the exported issues.
 */
export function canonExportDocument(input: CanonExportInput): CanonExportDocument {
  const fullBook = input.fullBook
  return {
    schemaVersion: CANON_EXPORT_SCHEMA_VERSION,
    generator: { name: 'magua', version: MAGUA_VERSION },
    generatedAt: input.generatedAt,
    scope: fullBook ? 'book' : 'chapter',
    bookId: input.bookId,
    bookTitle: input.bookTitle,
    fullBook,
    ...(fullBook
      ? {
        checkedChapters: input.checkedChapters ?? 0,
        filters: input.filters ?? { severity: 'all' as const, kind: 'all' as const },
      }
      : {
        chapterId: input.chapterId ?? '',
        chapterTitle: input.chapterTitle ?? '',
      }),
    checkedEntries: input.check.checkedEntries,
    checkedAt: input.check.checkedAt,
    truncated: input.check.truncated === true,
    issueCount: input.issues.length,
    total: input.issues.length,
    issues: input.issues,
  }
}
