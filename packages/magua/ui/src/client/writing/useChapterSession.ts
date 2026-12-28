/** A mounted writing session owns its target, reads, revision commands and ordered saves. */
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import type { Book, Chapter, ChapterMeta, Draft, DraftReviewSnapshot, RevisionRecord } from '@magua/novel-core/types'
import type { ModelSelection, NovelStatus, RedoAvailability, RedoResult, UndoAvailability, UndoResult, WritingTaskRecord } from '@magua/api-novel/types'
import type { zh } from '../locales.ts'
import { RemoteCallError } from '../remote-error.ts'
import { matchesReview, reviewEligibility, type DraftReviews, type DraftTarget } from './draftReviews.ts'
import { RevisionOperations, useWritingPersistence, type WritingPersistence } from './useWritingPersistence.ts'

import { matchesPreview } from './chapterReceipt.ts'

/** This descriptor cannot be used as a Draft or passed to an adoption command. */
export interface ProposalPreview {
  bookId: string; chapterId: string; id: string; revision: number; baseRevision: number
  createdAt: string; status: string; size: number; tag: string
}

/** Chapter reads and writes injected by the active workspace. */
export interface ChapterSessionServices {
  /** Workspace-owned commands survive navigation and editor remounts. */
  readonly revisionOperations?: RevisionOperations
  /** Chapter-scoped review notifications for every mounted entry. */
  readonly draftReviews?: DraftReviews
  /** @returns whether a library is open. */
  loadStatus(): Promise<NovelStatus>
  /** @returns every book, newest edit first. */
  listBooks(): Promise<Book[]>
  /** @param bookId - book id. */
  listChapters(bookId: string): Promise<ChapterMeta[]>
  /**
   * @param bookId - target book.
   * @param chapterId - target chapter.
   * @param mode - use 'settle' for a writer-ordered recovery check, omit for a file read.
   * @returns the requested chapter.
   */
  readChapter(bookId: string, chapterId: string, mode?: 'settle'): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. @param content - prose. @param baseRevision - expected revision. */
  writeChapter(bookId: string, chapterId: string, content: string, baseRevision: number): Promise<Chapter>
  /** Optional desktop transport. Preview data cannot be installed as a Chapter. */
  chapterPages?(): boolean
  pageWriter?(): boolean
  proposalPages?(): boolean
  proposalIndex?(bookId: string, id: string, revision: number): Promise<ProposalPreview[]>
  readProposalPage?(row: ProposalPreview, index: number): Promise<{
    bookId: string; chapterId: string; id: string; revision: number; index: number
    start: number; end: number; total: number; text: string; tag: string
  }>
  hasChapterDrafts?(bookId: string, chapterId: string): Promise<boolean>
  writeChapterPage?(bookId: string, chapterId: string, input: {
    baseRevision: number; index: number; start: number; end: number; tag: string; text: string
  }): Promise<{ chapter: ChapterMeta; start: number; text: string }>
  readChapterPage?(bookId: string, chapterId: string, revision: number, page: number, history?: number): Promise<{
    bookId: string; chapterId: string; revision: number; index: number; last: number
    start: number; end: number; total: number; text: string; tag?: string
  }>
  writeFromChapter?(base: Chapter, text: string): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. */
  listDrafts(bookId: string, chapterId: string): Promise<Draft[]>
  /** @param bookId - book id. @param chapterId - chapter id. */
  listRevisions(bookId: string, chapterId: string): Promise<RevisionRecord[]>
  /** @param bookId - book id. @param chapterId - chapter id. */
  undoInfo(bookId: string, chapterId: string): Promise<UndoAvailability>
  /** @param bookId - book id. @param chapterId - chapter id. @param baseRevision - expected revision. */
  undoAgentChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult>
  /** @param bookId - book id. @param chapterId - chapter id. @param baseRevision - expected revision. */
  undoAuthorChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - expected revision.
   * @param count - consecutive agent revisions.
   */
  undoAgentChanges(bookId: string, chapterId: string, baseRevision: number, count: number): Promise<UndoResult>
  /** @param bookId - book id. @param chapterId - chapter id. @returns whether the latest undo can be redone. */
  redoInfo(bookId: string, chapterId: string): Promise<RedoAvailability>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  redoAgentChanges(bookId: string, chapterId: string, baseRevision: number): Promise<RedoResult>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - earlier revision whose prose should replace the current prose.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  restoreRevision(
    bookId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<UndoResult>
  /**
   * @param bookId - selected book.
   * @param draftId - reviewed draft.
   * @param chapterId - selected chapter.
   * @param baseRevision - reviewed draft baseline.
   * @param reviewedContent - exact candidate text displayed for this decision.
   */
  applyDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string): Promise<{ chapter: Chapter; draft: Draft }>
  /**
   * @param bookId - selected book.
   * @param draftId - reviewed draft.
   * @param chapterId - selected chapter.
   * @param baseRevision - reviewed draft baseline.
   * @param reviewedContent - exact candidate text displayed for this decision.
   */
  discardDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string): Promise<Draft>
  /** Generate and propose one complete candidate draft from the current chapter. */
  generateDraft(bookId: string, chapterId: string, stage: 'draft' | 'revise', instruction: string, modelSelection?: ModelSelection): Promise<Draft>
  /** @returns recent generation tasks for one chapter. */
  listWritingTasks(bookId: string, chapterId: string, limit: number): Promise<WritingTaskRecord[]>
}

type ChapterParts = Partial<Record<'drafts' | 'revisions' | 'draftTasks', 'loading' | 'failed'>>

/** The page can observe the live target but changes it only through session commands. */
interface ChapterSession extends Pick<WritingPersistence, 'acceptReview' | 'saveState' | 'lastSavedAt' | 'flushCurrent'> {
  selectedBookId: string | null
  selectedChapterId: string | null
  chapter: Chapter | null
  content: string
  busy: string | null
  error: string | null
  bookRef: { readonly current: string | null }
  chapterRef: { readonly current: Chapter | null }
  selectionToken: { readonly current: number }
  chapterParts: ChapterParts
  drafts: Draft[]
  previews: ProposalPreview[]
  openProposal(row: ProposalPreview): void
  revisions: RevisionRecord[]
  writingTasks: WritingTaskRecord[]
  review: DraftTarget | null
  projection: DraftReviewSnapshot | null
  unverified: ReadonlySet<string>
  saveReview: WritingPersistence['review']
  drainCurrent: WritingPersistence['drain']
  hasRevision: boolean
  undo: UndoAvailability | null
  redo: RedoAvailability | null
  setError(message: string | null): void
  setReview(target: DraftTarget | null): void
  run(label: string, action: () => Promise<void>): Promise<void>
  switchBook(id: string | null): void
  select(label: string, action: (token: number) => Promise<void>): void
  installChapter(next: Chapter | null): void
  showChapter(loaded: Chapter, token: number, target?: DraftTarget): Promise<void>
  loadChapterParts(doc: Chapter, token: number, target?: DraftTarget): Promise<void>
  refreshAfterSave(bookId: string, chapterId: string): Promise<void>
  updateChapter(value: Chapter | null): void
  updateContent(value: string): void
  onEdit(value: string): void
  onSave(): void
  /** Commit only the reviewed author edit. A stale editor or unconfirmed receipt returns null. */
  commitPassage(base: Chapter, text: string): Promise<Chapter | null>
  onGenerateDraft(stage: 'draft' | 'revise', instruction: string, modelSelection?: ModelSelection): void
  decideDraft(draft: Draft, action: 'apply' | 'discard'): void
  onUndoAgent(count: number): void
  onUndoAuthor(): void
  onRedoAgent(): void
  onRestoreRevision(item: RevisionRecord): void
}

/**
 * Bind document edits, selection and response publication to one editor lifetime.
 * @param props - injected writing services for this workspace.
 * @param libraryRoot - active library within the workspace.
 * @param setStatus - publish library status when reconciling a conflict.
 * @param setBooks - publish refreshed book statistics.
 * @param setChapters - publish refreshed chapter metadata.
 * @param invalidateCanon - clear checks when the editor text changes.
 * @returns editor state and target-bound commands.
 */
export function useChapterSession(
  props: ChapterSessionServices & { t: (key: keyof typeof zh, params?: Record<string, string | number>) => string },
  libraryRoot: string,
  setStatus: Dispatch<SetStateAction<NovelStatus | null>>,
  setBooks: Dispatch<SetStateAction<Book[]>>,
  setChapters: Dispatch<SetStateAction<ChapterMeta[]>>,
  invalidateCanon: () => void,
  panels?: { threshold: number; history: boolean; tools: boolean },
): ChapterSession {
  const threshold = panels?.threshold ?? Infinity
  const { t, readChapter, writeChapter, listBooks, listChapters, listDrafts, listWritingTasks, listRevisions, undoInfo, redoInfo } = props
  const [selectedBookId, setSelectedBookId] = useState<string | null>(null)
  const [chapter, setChapter] = useState<Chapter | null>(null)
  const [content, setContent] = useState('')
  const [chapterParts, setChapterParts] = useState<ChapterParts>({})
  const [drafts, setDrafts] = useState<Draft[]>([])
  const [previews, setPreviews] = useState<ProposalPreview[]>([])
  const [projection, setProjection] = useState<DraftReviewSnapshot | null>(null)
  const {
    draftReviews, generateDraft, applyDraft, discardDraft, restoreRevision,
    undoAgentChange, undoAuthorChange, undoAgentChanges, redoAgentChanges,
  } = props
  const reviewRequest = useRef(0)
  const [review, setReview] = useState<DraftTarget | null>(null)
  const [unverified, setUnverified] = useState<ReadonlySet<string>>(() => new Set())
  const deciding = useRef<Draft | null>(null)
  const [writingTasks, setWritingTasks] = useState<WritingTaskRecord[]>([])
  const [revisions, setRevisions] = useState<RevisionRecord[]>([])
  const [undo, setUndo] = useState<UndoAvailability | null>(null)
  const [redo, setRedo] = useState<RedoAvailability | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const contentRef = useRef('')
  const chapterRef = useRef<Chapter | null>(null)
  const writeFrom = props.writeFromChapter
  const saveText = useCallback((book: string, id: string, text: string, revision: number) => {
    const base = chapterRef.current
    return writeFrom && base?.bookId === book && base.id === id && base.revision === revision
      ? writeFrom(base, text) : writeChapter(book, id, text, revision)
  }, [writeChapter, writeFrom])
  const bookRef = useRef<string | null>(null)
  const selectionToken = useRef(0)
  const operation = useRef(0)
  const editSequence = useRef(0)
  const [revisionsInProgress] = useState(() => props.revisionOperations ?? new RevisionOperations())
  const hasRevision = chapter !== null && revisionsInProgress.baseline(libraryRoot, chapter.bookId, chapter.id) !== undefined
  useLayoutEffect(() => () => {
    selectionToken.current += 1
    operation.current += 1
  }, [])

  const selectedChapterId = chapter?.id ?? null
  const switchBook = useCallback((id: string | null): void => {
    bookRef.current = id
    setSelectedBookId(id)
  }, [])
  const updateContent = useCallback((value: string): void => {
    invalidateCanon()
    editSequence.current += 1
    contentRef.current = value
    setContent(value)
  }, [invalidateCanon])

  const updateChapter = useCallback((value: Chapter | null): void => {
    if (chapterRef.current !== value) {
      setUndo(null)
      setRedo(null)
    }
    chapterRef.current = value
    setChapter(value)
  }, [])

  const run = useCallback(async (label: string, action: () => Promise<void>): Promise<void> => {
    const request = ++operation.current
    setBusy(label)
    setError(null)
    try {
      await action()
    } catch (failure: unknown) {
      if (request === operation.current) setError(failure instanceof Error ? failure.message : String(failure))
    } finally {
      if (request === operation.current) setBusy(null)
    }
  }, [])

  // The desktop segmented editor displays revisions only in its history dialog.
  // Re-read on each opening. A different head or closing the dialog invalidates late replies.
  const segmented = !!chapter && chapter.content.length >= threshold
  const needHistory = segmented && panels?.history
  const needUndo = !segmented || panels?.tools
  useEffect(() => {
    if (!needHistory || !chapter) return
    let live = true
    const { bookId, id } = chapter
    const current = () => live && chapterRef.current === chapter && bookRef.current === bookId
    setRevisions([])
    setChapterParts(previous => ({ ...previous, revisions: 'loading' }))
    void listRevisions(bookId, id).then(rows => {
      if (!current()) return
      setRevisions(rows.filter(row => row.bookId === bookId && row.chapterId === id))
      setChapterParts(previous => {
        const next = { ...previous }
        delete next.revisions
        return next
      })
    }, () => {
      if (current()) setChapterParts(previous => ({ ...previous, revisions: 'failed' }))
    })
    return () => { live = false }
  }, [chapter, needHistory, listRevisions])

  // A single reader per head. Arrival of a history list does not change the head.
  useEffect(() => {
    if (!chapter) return
    if (!needUndo) {
      setUndo(null)
      setRedo(null)
      return
    }
    let live = true
    const { bookId, id } = chapter
    void undoInfo(bookId, id).then(
      info => { if (live && chapterRef.current === chapter) setUndo(info) },
      () => { if (live) setUndo(null) },
    )
    void redoInfo(bookId, id).then(
      info => { if (live && chapterRef.current === chapter) setRedo(info) },
      () => { if (live) setRedo(null) },
    )
    return () => { live = false }
  }, [chapter, undoInfo, redoInfo, needUndo])

  /** Persist the editor's current document through one ordered queue. */
  const readCurrent = useCallback(() => ({
    bookId: bookRef.current,
    chapter: chapterRef.current,
    content: contentRef.current,
  }), [])

  const checkChapter = useCallback((bookId: string, chapterId: string) =>
    revisionsInProgress.check(libraryRoot, bookId, chapterId,
      () => readChapter(bookId, chapterId, 'settle'), t('saveUnconfirmed')),
  [libraryRoot, readChapter, revisionsInProgress, t])

  // The save queue already owns a durable review until the author chooses a baseline.
  const settleForSave = useCallback(async (bookId: string, chapterId: string) => {
    const checked = await checkChapter(bookId, chapterId)
    if (!checked.complete()) throw new Error(t('saveUnconfirmed'))
    return checked.result
  }, [checkChapter, t])

  const refreshAfterSave = useCallback(async (bookId: string, chapterId: string, refreshStatus = false): Promise<void> => {
    const token = selectionToken.current
    const version = chapterRef.current?.revision
    const [nextChapters, nextBooks, history, status] = await Promise.all([
      listChapters(bookId), listBooks(),
      (chapterRef.current?.content.length ?? 0) >= threshold ? null : listRevisions(bookId, chapterId),
      refreshStatus ? props.loadStatus() : undefined,
    ])
    if (token !== selectionToken.current || chapterRef.current?.id !== chapterId || chapterRef.current.revision !== version || bookRef.current !== bookId) return
    if (status) setStatus(status)
    setChapters(nextChapters)
    setBooks(nextBooks)
    if (history) setRevisions(history.filter(item => item.bookId === bookId && item.chapterId === chapterId))
  }, [threshold, listChapters, listBooks, listRevisions, props.loadStatus, setStatus, setBooks, setChapters])

  const clearError = useCallback((): void => { setError(null) }, [])

  const {
    review: saveReview, reviewChange, acceptReview, canNavigate,
    saveState, lastSavedAt, persistCurrent, flushCurrent, drain: drainCurrent, reset: resetSaveState,
  } = useWritingPersistence({
    snapshot: { bookId: selectedBookId, chapter, content },
    receiptError: t('chapterTargetChanged'),
    readCurrent,
    settleChapter: settleForSave,
    writeChapter: saveText,
    commitSaved: updateChapter,
    refreshAfterSave,
    busy,
    reportError: setError,
    clearError,
  })

  // The first edit after dispatch stays significant even if a later edit restores the old text.
  const onEdit = useCallback((value: string): void => {
    const current = chapterRef.current
    if (current && !saveReview && revisionsInProgress.baseline(libraryRoot, current.bookId, current.id)) reviewChange(null)
    updateContent(value)
  }, [libraryRoot, revisionsInProgress, reviewChange, saveReview, updateContent])

  const writeRevision = <T,>(original: Chapter, request: () => Promise<T>) =>
    revisionsInProgress.dispatch(libraryRoot, original, request, t('saveUnconfirmed'))

  const installChapter = (next: Chapter | null): void => {
    setChapterParts({})
    resetSaveState()
    reviewRequest.current += 1
    setProjection(null)
    setReview(null)
    setUnverified(new Set())
    deciding.current = null
    updateChapter(next)
    updateContent(next?.content ?? '')
    setDrafts([])
    setPreviews([])
    setRevisions([])
    setWritingTasks([])
    if (typeof localStorage !== 'undefined') {
      if (next === null) localStorage.removeItem('magua.selectedChapter')
      else localStorage.setItem('magua.selectedChapter', next.id)
    }
  }

  const select = (label: string, action: (token: number) => Promise<void>): void => {
    if (!canNavigate()) return
    const token = ++selectionToken.current
    setChapterParts(previous => Object.keys(previous).length === 0 ? previous : {
      ...previous,
      ...(previous.drafts && { drafts: 'failed' as const }),
      ...(previous.draftTasks && { draftTasks: 'failed' as const }),
      ...(previous.revisions && { revisions: 'failed' as const }),
    })
    void run(label, async () => {
      if (!(await flushCurrent()) || token !== selectionToken.current) return
      await action(token)
    })
  }

  const hasDrafts = props.hasChapterDrafts
  const { proposalPages, proposalIndex, readProposalPage } = props
  const readCandidates = useCallback(async (bookId: string, chapterId: string, target?: DraftTarget,
    complete?: ProposalPreview | true) => {
    const request = ++reviewRequest.current
    const token = selectionToken.current
    const current = (): boolean => request === reviewRequest.current && token === selectionToken.current
      && bookRef.current === bookId && chapterRef.current?.id === chapterId
    if (!current()) return
    setChapterParts(previous => ({ ...previous, drafts: 'loading' }))
    try {
      // A review snapshot includes the whole chapter. Never use the light list
      // to authorize draft actions. A target or any candidate still needs a verified snapshot.
      const probe = draftReviews && !target && (chapterRef.current?.content.length ?? 0) >= threshold
      const head = chapterRef.current
      let descriptors: ProposalPreview[] | undefined
      if (!target && !complete && head && Number.isFinite(threshold) && draftReviews && proposalPages?.() &&
          proposalIndex && readProposalPage && globalThis.crypto?.subtle) {
        const titles = await proposalIndex(bookId, chapterId, head.revision)
        if (!current() || head.revision !== chapterRef.current?.revision) return
        if (titles.some(row => row.bookId !== bookId || row.chapterId !== chapterId || row.revision !== head.revision ||
            !Number.isSafeInteger(row.size) || row.size < 0 || !/^[0-9a-f]{64}$/.test(row.tag))) throw Error(t('draftReadFailed'))
        if (probe || titles.some(row => row.size >= threshold)) descriptors = titles
      }
      const empty = descriptors !== undefined || (probe && !complete && (hasDrafts ? !await hasDrafts(bookId, chapterId)
        : (await listDrafts(bookId, chapterId)).length === 0))
      if (!current()) return
      const snapshot = draftReviews && !empty ? await draftReviews.read(bookId, chapterId) : null
      const rows = (empty ? [] : snapshot?.drafts ?? await listDrafts(bookId, chapterId))
        .filter(row => row.bookId === bookId && row.chapterId === chapterId)
      if (!current()) return
      if (target && !rows.some(row => row.id === target.id)) throw new Error(t('draftReadFailed'))
      if (complete && complete !== true) {
        const chosen = rows.find(row => row.id === complete.id)
        if (!chosen || !snapshot || snapshot.chapter.revision !== complete.revision ||
            chosen.baseRevision !== complete.baseRevision || chosen.status !== complete.status ||
            chosen.createdAt !== complete.createdAt || chosen.content.length !== complete.size ||
            !await matchesPreview(chosen.content, complete.tag)) throw Error(t('draftReadFailed'))
        if (!current() || chapterRef.current?.revision !== complete.revision) return
      }
      setPreviews(descriptors ?? [])
      setProjection(snapshot)
      setDrafts(rows)
      setChapterParts(previous => {
        const next = { ...previous }
        delete next.drafts
        return next
      })
      return rows
    } catch {
      if (current()) setChapterParts(previous => ({ ...previous, drafts: 'failed' }))
      return undefined
    }
  }, [draftReviews, hasDrafts, listDrafts, proposalIndex, proposalPages, readProposalPage, t, threshold])

  const openProposal = (row: ProposalPreview) => {
    if (previews.includes(row) && row.revision === chapterRef.current?.revision && !busy) {
      void readCandidates(row.bookId, row.chapterId, undefined, row)
    }
  }

  useEffect(() => {
    if (!draftReviews || !selectedBookId || !selectedChapterId) return
    return draftReviews.watch(selectedBookId, selectedChapterId, () => {
      void readCandidates(selectedBookId, selectedChapterId)
    })
  }, [draftReviews, selectedBookId, selectedChapterId, readCandidates])

  const loadChapterParts = async (doc: Chapter, token: number, target?: DraftTarget): Promise<void> => {
    const { bookId, id } = doc
    const current = (): boolean => token === selectionToken.current && bookRef.current === bookId
      && chapterRef.current?.id === id
    const matches = (row: { bookId: string; chapterId: string }): boolean =>
      row.bookId === bookId && row.chapterId === id
    const load = async (part: keyof typeof chapterParts, read: () => Promise<void>): Promise<void> => {
      try {
        await read()
        if (current()) setChapterParts(previous => {
          const next = { ...previous }
          delete next[part]
          return next
        })
      } catch {
        if (current()) setChapterParts(previous => ({ ...previous, [part]: 'failed' }))
      }
    }
    const lazy = doc.content.length >= threshold
    setChapterParts(lazy ? { draftTasks: 'loading' } : { revisions: 'loading', draftTasks: 'loading' })
    await Promise.all([
      readCandidates(bookId, id, target),
      !lazy && load('revisions', async () => {
        const version = chapterRef.current?.revision
        const rows = await listRevisions(bookId, id)
        if (current() && chapterRef.current?.revision === version) setRevisions(rows.filter(matches))
      }),
      load('draftTasks', async () => {
        const rows = await listWritingTasks(bookId, id, 20)
        if (current()) setWritingTasks(rows.filter(matches))
      }),
    ])
  }

  const showChapter = async (loaded: Chapter, token: number, target?: DraftTarget): Promise<void> => {
    const { bookId, id } = loaded
    if (token !== selectionToken.current || !(await flushCurrent()) || token !== selectionToken.current) return
    if (bookRef.current !== bookId) throw new Error(t('chapterTargetChanged'))
    // Reattach the guarded document before waiting. A plain file read can be
    // older than a still-running command or newer than an unfinished journal.
    const original = revisionsInProgress.baseline(libraryRoot, bookId, id)
    const active = chapterRef.current
    const fresher = active?.bookId === bookId && active.id === id && active.revision > loaded.revision
    const next = original ?? (fresher ? active : loaded)
    installChapter(next)
    if (original) {
      const edit = editSequence.current
      try {
        const checked = await checkChapter(bookId, id)
        if (token !== selectionToken.current) return
        if (!checked.complete()) throw new Error(t('saveUnconfirmed'))
        const head = checked.result
        const staleRead = loaded.revision !== head.revision || loaded.content !== head.content
        if (editSequence.current !== edit || (staleRead && head.revision !== original.revision)) {
          reviewChange(head)
        } else {
          updateChapter(head)
          updateContent(head.content)
        }
      } catch {
        if (token !== selectionToken.current) return
        // An unedited chapter may still be left. Its command stays registered.
        setError(t('saveUnconfirmed'))
      }
    }
    setReview(target ?? null)
    await loadChapterParts(next, token, target)
  }

  const onGenerateDraft = (stage: 'draft' | 'revise', instruction: string, modelSelection?: ModelSelection): void => {
    if (selectedBookId === null || selectedChapterId === null || chapter === null) return
    const token = selectionToken.current
    void run(`generate-${stage}`, async () => {
      if (!(await flushCurrent()) || token !== selectionToken.current) return
      await generateDraft(selectedBookId, selectedChapterId, stage, instruction, modelSelection)
      if (token !== selectionToken.current) return
      const [, tasks] = await Promise.all([
        readCandidates(selectedBookId, selectedChapterId), listWritingTasks(selectedBookId, selectedChapterId, 20),
      ])
      if (token !== selectionToken.current) return
      setWritingTasks(tasks.filter(row => row.bookId === selectedBookId && row.chapterId === selectedChapterId))
    })
  }

  // Every confirmation belongs to the exact chapter object and edit sequence.
  // After dispatch we may still own the chapter but no longer own its text.
  const capture = (original: Chapter) => {
    const token = selectionToken.current
    const edit = editSequence.current
    const current = (): boolean => token === selectionToken.current && bookRef.current === original.bookId
      && chapterRef.current?.bookId === original.bookId && chapterRef.current.id === original.id
    const edited = (): boolean => editSequence.current !== edit
    const unchanged = (): boolean => current() && !edited() && chapterRef.current === original
    const publish = (next: Chapter): boolean => {
      if (!current()) return false
      if (!unchanged()) {
        reviewChange(next)
        return false
      }
      updateChapter(next)
      updateContent(next.content)
      return true
    }
    return { current, unchanged, edited, publish }
  }

  const committing = useRef(false)
  const commitPassage = async (base: Chapter, text: string): Promise<Chapter | null> => {
    if (chapter !== base || busy || committing.current || deciding.current || saveReview || hasRevision
      || contentRef.current !== base.content || text === base.content || !text.trim()) return null
    const { current, unchanged, publish } = capture(base)
    if (!unchanged()) return null
    committing.current = true
    let committed: Chapter | null = null
    try {
      await run('passage', async () => {
        if (!(await flushCurrent()) || !unchanged()) return
        const { bookId, id, revision } = base
        const head = await readChapter(bookId, id, 'settle')
        if (!unchanged()) return
        if (head.id !== id || head.bookId !== bookId) throw new Error(t('chapterTargetChanged'))
        if (head.revision !== revision || head.content !== base.content) {
          reviewChange(head)
          throw new Error(t('chapterTargetChanged'))
        }
        try {
          const { result, complete } = await writeRevision(base, () => saveText(bookId, id, text, revision))
          if (!current()) return
          if (result.bookId !== bookId || result.id !== id || result.revision !== revision + 1 || result.content !== text) {
            throw new Error(t('saveUnconfirmed'))
          }
          if (complete() && publish(result)) committed = result
        } catch (error) {
          if (!current()) return
          reviewChange(null)
          const checked = await checkChapter(bookId, id)
          if (current() && checked.complete()) reviewChange(checked.result)
          throw error
        }
        if (committed) await refreshAfterSave(bookId, id)
      })
      return committed
    } finally {
      committing.current = false
    }
  }

  const decideDraft = (draft: Draft, action: 'apply' | 'discard'): void => {
    const bookId = selectedBookId
    const chapterId = selectedChapterId
    if (bookId === null || chapterId === null || chapter === null || busy !== null || deciding.current || saveReview
      || unverified.has(draft.id) || !drafts.includes(draft) || !reviewEligibility(chapter, draft)[action]) return
    const { current, unchanged, edited, publish } = capture(chapter)
    const reviewed = reviewRequest.current
    const matches = (row: Draft): boolean => matchesReview(row, draft)
    if (!unchanged() || chapterParts.drafts) return
    deciding.current = draft
    void run(action, async () => {
      if (!(await flushCurrent()) || !current()) return
      if (reviewed !== reviewRequest.current) return
      if (!unchanged() || contentRef.current !== chapter.content) {
        setError(t('draftSaveFirst'))
        return
      }
      try {
        if (action === 'apply') {
          const { result, complete } = await writeRevision(chapter, () =>
            applyDraft(bookId, draft.id, chapterId, draft.baseRevision, draft.content))
          if (!current()) return
          if (!matches(result.draft) || result.draft.status !== 'applied' || result.chapter.bookId !== bookId
            || result.chapter.id !== chapterId || result.chapter.content !== draft.content
            || result.chapter.revision !== chapter.revision + 1 || result.draft.appliedRevision !== result.chapter.revision) {
            throw new Error(t('draftUncertain'))
          }
          if (!complete()) return
          setDrafts(rows => rows.map(row => matches(row) ? result.draft : row))
          if (!publish(result.chapter)) return
        } else {
          const discarded = await discardDraft(bookId, draft.id, chapterId, draft.baseRevision, draft.content)
          if (!current()) return
          if (!matches(discarded) || discarded.status !== 'discarded') throw new Error(t('draftUncertain'))
          setDrafts(rows => rows.map(row => matches(row) ? discarded : row))
        }
      } catch (failure: unknown) {
        if (!current()) return
        setUnverified(ids => new Set(ids).add(draft.id))
        if (failure instanceof RemoteCallError && failure.code === 'novel/rejected') throw failure
        const conflict = failure instanceof RemoteCallError && failure.code === 'novel/conflict'
        let headVerified = false
        try {
          const checked = await checkChapter(bookId, chapterId)
          if (!current() || !checked.complete()) return
          const latest = checked.result
          headVerified = true
          const published = publish(latest)
          const records = await readCandidates(bookId, chapterId, undefined, true)
          if (!current()) return
          if (!published) {
            setError(t('chapterTargetChanged'))
            return
          }
          const stored = records?.find(matches)
          if (!stored) throw new Error(t('draftReadFailed'))
          if (!conflict && stored.status === 'proposed') {
            setError(t('draftUncertain'))
            return
          }
          await refreshAfterSave(bookId, chapterId, true)
          if (!current()) return
          setUnverified(ids => new Set([...ids].filter(id => id !== draft.id)))
          setError(conflict ? t('draftConflictRefreshed') : null)
        } catch {
          if (current()) {
            if (!headVerified && action === 'apply' && edited()) {
              reviewChange(null)
              setError(null)
            } else {
              setError(t(conflict ? 'draftConflictRefreshFailed' : 'draftUncertain'))
            }
          }
        }
        return
      }
      if (current() && action === 'apply') await refreshAfterSave(bookId, chapterId)
    }).finally(() => {
      if (deciding.current === draft) deciding.current = null
    })
  }

  const runHistory = (
    label: 'undo' | 'redo' | 'restore',
    target: number | undefined,
    confirmation: string,
    send: (book: string, id: string, revision: number) => Promise<{ chapter: Chapter }>,
    suffix = '',
  ): void => {
    if (!chapter || target === undefined || busy !== null || hasRevision) return
    const { current, unchanged, publish } = capture(chapter)
    if (!unchanged()) return
    if (saveReview || contentRef.current !== chapter.content) {
      setError(t('undoAgentUnsaved'))
      return
    }
    if (!window.confirm(confirmation + ' ' + t('draftRevision', { revision: target }) + suffix) || !unchanged()) return
    void run(label, async () => {
      const { result, complete } = await writeRevision(chapter, () => send(chapter.bookId, chapter.id, chapter.revision))
      if (!current()) return
      const next = result.chapter
      if (next.bookId !== chapter.bookId || next.id !== chapter.id) throw new Error(t('chapterTargetChanged'))
      if (complete() && publish(next)) await refreshAfterSave(next.bookId, next.id)
    })
  }

  const onUndoAgent = (count: number): void => {
    if (count === 1) {
      const stepBack = undo?.canUndo && (undo.source === 'undo' || undo.source === 'redo')
      runHistory('undo', undo?.targetRevision, t(stepBack ? 'undoStepConfirm' : 'undoAgentConfirm'), undoAgentChange)
    } else {
      runHistory('undo', undo?.batchTargetRevision, t('undoBatchConfirm'),
        (book, id, revision) => undoAgentChanges(book, id, revision, count), ' (' + String(count) + ')')
    }
  }

  const onUndoAuthor = (): void => {
    runHistory('undo', undo?.authorTargetRevision, t('undoAuthorConfirm'), undoAuthorChange)
  }

  const onRedoAgent = (): void => {
    if (redo?.canRedo) runHistory('redo', redo.targetRevision, t('redoAgentConfirm'), redoAgentChanges)
  }

  const onRestoreRevision = (item: RevisionRecord): void => {
    if (!chapter || item.bookId !== chapter.bookId || item.chapterId !== chapter.id || item.revision >= chapter.revision) return
    runHistory('restore', item.revision, t('restoreRevisionConfirm'),
      (book, id, revision) => restoreRevision(book, id, item.revision, revision))
  }

  const onSave = (): void => {
    const token = selectionToken.current
    if (hasRevision && !saveReview) reviewChange(null)
    void persistCurrent().catch((failure: unknown) => {
      if (token === selectionToken.current) setError(failure instanceof Error ? failure.message : String(failure))
    })
  }

  return {
    selectedBookId, switchBook, chapter, selectedChapterId, content, busy, error, setError, run,
    bookRef, chapterRef, selectionToken, chapterParts, drafts, previews, openProposal, revisions, writingTasks,
    review, setReview, projection, unverified, onGenerateDraft, decideDraft,
    updateChapter, updateContent, select, installChapter, showChapter, loadChapterParts, refreshAfterSave,
    saveReview, acceptReview, hasRevision, saveState, lastSavedAt, flushCurrent, drainCurrent,
    onEdit, onSave, commitPassage, undo, redo, onUndoAgent, onUndoAuthor, onRedoAgent, onRestoreRevision,
  }
}
