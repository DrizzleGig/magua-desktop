/** Chat card for a proposed novel draft: verify the live record before opening its chapter for review. */
import { useEffect, useState } from 'react'
import type { Book, Chapter, Draft } from '@magua/novel-core/types'
import type { StartedToolCallViewProps, ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { InjectFace, PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import { DraftRestoration } from './DraftDiff.tsx'
import { DraftReviewBody } from './writing/DraftReviewBody.tsx'
import type { DraftReviewSnapshot } from '@magua/novel-core/types'
import type { DraftReviews, DraftTarget } from './writing/draftReviews.ts'
import css from './NovelDraftRow.module.css'

export type { DraftTarget } from './writing/draftReviews.ts'

/** Author actions the chat card needs from the novel Remote. */
export interface NovelDraftFace {
  /** Shared reader for the active workspace. */
  readonly draftReviews?: DraftReviews
  /** @param bookId - book id. @param chapterId - chapter id. */
  readChapter(bookId: string, chapterId: string): Promise<Chapter>
  /** @returns books available in the current workspace. */
  listBooks(): Promise<Book[]>
  /**
   * @param bookId - book to check.
   * @param chapterId - chapter reported by the tool.
   * @returns persisted drafts for that chapter.
   */
  listDrafts(bookId: string, chapterId: string): Promise<Draft[]>
  /**
   * @param target - verified ids, never tool-supplied prose.
   * @returns whether navigation passed the leave guard.
   */
  openReview(target: DraftTarget): Promise<boolean>
}

/** Full props for the draft tool card. */
export type NovelDraftRowProps =
  ToolCallViewProps
  & PropsLocale<'magua.home'>
  & InjectFace<NovelDraftFace>

interface Review {
  snapshot: DraftReviewSnapshot
  draft: Draft
}

/** Read the `{ draft }` payload of a settled novel_draft_propose call. */
function resultDraft(block: StartedToolCallViewProps['block']): DraftTarget | null {
  if (!('kind' in block) || block.isError) return null
  for (const item of block.content) {
    if (item.type !== 'text') continue
    try {
      const parsed: unknown = JSON.parse(item.text)
      if (typeof parsed !== 'object' || parsed === null || !('draft' in parsed)) continue
      const row = parsed.draft
      if (typeof row !== 'object' || row === null || !('bookId' in row) || !('chapterId' in row) || !('id' in row)) continue
      const { bookId, chapterId, id } = row
      if (typeof bookId === 'string' && bookId && typeof chapterId === 'string' && chapterId && typeof id === 'string' && id) {
        return { bookId, chapterId, id }
      }
    } catch (_notJson) {
      // Non-JSON result text falls back to the generic empty card.
    }
  }
  return null
}

/**
 * Render one proposed draft with a live comparison and a link to the exact review.
 * @param props - tool call phase, locale, and novel actions.
 * @returns the draft card.
 */
export function NovelDraftRow(props: NovelDraftRowProps) {
  const target = props.phase === 'preparing' ? null : resultDraft(props.block)
  if (target === null) {
    return <div className={css.card} data-tool="novel_draft_propose">
      <span className={css.title}>{props.t('drafts')}</span>
      <span className={css.meta}>{props.t(props.phase === 'preparing' ? 'loading' : 'draftFailed')}</span>
    </div>
  }
  return <VerifiedDraft key={JSON.stringify(target)} target={target} {...props} />
}

function VerifiedDraft(props: NovelDraftFace & PropsLocale<'magua.home'> & { target: DraftTarget }) {
  const { t, draftReviews, listBooks, readChapter, listDrafts, openReview, target } = props
  const { id, bookId, chapterId } = target
  const [review, setReview] = useState<Review | null>(null)
  const [failed, setFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [opening, setOpening] = useState(false)

  useEffect(() => {
    let version = 0
    const read = async (): Promise<DraftReviewSnapshot> => {
      if (draftReviews) return draftReviews.read(bookId, chapterId)
      const [books, chapter, drafts] = await Promise.all([
        listBooks(), readChapter(bookId, chapterId), listDrafts(bookId, chapterId),
      ])
      const book = books.find(item => item.id === bookId)
      if (!book || chapter.bookId !== bookId || chapter.id !== chapterId) throw new Error(t('draftReadFailed'))
      return { bookTitle: book.title, chapter, drafts, originals: [] }
    }
    const reload = (): void => {
      const request = ++version
      setFailed(false)
      setReview(null)
      void read().then(snapshot => {
        if (request !== version) return
        const draft = snapshot.drafts.find(item => item.bookId === bookId && item.chapterId === chapterId && item.id === id)
        if (draft) setReview({ snapshot, draft })
        else setFailed(true)
      }, () => { if (request === version) setFailed(true) })
    }
    const stop = draftReviews?.watch(bookId, chapterId, reload)
    reload()
    return () => { version += 1; stop?.() }
  }, [id, bookId, chapterId, listBooks, readChapter, listDrafts, retry, draftReviews, t])

  if (failed || review === null) {
    return <div className={css.card} data-tool="novel_draft_propose">
      <span role="status">{t(failed ? 'draftReadFailed' : 'loading')}</span>
      {failed && <button type="button" className={css.secondary} onClick={() => {
        setFailed(false)
        setReview(null)
        setRetry(value => value + 1)
      }}>{t('retry')}</button>}
    </div>
  }

  const { snapshot, draft } = review
  const { bookTitle, chapter: base, originals } = snapshot
  const status = draft.status === 'applied' ? t('draftApplied') : draft.status === 'discarded' ? t('draftDiscarded') : t('drafts')
  const open = async (): Promise<void> => {
    setOpening(true)
    try {
      if (!(await openReview(target))) setFailed(true)
    } catch {
      setFailed(true)
    } finally {
      setOpening(false)
    }
  }
  return (
    <div className={css.card} data-tool="novel_draft_propose" data-state={draft.status}>
      <div className={css.header}>
        <span className={css.title}>{bookTitle} · {base.title}</span>
        <span className={css.meta}><span>{status}</span> · {t('draftRevision', { revision: draft.baseRevision })} · {t('currentRevision')} {t('draftRevision', { revision: base.revision })}</span>
      </div>
      <DraftRestoration snapshot={snapshot} t={t} />
      <DraftReviewBody chapter={base} draft={draft} originals={originals} compact t={t} />
      {draft.status === 'proposed' && draft.revisionScope !== 'source' && (
        <div className={css.actions}>
          <button type="button" className={css.primary} disabled={opening} onClick={() => { void open() }}>
            {t('draftReview')}
          </button>
        </div>
      )}
    </div>
  )
}
