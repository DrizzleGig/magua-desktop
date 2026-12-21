/** Ordered chapter persistence, autosave, and unload protection for the writing workbench. */
import { useCallback, useEffect, useRef, useState } from 'react'
import type { Chapter } from '@magua/novel-core/types'
import { autosaveEnabled } from '../preferences.ts'
import { RemoteCallError } from '../remote-error.ts'

interface RevisionOperation {
  readonly original: Chapter
  awaitingReceipt: boolean
}

/** A reply can retire only the command that requested it. */
export interface RevisionResult<T> {
  readonly result: T
  /** Consume only this operation, and only when its result can actually be shown. */
  complete(): boolean
}

/**
 * One workspace owns the unresolved revision commands across editor mounts.
 * A chapter can have one outstanding command. Object identity distinguishes
 * successive commands against the same revision, including a rejected retry.
 */
export class RevisionOperations {
  private readonly entries = new Map<string, RevisionOperation>()

  private key(root: string, bookId: string, chapterId: string): string {
    return JSON.stringify([root, bookId, chapterId])
  }

  /**
   * Find the original chapter guarded by a pending revision command.
   * @param root - current library in this workspace.
   * @param bookId - selected book.
   * @param chapterId - selected chapter.
   * @returns the guarded edit baseline, if a command still owns this chapter.
   */
  baseline(root: string, bookId: string, chapterId: string): Chapter | undefined {
    return this.entries.get(this.key(root, bookId, chapterId))?.original
  }

  private consume(key: string, entry: RevisionOperation | undefined): boolean {
    if (this.entries.get(key) !== entry) return false
    if (entry) this.entries.delete(key)
    return true
  }

  /**
   * Register a single command and keep its baseline until the editor verifies the outcome.
   * @param root - current library.
   * @param original - exact pre-command chapter and revision.
   * @param send - single revision command, dispatched after registration.
   * @param unconfirmed - localized reason for blocking a duplicate.
   * @returns the receipt and its one-operation publication guard.
   */
  async dispatch<T>(root: string, original: Chapter, send: () => Promise<T>, unconfirmed: string): Promise<RevisionResult<T>> {
    const key = this.key(root, original.bookId, original.id)
    if (this.entries.has(key)) throw new Error(unconfirmed)
    const entry = { original, awaitingReceipt: true }
    this.entries.set(key, entry)
    const complete = () => this.consume(key, entry)
    try {
      return { result: await send(), complete }
    } catch (failure) {
      // Both domain refusals happen before dispatch to the commit writer.
      if (failure instanceof RemoteCallError && (failure.code === 'novel/rejected' || failure.code === 'novel/conflict')) {
        complete()
      }
      throw failure
    } finally {
      entry.awaitingReceipt = false
    }
  }

  /**
   * A check started before delivery cannot establish non-execution from the old head.
   * @param root - current library.
   * @param bookId - book to check.
   * @param chapterId - original chapter.
   * @param settle - ordered Host read that also finishes the book journal.
   * @param unconfirmed - localized reason for retaining the original baseline.
   * @returns a verified head. Only its consumer can retire the operation.
   */
  async check(root: string, bookId: string, chapterId: string, settle: () => Promise<Chapter>, unconfirmed: string): Promise<RevisionResult<Chapter>> {
    const key = this.key(root, bookId, chapterId)
    const entry = this.entries.get(key)
    const inFlight = entry?.awaitingReceipt
    const result = await settle()
    const base = entry?.original
    if (this.entries.get(key) !== entry || result.bookId !== bookId || result.id !== chapterId
      || typeof result.content !== 'string' || !Number.isSafeInteger(result.revision) || result.revision < 1
      || (base && (result.revision < base.revision
        || (result.revision === base.revision && (inFlight || result.content !== base.content))))) {
      throw new Error(unconfirmed)
    }
    return { result, complete: () => this.consume(key, entry) }
  }
}

/** Save lifecycle exposed to the workbench view. */
export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error'

/** Render-time document snapshot used for dirty checks and the autosave timer. */
export interface WritingSnapshot {
  readonly bookId: string | null
  readonly chapter: Chapter | null
  readonly content: string
}

/** Editor identity, baseline and text at a synchronous capture point. */
export interface CurrentWritingDocument {
  readonly bookId: string | null
  readonly chapter: Chapter | null
  readonly content: string
}

/** The editor retains both versions until the author decides which one to keep. */
export interface SaveReview {
  readonly original: Chapter
  readonly sent?: string
  readonly latest: Chapter | null
}

/** Collaborators the persistence hook needs from the workbench facade. */
export interface UseWritingPersistenceOptions {
  readonly snapshot: WritingSnapshot
  readonly receiptError?: string
  /** Confirm the journal and writer queue before interpreting the returned version. */
  settleChapter(bookId: string, chapterId: string): Promise<Chapter>
  /** Read current refs before scheduling, dispatching and publishing a save. */
  readCurrent(): CurrentWritingDocument
  writeChapter(bookId: string, chapterId: string, content: string, baseRevision: number): Promise<Chapter>
  /** Install the saved chapter as the new editor baseline. */
  commitSaved(chapter: Chapter): void
  /** Refresh chapter/book/revision/undo views after a successful save. */
  refreshAfterSave(bookId: string, chapterId: string): Promise<void>
  readonly busy: string | null
  reportError(message: string): void
  clearError(): void
}

/** Result of flushing for a workspace switch: save success plus the saved revision. */
export interface WritingDrainResult {
  readonly ok: boolean
  readonly revision: number
}

/** Save lifecycle returned to the workbench. */
export interface WritingPersistence {
  readonly saveState: SaveState
  readonly lastSavedAt: Date | null
  readonly autosaveFailed: boolean
  readonly review: SaveReview | null
  /** Pause writes until the author compares both texts. */
  reviewChange(latest: Chapter | null): void
  /** Accept the displayed baseline only on an explicit author choice. */
  acceptReview(review: SaveReview): boolean
  persistCurrent(): Promise<void>
  /** A resolved comparison requires an author choice before navigation starts. */
  canNavigate(): boolean
  flushCurrent(): Promise<boolean>
  /** Flush and report the Host revision the final content was saved at. */
  drain(): Promise<WritingDrainResult>
  /** Reset the visible save lifecycle when the selected chapter changes. */
  reset(): void
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Own the ordered save queue, autosave timer, and unload guard.
 * The editor's current text stays with the facade so canon invalidation and
 * selection changes keep their existing ownership.
 * @param options - document snapshot, Remote callbacks, and facade error reporting.
 * @returns save state and the ordered persist/flush operations.
 */
export function useWritingPersistence(options: UseWritingPersistenceOptions): WritingPersistence {
  const {
    snapshot, readCurrent, settleChapter, writeChapter, commitSaved, refreshAfterSave, busy, reportError, clearError,
  } = options
  const [saveState, setSaveState] = useState<SaveState>('idle')
  const [lastSavedAt, setLastSavedAt] = useState<Date | null>(null)
  const [autosaveFailed, setAutosaveFailed] = useState(false)
  const saveQueue = useRef<Promise<void> | null>(null)
  const generation = useRef(0)
  const mounted = useRef(true)

  const pending = useRef<SaveReview | null>(null)
  const [review, setReview] = useState<SaveReview | null>(null)
  const setPending = useCallback((value: SaveReview | null): void => {
    pending.current = value
    if (mounted.current) setReview(value)
  }, [])

  const reviewChange = useCallback((latest: Chapter | null): void => {
    const { chapter } = readCurrent()
    if (!chapter) return
    setPending({ original: chapter, latest })
    setSaveState('error')
  }, [readCurrent, setPending])

  const acceptReview = useCallback((choice: SaveReview): boolean => {
    const { chapter } = readCurrent()
    if (pending.current !== choice || !chapter || !choice.latest || chapter.id !== choice.original.id
      || chapter.bookId !== choice.original.bookId || chapter.revision !== choice.original.revision) return false
    setPending(null)
    commitSaved(choice.latest)
    setSaveState('idle')
    setLastSavedAt(null)
    setAutosaveFailed(false)
    clearError()
    return true
  }, [clearError, commitSaved, readCurrent, setPending])

  const persistCurrent = useCallback(async (): Promise<void> => {
    const { bookId, chapter, content: text } = readCurrent()
    if (bookId === null || chapter === null) return
    const epoch = generation.current
    const owns = (doc: CurrentWritingDocument): boolean => epoch === generation.current
      && doc.bookId === bookId && doc.chapter?.id === chapter.id && doc.chapter.bookId === bookId
    const task = async (): Promise<void> => {
      const reconcile = async (check: SaveReview): Promise<Chapter | null> => {
        const head = await settleChapter(bookId, chapter.id)
        if (!owns(readCurrent()) || pending.current !== check) throw new Error(options.receiptError)
        if (head.bookId !== bookId || head.id !== chapter.id || head.revision < check.original.revision) {
          throw new Error(options.receiptError)
        }
        if (head.revision === check.original.revision && head.content === check.original.content) {
          setPending(null)
          return null
        }
        if (head.revision === check.original.revision + 1 && head.content === check.sent) {
          setPending(null)
          return head
        }
        setPending({ ...check, latest: head })
        throw new Error(options.receiptError)
      }
      if (!owns(readCurrent())) return
      if (pending.current) {
        if (pending.current.latest) throw new Error(options.receiptError)
        const recovered = await reconcile(pending.current)
        if (!owns(readCurrent())) return
        if (recovered) commitSaved(recovered)
        if (readCurrent().chapter?.content === text) {
          if (mounted.current) {
            clearError()
            setAutosaveFailed(false)
            setSaveState(readCurrent().content === text ? 'saved' : 'dirty')
            await refreshAfterSave(bookId, chapter.id)
          }
          return
        }
      }
      const current = readCurrent()
      if (!owns(current) || current.chapter === null || pending.current) return
      // Only the revision advances in the queue. Never take a later edit as this request's text.
      if (text === current.chapter.content) return
      if (mounted.current) {
        setSaveState('saving')
        clearError()
      }
      let saved: Chapter
      try {
        saved = await writeChapter(bookId, chapter.id, text, current.chapter.revision)
        if (saved.bookId !== bookId || saved.id !== chapter.id || saved.content !== text) {
          throw new Error(options.receiptError)
        }
      } catch (failure: unknown) {
        if (!owns(readCurrent()) || pending.current) throw failure
        const check = { original: current.chapter, sent: text, latest: null }
        setPending(check)
        const recovered = await reconcile(check)
        if (!recovered) throw failure
        saved = recovered
      }
      const latest = readCurrent()
      if (!owns(latest) || pending.current) return
      commitSaved(saved)
      if (!mounted.current) return
      setSaveState(latest.content === text ? 'saved' : 'dirty')
      if (latest.content === text) {
        setLastSavedAt(new Date())
        setAutosaveFailed(false)
      }
      await refreshAfterSave(bookId, chapter.id)
    }
    const queued = (saveQueue.current ?? Promise.resolve()).then(task)
    saveQueue.current = queued
    try {
      await queued
    } catch (failure: unknown) {
      if (mounted.current && owns(readCurrent())) setSaveState('error')
      throw failure
    } finally {
      if (saveQueue.current === queued) saveQueue.current = null
    }
  }, [readCurrent, settleChapter, setPending, writeChapter, commitSaved, refreshAfterSave, clearError, options.receiptError])

  const canNavigate = useCallback((): boolean => !pending.current?.latest, [])

  const flushCurrent = useCallback(async (): Promise<boolean> => {
    const epoch = generation.current
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const current = readCurrent()
      if (current.chapter === null) return true
      if (current.chapter.bookId !== current.bookId) return false
      if (!canNavigate()) return false
      if (!pending.current && saveQueue.current === null && current.content === current.chapter.content) return true
      try {
        await persistCurrent()
      } catch (failure: unknown) {
        if (epoch === generation.current && mounted.current) {
          setSaveState('error')
          reportError(messageOf(failure))
        }
        return false
      }
      if (epoch !== generation.current || !mounted.current) return false
    }
    const latest = readCurrent()
    if (pending.current || saveQueue.current !== null || latest.content !== latest.chapter?.content) {
      setSaveState('dirty')
      return false
    }
    return true
  }, [canNavigate, readCurrent, persistCurrent, reportError])

  const drain = useCallback(async (): Promise<WritingDrainResult> => {
    const ok = await flushCurrent()
    const current = readCurrent()
    return { ok, revision: current.chapter?.revision ?? 0 }
  }, [flushCurrent, readCurrent])

  useEffect(() => {
    const { bookId, chapter, content } = snapshot
    if (bookId === null || chapter === null) return
    if (review) {
      setSaveState('error')
      return
    }
    if (content === chapter.content) {
      setSaveState(previous => previous === 'saving' || previous === 'saved' ? previous : 'idle')
      return
    }
    if (!autosaveEnabled()) {
      setSaveState('dirty')
      return
    }
    if (autosaveFailed || busy !== null) {
      if (autosaveFailed) setSaveState('error')
      return
    }
    setSaveState('dirty')
    const epoch = generation.current
    const timer = setTimeout(() => {
      const live = readCurrent()
      if (pending.current || epoch !== generation.current || live.chapter !== chapter || live.content !== content) return
      void persistCurrent().catch((failure: unknown) => {
        if (epoch !== generation.current || !mounted.current) return
        setSaveState('error')
        setAutosaveFailed(true)
        reportError(messageOf(failure))
      })
    }, 1800)
    return () => { clearTimeout(timer) }
  }, [snapshot.bookId, snapshot.chapter, snapshot.content, busy, review, autosaveFailed, persistCurrent, reportError, readCurrent])

  const onExit = useRef(persistCurrent)
  useEffect(() => { onExit.current = persistCurrent }, [persistCurrent])

  useEffect(() => {
    mounted.current = true
    const warn = (event: BeforeUnloadEvent): void => {
      const current = readCurrent()
      if (!pending.current && saveQueue.current === null && (current.chapter === null || current.content === current.chapter.content)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => {
      mounted.current = false
      window.removeEventListener('beforeunload', warn)
      const current = readCurrent()
      if (!pending.current && current.chapter !== null && (saveQueue.current !== null || current.content !== current.chapter.content)) {
        void onExit.current().catch(() => undefined)
      }
    }
  }, [readCurrent])

  const reset = useCallback((): void => {
    generation.current += 1
    setPending(null)
    setSaveState('idle')
    setLastSavedAt(null)
    setAutosaveFailed(false)
  }, [setPending])

  return { review, reviewChange, acceptReview, canNavigate, saveState, lastSavedAt, autosaveFailed, persistCurrent, flushCurrent, drain, reset }
}
