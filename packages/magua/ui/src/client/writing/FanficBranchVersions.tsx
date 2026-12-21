/** Fan-fiction branch text workbench: independent chapter copies, saving, and revision restore. */
import { useEffect, useRef, useState } from 'react'
import type { Chapter } from '@magua/novel-core/types'
import type {
  CreateFanficBranchInput, FanficBranch, FanficBranchFile, FanficBranchRevision,
} from '@magua/api-novel/types'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'
import {
  browserFanficBranchDraftStorage,
  clearFanficBranchDraft,
  loadFanficBranchDraft,
  saveFanficBranchDraft,
} from './fanficBranchDrafts.ts'
import { changedRightLineIndexes, removedLeftLineIndexes } from './lineDiff.ts'

/** Remote callbacks and context needed by the branch text workbench. */
export interface FanficBranchVersionsProps {
  readonly t: (key: keyof typeof zh) => string
  readonly bookId: string | null
  listBranches(bookId: string): Promise<FanficBranch[]>
  readBranch(bookId: string, branchId: string): Promise<FanficBranchFile>
  createBranch(
    bookId: string,
    name: string,
    options?: Pick<CreateFanficBranchInput, 'parentBranchId' | 'forkAnchor'>,
  ): Promise<FanficBranch>
  renameBranch(bookId: string, branchId: string, name: string): Promise<FanficBranch>
  deleteBranch(bookId: string, branchId: string): Promise<boolean>
  writeChapter(
    bookId: string,
    branchId: string,
    chapterId: string,
    content: string,
    baseRevision: number,
  ): Promise<Chapter>
  listRevisions(bookId: string, branchId: string, chapterId: string): Promise<FanficBranchRevision[]>
  restoreRevision(
    bookId: string,
    branchId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<Chapter>
  readMainChapter(bookId: string, chapterId: string): Promise<Chapter>
  /** Called whenever this workbench's branch metadata list changes. */
  onBranchesChanged?(branches: FanficBranch[]): void
  /** Called after a branch chapter save or revision restore succeeded. */
  onChapterChanged?(branchId: string, chapterId: string): void
}

const SOURCE_KEY = {
  fork: 'fanfic.branchTextSourceFork',
  author: 'fanfic.branchTextSourceAuthor',
  restore: 'fanfic.branchTextSourceRestore',
} as const

function messageOf(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}

/**
 * Render the branch text workbench for one selected book.
 * @param props - translation, book id, and Remote callbacks.
 * @returns the branch text section.
 */
export function FanficBranchVersions(props: FanficBranchVersionsProps) {
  const {
    t, bookId, listBranches, readBranch, createBranch, renameBranch, deleteBranch,
    writeChapter, listRevisions, restoreRevision,
    readMainChapter, onBranchesChanged, onChapterChanged,
  } = props
  const [branches, setBranches] = useState<FanficBranch[]>([])
  const [branchId, setBranchId] = useState('')
  const [file, setFile] = useState<FanficBranchFile | null>(null)
  const [chapterId, setChapterId] = useState('')
  const [draft, setDraft] = useState('')
  const [revisions, setRevisions] = useState<FanficBranchRevision[]>([])
  const [newName, setNewName] = useState('')
  const [forkFrom, setForkFrom] = useState('')
  const [anchorOffset, setAnchorOffset] = useState('')
  const [renameName, setRenameName] = useState('')
  const [renaming, setRenaming] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [deleting, setDeleting] = useState(false)
  const [branchesReady, setBranchesReady] = useState(false)
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [creating, setCreating] = useState(false)
  const [restoring, setRestoring] = useState<number | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [draftSaveFailed, setDraftSaveFailed] = useState(false)
  const [notice, setNotice] = useState<string | null>(null)
  const [mainContent, setMainContent] = useState<string | null>(null)
  const [pendingAnchor, setPendingAnchor] = useState<{ chapterId: string; offset: number } | null>(null)
  const textareaRef = useRef<HTMLTextAreaElement | null>(null)

  useEffect(() => {
    if (!branchesReady) return
    onBranchesChanged?.(branches)
  }, [branches, branchesReady, onBranchesChanged])

  useEffect(() => {
    setRenameName(branches.find(branch => branch.id === branchId)?.name ?? '')
    setConfirmDelete(false)
    // Sync the rename field and reset the two-step delete when the selected branch changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branchId])

  useEffect(() => {
    let active = true
    setBranchesReady(false)
    setBranches([])
    setBranchId('')
    setFile(null)
    setChapterId('')
    setDraft('')
    setRevisions([])
    setNewName('')
    setForkFrom('')
    setAnchorOffset('')
    setPendingAnchor(null)
    setError(null)
    setDraftSaveFailed(false)
    setNotice(null)
    if (bookId === null) return
    setLoading(true)
    void listBranches(bookId).then(
      (items) => {
        if (!active) return
        setBranches(items)
        setBranchId(items[0]?.id ?? '')
        setBranchesReady(true)
      },
      (failure: unknown) => {
        if (active) setError(`${t('fanfic.branchTextLoadFailed')}${messageOf(failure)}`)
      },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [bookId, listBranches])

  useEffect(() => {
    setFile(null)
    setChapterId('')
    setDraft('')
    setRevisions([])
    setNotice(null)
    setError(null)
    setDraftSaveFailed(false)
    setPendingAnchor(null)
    if (bookId === null || branchId === '') return
    let active = true
    setLoading(true)
    void readBranch(bookId, branchId).then(
      (next) => {
        if (!active) return
        setFile(next)
        const anchor = next.branch.forkAnchor
        if (anchor !== null && next.chapters.some(item => item.id === anchor.chapterId)) {
          setChapterId(anchor.chapterId)
          setPendingAnchor({ chapterId: anchor.chapterId, offset: anchor.offset })
        } else {
          setChapterId(next.chapters[0]?.id ?? '')
        }
      },
      (failure: unknown) => {
        if (active) setError(`${t('fanfic.branchTextLoadFailed')}${messageOf(failure)}`)
      },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [bookId, branchId, readBranch])

  const chapter = file?.chapters.find(item => item.id === chapterId)
  const draftLines = draft.split('\n')
  const mainLines = mainContent === null ? [] : mainContent.split('\n')
  const changedBranchLines = mainContent === null
    ? new Set<number>()
    : new Set(changedRightLineIndexes(mainContent, draft))
  const changedMainLines = mainContent === null
    ? new Set<number>()
    : new Set(removedLeftLineIndexes(mainContent, draft))

  useEffect(() => {
    setMainContent(null)
    if (bookId === null || chapterId === '') return
    let active = true
    void readMainChapter(bookId, chapterId).then(
      (main) => { if (active) setMainContent(main.content) },
      () => { if (active) setMainContent(null) },
    )
    return () => { active = false }
  }, [bookId, chapterId, file, readMainChapter])

  useEffect(() => {
    const storedDraft = bookId === null || branchId === '' || chapterId === ''
      ? null
      : loadFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId)
    setDraft(storedDraft ?? chapter?.content ?? '')
    setDraftSaveFailed(false)
    if (bookId === null || branchId === '' || chapterId === '') {
      setRevisions([])
      return
    }
    let active = true
    void listRevisions(bookId, branchId, chapterId).then(
      (items) => { if (active) setRevisions(items) },
      () => { if (active) setRevisions([]) },
    )
    return () => { active = false }
  }, [bookId, branchId, chapterId, file, listRevisions])

  useEffect(() => {
    if (pendingAnchor === null || pendingAnchor.chapterId !== chapterId || chapter === undefined) return
    const stored = bookId === null
      ? null
      : loadFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId)
    if (draft !== (stored ?? chapter.content)) return
    const textarea = textareaRef.current
    if (textarea === null) return
    const offset = Math.min(Math.max(pendingAnchor.offset, 0), textarea.value.length)
    setPendingAnchor(null)
    textarea.focus()
    textarea.setSelectionRange(offset, offset)
  }, [pendingAnchor, chapterId, chapter, draft, bookId, branchId])

  const dirty = chapter !== undefined && draft !== chapter.content

  const changeDraft = (value: string): void => {
    setDraft(value)
    if (bookId === null || branchId === '' || chapterId === '') return
    const saved = saveFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId, value)
    setDraftSaveFailed(!saved)
  }

  const canDiscardUnpersisted = (): boolean => (
    !dirty || !draftSaveFailed || typeof window === 'undefined'
    || window.confirm(t('fanfic.branchTextDiscardConfirm'))
  )

  const reload = async (preferredChapterId: string): Promise<void> => {
    if (bookId === null || branchId === '') return
    const next = await readBranch(bookId, branchId)
    setFile(next)
    setBranches(items => items.map(item => item.id === branchId ? next.branch : item))
    if (next.chapters.some(item => item.id === preferredChapterId)) setChapterId(preferredChapterId)
  }

  const onCreate = async (): Promise<void> => {
    const name = newName.trim()
    if (bookId === null || creating || name === '') return
    const options: Pick<CreateFanficBranchInput, 'parentBranchId' | 'forkAnchor'> = {}
    if (forkFrom !== '') options.parentBranchId = forkFrom
    if (anchorOffset.trim() !== '') {
      const offset = Number(anchorOffset)
      if (chapter === undefined || !Number.isInteger(offset) || offset < 0) {
        setError(t('fanfic.branchTextAnchorInvalid'))
        return
      }
      options.forkAnchor = { chapterId: chapter.id, offset }
    }
    const hasOptions = Object.keys(options).length > 0
    setCreating(true)
    setError(null)
    setNotice(null)
    try {
      const created = hasOptions ? await createBranch(bookId, name, options) : await createBranch(bookId, name)
      setBranches(items => [...items, created])
      setBranchId(created.id)
      setNewName('')
      setForkFrom('')
      setAnchorOffset('')
    } catch (failure: unknown) {
      setError(`${t('fanfic.branchTextActionFailed')}${messageOf(failure)}`)
    } finally {
      setCreating(false)
    }
  }

  const onSave = async (): Promise<void> => {
    if (bookId === null || file === null || chapter === undefined || saving) return
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      await writeChapter(bookId, branchId, chapterId, draft, chapter.revision)
      clearFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId)
      setDraftSaveFailed(false)
      await reload(chapterId)
      setNotice(t('fanfic.branchTextSaved'))
      onChapterChanged?.(branchId, chapterId)
    } catch (failure: unknown) {
      setError(`${t('fanfic.branchTextActionFailed')}${messageOf(failure)}`)
    } finally {
      setSaving(false)
    }
  }

  const onRestore = async (revision: number): Promise<void> => {
    if (bookId === null || file === null || chapter === undefined || restoring !== null) return
    if (dirty && typeof window !== 'undefined'
      && !window.confirm(t('fanfic.branchTextDiscardConfirm'))) return
    setRestoring(revision)
    setError(null)
    setNotice(null)
    try {
      await restoreRevision(bookId, branchId, chapterId, revision, chapter.revision)
      clearFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId)
      setDraftSaveFailed(false)
      await reload(chapterId)
      setNotice(t('fanfic.branchTextRestored'))
      onChapterChanged?.(branchId, chapterId)
    } catch (failure: unknown) {
      setError(`${t('fanfic.branchTextActionFailed')}${messageOf(failure)}`)
    } finally {
      setRestoring(null)
    }
  }

  const onRename = async (): Promise<void> => {
    if (bookId === null || branchId === '' || renaming) return
    const name = renameName.trim()
    const branch = branches.find(item => item.id === branchId)
    if (branch === undefined || name === '' || name === branch.name) return
    setRenaming(true)
    setError(null)
    setNotice(null)
    try {
      const renamed = await renameBranch(bookId, branchId, name)
      setBranches(items => items.map(item => item.id === branchId ? renamed : item))
      setRenameName(renamed.name)
      setNotice(t('fanfic.branchTextRenamed'))
    } catch (failure: unknown) {
      setError(`${t('fanfic.branchTextActionFailed')}${messageOf(failure)}`)
    } finally {
      setRenaming(false)
    }
  }

  const onDelete = async (): Promise<void> => {
    if (bookId === null || branchId === '' || deleting) return
    if (!confirmDelete) {
      setConfirmDelete(true)
      return
    }
    setDeleting(true)
    setError(null)
    setNotice(null)
    try {
      await deleteBranch(bookId, branchId)
      const remaining = branches.filter(item => item.id !== branchId)
      setBranches(remaining)
      setBranchId(remaining[0]?.id ?? '')
      setConfirmDelete(false)
      setNotice(t('fanfic.branchTextDeleted'))
    } catch (failure: unknown) {
      setError(`${t('fanfic.branchTextActionFailed')}${messageOf(failure)}`)
    } finally {
      setDeleting(false)
    }
  }

  const onDiscard = (): void => {
    if (bookId === null || chapter === undefined || !dirty) return
    clearFanficBranchDraft(browserFanficBranchDraftStorage(), bookId, branchId, chapterId)
    setDraft(chapter.content)
    setDraftSaveFailed(false)
    setError(null)
    setNotice(t('fanfic.branchTextDiscarded'))
  }

  const selectedBranch = branches.find(branch => branch.id === branchId)
  const renameUnchanged = renameName.trim() === (selectedBranch?.name ?? '')

  if (bookId === null) return null

  return (
    <section className={css.fanficBranchText} aria-label={t('fanfic.branchTextTitle')}>
      <span className={css.fieldLabel}>{t('fanfic.branchTextTitle')}</span>
      <p className={css.meta}>{t('fanfic.branchTextHint')}</p>
      {branches.length === 0 && !loading && <p className={css.meta}>{t('fanfic.branchTextEmpty')}</p>}
      {branches.length > 0 && (
        <div className={css.fanficBranchBar}>
          <label className={css.fieldLabel} htmlFor="fanfic-branch-text-select">{t('fanfic.branchTextSelect')}</label>
          <select
            id="fanfic-branch-text-select"
            className={css.fanficBranchSelect}
            value={branchId}
            onChange={(event) => {
              const next = event.target.value
              if (next === branchId) return
              if (!canDiscardUnpersisted()) {
                event.currentTarget.value = branchId
                return
              }
              setBranchId(next)
            }}
          >
            {branches.map(branch => (
              <option key={branch.id} value={branch.id}>
                {`${branch.name} · ${t('fanfic.branchTextDraftRevision')} ${String(branch.draftRevision)}`}
              </option>
            ))}
          </select>
        </div>
      )}
      {branches.length > 0 && (
        <div className={css.fanficBranchCreate}>
          <input
            className={css.fanficBranchInput}
            aria-label={t('fanfic.branchTextRenameLabel')}
            value={renameName}
            disabled={renaming || deleting}
            onChange={(event) => { setRenameName(event.target.value); setError(null) }}
          />
          <button
            type="button"
            className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
            disabled={renaming || deleting || renameName.trim() === '' || renameUnchanged}
            onClick={() => { void onRename() }}
          >
            {renaming ? t('fanfic.branchTextRenaming') : t('fanfic.branchTextRename')}
          </button>
          <button
            type="button"
            className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
            disabled={deleting || renaming}
            onClick={() => { void onDelete() }}
          >
            {deleting
              ? t('fanfic.branchTextDeleting')
              : confirmDelete ? t('fanfic.branchTextDeleteConfirm') : t('fanfic.branchTextDelete')}
          </button>
        </div>
      )}
      <div className={css.fanficBranchCreate}>
        <input
          className={css.fanficBranchInput}
          aria-label={t('fanfic.branchTextNameLabel')}
          placeholder={t('fanfic.branchNamePlaceholder')}
          value={newName}
          disabled={creating}
          onChange={(event) => { setNewName(event.target.value); setError(null) }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              void onCreate()
            }
          }}
        />
        <button
          type="button"
          className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
          disabled={creating || newName.trim() === ''}
          onClick={() => { void onCreate() }}
        >
          {creating ? t('fanfic.branchTextCreating') : t('fanfic.branchTextCreate')}
        </button>
      </div>
      <div className={css.fanficBranchCreate}>
        <select
          className={css.fanficBranchSelect}
          aria-label={t('fanfic.branchTextParent')}
          value={forkFrom}
          disabled={creating}
          onChange={(event) => { setForkFrom(event.target.value); setError(null) }}
        >
          <option value="">{t('fanfic.branchTextMain')}</option>
          {branches.map(branch => (
            <option key={branch.id} value={branch.id}>{branch.name}</option>
          ))}
        </select>
        <input
          className={css.fanficBranchInput}
          type="number"
          min={0}
          step={1}
          aria-label={t('fanfic.branchTextAnchorOffset')}
          placeholder={t('fanfic.branchTextAnchorHint')}
          value={anchorOffset}
          disabled={creating || chapter === undefined}
          onChange={(event) => { setAnchorOffset(event.target.value); setError(null) }}
        />
      </div>
      {error !== null && <p className={css.fanficBranchError} role="alert">{error}</p>}
      {draftSaveFailed && <p className={css.meta} role="alert">{t('fanfic.branchTextDraftSaveFailed')}</p>}
      {notice !== null && <p className={css.meta} role="status">{notice}</p>}
      {loading && <p className={css.meta} role="status">{t('fanfic.branchTextLoading')}</p>}
      {file !== null && chapter !== undefined && (
        <>
          <label className={css.fieldLabel} htmlFor="fanfic-branch-text-chapter">{t('fanfic.branchTextChapter')}</label>
          <select
            id="fanfic-branch-text-chapter"
            className={css.fanficBranchSelect}
            value={chapterId}
            onChange={(event) => {
              const next = event.target.value
              if (next === chapterId) return
              if (!canDiscardUnpersisted()) {
                event.currentTarget.value = chapterId
                return
              }
              setChapterId(next)
            }}
          >
            {file.chapters.map(item => (
              <option key={item.id} value={item.id}>{item.title}</option>
            ))}
          </select>
  <textarea
    ref={textareaRef}
    className={css.fanficBranchTextarea}
            aria-label={t('fanfic.branchTextEditor')}
            value={draft}
            onChange={(event) => { changeDraft(event.target.value) }}
          />
          <div className={css.fanficBranchTextActions}>
            <span className={css.meta}>
              {t('fanfic.branchTextStatusWithRevision')
                .replace('{status}', dirty ? t('fanfic.branchTextDirty') : t('fanfic.branchTextClean'))
                .replace('{revision}', String(chapter.revision))}
            </span>
            <button
              type="button"
              className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
              disabled={!dirty || saving}
              onClick={() => { void onSave() }}
            >
              {saving ? t('fanfic.branchTextSaving') : t('fanfic.branchTextSave')}
            </button>
            <button
              type="button"
              className={`${css.buttonSecondary} ${css.fanficExceptionButton}`}
              disabled={!dirty || saving || restoring !== null}
              onClick={onDiscard}
            >
              {t('fanfic.branchTextDiscard')}
            </button>
          </div>
          <details className={css.fanficBranchCompareDetails} open>
            <summary>{t('fanfic.branchTextCompare')}</summary>
            {mainContent === null
              ? <p className={css.meta}>{t('fanfic.branchTextNoMain')}</p>
              : (
                <div className={css.fanficBranchCompare}>
                  <div className={css.fanficBranchCompareColumn}>
                    <span className={css.meta}>
                      <span data-magua-origin-lock aria-hidden="true">🔒 </span>
                      {t('fanfic.branchTextMain')}
                    </span>
                  <pre className={css.fanficBranchCompareText} aria-label={t('fanfic.branchTextMain')}>
                    {mainLines.map((line, index) => (
                      <span key={index}>
                        {changedMainLines.has(index) ? <mark>{line}</mark> : line}
                        {index < mainLines.length - 1 ? '\n' : ''}
                      </span>
                    ))}
                  </pre>
                  </div>
                  <div className={css.fanficBranchCompareColumn}>
                    <span className={css.meta}>{t('fanfic.branchTextBranch')}</span>
                  <pre className={css.fanficBranchCompareText} aria-label={t('fanfic.branchTextBranch')}>
                    {draftLines.map((line, index) => (
                      <span key={index}>
                        {changedBranchLines.has(index) ? <mark>{line}</mark> : line}
                        {index < draftLines.length - 1 ? '\n' : ''}
                      </span>
                    ))}
                  </pre>
                  </div>
                </div>
              )}
          </details>
          <span className={css.fieldLabel}>{t('fanfic.branchTextRevisions')}</span>
          {revisions.length === 0 && <p className={css.meta}>{t('fanfic.branchTextNoRevisions')}</p>}
          {revisions.length > 0 && (
            <ul className={css.fanficBranchRevisions}>
              {revisions.map(item => (
                <li key={`${item.chapterId}:${String(item.revision)}`} className={css.fanficBranchRevisionRow}>
                  <span className={css.meta}>
                    {t('fanfic.branchTextRevisionEntry')
                      .replace('{revision}', String(item.revision))
                      .replace('{source}', t(SOURCE_KEY[item.source]))
                      .replace('{at}', item.at.slice(0, 19).replace('T', ' '))}
                  </span>
                  <button
                    type="button"
                    className={css.buttonSecondary}
                    disabled={restoring !== null || saving}
                    onClick={() => { void onRestore(item.revision) }}
                  >
                    {restoring === item.revision ? t('fanfic.branchTextRestoring') : t('fanfic.branchTextRestore')}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  )
}
