/** Magua book-first home and the first write/read loop over the novel Remote. */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react'
import type { Book, BookPersona, CanonEntry, CanonException, CanonKind, Chapter, ChapterComment, ChapterDecision, ChapterMeta, ChapterReview, ChapterTrashEntry, ContextFocusRangeResult, ContextOverrides, DecisionOptionInput, DeleteChapterOptions, Material, NarrativePerson, OriginSnapshot, RevisionRecord } from '@magua/novel-core/types'
import type { BookSearchHit, BookSearchResult, CanonCheckResult, CanonExceptionDecision, CanonIssue, CanonIssueKind, CreateFanficBranchInput, FanficBranch, FanficBranchFile, FanficBranchRevision, ModelSelection, NovelStatus, RecordCanonExceptionInput, RecordCanonExceptionResult } from '@magua/api-novel/types'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import { LOCALE_OPTIONS, type zh } from './locales.ts'
import { loadCharacters, type CharacterProfile } from './characters.ts'
import { appendFocusCharacter } from './focusRoster.ts'
import { ChapterEditor } from './writing/ChapterEditor.tsx'
import { BookPicker } from './writing/BookPicker.tsx'
import { FanficOriginPanel } from './writing/FanficOriginPanel.tsx'
import { ChapterNavigator } from './writing/ChapterNavigator.tsx'
import { FanficAssistantPanel } from './writing/FanficAssistantPanel.tsx'
import { FanficBranchVersions } from './writing/FanficBranchVersions.tsx'
import { ChapterTrashPanel } from './writing/ChapterTrashPanel.tsx'
import { NovelWorkspace } from './modes/novel/NovelWorkspace.tsx'
import { FanficWorkspace } from './modes/fanfic/FanficWorkspace.tsx'
import { trashKeep, trashMaxAge } from './preferences.ts'
import { readEditorFontFamily, type EditorFontFamilyId } from './editor-typography.ts'
import { buildPrewriteBrief } from './prewriteBrief.ts'
import { compileWritingContext, filterCanonIssues, isFanficBranchId } from '@magua/novel-core'
import { chapterAtVolume, chapterPosition, parseJumpInput, resolveChapterJump } from './chapterNav.ts'
import { matchRange } from './searchFocus.ts'
import { searchStep } from './searchNav.ts'
import { filterPaletteCommands, paletteShortcutIndex } from './commandPalette.ts'
import { pluginPaletteCommands, subscribePluginPaletteCommands, type PluginPaletteCommand } from './paletteRegistry.ts'
import {
  DEFAULT_PALETTE_SHORTCUT,
  SHORTCUTS_CHANGED_EVENT,
  loadCommandShortcuts,
  loadPaletteShortcut,
  matchesShortcut,
  type CommandShortcuts,
} from './shortcuts.ts'
import { groupSearchHits } from './groupSearchHits.ts'
import { decisionView } from './decisions.ts'
import { personaWarning } from './personaCheck.ts'
import { canonCoverage } from './canonCoverage.ts'
import { canonExportDocument } from './canonExport.ts'
import { loadCanonHistory, saveCanonHistory, type CanonHistoryEntry } from './canonHistory.ts'
import { searchExportMarkdown } from './searchExport.ts'
import { filterChapters } from './chapterSearch.ts'
import { chapterWindow, layoutChapters } from './chapterWindow.ts'
import { chapterTypeaheadRank } from './chapterPinyin.ts'
import { checkProse, type ProseIssue, type ProseRule } from './proseChecks.ts'
import { isCharacterEntry, isTimelineAnchor, oocWarnings, synopsisMatches } from './fanficPanel.ts'
import {
  availableFanficBranches,
  browserFanficBranchesStorage,
  isMainFanficBranch,
  loadFanficBranches,
  MAIN_FANFIC_BRANCH,
} from './fanficBranches.ts'
import { addLeaveGuard } from './workspace/leave-guard.ts'
import { useWorkspaceMode } from './writing/useWorkspaceMode.ts'
import { useChapterSession, type ChapterSessionServices } from './writing/useChapterSession.ts'
import { editorFontFamilyCss } from './editor-typography.ts'
import { BookOpening } from './studio/BookOpening.tsx'
import { StudioConversation } from './studio/StudioConversation.tsx'
import type { StudioActions } from './studio/ModelChoice.tsx'
import { mainSessionModelSelection } from './sessionModel.ts'
import type { DraftTarget } from './writing/draftReviews.ts'
import css from './HomePage.module.css'

const PERSON_LABEL = {
  first: 'personaFirst',
  'third-limited': 'personaThirdLimited',
  omniscient: 'personaOmniscient',
} as const satisfies Record<NarrativePerson, keyof typeof zh>

const PERSONA_WARNING_LABEL = {
  'first-missing': 'personaWarnFirst',
  'third-first-heavy': 'personaWarnThird',
} as const satisfies Record<'first-missing' | 'third-first-heavy', keyof typeof zh>

const CANON_KIND_LABEL = {
  entity: 'canonKindEntity',
  fact: 'canonKindFact',
  timeline: 'canonKindTimeline',
} as const satisfies Record<CanonKind, keyof typeof zh>

const CANON_ISSUE_KIND_LABEL = {
  'number-conflict': 'canonIssueNumber',
  'alias-collision': 'canonIssueAlias',
  'empty-detail': 'canonIssueEmpty',
  conflict: 'canonIssueConflict',
  'state-conflict': 'canonIssueState',
  'timeline-conflict': 'canonIssueTimeline',
  'timeline-reference': 'canonIssueReference',
  'timeline-date': 'canonIssueDate',
  'timeline-date-order': 'canonIssueDateOrder',
  'timeline-date-range': 'canonIssueDateRange',
  'timeline-order-cycle': 'canonIssueOrderCycle',
  'timeline-date-chain': 'canonIssueDateChain',
  'prose-date-order': 'canonIssueProseDateOrder',
} as const satisfies Record<CanonIssueKind, keyof typeof zh>

interface ReviewedCanon extends CanonCheckResult {
  /** Absent on history rows. Legacy labels may share the main manuscript. */
  target?: {
    bookId: string
    branchId: string
    chapterRevisions: Readonly<Record<string, number>>
  }
}

interface CanonIssueGroup {
  readonly key: string
  readonly title?: string
  readonly order?: number
  readonly issues: readonly CanonIssue[]
}

function groupCanonIssues(issues: readonly CanonIssue[]): CanonIssueGroup[] {
  const groups = new Map<string, { key: string; title?: string; order?: number; issues: CanonIssue[] }>()
  for (const issue of issues) {
    const key = issue.chapterId ?? '__entries__'
    const existing = groups.get(key)
    if (existing !== undefined) {
      existing.issues.push(issue)
      continue
    }
    groups.set(key, {
      key,
      ...(issue.chapterTitle === undefined ? {} : { title: issue.chapterTitle }),
      ...(issue.chapterOrder === undefined ? {} : { order: issue.chapterOrder }),
      issues: [issue],
    })
  }
  return [...groups.values()].sort((left, right) => {
    if (left.key === '__entries__') return -1
    if (right.key === '__entries__') return 1
    return (left.order ?? 0) - (right.order ?? 0) || (left.title ?? '').localeCompare(right.title ?? '')
  })
}

interface DecisionOptionDraft {
  key: string
  label: string
  cost: string
  risk: string
}

interface SearchSession {
  readonly hits: BookSearchHit[]
  readonly index: number
  readonly length: number
  readonly query: string
  readonly total: number
}

interface ShortcutCommand {
  readonly id: string
  readonly disabled?: boolean
  readonly run: () => void
}

/** Listen for per-command shortcuts while the workbench is mounted. */
function CommandShortcutBridge({ commands, shortcuts }: {
  readonly commands: readonly ShortcutCommand[]
  readonly shortcuts: CommandShortcuts
}) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.defaultPrevented) return
      for (const [id, chord] of Object.entries(shortcuts)) {
        if (chord === '' || !matchesShortcut(event, chord)) continue
        const command = commands.find(item => item.id === id)
        if (command === undefined || command.disabled === true) return
        event.preventDefault()
        command.run()
        return
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [commands, shortcuts])
  return null
}

let decisionOptionSequence = 0

function newDecisionOptionDraft(): DecisionOptionDraft {
  decisionOptionSequence += 1
  return { key: `option-${String(decisionOptionSequence)}`, label: '', cost: '', risk: '' }
}

declare module '@deepseek-ai/dsh-client-ui-slots/client' {
  interface LocaleNamespaceMap {
    /** Magua home/workbench copy. */
    'magua.home': keyof typeof zh
  }
}

/** Remote callbacks the page receives from its apply closure. */
export interface HomeFace extends ChapterSessionServices {
  readonly studio?: StudioActions
  readonly studioWindow?: { setWide(enabled: boolean): void; home(): void; settings(): void }
  openLibraryPage?(): void
  /** @returns the one review requested by this navigation, if any. */
  takeReview?(): DraftTarget | null
  /** Return to the conversation through the leave guard. */
  backToChat?(): void
  /** @param root - author-selected directory. */
  openLibrary(root: string): Promise<NovelStatus>
  /** @param title - book title. */
  createBook(title: string): Promise<Book>
  /** @param bookId - book id. @param query - literal text. @param limit - maximum hits. @param offset - hits to skip. */
  searchBook(bookId: string, query: string, limit: number, offset: number): Promise<BookSearchResult>
  /** @param bookId - book id. @param query - literal text. @returns all matches up to the cap. */
  searchBookAll(bookId: string, query: string): Promise<BookSearchResult>
  /** @param bookId - book id. @param title - chapter title. @param syncReceipt - optional local download receipt. */
  createChapter(bookId: string, title: string, syncReceipt?: string): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. @param title - new title. */
  renameChapter(bookId: string, chapterId: string, title: string): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. @param offset - -1 up, 1 down. */
  moveChapter(bookId: string, chapterId: string, offset: number): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. */
  /** @param bookId - book id. @param chapterId - chapter id. @param options - trash retention. */
  deleteChapter(bookId: string, chapterId: string, options?: DeleteChapterOptions): Promise<boolean>
  /** @param bookId - book id. @returns trashed chapters, newest deletion first. */
  listChapterTrash(bookId: string): Promise<ChapterTrashEntry[]>
  /** @param bookId - book id. @param chapterId - chapter id. @returns the trashed chapter with prose. */
  readChapterTrash(bookId: string, chapterId: string): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. */
  restoreChapter(bookId: string, chapterId: string): Promise<Chapter>
  /** @param bookId - book id. @param chapterId - chapter id. */
  purgeChapter(bookId: string, chapterId: string): Promise<boolean>
  /** @param bookId - book id. @returns how many chapters were restored. */
  restoreChapterTrash(bookId: string): Promise<number>
  /** @param bookId - book id. @returns how many entries were removed. */
  purgeChapterTrash(bookId: string): Promise<number>
  /** @param bookId - book id. @param chapterId - chapter id. @returns Markdown for the chapter. */
  exportChapter(bookId: string, chapterId: string): Promise<string>
  /** @param bookId - book id. @param chapterId - chapter id. @param modelSelection - explicit model route for this request. @returns the chapter summary. */
  summarizeChapter(bookId: string, chapterId: string, modelSelection?: ModelSelection): Promise<string>
  /** @param title - material title. @param body - memory text. @param bookId - owning book. @returns the saved material. */
  saveMemory(title: string, body: string, bookId: string): Promise<Material>
  /** @returns every library material. */
  listMaterials(): Promise<Material[]>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param decision - gate.
   * @param note - optional note.
   * @param options - options considered.
   * @param chosenIndex - chosen option index.
   * @returns the record.
   */
  recordDecision(
    bookId: string,
    chapterId: string,
    decision: 'approved' | 'rework',
    note: string,
    options?: DecisionOptionInput[],
    chosenIndex?: number,
  ): Promise<ChapterDecision>
  /** @param bookId - book id. @param chapterId - chapter id. @returns newest decisions. */
  listDecisions(bookId: string, chapterId: string): Promise<ChapterDecision[]>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param payoff - payoff score 1-5.
   * @param prose - prose score 1-5.
   * @param hook - hook score 1-5.
   * @param note - optional note.
   * @returns the recorded review.
   */
  rateChapter(bookId: string, chapterId: string, payoff: number, prose: number, hook: number, note: string): Promise<ChapterReview>
  /** @param bookId - book id. @param chapterId - chapter id. @returns newest reviews. */
  listReviews(bookId: string, chapterId: string): Promise<ChapterReview[]>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param body - comment text.
   * @param quote - selected prose, when this is a paragraph comment.
   * @param quoteOffset - quote offset in the chapter.
   * @returns the saved comment.
   */
  addComment(bookId: string, chapterId: string, body: string, quote?: string, quoteOffset?: number): Promise<ChapterComment>
  /** @param bookId - book id. @param chapterId - chapter id. @returns newest comments. */
  listComments(bookId: string, chapterId: string): Promise<ChapterComment[]>
  /** @param bookId - book id. @param commentId - comment id. @returns whether it was removed. */
  deleteComment(bookId: string, commentId: string): Promise<boolean>
  /** @param bookId - book id. @param chapterId - chapter id. @returns excluded context ids. */
  getContextOverrides(bookId: string, chapterId: string): Promise<ContextOverrides>
  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - excluded ids.
   * @returns the saved exclusions.
   */
  setContextOverrides(
    bookId: string,
    chapterId: string,
    input: {
      materialIds?: string[]
      canonIds?: string[]
      includeMaterialIds?: string[]
      includeCanonIds?: string[]
      focus?: string
      focusExcerpt?: string
    },
  ): Promise<ContextOverrides>
  /**
   * @param bookId - book id.
   * @param chapterId - first chapter in the range.
   * @param input - focus text and either a chapter count or the last chapter.
   * @returns updated chapter ids and the applied focus.
   */
  setContextFocusRange(
    bookId: string,
    chapterId: string,
    input: { focus: string; count?: number; throughChapterId?: string },
  ): Promise<ContextFocusRangeResult>
  /**
   * @param bookId - book id.
   * @param input - per-chapter focus entries; empty focus clears that chapter.
   * @returns updated chapter ids in book order.
   */
  setContextFocusEntries(
    bookId: string,
    input: { entries: Array<{ chapterId: string; focus: string }> },
  ): Promise<{ chapterIds: string[] }>
  /** @param bookId - book id. @returns the persona or null. */
  getPersona(bookId: string): Promise<BookPersona | null>
  /** @param bookId - book id. @param input - persona fields. @returns the saved persona. */
  savePersona(
    bookId: string,
    input: { protagonist: string; person: NarrativePerson; voice: string; constraints: string },
  ): Promise<BookPersona>
  /**
   * @param bookId - book id.
   * @param kind - canon kind.
   * @param name - entry name.
   * @param detail - entry detail.
   * @param aliases - alternate names.
   * @param constraints - per-character personality constraints; empty for non-entity entries.
   * @returns the created entry.
   */
  addCanon(
    bookId: string,
    kind: CanonKind,
    name: string,
    detail: string,
    aliases: string[],
    constraints: string,
  ): Promise<CanonEntry>
  /** @param bookId - book id. @returns newest canon entries. */
  listCanon(bookId: string): Promise<CanonEntry[]>
  /** @param bookId - book id. @param chapterId - chapter id. */
  checkCanon(bookId: string, chapterId?: string): Promise<CanonCheckResult>
  /** @param bookId - book id. @param branchId - real FanficBranch id. @param chapterId - optional branch chapter id. */
  checkFanficBranchCanon(bookId: string, branchId: string, chapterId?: string): Promise<CanonCheckResult>
  /** @param bookId - book id. @returns saved branch canon exceptions. */
  listCanonExceptions(bookId: string): Promise<CanonException[]>
  /** @param bookId - book id. @param input - finding, branch, decision, reason, timestamp, and optional pinned revision. */
  recordCanonException(bookId: string, input: RecordCanonExceptionInput): Promise<RecordCanonExceptionResult>
  /** @param bookId - book id. @param id - exception record id. @returns remaining branch canon exceptions. */
  revokeCanonException(bookId: string, id: string): Promise<CanonException[]>
  /** @param bookId - book id. @returns independent fanfic branches, oldest first. */
  listFanficBranches(bookId: string): Promise<FanficBranch[]>
  /** @param bookId - book id. @param branchId - branch id. */
  readFanficBranch(bookId: string, branchId: string): Promise<FanficBranchFile>
  /** @param bookId - book id. @param name - branch display name. */
  createFanficBranch(
    bookId: string,
    name: string,
    options?: Pick<CreateFanficBranchInput, 'parentBranchId' | 'forkAnchor'>,
  ): Promise<FanficBranch>
  /** @param bookId - book id. @param branchId - branch id. @param chapterId - branch chapter id. @param content - prose. @param baseRevision - expected branch chapter revision. */
  writeFanficBranchChapter(
    bookId: string,
    branchId: string,
    chapterId: string,
    content: string,
    baseRevision: number,
  ): Promise<Chapter>
  /** @param bookId - book id. @param branchId - branch id. @param chapterId - branch chapter id. */
  listFanficBranchRevisions(bookId: string, branchId: string, chapterId: string): Promise<FanficBranchRevision[]>
  /** @param bookId - book id. @param branchId - branch id. @param chapterId - branch chapter id. @param revision - earlier revision number. @param baseRevision - expected current branch chapter revision. */
  restoreFanficBranchRevision(
    bookId: string,
    branchId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<Chapter>
  /** @param bookId - book id. @param branchId - branch id. @param name - new branch display name. */
  renameFanficBranch(bookId: string, branchId: string, name: string): Promise<FanficBranch>
  /** @param bookId - book id. @param branchId - branch id. @returns whether a branch was removed. */
  deleteFanficBranch(bookId: string, branchId: string): Promise<boolean>
  /** @param bookId - book id. @param entryId - entry id. */
  deleteCanon(bookId: string, entryId: string): Promise<void>
  /**
   * @param bookId - book id.
   * @param entryId - entry id.
   * @param kind - canon kind.
   * @param name - entry name.
   * @param detail - entry detail.
   * @param aliases - alternate names.
   * @param constraints - per-character personality constraints; empty clears it.
   * @returns the updated entry.
   */
  updateCanon(
    bookId: string,
    entryId: string,
    kind: CanonKind,
    name: string,
    detail: string,
    aliases: string[],
    constraints: string,
  ): Promise<CanonEntry>
  /** @returns the active locale id. */
  currentLocale(): string
  /** @param bookId - book id. @returns the read-only TXT origin snapshot, or null when none was captured. */
  getOriginSnapshot(bookId: string): Promise<OriginSnapshot | null>
  /**
   * Switch the interface language after persisting it through the preference port.
   * @param id - registered locale id.
   * @returns false when the change was not persisted; older test doubles may return undefined.
   */
  switchLocale(id: string): void | Promise<boolean>
}

/** Full composed props for the Magua home page. */
export type HomePageProps = PropsRuntime<'main'> & PropsLocale<'magua.home'> & InjectFace<HomeFace>

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const CHECK_RULE_LABEL: Record<ProseRule, keyof typeof zh> = {
  emptyLines: 'checkRule.emptyLines',
  unbalancedQuotes: 'checkRule.unbalancedQuotes',
  repeatedPunctuation: 'checkRule.repeatedPunctuation',
  asciiPunctuation: 'checkRule.asciiPunctuation',
  longParagraph: 'checkRule.longParagraph',
  trailingSpaces: 'checkRule.trailingSpaces',
}

/**
 * Render the Magua home/workbench first slice.
 * @param props - runtime, locale, and injected remote callbacks.
 * @returns the page.
 */
export function HomePage(props: HomePageProps) {
  const {
    t, loadStatus, openLibrary, listBooks, createBook, listChapters, searchBook, searchBookAll,
    createChapter, renameChapter, moveChapter, deleteChapter, listChapterTrash, readChapterTrash, restoreChapter, purgeChapter,
    restoreChapterTrash, purgeChapterTrash,
    readChapter, exportChapter, summarizeChapter, saveMemory, listMaterials, recordDecision, listDecisions, rateChapter, listReviews,
    addComment, listComments, deleteComment, getContextOverrides, setContextOverrides, setContextFocusRange,
    setContextFocusEntries,
    getPersona, savePersona, addCanon, listCanon, checkCanon, checkFanficBranchCanon, listCanonExceptions, recordCanonException,
    revokeCanonException, listFanficBranches, readFanficBranch, renameFanficBranch, deleteFanficBranch,
    createFanficBranch, writeFanficBranchChapter,
    listFanficBranchRevisions, restoreFanficBranchRevision, deleteCanon, updateCanon, currentLocale,
    getOriginSnapshot, switchLocale,
  } = props
  const [activeLocale, setActiveLocale] = useState(() => {
    const current = currentLocale()
    return current === 'zh' ? 'zh-CN' : current
  })
  const [localeSaving, setLocaleSaving] = useState(false)
  const [localeFailed, setLocaleFailed] = useState(false)
  const inherited = props.useSessions(mainSessionModelSelection)
  const [manualModel, setManualModel] = useState<ModelSelection>()
  const modelSelection = manualModel ?? inherited
  const [catalog, setCatalog] = useState<boolean>()
  const [toolsOpen, setToolsOpen] = useState(false)
  const [cover, setCover] = useState(Boolean(props.studio))
  const [focused, setFocused] = useState(false)
  const [status, setStatus] = useState<NovelStatus | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [libraryPath, setLibraryPath] = useState('')
  const [bookTitle, setBookTitle] = useState('')
  const [chapters, setChapters] = useState<ChapterMeta[]>([])
  const invalidateCanon = useCallback((): void => {
    if (canonRestore.current === null) {
      canonCheckToken.current += 1
      setCanonCheck(null)
      setCanonChecking(false)
      setCanonCheckScope(null)
    }
  }, [])
  const session = useChapterSession(props, status?.root ?? '', setStatus, setBooks, setChapters, invalidateCanon)
  const {
    selectedBookId, switchBook, chapter, selectedChapterId, content, busy, error, setError, run,
    bookRef, chapterRef, selectionToken, chapterParts, drafts, revisions, writingTasks,
    review, setReview, projection, unverified, onGenerateDraft, decideDraft,
    updateChapter, updateContent, select, installChapter, showChapter, loadChapterParts, refreshAfterSave,
    saveReview, acceptReview, hasRevision, saveState, lastSavedAt, flushCurrent, drainCurrent,
    onEdit, onSave, undo, redo, onUndoAgent, onUndoAuthor, onRedoAgent, onRestoreRevision,
  } = session
  const [chapterTitle, setChapterTitle] = useState('')
  const [chapterRenameOpen, setChapterRenameOpen] = useState(false)
  const [chapterRenameDraft, setChapterRenameDraft] = useState('')
  const [chapterQuery, setChapterQuery] = useState('')
  const [jumpPosition, setJumpPosition] = useState('')
  const [jumpNote, setJumpNote] = useState<string | null>(null)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [paletteQuery, setPaletteQuery] = useState('')
  const [pluginPalette, setPluginPalette] = useState<PluginPaletteCommand[]>(() => [...pluginPaletteCommands()])
  useEffect(() => subscribePluginPaletteCommands(() => { setPluginPalette([...pluginPaletteCommands()]) }), [])
  const [paletteIndex, setPaletteIndex] = useState(0)
  const [paletteShortcut, setPaletteShortcut] = useState(() => (typeof localStorage === 'undefined'
    ? DEFAULT_PALETTE_SHORTCUT
    : loadPaletteShortcut(localStorage)))
  const [commandShortcuts, setCommandShortcuts] = useState<CommandShortcuts>(() => (typeof localStorage === 'undefined'
    ? {}
    : loadCommandShortcuts(localStorage)))
  const [chapterVolume, setChapterVolume] = useState('')
  const [bodyResults, setBodyResults] = useState<BookSearchResult | null>(null)
  const [bodyMoreBusy, setBodyMoreBusy] = useState(false)
  const [pendingHit, setPendingHit] = useState<{ chapterId: string; offset: number; length: number } | null>(null)
  const [searchSession, setSearchSession] = useState<SearchSession | null>(null)
  const [searchStepBusy, setSearchStepBusy] = useState(false)
  const [bodySearching, setBodySearching] = useState(false)
  const [bodyExportAllBusy, setBodyExportAllBusy] = useState(false)
  const [chapterScrollTop, setChapterScrollTop] = useState(0)
  const [chapterViewportHeight, setChapterViewportHeight] = useState(480)
  const chapterViewportRef = useRef<HTMLDivElement | null>(null)
  const chapterCanvasRef = useRef<HTMLDivElement | null>(null)
  const chapterMeasureWidth = useRef(0)
  const chapterMeasuredRef = useRef<Map<string, number>>(new Map())
  const chapterScrollAnchor = useRef<{ index: number; offset: number } | null>(null)
  const [chapterMeasured, setChapterMeasured] = useState<ReadonlyMap<string, number>>(new Map())
  const chapterTypeahead = useRef<{ text: string; timer: ReturnType<typeof setTimeout> | null }>({
    text: '',
    timer: null,
  })
  const chapterComposing = useRef(false)
  const visibleChapters = useMemo(
    () => filterChapters(chapters, chapterQuery, chapterVolume),
    [chapters, chapterQuery, chapterVolume],
  )
  const chapterLayout = useMemo(
    () => layoutChapters(visibleChapters, chapterMeasured),
    [visibleChapters, chapterMeasured],
  )
  const chapterRange = chapterWindow(chapterLayout, chapterScrollTop, chapterViewportHeight)
  const renderedChapters = useMemo(
    () => visibleChapters.slice(chapterRange.start, chapterRange.end).map((item, offset) => ({
      item,
      index: chapterRange.start + offset,
    })),
    [visibleChapters, chapterRange.start, chapterRange.end],
  )
  const chapterVolumes = useMemo(
    () => [...new Set(chapters
      .map(chapter => chapter.volume)
      .filter((volume): volume is string => volume !== undefined && volume !== ''))],
    [chapters],
  )


  useEffect(() => {
    const node = chapterViewportRef.current
    if (node !== null) node.scrollTop = 0
    setChapterScrollTop(0)
  }, [selectedBookId])

  useEffect(() => () => {
    if (chapterTypeahead.current.timer !== null) clearTimeout(chapterTypeahead.current.timer)
  }, [])

  useEffect(() => {
    const node = chapterViewportRef.current
    if (node === null) return
    const update = (): void => {
      setChapterViewportHeight(node.clientHeight)
      if (node.clientWidth !== chapterMeasureWidth.current) {
        chapterMeasureWidth.current = node.clientWidth
        chapterMeasuredRef.current = new Map()
        setChapterMeasured(new Map())
      }
    }
    update()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(update)
    observer.observe(node)
    return () => { observer.disconnect() }
  }, [selectedBookId, visibleChapters.length])

  useLayoutEffect(() => {
    const canvas = chapterCanvasRef.current
    if (canvas === null) return
    const host = document.createElement('div')
    host.className = css.chapterMeasure ?? ''
    host.setAttribute('aria-hidden', 'true')
    for (const { item } of renderedChapters) {
      const row = document.createElement('div')
      row.className = css.chapterMeasureRow ?? ''
      row.dataset.chapterId = item.id
      const title = document.createElement('span')
      title.textContent = item.title
      const meta = document.createElement('span')
      meta.className = css.meta ?? ''
      meta.textContent = `${String(item.wordCount)} ${t('wordCount')} · r${String(item.revision)}`
      row.append(title, meta)
      host.append(row)
    }
    canvas.append(host)
    const next = new Map(chapterMeasuredRef.current)
    let changed = false
    try {
      for (const row of host.querySelectorAll<HTMLElement>('[data-chapter-id]')) {
        const id = row.dataset.chapterId
        const height = Math.round(row.getBoundingClientRect().height)
        if (id === undefined || height <= 0) continue
        if (next.get(id) !== height) {
          next.set(id, height)
          changed = true
        }
      }
    } finally {
      host.remove()
    }
    if (!changed) return
    chapterMeasuredRef.current = next
    setChapterMeasured(next)
  })

  useLayoutEffect(() => {
    const first = renderedChapters[0]
    const viewport = chapterViewportRef.current
    if (first === undefined || viewport === null) {
      chapterScrollAnchor.current = null
      return
    }
    const offset = chapterLayout.offsets[first.index] ?? 0
    const previous = chapterScrollAnchor.current
    if (previous !== null && previous.index === first.index && previous.offset !== offset) {
      viewport.scrollTop += offset - previous.offset
      setChapterScrollTop(viewport.scrollTop)
    }
    chapterScrollAnchor.current = { index: first.index, offset }
  })

  useEffect(() => {
    const node = chapterViewportRef.current
    if (node === null) return
    const max = Math.max(0, chapterLayout.totalHeight - node.clientHeight)
    if (node.scrollTop > max) {
      node.scrollTop = max
      setChapterScrollTop(max)
    }
  }, [chapterLayout])

  useEffect(() => {
    if (selectedChapterId === null) return
    const index = visibleChapters.findIndex(item => item.id === selectedChapterId)
    if (index < 0) return
    const node = chapterViewportRef.current
    if (node === null) return
    const top = chapterLayout.offsets[index] ?? 0
    const height = chapterLayout.heights[index] ?? 0
    if (top >= node.scrollTop && top + height <= node.scrollTop + node.clientHeight) return
    const next = Math.max(0, Math.round(top - node.clientHeight * 0.35))
    node.scrollTop = next
    setChapterScrollTop(next)
  }, [selectedChapterId, visibleChapters, chapterLayout])
  const currentPosition = chapterPosition(chapters, selectedChapterId)
  const [trash, setTrash] = useState<ChapterTrashEntry[]>([])
  const [trashPreview, setTrashPreview] = useState<Record<string, string>>({})
  const [checkIssues, setCheckIssues] = useState<ProseIssue[] | null>(null)

  useEffect(() => {
    if (selectedBookId === null) {
      setTrash([])
      return
    }
    let active = true
    void listChapterTrash(selectedBookId).then(
      (items) => { if (active) setTrash(items) },
      () => { if (active) setTrash([]) },
    )
    return () => { active = false }
  }, [selectedBookId, listChapterTrash])

  useLayoutEffect(() => {
    setCheckIssues(null)
    setChapterRenameOpen(false)
    setChapterRenameDraft('')
    if (canonRestore.current === null) {
      invalidateCanon()
      canonLatest.current = null
      setCanonHistoryView(null)
    }
  }, [selectedBookId, selectedChapterId, invalidateCanon])

  useEffect(() => {
    if (chapter === null || chapter.id !== selectedChapterId) return
    const snapshot = canonRestore.current
    if (snapshot === null) return
    canonRestore.current = null
    setCanonCheck(snapshot)
    setCanonCheckScope('book')
  }, [chapter, selectedChapterId])

  useEffect(() => {
    setChapterQuery('')
    setChapterVolume('')
    setBodyResults(null)
    setBodySearching(false)
  }, [selectedBookId])

  useEffect(() => {
    setCanonHistory(selectedBookId === null || typeof localStorage === 'undefined'
      ? []
      : loadCanonHistory(localStorage, selectedBookId))
    setCanonHistoryOpen(false)
    setCanonHistoryView(null)
  }, [selectedBookId])

  const [editorStyle, setEditorStyle] = useState<{
    fontSize: number
    lineHeight: number
    fontFamily: EditorFontFamilyId
  }>({ fontSize: 16, lineHeight: 1.8, fontFamily: 'sans' })
  const restoredBook = useRef(false)
  const [summaryNotice, setSummaryNotice] = useState<string | null>(null)
  const [materials, setMaterials] = useState<Material[]>([])
  const [decisions, setDecisions] = useState<ChapterDecision[]>([])
  const [decisionNote, setDecisionNote] = useState('')
  const [decisionOptions, setDecisionOptions] = useState<DecisionOptionDraft[]>([])
  const [decisionChoice, setDecisionChoice] = useState<string | null>(null)
  const [decisionBusy, setDecisionBusy] = useState(false)
  const [decisionOpen, setDecisionOpen] = useState(false)
  const [decisionHistoryOpen, setDecisionHistoryOpen] = useState(false)
  const [reviewOpen, setReviewOpen] = useState(false)
  const [reviews, setReviews] = useState<ChapterReview[]>([])
  const [payoff, setPayoff] = useState(3)
  const [prose, setProse] = useState(3)
  const [hook, setHook] = useState(3)
  const [reviewNote, setReviewNote] = useState('')
  const [reviewBusy, setReviewBusy] = useState(false)
  const [reviewHistoryOpen, setReviewHistoryOpen] = useState(false)
  const [comments, setComments] = useState<ChapterComment[]>([])
  const [commentBody, setCommentBody] = useState('')
  const [commentQuote, setCommentQuote] = useState('')
  const [commentQuoteOffset, setCommentQuoteOffset] = useState<number | undefined>(undefined)
  const [commentBusy, setCommentBusy] = useState(false)
  const [commentOpen, setCommentOpen] = useState(false)
  const editorRef = useRef<HTMLTextAreaElement | null>(null)
  const pendingCandidates = useRef<{ chapter: string; previous: Set<string> } | null>(null)
  useEffect(() => {
    const request = pendingCandidates.current
    if (!request || busy !== null) return
    pendingCandidates.current = null
    if (request.chapter !== JSON.stringify([selectedBookId, selectedChapterId])) return
    if (!drafts.some(draft => !request.previous.has(draft.id))) return
    const area = editorRef.current?.parentElement?.querySelector<HTMLElement>('[data-draft-area]')
    if (area) {
      area.scrollTop = 0
      area.scrollIntoView?.({ block: 'nearest' })
    }
  }, [busy, drafts, selectedBookId, selectedChapterId])
  const jumpInputRef = useRef<HTMLInputElement | null>(null)
  const chapterSearchRef = useRef<HTMLInputElement | null>(null)
  const [contextOverrides, setContextOverridesState] = useState<ContextOverrides>({
    materialIds: [],
    canonIds: [],
    includeMaterialIds: [],
    includeCanonIds: [],
  })
  const [contextAddValue, setContextAddValue] = useState('')
  const [focusDraft, setFocusDraft] = useState('')
  const [focusRangeCount, setFocusRangeCount] = useState('3')
  const [focusRangeBusy, setFocusRangeBusy] = useState(false)
  const [focusRangeNotice, setFocusRangeNotice] = useState<string | null>(null)
  const [focusEntries, setFocusEntries] = useState<Array<{
    chapterId: string
    title: string
    focus: string
  }> | null>(null)
  const [focusEntriesBusy, setFocusEntriesBusy] = useState(false)
  const [focusEntriesNotice, setFocusEntriesNotice] = useState<string | null>(null)
  const [focusEntriesScope, setFocusEntriesScope] = useState<'count' | 'volume' | 'volumeFromStart'>('count')
  const focusEntriesDialogRef = useRef<HTMLDivElement | null>(null)
  const focusEntriesTriggerRef = useRef<HTMLButtonElement | null>(null)
  const focusEntriesBaseline = useRef<string | null>(null)
  const focusEntriesRestore = useRef(false)
  const [focusCharacters, setFocusCharacters] = useState<CharacterProfile[]>([])
  const [focusCharacterId, setFocusCharacterId] = useState('')
  const [focusRole, setFocusRole] = useState<'primary' | 'secondary'>('primary')
  const [personaOpen, setPersonaOpen] = useState(false)
  const [personaBusy, setPersonaBusy] = useState(false)
  const [personaSaved, setPersonaSaved] = useState(false)
  const [protagonist, setProtagonist] = useState('')
  const [person, setPerson] = useState<NarrativePerson>('third-limited')
  const [voice, setVoice] = useState('')
  const [constraints, setConstraints] = useState('')
  const [canonOpen, setCanonOpen] = useState(false)
  const [canonBusy, setCanonBusy] = useState(false)
  const [canonEntries, setCanonEntries] = useState<CanonEntry[]>([])
  const [originSnapshotState, setOriginSnapshotState] = useState<{
    readonly bookId: string
    readonly status: 'loading' | 'ready' | 'error'
    readonly snapshot: OriginSnapshot | null
  } | null>(null)
  const [canonKind, setCanonKind] = useState<CanonKind>('entity')
  const [canonName, setCanonName] = useState('')
  const [canonDetail, setCanonDetail] = useState('')
  const [canonAliases, setCanonAliases] = useState('')
  const [canonConstraints, setCanonConstraints] = useState('')
  const [canonEditingId, setCanonEditingId] = useState<string | null>(null)
  const [canonCheck, setCanonCheck] = useState<ReviewedCanon | null>(null)
  const [canonExceptions, setCanonExceptions] = useState<CanonException[]>([])
  const [fanficBranchIds, setFanficBranchIds] = useState<string[]>([MAIN_FANFIC_BRANCH])
  const [fanficBranchId, setFanficBranchId] = useState<string>(MAIN_FANFIC_BRANCH)
  const [fanficRealBranches, setFanficRealBranches] = useState<FanficBranch[]>([])
  const [fanficBranchRevisions, setFanficBranchRevisions] = useState<Readonly<Record<string, number>>>({})
  const [canonChecking, setCanonChecking] = useState(false)
  const [canonCheckScope, setCanonCheckScope] = useState<'chapter' | 'book' | null>(null)
  const [canonHistory, setCanonHistory] = useState<CanonHistoryEntry[]>([])
  const [canonHistoryOpen, setCanonHistoryOpen] = useState(false)
  const [canonHistoryView, setCanonHistoryView] = useState<string | null>(null)
  const canonLatest = useRef<ReviewedCanon | null>(null)
  const [canonSeverityFilter, setCanonSeverityFilter] = useState<'all' | 'warning' | 'info'>('all')
  const [canonKindFilter, setCanonKindFilter] = useState<'all' | CanonIssueKind>('all')
  const [canonCollapsed, setCanonCollapsed] = useState<ReadonlySet<string>>(new Set())
  // Legacy registered branch ids still scope author exceptions. Real FanficBranch
  // ids are added to the selector; choosing one switches canon checking to its own prose.
  const fanficBranches = useMemo(
    () => availableFanficBranches([...fanficBranchIds, ...fanficRealBranches.map(branch => branch.id)], canonExceptions)
      .filter(id => !isFanficBranchId(id) || fanficRealBranches.some(branch => branch.id === id)),
    [fanficBranchIds, fanficRealBranches, canonExceptions],
  )
  const currentFanficBranch = fanficBranches.includes(fanficBranchId) ? fanficBranchId : MAIN_FANFIC_BRANCH
  const currentRealFanficBranch = fanficRealBranches.find(branch => branch.id === currentFanficBranch) ?? null
  const fanficBranchLabel = isMainFanficBranch(currentFanficBranch)
    ? t('fanfic.exceptionBranchMain')
    : currentRealFanficBranch?.name ?? currentFanficBranch
  const fanficBranchLabels = useMemo<Readonly<Record<string, string>>>(
    () => Object.fromEntries(fanficRealBranches.map(branch => [branch.id, branch.name])),
    [fanficRealBranches],
  )
  useEffect(() => {
    if (selectedBookId === null) {
      setFanficRealBranches([])
      return
    }
    let live = true
    void listFanficBranches(selectedBookId).then(
      (items) => { if (live) setFanficRealBranches(items) },
      () => { if (live) setFanficRealBranches([]) },
    )
    return () => { live = false }
  }, [selectedBookId, listFanficBranches])
  useEffect(() => {
    if (selectedBookId === null || currentRealFanficBranch === null) {
      setFanficBranchRevisions({})
      return
    }
    let live = true
    void readFanficBranch(selectedBookId, currentFanficBranch).then(
      (file) => {
        if (live) {
          setFanficBranchRevisions(Object.fromEntries(file.chapters.map(chapter => [chapter.id, chapter.revision])))
        }
      },
      () => { if (live) setFanficBranchRevisions({}) },
    )
    return () => { live = false }
  }, [selectedBookId, currentFanficBranch, currentRealFanficBranch, readFanficBranch])
  const chapterRevisions = useMemo<Readonly<Record<string, number>>>(
    () => currentRealFanficBranch !== null
      ? fanficBranchRevisions
      : Object.fromEntries(chapters
        .filter(meta => meta.bookId === selectedBookId)
        .map(meta => [meta.id, meta.revision])),
    [chapters, selectedBookId, currentRealFanficBranch, fanficBranchRevisions],
  )
  const canonFilterResult = useMemo(
    () => filterCanonIssues(canonCheck?.issues ?? [], canonExceptions, currentFanficBranch, {
      chapterRevisions: canonCheck?.target?.chapterRevisions ?? chapterRevisions,
    }),
    [canonCheck, canonExceptions, currentFanficBranch, chapterRevisions],
  )
  const canonUnexemptedIssues = canonFilterResult.unexempted
  const canonExempted = canonFilterResult.exempted
  const canonFilteredIssues = useMemo(() => canonUnexemptedIssues.filter(issue =>
    (canonSeverityFilter === 'all' || issue.severity === canonSeverityFilter)
    && (canonKindFilter === 'all' || issue.kind === canonKindFilter)),
  [canonUnexemptedIssues, canonSeverityFilter, canonKindFilter])
  const canonGroups = useMemo(() => groupCanonIssues(canonFilteredIssues), [canonFilteredIssues])
  const canonDisplayIssues = canonCheck?.fullBook === true ? canonFilteredIssues : canonUnexemptedIssues
  const [briefOpen, setBriefOpen] = useState(true)
  const { fanfic, assistantOpen, toggleAssistant } = useWorkspaceMode()
  const [sidebarVisible, setSidebarVisible] = useState(false)
  const [branchContext, setBranchContext] = useState(false)
  const [branchReview, setBranchReview] = useState(false)
  const { studioWindow } = props
  useEffect(() => {
    if (!studioWindow || (fanfic && !focused) || sidebarVisible) return
    studioWindow.setWide(true)
    return () => { studioWindow.setWide(false) }
  }, [studioWindow, sidebarVisible, fanfic, focused])
  useEffect(() => { setBranchReview(false) }, [selectedBookId, selectedChapterId])
  const [fanficQuery, setFanficQuery] = useState('')
  const fanficCharacters = useMemo(() => canonEntries.filter(isCharacterEntry), [canonEntries])
  const fanficTimeline = useMemo(() => canonEntries.filter(isTimelineAnchor), [canonEntries])
  const fanficHits = useMemo(() => synopsisMatches(fanficQuery, canonEntries, materials), [fanficQuery, canonEntries, materials])
  const fanficOoc = useMemo(() => oocWarnings(canonUnexemptedIssues, fanficCharacters), [canonUnexemptedIssues, fanficCharacters])
  const fanficOocCount = canonCheck === null
    ? null
    : fanficOoc.reduce((count, group) => count + group.warnings.length, 0)
  const canonCheckToken = useRef(0)
  const canonExceptionsToken = useRef(0)
  const fanficBookEpoch = useRef(0)
  const fanficBranchEpoch = useRef(0)
  const originSnapshotToken = useRef(0)
  const canonRestore = useRef<ReviewedCanon | null>(null)
  const searchPrefetchBusy = useRef(false)

  const updateBook = useCallback((value: string | null): void => {
    if (bookRef.current !== value) {
      fanficBookEpoch.current += 1
      fanficBranchEpoch.current += 1
      setFanficBranchId(MAIN_FANFIC_BRANCH)
      setFanficBranchIds(value === null
        ? [MAIN_FANFIC_BRANCH]
        : loadFanficBranches(browserFanficBranchesStorage(), value))
    }
    switchBook(value)
  }, [switchBook])

  const selectedBook = useMemo(() => books.find(book => book.id === selectedBookId) ?? null, [books, selectedBookId])
  const selectedChapter = useMemo(
    () => chapters.find(candidate => candidate.id === selectedChapterId) ?? null,
    [chapters, selectedChapterId],
  )

  const refreshLibrary = useCallback(async (): Promise<void> => {
    const token = selectionToken.current
    const next = await loadStatus()
    const libraryBooks = next.ready ? await listBooks() : []
    if (token !== selectionToken.current) return
    setStatus(next)
    setBooks(libraryBooks)
  }, [loadStatus, listBooks])

  // The workspace switch drains twice (before and after freezing the window)
  // and compares the Host revision, so the drain reports it instead of only a
  // boolean.
  useEffect(() => addLeaveGuard(async () => {
    const outcome = await drainCurrent()
    return { ...outcome, coverage: 'editor' as const }
  }), [drainCurrent])

  useEffect(() => {
    void run('init', refreshLibrary)
  }, [refreshLibrary, run])

  useEffect(() => {
    const read = (): void => {
      if (typeof localStorage === 'undefined') return
      setEditorStyle({
        fontSize: Number(localStorage.getItem('magua.editorFontSize') ?? 16),
        lineHeight: Number(localStorage.getItem('magua.editorLineHeight') ?? 1.8),
        fontFamily: readEditorFontFamily(localStorage),
      })
    }
    read()
    window.addEventListener('magua:editor-style', read)
    return () => { window.removeEventListener('magua:editor-style', read) }
  }, [])

  useEffect(() => {
    if (restoredBook.current || status?.ready !== true) return
    restoredBook.current = true
    const target = props.takeReview?.()
    if (target) {
      setReview(target)
      select('review', async token => {
        const requested = books.find(item => item.id === target.bookId)
        if (!requested) throw new Error(t('draftReadFailed'))
        const [rows, loaded] = await Promise.all([
          listChapters(requested.id), readChapter(requested.id, target.chapterId),
        ])
        if (token !== selectionToken.current) return
        if (loaded.bookId !== requested.id || loaded.id !== target.chapterId
          || !rows.some(item => item.bookId === requested.id && item.id === loaded.id)) {
          throw new Error(t('draftReadFailed'))
        }
        updateBook(requested.id)
        setChapters(rows)
        if (typeof localStorage !== 'undefined') localStorage.setItem('magua.selectedBook', requested.id)
        await showChapter(loaded, token, target)
      })
      return
    }
    const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem('magua.selectedBook')
    const book = books.find(item => item.id === stored) ?? books[0]
    if (book === undefined) return
    const resume = stored === book.id && typeof localStorage !== 'undefined'
      ? localStorage.getItem('magua.selectedChapter') : null
    updateBook(book.id)
    installChapter(null)
    if (props.studio) {
      select('chapter', async token => {
        const rows = await listChapters(book.id)
        if (token !== selectionToken.current || bookRef.current !== book.id) return
        setChapters(rows)
        if (typeof localStorage !== 'undefined') localStorage.setItem('magua.selectedBook', book.id)
        const first = rows.find(item => item.id === resume && item.bookId === book.id)
          ?? rows.find(item => item.bookId === book.id)
        if (!first) return
        const loaded = await readChapter(book.id, first.id)
        if (loaded.id !== first.id || loaded.bookId !== book.id) throw new Error(t('chapterTargetChanged'))
        await showChapter(loaded, token)
      })
      return
    }
    const token = selectionToken.current
    void listChapters(book.id).then(
      rows => { if (selectionToken.current === token) setChapters(rows) },
      failure => { if (selectionToken.current === token) setError(messageOf(failure)) },
    )
  }, [status, books, listChapters, updateBook, installChapter])

  const onOpenLibrary = (): void => {
    select('open', async token => {
      const next = await openLibrary(libraryPath.trim())
      const libraryBooks = next.ready ? await listBooks() : []
      if (token !== selectionToken.current) return
      updateBook(null)
      installChapter(null)
      setChapters([])
      setStatus(next)
      setBooks(libraryBooks)
    })
  }

  const showBook = async (book: Book, token: number): Promise<void> => {
    const rows = await listChapters(book.id)
    if (token !== selectionToken.current || !(await flushCurrent()) || token !== selectionToken.current) return
    updateBook(book.id)
    installChapter(null)
    setChapters(rows)
    if (typeof localStorage !== 'undefined') localStorage.setItem('magua.selectedBook', book.id)
  }

  const onCreateBook = (): void => {
    const title = bookTitle.trim()
    if (title === '') return
    select('create-book', async token => {
      const book = await createBook(title)
      const nextBooks = await listBooks()
      if (token !== selectionToken.current) return
      setBookTitle('')
      setBooks(nextBooks)
      await showBook(book, token)
    })
  }

  const onSelectBook = (book: Book): void => {
    select('chapters', token => showBook(book, token))
  }

  const onMoveChapter = async (offset: number): Promise<void> => {
    if (selectedBookId === null || selectedChapter === null) return
    const token = selectionToken.current
    await run('move-chapter', async () => {
      await moveChapter(selectedBookId, selectedChapter.id, offset)
      const next = await listChapters(selectedBookId)
      if (token === selectionToken.current) setChapters(next)
    })
  }

  const toggleTrashPreview = async (item: ChapterTrashEntry): Promise<void> => {
    if (trashPreview[item.chapterId] !== undefined) {
      setTrashPreview(previous => Object.fromEntries(
        Object.entries(previous).filter(([key]) => key !== item.chapterId),
      ))
      return
    }
    const token = selectionToken.current
    await run('trash-preview', async () => {
      const trashed = await readChapterTrash(item.bookId, item.chapterId)
      if (token !== selectionToken.current) return
      const text = trashed.content.length > 500 ? `${trashed.content.slice(0, 500)}…` : trashed.content
      setTrashPreview(previous => ({ ...previous, [item.chapterId]: text }))
    })
  }

  const onDeleteChapter = async (): Promise<void> => {
    if (selectedBookId === null || selectedChapter === null) return
    if (!window.confirm(`${t('deleteChapterConfirm')}「${selectedChapter.title}」？`)) return
    const index = chapters.findIndex(meta => meta.id === selectedChapter.id)
    select('delete-chapter', async token => {
      await deleteChapter(selectedBookId, selectedChapter.id, { keepTrash: trashKeep(), maxTrashAgeDays: trashMaxAge() })
      if (token !== selectionToken.current) return
      installChapter(null)
      const [remaining, nextTrash, nextBooks] = await Promise.all([
        listChapters(selectedBookId), listChapterTrash(selectedBookId), listBooks(),
      ])
      if (token !== selectionToken.current) return
      setChapters(remaining)
      setTrash(nextTrash)
      setBooks(nextBooks)
      const next = remaining[Math.min(Math.max(index, 0), remaining.length - 1)]
      if (next === undefined) return
      const loaded = await readChapter(selectedBookId, next.id)
      if (loaded.id !== next.id) throw new Error(t('chapterTargetChanged'))
      await showChapter(loaded, token)
    })
  }

  const onRestoreChapter = (item: ChapterTrashEntry): void => {
    if (selectedBookId === null || item.bookId !== selectedBookId) return
    select('restore-chapter', async token => {
      const restored = await restoreChapter(selectedBookId, item.chapterId)
      const [rows, nextTrash, libraryBooks] = await Promise.all([
        listChapters(selectedBookId), listChapterTrash(selectedBookId), listBooks(),
      ])
      if (token !== selectionToken.current) return
      if (restored.id !== item.chapterId) throw new Error(t('chapterTargetChanged'))
      setChapters(rows)
      setTrash(nextTrash)
      setBooks(libraryBooks)
      await showChapter(restored, token)
    })
  }

  const onPurgeChapter = (item: ChapterTrashEntry): void => {
    if (selectedBookId === null) return
    if (!window.confirm(`${t('purgeChapterConfirm')}「${item.title}」？`)) return
    const token = selectionToken.current
    void run('purge-chapter', async () => {
      await purgeChapter(selectedBookId, item.chapterId)
      const items = await listChapterTrash(selectedBookId)
      if (token !== selectionToken.current) return
      setTrash(items)
    })
  }

  const onPurgeAllTrash = (): void => {
    if (selectedBookId === null || trash.length === 0) return
    if (!window.confirm(`${t('purgeAllTrashConfirm')}（${String(trash.length)}）`)) return
    const token = selectionToken.current
    void run('purge-trash', async () => {
      await purgeChapterTrash(selectedBookId)
      const items = await listChapterTrash(selectedBookId)
      if (token !== selectionToken.current) return
      setTrash(items)
      setTrashPreview({})
    })
  }

  const onRestoreAllTrash = (): void => {
    if (selectedBookId === null || trash.length === 0) return
    const token = selectionToken.current
    void run('restore-trash', async () => {
      if (!(await flushCurrent()) || token !== selectionToken.current) return
      await restoreChapterTrash(selectedBookId)
      const rows = await listChapters(selectedBookId)
      const items = await listChapterTrash(selectedBookId)
      if (token !== selectionToken.current) return
      setTrash(items)
      setTrashPreview({})
      setChapters(rows)
      await refreshLibrary()
    })
  }

  const onRenameChapter = async (): Promise<void> => {
    if (selectedBookId === null || selectedChapter === null) return
    const title = chapterRenameDraft.trim()
    if (title === '') return
    const token = selectionToken.current
    await run('rename-chapter', async () => {
      const renamed = await renameChapter(selectedBookId, selectedChapter.id, title)
      if (token !== selectionToken.current || chapterRef.current === null) return
      if (renamed.id !== selectedChapter.id || renamed.bookId !== selectedBookId) throw new Error(t('chapterTargetChanged'))
      updateChapter({ ...chapterRef.current, title: renamed.title, updatedAt: renamed.updatedAt })
      setChapters(previous => previous.map(meta => (meta.id === renamed.id
        ? { ...meta, title: renamed.title, updatedAt: renamed.updatedAt }
        : meta)))
      setChapterRenameOpen(false)
      setChapterRenameDraft('')
    })
  }

  const onCreateChapter = (): void => {
    const title = chapterTitle.trim()
    if (title === '' || selectedBookId === null) return
    select('create-chapter', async token => {
      const created = await createChapter(selectedBookId, title)
      const rows = await listChapters(selectedBookId)
      if (token !== selectionToken.current || !(await flushCurrent()) || token !== selectionToken.current) return
      if (created.bookId !== selectedBookId) throw new Error(t('chapterTargetChanged'))
      setChapterTitle('')
      setChapterQuery('')
      setChapterVolume('')
      setChapters(rows)
      installChapter(created)
    })
  }

  const onSelectChapter = (target: ChapterMeta): void => {
    if (selectedBookId === null || selectedBookId !== target.bookId || bookRef.current !== selectedBookId) return
    select('chapter', async token => {
      const loaded = await readChapter(selectedBookId, target.id)
      if (loaded.id !== target.id || loaded.bookId !== selectedBookId) throw new Error(t('chapterTargetChanged'))
      await showChapter(loaded, token)
    })
  }

  const scheduleChapterTypeaheadReset = (): void => {
    const state = chapterTypeahead.current
    if (state.timer !== null) clearTimeout(state.timer)
    state.timer = setTimeout(() => {
      state.text = ''
      state.timer = null
    }, 1200)
  }

  const typeaheadChapter = (key: string): void => {
    const state = chapterTypeahead.current
    state.text += key
    scheduleChapterTypeaheadReset()
    const query = state.text.trim().toLowerCase()
    if (query === '') return
    const ranked = visibleChapters
      .map(item => ({ item, rank: chapterTypeaheadRank(item.title, query) }))
      .filter(entry => entry.rank > 0)
    if (ranked.length === 0) return
    const exact = ranked.filter(entry => entry.rank === 2)
    const candidates = exact.length > 0 ? exact : ranked
    const pinyinQuery = query.replace(/[1-5]/gu, '')
    if (/^[a-z]+$/u.test(pinyinQuery) && candidates.length > 1) return
    const target = candidates[0]?.item
    if (target === undefined) return
    onSelectChapter(target)
    chapterViewportRef.current?.focus()
  }

  const onJumpChapter = (): void => {
    const jump = parseJumpInput(jumpPosition)
    const resolved = jump === null || jump.kind === 'volume' ? undefined : resolveChapterJump(chapters, jump.ordinal)
    const target = jump === null
      ? undefined
      : jump.kind === 'volume'
        ? chapterAtVolume(chapters, jump.ordinal)
        : resolved?.chapter
    if (target !== undefined) {
      setError(null)
      setJumpNote(resolved !== undefined && !resolved.exact ? t('jumpChapterByOrder') : null)
      onSelectChapter(target)
    } else {
      setJumpNote(null)
      setError(t('jumpChapterNotFound'))
    }
  }

  const onOpenCanonChapter = (chapterId: string): void => {
    const target = chapters.find(item => item.id === chapterId)
    if (target === undefined || target.id === selectedChapterId) return
    canonRestore.current = canonCheck
    setError(null)
    onSelectChapter(target)
  }

  const downloadTextFile = (content: string, type: string, fileName: string): void => {
    const url = URL.createObjectURL(new Blob([content], { type }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = fileName
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const canonExportName = (base: string, stamp: string, extension: string): string => (
    `${base.replace(/[\\/:*?"<>|]/gu, '_')}-canon-${stamp}.${extension}`
  )

  const onExportCanon = (): void => {
    if (selectedBook === null || canonCheck === null) return
    const fullBook = canonCheck.fullBook === true
    const chapterTitle = selectedChapter?.title ?? ''
    if (!fullBook && chapterTitle === '') return
    const issues = canonDisplayIssues
    const groups: Array<{ key: string; title?: string; issues: readonly CanonIssue[] }> = fullBook
      ? canonGroups
      : [{ key: 'chapter', title: chapterTitle, issues: canonDisplayIssues }]
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/gu, '-')
    const title = fullBook
      ? `${selectedBook.title} · ${t('canonExportTitle')}`
      : `${selectedBook.title} · ${chapterTitle} · ${t('canonExportTitle')}`
    const lines: string[] = [
      `# ${title}`,
      '',
      `- ${t('canonIssueCountLabel')}: ${String(issues.length)}`,
      `- ${t('canonExportCheckedAt')}: ${canonCheck.checkedAt}`,
    ]
    if (fullBook) lines.splice(2, 0, `- ${t('canonCheckedChaptersLabel')}: ${String(canonCheck.checkedChapters ?? 0)}`)
    if (canonCheck.truncated === true) lines.push(`- ${t('canonTruncated')}`)
    for (const group of groups) {
      lines.push('')
      lines.push(`## ${group.title ?? (group.key === '__entries__' ? t('canonGroupEntries') : group.key)}`)
      for (const issue of group.issues) {
        const severity = issue.severity === 'warning' ? t('canonExportWarning') : t('canonExportInfo')
        const kind = t(CANON_ISSUE_KIND_LABEL[issue.kind])
        lines.push(`- [${severity} · ${kind}] ${issue.message}`)
        if (issue.evidence !== undefined) lines.push(`  - ${t('canonExportEvidence')}: ${issue.evidence}`)
      }
    }
    const markdown = `${lines.join('\n')}\n`
    const name = fullBook ? selectedBook.title : `${selectedBook.title}-${chapterTitle}`
    downloadTextFile(markdown, 'text/markdown;charset=utf-8', canonExportName(name, stamp, 'md'))
  }

  const onExportCanonJson = (): void => {
    if (selectedBook === null || canonCheck === null) return
    const fullBook = canonCheck.fullBook === true
    const chapterTitle = selectedChapter?.title ?? ''
    if (!fullBook && chapterTitle === '') return
    const issues = canonDisplayIssues
    const generatedAt = new Date().toISOString()
    const stamp = generatedAt.slice(0, 16).replace(/[T:]/gu, '-')
    const payload = canonExportDocument({
      bookId: selectedBook.id,
      bookTitle: selectedBook.title,
      fullBook,
      generatedAt,
      chapterTitle,
      filters: { severity: canonSeverityFilter, kind: canonKindFilter },
      check: canonCheck,
      issues,
      ...(selectedChapter === null ? {} : { chapterId: selectedChapter.id }),
      ...(canonCheck.checkedChapters === undefined ? {} : { checkedChapters: canonCheck.checkedChapters }),
    })
    const json = `${JSON.stringify(payload, null, 2)}\n`
    const name = fullBook ? selectedBook.title : `${selectedBook.title}-${chapterTitle}`
    downloadTextFile(json, 'application/json;charset=utf-8', canonExportName(name, stamp, 'json'))
  }

  const onExportBodyResults = (): void => {
    if (selectedBookId === null || bodyResults === null) return
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/gu, '-')
    const payload = {
      bookId: selectedBookId,
      bookTitle: selectedBook?.title ?? '',
      query: bodyResults.query,
      total: bodyResults.total,
      loaded: bodyResults.hits.length,
      truncated: bodyResults.truncated,
      hits: bodyResults.hits,
    }
    const json = `${JSON.stringify(payload, null, 2)}\n`
    const queryPart = bodyResults.query.replace(/[\\/:*?"<>|]/gu, '_').slice(0, 40)
    const name = `${selectedBook?.title ?? 'book'}-search-${queryPart}-${stamp}.json`
    downloadTextFile(json, 'application/json;charset=utf-8', name.replace(/[\\/:*?"<>|]/gu, '_'))
  }

  const onExportBodyResultsMarkdown = (): void => {
    if (selectedBookId === null || bodyResults === null) return
    const markdown = searchExportMarkdown({
      bookTitle: selectedBook?.title ?? '',
      query: bodyResults.query,
      total: bodyResults.total,
      truncated: bodyResults.truncated,
      groups: groupSearchHits(bodyResults.hits),
      labels: {
        title: t('bodySearchExportTitle'),
        query: t('bodySearchQueryLabel'),
        total: t('bodySearchTotalLabel'),
        loaded: t('bodySearchLoadedLabel'),
        truncated: t('bodySearchTruncated'),
        hitUnit: t('bodySearchHitUnit'),
      },
    })
    const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/gu, '-')
    const queryPart = bodyResults.query.replace(/[\\/:*?"<>|]/gu, '_').slice(0, 40)
    const name = `${selectedBook?.title ?? 'book'}-search-${queryPart}-${stamp}.md`
    downloadTextFile(markdown, 'text/markdown;charset=utf-8', name.replace(/[\\/:*?"<>|]/gu, '_'))
  }

  const onExportAllBodyResultsMarkdown = (): void => {
    if (selectedBookId === null || bodyResults === null || bodyExportAllBusy) return
    const queryText = bodyResults.query
    setBodyExportAllBusy(true)
    void (async () => {
      try {
        const result = await searchBookAll(selectedBookId, queryText)
        const markdown = searchExportMarkdown({
          bookTitle: selectedBook?.title ?? '',
          query: queryText,
          total: result.total,
          truncated: result.truncated,
          groups: groupSearchHits(result.hits),
          labels: {
            title: t('bodySearchExportTitle'),
            query: t('bodySearchQueryLabel'),
            total: t('bodySearchTotalLabel'),
            loaded: t('bodySearchLoadedLabel'),
            truncated: result.truncated ? t('bodySearchExportAllTruncated') : t('bodySearchTruncated'),
            hitUnit: t('bodySearchHitUnit'),
          },
        })
        const stamp = new Date().toISOString().slice(0, 16).replace(/[T:]/gu, '-')
        const queryPart = queryText.replace(/[\\/:*?"<>|]/gu, '_').slice(0, 40)
        const name = `${selectedBook?.title ?? 'book'}-search-${queryPart}-all-${stamp}.md`
        downloadTextFile(markdown, 'text/markdown;charset=utf-8', name.replace(/[\\/:*?"<>|]/gu, '_'))
      } catch (failure) {
        setError(messageOf(failure))
      } finally {
        setBodyExportAllBusy(false)
      }
    })()
  }

  const onExportChapter = (): void => {
    if (selectedBookId === null || selectedChapterId === null || selectedBook === null || selectedChapter === null) return
    const token = selectionToken.current
    void (async () => {
      if (!(await flushCurrent()) || token !== selectionToken.current) return
      await run('export-chapter', async () => {
        const markdown = await exportChapter(selectedBookId, selectedChapterId)
        const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = `${selectedBook.title}-${selectedChapter.title}.md`
        anchor.click()
        URL.revokeObjectURL(url)
      })
    })()
  }

  useEffect(() => {
    if (typeof localStorage === 'undefined') return
    setFocusCharacters(loadCharacters(localStorage).filter(character => character.blocked !== true))
  }, [])

  useEffect(() => {
    setSummaryNotice(null)
    setFocusRangeNotice(null)
    setFocusEntries(null)
    setFocusEntriesNotice(null)
  }, [selectedChapterId])

  useEffect(() => {
    if (status?.ready !== true) {
      setMaterials([])
      return
    }
    let live = true
    void listMaterials().then(
      (value) => { if (live) setMaterials(value) },
      () => { if (live) setMaterials([]) },
    )
    return () => { live = false }
  }, [status?.ready, listMaterials])

  const brief = buildPrewriteBrief(selectedChapter?.title ?? null, selectedBookId, materials, {
    protagonist,
    person,
    voice,
    constraints,
  }, canonEntries, content, chapters, selectedChapter?.id ?? '', contextOverrides)
  const personaConfigured = protagonist !== '' || voice !== '' || constraints !== ''
  const contextBundle = compileWritingContext({
    mode: fanfic ? 'fanfic' : 'long-form',
    stage: 'draft',
    goal: selectedChapter?.title ?? '续写',
    title: selectedChapter?.title ?? '',
    content,
    bookId: selectedBookId,
    chapterId: selectedChapter?.id ?? '',
    ...(selectedChapter?.revision === undefined ? {} : { baseRevision: selectedChapter.revision }),
    persona: personaConfigured
      ? { bookId: selectedBookId ?? '', protagonist, person, voice, constraints }
      : null,
    materials,
    canonEntries,
    chapters,
    overrides: contextOverrides,
    budgetTokens: 6000,
  })
  const contextStale = contextBundle.gaps.some(gap => gap.startsWith('summary.stale:'))
  const contextConflict = contextBundle.gaps.some(gap => gap.startsWith('canon.conflict:'))
  const excludedMaterials = materials.filter(material => contextOverrides.materialIds.includes(material.id))
  const excludedCanonEntries = canonEntries.filter(entry => contextOverrides.canonIds.includes(entry.id))
  const includedMaterialIds = new Set(contextOverrides.includeMaterialIds ?? [])
  const trashAgeDays = trashMaxAge()
  const trashAgeHint = trashAgeDays > 0
    ? `${t('chapterTrashAgePrefix')} ${String(trashAgeDays)} ${t('chapterTrashAgeUnit')}`
    : null
  const includedCanonIds = new Set(contextOverrides.includeCanonIds ?? [])
  const includedMaterials = materials.filter(material => includedMaterialIds.has(material.id)
    && !brief.memories.some(item => item.id === material.id)
    && !brief.canon.some(item => item.id === material.id))
  const includedCanonEntries = canonEntries.filter(entry => includedCanonIds.has(entry.id)
    && !brief.canonEntries.some(item => item.id === entry.id))
  const selectedContextIds = new Set([
    ...brief.memories.map(item => item.id),
    ...brief.canon.map(item => item.id),
    ...brief.canonEntries.map(item => item.id),
    ...excludedMaterials.map(item => item.id),
    ...excludedCanonEntries.map(item => item.id),
    ...includedMaterials.map(item => item.id),
    ...includedCanonEntries.map(item => item.id),
  ])
  const materialContextCandidates = materials.filter(material => !selectedContextIds.has(material.id)
    && (selectedBookId === null || material.bookId === null || material.bookId === selectedBookId)
    && material.archived !== true
    && (material.kind === 'memory' || material.kind === 'canon')
    && !material.title.endsWith(' 摘要'))
  const canonContextCandidates = canonEntries.filter(entry => !selectedContextIds.has(entry.id))
  const decision = decisionView(decisions, chapter?.revision)

  useEffect(() => {
    setDecisionNote('')
    setDecisionOptions([])
    setDecisionChoice(null)
    if (selectedBookId === null || selectedChapterId === null) {
      setDecisions([])
      return
    }
    let live = true
    void listDecisions(selectedBookId, selectedChapterId).then(
      (value) => { if (live) setDecisions(value) },
      () => { if (live) setDecisions([]) },
    )
    return () => { live = false }
  }, [selectedBookId, selectedChapterId, listDecisions])

  const addDecisionOption = (): void => {
    setDecisionOptions(previous => previous.length >= 5 ? previous : [...previous, newDecisionOptionDraft()])
  }

  const updateDecisionOption = (key: string, field: 'label' | 'cost' | 'risk', value: string): void => {
    setDecisionOptions(previous => previous.map(option => (option.key === key ? { ...option, [field]: value } : option)))
  }

  const removeDecisionOption = (key: string): void => {
    setDecisionOptions(previous => previous.filter(option => option.key !== key))
    setDecisionChoice(current => (current === key ? null : current))
  }

  const onRecordDecision = (decision: 'approved' | 'rework'): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const drafts = decisionOptions.filter(option => option.label.trim() !== '')
    const chosenIndex = decisionChoice === null
      ? undefined
      : drafts.findIndex(option => option.key === decisionChoice)
    if (drafts.length > 0 && chosenIndex === undefined) {
      setError(t('decisionChooseRequired'))
      return
    }
    void (async () => {
      setDecisionBusy(true)
      setError(null)
      try {
        const options: DecisionOptionInput[] = drafts.map(option => ({
          label: option.label.trim(),
          cost: option.cost.trim(),
          risk: option.risk.trim(),
        }))
        await recordDecision(
          selectedBookId,
          selectedChapterId,
          decision,
          decisionNote.trim(),
          drafts.length === 0 ? undefined : options,
          chosenIndex === undefined || chosenIndex < 0 ? undefined : chosenIndex,
        )
        setDecisions(await listDecisions(selectedBookId, selectedChapterId))
        setDecisionNote('')
        setDecisionOptions([])
        setDecisionChoice(null)
      } catch (failure: unknown) {
        setError(messageOf(failure))
      } finally {
        setDecisionBusy(false)
      }
    })()
  }

  useEffect(() => {
    if (selectedBookId === null || selectedChapterId === null) {
      setReviews([])
      return
    }
    let live = true
    void listReviews(selectedBookId, selectedChapterId).then(
      (value) => {
        if (!live) return
        setReviews(value)
        const current = value.find(item => item.revision === chapter?.revision)
        if (current !== undefined) {
          setPayoff(current.payoff)
          setProse(current.prose)
          setHook(current.hook)
          setReviewNote('')
        }
      },
      () => { if (live) setReviews([]) },
    )
    return () => { live = false }
  }, [selectedBookId, selectedChapterId, chapter?.revision, listReviews])

  useEffect(() => {
    setCommentBody('')
    setCommentQuote('')
    setCommentQuoteOffset(undefined)
    if (selectedBookId === null || selectedChapterId === null) {
      setComments([])
      return
    }
    let live = true
    void listComments(selectedBookId, selectedChapterId).then(
      (value) => { if (live) setComments(value) },
      () => { if (live) setComments([]) },
    )
    return () => { live = false }
  }, [selectedBookId, selectedChapterId, listComments])

  useEffect(() => {
    setContextAddValue('')
    setFocusDraft('')
    if (selectedBookId === null || selectedChapterId === null) {
      setContextOverridesState({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] })
      return
    }
    let live = true
    void getContextOverrides(selectedBookId, selectedChapterId).then(
      (value) => { if (live) { setContextOverridesState(value); setFocusDraft(value.focus ?? '') } },
      () => { if (live) setContextOverridesState({ materialIds: [], canonIds: [], includeMaterialIds: [], includeCanonIds: [] }) },
    )
    return () => { live = false }
  }, [selectedBookId, selectedChapterId, getContextOverrides])

  useEffect(() => {
    if (pendingHit === null || chapter === null || chapter.id !== pendingHit.chapterId) return
    const editor = editorRef.current
    if (editor === null) return
    const range = matchRange(pendingHit.offset, pendingHit.length, content.length)
    editor.focus()
    editor.setSelectionRange(range.start, range.end)
    const maxScroll = Math.max(0, editor.scrollHeight - editor.clientHeight)
    const ratio = content.length === 0 ? 0 : range.start / content.length
    editor.scrollTop = Math.max(0, Math.min(maxScroll, editor.scrollHeight * ratio - editor.clientHeight * 0.35))
    setPendingHit(null)
  }, [pendingHit, chapter, content])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!matchesShortcut(event, paletteShortcut)) return
      event.preventDefault()
      setPaletteOpen(true)
      setPaletteQuery('')
      setPaletteIndex(0)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [paletteShortcut])

  useEffect(() => {
    const refresh = (): void => {
      if (typeof localStorage === 'undefined') return
      setPaletteShortcut(loadPaletteShortcut(localStorage))
      setCommandShortcuts(loadCommandShortcuts(localStorage))
    }
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, refresh)
    return () => { window.removeEventListener(SHORTCUTS_CHANGED_EVENT, refresh) }
  }, [])

  const currentReview = reviews.find(item => item.revision === chapter?.revision)
  const reviewAverage = currentReview === undefined
    ? null
    : ((currentReview.payoff + currentReview.prose + currentReview.hook) / 3).toFixed(1)
  const personaSet = protagonist !== '' || voice !== '' || constraints !== ''
  const personaHint = personaSet ? personaWarning(person, chapter?.content ?? '') : null
  const canonCovered = canonCoverage(canonEntries, chapter?.content ?? '')

  const onQuoteSelection = (): void => {
    const editor = editorRef.current
    if (editor === null) return
    const start = editor.selectionStart
    const end = editor.selectionEnd
    if (end <= start) {
      setError(t('commentQuoteEmpty'))
      return
    }
    setCommentQuote(editor.value.slice(start, end).trim().slice(0, 300))
    setCommentQuoteOffset(start)
    setCommentOpen(true)
  }

  const onAddComment = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const body = commentBody.trim()
    if (body === '') {
      setError(t('commentEmpty'))
      return
    }
    void (async () => {
      setCommentBusy(true)
      setError(null)
      try {
        await addComment(
          selectedBookId,
          selectedChapterId,
          body,
          commentQuote === '' ? undefined : commentQuote,
          commentQuote === '' ? undefined : commentQuoteOffset,
        )
        setComments(await listComments(selectedBookId, selectedChapterId))
        setCommentBody('')
        setCommentQuote('')
        setCommentQuoteOffset(undefined)
      } catch (failure: unknown) {
        setError(messageOf(failure))
      } finally {
        setCommentBusy(false)
      }
    })()
  }

  const onDeleteComment = (commentId: string): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    void (async () => {
      setError(null)
      try {
        await deleteComment(selectedBookId, commentId)
        setComments(await listComments(selectedBookId, selectedChapterId))
      } catch (failure: unknown) {
        setError(messageOf(failure))
      }
    })()
  }

  const onAddIncludedContext = (value: string): void => {
    if (selectedBookId === null || selectedChapterId === null || value === '') return
    const [kind, id] = value.split(':', 2)
    if (id === undefined) return
    if (kind === 'm') {
      const materialIds = contextOverrides.materialIds.filter(item => item !== id)
      const includeMaterialIds = [...new Set([...(contextOverrides.includeMaterialIds ?? []), id])]
      void setContextOverrides(selectedBookId, selectedChapterId, {
        materialIds,
        canonIds: contextOverrides.canonIds,
        includeMaterialIds,
        includeCanonIds: contextOverrides.includeCanonIds ?? [],
      }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
      return
    }
    if (kind === 'c') {
      const canonIds = contextOverrides.canonIds.filter(item => item !== id)
      const includeCanonIds = [...new Set([...(contextOverrides.includeCanonIds ?? []), id])]
      void setContextOverrides(selectedBookId, selectedChapterId, {
        materialIds: contextOverrides.materialIds,
        canonIds,
        includeMaterialIds: contextOverrides.includeMaterialIds ?? [],
        includeCanonIds,
      }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
    }
  }

  const onSaveFocus = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const focus = focusDraft.trim()
    if ((contextOverrides.focus ?? '') === focus) return
    void setContextOverrides(selectedBookId, selectedChapterId, { focus }).then(
      (value) => {
        setContextOverridesState(value)
        setFocusDraft(value.focus ?? '')
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    )
  }

  const onCaptureFocusExcerpt = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const editor = editorRef.current
    const start = editor?.selectionStart ?? 0
    const end = editor?.selectionEnd ?? 0
    const excerpt = editor === null || end <= start ? '' : content.slice(start, end).trim()
    if (excerpt === '') {
      setError(t('briefFocusExcerptNoSelection'))
      return
    }
    void setContextOverrides(selectedBookId, selectedChapterId, { focusExcerpt: excerpt }).then(
      (value) => { setContextOverridesState(value) },
      (failure: unknown) => { setError(messageOf(failure)) },
    )
  }

  const onClearFocusExcerpt = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    void setContextOverrides(selectedBookId, selectedChapterId, { focusExcerpt: '' }).then(
      (value) => { setContextOverridesState(value) },
      (failure: unknown) => { setError(messageOf(failure)) },
    )
  }

  const onApplyFocusRange = (scope: 'count' | 'volume' | 'toEnd'): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const focus = focusDraft.trim()
    let throughChapterId: string | undefined
    if (scope === 'volume') {
      const index = chapters.findIndex(chapter => chapter.id === selectedChapterId)
      const volume = index < 0 ? undefined : chapters[index]?.volume
      if (volume === undefined) {
        setError(t('briefFocusScopeNoVolume'))
        return
      }
      let last = index
      for (let next = index + 1; next < chapters.length; next += 1) {
        if (chapters[next]?.volume !== volume) break
        last = next
      }
      throughChapterId = chapters[last]?.id
      if (throughChapterId === undefined) return
    } else if (scope === 'toEnd') {
      throughChapterId = chapters[chapters.length - 1]?.id
      if (throughChapterId === undefined) return
    }
    const count = scope === 'count' ? Number(focusRangeCount) : undefined
    if (count !== undefined && (!Number.isInteger(count) || count < 1)) {
      setError(t('briefFocusScopeInvalid'))
      return
    }
    setFocusRangeBusy(true)
    setFocusRangeNotice(null)
    void setContextFocusRange(selectedBookId, selectedChapterId, throughChapterId === undefined
      ? { focus, count: count ?? 1 }
      : { focus, throughChapterId }).then(
      (result) => {
        setFocusRangeBusy(false)
        setFocusRangeNotice(t('briefFocusScopeApplied'))
        setFocusDraft(result.focus ?? '')
        setContextOverridesState((previous) => {
          const { focus: _current, ...rest } = previous
          return result.focus === undefined ? rest : { ...rest, focus: result.focus }
        })
      },
      (failure: unknown) => {
        setFocusRangeBusy(false)
        setError(messageOf(failure))
      },
    )
  }

  const loadFocusEntries = (scope: 'count' | 'volume' | 'volumeFromStart'): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const index = chapters.findIndex(chapter => chapter.id === selectedChapterId)
    if (index < 0) return
    let targets: ChapterMeta[]
    if (scope === 'volumeFromStart') {
      const volume = chapters[index]?.volume
      if (volume === undefined) {
        setError(t('briefFocusScopeNoVolume'))
        return
      }
      let first = index
      for (let previous = index - 1; previous >= 0; previous -= 1) {
        if (chapters[previous]?.volume !== volume) break
        first = previous
      }
      targets = chapters.slice(first, index + 1)
    } else if (scope === 'volume') {
      const volume = chapters[index]?.volume
      if (volume === undefined) {
        setError(t('briefFocusScopeNoVolume'))
        return
      }
      let last = index
      for (let next = index + 1; next < chapters.length; next += 1) {
        if (chapters[next]?.volume !== volume) break
        last = next
      }
      targets = chapters.slice(index, last + 1)
    } else {
      const count = Number(focusRangeCount)
      if (!Number.isInteger(count) || count < 1) {
        setError(t('briefFocusScopeInvalid'))
        return
      }
      targets = chapters.slice(index, index + count)
    }
    if (targets.length > 200) {
      setError(t('briefFocusEntriesTooMany'))
      return
    }
    setFocusEntriesScope(scope)
    setFocusEntriesNotice(null)
    setFocusEntriesBusy(true)
    void Promise.all(targets.map(async (chapter) => {
      const value = await getContextOverrides(selectedBookId, chapter.id)
      return { chapterId: chapter.id, title: chapter.title, focus: value.focus ?? '' }
    })).then(
      (value) => {
        focusEntriesBaseline.current = JSON.stringify(value)
        setFocusEntries(value)
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { setFocusEntriesBusy(false) })
  }

  const onOpenFocusEntries = (): void => {
    loadFocusEntries('count')
  }

  const focusEntriesDirty = (): boolean => focusEntries !== null
    && focusEntriesBaseline.current !== null
    && JSON.stringify(focusEntries) !== focusEntriesBaseline.current

  const focusEntriesDiscard = (): boolean => !focusEntriesDirty()
    || window.confirm(t('briefFocusEntriesDiscard'))

  const closeFocusEntries = (): void => {
    if (!focusEntriesDiscard()) return
    focusEntriesBaseline.current = null
    focusEntriesRestore.current = true
    setFocusEntries(null)
  }

  const switchFocusEntriesScope = (scope: 'count' | 'volume' | 'volumeFromStart'): void => {
    if (scope === focusEntriesScope) return
    if (!focusEntriesDiscard()) return
    loadFocusEntries(scope)
  }

  const focusEntriesOpen = focusEntries !== null
  useEffect(() => {
    if (!focusEntriesOpen) {
      if (focusEntriesRestore.current) {
        focusEntriesRestore.current = false
        focusEntriesTriggerRef.current?.focus()
      }
      return
    }
    const dialog = focusEntriesDialogRef.current
    if (dialog === null) return
    const firstInput = dialog.querySelector<HTMLInputElement>('input')
    const firstFocusable = dialog.querySelector<HTMLElement>('button, input, select, textarea')
    ;(firstInput ?? firstFocusable)?.focus()
  }, [focusEntriesOpen])

  useEffect(() => {
    if (!focusEntriesOpen) return
    const dialog = focusEntriesDialogRef.current
    if (dialog === null || typeof document === 'undefined') return
    const changed: HTMLElement[] = []
    let node: HTMLElement | null = dialog
    while (node !== null && node !== document.body) {
      const parent: HTMLElement | null = node.parentElement
      if (parent !== null) {
        for (const sibling of parent.children) {
          if (sibling === node || sibling.hasAttribute('inert')) continue
          sibling.setAttribute('inert', '')
          if (sibling instanceof HTMLElement) changed.push(sibling)
        }
      }
      node = parent
    }
    return () => {
      for (const element of changed) element.removeAttribute('inert')
    }
  }, [focusEntriesOpen])

  const onSaveFocusEntries = (): void => {
    if (selectedBookId === null || focusEntries === null) return
    setFocusEntriesBusy(true)
    setFocusEntriesNotice(null)
    void setContextFocusEntries(selectedBookId, {
      entries: focusEntries.map(entry => ({ chapterId: entry.chapterId, focus: entry.focus })),
    }).then(
      () => {
        focusEntriesBaseline.current = null
        focusEntriesRestore.current = true
        setFocusEntries(null)
        setFocusEntriesNotice(t('briefFocusEntriesSaved'))
        if (selectedChapterId !== null) {
          void getContextOverrides(selectedBookId, selectedChapterId).then(
            (value) => {
              setContextOverridesState(value)
              setFocusDraft(value.focus ?? '')
            },
            (failure: unknown) => { setError(messageOf(failure)) },
          )
        }
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { setFocusEntriesBusy(false) })
  }

  const refreshFocusCharacters = (): void => {
    if (typeof localStorage === 'undefined') return
    setFocusCharacters(loadCharacters(localStorage).filter(character => character.blocked !== true))
  }

  const onAddFocusCharacter = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const character = focusCharacters.find(item => item.id === focusCharacterId)
    if (character === undefined) return
    const next = appendFocusCharacter(focusDraft, character.name, focusRole === 'primary')
    setFocusCharacterId('')
    if (next === focusDraft) return
    setFocusDraft(next)
    void setContextOverrides(selectedBookId, selectedChapterId, { focus: next }).then(
      (value) => {
        setContextOverridesState(value)
        setFocusDraft(value.focus ?? '')
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    )
  }

  const onRemoveIncludedMaterial = (materialId: string): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    void setContextOverrides(selectedBookId, selectedChapterId, {
      includeMaterialIds: (contextOverrides.includeMaterialIds ?? []).filter(id => id !== materialId),
    }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
  }

  const onRemoveIncludedCanon = (canonId: string): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    void setContextOverrides(selectedBookId, selectedChapterId, {
      includeCanonIds: (contextOverrides.includeCanonIds ?? []).filter(id => id !== canonId),
    }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
  }

  const onToggleContextMaterial = (materialId: string): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const excluded = contextOverrides.materialIds.includes(materialId)
    const materialIds = excluded
      ? contextOverrides.materialIds.filter(id => id !== materialId)
      : [...contextOverrides.materialIds, materialId]
    void setContextOverrides(selectedBookId, selectedChapterId, {
      materialIds,
      canonIds: contextOverrides.canonIds,
      includeMaterialIds: (contextOverrides.includeMaterialIds ?? []).filter(id => id !== materialId),
      includeCanonIds: contextOverrides.includeCanonIds ?? [],
    }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
  }

  const onToggleContextCanon = (canonId: string): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    const excluded = contextOverrides.canonIds.includes(canonId)
    const canonIds = excluded
      ? contextOverrides.canonIds.filter(id => id !== canonId)
      : [...contextOverrides.canonIds, canonId]
    void setContextOverrides(selectedBookId, selectedChapterId, {
      materialIds: contextOverrides.materialIds,
      canonIds,
      includeMaterialIds: contextOverrides.includeMaterialIds ?? [],
      includeCanonIds: (contextOverrides.includeCanonIds ?? []).filter(id => id !== canonId),
    }).then(setContextOverridesState, (failure: unknown) => { setError(messageOf(failure)) })
  }

  const onRateChapter = (): void => {
    if (selectedBookId === null || selectedChapterId === null) return
    void (async () => {
      setReviewBusy(true)
      setError(null)
      try {
        await rateChapter(selectedBookId, selectedChapterId, payoff, prose, hook, reviewNote.trim())
        setReviews(await listReviews(selectedBookId, selectedChapterId))
        setReviewNote('')
      } catch (failure: unknown) {
        setError(messageOf(failure))
      } finally {
        setReviewBusy(false)
      }
    })()
  }

  useEffect(() => {
    setPersonaSaved(false)
    if (selectedBookId === null) return
    let live = true
    void getPersona(selectedBookId).then(
      (value) => {
        if (!live) return
        setProtagonist(value?.protagonist ?? '')
        setPerson(value?.person ?? 'third-limited')
        setVoice(value?.voice ?? '')
        setConstraints(value?.constraints ?? '')
      },
      () => {},
    )
    return () => { live = false }
  }, [selectedBookId, getPersona])

  const onSavePersona = (): void => {
    if (selectedBookId === null) return
    void (async () => {
      setPersonaBusy(true)
      setError(null)
      try {
        await savePersona(selectedBookId, {
          protagonist: protagonist.trim(),
          person,
          voice: voice.trim(),
          constraints: constraints.trim(),
        })
        setPersonaSaved(true)
      } catch (failure: unknown) {
        setError(messageOf(failure))
      } finally {
        setPersonaBusy(false)
      }
    })()
  }

  useEffect(() => {
    if (selectedBookId === null) {
      setCanonEntries([])
      return
    }
    let live = true
    void listCanon(selectedBookId).then(
      (value) => { if (live) setCanonEntries(value) },
      () => { if (live) setCanonEntries([]) },
    )
    return () => { live = false }
  }, [selectedBookId, listCanon])

  useEffect(() => {
    const token = ++originSnapshotToken.current
    if (selectedBookId === null || !fanfic) {
      setOriginSnapshotState(null)
      return
    }
    const bookId = selectedBookId
    setOriginSnapshotState({ bookId, status: 'loading', snapshot: null })
    void getOriginSnapshot(bookId).then(
      (snapshot) => {
        if (token !== originSnapshotToken.current || bookRef.current !== bookId) return
        setOriginSnapshotState({ bookId, status: 'ready', snapshot })
      },
      () => {
        if (token !== originSnapshotToken.current || bookRef.current !== bookId) return
        setOriginSnapshotState({ bookId, status: 'error', snapshot: null })
      },
    )
  }, [selectedBookId, getOriginSnapshot, fanfic])

  useEffect(() => {
    const token = ++canonExceptionsToken.current
    if (selectedBookId === null) {
      setCanonExceptions([])
      return
    }
    const bookId = selectedBookId
    let live = true
    setCanonExceptions([])
    void listCanonExceptions(bookId).then(
      (items) => {
        if (live && token === canonExceptionsToken.current && bookRef.current === bookId) {
          setCanonExceptions(items)
        }
      },
      (failure: unknown) => {
        if (live && token === canonExceptionsToken.current && bookRef.current === bookId) {
          setCanonExceptions([])
          setError(messageOf(failure))
        }
      },
    )
    return () => { live = false }
  }, [selectedBookId, listCanonExceptions])

  const onFanficBranchChange = (id: string): void => {
    if (fanficBranches.includes(id)) setFanficBranchId(id)
  }

  /**
   * Apply the book-wide exception list returned by a write. A response for a
   * branch or book that is no longer current never becomes the current view's
   * success; a same-book response may still update the shared list when nothing
   * else reloaded exceptions in the meantime.
   */
  const settleCanonExceptions = (
    bookId: string,
    bookEpoch: number,
    branchEpoch: number,
    exceptionsToken: number,
    exceptions: CanonException[],
  ): boolean => {
    if (bookRef.current !== bookId || fanficBookEpoch.current !== bookEpoch) return false
    const branchCurrent = fanficBranchEpoch.current === branchEpoch
    if (!branchCurrent && canonExceptionsToken.current !== exceptionsToken) return false
    canonExceptionsToken.current += 1
    setCanonExceptions(exceptions)
    return branchCurrent
  }

  const onDecideCanonException = async (
    issue: CanonIssue,
    reason: string,
    decision: CanonExceptionDecision,
  ): Promise<boolean> => {
    const target = canonCheck?.target
    if (!canonCheck || !target || canonChecking || !canonCheck.issues.includes(issue)
      || target.bookId !== bookRef.current || target.branchId !== currentFanficBranch) return false
    const { bookId, branchId } = target
    const bookEpoch = fanficBookEpoch.current
    const branchEpoch = fanficBranchEpoch.current
    const exceptionsToken = canonExceptionsToken.current
    const chapterId = issue.chapterId
    const chapterRevision = chapterId === undefined ? undefined : target.chapterRevisions[chapterId]
    if (chapterId !== undefined && chapterRevision === undefined) return false
    const input: RecordCanonExceptionInput = {
      ...(canonCheck.source ? { source: canonCheck.source } : {}),
      issue,
      branchId,
      decision,
      reason: reason.trim(),
      at: new Date().toISOString(),
      ...(chapterRevision === undefined ? {} : { chapterRevision }),
    }
    setError(null)
    try {
      const result = await recordCanonException(bookId, input)
      return settleCanonExceptions(bookId, bookEpoch, branchEpoch, exceptionsToken, result.exceptions)
    } catch (failure: unknown) {
      if (bookRef.current === bookId && fanficBookEpoch.current === bookEpoch && fanficBranchEpoch.current === branchEpoch) {
        setError(messageOf(failure))
      }
      return false
    }
  }

  const onRevokeCanonException = async (id: string): Promise<boolean> => {
    if (selectedBookId === null) return false
    const bookId = selectedBookId
    const bookEpoch = fanficBookEpoch.current
    const branchEpoch = fanficBranchEpoch.current
    const exceptionsToken = canonExceptionsToken.current
    setError(null)
    try {
      const exceptions = await revokeCanonException(bookId, id)
      return settleCanonExceptions(bookId, bookEpoch, branchEpoch, exceptionsToken, exceptions)
    } catch (failure: unknown) {
      if (bookRef.current === bookId && fanficBookEpoch.current === bookEpoch && fanficBranchEpoch.current === branchEpoch) {
        setError(messageOf(failure))
      }
      return false
    }
  }

  const onSubmitCanon = (): void => {
    if (selectedBookId === null || canonName.trim() === '') return
    void (async () => {
      setCanonBusy(true)
      setError(null)
      try {
        const aliases = canonAliases.split(/[,，]/u).map(item => item.trim()).filter(item => item !== '')
        const constraints = canonKind === 'entity' ? canonConstraints.trim() : ''
        if (canonEditingId === null) {
          await addCanon(selectedBookId, canonKind, canonName.trim(), canonDetail.trim(), aliases, constraints)
        } else {
          await updateCanon(selectedBookId, canonEditingId, canonKind, canonName.trim(), canonDetail.trim(), aliases, constraints)
        }
        setCanonEntries(await listCanon(selectedBookId))
        recheckCanonAfterSourceChange()
        setCanonEditingId(null)
        setCanonName('')
        setCanonDetail('')
        setCanonAliases('')
        setCanonConstraints('')
      } catch (failure: unknown) {
        setError(messageOf(failure))
      } finally {
        setCanonBusy(false)
      }
    })()
  }

  const onEditCanon = (entry: CanonEntry): void => {
    setCanonEditingId(entry.id)
    setCanonKind(entry.kind)
    setCanonName(entry.name)
    setCanonDetail(entry.detail)
    setCanonAliases((entry.aliases ?? []).join('，'))
    setCanonConstraints(entry.constraints ?? '')
    setCanonOpen(true)
  }

  const onCancelCanonEdit = (): void => {
    setCanonEditingId(null)
    setCanonName('')
    setCanonDetail('')
    setCanonAliases('')
    setCanonConstraints('')
  }

  const onDeleteCanon = (entryId: string): void => {
    if (selectedBookId === null) return
    void (async () => {
      setError(null)
      try {
        await deleteCanon(selectedBookId, entryId)
        setCanonEntries(await listCanon(selectedBookId))
        recheckCanonAfterSourceChange()
      } catch (failure: unknown) {
        setError(messageOf(failure))
      }
    })()
  }

  const runCanonCheck = (scope: 'chapter' | 'book'): void => {
    const branchId = currentFanficBranch
    if (selectedBookId === null) return
    if (scope === 'chapter' && selectedChapter === null) return
    const bookId = selectedBookId
    const chapterId = scope === 'chapter' ? selectedChapter?.id ?? null : null
    const token = ++canonCheckToken.current
    setCanonChecking(true)
    setCanonCheckScope(scope)
    setError(null)
    const isRealBranch = currentRealFanficBranch !== null
    const pending = isRealBranch
      ? chapterId === null
        ? checkFanficBranchCanon(bookId, branchId)
        : checkFanficBranchCanon(bookId, branchId, chapterId)
      : chapterId === null
        ? checkCanon(bookId)
        : checkCanon(bookId, chapterId)
    void pending.then(
      (result) => {
        if (token !== canonCheckToken.current) return
        const source = result.source
        if (source && (source.bookId !== bookId || source.branchId !== (isRealBranch ? branchId : MAIN_FANFIC_BRANCH)
          || source.chapterId !== (chapterId ?? undefined)
          || source.branchRevision !== currentRealFanficBranch?.draftRevision)) return
        const checked: ReviewedCanon = {
          ...result,
          target: { bookId, branchId, chapterRevisions: source?.chapterRevisions ?? chapterRevisions },
        }
        if (scope === 'book') canonLatest.current = checked
        setCanonCheck(checked)
        setCanonHistoryView(null)
        setCanonCollapsed(new Set())
        if (scope === 'book' && !isRealBranch && typeof localStorage !== 'undefined') {
          const entry: CanonHistoryEntry = {
            id: result.checkedAt,
            checkedAt: result.checkedAt,
            checkedChapters: result.checkedChapters ?? 0,
            checkedEntries: result.checkedEntries,
            truncated: result.truncated === true,
            issues: result.issues,
          }
          setCanonHistory(saveCanonHistory(localStorage, bookId, entry))
        }
      },
      (failure: unknown) => {
        if (token === canonCheckToken.current) setError(messageOf(failure))
      },
    ).finally(() => {
      if (token === canonCheckToken.current) {
        setCanonChecking(false)
        setCanonCheckScope(null)
      }
    })
  }

  const onCheckCanon = (): void => { runCanonCheck('chapter') }
  const onCheckCanonBook = (): void => { runCanonCheck('book') }

  // Retire both pending and completed checks on every effective source transition.
  // A deleted branch can fall back to main without a selection event.
  const recheckCanonAfterSourceChange = (): void => {
    const scope = canonChecking ? canonCheckScope : canonCheck && (canonCheck.fullBook ? 'book' : 'chapter')
    fanficBranchEpoch.current += 1
    canonRestore.current = null
    invalidateCanon()
    canonLatest.current = null
    setCanonHistoryView(null)
    if (scope) runCanonCheck(scope)
  }
  const scanIdentity = JSON.stringify([currentFanficBranch, currentRealFanficBranch?.draftRevision,
    currentRealFanficBranch ? null : selectedChapter?.revision])
  const previousScan = useRef({ book: selectedBookId, chapter: selectedChapterId, identity: scanIdentity })
  useLayoutEffect(() => {
    const previous = previousScan.current
    previousScan.current = { book: selectedBookId, chapter: selectedChapterId, identity: scanIdentity }
    if (previous.book === selectedBookId && previous.chapter === selectedChapterId
      && previous.identity !== scanIdentity) recheckCanonAfterSourceChange()
  })

  const onViewCanonHistory = (entry: CanonHistoryEntry): void => {
    setCanonCheck({
      issues: [...entry.issues],
      checkedEntries: entry.checkedEntries,
      checkedAt: entry.checkedAt,
      checkedChapters: entry.checkedChapters,
      fullBook: true,
      truncated: entry.truncated,
    })
    setCanonHistoryView(entry.id)
    setCanonHistoryOpen(false)
    setCanonCollapsed(new Set())
  }

  const onBackToLatestCanon = (): void => {
    if (canonLatest.current !== null) setCanonCheck(canonLatest.current)
    setCanonHistoryView(null)
  }

  const onSearchBody = (): void => {
    if (selectedBookId === null) return
    const query = chapterQuery.trim()
    if (query === '') {
      setError(t('bodySearchEmpty'))
      return
    }
    setBodySearching(true)
    setBodyResults(null)
    setBodyMoreBusy(false)
    setSearchStepBusy(false)
    setSearchSession(null)
    setError(null)
    void searchBook(selectedBookId, query, 50, 0).then(
      (result) => { setBodyResults(result) },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { setBodySearching(false) })
  }

  const onLoadMoreBody = (): void => {
    if (selectedBookId === null || bodyResults === null || bodyMoreBusy) return
    const offset = bodyResults.hits.length
    setBodyMoreBusy(true)
    setError(null)
    void searchBook(selectedBookId, bodyResults.query, 50, offset).then(
      (next) => {
        setBodyResults((previous) => {
          if (previous === null) return next
          const seen = new Set<string>()
          const hits = [...previous.hits, ...next.hits].filter((hit) => {
            const key = `${hit.chapterId}:${String(hit.offset)}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
          return { ...next, hits }
        })
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { setBodyMoreBusy(false) })
  }

  const showSearchHit = (session: SearchSession): void => {
    const hit = session.hits[session.index]
    const target = hit === undefined ? undefined : chapters.find(item => item.id === hit.chapterId)
    if (hit === undefined || target === undefined) return
    setSearchSession(session)
    setPendingHit({ chapterId: hit.chapterId, offset: hit.offset, length: session.length })
    if (hit.chapterId !== selectedChapterId) onSelectChapter(target)
  }

  const prefetchSearchPage = (session: SearchSession): void => {
    if (selectedBookId === null || searchPrefetchBusy.current) return
    if (session.hits.length >= session.total) return
    searchPrefetchBusy.current = true
    void searchBook(selectedBookId, session.query, 50, session.hits.length).then(
      (page) => {
        setSearchSession((current) => {
          if (current === null || current.query !== session.query) return current
          const seen = new Set(current.hits.map(hit => `${hit.chapterId}:${String(hit.offset)}`))
          const appended = page.hits.filter((hit) => {
            const key = `${hit.chapterId}:${String(hit.offset)}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
          })
          return appended.length === 0
            ? current
            : { ...current, hits: [...current.hits, ...appended], total: page.total }
        })
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { searchPrefetchBusy.current = false })
  }

  const maybePrefetchSearchPage = (session: SearchSession): void => {
    if (session.index >= session.hits.length - 10) prefetchSearchPage(session)
  }

  const onOpenSearchHit = (hit: BookSearchHit): void => {
    const hits = bodyResults?.hits ?? [hit]
    const index = Math.max(
      hits.findIndex(item => item.chapterId === hit.chapterId && item.offset === hit.offset),
      0,
    )
    const session: SearchSession = {
      hits,
      index,
      length: Math.max(bodyResults?.query.length ?? 1, 1),
      query: bodyResults?.query ?? '',
      total: bodyResults?.total ?? hits.length,
    }
    setBodyResults(null)
    showSearchHit(session)
    maybePrefetchSearchPage(session)
  }

  const onSearchMatchStep = (delta: number): void => {
    if (searchSession === null || selectedBookId === null || searchStepBusy) return
    const step = searchStep(searchSession.index, searchSession.hits.length, searchSession.total, delta)
    if (step.kind === 'none') return
    if (step.kind === 'hit') {
      const nextSession = { ...searchSession, index: step.index }
      showSearchHit(nextSession)
      if (delta > 0) maybePrefetchSearchPage(nextSession)
      return
    }
    setSearchStepBusy(true)
    void searchBook(selectedBookId, searchSession.query, 50, step.offset).then(
      (page) => {
        const seen = new Set(searchSession.hits.map(hit => `${hit.chapterId}:${String(hit.offset)}`))
        const appended = page.hits.filter((hit) => {
          const key = `${hit.chapterId}:${String(hit.offset)}`
          if (seen.has(key)) return false
          seen.add(key)
          return true
        })
        if (appended.length === 0) return
        showSearchHit({
          ...searchSession,
          hits: [...searchSession.hits, ...appended],
          index: searchSession.hits.length,
          total: page.total,
        })
      },
      (failure: unknown) => { setError(messageOf(failure)) },
    ).finally(() => { setSearchStepBusy(false) })
  }

  const onSummarizeChapter = (): void => {
    if (selectedBookId === null || selectedChapterId === null || selectedChapter === null) return
    const token = selectionToken.current
    void (async () => {
      if (!(await flushCurrent()) || token !== selectionToken.current) return
      await run('summarize-chapter', async () => {
        const summary = await summarizeChapter(selectedBookId, selectedChapterId, modelSelection)
        await saveMemory(`${selectedChapter.title} 摘要`, summary, selectedBookId)
        setMaterials(await listMaterials())
        setSummaryNotice(t('summarySaved'))
      })
    })()
  }

  const revisionSourceLabel = (source: RevisionRecord['source']): string => {
    if (source === 'author') return t('revisionSourceAuthor')
    if (source === 'agent') return t('revisionSourceAgent')
    if (source === 'undo') return t('revisionSourceUndo')
    if (source === 'redo') return t('revisionSourceRedo')
    return t('revisionSourceImport')
  }

  if (status === null) {
    return <div className={css.page}><p className={css.muted}>{error ?? t('loading')}</p></div>
  }

  const paletteCommands: Array<{
    id: string
    label: string
    keywords?: string[]
    disabled?: boolean
    plugin?: boolean
    run: () => void
  }> = [
    { id: 'save', label: t('save'), keywords: ['save', 'baocun', 'bc'], disabled: selectedChapter === null || busy !== null, run: onSave },
    { id: 'export', label: t('exportChapter'), keywords: ['export', 'markdown', 'daochu', 'daochubenzhang', 'dc', 'dcbz'], disabled: selectedChapter === null, run: onExportChapter },
    { id: 'summary', label: t('summarizeChapter'), keywords: ['summary', 'zhaiyao', 'shengchengzhaiyao', 'zy', 'sczy'], disabled: selectedChapter === null, run: onSummarizeChapter },
    {
      id: 'check',
      label: t('localCheck'),
      keywords: ['check', 'prose', 'jiancha', 'bendijiancha', 'jc', 'bdjc'],
      disabled: selectedChapter === null,
      run: () => { setCheckIssues(checkProse(content)) },
    },
    {
      id: 'undo',
      label: t('undoAgentChange'),
      keywords: ['undo', 'chexiao', 'cx'],
      disabled: undo?.canUndo !== true,
      run: () => { onUndoAgent(1) },
    },
    {
      id: 'redo',
      label: t('redoAgentChange'),
      keywords: ['redo', 'zhongzuo', 'zz'],
      disabled: redo?.canRedo !== true,
      run: onRedoAgent,
    },
    {
      id: 'previous',
      label: t('previousChapter'),
      keywords: ['previous', 'shangyizhang', 'syz'],
      disabled: currentPosition.previous === undefined,
      run: () => { if (currentPosition.previous !== undefined) onSelectChapter(currentPosition.previous) },
    },
    {
      id: 'next',
      label: t('nextChapter'),
      keywords: ['next', 'xiayizhang', 'xyz'],
      disabled: currentPosition.next === undefined,
      run: () => { if (currentPosition.next !== undefined) onSelectChapter(currentPosition.next) },
    },
    {
      id: 'jump',
      label: t('jumpChapter'),
      keywords: ['position', 'chapter', 'tiaozhuan', 'tz'],
      run: () => { jumpInputRef.current?.focus() },
    },
    {
      id: 'search',
      label: t('bodySearch'),
      keywords: ['search', 'find', 'sousuo', 'zhengwensousuo', 'ss', 'zwss'],
      disabled: selectedChapterId === null,
      run: () => { chapterSearchRef.current?.focus(); chapterSearchRef.current?.select() },
    },
    {
      id: 'editor',
      label: t('focusEditor'),
      keywords: ['editor', 'focus', 'bianjiqi', 'jujiao', 'bjq', 'jj'],
      disabled: selectedChapterId === null,
      run: () => { editorRef.current?.focus() },
    },
    ...pluginPalette.map(command => ({
      id: `plugin:${command.id}`,
      label: command.label(),
      ...(command.keywords === undefined ? {} : { keywords: [...command.keywords] }),
      plugin: true,
      run: command.run,
    })),
  ]
  const filteredPalette = filterPaletteCommands(paletteCommands, paletteQuery)
  const paletteSafeIndex = filteredPalette.length === 0
    ? 0
    : Math.min(paletteIndex, filteredPalette.length - 1)
  const selectedChapterIndex = selectedChapter === null
    ? -1
    : chapters.findIndex(meta => meta.id === selectedChapter.id)
  const bodyGroups = bodyResults === null ? [] : groupSearchHits(bodyResults.hits)
  const onChapterViewportKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (visibleChapters.length === 0) return
    if (chapterComposing.current || event.nativeEvent.isComposing) return
    const current = selectedChapterId === null
      ? -1
      : visibleChapters.findIndex(item => item.id === selectedChapterId)
    let next: number | null = null
    if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      typeaheadChapter(event.key)
      return
    }
    if (event.key === 'Backspace') {
      const state = chapterTypeahead.current
      if (state.text === '') return
      event.preventDefault()
      state.text = state.text.slice(0, -1)
      scheduleChapterTypeaheadReset()
      return
    }
    if (event.key === 'Escape') {
      chapterTypeahead.current.text = ''
      return
    }
    if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = visibleChapters.length - 1
    else if (event.key === 'ArrowDown') next = current < 0 ? 0 : Math.min(current + 1, visibleChapters.length - 1)
    else if (event.key === 'ArrowUp') next = current < 0 ? visibleChapters.length - 1 : Math.max(current - 1, 0)
    else if (event.key === 'Enter' || event.key === ' ') {
      if (current >= 0) next = current
    } else if (event.key === 'PageDown' || event.key === 'PageUp') {
      const base = current < 0 ? 0 : current
      const baseTop = chapterLayout.offsets[base] ?? 0
      if (event.key === 'PageDown') {
        next = visibleChapters.length - 1
        for (let index = base + 1; index < visibleChapters.length; index += 1) {
          if ((chapterLayout.offsets[index] ?? 0) >= baseTop + chapterViewportHeight) {
            next = index
            break
          }
        }
      } else {
        next = 0
        for (let index = base - 1; index >= 0; index -= 1) {
          if ((chapterLayout.offsets[index] ?? 0) <= baseTop - chapterViewportHeight) {
            next = index
            break
          }
        }
      }
    }
    if (next === null) return
    event.preventDefault()
    const target = visibleChapters[next]
    if (target !== undefined) {
      onSelectChapter(target)
      chapterViewportRef.current?.focus()
    }
  }
  const runPaletteCommand = (command: { disabled?: boolean; run: () => void }): void => {
    if (command.disabled === true) return
    setPaletteOpen(false)
    command.run()
  }
  const showCover = !!(props.studio && !fanfic && cover && !focused && !review && chapter && !saveReview && !hasRevision)
  const previous = chapters[selectedChapterIndex - 1]
  const resume = () => {
    setCover(false)
    setFocused(false)
    requestAnimationFrame(() => editorRef.current?.focus({ preventScroll: true }))
  }
  const Workspace = fanfic ? FanficWorkspace : NovelWorkspace
  const originSnapshotView = originSnapshotState?.bookId === selectedBookId
    ? originSnapshotState
    : { status: selectedBookId === null ? 'ready' as const : 'loading' as const, snapshot: null }

  return (
    <div className={css.page} data-studio={Boolean(props.studio)}
      data-catalog={!chapter || !!catalog} data-focused={focused && !!chapter}
      data-cover={showCover} data-context={branchContext} data-chapter={!!chapter}
      data-review={!!review || branchReview || !!saveReview || hasRevision}
      data-tools={toolsOpen} data-fanfic={fanfic}>
      <CommandShortcutBridge commands={paletteCommands} shortcuts={commandShortcuts} />
      <header className={css.header}>
        {studioWindow && !fanfic && <button type="button" className={css.compact}
          aria-label={t('desk.sidebar')} title={t('desk.sidebar')} aria-pressed={sidebarVisible}
          onClick={() => setSidebarVisible(!sidebarVisible)}><MaguaIcon name="side" /></button>}
        {studioWindow && showCover &&
          <button type="button" className={css.wordmark} aria-label={t('desk.home')} onClick={studioWindow.home}><i />Magua</button>}
        {studioWindow && !showCover && !fanfic && chapter && !review && !saveReview && !hasRevision &&
          <button type="button" className={css.compact} title={t('desk.returnBook')} aria-label={t('desk.returnBook')}
            onClick={() => { setCover(true); setFocused(false); setToolsOpen(false); setCatalog(false) }}><MaguaIcon name="back" /></button>}
        {props.studio && !showCover && <button type="button" className={css.buttonSecondary}
          aria-pressed={!chapter || !!catalog} onClick={() => {
            if (!chapter) props.openLibraryPage?.()
            else { setFocused(false); setCatalog(!catalog) }
          }}><MaguaIcon name="book" size={16} />{t('studio.catalog')}</button>}
        <div>
          <h1 className={css.title}>{showCover ? t('onboarding.launch.mode.novel') : selectedBook && props.studio ? selectedBook.title : fanfic ? t('workbench.fanfic.title') : t('title')}</h1>
          <p className={css.subtitle}>{t('subtitle')}</p>
        </div>
        {props.studio && <>
          {props.backToChat && <button type="button" className={css.ask} onClick={props.backToChat}>
            <MaguaIcon name="spark" size={17} />{t('desk.delegate')}</button>}
          {showCover && <button type="button" className={css.buttonSecondary} onClick={props.openLibraryPage}>
            <MaguaIcon name="lib" />{t('studio.open')}</button>}
          {showCover && <button type="button" className={css.buttonSecondary}
            onClick={() => { setCover(false); setCatalog(true) }}><MaguaIcon name="book" />{t('studio.catalog')}</button>}
        </>}
        {props.studio && chapter && !showCover && <>
          {fanfic && <button type="button" className={css.buttonSecondary} aria-pressed={branchReview}
            onClick={() => { setBranchReview(!branchReview); setFocused(false) }}>{t('desk.review')}</button>}
          <button type="button" className={css.buttonSecondary} aria-pressed={toolsOpen}
            onClick={() => setToolsOpen(!toolsOpen)}>{t('studio.toolsToggle')}</button>
          <button type="button" className={css.buttonSecondary} aria-pressed={focused}
            onClick={() => { setCover(false); setSidebarVisible(false); setFocused(!focused) }}><MaguaIcon name="expand" size={16} />{t('studio.focus')}</button>
        </>}
        {studioWindow && <button className={css.compact} type="button" aria-label={t('nav.settings')}
          onClick={studioWindow.settings}><MaguaIcon name="settings" size={18} /></button>}
        <label className={css.localeRow}>
          <span className={css.localeLabel}>{t('language')}</span>
          <select
            className={css.select}
            value={activeLocale}
            disabled={localeSaving}
            onChange={(event) => {
              const id = event.target.value
              const previous = activeLocale
              setActiveLocale(id)
              setLocaleFailed(false)
              setLocaleSaving(true)
              void Promise.resolve(switchLocale(id)).then((saved) => {
                if (saved === false) {
                  setActiveLocale(previous)
                  setLocaleFailed(true)
                }
              }).catch(() => {
                setActiveLocale(previous)
                setLocaleFailed(true)
              }).finally(() => { setLocaleSaving(false) })
            }}
          >
            {LOCALE_OPTIONS.map(option => (
            <option key={option.id} value={option.id}>{option.label}</option>
          ))}
          </select>
          {localeFailed && <span className={css.localeError} role="alert">{t('settings.languageSaveFailed')}</span>}
        </label>
        <button
          type="button"
          className={css.buttonSecondary}
          onClick={() => {
            setPaletteOpen(true)
            setPaletteQuery('')
            setPaletteIndex(0)
          }}
        >
          {props.studio ? <MaguaIcon name="dots" label={t('commandPalette')} /> : t('commandPalette')}
        </button>
      </header>

      {review && <button type="button" className={css.buttonSecondary} onClick={props.backToChat}>{t('draftBack')}</button>}
      {error !== null && <div className={css.error} role="alert">{t('error')}: {error}</div>}

      {!status.ready && (
        <section className={css.card}>
          <p>{t('libraryNotReady')}</p>
          <label className={css.label} htmlFor="magua-library-path">{t('libraryPath')}</label>
          <div className={css.row}>
            <input
              id="magua-library-path"
              className={css.input}
              value={libraryPath}
              placeholder={t('libraryPlaceholder')}
              onChange={(event) => { setLibraryPath(event.target.value) }}
            />
            <button type="button" className={css.button} disabled={busy !== null || libraryPath.trim() === ''} onClick={onOpenLibrary}>
              {busy === 'open' ? t('opening') : t('openLibrary')}
            </button>
          </div>
        </section>
      )}

      {status.ready && (
        <>
          <p className={css.status}>{t('ready')}: {status.root}</p>
          {showCover && chapter && selectedBook && <BookOpening
            key={JSON.stringify([chapter.bookId, chapter.id])} t={t} book={selectedBook.title}
            title={chapter.title} content={content} resume={resume}
            previous={previous?.bookId === chapter.bookId ? {
              title: previous.title,
              read: async () => {
                const page = await readChapter(chapter.bookId, previous.id)
                if (page.bookId !== chapter.bookId || page.id !== previous.id) throw new Error(t('chapterTargetChanged'))
                return page.content
              },
            } : undefined} />}
          <Workspace
            left={(
              <>
                <BookPicker
                  books={books}
                  selectedBookId={selectedBookId}
                  bookTitle={bookTitle}
                  busy={busy}
                  t={t}
                  onBookTitleChange={setBookTitle}
                  onCreateBook={onCreateBook}
                  onSelectBook={onSelectBook}
                />

                {fanfic && (
                  <FanficOriginPanel
                    canonEntries={canonEntries}
                    originSnapshot={originSnapshotView.snapshot}
                    originSnapshotStatus={originSnapshotView.status}
                    t={t}
                    canonKindLabel={kind => t(CANON_KIND_LABEL[kind])}
                  />
                )}

                <section className={css.pane}>
                  <div className={css.paneHeader}>
                    <h2 className={css.sectionTitle}>{t('chapters')}</h2>
                    {selectedBook !== null && (
                      <div className={css.row}>
                        <input
                          className={css.input}
                          value={chapterTitle}
                          placeholder={t('newChapterPlaceholder')}
                          onChange={(event) => { setChapterTitle(event.target.value) }}
                        />
                        <button type="button" className={css.button} disabled={busy !== null || chapterTitle.trim() === ''} onClick={onCreateChapter}>
                          {t('createChapter')}
                        </button>
                      </div>
                    )}
                  </div>
                  <div className={`${css.paneBody} ${css.chapterPaneBody}`}>
                    {selectedBook === null
                      ? <p className={css.muted}>{t('selectBook')}</p>
                      : (
                        <>
                          <ChapterNavigator
                            t={t}
                            selectedBookId={selectedBookId}
                            chapters={chapters}
                            visibleChapters={visibleChapters}
                            currentPosition={currentPosition}
                            selectedChapterId={selectedChapterId}
                            chapterQuery={chapterQuery}
                            chapterVolume={chapterVolume}
                            chapterVolumes={chapterVolumes}
                            jumpPosition={jumpPosition}
                            jumpNote={jumpNote}
                            bodyResults={bodyResults}
                            bodyGroups={bodyGroups}
                            bodySearching={bodySearching}
                            bodyMoreBusy={bodyMoreBusy}
                            bodyExportAllBusy={bodyExportAllBusy}
                            chapterSearchRef={chapterSearchRef}
                            jumpInputRef={jumpInputRef}
                            chapterViewportRef={chapterViewportRef}
                            chapterCanvasRef={chapterCanvasRef}
                            chapterLayout={chapterLayout}
                            renderedChapters={renderedChapters}
                            onChapterQueryChange={(value) => { setChapterQuery(value); setBodyResults(null) }}
                            onChapterVolumeChange={(value) => { setChapterVolume(value); setBodyResults(null) }}
                            onSearchBody={onSearchBody}
                            onJumpPositionChange={setJumpPosition}
                            onJumpChapter={onJumpChapter}
                            onExportBodyResults={onExportBodyResults}
                            onExportBodyResultsMarkdown={onExportBodyResultsMarkdown}
                            onExportAllBodyResultsMarkdown={onExportAllBodyResultsMarkdown}
                            onOpenSearchHit={onOpenSearchHit}
                            onLoadMoreBody={onLoadMoreBody}
                            onSelectChapter={onSelectChapter}
                            onViewportKeyDown={onChapterViewportKeyDown}
                            onCompositionStart={() => { chapterComposing.current = true }}
                            onCompositionEnd={(event) => {
                              chapterComposing.current = false
                              chapterTypeahead.current.text = ''
                              if (event.data !== '') typeaheadChapter(event.data)
                            }}
                            onViewportScroll={setChapterScrollTop}
                          />
                          <ChapterTrashPanel
                            t={t}
                            trash={trash}
                            trashAgeDays={trashAgeDays}
                            trashAgeHint={trashAgeHint}
                            trashKeepLimit={trashKeep()}
                            trashPreview={trashPreview}
                            busy={busy}
                            onTogglePreview={(item) => { void toggleTrashPreview(item) }}
                            onRestoreChapter={onRestoreChapter}
                            onPurgeChapter={onPurgeChapter}
                            onRestoreAll={onRestoreAllTrash}
                            onPurgeAll={onPurgeAllTrash}
                          />
                        </>
                      )}
                  </div>
                </section>
              </>
            )}
          >

            <section className={css.pane}>
              <div className={css.paneHeader}>
                {selectedChapter !== null && chapter !== null
                  ? (
                    <>
                      <div className={css.chapterNav}>
                        <button
                          type="button"
                          className={css.chapterNavButton}
                          disabled={currentPosition.previous === undefined || busy !== null}
                          aria-label={t('previousChapter')}
                          title={t('previousChapter')}
                          onClick={() => {
                            if (currentPosition.previous !== undefined) onSelectChapter(currentPosition.previous)
                          }}
                        >
                          <MaguaIcon name="prev" size={18} />
                        </button>
                        <span className={css.chapterNavIndex}>
                          {currentPosition.index >= 0
                            ? `${String(currentPosition.index + 1)} / ${String(currentPosition.total)}`
                            : `0 / ${String(currentPosition.total)}`}
                        </span>
                        <button
                          type="button"
                          className={css.chapterNavButton}
                          disabled={currentPosition.next === undefined || busy !== null}
                          aria-label={t('nextChapter')}
                          title={t('nextChapter')}
                          onClick={() => {
                            if (currentPosition.next !== undefined) onSelectChapter(currentPosition.next)
                          }}
                        >
                          <MaguaIcon name="next" size={18} />
                        </button>
                      </div>
                      {searchSession !== null && (
                        <div className={css.searchMatchNav}>
                          <span className={css.meta}>
                            {t('searchMatchLabel')} {String(searchSession.index + 1)}/{String(searchSession.hits.length)}
                          </span>
                          <button
                            type="button"
                            className={css.chapterNavButton}
                            disabled={searchSession.index <= 0 || searchStepBusy}
                            aria-label={t('searchMatchPrev')}
                            title={t('searchMatchPrev')}
                            onClick={() => { onSearchMatchStep(-1) }}
                          >
                            <MaguaIcon name="prev" size={18} />
                          </button>
                          <button
                            type="button"
                            className={css.chapterNavButton}
                            disabled={
                              searchStepBusy
                              || (searchSession.index >= searchSession.hits.length - 1
                                && searchSession.hits.length >= searchSession.total)
                            }
                            aria-label={t('searchMatchNext')}
                            title={t('searchMatchNext')}
                            onClick={() => { onSearchMatchStep(1) }}
                          >
                            <MaguaIcon name="next" size={18} />
                          </button>
                          <button
                            type="button"
                            className={css.searchMatchClose}
                            aria-label={t('searchMatchClose')}
                            title={t('searchMatchClose')}
                            onClick={() => { setSearchSession(null) }}
                          >
                            <MaguaIcon name="x" size={16} />
                          </button>
                        </div>
                      )}
                      <h2 className={css.sectionTitle}>{selectedChapter.title}</h2>
                      <span className={css.meta}>{chapter.wordCount} {t('wordCount')} · {t('revision')} {chapter.revision}</span>
                      {!saveReview && saveState !== 'idle' && (
                        <span className={css.autosave} data-state={saveState}>
                          {saveState === 'saving'
                            ? t('autosaveSaving')
                            : saveState === 'dirty'
                              ? t('autosaveDirty')
                              : saveState === 'error'
                                ? t('autosaveFailed')
                                : `${t('autosaveSaved')}${lastSavedAt === null ? '' : ` ${lastSavedAt.toLocaleTimeString()}`}`}
                        </span>
                      )}
                      {summaryNotice !== null && (
                        <span className={css.autosave} data-state="saved">{summaryNotice}</span>
                      )}
                      <div className={css.extraActions}>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null || selectedChapterIndex <= 0}
                        onClick={() => { void onMoveChapter(-1) }}
                      >
                        {t('moveChapterUp')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null || selectedChapterIndex < 0 || selectedChapterIndex >= chapters.length - 1}
                        onClick={() => { void onMoveChapter(1) }}
                      >
                        {t('moveChapterDown')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null}
                        onClick={() => {
                          setChapterRenameDraft(selectedChapter.title)
                          setChapterRenameOpen(true)
                        }}
                      >
                        {t('renameChapter')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null}
                        onClick={onExportChapter}
                      >
                        {busy === 'export-chapter' ? t('exporting') : t('exportChapter')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null}
                        onClick={onSummarizeChapter}
                      >
                        {busy === 'summarize-chapter' ? t('summarizing') : t('summarizeChapter')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        onClick={() => { setCheckIssues(checkProse(content)) }}
                      >
                        {t('localCheck')}
                      </button>
                      <button
                        type="button"
                        className={css.buttonSecondary}
                        disabled={busy !== null}
                        onClick={() => { void onDeleteChapter() }}
                      >
                        {t('deleteChapter')}
                      </button>
                      </div>
                      <button type="button" className={css.buttonSecondary} aria-pressed={props.studio ? branchContext : assistantOpen}
                        onClick={() => {
                          if (!props.studio) { toggleAssistant(); return }
                          setFocused(false)
                          setBranchContext(!branchContext)
                        }}>
                        {props.studio ? t(branchContext ? 'desk.hideContext' : 'desk.context') : t('assistant')}
                      </button>
                      <button type="button" className={css.button} disabled={busy !== null || Boolean(saveReview?.latest)} onClick={onSave}>
                        {busy === 'save' ? t('saving') : t('save')}
                      </button>
                      {chapterRenameOpen && (
                        <div className={css.chapterRenameRow}>
                          <input
                            className={css.input}
                            value={chapterRenameDraft}
                            aria-label={t('renameChapter')}
                            onChange={(event) => { setChapterRenameDraft(event.target.value) }}
                            onKeyDown={(event) => {
                              if (event.key === 'Enter') {
                                event.preventDefault()
                                void onRenameChapter()
                              }
                              if (event.key === 'Escape') {
                                event.preventDefault()
                                setChapterRenameOpen(false)
                              }
                            }}
                          />
                          <button
                            type="button"
                            className={css.button}
                            disabled={busy !== null || chapterRenameDraft.trim() === ''}
                            onClick={() => { void onRenameChapter() }}
                          >
                            {t('renameChapterSave')}
                          </button>
                          <button
                            type="button"
                            className={css.buttonSecondary}
                            onClick={() => { setChapterRenameOpen(false) }}
                          >
                            {t('canonCancel')}
                          </button>
                        </div>
                      )}
                    </>
                  )
                  : <h2 className={css.sectionTitle}>{t('writing')}</h2>}
              </div>
              {chapter && Object.keys(chapterParts).length > 0 && (
                <div className={css.row} role="status">
                  {(['drafts', 'revisions', 'draftTasks'] as const).map(part => chapterParts[part] && (
                    <span className={css.warning} key={part}>
                      {t(part)} · {chapterParts[part] === 'loading' ? t('loading') : t('chapterPartFailed')}
                    </span>
                  ))}
                  {Object.values(chapterParts).includes('failed') && (
                    <button type="button" className={css.buttonSecondary} disabled={busy !== null} onClick={() => {
                      const token = selectionToken.current
                      void run('reload-parts', () => loadChapterParts(chapter, token, review ?? undefined))
                    }}>{t('retry')}</button>
                  )}
                </div>
              )}
              <div className={css.editorBody}>
                {selectedChapter !== null && chapter !== null
                  ? (
                    <>
                      {!saveReview && !hasRevision && (undo?.canUndo === true || undo?.canUndoAuthor === true || undo?.canBatch === true || redo?.canRedo === true) && (
                        <div className={css.undoCard}>
                          <span className={css.meta}>
                            {undo?.canUndo === true
                              ? undo.source === 'undo' || undo.source === 'redo'
                                ? `${t('undoStepHint')} r${String(undo.targetRevision)}`
                                : `${t('undoAgentHint')} r${String(undo.targetRevision)}`
                              : undo?.canUndoAuthor === true
                                ? `${t('undoAuthorHint')} r${String(undo.authorTargetRevision)}`
                                : undo?.canBatch === true
                                  ? `${t('undoBatchHint')} r${String(undo.batchTargetRevision)}`
                                  : `${t('redoAgentHint')} r${String(redo?.targetRevision)}`}
                          </span>
                          {undo?.canUndo === true && (
                            <button
                              type="button"
                              className={css.buttonSecondary}
                              disabled={busy !== null}
                              onClick={() => { onUndoAgent(1) }}
                            >
                              {undo.source === 'undo' || undo.source === 'redo'
                                ? t('undoStepChange')
                                : t('undoAgentChange')}
                            </button>
                          )}
                          {undo?.canUndoAuthor === true && (
                            <button
                              type="button"
                              className={css.buttonSecondary}
                              disabled={busy !== null}
                              onClick={onUndoAuthor}
                            >
                              {t('undoAuthorChange')}
                            </button>
                          )}
                          {undo?.canBatch === true && (
                            <button
                              type="button"
                              className={css.buttonSecondary}
                              disabled={busy !== null}
                              onClick={() => { onUndoAgent(undo?.batchCount ?? 1) }}
                            >
                              {t('undoBatchChange')} ({undo?.batchCount})
                            </button>
                          )}
                          {redo?.canRedo === true && (
                            <button
                              type="button"
                              className={css.buttonSecondary}
                              disabled={busy !== null}
                              onClick={onRedoAgent}
                            >
                              {t('redoAgentChange')} r{String(redo.targetRevision)}
                            </button>
                          )}
                        </div>
                      )}
                      {saveReview && (
                        <div className={css.undoCard + ' ' + css.reviewNotice} role={error === null ? 'alert' : 'status'}>
                          {saveReview.latest === null
                            ? t('saveUnconfirmed')
                            : (
                              <>
                                <div>{t('saveReviewNeeded')}</div>
                                <details>
                                  <summary>{t('draftOriginal')} · {t('draftRevision', { revision: saveReview.latest.revision })}</summary>
                                  <pre className={css.savedComparison}>{saveReview.latest.content || t('draftEmpty')}</pre>
                                </details>
                                <div className={css.row}>
                                  <button type="button" className={css.button} disabled={busy !== null} onClick={() => {
                                    if (acceptReview(saveReview)) onSave()
                                  }}>{t('saveHandVersion')}</button>
                                  <button type="button" className={css.buttonSecondary} disabled={busy !== null} onClick={() => {
                                    const latest = saveReview.latest
                                    if (!latest || !window.confirm(t('discardHandConfirm')) || !acceptReview(saveReview)) return
                                    updateContent(latest.content)
                                    void run('refresh', () => refreshAfterSave(latest.bookId, latest.id))
                                  }}>{t('loadSavedVersion')}</button>
                                </div>
                              </>
                            )}
                        </div>
                      )}
                      {props.studio && fanfic && !focused &&
                        <aside className={css.reference}>
                          <h3><MaguaIcon name="book" size={16} />{t(originSnapshotView.snapshot ? 'desk.canon' : 'desk.saved')}
                            <small>{originSnapshotView.snapshot?.sourceName ?? chapter.title}</small>
                          </h3>
                          <article style={{ ...editorStyle, fontFamily: editorFontFamilyCss(editorStyle.fontFamily) }}>{originSnapshotView.snapshot?.text ?? (chapter.content || t('desk.blank'))}</article>
                        </aside>}
                      <ChapterEditor
                        {...(props.studio && !focused && { heading: fanfic ? t('desk.edit') : chapter.title })}
                        bookTitle={selectedBook?.title ?? selectedBookId ?? ''}
                        reviewId={review?.id ?? null}
                        projection={projection}
                        unverified={unverified}
                        chapter={chapter}
                        content={content}
                        editorRef={editorRef}
                        editorStyle={editorStyle}
                        checkIssues={checkIssues}
                        draftsUnavailable={Boolean(chapterParts.drafts)}
                        historyUnavailable={Boolean(chapterParts.revisions)}
                        drafts={drafts}
                        tasks={writingTasks}
                        revisions={revisions}
                        busy={saveReview || hasRevision ? 'review-save' : busy}
                        t={t}
                        checkRuleLabel={rule => t(CHECK_RULE_LABEL[rule])}
                        revisionSourceLabel={revisionSourceLabel}
                        onContentChange={value => { if (cover) setCover(false); onEdit(value) }}
                        onCloseCheck={() => { setCheckIssues(null) }}
                        onApplyDraft={draft => { decideDraft(draft, 'apply') }}
                        onDiscardDraft={draft => { decideDraft(draft, 'discard') }}
                        onGenerateDraft={(stage, instruction) => { onGenerateDraft(stage, instruction, modelSelection) }}
                        onRestoreRevision={onRestoreRevision}
                      />
                      <div className={css.assistantStack}>
                      {props.studio && (
                        <aside className={css.discussion} aria-label={t('nav.conversation')}>
                          <StudioConversation key={JSON.stringify([chapter.bookId, chapter.id])}
                            t={t} actions={props.studio} layout={showCover ? 'cover' : fanfic ? 'fanfic' : 'writer'} mode={fanfic ? 'fanfic' : 'novel'}
                            useWorkspaces={props.useWorkspaces}
                            label={chapter.title} text={content}
                            excerpt={() => {
                              const editor = editorRef.current
                              return editor?.value === content
                                ? content.slice(editor.selectionStart, editor.selectionEnd) : ''
                            }} busy={busy !== null || !!saveReview || hasRevision}
                            inherited={inherited} value={manualModel} onChange={setManualModel}
                            generate={(stage, instruction, route) => {
                              setCover(false)
                              if (fanfic) setBranchReview(true)
                              pendingCandidates.current = {
                                chapter: JSON.stringify([chapter.bookId, chapter.id]),
                                previous: new Set(drafts.map(draft => draft.id)),
                              }
                              onGenerateDraft(stage, instruction, route)
                            }} openAgent={props.backToChat} />
                        </aside>
                      )}
                      {(props.studio ? branchContext : assistantOpen) && (
                        <aside className={css.contextPane}>
                          {fanfic && (
                            <FanficAssistantPanel
                              t={t}
                              checkDisabled={selectedChapter === null}
                              canonChecking={canonChecking}
                              reviewId={canonCheck?.target && !canonChecking
                                ? JSON.stringify([currentFanficBranch, canonCheck.source?.digest, canonCheck.checkedAt])
                                : null}
                              ooc={fanficOoc}
                              oocCount={fanficOocCount}
                              exempted={canonExempted}
                              unmatched={canonCheck === null ? [] : canonFilterResult.unmatched}
                              branches={fanficBranches}
                              branchLabels={fanficBranchLabels}
                              branchId={currentFanficBranch}
                              branchLabel={fanficBranchLabel}
                              characters={fanficCharacters}
                              timeline={fanficTimeline}
                              query={fanficQuery}
                              hits={fanficHits}
                              issueKindLabel={kind => t(CANON_ISSUE_KIND_LABEL[kind])}
                              onCheckCanon={onCheckCanon}
                              onBranchChange={onFanficBranchChange}
                              onDecideException={onDecideCanonException}
                              onRevokeException={onRevokeCanonException}
                              onQueryChange={setFanficQuery}
                              branchWorkbench={(
                                <FanficBranchVersions
                                  t={t}
                                  bookId={selectedBookId}
                                  listBranches={listFanficBranches}
                                  readBranch={readFanficBranch}
                                  createBranch={createFanficBranch}
                                  writeChapter={writeFanficBranchChapter}
                                  listRevisions={listFanficBranchRevisions}
                                  restoreRevision={restoreFanficBranchRevision}
                                  renameBranch={renameFanficBranch}
                                  deleteBranch={deleteFanficBranch}
                                  readMainChapter={readChapter}
                                  onBranchesChanged={setFanficRealBranches}
                                />
                              )}
                            />
                          )}
                          <div className={css.decision}>
                            <div className={css.decisionHeader}>
                              <span className={css.fieldLabel}>{t('decisionTitle')}</span>
                              <span className={css.decisionState} data-decision={decision.current?.decision ?? 'none'}>
                                {decision.current !== undefined
                                  ? `${decision.current.decision === 'approved' ? t('decisionApproved') : t('decisionRework')} · r${decision.current.revision}`
                                  : decision.latest !== undefined
                                    ? `${t('decisionStale')} · r${decision.latest.revision}`
                                    : t('decisionNone')}
                              </span>
                              <button
                                type="button"
                                className={css.cardToggle}
                                aria-label={t('decisionTitle')}
                                aria-expanded={decisionOpen}
                                onClick={() => { setDecisionOpen(open => !open) }}
                              >
                                <MaguaIcon name={decisionOpen ? 'down' : 'next'} size={16} />
                              </button>
                              {decisionOpen && (
                                <button
                                  type="button"
                                  className={css.decisionHistoryButton}
                                  onClick={() => { setDecisionHistoryOpen(open => !open) }}
                                >
                                  {t('decisionHistory')} {decisions.length}
                                </button>
                              )}
                            </div>
                            {decisionOpen && (
                              <>
                                <div className={css.decisionOptions}>
                                  <div className={css.decisionOptionsHeader}>
                                    <span className={css.fieldLabel}>{t('decisionOptionsTitle')}</span>
                                    <button
                                      type="button"
                                      className={css.decisionHistoryButton}
                                      disabled={decisionOptions.length >= 5}
                                      onClick={addDecisionOption}
                                    >
                                      {t('decisionAddOption')}
                                    </button>
                                  </div>
                                  {decisionOptions.map(option => (
                                    <div key={option.key} className={css.decisionOptionRow}>
                                      <input
                                        className={`${css.decisionInput} ${css.decisionOptionInput}`}
                                        value={option.label}
                                        maxLength={80}
                                        placeholder={t('decisionOptionLabel')}
                                        aria-label={t('decisionOptionLabel')}
                                        onChange={(event) => { updateDecisionOption(option.key, 'label', event.target.value) }}
                                      />
                                      <input
                                        className={`${css.decisionInput} ${css.decisionOptionInput}`}
                                        value={option.cost}
                                        maxLength={120}
                                        placeholder={t('decisionOptionCost')}
                                        aria-label={t('decisionOptionCost')}
                                        onChange={(event) => { updateDecisionOption(option.key, 'cost', event.target.value) }}
                                      />
                                      <input
                                        className={`${css.decisionInput} ${css.decisionOptionInput}`}
                                        value={option.risk}
                                        maxLength={120}
                                        placeholder={t('decisionOptionRisk')}
                                        aria-label={t('decisionOptionRisk')}
                                        onChange={(event) => { updateDecisionOption(option.key, 'risk', event.target.value) }}
                                      />
                                      <label className={css.decisionChoice}>
                                        <input
                                          type="radio"
                                          name="decision-option"
                                          checked={decisionChoice === option.key}
                                          onChange={() => { setDecisionChoice(option.key) }}
                                        />
                                        {t('decisionOptionChoose')}
                                      </label>
                                      <button
                                        type="button"
                                        className={css.decisionOptionRemove}
                                        aria-label={t('decisionRemoveOption')}
                                        onClick={() => { removeDecisionOption(option.key) }}
                                      >
                                        <MaguaIcon name="x" size={14} />
                                      </button>
                                    </div>
                                  ))}
                                </div>
                                {decision.current !== undefined && decision.current.note !== '' && (
                                  <p className={css.decisionNote}>{decision.current.note}</p>
                                )}
                                {decision.current?.options
                                  ?.filter(option => option.id === decision.current?.chosenOptionId)
                                  .map(option => (
                                    <p key={option.id} className={css.decisionChosen}>
                                      {t('decisionChosen')}：{option.label}
                                      {option.cost !== '' ? ` · ${option.cost}` : ''}
                                    </p>
                                  ))}
                                <div className={css.decisionRow}>
                                  <input
                                    className={css.decisionInput}
                                    value={decisionNote}
                                    maxLength={500}
                                    placeholder={t('decisionNotePlaceholder')}
                                    onChange={(event) => { setDecisionNote(event.target.value) }}
                                  />
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={decisionBusy}
                                    onClick={() => { onRecordDecision('approved') }}
                                  >
                                    {t('decisionApproveAction')}
                                  </button>
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={decisionBusy}
                                    onClick={() => { onRecordDecision('rework') }}
                                  >
                                    {t('decisionReworkAction')}
                                  </button>
                                </div>
                                {decisionHistoryOpen && (
                                  <ul className={css.decisionHistory}>
                                    {decisions.length === 0
                                      ? <li className={css.decisionNote}>{t('decisionHistoryEmpty')}</li>
                                      : decisions.map(item => (
                                        <li key={item.id} className={css.decisionHistoryRow}>
                                          <span>
                                            r{item.revision} · {item.decision === 'approved' ? t('decisionApproved') : t('decisionRework')}
                                          </span>
                                          {item.note !== '' && <span className={css.decisionNote}>{item.note}</span>}
                                          {item.options
                                            ?.filter(option => option.id === item.chosenOptionId)
                                            .map(option => (
                                              <span key={option.id} className={css.decisionChosen}>
                                                {t('decisionChosen')}：{option.label}
                                                {option.cost !== '' ? ` · ${option.cost}` : ''}
                                              </span>
                                            ))}
                                          <span className={css.decisionHistoryWhen}>{new Date(item.createdAt).toLocaleString()}</span>
                                        </li>
                                      ))}
                                  </ul>
                                )}
                              </>
                            )}
                          </div>
                          <div className={css.review}>
                            <div className={css.reviewHeader}>
                              <span className={css.fieldLabel}>{t('readerTitle')}</span>
                              <span className={css.reviewState}>
                                {currentReview !== undefined
                                  ? `${t('readerAverage')} ${reviewAverage}`
                                  : reviews[0] !== undefined
                                    ? `${t('readerStale')} · r${reviews[0].revision}`
                                    : t('readerNone')}
                              </span>
                              <button
                                type="button"
                                className={css.cardToggle}
                                aria-label={t('readerTitle')}
                                aria-expanded={reviewOpen}
                                onClick={() => { setReviewOpen(open => !open) }}
                              >
                                <MaguaIcon name={reviewOpen ? 'down' : 'next'} size={16} />
                              </button>
                            </div>
                            {reviewOpen && (
                              <>
                                <div className={css.reviewRow}>
                                  <span className={css.reviewLabel}>{t('readerPayoff')}</span>
                                  <div className={css.reviewScores}>
                                    {[1, 2, 3, 4, 5].map(score => (
                                      <button
                                        key={score}
                                        type="button"
                                        className={score === payoff ? `${css.reviewScore} ${css.reviewScoreActive}` : css.reviewScore}
                                        onClick={() => { setPayoff(score) }}
                                      >
                                        {score}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className={css.reviewRow}>
                                  <span className={css.reviewLabel}>{t('readerProse')}</span>
                                  <div className={css.reviewScores}>
                                    {[1, 2, 3, 4, 5].map(score => (
                                      <button
                                        key={score}
                                        type="button"
                                        className={score === prose ? `${css.reviewScore} ${css.reviewScoreActive}` : css.reviewScore}
                                        onClick={() => { setProse(score) }}
                                      >
                                        {score}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className={css.reviewRow}>
                                  <span className={css.reviewLabel}>{t('readerHook')}</span>
                                  <div className={css.reviewScores}>
                                    {[1, 2, 3, 4, 5].map(score => (
                                      <button
                                        key={score}
                                        type="button"
                                        className={score === hook ? `${css.reviewScore} ${css.reviewScoreActive}` : css.reviewScore}
                                        onClick={() => { setHook(score) }}
                                      >
                                        {score}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                                <div className={css.reviewActions}>
                                  <input
                                    className={css.reviewNote}
                                    value={reviewNote}
                                    maxLength={500}
                                    placeholder={t('readerNotePlaceholder')}
                                    onChange={(event) => { setReviewNote(event.target.value) }}
                                  />
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={reviewBusy}
                                    onClick={onRateChapter}
                                  >
                                    {reviewBusy ? t('readerSaving') : t('readerSave')}
                                  </button>
                                </div>
                                {reviews.length > 0 && (
                                  <div>
                                    <button
                                      type="button"
                                      className={css.decisionHistoryButton}
                                      onClick={() => { setReviewHistoryOpen(open => !open) }}
                                    >
                                      {t('decisionHistory')} {reviews.length}
                                    </button>
                                    {reviewHistoryOpen && (
                                      <ul className={css.decisionHistory}>
                                        {reviews.map(item => (
                                          <li key={item.id} className={css.decisionHistoryRow}>
                                            <span>
                                              r{item.revision} · {t('readerAverage')} {((item.payoff + item.prose + item.hook) / 3).toFixed(1)}
                                            </span>
                                            {item.note !== '' && <span className={css.decisionNote}>{item.note}</span>}
                                            <span className={css.decisionHistoryWhen}>{new Date(item.createdAt).toLocaleString()}</span>
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                          <div className={css.review}>
                            <div className={css.reviewHeader}>
                              <span className={css.fieldLabel}>{t('commentTitle')}</span>
                              <span className={css.reviewState}>{comments.length}</span>
                              <button
                                type="button"
                                className={css.cardToggle}
                                aria-label={t('commentTitle')}
                                aria-expanded={commentOpen}
                                onClick={() => { setCommentOpen(open => !open) }}
                              >
                                <MaguaIcon name={commentOpen ? 'down' : 'next'} size={16} />
                              </button>
                            </div>
                            {commentOpen && (
                              <>
                                <textarea
                                  className={css.reviewNote}
                                  value={commentBody}
                                  maxLength={1000}
                                  placeholder={t('commentPlaceholder')}
                                  onChange={(event) => { setCommentBody(event.target.value) }}
                                />
                                {commentQuote !== '' && (
                                  <div className={css.commentQuoteRow}>
                                    <blockquote className={css.commentQuote}>{commentQuote}</blockquote>
                                    <button
                                      type="button"
                                      className={css.commentQuoteClear}
                                      aria-label={t('commentQuoteClear')}
                                      onClick={() => {
                                        setCommentQuote('')
                                        setCommentQuoteOffset(undefined)
                                      }}
                                    >
                                      <MaguaIcon name="x" size={16} />
                                    </button>
                                  </div>
                                )}
                                <div className={css.reviewActions}>
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    onClick={onQuoteSelection}
                                  >
                                    {t('commentQuote')}
                                  </button>
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={commentBusy || commentBody.trim() === ''}
                                    onClick={onAddComment}
                                  >
                                    {commentBusy ? t('commentSaving') : t('commentAdd')}
                                  </button>
                                </div>
                                {comments.length === 0
                                  ? <p className={css.decisionNote}>{t('commentEmptyList')}</p>
                                  : (
                                    <ul className={css.decisionHistory}>
                                      {comments.map(item => (
                                        <li key={item.id} className={`${css.decisionHistoryRow} ${css.commentRow}`}>
                                          {item.quote !== undefined && (
                                            <blockquote className={css.commentQuote}>{item.quote}</blockquote>
                                          )}
                                          <span>r{item.revision} · {new Date(item.createdAt).toLocaleString()}</span>
                                          <span className={css.decisionNote}>{item.body}</span>
                                          <button
                                            type="button"
                                            className={css.decisionHistoryButton}
                                            onClick={() => { onDeleteComment(item.id) }}
                                          >
                                            {t('commentDelete')}
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  )}
                              </>
                            )}
                          </div>
                          <div className={css.persona}>
                            <div className={css.personaHeader}>
                              <span className={css.fieldLabel}>{t('personaTitle')}</span>
                              <span className={css.personaSummary}>
                                {protagonist.trim() === '' ? t('personaEmpty') : protagonist}
                              </span>
                              {personaHint !== null && (
                                <span className={css.personaWarning}>
                                  <MaguaIcon name="warn" size={14} /> {t(PERSONA_WARNING_LABEL[personaHint])}
                                </span>
                              )}
                              <button
                                type="button"
                                className={css.cardToggle}
                                aria-label={t('personaTitle')}
                                aria-expanded={personaOpen}
                                onClick={() => { setPersonaOpen(open => !open) }}
                              >
                                <MaguaIcon name={personaOpen ? 'down' : 'next'} size={16} />
                              </button>
                            </div>
                            {personaOpen && (
                              <div className={css.personaFields}>
                                <label className={css.personaField}>
                                  <span className={css.personaLabel}>{t('personaProtagonist')}</span>
                                  <input
                                    className={css.personaInput}
                                    value={protagonist}
                                    maxLength={100}
                                    placeholder={t('personaProtagonistPlaceholder')}
                                    onChange={(event) => { setProtagonist(event.target.value) }}
                                  />
                                </label>
                                <label className={css.personaField}>
                                  <span className={css.personaLabel}>{t('personaPerson')}</span>
                                  <select
                                    className={css.personaInput}
                                    value={person}
                                    onChange={(event) => { setPerson(event.target.value as NarrativePerson) }}
                                  >
                                    <option value="first">{t('personaFirst')}</option>
                                    <option value="third-limited">{t('personaThirdLimited')}</option>
                                    <option value="omniscient">{t('personaOmniscient')}</option>
                                  </select>
                                </label>
                                <label className={css.personaField}>
                                  <span className={css.personaLabel}>{t('personaVoice')}</span>
                                  <input
                                    className={css.personaInput}
                                    value={voice}
                                    maxLength={2000}
                                    placeholder={t('personaVoicePlaceholder')}
                                    onChange={(event) => { setVoice(event.target.value) }}
                                  />
                                </label>
                                <label className={css.personaField}>
                                  <span className={css.personaLabel}>{t('personaConstraints')}</span>
                                  <textarea
                                    className={css.personaText}
                                    value={constraints}
                                    maxLength={4000}
                                    rows={2}
                                    placeholder={t('personaConstraintsPlaceholder')}
                                    onChange={(event) => { setConstraints(event.target.value) }}
                                  />
                                </label>
                                <div className={css.personaActions}>
                                  {personaSaved && <span className={css.personaSaved}>{t('personaSaved')}</span>}
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={personaBusy}
                                    onClick={onSavePersona}
                                  >
                                    {personaBusy ? t('personaSaving') : t('personaSave')}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                          <div className={css.persona}>
                            <div className={css.personaHeader}>
                              <span className={css.fieldLabel}>{t('canonTitle')}</span>
                              <span className={css.personaSummary}>
                                {canonEntries.length === 0 ? t('canonEmpty') : String(canonEntries.length)}
                              </span>
                              <button
                                type="button"
                                className={css.canonCheckButton}
                                disabled={canonChecking || selectedChapter === null}
                                onClick={onCheckCanon}
                              >
                                {canonChecking && canonCheckScope === 'chapter' ? t('canonChecking') : t('canonCheck')}
                              </button>
                              <button
                                type="button"
                                className={css.canonCheckButton}
                                disabled={canonChecking || canonEntries.length === 0}
                                onClick={onCheckCanonBook}
                              >
                                {canonChecking && canonCheckScope === 'book' ? t('canonChecking') : t('canonCheckBook')}
                              </button>
                              {canonEntries.length === 0 && (
                                <span className={css.meta}>{t('canonCheckBookNeedsEntries')}</span>
                              )}
                              <button
                                type="button"
                                className={css.cardToggle}
                                aria-label={t('canonTitle')}
                                aria-expanded={canonOpen}
                                onClick={() => { setCanonOpen(open => !open) }}
                              >
                                <MaguaIcon name={canonOpen ? 'down' : 'next'} size={16} />
                              </button>
                            </div>
                            {canonCheck !== null && (
                              <div className={css.canonCheckResult}>
                                {canonCheck.fullBook === true && (
                                  <>
                                    <p className={css.muted}>{t('canonFullBookResult')}</p>
                                    <div className={css.canonFilters}>
                                      <select
                                        className={css.canonFilter}
                                        aria-label={t('canonFilterSeverity')}
                                        value={canonSeverityFilter}
                                        onChange={(event) => {
                                          setCanonSeverityFilter(event.target.value === 'warning'
                                            ? 'warning'
                                            : event.target.value === 'info' ? 'info' : 'all')
                                        }}
                                      >
                                        <option value="all">{t('canonFilterAll')}</option>
                                        <option value="warning">{t('canonFilterWarning')}</option>
                                        <option value="info">{t('canonFilterInfo')}</option>
                                      </select>
                                      <select
                                        className={css.canonFilter}
                                        aria-label={t('canonFilterKind')}
                                        value={canonKindFilter}
                                        onChange={(event) => {
                                          const value = event.target.value
                                          setCanonKindFilter(value === 'all' ? 'all' : value as CanonIssueKind)
                                        }}
                                      >
                                        <option value="all">{t('canonFilterAll')}</option>
                                        {(Object.entries(CANON_ISSUE_KIND_LABEL) as Array<[CanonIssueKind, keyof typeof zh]>)
                                          .map(([kind, label]) => (
                                            <option key={kind} value={kind}>{t(label)}</option>
                                          ))}
                                      </select>
                                      <span className={css.muted}>
                                        {t('canonCheckedChaptersLabel')} {canonCheck.checkedChapters ?? 0}
                                        {' · '}
                                        {t('canonIssueCountLabel')} {canonFilteredIssues.length}
                                      </span>
                                      <button
                                        type="button"
                                        className={css.briefAddButton}
                                        onClick={onExportCanon}
                                      >
                                        {t('canonExport')}
                                      </button>
                                      <button
                                        type="button"
                                        className={css.briefAddButton}
                                        onClick={onExportCanonJson}
                                      >
                                        {t('canonExportJson')}
                                      </button>
                                      <button
                                        type="button"
                                        className={css.briefAddButton}
                                        aria-expanded={canonHistoryOpen}
                                        onClick={() => { setCanonHistoryOpen(open => !open) }}
                                      >
                                        {t('canonHistory')} {canonHistory.length}
                                      </button>
                                    </div>
                                    {canonHistoryOpen && (
                                      <div className={css.canonHistory}>
                                        <p className={css.muted}>{t('canonHistoryTitle')}</p>
                                        {canonHistory.length === 0
                                          ? <p className={css.muted}>{t('canonHistoryEmpty')}</p>
                                          : (
                                            <ul className={css.canonHistoryList}>
                                              {canonHistory.map(entry => (
                                                <li key={entry.id}>
                                                  <button
                                                    type="button"
                                                    className={canonHistoryView === entry.id
                                                      ? `${css.briefAddButton} ${css.canonHistoryActive}`
                                                      : css.briefAddButton}
                                                    onClick={() => { onViewCanonHistory(entry) }}
                                                  >
                                                    {new Date(entry.checkedAt).toLocaleString()}
                                                    {' · '}
                                                    {t('canonCheckedChaptersLabel')} {entry.checkedChapters}
                                                    {' · '}
                                                    {t('canonIssueCountLabel')} {entry.issues.length}
                                                  </button>
                                                </li>
                                              ))}
                                            </ul>
                                          )}
                                      </div>
                                    )}
                                    {canonHistoryView !== null && (
                                      <div className={css.canonHistoryBanner}>
                                        <span>
                                          {t('canonHistoryBanner')} · {new Date(canonCheck.checkedAt).toLocaleString()}
                                        </span>
                                        <button
                                          type="button"
                                          className={css.briefAddButton}
                                          disabled={canonLatest.current === null}
                                          onClick={onBackToLatestCanon}
                                        >
                                          {t('canonHistoryBack')}
                                        </button>
                                      </div>
                                    )}
                                  </>
                                )}
                                {canonCheck.fullBook !== true && (
                                  <div className={css.canonFilters}>
                                    <span className={css.muted}>
                                      {selectedChapter?.title ?? ''} · {t('canonIssueCountLabel')} {canonDisplayIssues.length}
                                    </span>
                                    <button
                                      type="button"
                                      className={css.briefAddButton}
                                      onClick={onExportCanon}
                                    >
                                      {t('canonExport')}
                                    </button>
                                    <button
                                      type="button"
                                      className={css.briefAddButton}
                                      onClick={onExportCanonJson}
                                    >
                                      {t('canonExportJson')}
                                    </button>
                                  </div>
                                )}
                                {canonCheck.truncated === true && (
                                  <p className={css.muted}>{t('canonTruncated')}</p>
                                )}
                                {canonDisplayIssues.length === 0
                                  ? <p className={css.muted}>{t('canonCheckClean')}</p>
                                  : canonCheck.fullBook === true
                                    ? (
                                      <div className={css.canonGroups}>
                                        {canonGroups.map((group) => {
                                          const collapsed = canonCollapsed.has(group.key)
                                          return (
                                            <section key={group.key} className={css.canonGroup}>
                                              <div className={css.canonGroupHeaderRow}>
                                                <button
                                                  type="button"
                                                  className={css.canonGroupHeader}
                                                  aria-expanded={!collapsed}
                                                  onClick={() => {
                                                    setCanonCollapsed((current) => {
                                                      const next = new Set(current)
                                                      if (next.has(group.key)) next.delete(group.key)
                                                      else next.add(group.key)
                                                      return next
                                                    })
                                                  }}
                                                >
                                                  <span className={css.canonGroupTitle}>
                                                    {group.title ?? (group.key === '__entries__'
                                                      ? t('canonGroupEntries')
                                                      : group.key)}
                                                  </span>
                                                  <span className={css.canonGroupCount}>{group.issues.length}</span>
                                                </button>
                                                {group.key !== '__entries__' && (
                                                  <button
                                                    type="button"
                                                    className={css.canonGroupOpen}
                                                    aria-label={`${t('canonGroupOpen')} ${group.title ?? group.key}`}
                                                    onClick={() => { onOpenCanonChapter(group.key) }}
                                                  >
                                                    {t('canonGroupOpen')}
                                                  </button>
                                                )}
                                              </div>
                                              {!collapsed && (
                                                <ul className={css.canonIssues}>
                                                  {group.issues.map((issue, index) => (
                                                    <li key={`${issue.kind}-${String(index)}`} data-severity={issue.severity}>
                                                      <span>{issue.message}</span>
                                                      {issue.evidence !== undefined && (
                                                        <span className={css.canonEvidence}>{issue.evidence}</span>
                                                      )}
                                                    </li>
                                                  ))}
                                                </ul>
                                              )}
                                            </section>
                                          )
                                        })}
                                      </div>
                                    )
                                    : (
                                      <ul className={css.canonIssues}>
                                        {canonDisplayIssues.map((issue, index) => (
                                          <li key={`${issue.kind}-${String(index)}`} data-severity={issue.severity}>
                                            <span>{issue.message}</span>
                                            {issue.evidence !== undefined && (
                                              <span className={css.canonEvidence}>{issue.evidence}</span>
                                            )}
                                          </li>
                                        ))}
                                      </ul>
                                    )}
                              </div>
                            )}
                            {canonOpen && (
                              <div className={css.personaFields}>
                                {canonEntries.length > 0 && (
                                  <ul className={css.canonList}>
                                    {canonEntries.map(entry => (
                                      <li key={entry.id} className={css.canonItem}>
                                        <span className={css.canonKind}>{t(CANON_KIND_LABEL[entry.kind])}</span>
                                        <span className={css.canonName}>{entry.name}</span>
                                        {(entry.detail !== '' || (entry.constraints ?? '') !== '') && (
                                          <span className={css.canonDetail}>
                                            {entry.detail}
                                            {entry.detail !== '' && (entry.constraints ?? '') !== '' ? ' · ' : ''}
                                            {(entry.constraints ?? '') !== ''
                                              ? `${t('canonConstraints')}：${entry.constraints ?? ''}`
                                              : ''}
                                          </span>
                                        )}
                                        <span className={css.canonCoverage} data-covered={canonCovered.has(entry.id)}>
                                          {canonCovered.has(entry.id) ? t('canonSeen') : t('canonUnseen')}
                                        </span>
                                        <button
                                          type="button"
                                          className={css.canonEdit}
                                          onClick={() => { onEditCanon(entry) }}
                                        >
                                          {t('canonEdit')}
                                        </button>
                                        <button
                                          type="button"
                                          className={css.canonDelete}
                                          aria-label={t('canonDelete')}
                                          onClick={() => { onDeleteCanon(entry.id) }}
                                        >
                                          <MaguaIcon name="x" size={14} />
                                        </button>
                                      </li>
                                    ))}
                                  </ul>
                                )}
                                <div className={css.canonForm}>
                                  <select
                                    className={css.personaInput}
                                    value={canonKind}
                                    onChange={(event) => { setCanonKind(event.target.value as CanonKind) }}
                                  >
                                    <option value="entity">{t('canonKindEntity')}</option>
                                    <option value="fact">{t('canonKindFact')}</option>
                                    <option value="timeline">{t('canonKindTimeline')}</option>
                                  </select>
                                  <input
                                    className={css.personaInput}
                                    value={canonName}
                                    maxLength={100}
                                    placeholder={t('canonNamePlaceholder')}
                                    onChange={(event) => { setCanonName(event.target.value) }}
                                  />
                                  <input
                                    className={css.personaInput}
                                    value={canonDetail}
                                    maxLength={1000}
                                    placeholder={t('canonDetailPlaceholder')}
                                    onChange={(event) => { setCanonDetail(event.target.value) }}
                                  />
                                  <button
                                    type="button"
                                    className={css.buttonSecondary}
                                    disabled={canonBusy || canonName.trim() === ''}
                                    onClick={onSubmitCanon}
                                  >
                                    {canonBusy
                                      ? t('canonAddBusy')
                                      : canonEditingId === null ? t('canonAdd') : t('canonSaveEdit')}
                                  </button>
                                  {canonEditingId !== null && (
                                    <button type="button" className={css.buttonSecondary} onClick={onCancelCanonEdit}>
                                      {t('canonCancel')}
                                    </button>
                                  )}
                                </div>
                                <input
                                  className={css.personaInput}
                                  value={canonAliases}
                                  maxLength={200}
                                  placeholder={t('canonAliasesPlaceholder')}
                                  onChange={(event) => { setCanonAliases(event.target.value) }}
                                />
                                <input
                                  className={css.personaInput}
                                  value={canonConstraints}
                                  maxLength={1000}
                                  aria-label={t('canonConstraints')}
                                  placeholder={t('canonConstraintsPlaceholder')}
                                  onChange={(event) => { setCanonConstraints(event.target.value) }}
                                />
                              </div>
                            )}
                          </div>
                          <div className={css.brief}>
                            <button
                              type="button"
                              className={css.briefHeader}
                              aria-expanded={briefOpen}
                              onClick={() => { setBriefOpen(open => !open) }}
                            >
                              <span>{t('briefTitle')}</span>
                              <span className={css.briefChevron} aria-hidden="true">
                                <MaguaIcon name={briefOpen ? 'down' : 'next'} size={16} />
                              </span>
                            </button>
                            {briefOpen && (
                              <div className={css.briefBody}>
                                <div className={css.briefTraceRow}>
                                  <span className={css.meta}>{t('briefContextSections')} {contextBundle.sections.length}</span>
                                  <span className={css.meta}>{t('briefContextSources')} {contextBundle.citations.length}</span>
                                  {contextStale && <span className={css.briefWarning}>{t('briefContextStale')}</span>}
                                  {contextConflict && <span className={css.briefWarning}>{t('briefContextConflict')}</span>}
                                  {contextBundle.budget.trimmed && <span className={css.briefWarning}>{t('briefContextTrimmed')}</span>}
                                </div>
                                {contextBundle.citations.length > 0 && (
                                  <details className={css.briefTraceDetails}>
                                    <summary>{t('briefContextSources')} ({contextBundle.citations.length})</summary>
                                    <ul className={css.briefTraceList}>
                                      {contextBundle.citations.map(citation => (
                                        <li key={`${citation.section}:${citation.sourceKind}:${citation.sourceId}:${citation.chapterId ?? ''}`}>
                                          <code>{citation.section}</code> · <code>{citation.sourceKind}</code> · {citation.sourceId}
                                          {citation.matchTerms !== undefined && citation.matchTerms.length > 0
                                            ? ` · ${citation.matchTerms.join('、')}`
                                            : ''}
                                          {citation.freshness === 'stale' ? ` · ${t('briefContextStale')}` : ''}
                                        </li>
                                      ))}
                                    </ul>
                                  </details>
                                )}
                                {contextBundle.gaps.length > 0 && (
                                  <details className={css.briefTraceDetails}>
                                    <summary>{t('briefContextGaps')} ({contextBundle.gaps.length})</summary>
                                    <ul className={css.briefTraceList}>
                                      {contextBundle.gaps.map(gap => (
                                        <li key={gap}><code>{gap}</code></li>
                                      ))}
                                    </ul>
                                  </details>
                                )}
                                <div className={css.briefFocusRow}>
                                  <span className={css.meta}>{t('briefFocus')}</span>
                                  <input
                                    className={css.input}
                                    value={focusDraft}
                                    placeholder={t('briefFocusPlaceholder')}
                                    aria-label={t('briefFocusPlaceholder')}
                                    onChange={(event) => { setFocusDraft(event.target.value) }}
                                    onBlur={onSaveFocus}
                                    onKeyDown={(event) => {
                                      if (event.key === 'Enter') event.currentTarget.blur()
                                    }}
                                  />
                                </div>
                                <div className={css.briefFocusRangeRow}>
                                  <span className={css.meta}>{t('briefFocusExcerpt')}</span>
                                  <button
                                    type="button"
                                    className={css.secondary}
                                    disabled={selectedChapterId === null}
                                    onClick={onCaptureFocusExcerpt}
                                  >
                                    {t('briefFocusExcerptPick')}
                                  </button>
                                  {contextOverrides.focusExcerpt !== undefined && (
                                    <>
                                      <span className={css.meta}>{contextOverrides.focusExcerpt.slice(0, 60)}</span>
                                      <button
                                        type="button"
                                        className={css.secondary}
                                        onClick={onClearFocusExcerpt}
                                      >
                                        {t('briefFocusExcerptClear')}
                                      </button>
                                    </>
                                  )}
                                </div>
                                <div className={css.briefFocusRangeRow}>
                                  <span className={css.meta}>{t('briefFocusScopeCount')}</span>
                                  <input
                                    className={css.briefFocusCount}
                                    type="number"
                                    min={1}
                                    max={9999}
                                    value={focusRangeCount}
                                    aria-label={t('briefFocusScopeCount')}
                                    onChange={(event) => { setFocusRangeCount(event.target.value) }}
                                  />
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    disabled={focusRangeBusy}
                                    onClick={() => { onApplyFocusRange('count') }}
                                  >
                                    {focusRangeBusy ? t('briefFocusScopeWorking') : t('briefFocusScopeApply')}
                                  </button>
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    disabled={focusRangeBusy}
                                    onClick={() => { onApplyFocusRange('volume') }}
                                  >
                                    {t('briefFocusScopeVolume')}
                                  </button>
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    disabled={focusRangeBusy}
                                    onClick={() => { onApplyFocusRange('toEnd') }}
                                  >
                                    {t('briefFocusScopeToEnd')}
                                  </button>
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    ref={focusEntriesTriggerRef}
                                    disabled={focusEntriesBusy}
                                    onClick={onOpenFocusEntries}
                                  >
                                    {t('briefFocusEntriesOpen')}
                                  </button>
                                </div>
                                <div className={css.briefFocusRangeRow}>
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    aria-label={t('briefFocusRefreshRoster')}
                                    title={t('briefFocusRefreshRoster')}
                                    onClick={refreshFocusCharacters}
                                  >
                                    {t('briefFocusRefreshRoster')}
                                  </button>
                                  <select
                                    className={css.briefAddSelect}
                                    value={focusCharacterId}
                                    aria-label={t('briefFocusFromRoster')}
                                    onChange={(event) => { setFocusCharacterId(event.target.value) }}
                                  >
                                    <option value="">{t('briefFocusFromRoster')}</option>
                                    {focusCharacters.map(character => (
                                      <option key={character.id} value={character.id}>{character.name}</option>
                                    ))}
                                  </select>
                                  <select
                                    className={css.briefAddSelect}
                                    value={focusRole}
                                    aria-label={t('briefFocusRole')}
                                    onChange={(event) => {
                                      setFocusRole(event.target.value === 'secondary' ? 'secondary' : 'primary')
                                    }}
                                  >
                                    <option value="primary">{t('briefFocusPrimary')}</option>
                                    <option value="secondary">{t('briefFocusSecondary')}</option>
                                  </select>
                                  <button
                                    type="button"
                                    className={css.briefAddButton}
                                    disabled={focusCharacterId === ''}
                                    onClick={onAddFocusCharacter}
                                  >
                                    {t('briefFocusAdd')}
                                  </button>
                                </div>
                                {focusRangeNotice !== null && (
                                  <p className={css.briefEmpty}>{focusRangeNotice}</p>
                                )}
                                {focusEntriesNotice !== null && (
                                  <p className={css.briefEmpty}>{focusEntriesNotice}</p>
                                )}
                                {focusEntries !== null && (
                                  <div
                                    className={css.focusEntryBackdrop}
                                    role="dialog"
                                    aria-modal="true"
                                    aria-label={t('briefFocusEntriesTitle')}
                                    ref={focusEntriesDialogRef}
                                    onClick={(event) => {
                                      if (event.target === event.currentTarget) closeFocusEntries()
                                    }}
                                    onKeyDown={(event) => {
                                      if (event.key === 'Escape') {
                                        event.preventDefault()
                                        closeFocusEntries()
                                        return
                                      }
                                      if (event.key !== 'Tab') return
                                      const dialog = focusEntriesDialogRef.current
                                      if (dialog === null) return
                                      const focusables = [...dialog.querySelectorAll<HTMLElement>(
                                        'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled])',
                                      )]
                                      const first = focusables[0]
                                      const last = focusables[focusables.length - 1]
                                      if (first === undefined || last === undefined) return
                                      if (!event.shiftKey && document.activeElement === last) {
                                        event.preventDefault()
                                        first.focus()
                                      } else if (event.shiftKey && document.activeElement === first) {
                                        event.preventDefault()
                                        last.focus()
                                      }
                                    }}
                                  >
                                    <div className={css.focusEntryPanel}>
                                      <div className={css.focusEntryHeader}>
                                        <span className={css.meta}>{t('briefFocusEntriesTitle')}</span>
                                        <button
                                          type="button"
                                          className={focusEntriesScope === 'count'
                                            ? `${css.briefAddButton} ${css.focusEntryScopeActive}`
                                            : css.briefAddButton}
                                          aria-pressed={focusEntriesScope === 'count'}
                                          disabled={focusEntriesBusy}
                                          onClick={() => { switchFocusEntriesScope('count') }}
                                        >
                                          {t('briefFocusEntriesCount')}
                                        </button>
                                        <button
                                          type="button"
                                          className={focusEntriesScope === 'volume'
                                            ? `${css.briefAddButton} ${css.focusEntryScopeActive}`
                                            : css.briefAddButton}
                                          aria-pressed={focusEntriesScope === 'volume'}
                                          disabled={focusEntriesBusy}
                                          onClick={() => { switchFocusEntriesScope('volume') }}
                                        >
                                          {t('briefFocusEntriesVolume')}
                                        </button>
                                        <button
                                          type="button"
                                          className={focusEntriesScope === 'volumeFromStart'
                                            ? `${css.briefAddButton} ${css.focusEntryScopeActive}`
                                            : css.briefAddButton}
                                          aria-pressed={focusEntriesScope === 'volumeFromStart'}
                                          disabled={focusEntriesBusy}
                                          onClick={() => { switchFocusEntriesScope('volumeFromStart') }}
                                        >
                                          {t('briefFocusEntriesVolumeFromStart')}
                                        </button>
                                        <button
                                          type="button"
                                          className={css.briefAddButton}
                                          disabled={focusEntriesBusy}
                                          onClick={onSaveFocusEntries}
                                        >
                                          {focusEntriesBusy ? t('briefFocusScopeWorking') : t('briefFocusEntriesSave')}
                                        </button>
                                        <button
                                          type="button"
                                          className={css.briefAddButton}
                                          disabled={focusEntriesBusy}
                                          onClick={closeFocusEntries}
                                        >
                                          {t('briefFocusEntriesClose')}
                                        </button>
                                      </div>
                                      <p className={css.briefEmpty}>{t('briefFocusEntriesHint')}</p>
                                      <ul className={css.focusEntryList}>
                                        {focusEntries.map((entry, index) => (
                                          <li key={entry.chapterId} className={css.focusEntryRow}>
                                            <span className={css.focusEntryTitle}>{entry.title}</span>
                                            <input
                                              className={css.input}
                                              value={entry.focus}
                                              aria-label={entry.title}
                                              onChange={(event) => {
                                                const value = event.target.value
                                                setFocusEntries(current => current === null
                                                  ? current
                                                  : current.map((item, itemIndex) => itemIndex === index
                                                    ? { ...item, focus: value }
                                                    : item))
                                              }}
                                            />
                                          </li>
                                        ))}
                                      </ul>
                                    </div>
                                  </div>
                                )}
                                {(materialContextCandidates.length > 0 || canonContextCandidates.length > 0) && (
                                  <div className={css.briefAddRow}>
                                    <select
                                      className={css.briefAddSelect}
                                      value={contextAddValue}
                                      aria-label={t('briefAddPlaceholder')}
                                      onChange={(event) => { setContextAddValue(event.target.value) }}
                                    >
                                      <option value="">{t('briefAddPlaceholder')}</option>
                                      {materialContextCandidates.map(item => (
                                        <option key={`m-${item.id}`} value={`m:${item.id}`}>{item.title}</option>
                                      ))}
                                      {canonContextCandidates.map(entry => (
                                        <option key={`c-${entry.id}`} value={`c:${entry.id}`}>{entry.name}</option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      className={css.briefAddButton}
                                      disabled={contextAddValue === ''}
                                      onClick={() => {
                                        onAddIncludedContext(contextAddValue)
                                        setContextAddValue('')
                                      }}
                                    >
                                      {t('briefAddAction')}
                                    </button>
                                  </div>
                                )}
                                {brief.summary === undefined
                                  ? <p className={css.briefEmpty}>{t('briefEmpty')}</p>
                                  : <p className={css.briefText}>{brief.summary.body}</p>}
                                {brief.recentSummaries !== undefined && brief.recentSummaries.length > 0 && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefPrevious')}</span>
                                    {brief.recentSummaries.map(item => (
                                      <p key={item.chapterId} className={css.briefText}>
                                        <span className={css.briefPreviousTitle}>{item.title}</span>：{item.summary.body}
                                      </p>
                                    ))}
                                  </div>
                                )}
                                {brief.memories.length > 0 && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefMemories')}</span>
                                    <ul className={css.briefList}>
                                      {brief.memories.map((item) => {
                                        const reasons = brief.memoryReasons?.[item.id]
                                        return (
                                          <li key={item.id}>
                                            {item.title}
                                            {reasons !== undefined && (
                                              <span className={css.briefReason}>
                                                {' · '}{t('briefMatched')}: {reasons.join('、')}
                                              </span>
                                            )}
                                            {includedMaterialIds.has(item.id)
                                              ? (
                                                <button
                                                  type="button"
                                                  className={css.briefExclude}
                                                  onClick={() => { onRemoveIncludedMaterial(item.id) }}
                                                >
                                                  {t('briefRemoveInclude')}
                                                </button>
                                              )
                                              : (
                                                <button
                                                  type="button"
                                                  className={css.briefExclude}
                                                  onClick={() => { onToggleContextMaterial(item.id) }}
                                                >
                                                  {t('briefExclude')}
                                                </button>
                                              )}
                                          </li>
                                        )
                                      })}
                                    </ul>
                                  </div>
                                )}
                                {brief.canon.length > 0 && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefCanon')}</span>
                                    {brief.canon.map((item) => {
                                      const reasons = brief.canonReasons?.[item.id]
                                      return (
                                        <p key={item.id} className={css.briefText}>
                                          {item.title}
                                          {reasons !== undefined && (
                                            <span className={css.briefReason}>
                                              {' · '}{t('briefMatched')}: {reasons.join('、')}
                                            </span>
                                          )}
                                          {includedMaterialIds.has(item.id)
                                            ? (
                                              <button
                                                type="button"
                                                className={css.briefExclude}
                                                onClick={() => { onRemoveIncludedMaterial(item.id) }}
                                              >
                                                {t('briefRemoveInclude')}
                                              </button>
                                            )
                                            : (
                                              <button
                                                type="button"
                                                className={css.briefExclude}
                                                onClick={() => { onToggleContextMaterial(item.id) }}
                                              >
                                                {t('briefExclude')}
                                              </button>
                                            )}
                                        </p>
                                      )
                                    })}
                                  </div>
                                )}
                                {brief.canonEntries.length > 0 && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('canonTitle')}</span>
                                    {brief.canonEntries.map((entry) => {
                                      const reasons = brief.canonEntryReasons?.[entry.id]
                                      return (
                                        <p key={entry.id} className={css.briefText}>
                                          {t(CANON_KIND_LABEL[entry.kind])} · {entry.name}
                                          {entry.detail === '' ? '' : ` — ${entry.detail}`}
                                          {reasons !== undefined && (
                                            <span className={css.briefReason}>
                                              {' · '}{t('briefMatched')}: {reasons.join('、')}
                                            </span>
                                          )}
                                          {includedCanonIds.has(entry.id)
                                            ? (
                                              <button
                                                type="button"
                                                className={css.briefExclude}
                                                onClick={() => { onRemoveIncludedCanon(entry.id) }}
                                              >
                                                {t('briefRemoveInclude')}
                                              </button>
                                            )
                                            : (
                                              <button
                                                type="button"
                                                className={css.briefExclude}
                                                onClick={() => { onToggleContextCanon(entry.id) }}
                                              >
                                                {t('briefExclude')}
                                              </button>
                                            )}
                                        </p>
                                      )
                                    })}
                                  </div>
                                )}
                                {(includedMaterials.length > 0 || includedCanonEntries.length > 0) && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefIncluded')}</span>
                                    <ul className={css.briefList}>
                                      {includedMaterials.map(item => (
                                        <li key={item.id}>
                                          {item.title}
                                          <button
                                            type="button"
                                            className={css.briefExclude}
                                            onClick={() => { onRemoveIncludedMaterial(item.id) }}
                                          >
                                            {t('briefRemoveInclude')}
                                          </button>
                                        </li>
                                      ))}
                                      {includedCanonEntries.map(entry => (
                                        <li key={entry.id}>
                                          {entry.name}
                                          <button
                                            type="button"
                                            className={css.briefExclude}
                                            onClick={() => { onRemoveIncludedCanon(entry.id) }}
                                          >
                                            {t('briefRemoveInclude')}
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {(excludedMaterials.length > 0 || excludedCanonEntries.length > 0) && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefExcluded')}</span>
                                    <ul className={css.briefList}>
                                      {excludedMaterials.map(item => (
                                        <li key={item.id}>
                                          {item.title}
                                          <button
                                            type="button"
                                            className={css.briefExclude}
                                            onClick={() => { onToggleContextMaterial(item.id) }}
                                          >
                                            {t('briefRestore')}
                                          </button>
                                        </li>
                                      ))}
                                      {excludedCanonEntries.map(entry => (
                                        <li key={entry.id}>
                                          {entry.name}
                                          <button
                                            type="button"
                                            className={css.briefExclude}
                                            onClick={() => { onToggleContextCanon(entry.id) }}
                                          >
                                            {t('briefRestore')}
                                          </button>
                                        </li>
                                      ))}
                                    </ul>
                                  </div>
                                )}
                                {brief.voice !== undefined && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefVoice')}</span>
                                    <p className={css.briefText}>{brief.voice.title}</p>
                                  </div>
                                )}
                                {brief.persona !== undefined && (
                                  <div className={css.briefGroup}>
                                    <span className={css.fieldLabel}>{t('briefPersona')}</span>
                                    <p className={css.briefText}>
                                      {brief.persona.protagonist} · {t(PERSON_LABEL[brief.persona.person])}
                                    </p>
                                    {brief.persona.voice !== '' && (
                                      <p className={css.briefText}>{t('personaVoice')}：{brief.persona.voice}</p>
                                    )}
                                    {brief.persona.constraints !== '' && (
                                      <p className={css.briefText}>{t('personaConstraints')}：{brief.persona.constraints}</p>
                                    )}
                                  </div>
                                )}
                              </div>
                            )}
                          </div>
                        </aside>
                      )}
                      </div>
                    </>
                  )
                  : <p className={css.muted}>{t('selectChapter')}</p>}
              </div>
            </section>
          </Workspace>
        </>
      )}
      {paletteOpen && (
        <div
          className={css.paletteBackdrop}
          role="presentation"
          onMouseDown={() => { setPaletteOpen(false) }}
        >
          <div
            className={css.palette}
            role="dialog"
            aria-label={t('commandPalette')}
            onMouseDown={(event) => { event.stopPropagation() }}
          >
            <input
              autoFocus
              className={css.paletteInput}
              value={paletteQuery}
              placeholder={t('commandPalettePlaceholder')}
              aria-label={t('commandPalettePlaceholder')}
              onChange={(event) => {
                setPaletteQuery(event.target.value)
                setPaletteIndex(0)
              }}
              onKeyDown={(event) => {
                const quick = paletteShortcutIndex(event, filteredPalette.length)
                if (quick !== null) {
                  event.preventDefault()
                  const command = filteredPalette[quick]
                  if (command !== undefined && command.disabled !== true) runPaletteCommand(command)
                  return
                }
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  setPaletteIndex(index => Math.min(index + 1, Math.max(filteredPalette.length - 1, 0)))
                } else if (event.key === 'ArrowUp') {
                  event.preventDefault()
                  setPaletteIndex(index => Math.max(index - 1, 0))
                } else if (event.key === 'Enter') {
                  event.preventDefault()
                  const command = filteredPalette[paletteSafeIndex]
                  if (command !== undefined) runPaletteCommand(command)
                } else if (event.key === 'Escape') {
                  event.preventDefault()
                  setPaletteOpen(false)
                }
              }}
            />
            {filteredPalette.length === 0
              ? <p className={css.paletteEmpty}>{t('commandPaletteEmpty')}</p>
              : (
                <ul className={css.paletteList}>
                  {filteredPalette.map((command, index) => (
                    <li key={command.id}>
                      <button
                        type="button"
                        className={css.paletteItem}
                        data-active={index === paletteSafeIndex}
                        disabled={command.disabled === true}
                        onMouseEnter={() => { setPaletteIndex(index) }}
                        onClick={() => { runPaletteCommand(command) }}
                      >
                        <span>{command.label}</span>
                        {command.plugin === true && <span className={css.paletteSource}>{t('palettePluginBadge')}</span>}
                        {index < 9 && <span className={css.paletteNumber}>Alt+{index + 1}</span>}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            <p className={css.paletteHint}>{t('commandPaletteHint')}</p>
          </div>
        </div>
      )}
    </div>
  )
}
