/** Compile-time guard that the Remote boundary types mirror the core records. */
import { describe, expectTypeOf, it } from 'vitest'
import type * as Api from '../src/types.ts'
import type * as Core from '@magua/novel-core/types'

describe('api-novel boundary types', () => {
  it('mirrors the core book and chapter records', () => {
    expectTypeOf<Api.Book>().toEqualTypeOf<Core.Book>()
    expectTypeOf<Api.Chapter>().toEqualTypeOf<Core.Chapter>()
    expectTypeOf<Api.ChapterMeta>().toEqualTypeOf<Core.ChapterMeta>()
    expectTypeOf<Api.OriginSnapshot>().toEqualTypeOf<Core.OriginSnapshot>()
  })

  it('mirrors drafts, revisions, canon, and materials', () => {
    expectTypeOf<Api.DraftReviewSnapshot>().toEqualTypeOf<Core.DraftReviewSnapshot>()
    expectTypeOf<Api.Draft>().toEqualTypeOf<Core.Draft>()
    expectTypeOf<Api.RevisionRecord>().toEqualTypeOf<Core.RevisionRecord>()
    expectTypeOf<Api.CanonEntry>().toEqualTypeOf<Core.CanonEntry>()
    expectTypeOf<Api.Material>().toEqualTypeOf<Core.Material>()
    expectTypeOf<Api.BookSearchResult>().toEqualTypeOf<Core.BookSearchResult>()
    expectTypeOf<Api.DecisionOption>().toEqualTypeOf<Core.DecisionOption>()
    expectTypeOf<Api.RecordDecisionInput>().toEqualTypeOf<Core.RecordDecisionInput>()
    expectTypeOf<Api.ChapterComment>().toEqualTypeOf<Core.ChapterComment>()
    expectTypeOf<Api.AddCommentInput>().toEqualTypeOf<Core.AddCommentInput>()
    expectTypeOf<Api.ContextOverrides>().toEqualTypeOf<Core.ContextOverrides>()
    expectTypeOf<Api.SetContextFocusRangeInput>().toEqualTypeOf<Core.SetContextFocusRangeInput>()
    expectTypeOf<Api.ContextFocusRangeResult>().toEqualTypeOf<Core.ContextFocusRangeResult>()
  })

  it('mirrors the optional draft provenance evidence records', () => {
    expectTypeOf<Api.DraftEvidence>().toEqualTypeOf<Core.DraftEvidence>()
    expectTypeOf<Api.DraftEvidenceStage>().toEqualTypeOf<Core.DraftEvidenceStage>()
    expectTypeOf<Api.DraftEvidenceModel>().toEqualTypeOf<Core.DraftEvidenceModel>()
    expectTypeOf<Api.DraftEvidenceContext>().toEqualTypeOf<Core.DraftEvidenceContext>()
    expectTypeOf<Api.DraftEvidenceCitation>().toEqualTypeOf<Core.DraftEvidenceCitation>()
  })

  it('mirrors branch-scoped canon exception records and their pure operations', () => {
    expectTypeOf<Api.CanonExceptionDecision>().toEqualTypeOf<Core.CanonExceptionDecision>()
    expectTypeOf<Api.CanonException>().toEqualTypeOf<Core.CanonException>()
    expectTypeOf<Api.CanonExceptionFilterOptions>().toEqualTypeOf<Core.CanonExceptionFilterOptions>()
    expectTypeOf<Api.RecordCanonExceptionResult>().toEqualTypeOf<Core.RecordCanonExceptionResult>()
    expectTypeOf<Omit<Api.CanonExceptionMatch, 'issue'>>().toEqualTypeOf<Omit<Core.CanonExceptionMatch, 'issue'>>()
    expectTypeOf<Omit<Api.CanonExceptionFilterResult, 'unexempted' | 'exempted'>>()
      .toEqualTypeOf<Omit<Core.CanonExceptionFilterResult, 'unexempted' | 'exempted'>>()
    expectTypeOf<Omit<Api.RecordCanonExceptionInput, 'issue'>>()
      .toEqualTypeOf<Omit<Core.RecordCanonExceptionInput, 'issue'>>()
    expectTypeOf<Api.CanonExceptionMatch['issue']>().toEqualTypeOf<Api.CanonIssue>()
    expectTypeOf<Core.CanonExceptionMatch['issue']>().toEqualTypeOf<Core.CanonIssue>()
  })
})
