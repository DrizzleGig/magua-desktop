import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import {
  canonIssueFingerprint, checkCanonEntries, filterCanonIssues, NovelError, recordCanonException,
  remapRestoredCanonExceptions, revokeCanonException,
} from '../src/index.ts'
import type { CanonCheckResult, CanonEntry, CanonException, CanonExceptionDecision, CanonIssue } from '../src/types.ts'

const T0 = '2026-12-16T10:00:00.000Z'
const T1 = '2026-12-16T11:00:00.000Z'

function sha256(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

function finding(overrides: Partial<CanonIssue> = {}): CanonIssue {
  return {
    kind: 'state-conflict',
    severity: 'warning',
    entryId: 'entry-tang',
    entryName: '唐三',
    message: 'canon「唐三」写「生死」状态，本章写相反状态',
    evidence: '唐三已经死了。',
    chapterId: 'ch-1',
    chapterTitle: '第一章',
    chapterOrder: 1,
    ...overrides,
  }
}

const defaultInput = {
  branchId: 'branch-a',
  decision: 'allow' as CanonExceptionDecision,
  reason: '此分支改写了生死设定',
  at: T0,
}

describe('branch canon exceptions', () => {
  it('records exact evidence hashes, finding identity, author rationale, and timestamps', () => {
    const issue = finding({ evidence: '唐三已经死了，但魂环仍在。' })
    const result = recordCanonException([], { ...defaultInput, issue, reason: '  此分支改写了生死设定  ' })
    const record = result.exception

    expect(result.exceptions).toEqual([record])
    expect(record).toMatchObject({
      branchId: 'branch-a',
      entryId: 'entry-tang',
      entryName: '唐三',
      issueKind: 'state-conflict',
      chapterId: 'ch-1',
      decision: 'allow',
      reason: '此分支改写了生死设定',
      createdAt: T0,
      updatedAt: T0,
      revision: 1,
    })
    expect(record.id).toMatch(/^canon-exception\.v1:[0-9a-f]{64}$/)
    expect(record.issueFingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(record.evidenceHash).toBe(sha256(issue.evidence ?? ''))
    expect(record.evidenceHash).not.toBe(record.issueFingerprint)
    expect(record.evidenceHash).toHaveLength(64)
  })

  it('keeps absent evidence distinct from present text and hashes Unicode as UTF-8', () => {
    const emptyDetail = finding()
    delete emptyDetail.evidence
    emptyDetail.kind = 'empty-detail'
    emptyDetail.severity = 'info'
    emptyDetail.message = 'canon「唐三」没有说明'
    const absent = recordCanonException([], { ...defaultInput, issue: emptyDetail })
    expect(absent.exception.evidenceHash).toBeNull()
    expect(absent.exception.chapterId).toBe('ch-1')

    const blank = finding({ evidence: '' })
    const empty = recordCanonException([], { ...defaultInput, issue: blank })
    expect(empty.exception.evidenceHash).toBe(sha256(''))
    expect(empty.exception.evidenceHash).not.toBeNull()
    expect(empty.exception.issueFingerprint).not.toBe(absent.exception.issueFingerprint)

    const unicode = recordCanonException([], { ...defaultInput, issue: finding({ evidence: '断桩：剩余「三」封信。' }) })
    expect(unicode.exception.evidenceHash).toBe(sha256('断桩：剩余「三」封信。'))
  })

  it('hashes evidence correctly across SHA-256 padding block boundaries', () => {
    for (const length of [1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const evidence = 'a'.repeat(length)
      const record = recordCanonException([], { ...defaultInput, issue: finding({ evidence }) }).exception
      expect(record.evidenceHash).toBe(sha256(evidence))
    }
  })

  it('exempts the same finding only on its own branch and keeps another branch warning', () => {
    const issue = finding()
    const allowedA = recordCanonException([], { ...defaultInput, issue })
    const both = recordCanonException(allowedA.exceptions, {
      issue,
      branchId: 'branch-b',
      decision: 'deviation',
      reason: 'B 分支有意保留这段偏离',
      at: T1,
    })
    expect(both.exceptions).toHaveLength(2)
    expect(both.exception.id).not.toBe(allowedA.exception.id)

    const resultA = filterCanonIssues([issue], both.exceptions, 'branch-a')
    expect(resultA.unexempted).toEqual([])
    expect(resultA.exempted).toEqual([{ issue, exception: allowedA.exception }])
    expect(resultA.applied).toEqual([allowedA.exception])
    expect(resultA.unmatched).toEqual([])

    const resultB = filterCanonIssues([issue], both.exceptions, 'branch-b')
    expect(resultB.unexempted).toEqual([])
    expect(resultB.exempted).toEqual([{ issue, exception: both.exception }])
    expect(resultB.applied).toEqual([both.exception])
    expect(resultB.exempted[0]?.exception.decision).toBe('deviation')
    expect(resultB.exempted[0]?.exception.reason).toBe('B 分支有意保留这段偏离')
  })

  it('keeps reminders for unknown, blank, or newly created branches', () => {
    const issue = finding()
    const recorded = recordCanonException([], { ...defaultInput, issue }).exceptions
    for (const branch of ['branch-unknown', 'branch-a-extra', '   ']) {
      const result = filterCanonIssues([issue], recorded, branch)
      expect(result.unexempted).toEqual([issue])
      expect(result.exempted).toEqual([])
      expect(result.applied).toEqual([])
      expect(result.unmatched).toEqual([])
    }
  })

  it('does not match another entry, evidence, chapter, category, message, severity, or entry name', () => {
    const issue = finding()
    const record = recordCanonException([], { ...defaultInput, issue }).exception
    const variants: CanonIssue[] = [
      finding({ entryId: 'entry-other' }),
      finding({ entryName: '小舞' }),
      finding({ evidence: '唐三把暗器全部丢掉。' }),
      finding({ chapterId: 'ch-2', chapterTitle: '第二章', chapterOrder: 2 }),
      finding({ kind: 'timeline-conflict' }),
      finding({ message: '同一句话触发的另一条规则' }),
      finding({ severity: 'info' }),
    ]
    for (const variant of variants) {
      const result = filterCanonIssues([variant], [record], 'branch-a')
      expect(result.unexempted).toEqual([variant])
      expect(result.exempted).toEqual([])
      expect(result.applied).toEqual([])
      expect(result.unmatched).toEqual([record])
    }
  })

  it('does not let one exempted finding hide another finding with the same entry and sentence', () => {
    const issue = finding()
    const otherRule = finding({
      message: 'canon「唐三」写「持有暗器」，本章写相反状态',
      evidence: issue.evidence ?? '',
    })
    const record = recordCanonException([], { ...defaultInput, issue }).exception
    const result = filterCanonIssues([issue, otherRule], [record], 'branch-a')
    expect(result.exempted.map(item => item.issue)).toEqual([issue])
    expect(result.unexempted).toEqual([otherRule])
    expect(result.applied).toEqual([record])
  })

  it('does not exempt a pinned chapter revision after the current revision changes or is unavailable', () => {
    const issue = finding()
    const record = recordCanonException([], { ...defaultInput, issue, chapterRevision: 2 }).exception
    expect(record.chapterRevision).toBe(2)

    const same = filterCanonIssues([issue], [record], 'branch-a', { chapterRevisions: { 'ch-1': 2 } })
    expect(same.unexempted).toEqual([])
    expect(same.exempted).toEqual([{ issue, exception: record }])

    const staleOptions = [
      { chapterRevisions: { 'ch-1': 3 } },
      { chapterRevisions: {} },
      { chapterRevisions: { 'ch-2': 2 } },
      {},
    ]
    for (const options of staleOptions) {
      const current = filterCanonIssues([issue], [record], 'branch-a', options)
      expect(current.unexempted).toEqual([issue])
      expect(current.exempted).toEqual([])
      expect(current.applied).toEqual([])
      expect(current.unmatched).toEqual([record])
    }

    const mixedChapters = filterCanonIssues([issue], [record], 'branch-a', { chapterRevisions: { 'ch-1': 2, 'ch-2': 7 } })
    expect(mixedChapters.unexempted).toEqual([])
    expect(mixedChapters.exempted).toEqual([{ issue, exception: record }])
  })

  it('only validates chapter revisions that the author explicitly pinned', () => {
    const issue = finding()
    const unpinned = recordCanonException([], { ...defaultInput, issue }).exception
    expect(unpinned.chapterRevision).toBeUndefined()
    const result = filterCanonIssues([issue], [unpinned], 'branch-a', { chapterRevisions: { 'ch-1': 99 } })
    expect(result.unexempted).toEqual([])
    expect(result.exempted).toEqual([{ issue, exception: unpinned }])
  })

  it('accepts a full CanonCheckResult and does not mutate or replace the input issues', () => {
    const issue = finding()
    const record = Object.freeze(recordCanonException([], { ...defaultInput, issue }).exception)
    const check: CanonCheckResult = {
      issues: [issue],
      checkedEntries: 4,
      checkedAt: T0,
      checkedChapters: 1,
      fullBook: true,
    }
    const before = JSON.stringify(check)
    const result = filterCanonIssues(check, Object.freeze([record]), 'branch-a')
    expect(result.unexempted).toEqual([])
    expect(result.exempted).toEqual([{ issue, exception: record }])
    expect(result.exempted[0]?.issue).toBe(issue)
    expect(JSON.stringify(check)).toBe(before)

    const frozenIssues = Object.freeze([issue])
    const frozenRecords = Object.freeze([record])
    const arrayBefore = JSON.stringify({ frozenIssues, frozenRecords })
    const fromArray = filterCanonIssues(frozenIssues, frozenRecords, 'branch-a')
    expect(fromArray.exempted).toEqual(result.exempted)
    expect(JSON.stringify({ frozenIssues, frozenRecords })).toBe(arrayBefore)
  })

  it('handles empty issue lists and empty exception lists without mutating either input', () => {
    const record = recordCanonException([], { ...defaultInput, issue: finding() }).exception
    const noIssues = filterCanonIssues([], [record], 'branch-a')
    expect(noIssues).toEqual({ unexempted: [], exempted: [], applied: [], unmatched: [record] })

    const issue = finding()
    const noRecords = filterCanonIssues([issue], [], 'branch-a')
    expect(noRecords).toEqual({ unexempted: [issue], exempted: [], applied: [], unmatched: [] })
    expect(filterCanonIssues([], [], '')).toEqual({ unexempted: [], exempted: [], applied: [], unmatched: [] })
  })

  it('deduplicates by branch and finding, bumps the record revision, and preserves the old list', () => {
    const issue = finding()
    const initial: CanonException[] = []
    const first = recordCanonException(initial, { ...defaultInput, issue, chapterRevision: 2 })
    const firstList = first.exceptions
    expect(initial).toEqual([])

    const updated = recordCanonException(firstList, {
      issue,
      branchId: 'branch-a',
      decision: 'deviation',
      reason: '  改为有意偏离  ',
      at: T1,
      chapterRevision: 3,
    })
    expect(updated.exceptions).toHaveLength(1)
    expect(updated.exception).toMatchObject({
      id: first.exception.id,
      decision: 'deviation',
      reason: '改为有意偏离',
      chapterRevision: 3,
      createdAt: T0,
      updatedAt: T1,
      revision: 2,
    })
    expect(updated.exceptions).toEqual([updated.exception])
    expect(firstList).toEqual([first.exception])
    expect(firstList).not.toBe(updated.exceptions)
    expect(initial).toEqual([])
  })

  it('revokes one record without deleting the same finding on another branch or mutating prior arrays', () => {
    const issue = finding()
    const branchA = recordCanonException([], { ...defaultInput, issue })
    const both = recordCanonException(branchA.exceptions, {
      issue, branchId: 'branch-b', decision: 'deviation', reason: 'B 分支有意偏离', at: T1,
    })
    const before = JSON.stringify(both.exceptions)
    const remaining = revokeCanonException(both.exceptions, branchA.exception.id)
    expect(remaining).toEqual([both.exception])
    expect(JSON.stringify(both.exceptions)).toBe(before)
    expect(revokeCanonException(both.exceptions, 'missing-id')).toEqual(both.exceptions)
    expect(revokeCanonException(both.exceptions, 'missing-id')).not.toBe(both.exceptions)

    const branchAView = filterCanonIssues([issue], remaining, 'branch-a')
    expect(branchAView.unexempted).toEqual([issue])
    expect(branchAView.unmatched).toEqual([])
    const branchBView = filterCanonIssues([issue], remaining, 'branch-b')
    expect(branchBView.exempted).toEqual([{ issue, exception: both.exception }])
  })

  it('uses the newest of duplicate records for the same finding and reports the record only once', () => {
    const issue = finding()
    const first = recordCanonException([], { ...defaultInput, issue })
    const second = recordCanonException(first.exceptions, { ...defaultInput, issue, decision: 'deviation', reason: '更新决定', at: T1 })
    const duplicates = [second.exception, first.exception, second.exception]
    const result = filterCanonIssues([issue, issue], duplicates, 'branch-a')
    expect(result.unexempted).toEqual([])
    expect(result.exempted).toHaveLength(2)
    expect(result.exempted.every(match => match.exception.revision === 2)).toBe(true)
    expect(result.applied).toEqual([second.exception])
    expect(result.unmatched).toEqual([])
  })

  it('rejects records without a branch, author reason, entry identity, valid timestamp, or valid pinned revision', () => {
    const issue = finding()
    const noEntry = finding()
    delete noEntry.entryId
    delete noEntry.entryName
    const noChapter = finding()
    delete noChapter.chapterId
    const invalid = [
      () => recordCanonException([], { ...defaultInput, issue, branchId: '   ' }),
      () => recordCanonException([], { ...defaultInput, issue, reason: '   ' }),
      () => recordCanonException([], { ...defaultInput, issue: noEntry }),
      () => recordCanonException([], { ...defaultInput, issue, at: 'not-a-date' }),
      () => recordCanonException([], { ...defaultInput, issue, chapterRevision: 0 }),
      () => recordCanonException([], { ...defaultInput, issue, chapterRevision: 1.5 }),
      () => recordCanonException([], { ...defaultInput, issue: noChapter, chapterRevision: 2 }),
    ]
    for (const run of invalid) {
      try {
        run()
        expect.unreachable('invalid canon exception input must throw')
      } catch (failure) {
        expect(failure).toBeInstanceOf(NovelError)
        expect((failure as NovelError).code).toBe('INVALID_INPUT')
      }
    }
  })

  it('exempts matching findings produced by the deterministic canon check when branches are supplied', () => {
    const entry: CanonEntry = {
      id: 'entry-chen',
      bookId: 'book-1',
      kind: 'fact',
      name: '陈默',
      detail: '送信人，七封信',
      createdAt: T0,
    }
    const checked = checkCanonEntries([entry], '陈默手里有六封信。')
    const numberConflict = checked.find(issue => issue.kind === 'number-conflict')
    expect(numberConflict).toBeDefined()
    const issue: CanonIssue = {
      ...numberConflict!,
      chapterId: 'ch-1',
      chapterTitle: '第一章',
      chapterOrder: 1,
    }
    const record = recordCanonException([], { ...defaultInput, issue }).exception
    const current = filterCanonIssues([issue], [record], 'branch-a')
    expect(current.unexempted).toEqual([])
    expect(current.exempted).toEqual([{ issue, exception: record }])

    const rewritten = checkCanonEntries([entry], '陈默手里有八封信。')
      .find(item => item.kind === 'number-conflict')
    expect(rewritten).toBeDefined()
    const changedIssue: CanonIssue = { ...rewritten!, chapterId: 'ch-1', chapterTitle: '第一章', chapterOrder: 1 }
    const afterRewrite = filterCanonIssues([changedIssue], [record], 'branch-a')
    expect(afterRewrite.unexempted).toEqual([changedIssue])
    expect(afterRewrite.unmatched).toEqual([record])
  })
})

describe('canon exception restoration mapping', () => {
  it('fingerprints a finding with the same SHA-256 identity that filterCanonIssues matches', () => {
    const issue = finding()
    const evidenceHash = sha256(issue.evidence ?? '')
    const expected = sha256(JSON.stringify([
      'magua.canon-issue.v1',
      issue.kind,
      issue.severity,
      issue.entryId ?? null,
      issue.entryName ?? null,
      issue.chapterId ?? null,
      issue.message,
      evidenceHash,
    ]))
    expect(canonIssueFingerprint(issue)).toBe(expected)
    expect(canonIssueFingerprint({ ...issue, evidence: '另一句。' })).not.toBe(expected)
    expect(canonIssueFingerprint({ ...issue, chapterId: 'ch-2' })).not.toBe(expected)
    expect(canonIssueFingerprint({ ...issue, entryId: 'entry-other' })).not.toBe(expected)
  })

  it('remaps a pinned record to the restored finding id and current revision while preserving lineage', () => {
    const oldIssue = finding({ chapterId: 'old-ch' })
    const recorded = recordCanonException([], { ...defaultInput, issue: oldIssue, chapterRevision: 2 }).exception
    const newIssue = finding({ entryId: 'new-entry', chapterId: 'new-ch' })
    const exceptions = [recorded]
    const issues = [newIssue]
    const result = remapRestoredCanonExceptions({
      exceptions,
      issues,
      canon: [{ sourceId: 'entry-tang', id: 'new-entry' }],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', sourceRevision: 2, currentRevision: 5 }],
    })
    const expected = recordCanonException([], { ...defaultInput, issue: newIssue, chapterRevision: 5 }).exception
    expect(result).toHaveLength(1)
    expect(result[0]).toEqual({
      ...expected,
      createdAt: recorded.createdAt,
      updatedAt: recorded.updatedAt,
      revision: recorded.revision,
    })
    expect(result[0]?.id).not.toBe(recorded.id)
    expect(result[0]?.issueFingerprint).toBe(canonIssueFingerprint(newIssue))
    expect(result[0]?.chapterRevision).toBe(5)
    expect(result[0]?.decision).toBe(recorded.decision)
    expect(result[0]?.reason).toBe(recorded.reason)
    expect(exceptions).toEqual([recorded])
    expect(issues).toEqual([newIssue])
  })

  it('keeps records unchanged for stale or legacy pins, unknown ids, ambiguous id pairs, or a changed finding', () => {
    const oldIssue = finding({ chapterId: 'old-ch' })
    const pinned = recordCanonException([], { ...defaultInput, issue: oldIssue, chapterRevision: 2 }).exception
    const unpinned = recordCanonException([], { ...defaultInput, issue: oldIssue }).exception
    const newIssue = finding({ entryId: 'new-entry', chapterId: 'new-ch' })
    const base = {
      issues: [newIssue],
      canon: [{ sourceId: 'entry-tang', id: 'new-entry' }],
    }
    expect(remapRestoredCanonExceptions({
      ...base,
      exceptions: [pinned],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', sourceRevision: 3, currentRevision: 5 }],
    })).toEqual([pinned])
    expect(remapRestoredCanonExceptions({
      ...base,
      exceptions: [pinned],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', currentRevision: 5 }],
    })).toEqual([pinned])
    expect(remapRestoredCanonExceptions({ ...base, exceptions: [pinned], chapters: [] })).toEqual([pinned])
    expect(remapRestoredCanonExceptions({
      exceptions: [pinned],
      issues: [newIssue],
      canon: [],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', sourceRevision: 2, currentRevision: 5 }],
    })).toEqual([pinned])
    expect(remapRestoredCanonExceptions({
      ...base,
      exceptions: [pinned],
      chapters: [
        { sourceId: 'old-ch', id: 'new-ch', sourceRevision: 2, currentRevision: 5 },
        { sourceId: 'old-ch', id: 'other-ch', sourceRevision: 2, currentRevision: 9 },
      ],
    })).toEqual([pinned])
    expect(remapRestoredCanonExceptions({
      exceptions: [pinned],
      issues: [{ ...newIssue, evidence: '另一句。' }],
      canon: base.canon,
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', sourceRevision: 2, currentRevision: 5 }],
    })).toEqual([pinned])
    // An unpinned record has no revision to confirm and still maps to the restored chapter's current revision, unpinned.
    const mappedUnpinned = remapRestoredCanonExceptions({
      ...base,
      exceptions: [unpinned],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', currentRevision: 5 }],
    })
    expect(mappedUnpinned).toHaveLength(1)
    expect(mappedUnpinned[0]).toMatchObject({
      entryId: 'new-entry',
      chapterId: 'new-ch',
      decision: 'allow',
      reason: unpinned.reason,
      createdAt: unpinned.createdAt,
      updatedAt: unpinned.updatedAt,
      revision: unpinned.revision,
    })
    expect(mappedUnpinned[0]?.chapterRevision).toBeUndefined()
    expect(mappedUnpinned[0]?.id).not.toBe(unpinned.id)
  })

  it('keeps the highest record revision when mapped records collapse onto one restored finding', () => {
    const oldIssue = finding({ chapterId: 'old-ch' })
    const original = recordCanonException([], { ...defaultInput, issue: oldIssue, chapterRevision: 2 }).exception
    const newer = { ...original, decision: 'deviation' as const, reason: '更新后的理由', updatedAt: T1, revision: 3 }
    const newIssue = finding({ entryId: 'new-entry', chapterId: 'new-ch' })
    const input = {
      issues: [newIssue],
      canon: [{ sourceId: 'entry-tang', id: 'new-entry' }],
      chapters: [{ sourceId: 'old-ch', id: 'new-ch', sourceRevision: 2, currentRevision: 5 }],
    }
    const highest = remapRestoredCanonExceptions({ ...input, exceptions: [original, newer] })
    expect(highest).toHaveLength(1)
    expect(highest[0]).toMatchObject({
      branchId: 'branch-a',
      decision: 'deviation',
      reason: '更新后的理由',
      updatedAt: T1,
      revision: 3,
      chapterId: 'new-ch',
      entryId: 'new-entry',
      chapterRevision: 5,
    })
    const earlier = { ...original, decision: 'allow' as const, reason: '先记录', updatedAt: T0, revision: 2 }
    const later = { ...original, decision: 'deviation' as const, reason: '后记录', updatedAt: T1, revision: 2 }
    const tied = remapRestoredCanonExceptions({ ...input, exceptions: [earlier, later] })
    expect(tied).toHaveLength(1)
    expect(tied[0]).toMatchObject({ decision: 'deviation', reason: '后记录', revision: 2, chapterId: 'new-ch' })
  })
})
