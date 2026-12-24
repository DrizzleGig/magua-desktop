import type { ContextCitation, ContextFreshness, ContextSectionKind } from './writing-context.ts'

/** Lifecycle state of one book. */
export type BookStatus = 'writing' | 'paused' | 'completed'

/** Metadata shown by the library without loading chapter prose. */
export interface BookSummary {
  id: string
  title: string
  author: string
  description: string
  status: BookStatus
  chapterCount: number
  wordCount: number
  createdAt: string
  updatedAt: string
  archived?: boolean
  /** SHA-256 of the plain-text source when this book was imported from TXT. */
  sourceHash?: string
  /** Original plain-text file name when this book was imported from TXT. */
  sourceName?: string
}

/** One book and its ordered chapter ids. */
export interface Book extends BookSummary {
  chapterIds: string[]
}

/**
 * Read-only original-source snapshot captured atomically with a TXT import.
 * `sourceHash` is the SHA-256 of the source bytes before decoding; `text` is the
 * decoded text exactly as `decodeNovelText` returned it, so `textHash` is the
 * SHA-256 of the UTF-8 encoding of `text` and cannot be used to recompute `sourceHash`.
 */
export interface OriginSnapshot {
  /** Snapshot file format version. */
  version: 1
  /** Original TXT file name as imported. */
  sourceName: string
  /** SHA-256 of the original source bytes, lowercase hex. */
  sourceHash: string
  /** ISO-8601 timestamp captured during the import transaction. */
  capturedAt: string
  /** Non-whitespace code points in `text`. */
  chars: number
  /** SHA-256 of the UTF-8 encoding of `text`, lowercase hex; rejects altered snapshots. */
  textHash: string
  /** Decoded original text; never edited by chapter or book writes. */
  text: string
}

/** Chapter metadata without prose. */
export interface ChapterMeta {
  id: string
  bookId: string
  title: string
  order: number
  revision: number
  wordCount: number
  createdAt: string
  updatedAt: string
  /** Volume heading that contains this chapter; absent for hand-created chapters. */
  volume?: string
}

/** One chapter with prose. */
export interface Chapter extends ChapterMeta {
  content: string
  /** Local receipt for an interrupted account download. Never sent to the sync server. */
  syncReceipt?: string
}

/** One deleted chapter kept in a book's trash; restoring returns it with its records. */
export interface ChapterTrashEntry {
  version: 1
  bookId: string
  chapterId: string
  title: string
  order: number
  wordCount: number
  revision: number
  deletedAt: string
}

/** Options for moving a chapter into the trash. */
export interface DeleteChapterOptions {
  /** Trash entries kept for the book after this deletion, an integer from 1 to 50; defaults to 10. */
  keepTrash?: number
  /** Remove trash entries older than this many days, 0–3650; 0 or omitted keeps every entry by age. */
  maxTrashAgeDays?: number
}

/** Generation stage recorded in a candidate draft's provenance evidence. */
export type DraftEvidenceStage = 'draft' | 'revise'

/** Resolved model route that produced one candidate draft. */
export interface DraftEvidenceModel {
  provider: string
  model: string
  /** Adapter-owned reasoning effort actually sent; absent when the request omitted it. */
  reasoningEffort?: string
}

/** Bounded, prose-free citation frozen with one candidate draft. */
export interface DraftEvidenceCitation {
  section: ContextSectionKind
  sourceKind: ContextCitation['sourceKind']
  sourceId: string
  revision?: number
  chapterId?: string
  freshness?: ContextFreshness
  /** Display title of the cited source when the generator resolved it; never prose. */
  title?: string
}

/** Context accounting frozen with one candidate draft. */
export interface DraftEvidenceContext {
  /** Section kinds in compiled order. */
  sectionKinds: ContextSectionKind[]
  /** Number of compiled sections, before any stored-list clipping. */
  sectionCount: number
  /** Number of citations the compiled context reported, before clipping the stored citation list. */
  citationCount: number
}

/** Optional provenance snapshot for one generated candidate draft. */
export interface DraftEvidence {
  stage: DraftEvidenceStage
  /** Author instruction sent with the request, clipped to the documented character limit. */
  instruction: string
  instructionTruncated?: boolean
  model: DraftEvidenceModel
  context: DraftEvidenceContext
  /** Cited sources in compiled order, bounded to the documented count; never prose. */
  citations: DraftEvidenceCitation[]
  citationsTruncated?: boolean
  /** Context gaps reported by the compiler, bounded to the documented count. */
  gaps: string[]
  gapsTruncated?: boolean
  /** Whether the rendered context was clipped before it reached the model. */
  textTruncated: boolean
}

/** Candidate prose proposed by the agent or an import; never applied implicitly. */
export interface Draft {
  id: string
  bookId: string
  chapterId: string
  baseRevision: number
  content: string
  status: 'proposed' | 'applied' | 'discarded'
  createdAt: string
  appliedRevision?: number
  /** Source-only revisions belong to a different history. Mapped revisions use this chapter's numbering. */
  revisionScope?: 'source' | 'local'
  /** Optional generation provenance; absent for drafts from tools, imports, or older records. */
  evidence?: DraftEvidence
}

/** One locked read of a chapter and its candidates. A missing past baseline is distinct from empty prose. */
export interface DraftReviewSnapshot {
  bookTitle: string
  chapter: Chapter
  drafts: Draft[]
  /** Which earlier version supplied the current text after an undo, restore or redo. */
  restoration?: { source: 'undo' | 'redo'; revision: number }
  /** Prior texts shared by all candidates from the same revision. The current text is in chapter. */
  originals: { revision: number; content: string }[]
}

/** Source of one committed chapter revision. */
export type RevisionSource = 'author' | 'agent' | 'import' | 'undo' | 'redo'

/** One append-only revision record. */
export interface RevisionRecord {
  bookId: string
  chapterId: string
  revision: number
  contentHash: string
  previousContentHash: string | null
  at: string
  source: RevisionSource
  draftId?: string
  /** For an undo revision: the revision that was replaced. */
  undoneRevision?: number
  /** For an undo or redo revision: the revision whose prose this revision contains. */
  restoredRevision?: number
  /** For an undo or redo revision: content revisions that redo can restore next, ascending. */
  redoRevisions?: number[]
  /** For an undo revision: the applied draft that produced the undone revision. */
  undoneDraftId?: string
  /** For a batch undo: how many consecutive agent revisions were undone. */
  undoneCount?: number
  /** For a batch undo: drafts that produced the undone revisions, newest first. */
  undoneDraftIds?: string[]
}

/** Prose snapshot written before an agent revision so the author can undo it. */
export interface RevisionSnapshot {
  version: 1
  bookId: string
  chapterId: string
  revision: number
  content: string
  contentHash: string
  at: string
}

/** Whether the latest revision can be undone, and which revision it restores. */
export interface UndoAvailability {
  canUndo: boolean
  currentRevision: number
  targetRevision?: number
  source?: RevisionSource
  reason?: string
  /** Consecutive agent revisions ending at the current revision. */
  batchCount?: number
  /** Revision restored by undoing the whole consecutive agent run. */
  batchTargetRevision?: number
  /** Whether the whole consecutive agent run can be undone in one step. */
  canBatch?: boolean
  /** Whether the latest revision is an author save with a pre-save snapshot. */
  canUndoAuthor?: boolean
  /** Revision restored by undoing the latest author save. */
  authorTargetRevision?: number
}

/** Result of renaming or removing one focus term across every book. */
export interface RenameFocusResult {
  /** Books whose chapter context changed. */
  books: string[]
  /** Chapters whose focus changed. */
  chapters: number
}

/** Result of undoing one applied agent revision. */
export interface UndoResult {
  /** New chapter revision containing the restored prose. */
  chapter: Chapter
  /** Revision whose prose was restored. */
  restoredRevision: number
}

/** Result of checking one focus term across every book. */
export interface FocusTermUsage {
  /** Books with at least one chapter using the term. */
  readonly books: number
  /** Chapters whose focus uses the term. */
  readonly chapters: number
}

/** Whether the latest undo can be redone, and which prose it would restore. */
export interface RedoAvailability {
  canRedo: boolean
  currentRevision: number
  /** Revision whose prose would be restored by redo. */
  targetRevision?: number
  source?: RevisionSource
  reason?: string
}

/** Result of redoing one undo. */
export interface RedoResult {
  /** New chapter revision containing the redone prose. */
  chapter: Chapter
  /** Revision whose prose was restored. */
  restoredRevision: number
}

/** Author gate decision recorded for one chapter revision. */
export type DecisionKind = 'approved' | 'rework'

/** One author decision; the latest record for a revision is the current gate. */
/** One option considered before a chapter decision. */
export interface DecisionOption {
  id: string
  label: string
  cost: string
  risk: string
}

/** One option supplied when recording a decision. */
export interface DecisionOptionInput {
  label: string
  cost?: string
  risk?: string
}

/** A recorded chapter decision. */
export interface ChapterDecision {
  id: string
  bookId: string
  chapterId: string
  revision: number
  decision: DecisionKind
  note: string
  /** Options considered for this decision; absent on older records. */
  options?: DecisionOption[]
  /** Id of the chosen option. */
  chosenOptionId?: string
  createdAt: string
}

/** Input for recording a chapter decision. */
export interface RecordDecisionInput {
  decision: DecisionKind
  note?: string
  options?: DecisionOptionInput[]
  chosenIndex?: number
}

/** Per-chapter context exclusions and forced inclusions; ids stay in the library. */
export interface ContextOverrides {
  materialIds: string[]
  canonIds: string[]
  includeMaterialIds?: string[]
  includeCanonIds?: string[]
  /** Optional characters or subjects to boost; prefix a term with 主: or 次: to weight it. */
  focus?: string
  /** Author-selected paragraph excerpt used as paragraph-level focus; at most 300 characters. */
  focusExcerpt?: string
}

/** Input for replacing one chapter's context exclusions. */
export interface SetContextOverridesInput {
  materialIds?: string[]
  canonIds?: string[]
  includeMaterialIds?: string[]
  includeCanonIds?: string[]
  /** Optional characters or subjects; 主:/次: prefixes set weights; empty clears the focus. */
  focus?: string
  /** Author-selected paragraph excerpt; empty clears it, longer text is clipped to 300 characters. */
  focusExcerpt?: string
}

/** Input for writing one focus value across a contiguous chapter range. */
export interface SetContextFocusRangeInput {
  /** Optional character or subject; empty clears the focus in the range. */
  focus: string
  /** How many chapters to update from the start chapter, inclusive; defaults to 1. */
  count?: number
  /** Last chapter in the range, inclusive; takes precedence over count. */
  throughChapterId?: string
}

/** Chapters that received one focus change. */
export interface ContextFocusRangeResult {
  /** Updated chapter ids in book order. */
  chapterIds: string[]
  /** Applied focus text; absent when the range's focus was cleared. */
  focus?: string
}

/** One chapter's focus in a per-chapter batch. */
export interface ContextFocusEntryInput {
  chapterId: string
  /** Optional character or subject; empty clears this chapter's focus. */
  focus: string
}

/** Input for writing different focus values to several chapters in one file write. */
export interface SetContextFocusEntriesInput {
  entries: ContextFocusEntryInput[]
}

/** Result of a per-chapter focus batch. */
export interface ContextFocusEntriesResult {
  /** Updated chapter ids in book order. */
  chapterIds: string[]
}

/** One reader-perspective rating of a chapter revision, each score 1-5. */
export interface ChapterReview {
  id: string
  bookId: string
  chapterId: string
  revision: number
  payoff: number
  prose: number
  hook: number
  note: string
  createdAt: string
}

/** Input for rating one chapter. */
export interface RateChapterInput {
  payoff: number
  prose: number
  hook: number
  note?: string
}

/** One reader comment on a chapter revision. */
export interface ChapterComment {
  id: string
  bookId: string
  chapterId: string
  revision: number
  body: string
  /** Selected prose quoted by a paragraph comment. */
  quote?: string
  /** Character offset of the quote inside the chapter revision. */
  quoteOffset?: number
  createdAt: string
}

/** Input for adding a chapter comment. */
export interface AddCommentInput {
  body: string
  quote?: string
  quoteOffset?: number
}

/** Narrative person used by one book's persona card. */
export type NarrativePerson = 'first' | 'third-limited' | 'omniscient'

/** Book-level persona and hard constraints the author sets before writing. */
export interface BookPersona {
  bookId: string
  protagonist: string
  person: NarrativePerson
  voice: string
  constraints: string
  updatedAt: string
}

/** Input for saving a book persona. */
export interface SavePersonaInput {
  protagonist: string
  person: NarrativePerson
  voice?: string
  constraints?: string
}

/** Kind of a structured canon entry. */
export type CanonKind = 'entity' | 'fact' | 'timeline'

/** One structured canon entry the author maintains for a book. */
export interface CanonEntry {
  id: string
  bookId: string
  kind: CanonKind
  name: string
  detail: string
  aliases?: string[]
  /** Per-character personality constraints; only entity entries keep a non-empty value. */
  constraints?: string
  createdAt: string
}

/** Input for adding a canon entry. */
export interface AddCanonInput {
  kind: CanonKind
  name: string
  detail?: string
  aliases?: string[]
  /** Per-character personality constraints; ignored for non-entity entries. */
  constraints?: string
}

/** Input for updating a canon entry. */
export interface UpdateCanonInput {
  kind: CanonKind
  name: string
  detail?: string
  aliases?: string[]
  /** Per-character personality constraints; an omitted or empty value clears it. Ignored for non-entity entries. */
  constraints?: string
}

/** Kind of one deterministic canon check finding. */
export type CanonIssueKind = 'number-conflict' | 'alias-collision' | 'empty-detail' | 'conflict'
  | 'state-conflict' | 'timeline-conflict' | 'timeline-reference' | 'timeline-date' | 'timeline-date-order'
  | 'timeline-date-range' | 'timeline-order-cycle' | 'timeline-date-chain' | 'prose-date-order'

/** Severity of one canon check finding. */
export type CanonIssueSeverity = 'warning' | 'info'

/** One deterministic canon finding with its evidence. */
export interface CanonIssue {
  kind: CanonIssueKind
  severity: CanonIssueSeverity
  entryId?: string
  entryName?: string
  message: string
  evidence?: string
  /** Chapter that produced a prose issue; absent for canon-entry conflicts. */
  chapterId?: string
  chapterTitle?: string
  chapterOrder?: number
}

/** Result of checking one chapter or the whole book against structured canon. */
export interface CanonCheckResult {
  /** Prose and canon actually scanned. Old history entries may lack this information. */
  source?: {
    bookId: string
    /** Physical branch id, or main for legacy exception labels that read the manuscript. */
    branchId: string
    branchRevision?: number
    /** Absent only for a whole-book scan. */
    chapterId?: string
    chapterRevisions: Readonly<Record<string, number>>
    digest: string
  }
  issues: CanonIssue[]
  checkedEntries: number
  checkedAt: string
  /** Number of chapters whose prose was checked; absent for a single chapter. */
  checkedChapters?: number
  /** Whether every chapter was checked in one pass. */
  fullBook?: boolean
  /** Whether the result stopped at the issue cap before every chapter. */
  truncated?: boolean
}

/** Author decision recorded for one canon finding on one fan-fiction branch. */
export type CanonExceptionDecision = 'allow' | 'deviation'

/**
 * One revision of a branch-scoped author exception to a canon finding.
 * The branch, finding evidence, author decision, and rationale stay together;
 * an exception never applies to another branch or to a changed finding.
 */
export interface CanonException {
  /** Stable id derived from the branch and the finding fingerprint. */
  id: string
  /** Fan-fiction branch this decision belongs to. */
  branchId: string
  /** Canon entry id named by the finding; absent when only a name was available. */
  entryId?: string
  /** Canon entry name named by the finding; absent when only an id was available. */
  entryName?: string
  /** Finding category captured with the decision. */
  issueKind: CanonIssueKind
  /** Chapter id of the finding; null for canon-only findings. */
  chapterId: string | null
  /** SHA-256 of the exact finding evidence; null when the finding had no evidence field. */
  evidenceHash: string | null
  /** SHA-256 of the finding kind, severity, entry identity, chapter id, message, and exact evidence. */
  issueFingerprint: string
  /** Chapter revision reviewed for this decision; when present, a changed current revision does not match. */
  chapterRevision?: number
  /** Whether the branch permits the finding or records it as an intentional deviation. */
  decision: CanonExceptionDecision
  /** Non-empty author-authored reason for the decision. */
  reason: string
  /** ISO timestamp when this exception lineage was first recorded. */
  createdAt: string
  /** ISO timestamp when this revision of the exception was recorded. */
  updatedAt: string
  /** Revision of this exception record, starting at 1 and increasing on each update. */
  revision: number
}

/** One canon finding paired with the branch exception that exempts it. */
export interface CanonExceptionMatch {
  issue: CanonIssue
  exception: CanonException
}

/** Optional current chapter context used when evaluating pinned exceptions. */
export interface CanonExceptionFilterOptions {
  /**
   * Current chapter revisions keyed by chapter id. An exception pinning a
   * chapter revision matches only when this map carries the same revision;
   * an absent map leaves that pinned exception unexempted.
   */
  chapterRevisions?: Readonly<Record<string, number>>
}

/** Branch-scoped outcome of filtering canon findings through author exceptions. */
export interface CanonExceptionFilterResult {
  /** Input findings not exempted on the requested branch, in input order. */
  unexempted: CanonIssue[]
  /** Exempted findings paired with the applied exception record, in input order. */
  exempted: CanonExceptionMatch[]
  /** Deduplicated branch records applied to at least one finding. */
  applied: CanonException[]
  /** Deduplicated branch records that matched no current finding, including stale evidence or revision. */
  unmatched: CanonException[]
}

/** Input for recording or replacing one branch exception from a canon finding. */
export interface RecordCanonExceptionInput {
  /** Forward exactly the source returned by the check, without rebasing on today's text. */
  source?: CanonCheckResult['source']
  issue: CanonIssue
  branchId: string
  decision: CanonExceptionDecision
  reason: string
  /** ISO-compatible timestamp stored as createdAt on first record or updatedAt on update. */
  at: string
  /** Positive chapter revision being reviewed; requires issue.chapterId. */
  chapterRevision?: number
}

/** Result of recording one branch exception without mutating the existing records. */
export interface RecordCanonExceptionResult {
  /** New exception list with one record for the branch and finding. */
  exceptions: CanonException[]
  /** The revision written by this call. */
  exception: CanonException
}

/** Input for creating a book. */
export interface CreateBookInput {
  title: string
  author?: string
  description?: string
  status?: BookStatus
}

/** Input for creating a chapter. */
export interface CreateChapterInput {
  title: string
  /** Optional random receipt for this creation. The library still allocates the chapter id. */
  syncReceipt?: string
}

/** Input for a direct chapter write. */
export interface WriteChapterInput {
  content: string
  baseRevision: number
  source: RevisionSource
}

/** Input for proposing a candidate draft. */
export interface ProposeDraftInput {
  content: string
  baseRevision: number
  /** Optional provenance snapshot stored with the candidate; omitted leaves drafts unchanged. */
  evidence?: DraftEvidence
}

/** Result of importing one legacy v0.1 workspace. */
export interface LegacyImportResult {
  /** Books created in the current library. */
  books: number
  /** Chapters created across those books. */
  chapters: number
  /** Legacy entries skipped because their metadata was unreadable. */
  skipped: number
}

/** Classification of one creative note. */
export type MaterialKind = 'note' | 'voice' | 'memory' | 'canon'

/** One author-owned material note in the library. */
export interface Material {
  id: string
  title: string
  body: string
  /** Owning book id, or null for library-wide material. */
  bookId: string | null
  /** Note category; older records omit it and read as `note`. */
  kind?: MaterialKind
  /** Pinned notes are selected ahead of unrelated context. */
  pinned?: boolean
  /** Archived notes stay in the library but are excluded from writing context. */
  archived?: boolean
  createdAt: string
  updatedAt: string
}

/** Input for creating a material note. */
export interface CreateMaterialInput {
  title: string
  body?: string
  bookId?: string | null
  kind?: MaterialKind
  pinned?: boolean
  archived?: boolean
}

/** Input for changing a material note. */
export interface UpdateMaterialInput {
  title?: string
  body?: string
  bookId?: string | null
  kind?: MaterialKind
  pinned?: boolean
  archived?: boolean
}

/** One candidate draft inside a backup; ids are reassigned on restore. */
export interface BackupDraft {
  /** Original draft id, used to remap revision links. */
  sourceId?: string
  content: string
  baseRevision: number
  /** Chapter owning the verified baseline in this backup, before restore assigns new ids. */
  baseChapterId?: string
  /** Exact prose digest at the proposal's base. A legacy backup digest alone does not establish its origin. */
  baseContentHash?: string
  status: 'proposed' | 'applied' | 'discarded'
  createdAt: string
  appliedRevision?: number
  /** Source-only revisions belong to a different history. Mapped revisions use this chapter's numbering. */
  revisionScope?: 'source' | 'local'
  /** Optional provenance evidence copied with this candidate draft; older backups omit it. */
  evidence?: DraftEvidence
}

/** One pre-change prose snapshot stored before a revision, inside a backup. */
export interface BackupSnapshot {
  revision: number
  content: string
  contentHash: string
}

/** One append-only revision record inside a backup. */
export interface BackupRevision {
  revision: number
  contentHash: string
  previousContentHash: string | null
  at: string
  source: RevisionSource
  draftId?: string
  undoneRevision?: number
  restoredRevision?: number
  redoRevisions?: number[]
  undoneDraftId?: string
  undoneCount?: number
  undoneDraftIds?: string[]
  /** Pre-change prose for undo when the backup was created with `includeSnapshots`. */
  snapshot?: BackupSnapshot
}

/** One chapter's portable content inside a library backup. */
export interface BackupChapter {
  /** Original chapter id, used to remap chapter-scoped canon exceptions on restore; absent in older backups. */
  sourceId?: string
  /** Original chapter revision when the backup was created; absent in older backups. Validates pinned canon exceptions. */
  sourceRevision?: number
  title: string
  content: string
  /** Context exclusions/focus saved for this chapter; canon ids refer to the backup entry sourceId. */
  contextOverrides?: ContextOverrides
  /** Candidate drafts when the backup was created with `includeDrafts`. */
  drafts?: BackupDraft[]
  /** Append-only revision log when the backup was created with `includeHistory`. */
  revisions?: BackupRevision[]
  /** Author pre-save snapshots when the backup was created with `includeHistory` and `includeSnapshots`. */
  authorSnapshots?: BackupSnapshot[]
}

/** One canon entry inside a backup; sourceId links restored context overrides. */
export interface BackupCanonEntry {
  sourceId: string
  kind: CanonKind
  name: string
  detail: string
  aliases?: string[]
  constraints?: string
}

export interface BackupBook {
  title: string
  author: string
  description: string
  status: BookStatus
  chapters: BackupChapter[]
  /** Canon entries; absent in schema version 1 backups. */
  canon?: BackupCanonEntry[]
  /** Branch-scoped canon exceptions; absent in older backups and when none were recorded. */
  canonExceptions?: CanonException[]
  /** Immutable TXT origin snapshot; absent in older backups and for books without one. */
  originSnapshot?: OriginSnapshot
  /** Independent fanfic branch copies; absent in older backups and when no branch exists. */
  branches?: FanficBranchFile[]
}

/** One material note inside a library backup. */
export interface BackupMaterial {
  /** Original material id, used to remap restored chapter material context. */
  sourceId?: string
  title: string
  body: string
  kind: MaterialKind
  bookTitle: string | null
  pinned?: boolean
  archived?: boolean
}

/** Portable content snapshot of one library. */
export interface LibraryBackup {
  schemaVersion: 1 | 2
  createdAt: string
  books: BackupBook[]
  materials: BackupMaterial[]
}

/** Metadata of one backup file. */
export interface BackupInfo {
  name: string
  size: number
  createdAt: string
  /** Books written into this backup when it was just created. */
  books?: number
  /** Unchanged books left out by an incremental backup. */
  skippedBooks?: number
}

/** Options for creating a backup. */
export interface CreateBackupOptions {
  /** Include candidate drafts; defaults to false to keep backups small. */
  includeDrafts?: boolean
  /** Include revision history records; defaults to false. Snapshots are not included. */
  includeHistory?: boolean
  /** Include pre-change prose snapshots for undo; defaults to false. */
  includeSnapshots?: boolean
  /** Back up only these books (deduplicated); omitted means every book. Materials of omitted books are skipped. */
  bookIds?: string[]
  /**
   * Back up only these chapters; omitted means every chapter of the selected books.
   * A book with no selected chapter is left out of the backup.
   */
  chapterIds?: string[]
  /**
   * Keep only the newest N backups after writing, 1–100; omitted or 0 keeps every backup.
   */
  keepLatest?: number
  /**
   * Back up only books changed since the previous backup; omitted or false backs up every selected book.
   * With no previous backup this behaves like a full backup.
   */
  incremental?: boolean
}

/** One book available inside a backup file; index is 1-based. */
export interface BackupBookInfo {
  index: number
  title: string
  author: string
  chapters: number
  canon: number
}

/** One chapter available inside a backup book; index is 1-based. */
export interface BackupChapterInfo {
  index: number
  title: string
  /** Prose length in characters. */
  wordCount: number
}

/** Where to restore one chapter from a backup file. */
export interface RestoreBackupChapterInput {
  /** 1-based book index inside the backup. */
  bookIndex: number
  /** 1-based chapter index inside that book. */
  chapterIndex: number
  /** Target book in the current library; the chapter is appended at its end. */
  bookId: string
  /** Title override; defaults to the backup chapter title. */
  title?: string
}

/** Result of restoring one chapter from a backup. */
export interface RestoreBackupChapterResult {
  chapter: Chapter
  /** Title of the book the chapter came from. */
  sourceBook: string
}

/** Options for restoring a backup into a new library. */
export interface RestoreBackupOptions {
  /** 1-based book indexes from `listBackupContents`; omitted restores every book and material. */
  bookIndexes?: readonly number[]
  /** Also restore materials for a partial restore; defaults to false. */
  includeMaterials?: boolean
}

/** Result of restoring a backup into a new library. */
export interface RestoreResult {
  root: string
  books: number
  chapters: number
  materials: number
}

/** One full-text match inside a book. */
export interface BookSearchHit {
  chapterId: string
  chapterTitle: string
  order: number
  /** Character offset of the first match inside the chapter prose. */
  offset: number
  /** Short excerpt around the match, with whitespace collapsed. */
  snippet: string
}

/** Full-text search result for one book. */
export interface BookSearchResult {
  query: string
  hits: BookSearchHit[]
  /** Total non-overlapping matches in the book, including matches outside this page. */
  total: number
  /** Whether more matches exist beyond this page. */
  truncated: boolean
}

/** One source text anchor where a fanfic branch forked from its parent. */
export interface FanficBranchForkAnchor {
  /** Chapter whose prose the author was working in when the branch was created. */
  chapterId: string
  /** UTF-16 offset inside that chapter's content; 0 means the chapter start. */
  offset: number
}

/**
 * Metadata for one independent fanfic branch work copy. A branch owns its own
 * chapter copies and conflict revisions; it never mutates the main manuscript
 * or another branch.
 */
export interface FanficBranch {
  schemaVersion: 1
  id: string
  bookId: string
  name: string
  /** Branch this copy forked from; null means the main manuscript. */
  parentBranchId: string | null
  /** Immutable origin snapshot identity (textHash), or null when the book has none. */
  originSnapshotId: string | null
  /** Parent draft revision at fork time; main is 0. */
  baseRevision: number
  forkAnchor: FanficBranchForkAnchor | null
  createdAt: string
  updatedAt: string
  /** Incremented by one on every successful branch chapter write. */
  draftRevision: number
  chapterCount: number
  wordCount: number
}

/** One branch record and its own chapter copies. */
export interface FanficBranchFile {
  schemaVersion: 1
  branch: FanficBranch
  chapters: Chapter[]
  /** Append-only branch-local chapter revisions; absent in files written before this field. */
  revisions?: FanficBranchRevision[]
}

/** Source of one stored branch chapter revision. */
export type FanficBranchRevisionSource = 'fork' | 'author' | 'restore'

/** One stored branch-local chapter revision with its complete prose. */
export interface FanficBranchRevision {
  chapterId: string
  revision: number
  content: string
  wordCount: number
  at: string
  source: FanficBranchRevisionSource
}

/** Request to restore one branch chapter to an earlier stored revision. */
export interface RestoreFanficBranchRevisionInput {
  chapterId: string
  /** Earlier stored revision number to restore. */
  revision: number
  /** Current branch chapter revision the caller read; stale values are rejected. */
  baseRevision: number
  /** ISO timestamp override for tests; defaults to the store clock. */
  at?: string
}

/** Request to create a fanfic branch from main or another branch. */
export interface CreateFanficBranchInput {
  name: string
  /** Omitted or null forks from main; otherwise an existing branch id of the same book. */
  parentBranchId?: string | null
  forkAnchor?: FanficBranchForkAnchor | null
  /** ISO timestamp override for tests; defaults to the store clock. */
  at?: string
}

/** Request to write one branch-local chapter with optimistic concurrency. */
export interface WriteFanficBranchChapterInput {
  content: string
  /** Revision of the branch chapter the caller read; stale values are rejected. */
  baseRevision: number
  /** ISO timestamp override for tests; defaults to the store clock. */
  at?: string
}

/** One saved, nonempty selection. Offsets are UTF-16 indices in this exact revision. */
export interface SceneAnchor {
  bookId: string
  chapterId: string
  created: string
  revision: number
  start: number
  end: number
  quote: string
  question: string
}

/** A selectable, bounded excerpt from durable book records. */
export interface SceneSource {
  id: string
  kind: 'memory' | 'canon' | 'decision' | 'summary'
  title: string
  excerpt: string
  matches: string[]
}

/** The snapshot includes the search scope even when previous-chapter search is off. */
export interface ScenePreview {
  sources: SceneSource[]
  preceding: number
  snapshot: string
}

/** Per-run grants. Only the editor may request prior text. */
export interface SceneRequest {
  anchor: SceneAnchor
  runId: string
  snapshot: string
  approved: string[]
  allowSearch: boolean
  kind: 'discuss' | 'pair' | 'read'
  insert: boolean
  candidate: string
  preferences: string[]
  modelSelection?: { provider: string; model: string; reasoningEffort?: string }
}

/** Successful tool dispatch, recorded separately from the model's claims. */
export interface SceneLookup {
  name: 'find_passages' | 'recall_notes'
  query: string
  excerpts: { title: string; text: string }[]
}

/** Completed roles only. No hidden reasoning or provider metadata enters the notebook. */
export interface SceneReport {
  runId: string
  kind: 'discuss' | 'pair' | 'read'
  requests: number
  model: string
  sources: SceneSource[]
  lookups: SceneLookup[]
  turns: { role: 'editor' | 'action' | 'dialogue' | 'readerA' | 'readerB' | 'reviewer'; text: string }[]
}

/** Detached, owner-approved tasks. Scope is an opaque identity, never a path. */
export interface TeamScope {
  mode: 'fanfic' | 'roleplay' | 'creative'
  key: string
}

export interface TeamNote {
  id: string
  text: string
  archived: boolean
  origin: string
  at: string
}

export interface TeamSource {
  label: string
  text: string
}

export interface TeamRequest {
  scope: TeamScope
  revision: number
  runId: string
  /** Digest of the local editing state, checked again before returning a candidate. */
  anchor: string
  subject: string
  content: string
  question: string
  approved: string[]
  sources: TeamSource[]
  modelSelection?: { provider: string; model: string; reasoningEffort?: string }
}

export interface TeamReport {
  runId: string
  anchor: string
  question: string
  subject: string
  at: string
  model: string
  requests: number
  review: string
  answer: string
  lookups: { query: string; matches: TeamSource[] }[]
  references: string[]
}

export interface TeamBook {
  revision: number
  notes: TeamNote[]
  reports: TeamReport[]
  state: 'idle' | 'running' | 'interrupted' | 'failed' | 'stopped'
}

export interface TeamEdit {
  scope: TeamScope
  revision: number
  action: 'remember' | 'archive' | 'restore' | 'remove' | 'clear'
  id: string
  text: string
}
