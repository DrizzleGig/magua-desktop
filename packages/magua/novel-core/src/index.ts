/**
 * Magua novel domain core. One `NovelLibrary` owns one author-selected
 * library directory and is the only writer of its books, chapters, drafts and
 * revision history. Agent tools and UI both go through this package; neither
 * writes novel files directly.
 */
export { NovelConflictError, NovelError, NovelNotFoundError } from './errors.ts'
export type { NovelErrorCode } from './errors.ts'
export { countWords, hashContent, NovelLibrary } from './store.ts'
export { checkCanonEntries, isFanficBranchId, parseChineseNumber } from './canon-check.ts'
export {
  canonIssueFingerprint, filterCanonIssues, recordCanonException, remapRestoredCanonExceptions, revokeCanonException,
} from './canon-exceptions.ts'
export type {
  RemapRestoredCanonExceptionsInput, RestoredCanonChapterMap, RestoredCanonEntryMap,
} from './canon-exceptions.ts'
export { selectContext, selectRecentChapterSummaries } from './context-select.ts'
export type { ContextSelection, RecentChapterSummary, SelectContextInput } from './context-select.ts'
export { compileWritingContext, renderWritingContext } from './writing-context.ts'
export { resolveWritingRoute } from './writing-route.ts'
export type { WritingRoutePolicy } from './writing-route.ts'
export { boundDraftEvidence, buildDraftEvidence, DRAFT_EVIDENCE_LIMITS } from './draft-evidence.ts'
export type { BuildDraftEvidenceInput, DraftEvidenceContextInput } from './draft-evidence.ts'
export { blindPair, resolveBlindChoice, runDraftRevise, runWritingAttempt } from './writing-run.ts'
export type {
  BlindPair, DraftReviseOptions, DraftReviseResult, WritingAttemptFailure, WritingAttemptOptions,
  WritingAttemptResult, WritingFailureKind,
} from './writing-run.ts'
export type {
  CompileWritingContextInput, ContextBudget, ContextBundle, ContextCitation, ContextFreshness,
  ContextSection, ContextSectionKind, ContextSources, WritingPersona, WritingStage,
} from './writing-context.ts'
export { decodeNovelText, parseNovelText } from './text-import.ts'
export type {
  DecodedNovelText, ImportTextBookInput, ParsedTextBook, ParsedTextChapter, TextEncoding,
} from './text-import.ts'
export type {
  AddCanonInput, AddCommentInput, BackupBook, BackupBookInfo, BackupCanonEntry, BackupChapter, BackupChapterInfo,
  BackupDraft, BackupInfo, BackupMaterial,
  BackupRevision,
  BackupSnapshot,
  Book, BookPersona, BookSearchHit,
  BookSearchResult, BookStatus,
  BookSummary, CanonCheckResult, CanonEntry, CanonIssue, CanonIssueKind, CanonIssueSeverity, CanonKind,
  CanonException, CanonExceptionDecision, CanonExceptionFilterOptions, CanonExceptionFilterResult,
  CanonExceptionMatch,
  Chapter, ChapterComment, ChapterDecision, ChapterMeta, ChapterReview, ChapterTrashEntry, ContextOverrides, CreateBackupOptions,
  DeleteChapterOptions,
  CreateBookInput, DecisionOption,
  DecisionOptionInput, DraftReviewSnapshot,
  CreateChapterInput, CreateMaterialInput, DecisionKind, Draft, DraftEvidence, DraftEvidenceCitation,
  DraftEvidenceContext, DraftEvidenceModel, DraftEvidenceStage, LegacyImportResult, LibraryBackup, Material,
  NarrativePerson, OriginSnapshot, ProposeDraftInput, RateChapterInput, RecordDecisionInput, RestoreBackupChapterInput,
  RecordCanonExceptionInput, RecordCanonExceptionResult,
  RestoreBackupChapterResult, RestoreBackupOptions, RestoreResult, RevisionRecord,
  RevisionSnapshot, RevisionSource, RedoAvailability, RedoResult, SavePersonaInput, SetContextOverridesInput,
  SetContextFocusRangeInput, ContextFocusRangeResult,
  SetContextFocusEntriesInput, ContextFocusEntriesResult,
  UndoAvailability, UndoResult, UpdateCanonInput,
  UpdateMaterialInput, WriteChapterInput,
} from './types.ts'

export { CREATIVE_BODY_MAX_CHARS } from './creative-limits.ts'
export {
  fanficBranchName, isFanficBranch, isFanficBranchFile, isFanficBranchForkAnchor, isFanficBranchRevision,
  MAX_FANFIC_BRANCH_NAME,
} from './fanfic-branches.ts'
export type {
  CreateFanficBranchInput, FanficBranch, FanficBranchFile, FanficBranchForkAnchor, FanficBranchRevision,
  FanficBranchRevisionSource, RestoreFanficBranchRevisionInput, WriteFanficBranchChapterInput,
} from './types.ts'
export type { SceneAnchor, SceneSource, ScenePreview, SceneRequest, SceneLookup, SceneReport } from './types.ts'
export { MaguaRuntime } from './agent-runtime.ts'
export type { AgentModel, AgentReply, AgentSpec, MaguaTool, ToolOutput } from './agent-runtime.ts'
export { repetitiveTakes } from './scene-contrast.ts'
export { developScene, recallScene } from './scene-agent.ts'
export type { TeamScope, TeamNote, TeamSource, TeamRequest, TeamReport, TeamBook, TeamEdit } from './types.ts'
export { collaborate } from './team-agent.ts'
