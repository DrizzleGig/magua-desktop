/** Product-client types for the Magua novel Remote namespace. */
/** Explicit, transient material sent for one discussion or file proposal. */
export interface StudioRequest {
    readonly kind: 'novel' | 'fanfic' | 'explain' | 'change';
    readonly label: string;
    readonly text: string;
    readonly question: string;
    readonly previous: string;
    readonly modelSelection?: ModelSelection;
}
/** One locally installed skill under `$DSH_HOME/skills`. */
export interface LocalSkillSummary {
    readonly name: string;
    readonly description: string;
    readonly enabled: boolean;
    readonly path: string;
    readonly updatedAt: string;
    readonly version?: string;
    readonly error?: string;
}
/** A reversible local skill removal. */
export interface LocalSkillTrashEntry {
    readonly id: string;
    readonly name: string;
    readonly removedAt: string;
}
/** One previous skill version saved when an install replaced a same-named skill. */
export interface LocalSkillBackupEntry {
    readonly id: string;
    readonly name: string;
    readonly previousEnabled: boolean;
    readonly createdAt: string;
}
/** Parsed metadata of a candidate local Skill directory, without installing it. */
export interface LocalSkillManifest {
    readonly name: string;
    readonly description: string;
    readonly version?: string;
    readonly files?: readonly LocalSkillFileInfo[];
    readonly totalBytes?: number;
}
/** One file inside an inspected local Skill source. */
export interface LocalSkillFileInfo {
    readonly path: string;
    readonly bytes: number;
    readonly sha256?: string;
}
/** Result of installing or restoring one local skill. */
export interface LocalSkillChange {
    readonly skill: LocalSkillSummary;
    readonly backupId?: string;
}
/** A restricted, declarative creative template directory (no executable code). */
export interface CreativeRestrictedTemplate {
    readonly name: string;
    readonly directory: string;
    readonly bytes: number;
}
/** A generated creative-mode SKILL.md draft. */
export interface CreativeSkillDraft {
    readonly name: string;
    readonly description: string;
    readonly directory: string;
    readonly bytes: number;
}
/** One skill advertised by the internal catalog. */
export interface SkillCatalogEntry {
    readonly id: string;
    readonly name: string;
    readonly description: string;
    readonly version: string;
    readonly url: string;
    readonly sha256: string;
}
/** A validated internal skill catalog. */
export interface SkillCatalog {
    readonly schemaVersion: 1;
    readonly generatedAt: string;
    readonly entries: readonly SkillCatalogEntry[];
}
/** Loaded catalog and the exact host it came from. */
export interface SkillCatalogSnapshot {
    readonly catalog: SkillCatalog;
    readonly host: string;
}
/** Version relationship between one installed skill and its catalog entry. */
export type SkillReconciliationStatus = 'current' | 'outdated' | 'local-ahead' | 'not-installed' | 'local-only' | 'unknown';
/** One installed/catalog reconciliation row. */
export interface SkillCatalogReconciliation {
    readonly name: string;
    readonly installedVersion?: string;
    readonly catalogVersion?: string;
    readonly status: SkillReconciliationStatus;
}
/** Local catalog issue report status. */
export type SkillReportStatus = 'open' | 'resolved';
/** One local catalog issue report. */
export interface SkillReport {
    readonly id: string;
    readonly name: string;
    readonly version?: string;
    readonly reason: string;
    readonly sourceHost?: string;
    readonly status: SkillReportStatus;
    readonly createdAt: string;
    readonly resolvedAt?: string;
}
/** Local demand category. */
export type DemandCategory = 'skill' | 'feature' | 'bug';
/** Local demand lifecycle. */
export type DemandStatus = 'open' | 'planned' | 'done' | 'declined';
/** One local demand post; votes are local-only. */
export interface DemandPost {
    readonly id: string;
    readonly title: string;
    readonly body: string;
    readonly category: DemandCategory;
    readonly status: DemandStatus;
    readonly votes: number;
    readonly voted: boolean;
    readonly claimed: boolean;
    readonly claimedAt?: string;
    readonly scope: 'local';
    readonly createdAt: string;
    readonly updatedAt: string;
}
/** Filter accepted by the local demand board. */
export interface DemandFilter {
    readonly category?: DemandCategory;
    readonly status?: DemandStatus;
}
/** New local demand input. */
export interface CreateDemandInput {
    readonly title: string;
    readonly body: string;
    readonly category: DemandCategory;
}
/** Outcome of one recorded writing-generation attempt. */
export type WritingTaskStatus = 'ok' | 'timeout' | 'aborted' | 'empty' | 'failed' | 'budget';
/** Model route recorded for a generation attempt. */
export interface WritingTaskModel {
    readonly provider: string;
    readonly model: string;
    readonly reasoningEffort?: string;
}
/** Product-client view of one writing-generation task. */
export interface WritingTaskRecord {
    readonly id: string;
    readonly bookId: string;
    readonly chapterId: string;
    readonly baseRevision: number;
    readonly stage: 'draft' | 'revise' | 'review';
    readonly status: WritingTaskStatus;
    readonly elapsedMs: number;
    readonly outputChars: number;
    readonly temperature: number;
    readonly maxOutputTokens: number;
    readonly timeoutMs: number;
    readonly instruction: string;
    readonly contextSections?: number;
    readonly contextCitations?: number;
    readonly contextGaps?: readonly string[];
    readonly contextTextTruncated?: boolean;
    readonly model?: WritingTaskModel;
    readonly error?: string;
    readonly createdAt: string;
}
/** Daily writing-generation budget and current usage. */
export interface WritingBudgetStatus {
    readonly limit: number;
    readonly used: number;
    readonly remaining: number;
}
/** Lifecycle state of one book. */
export type BookStatus = 'writing' | 'paused' | 'completed';
/** Metadata shown by the library without loading chapter prose. */
export interface BookSummary {
    id: string;
    title: string;
    author: string;
    description: string;
    status: BookStatus;
    chapterCount: number;
    wordCount: number;
    createdAt: string;
    updatedAt: string;
    archived?: boolean;
    sourceHash?: string;
    sourceName?: string;
}
/** One book and its ordered chapter ids. */
export interface Book extends BookSummary {
    chapterIds: string[];
}
/** Chapter metadata without prose. */
export interface ChapterMeta {
    id: string;
    bookId: string;
    title: string;
    order: number;
    revision: number;
    wordCount: number;
    createdAt: string;
    updatedAt: string;
    volume?: string;
}
/** One chapter with prose. */
export interface Chapter extends ChapterMeta {
    content: string;
    /** Local receipt for an interrupted account download. Never sent to the sync server. */
    syncReceipt?: string;
}
/** One deleted chapter kept in a book's trash; restoring returns it with its records. */
export interface ChapterTrashEntry {
    version: 1;
    bookId: string;
    chapterId: string;
    title: string;
    order: number;
    wordCount: number;
    revision: number;
    deletedAt: string;
}
/** Options for moving a chapter into the trash. */
export interface DeleteChapterOptions {
    /** Trash entries kept for the book after this deletion, an integer from 1 to 50; defaults to 10. */
    keepTrash?: number;
    /** Remove trash entries older than this many days, 0–3650; 0 or omitted keeps every entry by age. */
    maxTrashAgeDays?: number;
}
/** Generation stage recorded in a candidate draft's provenance evidence. */
export type DraftEvidenceStage = 'draft' | 'revise';
/** Resolved model route that produced one candidate draft. */
export interface DraftEvidenceModel {
    provider: string;
    model: string;
    /** Adapter-owned reasoning effort actually sent; absent when the request omitted it. */
    reasoningEffort?: string;
}
/** Bounded, prose-free citation frozen with one candidate draft. */
export interface DraftEvidenceCitation {
    section: 'constraint' | 'persona' | 'current' | 'canon' | 'memory' | 'summary' | 'focus' | 'style';
    sourceKind: 'persona' | 'current' | 'material' | 'canon' | 'chapter';
    sourceId: string;
    revision?: number;
    chapterId?: string;
    freshness?: 'fresh' | 'stale' | 'unknown';
    /** Display title of the cited source when the generator resolved it; never prose. */
    title?: string;
}
/** Context accounting frozen with one candidate draft. */
export interface DraftEvidenceContext {
    /** Section kinds in compiled order. */
    sectionKinds: Array<'constraint' | 'persona' | 'current' | 'canon' | 'memory' | 'summary' | 'focus' | 'style'>;
    /** Number of compiled sections, before any stored-list clipping. */
    sectionCount: number;
    /** Number of citations the compiled context reported, before clipping the stored citation list. */
    citationCount: number;
}
/** Optional provenance snapshot for one generated candidate draft. */
export interface DraftEvidence {
    stage: DraftEvidenceStage;
    /** Author instruction sent with the request, clipped to the documented character limit. */
    instruction: string;
    instructionTruncated?: boolean;
    model: DraftEvidenceModel;
    context: DraftEvidenceContext;
    /** Cited sources in compiled order, bounded to the documented count; never prose. */
    citations: DraftEvidenceCitation[];
    citationsTruncated?: boolean;
    /** Context gaps reported by the compiler, bounded to the documented count. */
    gaps: string[];
    gapsTruncated?: boolean;
    /** Whether the rendered context was clipped before it reached the model. */
    textTruncated: boolean;
}
/** Candidate prose proposed by the agent or an import; never applied implicitly. */
export interface Draft {
    id: string;
    bookId: string;
    chapterId: string;
    baseRevision: number;
    content: string;
    status: 'proposed' | 'applied' | 'discarded';
    createdAt: string;
    appliedRevision?: number;
    /** Source-only revisions belong to a different history. Mapped revisions use this chapter's numbering. */
    revisionScope?: 'source' | 'local';
    /** Optional generation provenance; absent for drafts from tools, imports, or older records. */
    evidence?: DraftEvidence;
}
/** One locked read of a chapter and its candidates. A missing past baseline is distinct from empty prose. */
export interface DraftReviewSnapshot {
    bookTitle: string;
    chapter: Chapter;
    drafts: Draft[];
    /** Which earlier version supplied the current text after an undo, restore or redo. */
    restoration?: {
        source: 'undo' | 'redo';
        revision: number;
    };
    /** Prior texts shared by all candidates from the same revision. The current text is in chapter. */
    originals: {
        revision: number;
        content: string;
    }[];
}
/** Source of one committed chapter revision. */
export type RevisionSource = 'author' | 'agent' | 'import' | 'undo' | 'redo';
/** One append-only revision record. */
export interface RevisionRecord {
    bookId: string;
    chapterId: string;
    revision: number;
    contentHash: string;
    previousContentHash: string | null;
    at: string;
    source: RevisionSource;
    draftId?: string;
    undoneRevision?: number;
    restoredRevision?: number;
    redoRevisions?: number[];
    undoneDraftId?: string;
    undoneCount?: number;
    undoneDraftIds?: string[];
}
/** Author gate decision recorded for one chapter revision. */
export type DecisionKind = 'approved' | 'rework';
/** One author decision; the latest record for a revision is the current gate. */
/** One option considered before a chapter decision. */
export interface DecisionOption {
    id: string;
    label: string;
    cost: string;
    risk: string;
}
/** One option supplied when recording a decision. */
export interface DecisionOptionInput {
    label: string;
    cost?: string;
    risk?: string;
}
export interface ChapterDecision {
    id: string;
    bookId: string;
    chapterId: string;
    revision: number;
    decision: DecisionKind;
    note: string;
    options?: DecisionOption[];
    chosenOptionId?: string;
    createdAt: string;
}
/** Input for recording a chapter decision. */
export interface RecordDecisionInput {
    decision: DecisionKind;
    note?: string;
    options?: DecisionOptionInput[];
    chosenIndex?: number;
}
/** Per-chapter context exclusions and forced inclusions; ids stay in the library. */
export interface ContextOverrides {
    materialIds: string[];
    canonIds: string[];
    includeMaterialIds?: string[];
    includeCanonIds?: string[];
    /** Optional characters or subjects to boost; prefix a term with 主: or 次: to weight it. */
    focus?: string;
    /** Author-selected paragraph excerpt used as paragraph-level focus; at most 300 characters. */
    focusExcerpt?: string;
}
/** Input for replacing one chapter's context exclusions. */
export interface SetContextOverridesInput {
    materialIds?: string[];
    canonIds?: string[];
    includeMaterialIds?: string[];
    includeCanonIds?: string[];
    /** Optional characters or subjects; 主:/次: prefixes set weights; empty clears the focus. */
    focus?: string;
    /** Author-selected paragraph excerpt used as paragraph-level focus; at most 300 characters. */
    focusExcerpt?: string;
}
/** Input for writing one focus value across a contiguous chapter range. */
export interface SetContextFocusRangeInput {
    /** Optional character or subject; empty clears the focus in the range. */
    focus: string;
    /** How many chapters to update from the start chapter, inclusive; defaults to 1. */
    count?: number;
    /** Last chapter in the range, inclusive; takes precedence over count. */
    throughChapterId?: string;
}
/** Chapters that received one focus change. */
export interface ContextFocusRangeResult {
    /** Updated chapter ids in book order. */
    chapterIds: string[];
    /** Applied focus text; absent when the range's focus was cleared. */
    focus?: string;
}
/** One chapter's focus in a per-chapter batch. */
export interface ContextFocusEntryInput {
    chapterId: string;
    /** Optional character or subject; empty clears this chapter's focus. */
    focus: string;
}
/** Input for writing different focus values to several chapters in one file write. */
export interface SetContextFocusEntriesInput {
    entries: ContextFocusEntryInput[];
}
/** Result of a per-chapter focus batch. */
export interface ContextFocusEntriesResult {
    /** Updated chapter ids in book order. */
    chapterIds: string[];
}
/** One reader-perspective rating of a chapter revision, each score 1-5. */
export interface ChapterReview {
    id: string;
    bookId: string;
    chapterId: string;
    revision: number;
    payoff: number;
    prose: number;
    hook: number;
    note: string;
    createdAt: string;
}
/** Input for rating one chapter. */
export interface RateChapterInput {
    payoff: number;
    prose: number;
    hook: number;
    note?: string;
}
/** One reader comment on a chapter revision. */
export interface ChapterComment {
    id: string;
    bookId: string;
    chapterId: string;
    revision: number;
    body: string;
    quote?: string;
    quoteOffset?: number;
    createdAt: string;
}
/** Input for adding a chapter comment. */
export interface AddCommentInput {
    body: string;
    quote?: string;
    quoteOffset?: number;
}
/** Narrative person used by one book's persona card. */
export type NarrativePerson = 'first' | 'third-limited' | 'omniscient';
/** Book-level persona and hard constraints the author sets before writing. */
export interface BookPersona {
    bookId: string;
    protagonist: string;
    person: NarrativePerson;
    voice: string;
    constraints: string;
    updatedAt: string;
}
/** Input for saving a book persona. */
export interface SavePersonaInput {
    protagonist: string;
    person: NarrativePerson;
    voice?: string;
    constraints?: string;
}
/** Kind of a structured canon entry. */
export type CanonKind = 'entity' | 'fact' | 'timeline';
/** One structured canon entry the author maintains for a book. */
export interface CanonEntry {
    id: string;
    bookId: string;
    kind: CanonKind;
    name: string;
    detail: string;
    aliases?: string[];
    /** Per-character personality constraints; only entity entries keep a non-empty value. */
    constraints?: string;
    createdAt: string;
}
/** Input for adding a canon entry. */
export interface AddCanonInput {
    kind: CanonKind;
    name: string;
    detail?: string;
    aliases?: string[];
    /** Per-character personality constraints; ignored for non-entity entries. */
    constraints?: string;
}
/** Input for updating a canon entry. */
export interface UpdateCanonInput {
    kind: CanonKind;
    name: string;
    detail?: string;
    aliases?: string[];
    /** Per-character personality constraints; an omitted or empty value clears it. Ignored for non-entity entries. */
    constraints?: string;
}
/** Input for creating a book. */
export interface CreateBookInput {
    title: string;
    author?: string;
    description?: string;
    status?: BookStatus;
}
/** Input for creating a chapter. */
export interface CreateChapterInput {
    title: string;
    /** Optional random receipt for this creation. The library still allocates the chapter id. */
    syncReceipt?: string;
}
/** Input for a direct chapter write. */
export interface WriteChapterInput {
    content: string;
    baseRevision: number;
    source: RevisionSource;
}
/** Classification of one creative note. */
export type MaterialKind = 'note' | 'voice' | 'memory' | 'canon';
/** One author-owned material note in the library. */
export interface Material {
    id: string;
    title: string;
    body: string;
    bookId: string | null;
    kind?: MaterialKind;
    pinned?: boolean;
    archived?: boolean;
    createdAt: string;
    updatedAt: string;
}
/** Input for creating a material note. */
export interface CreateMaterialInput {
    title: string;
    body?: string;
    bookId?: string | null;
    kind?: MaterialKind;
    pinned?: boolean;
    archived?: boolean;
}
/** Input for changing a material note. */
export interface UpdateMaterialInput {
    title?: string;
    body?: string;
    bookId?: string | null;
    kind?: MaterialKind;
    pinned?: boolean;
    archived?: boolean;
}
/** Options for creating a backup. */
export interface CreateBackupOptions {
    /** Include candidate drafts; defaults to false. */
    includeDrafts?: boolean;
    /** Include revision history records; defaults to false. */
    includeHistory?: boolean;
    /** Include pre-change prose snapshots for undo; defaults to false. */
    includeSnapshots?: boolean;
    /** Back up only these books (deduplicated); omitted means every book. */
    bookIds?: string[];
    /**
     * Back up only these chapters; omitted means every chapter of the selected books.
     * A book with no selected chapter is left out of the backup.
     */
    chapterIds?: string[];
    /**
     * Keep only the newest N backups after writing, 1–100; omitted or 0 keeps every backup.
     */
    keepLatest?: number;
    /**
     * Back up only books changed since the previous backup; omitted or false backs up every selected book.
     * With no previous backup this behaves like a full backup.
     */
    incremental?: boolean;
}
/** Metadata of one backup file. */
export interface BackupInfo {
    name: string;
    size: number;
    createdAt: string;
    /** Books written into this backup when it was just created. */
    books?: number;
    /** Unchanged books left out by an incremental backup. */
    skippedBooks?: number;
}
/** One book available inside a backup file; index is 1-based. */
export interface BackupBookInfo {
    index: number;
    title: string;
    author: string;
    chapters: number;
    canon: number;
}
/** One chapter available inside a backup book; index is 1-based. */
export interface BackupChapterInfo {
    index: number;
    title: string;
    /** Prose length in characters. */
    wordCount: number;
}
/** Where to restore one chapter from a backup file. */
export interface RestoreBackupChapterInput {
    /** 1-based book index inside the backup. */
    bookIndex: number;
    /** 1-based chapter index inside that book. */
    chapterIndex: number;
    /** Target book in the current library; the chapter is appended at its end. */
    bookId: string;
    /** Title override; defaults to the backup chapter title. */
    title?: string;
}
/** Result of restoring one chapter from a backup. */
export interface RestoreBackupChapterResult {
    chapter: Chapter;
    /** Title of the book the chapter came from. */
    sourceBook: string;
}
/** Options for restoring a backup into a new library. */
export interface RestoreBackupOptions {
    /** 1-based book indexes; omitted restores every book and material. */
    bookIndexes?: readonly number[];
    /** Also restore materials for a partial restore; defaults to false. */
    includeMaterials?: boolean;
}
/** Result of restoring a backup into a new library. */
export interface RestoreResult {
    root: string;
    books: number;
    chapters: number;
    materials: number;
}
/** One full-text match inside a book. */
export interface BookSearchHit {
    chapterId: string;
    chapterTitle: string;
    order: number;
    offset: number;
    snippet: string;
}
/** Full-text search result for one book. */
export interface BookSearchResult {
    query: string;
    hits: BookSearchHit[];
    /** Total non-overlapping matches in the book, including matches outside this page. */
    total: number;
    /** Whether more matches exist beyond this page. */
    truncated: boolean;
}
/** Library readiness exposed to the product client. */
export interface NovelStatus {
    ready: boolean;
    root?: string;
}
/** Whether the latest revision can be undone, and which revision it restores. */
export interface UndoAvailability {
    /** Whether the latest revision is an undoable AI change. */
    readonly canUndo: boolean;
    /** Revision currently on disk. */
    readonly currentRevision: number;
    /** Revision whose prose would be restored. */
    readonly targetRevision?: number;
    /** Source of the current revision. */
    readonly source?: 'author' | 'agent' | 'import' | 'undo' | 'redo';
    /** Why undo is unavailable. */
    readonly reason?: string;
    /** Consecutive agent revisions ending at the current revision. */
    readonly batchCount?: number;
    /** Revision restored by undoing the whole consecutive agent run. */
    readonly batchTargetRevision?: number;
    /** Whether the latest revision is an author save with a pre-save snapshot. */
    readonly canUndoAuthor?: boolean;
    /** Revision restored by undoing the latest author save. */
    readonly authorTargetRevision?: number;
    /** Whether the whole consecutive agent run can be undone in one step. */
    readonly canBatch?: boolean;
}
/** Result of undoing one applied agent revision. */
export interface UndoResult {
    /** New chapter revision containing the restored prose. */
    readonly chapter: Chapter;
    /** Revision whose prose was restored. */
    readonly restoredRevision: number;
}
/** Result of checking one focus term across every book. */
export interface FocusTermUsage {
    /** Books with at least one chapter using the term. */
    readonly books: number;
    /** Chapters whose focus uses the term. */
    readonly chapters: number;
}
/** Whether the latest undo can be redone, and which prose it would restore. */
export interface RedoAvailability {
    /** Whether the latest revision is a redoable undo. */
    readonly canRedo: boolean;
    /** Revision currently on disk. */
    readonly currentRevision: number;
    /** Revision whose prose would be restored by redo. */
    readonly targetRevision?: number;
    /** Source of the current revision. */
    readonly source?: 'author' | 'agent' | 'import' | 'undo' | 'redo';
    /** Why redo is unavailable. */
    readonly reason?: string;
}
/** Result of redoing one undo. */
export interface RedoResult {
    /** New chapter revision containing the redone prose. */
    readonly chapter: Chapter;
    /** Revision whose prose was restored. */
    readonly restoredRevision: number;
}
/** Deterministic canon finding categories. */
export type CanonIssueKind = 'number-conflict' | 'alias-collision' | 'empty-detail' | 'conflict' | 'state-conflict' | 'timeline-conflict' | 'timeline-reference' | 'timeline-date' | 'timeline-date-order' | 'timeline-date-range' | 'timeline-order-cycle' | 'timeline-date-chain' | 'prose-date-order';
/** One deterministic canon finding with its evidence. */
export interface CanonIssue {
    /** Finding category. */
    readonly kind: CanonIssueKind;
    /** Warning or informational note. */
    readonly severity: 'warning' | 'info';
    /** Related canon entry. */
    readonly entryId?: string;
    /** Related canon entry name. */
    readonly entryName?: string;
    /** Author-facing explanation. */
    readonly message: string;
    /** Chapter sentence or entry pair supporting the finding. */
    readonly evidence?: string;
    /** Chapter that produced a prose issue; absent for canon-entry conflicts. */
    readonly chapterId?: string;
    /** Chapter title that produced a prose issue. */
    readonly chapterTitle?: string;
    /** Book order of the chapter that produced a prose issue. */
    readonly chapterOrder?: number;
}
/** Result of checking one chapter or the whole book against structured canon. */
export interface CanonCheckResult {
    /** Prose and canon actually scanned. Old history entries may lack this information. */
    source?: {
        bookId: string;
        /** Physical branch id, or main for legacy exception labels that read the manuscript. */
        branchId: string;
        branchRevision?: number;
        /** Absent only for a whole-book scan. */
        chapterId?: string;
        chapterRevisions: Readonly<Record<string, number>>;
        digest: string;
    };
    /** Deterministic findings, warnings first. */
    readonly issues: CanonIssue[];
    /** Number of canon entries checked. */
    readonly checkedEntries: number;
    /** Check timestamp. */
    readonly checkedAt: string;
    /** Number of chapters whose prose was checked; absent for a single chapter. */
    readonly checkedChapters?: number;
    /** Whether every chapter was checked in one pass. */
    readonly fullBook?: boolean;
    /** Whether the result stopped at the issue cap before every chapter. */
    readonly truncated?: boolean;
}
/** Author decision recorded for one canon finding on one fan-fiction branch. */
export type CanonExceptionDecision = 'allow' | 'deviation';
/**
 * One revision of a branch-scoped author exception to a canon finding.
 * The branch, finding evidence, author decision, and rationale stay together;
 * an exception never applies to another branch or to a changed finding.
 */
export interface CanonException {
    /** Stable id derived from the branch and the finding fingerprint. */
    id: string;
    /** Fan-fiction branch this decision belongs to. */
    branchId: string;
    /** Canon entry id named by the finding; absent when only a name was available. */
    entryId?: string;
    /** Canon entry name named by the finding; absent when only an id was available. */
    entryName?: string;
    /** Finding category captured with the decision. */
    issueKind: CanonIssueKind;
    /** Chapter id of the finding; null for canon-only findings. */
    chapterId: string | null;
    /** SHA-256 of the exact finding evidence; null when the finding had no evidence field. */
    evidenceHash: string | null;
    /** SHA-256 of the finding kind, severity, entry identity, chapter id, message, and exact evidence. */
    issueFingerprint: string;
    /** Chapter revision reviewed for this decision; when present, a changed current revision does not match. */
    chapterRevision?: number;
    /** Whether the branch permits the finding or records it as an intentional deviation. */
    decision: CanonExceptionDecision;
    /** Non-empty author-authored reason for the decision. */
    reason: string;
    /** ISO timestamp when this exception lineage was first recorded. */
    createdAt: string;
    /** ISO timestamp when this revision of the exception was recorded. */
    updatedAt: string;
    /** Revision of this exception record, starting at 1 and increasing on each update. */
    revision: number;
}
/** One canon finding paired with the branch exception that exempts it. */
export interface CanonExceptionMatch {
    issue: CanonIssue;
    exception: CanonException;
}
/** Optional current chapter context used when evaluating pinned exceptions. */
export interface CanonExceptionFilterOptions {
    /**
     * Current chapter revisions keyed by chapter id. An exception pinning a
     * chapter revision matches only when this map carries the same revision;
     * an absent map leaves that pinned exception unexempted.
     */
    chapterRevisions?: Readonly<Record<string, number>>;
}
/** Branch-scoped outcome of filtering canon findings through author exceptions. */
export interface CanonExceptionFilterResult {
    /** Input findings not exempted on the requested branch, in input order. */
    unexempted: CanonIssue[];
    /** Exempted findings paired with the applied exception record, in input order. */
    exempted: CanonExceptionMatch[];
    /** Deduplicated branch records applied to at least one finding. */
    applied: CanonException[];
    /** Deduplicated branch records that matched no current finding, including stale evidence or revision. */
    unmatched: CanonException[];
}
/** Input for recording or replacing one branch exception from a canon finding. */
export interface RecordCanonExceptionInput {
    /** Forward exactly the source returned by the check, without rebasing on today's text. */
    source?: CanonCheckResult['source'];
    issue: CanonIssue;
    branchId: string;
    decision: CanonExceptionDecision;
    reason: string;
    /** ISO-compatible timestamp stored as createdAt on first record or updatedAt on update. */
    at: string;
    /** Positive chapter revision being reviewed; requires issue.chapterId. */
    chapterRevision?: number;
}
/** Result of recording one branch exception without mutating the existing records. */
export interface RecordCanonExceptionResult {
    /** New exception list with one record for the branch and finding. */
    exceptions: CanonException[];
    /** The revision written by this call. */
    exception: CanonException;
}
/** Preview of one plain-text source before the author confirms the import. */
export interface TextBookPreview {
    /** Absolute source path that will be re-read on import. */
    readonly path: string;
    /** Source file name shown to the author. */
    readonly fileName: string;
    /** Encoding that decoded the source without replacement characters. */
    readonly encoding: 'utf-8' | 'gb18030';
    /** Suggested book title. */
    readonly title: string;
    /** Parsed author, or an empty string. */
    readonly author: string;
    /** Parsed introduction, or an empty string. */
    readonly description: string;
    /** Every chapter record, including the preface. */
    readonly chapterCount: number;
    /** Numbered `第N章` headings, excluding the preface. */
    readonly numberedChapterCount: number;
    /** Distinct volume headings. */
    readonly volumeCount: number;
    /** Volume headings in source order. */
    readonly volumes: string[];
    /** First chapter heading. */
    readonly firstChapterTitle: string;
    /** Last chapter heading. */
    readonly lastChapterTitle: string;
    /** Non-whitespace characters across every chapter. */
    readonly totalChars: number;
    /** Source size in bytes. */
    readonly sourceBytes: number;
    /** SHA-256 of the source bytes. */
    readonly sourceHash: string;
    /** Non-fatal parser findings. */
    readonly warnings: string[];
    /** Existing book with the same source hash, when one is present. */
    readonly duplicateOf: {
        readonly id: string;
        readonly title: string;
    } | null;
}
/** Author confirmation for one plain-text import. */
export interface TextBookImportInput {
    /** Absolute source path returned by the preview. */
    readonly path: string;
    /** Optional title override; the parsed title is used when empty. */
    readonly title?: string;
    /** Preview hash; the import refuses a source that changed after preview. */
    readonly sourceHash?: string;
    /** Author explicitly accepted a second copy of the same source. */
    readonly allowDuplicate?: boolean;
}
/**
 * Read-only original-source snapshot captured atomically with a TXT import.
 * `sourceHash` is the SHA-256 of the source bytes before decoding; `text` is the decoded
 * text exactly as the importer decoded it, so `textHash` is the SHA-256 of its UTF-8
 * bytes and does not recompute `sourceHash`.
 */
export interface OriginSnapshot {
    /** Snapshot file format version. */
    version: 1;
    /** Original TXT file name as imported. */
    sourceName: string;
    /** SHA-256 of the original source bytes, lowercase hex. */
    sourceHash: string;
    /** ISO-8601 timestamp captured during the import transaction. */
    capturedAt: string;
    /** Non-whitespace code points in `text`. */
    chars: number;
    /** SHA-256 of the UTF-8 encoding of `text`, lowercase hex. */
    textHash: string;
    /** Decoded original text; never edited by chapter or book writes. */
    text: string;
}
/** Result of one committed plain-text import. */
export interface TextBookImportResult {
    /** The created book. */
    readonly book: Book;
    /** Imported chapter records, including the preface. */
    readonly chapterCount: number;
    /** Imported volume headings. */
    readonly volumeCount: number;
    /** Wall-clock duration of read, parse, and commit. */
    readonly elapsedMs: number;
}
/** Result of importing one legacy v0.1 workspace. */
export interface LegacyImportResult {
    /** Books created in the current library. */
    books: number;
    /** Chapters created across those books. */
    chapters: number;
    /** Legacy entries skipped because their metadata was unreadable. */
    skipped: number;
}
/** Explicit model route for one independent generation request. */
export interface ModelSelection {
    /** Registered provider route. */
    provider: string;
    /** Provider-owned model id. */
    model: string;
    /** Adapter-owned reasoning effort; absent follows adapter defaults. */
    reasoningEffort?: string;
}
/** One character reply request from the character-chat surface. */
export interface CharacterReplyInput {
    /** Display name used when addressing the character. */
    name: string;
    /** Author-facing remark, when set. */
    remark: string;
    /** Persona and knowledge-boundary notes. */
    persona: string;
    /** Local thread history, oldest first. */
    history: ReadonlyArray<{
        role: 'author' | 'character';
        text: string;
    }>;
    /** New author message. */
    message: string;
    /** Author-confirmed relationship note for this character and branch; blank or absent omits it. */
    relationshipMemory?: string;
    /** Explicit model route for this request; omitted uses the Host default model. */
    modelSelection?: ModelSelection;
}
/** One writing-analysis request for voice, canon, or memory. */
export interface MaterialAnalysisInput {
    /** Which material profile to extract. */
    kind: 'voice' | 'canon' | 'memory';
    /** Sample prose to analyze. */
    sample: string;
    /** Explicit model route for this request; omitted uses the Host default model. */
    modelSelection?: ModelSelection;
}
/** One source text anchor where a fanfic branch forked from its parent. */
export interface FanficBranchForkAnchor {
    chapterId: string;
    offset: number;
}
/** Metadata for one independent fanfic branch work copy. */
export interface FanficBranch {
    schemaVersion: 1;
    id: string;
    bookId: string;
    name: string;
    parentBranchId: string | null;
    originSnapshotId: string | null;
    baseRevision: number;
    forkAnchor: FanficBranchForkAnchor | null;
    createdAt: string;
    updatedAt: string;
    draftRevision: number;
    chapterCount: number;
    wordCount: number;
}
/** One fanfic branch record with its own chapter copies. */
export interface FanficBranchFile {
    schemaVersion: 1;
    branch: FanficBranch;
    chapters: Chapter[];
    revisions?: FanficBranchRevision[];
}
export type FanficBranchRevisionSource = 'fork' | 'author' | 'restore';
export interface FanficBranchRevision {
    chapterId: string;
    revision: number;
    content: string;
    wordCount: number;
    at: string;
    source: FanficBranchRevisionSource;
}
export interface RestoreFanficBranchRevisionInput {
    chapterId: string;
    revision: number;
    baseRevision: number;
    at?: string;
}
/** Request to create a fanfic branch from main or another branch. */
export interface CreateFanficBranchInput {
    name: string;
    parentBranchId?: string | null;
    forkAnchor?: FanficBranchForkAnchor | null;
    at?: string;
}
/** Request to write one branch-local chapter with optimistic concurrency. */
export interface WriteFanficBranchChapterInput {
    content: string;
    baseRevision: number;
    at?: string;
}
/** Whether a creative project requests a capability in its manifest. */
export type CreativeProjectPermission = 'enabled' | 'disabled';
/** Capability permissions requested by a creative project declaration. */
export interface CreativeProjectPermissions {
    readonly execution: CreativeProjectPermission;
    readonly network: CreativeProjectPermission;
}
/** Declaration of one creative project; every path is a relative POSIX path. */
export interface CreativeProjectManifest {
    readonly schemaVersion: 1;
    readonly kind: 'skill' | 'restricted-template';
    readonly name: string;
    readonly description: string;
    readonly version: string;
    readonly files: readonly string[];
    readonly samples: readonly string[];
    readonly permissions: CreativeProjectPermissions;
}
/** One creative project declaration together with its files and samples. */
export interface CreativeProjectInput {
    readonly manifest: CreativeProjectManifest;
    readonly files: Readonly<Record<string, string>>;
    readonly samples: Readonly<Record<string, string>>;
}
/** One located validation failure of a creative project. */
export interface CreativeProjectIssue {
    readonly code: string;
    readonly message: string;
    readonly path?: string;
}
/** Result of validating one creative project declaration. */
export interface CreativeProjectReport {
    readonly ok: boolean;
    readonly digest: string;
    readonly issues: readonly CreativeProjectIssue[];
    readonly mode: 'validation-only' | 'blocked' | 'runnable';
}
/** Summary of one stored creative project. */
export interface CreativeProjectSummary {
    readonly name: string;
    readonly kind: 'skill' | 'restricted-template';
    readonly version: string;
    readonly description: string;
    readonly updatedAt: string;
    readonly digest: string;
    readonly ok: boolean;
    readonly issueCount: number;
}
//# sourceMappingURL=types.d.ts.map