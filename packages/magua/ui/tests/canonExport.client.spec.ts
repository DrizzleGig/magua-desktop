/** Versioned canon result JSON export shared by single-chapter and whole-book scopes. */
import { describe, expect, it } from 'vitest'
import type { CanonIssue } from '@magua/api-novel/types'
import { CANON_EXPORT_SCHEMA_VERSION, canonExportDocument } from '../src/client/canonExport.ts'
import { MAGUA_VERSION } from '../src/client/version.ts'

const issues: CanonIssue[] = [
  { kind: 'state-conflict', severity: 'warning', message: '第二章状态相反', chapterId: 'c2', chapterTitle: '第二章' },
  { kind: 'empty-detail', severity: 'info', message: '无名没有说明' },
]

const check = {
  checkedEntries: 2,
  checkedAt: '2026-12-06T00:00:00.000Z',
  truncated: true,
}

describe('canonExportDocument', () => {
  it('stamps a single-chapter export with schema, generator, and chapter scope', () => {
    const document = canonExportDocument({
      bookId: 'b1',
      bookTitle: '长夜',
      fullBook: false,
      generatedAt: '2026-12-07T11:00:00.000Z',
      chapterId: 'c1',
      chapterTitle: '第一章',
      check,
      issues,
    })
    expect(document.schemaVersion).toBe(CANON_EXPORT_SCHEMA_VERSION)
    expect(CANON_EXPORT_SCHEMA_VERSION).toBe(1)
    expect(document.generator).toEqual({ name: 'magua', version: MAGUA_VERSION })
    expect(document.generatedAt).toBe('2026-12-07T11:00:00.000Z')
    expect(document.scope).toBe('chapter')
    expect(document.chapterId).toBe('c1')
    expect(document.chapterTitle).toBe('第一章')
    expect('checkedChapters' in document).toBe(false)
    expect('filters' in document).toBe(false)
    expect(document.truncated).toBe(true)
  })

  it('stamps a whole-book export with book scope and no chapter id', () => {
    const document = canonExportDocument({
      bookId: 'b1',
      bookTitle: '长夜',
      fullBook: true,
      generatedAt: '2026-12-07T11:00:00.000Z',
      checkedChapters: 3,
      filters: { severity: 'warning', kind: 'state-conflict' },
      check,
      issues,
    })
    expect(document.scope).toBe('book')
    expect(document.checkedChapters).toBe(3)
    expect(document.filters).toEqual({ severity: 'warning', kind: 'state-conflict' })
    expect('chapterId' in document).toBe(false)
    expect('chapterTitle' in document).toBe(false)
  })

  it('keeps the exported issue array and counts it consistently', () => {
    const document = canonExportDocument({
      bookId: 'b1',
      bookTitle: '长夜',
      fullBook: true,
      generatedAt: '2026-12-07T11:00:00.000Z',
      check: { checkedEntries: 2, checkedAt: '2026-12-06T00:00:00.000Z' },
      issues,
    })
    expect(document.issues).toBe(issues)
    expect(document.issueCount).toBe(issues.length)
    expect(document.total).toBe(issues.length)
    expect(document.truncated).toBe(false)
    expect(document.filters).toEqual({ severity: 'all', kind: 'all' })
  })
})
