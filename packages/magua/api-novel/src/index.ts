/**
 * Remote owner for the Magua novel domain. The product client reads and writes
 * books, chapters, drafts and revisions through `ctx.remote.novel`; the Host
 * `novel` service remains the only writer.
 */
import type { TeamScope, TeamEdit, TeamRequest, TeamBook, SceneAnchor, ScenePreview, SceneRequest, SceneReport } from '@magua/novel-core'
import { createHash } from 'node:crypto'
import type { Context } from '@deepseek-ai/cordis'
import { NovelConflictError, NovelError } from '@magua/novel-core'
import type { NovelService } from '@magua/novel-host'
import {
  CreativeProjectStore, CreativeSkillStore, CreativeTemplateStore, validateCreativeProject,
} from '@magua/novel-host'
import {
  DemandBoardStore, LocalSkillStore, SkillReportStore, WritingBudgetStore, WritingTaskStore, sceneModel,
  buildToolWritingContext, loadSkillCatalog, reconcileSkillCatalog, writingBudgetStop,
} from '@magua/novel-host'
import {
  buildDraftEvidence, runWritingAttempt, resolveWritingRoute, selectContext, selectRecentChapterSummaries,
} from '@magua/novel-core'
import { Remote, RemoteError, TypertRemoteService } from '@deepseek-ai/dsh-typert-protocol'
import type {
  AddCanonInput, AddCommentInput, BackupBookInfo, BackupChapterInfo, BackupInfo, Book, BookPersona, BookSearchResult,
  CanonCheckResult, CanonEntry, CanonException, Chapter,
  ChapterComment, ChapterDecision, ChapterMeta, ChapterReview, ChapterTrashEntry, ContextOverrides,
  CharacterReplyInput, CreateBackupOptions, CreateBookInput, CreateChapterInput, CreateMaterialInput, DeleteChapterOptions,
  CreateFanficBranchInput, FanficBranch, FanficBranchFile, WriteFanficBranchChapterInput,
  FanficBranchRevision, RestoreFanficBranchRevisionInput,
  Draft, DraftReviewSnapshot, LegacyImportResult, Material, OriginSnapshot,
  ModelSelection,
  LocalSkillBackupEntry, LocalSkillChange, LocalSkillManifest, LocalSkillSummary, LocalSkillTrashEntry,
  CreativeSkillDraft,
  CreativeRestrictedTemplate,
  CreativeProjectInput, CreativeProjectReport, CreativeProjectSummary,
  CreateDemandInput, DemandFilter, DemandPost, DemandStatus,
  SkillCatalogEntry, SkillCatalogReconciliation,
  SkillReport,
  WritingBudgetStatus,
  WritingTaskRecord,
  SkillCatalogSnapshot,
  MaterialAnalysisInput, NovelStatus, RateChapterInput, RecordCanonExceptionInput, RecordCanonExceptionResult,
  RecordDecisionInput, RestoreBackupChapterInput,
  RestoreBackupChapterResult, RestoreBackupOptions, RestoreResult,
  RevisionRecord, SavePersonaInput,
  SetContextOverridesInput, SetContextFocusRangeInput, ContextFocusRangeResult,
  SetContextFocusEntriesInput, ContextFocusEntriesResult,
  RedoAvailability, RedoResult, TextBookImportInput, TextBookImportResult, TextBookPreview,
  UndoAvailability, UndoResult,
  UpdateCanonInput, UpdateMaterialInput,
  WriteChapterInput,
} from './types.ts'
import { resolveModelSelection, type DefaultModelSource } from './model-selection.ts'
import { consultStudio } from './studio.ts'
import type { StudioRequest } from './types.ts'
import { buildDraftChapterPrompt } from './draft-prompt.ts'
import { requireWholePromptText } from './prompt-text.ts'

/** Minimal LLM stream view the character reply needs. */
interface CharacterLlm {
  stream(options: {
    provider: string
    model: string
    reasoningEffort?: string
    system: string
    messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
    maxTokens: number
    temperature?: number
    signal?: AbortSignal
  }): AsyncIterable<{ type: string; text?: string }>
}

export type * from './types.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Host owner of the `novel` Remote namespace. */
    novelController: NovelController
  }
}

declare module '@deepseek-ai/dsh-typert-protocol' {
  interface RemoteErrorDetailsMap {
    /** The write or draft application was based on a stale chapter revision. */
    'novel/conflict': { readonly currentRevision: number }
    /** The novel domain refused the request. */
    'novel/rejected': { readonly code: string }
  }
}

function remoteError(error: unknown): RemoteError {
  if (error instanceof NovelConflictError) {
    return new RemoteError(
      'novel/conflict',
      error.message,
      { currentRevision: error.currentRevision },
      { cause: error },
    )
  }
  if (error instanceof NovelError) {
    return new RemoteError('novel/rejected', error.message, { code: error.code }, { cause: error })
  }
  return new RemoteError(
    'gateway/internal',
    error instanceof Error ? error.message : String(error),
    {},
    { cause: error },
  )
}

/** Host controller backing the generated `ctx.remote.novel` namespace. */
export class NovelController extends TypertRemoteService {
  private readonly localSkills = new LocalSkillStore()
  private readonly demandBoard = new DemandBoardStore()
  private fallbackWritingTasks: WritingTaskStore | undefined
  private fallbackWritingBudget: WritingBudgetStore | undefined
  private readonly skillReports = new SkillReportStore()
  private readonly creativeSkills = new CreativeSkillStore()
  private readonly creativeTemplates = new CreativeTemplateStore()
  private readonly creativeProjects = new CreativeProjectStore()

  private get writingTasks(): WritingTaskStore {
    return (this.ctx.get('maguaWritingTasks') as WritingTaskStore | undefined)
      ?? (this.fallbackWritingTasks ??= new WritingTaskStore())
  }

  private get writingBudget(): WritingBudgetStore {
    return (this.ctx.get('maguaWritingBudget') as WritingBudgetStore | undefined)
      ?? (this.fallbackWritingBudget ??= new WritingBudgetStore())
  }

  /**
   * @param ctx - Host context where the novel service is mounted.
   */
  constructor(ctx: Context) {
    super(ctx, 'novelController', { namespace: 'novel' })
  }

  private service(): NovelService {
    const novel = this.ctx.get('novel')
    if (novel === undefined) {
      throw new RemoteError(
        'gateway/internal',
        'novel service is absent: mount @magua/novel-host in the Magua product composition',
        {},
      )
    }
    return novel
  }

  private async run<T>(operation: () => Promise<T>): Promise<T> {
    try {
      return await operation()
    } catch (error: unknown) {
      throw remoteError(error)
    }
  }

  /**
   * Discuss a selected excerpt or propose a project file for the author's review.
   * @param input - explicit text, last exchange and model route.
   * @returns Complete text for display only.
   */
  @Remote
  consult(input: StudioRequest): Promise<string> {
    return this.run(async () => {
      const model = this.ctx.get('llm') as CharacterLlm | undefined
      if (!model) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
      const selection = resolveModelSelection(
        input?.modelSelection, this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined,
      )
      return consultStudio(model, selection, input)
    })
  }

  private team() {
    const service = this.ctx.get('maguaTeam')
    if (!service) throw new NovelError('INVALID_INPUT', '本工作区不支持这类协作。')
    return service
  }

  /** @param scope - local subject. @returns Its notebook. */
  @Remote
  readTeam(scope: TeamScope): Promise<TeamBook> {
    return this.run(() => this.team().read(scope))
  }

  /** @param input - local memory change. @returns Committed notebook. */
  @Remote
  editTeam(input: TeamEdit): Promise<TeamBook> {
    return this.run(() => this.team().edit(input))
  }

  /** @param input - explicitly approved context. @returns A durable detached proposal. */
  @Remote
  runTeam(input: TeamRequest): Promise<TeamBook> {
    return this.run(async () => {
      const team = this.team()
      const llm = this.ctx.get('llm')
      if (!llm) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
      const route = resolveModelSelection(input?.modelSelection, this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined)
      return team.run(input, sceneModel(llm, route), route)
    })
  }

  /** @param runId - current id. @returns Whether this task was signalled. */
  @Remote
  cancelTeam(runId: string): Promise<boolean> {
    return this.run(async () => this.team().cancel(runId))
  }

  private scenes() {
    const scenes = this.ctx.get('maguaScenes')
    if (!scenes) throw new NovelError('INVALID_INPUT', '推敲协作仅在长篇工作区可用。')
    return scenes
  }

  /** @param anchor - saved passage and question. @returns Book-local memory candidates before consent. */
  @Remote
  previewScene(anchor: SceneAnchor): Promise<ScenePreview> {
    return this.run(() => this.scenes().preview(anchor))
  }

  /** @param input - author-approved scene and evidence. @returns A detached report for the passage notebook. */
  @Remote
  developScene(input: SceneRequest): Promise<SceneReport> {
    return this.run(async () => {
      const scenes = this.scenes()
      const llm = this.ctx.get('llm')
      if (!llm) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
      const route = resolveModelSelection(input?.modelSelection, this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined)
      return scenes.run(input, sceneModel(llm, route), route)
    })
  }

  /** @param runId - scene task chosen by the caller. @returns Whether the matching task was signalled. */
  @Remote
  cancelScene(runId: string): Promise<boolean> {
    return this.run(async () => this.scenes().cancel(runId))
  }

  /** @returns whether a library directory has been selected. */
  @Remote
  status(): NovelStatus & { chapterReceipt: 'utf16le-v1'; chapterPages: 'v1'; pageWriter: 'v1'; proposalPages: 'v1' } {
    const novel = this.service()
    return { ready: novel.ready, root: novel.root ?? '', chapterReceipt: 'utf16le-v1', chapterPages: 'v1', pageWriter: 'v1', proposalPages: 'v1' }
  }

  /** @returns installed user skills under `$DSH_HOME/skills`. */
  @Remote
  listLocalSkills(): Promise<LocalSkillSummary[]> {
    return this.localSkills.list()
  }

  /**
   * Parse a candidate local Skill directory without installing it.
   * @param source - directory containing a valid SKILL.md.
   * @returns candidate name, description, and optional version.
   */
  @Remote
  inspectLocalSkill(source: string): Promise<LocalSkillManifest> {
    return this.localSkills.inspect(source)
  }

  /**
   * Install a skill directory into the local user root.
   * @param source - directory containing a valid SKILL.md.
   * @returns installed summary and a backup id when a same-named skill was replaced.
   */
  @Remote
  installLocalSkill(source: string): Promise<LocalSkillChange> {
    return this.localSkills.install(source)
  }

  /**
   * Enable or disable an installed local skill.
   * @param name - installed skill name.
   * @param enabled - target state.
   * @returns updated summary.
   */
  @Remote
  setLocalSkillEnabled(name: string, enabled: boolean): Promise<LocalSkillSummary> {
    return this.localSkills.setEnabled(name, enabled)
  }

  /**
   * Move an installed local skill into the reversible trash.
   * @param name - installed skill name.
   * @returns trash entry.
   */
  @Remote
  removeLocalSkill(name: string): Promise<LocalSkillTrashEntry> {
    return this.localSkills.remove(name)
  }

  /** @returns reversible local skill removals. */
  @Remote
  listLocalSkillTrash(): Promise<LocalSkillTrashEntry[]> {
    return this.localSkills.listTrash()
  }

  /** @returns previous local-skill versions available for rollback, newest first. */
  @Remote
  listLocalSkillBackups(): Promise<LocalSkillBackupEntry[]> {
    return this.localSkills.listBackups()
  }

  /**
   * Restore one trashed local skill.
   * @param id - trash id.
   * @returns restored summary.
   */
  @Remote
  restoreLocalSkill(id: string): Promise<LocalSkillSummary> {
    return this.localSkills.restore(id)
  }

  /**
   * Restore the previous version of a replaced local skill.
   * @param id - backup id returned by install.
   * @returns restored summary.
   */
  @Remote
  rollbackLocalSkill(id: string): Promise<LocalSkillSummary> {
    return this.localSkills.rollback(id)
  }

  /**
   * Write one creative note as a reviewable SKILL.md draft.
   * @param noteId - creative-space material note id.
   * @returns the draft directory, name, description, and byte size.
   */
  @Remote
  createCreativeSkillDraft(noteId: string): Promise<CreativeSkillDraft> {
    return this.run(async () => {
      const note = (await this.service().listMaterials()).find(item => item.id === noteId)
      if (note === undefined) throw new Error('创造笔记不存在')
      if (note.bookId !== 'magua.creative') throw new Error('只有创造工作台的笔记可以导出为 Skill 草稿')
      return this.creativeSkills.write({ title: note.title, body: note.body })
    })
  }

  /**
   * Write one creative note as a restricted, declarative template. The result
   * has no executable files and records execution/network as disabled.
   * @param noteId - creative-space material note id.
   * @returns the template directory and byte size.
   */
  @Remote
  createCreativeRestrictedTemplate(noteId: string): Promise<CreativeRestrictedTemplate> {
    return this.run(async () => {
      const note = (await this.service().listMaterials()).find(item => item.id === noteId)
      if (note === undefined) throw new Error('创造笔记不存在')
      if (note.bookId !== 'magua.creative') throw new Error('只有创造工作台的笔记可以导出为受限模板')
      return this.creativeTemplates.write({ title: note.title, body: note.body })
    })
  }

  /** @returns stored creative project summaries. */
  @Remote
  listCreativeProjects(): Promise<CreativeProjectSummary[]> {
    return this.creativeProjects.list()
  }

  /**
   * Read one stored creative project.
   * @param name - manifest name.
   * @returns the stored declaration, files, and samples.
   */
  @Remote
  readCreativeProject(name: string): Promise<CreativeProjectInput> {
    return this.creativeProjects.read(name)
  }

  /**
   * Validate and, when valid, save one creative project.
   * Invalid declarations return their located report without writing.
   * @param input - complete project content.
   * @returns the validation report.
   */
  @Remote
  saveCreativeProject(input: CreativeProjectInput): Promise<CreativeProjectReport> {
    const report = validateCreativeProject(input)
    if (!report.ok) return Promise.resolve(report)
    return this.creativeProjects.save(input)
  }

  /**
   * Delete one stored creative project.
   * @param name - manifest name.
   * @returns whether a project file existed.
   */
  @Remote
  deleteCreativeProject(name: string): Promise<boolean> {
    return this.creativeProjects.remove(name)
  }

  /**
   * Fetch and validate one internal skill catalog.
   * @param url - HTTPS catalog URL supplied by the author.
   * @returns catalog plus its host.
   */
  @Remote
  loadSkillCatalog(url: string): Promise<SkillCatalogSnapshot> {
    return loadSkillCatalog(url)
  }

  /**
   * Reconcile installed versions with one validated catalog.
   * @param entries - catalog entries supplied by the checked catalog.
   * @returns status and both versions per name.
   */
  @Remote
  async reconcileSkillCatalog(entries: SkillCatalogEntry[]): Promise<SkillCatalogReconciliation[]> {
    return reconcileSkillCatalog(await this.localSkills.list(), entries)
  }

  /**
   * Record one local catalog issue report.
   * @param name - skill name.
   * @param version - catalog version, or an empty string when unknown.
   * @param reason - author-visible issue text.
   * @param sourceHost - catalog host that supplied the entry, or empty.
   * @returns stored report.
   */
  @Remote
  reportSkillIssue(name: string, version: string, reason: string, sourceHost: string): Promise<SkillReport> {
    return this.skillReports.report({
      name,
      ...(version === '' ? {} : { version }),
      reason,
      ...(sourceHost === '' ? {} : { sourceHost }),
    })
  }

  /**
   * List local catalog issue reports.
   * @param status - `all`, `open`, or `resolved`.
   * @param limit - maximum records.
   * @returns newest-first reports.
   */
  @Remote
  listSkillReports(status: 'all' | 'open' | 'resolved', limit: number): Promise<SkillReport[]> {
    return this.skillReports.list({
      ...(status === 'all' ? {} : { status }),
      limit,
    })
  }

  /**
   * Mark one local report resolved.
   * @param id - report id.
   * @returns updated report.
   */
  @Remote
  resolveSkillReport(id: string): Promise<SkillReport> {
    return this.skillReports.resolve(id)
  }

  /**
   * List local demand posts.
   * @param filter - optional category or status.
   * @returns posts sorted by local votes.
   */
  @Remote
  listDemandPosts(filter: DemandFilter): Promise<DemandPost[]> {
    return this.demandBoard.list(filter)
  }

  /**
   * Add one local vote at most once.
   * @param id - demand post id.
   * @returns updated post.
   */
  @Remote
  voteDemandPost(id: string): Promise<DemandPost> {
    return this.demandBoard.vote(id)
  }

  /**
   * Remove one local vote.
   * @param id - demand post id.
   * @returns updated post.
   */
  @Remote
  unvoteDemandPost(id: string): Promise<DemandPost> {
    return this.demandBoard.unvote(id)
  }

  /**
   * Claim one local demand at most once.
   * @param id - demand post id.
   * @returns updated post.
   */
  @Remote
  claimDemandPost(id: string): Promise<DemandPost> {
    return this.demandBoard.claim(id)
  }

  /**
   * Release one local demand claim.
   * @param id - demand post id.
   * @returns updated post.
   */
  @Remote
  releaseDemandClaim(id: string): Promise<DemandPost> {
    return this.demandBoard.releaseClaim(id)
  }

  /**
   * Create one local demand post.
   * @param input - title, body, and category.
   * @returns created post.
   */
  @Remote
  createDemandPost(input: CreateDemandInput): Promise<DemandPost> {
    return this.demandBoard.create(input)
  }

  /**
   * Set one local demand lifecycle status.
   * @param id - demand post id.
   * @param status - open, planned, done, or declined.
   * @returns updated post.
   */
  @Remote
  setDemandPostStatus(id: string, status: DemandStatus): Promise<DemandPost> {
    return this.demandBoard.setStatus(id, status)
  }

  /**
   * Open or switch the author-selected library directory.
   * @param root - directory the author chose.
   * @returns readiness after opening.
   */
  @Remote
  openLibrary(root: string): Promise<NovelStatus> {
    return this.run(async () => {
      await this.service().open(root)
      return this.status()
    })
  }

  /**
   * Import the author's legacy v0.1 workspace into the open library.
   * @returns created and skipped record counts.
   */
  @Remote
  importLegacy(): Promise<LegacyImportResult> {
    return this.run(() => this.service().importLegacy())
  }

  /**
   * Parse one plain-text source without writing anything.
   * @param path - author-selected TXT or Markdown path.
   * @returns parsed counts, warnings, and duplicate evidence.
   */
  @Remote
  previewTextBook(path: string): Promise<TextBookPreview> {
    return this.run(() => this.service().previewTextBook(path, /\.(?:md|markdown)$/iu.test(path) ? 'markdown' : 'txt'))
  }

  /**
   * Commit one confirmed plain-text import as a new book.
   * @param input - source path, optional title, and preview hash.
   * @returns the created book and import counts.
   */
  @Remote
  importTextBook(input: TextBookImportInput): Promise<TextBookImportResult> {
    return this.run(() => this.service().importTextBook(input, /\.(?:md|markdown)$/iu.test(input.path) ? 'markdown' : 'txt'))
  }

  /**
   * Remove one book and its chapters, drafts, and revisions.
   * @param bookId - book id.
   * @returns whether the book was removed.
   */
  @Remote
  deleteBook(bookId: string): Promise<boolean> {
    return this.run(() => this.service().deleteBook(bookId))
  }

  /**
   * Rename one book without touching its chapters, counts, canon, materials, or backups.
   * @param bookId - book id.
   * @param title - new book title.
   * @returns the updated book.
   */
  @Remote
  renameBook(bookId: string, title: string): Promise<Book> {
    return this.run(() => this.service().renameBook(bookId, title))
  }

  /**
   * Archive or restore one book.
   * @param bookId - book id.
   * @param archived - whether the book is hidden from the active library.
   * @returns the updated book.
   */
  @Remote
  setBookArchived(bookId: string, archived: boolean): Promise<Book> {
    return this.run(() => this.service().setBookArchived(bookId, archived))
  }

  /**
   * @param bookId - book id.
   * @returns the book as Markdown.
   */
  @Remote
  exportBook(bookId: string): Promise<string> {
    return this.run(() => this.service().exportBook(bookId))
  }

  /**
   * Render one chapter as Markdown.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the exported Markdown.
   */
  @Remote
  exportChapter(bookId: string, chapterId: string): Promise<string> {
    return this.run(() => this.service().exportChapter(bookId, chapterId))
  }

  /**
   * Render one book as plain text.
   * @param bookId - book id.
   * @returns the exported text.
   */
  @Remote
  exportBookText(bookId: string): Promise<string> {
    return this.run(() => this.service().exportBookText(bookId))
  }

  /**
   * @param options - whether to include candidate drafts.
   * @returns metadata of the newly written backup.
   */
  @Remote
  createBackup(options: CreateBackupOptions): Promise<BackupInfo> {
    return this.run(() => this.service().createBackup(options))
  }

  /** @returns backup files newest first. */
  @Remote
  listBackups(): Promise<BackupInfo[]> {
    return this.run(() => this.service().listBackups())
  }
  /**
   * Delete one backup file from `backups/`.
   * @param name - backup file name.
   * @returns true when the file was removed; false when it did not exist.
   */
  @Remote
  deleteBackup(name: string): Promise<boolean> {
    return this.run(() => this.service().deleteBackup(name))
  }

  /**
   * @param name - backup file name.
   * @returns books stored in the backup, in backup order.
   */
  @Remote
  listBackupContents(name: string): Promise<BackupBookInfo[]> {
    return this.run(() => this.service().listBackupContents(name))
  }

  /**
   * @param name - backup file name.
   * @param targetRoot - new library directory.
   * @param options - optional 1-based book selection.
   * @returns counts of the restored content.
   */
  @Remote
  restoreBackup(name: string, targetRoot: string, options: RestoreBackupOptions): Promise<RestoreResult> {
    return this.run(() => this.service().restoreBackup(name, targetRoot, options))
  }

  /**
   * @param name - backup file name.
   * @param bookIndex - 1-based book index inside the backup.
   * @returns 1-based chapter metadata in backup order.
   */
  @Remote
  listBackupChapters(name: string, bookIndex: number): Promise<BackupChapterInfo[]> {
    return this.run(() => this.service().listBackupChapters(name, bookIndex))
  }

  /**
   * @param name - backup file name.
   * @param input - 1-based source location and target book.
   * @returns the created chapter and source book title.
   */
  @Remote
  restoreBackupChapter(name: string, input: RestoreBackupChapterInput): Promise<RestoreBackupChapterResult> {
    return this.run(() => this.service().restoreBackupChapter(name, input))
  }

  /** @returns every book, newest edit first. */
  @Remote
  listBooks(): Promise<Book[]> {
    return this.run(() => this.service().listBooks())
  }

  /**
   * @param bookId - book id.
   * @returns the book.
   */
  @Remote
  getBook(bookId: string): Promise<Book> {
    return this.run(() => this.service().getBook(bookId))
  }

  /**
   * Read the immutable original-source snapshot captured at TXT import.
   * @param bookId - book id.
   * @returns the validated snapshot, or null for books without one.
   */
  @Remote
  getOriginSnapshot(bookId: string): Promise<OriginSnapshot | null> {
    return this.run(() => this.service().getOriginSnapshot(bookId))
  }

  /**
   * @param input - title and optional metadata.
   * @returns the created book.
   */
  @Remote
  createBook(input: CreateBookInput): Promise<Book> {
    return this.run(() => this.service().createBook(input))
  }

  /** @returns material notes, newest edit first. */
  @Remote
  listMaterials(): Promise<Material[]> {
    return this.run(() => this.service().listMaterials())
  }

  /**
   * @param input - material title, body, and optional owning book.
   * @returns the created material.
   */
  @Remote
  createMaterial(input: CreateMaterialInput): Promise<Material> {
    return this.run(() => this.service().createMaterial(input))
  }

  /**
   * @param id - material id.
   * @param input - optional replacement fields.
   * @returns the updated material.
   */
  @Remote
  updateMaterial(id: string, input: UpdateMaterialInput): Promise<Material> {
    return this.run(() => this.service().updateMaterial(id, input))
  }

  /**
   * @param id - material id.
   * @returns whether a record was removed.
   */
  @Remote
  deleteMaterial(id: string): Promise<boolean> {
    return this.run(() => this.service().deleteMaterial(id))
  }

  /**
   * @param bookId - book id.
   * @returns chapter metadata in book order.
   */
  @Remote
  listChapters(bookId: string): Promise<ChapterMeta[]> {
    return this.run(() => this.service().listChapters(bookId))
  }

  /**
   * Search every chapter's prose.
   * @param bookId - book id.
   * @param query - literal search text.
   * @param limit - maximum hits in this page.
   * @param offset - matches to skip before this page.
   * @returns one page of matches, the total count, and whether later matches remain.
   */
  @Remote
  searchBook(bookId: string, query: string, limit: number, offset: number): Promise<BookSearchResult> {
    return this.run(() => this.service().searchBook(bookId, query, limit, offset))
  }

  /**
   * Scan the whole book once and collect all matches up to a cap.
   * @param bookId - book id.
   * @param query - literal search text.
   * @returns all collected matches, the total count, and whether the cap cut results off.
   */
  @Remote
  searchBookAll(bookId: string, query: string): Promise<BookSearchResult> {
    return this.run(() => this.service().searchBookAll(bookId, query))
  }

  /**
   * @param bookId - book id.
   * @param input - chapter title.
   * @returns the created chapter.
   */
  @Remote
  createChapter(bookId: string, input: CreateChapterInput): Promise<Chapter> {
    return this.run(() => this.service().createChapter(bookId, input))
  }

  /**
   * Move one chapter and every record that belongs to it into the book's trash.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param options - how many trash entries to keep, 1–50; defaults to 10.
   * @returns true when the chapter was removed.
   */
  @Remote
  deleteChapter(bookId: string, chapterId: string, options?: DeleteChapterOptions): Promise<boolean> {
    return this.run(() => this.service().deleteChapter(bookId, chapterId, options ?? {}))
  }

  /**
   * Read the prose of one trashed chapter without restoring it.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the chapter as it was when deleted.
   */
  @Remote
  readChapterTrash(bookId: string, chapterId: string): Promise<Chapter> {
    return this.run(() => this.service().readChapterTrash(bookId, chapterId))
  }
  /**
   * List the chapters kept in a book's trash.
   * @param bookId - book id.
   * @returns trashed chapter entries, newest deletion first.
   */
  @Remote
  listChapterTrash(bookId: string): Promise<ChapterTrashEntry[]> {
    return this.run(() => this.service().listChapterTrash(bookId))
  }

  /**
   * Restore a trashed chapter with its prose, history, snapshots, drafts, and sidecar records.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns the restored chapter.
   */
  @Remote
  restoreChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.run(() => this.service().restoreChapter(bookId, chapterId))
  }

  /**
   * Permanently remove one chapter from the trash.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns true when a trashed chapter was removed.
   */
  @Remote
  purgeChapter(bookId: string, chapterId: string): Promise<boolean> {
    return this.run(() => this.service().purgeChapter(bookId, chapterId))
  }
  /**
   * Permanently remove every trashed chapter of one book.
   * @param bookId - book id.
   * @returns how many trash entries were removed.
   */
  @Remote
  purgeChapterTrash(bookId: string): Promise<number> {
    return this.run(() => this.service().purgeChapterTrash(bookId))
  }

  /**
   * Restore every trashed chapter of one book, oldest deletion first.
   * @param bookId - book id.
   * @returns how many chapters were restored.
   */
  @Remote
  restoreChapterTrash(bookId: string): Promise<number> {
    return this.run(() => this.service().restoreChapterTrash(bookId))
  }

  /**
   * Move one chapter one place up or down.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param offset - -1 to move up, 1 to move down.
   * @returns the moved chapter.
   */
  @Remote
  moveChapter(bookId: string, chapterId: string, offset: number): Promise<Chapter> {
    return this.run(() => this.service().moveChapter(bookId, chapterId, offset))
  }

  /**
   * Rename one chapter without touching prose, revisions, or order.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param title - new chapter title.
   * @returns the updated chapter.
   */
  @Remote
  renameChapter(bookId: string, chapterId: string, title: string): Promise<Chapter> {
    return this.run(() => this.service().renameChapter(bookId, chapterId, title))
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns chapter with prose.
   */
  @Remote
  readChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.run(() => this.service().readChapter(bookId, chapterId))
  }

  /**
   * Check a chapter after an uncertain write, including pending book recovery.
   * @param bookId - book that owns the write.
   * @param chapterId - chapter selected when the write was sent.
   * @returns the settled chapter or a rejection if recovery is incomplete.
   */
  @Remote
  settleChapter(bookId: string, chapterId: string): Promise<Chapter> {
    return this.run(() => this.service().settleChapter(bookId, chapterId))
  }

  /**
   * Author-side direct write.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - prose and expected revision.
   * @returns the new revision.
   */
  @Remote
  writeChapter(
    bookId: string, chapterId: string, input: WriteChapterInput & { receipt?: 'utf16le-v1' },
  ): Promise<Chapter | { chapter: Omit<Chapter, 'content'>; size: number; blocks: string[]; receipt: 'utf16le-v1' }> {
    const compact = input.source === 'author' && input.receipt === 'utf16le-v1'
    return this.saveReply(() => this.service().writeChapter(bookId, chapterId, input), compact)
  }

  /** Read-only page. A partial response is never a Chapter. */
  @Remote
  readChapterPage(bookId: string, chapterId: string, revision: number, page: number): Promise<{
    bookId: string; chapterId: string; revision: number; index: number; last: number
    start: number; end: number; total: number; text: string
  }> {
    return this.run(() => this.service().readChapterPage(bookId, chapterId, revision, page))
  }

  /** List revision-pinned draft descriptors without the full texts. */
  @Remote
  proposalIndex(bookId: string, chapterId: string, revision: number): Promise<{
    bookId: string; chapterId: string; id: string; revision: number; baseRevision: number
    createdAt: string; status: string; size: number; tag: string
  }[]> {
    return this.run(() => this.service().proposalIndex(bookId, chapterId, revision))
  }

  /** Read one page of a pinned draft without granting edit authority. */
  @Remote
  readProposalPage(bookId: string, chapterId: string, id: string, revision: number, index: number, tag: string): Promise<{
    bookId: string; chapterId: string; id: string; revision: number; index: number
    start: number; end: number; total: number; text: string; tag: string
  }> {
    return this.run(() => this.service().readProposalPage(bookId, chapterId, id, revision, index, tag))
  }

  /** A read-only history page has no edit tag. */
  @Remote
  inspectPage(bookId: string, chapterId: string, revision: number, page: number, history: number): Promise<{
    bookId: string; chapterId: string; revision: number; index: number; last: number
    start: number; end: number; total: number; text: string; tag: string
  }> {
    return this.run(() => this.service().inspectPage(bookId, chapterId, revision, page, history))
  }

  /** No full prose goes through the page editor transport. */
  @Remote
  writeChapterPage(bookId: string, chapterId: string, input: {
    baseRevision: number; index: number; start: number; end: number; tag: string; text: string
  }): Promise<{ chapter: Omit<Chapter, 'content'>; start: number; text: string }> {
    return this.run(() => this.service().writeChapterPage(bookId, chapterId, input))
  }

  /** Bounded deltas use a separate verb so an older host cannot publish a placeholder. */
  @Remote
  writeChapterEdit(bookId: string, chapterId: string, input: {
    baseRevision: number; size: number; blocks: string[]; changes: { start: number; end: number; text: string }[]
  }): Promise<Chapter | { chapter: Omit<Chapter, 'content'>; size: number; blocks: string[]; receipt: 'utf16le-v1' }> {
    return this.saveReply(() => this.service().writeChapterEdit(bookId, chapterId, input), true)
  }

  private saveReply(write: () => Promise<Chapter>, compact: boolean): Promise<Chapter | { chapter: Omit<Chapter, 'content'>; size: number; blocks: string[]; receipt: 'utf16le-v1' }> {
    return this.run(async () => {
      const saved = await write()
      if (!compact || saved.content.length < 1_000_000) return saved
      // Only after durable publication. Hash the actual result, never echo
      // caller-supplied hashes or alter the stored chapter or the sync format.
      const { content, ...chapter } = saved
      const blocks: string[] = []
      for (let i = 0; i < content.length; i += 131072) {
        blocks.push(createHash('sha256').update(content.slice(i, i + 131072), 'utf16le').digest('hex'))
      }
      return { chapter, size: content.length, blocks, receipt: 'utf16le-v1' as const }
    })
  }

  /** Probe only. Decisions still require the authoritative review. */
  @Remote
  hasChapterDrafts(bookId: string, chapterId: string): Promise<boolean> {
    return this.run(async () => (await this.service().listDrafts(bookId, chapterId)).length > 0)
  }

  /** Verify the exact reviewed payload inside the existing serialized writer. */
  @Remote
  decideDraftProof(bookId: string, draftId: string, chapterId: string, baseRevision: number,
    decision: 'apply' | 'discard', proof: { size: number; blocks: string[] }): Promise<{
      draft: Omit<Draft, 'content'>; chapter?: Omit<Chapter, 'content'>
      size: number; blocks: string[]; receipt: 'utf16le-v1'
    }> {
    return this.run(async () => {
      if (decision !== 'apply' && decision !== 'discard') throw Error('Invalid decision')
      if (!Number.isSafeInteger(proof.size) || proof.size < 1_000_000 || proof.blocks.length > 8192 ||
          proof.blocks.length !== Math.ceil(proof.size / 131072)) throw Error('Invalid draft proof')
      const service = this.service()
      const applied = decision === 'apply'
        ? await service.applyDraft(bookId, draftId, chapterId, baseRevision, proof) : undefined
      const result = applied?.draft ?? await service.discardDraft(bookId, draftId, chapterId, baseRevision, proof)
      const { content, ...draft } = result
      const blocks: string[] = []
      for (let i = 0; i < content.length; i += 131072) {
        blocks.push(createHash('sha256').update(content.slice(i, i + 131072), 'utf16le').digest('hex'))
      }
      const reply = { draft, size: content.length, blocks, receipt: 'utf16le-v1' as const }
      if (!applied) return reply
      const { content: committed, ...chapter } = applied.chapter
      if (committed !== content) throw Error('Draft publication changed')
      return { ...reply, chapter }
    })
  }

  /**
   * Subscribe to reload signals without sending prose or storing a second copy.
   * @param bookId - watched book.
   * @param chapterId - watched chapter.
   * @param signal - Remote stream lifetime.
   * @returns initial and subsequent reload signals.
   */
  @Remote({ mode: 'stream' })
  async *watchDraftReviews(bookId: string, chapterId: string, signal: AbortSignal): AsyncIterable<boolean> {
    yield* this.service().watchDraftReviews(bookId, chapterId, signal)
  }

  /**
   * Read the chapter and drafts together without completing a pending write.
   * @param bookId - owner of the chapter.
   * @param chapterId - chapter to review.
   * @returns current prose, candidates and available original versions.
   */
  @Remote
  readDraftReviews(bookId: string, chapterId: string): Promise<DraftReviewSnapshot> {
    return this.run(() => this.service().readDraftReviews(bookId, chapterId))
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id; empty string lists every chapter.
   * @returns drafts newest first.
   */
  @Remote
  listDrafts(bookId: string, chapterId: string): Promise<Draft[]> {
    return this.run(() => this.service().listDrafts(bookId, chapterId === '' ? undefined : chapterId))
  }

  /**
   * Author-side application of a candidate draft.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns committed chapter and updated draft.
   */
  @Remote
  async applyDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string): Promise<{ chapter: Chapter; draft: Draft }> {
    return this.run(() => this.service().applyDraft(bookId, draftId, chapterId, baseRevision, reviewedContent))
  }

  /**
   * Author-side discard of a candidate draft.
   * @param bookId - book id.
   * @param draftId - reviewed draft.
   * @param chapterId - expected chapter selected by the author.
   * @param baseRevision - draft revision shown at confirmation.
   * @param reviewedContent - exact candidate text displayed for this decision.
   * @returns the discarded draft.
   */
  @Remote
  discardDraft(bookId: string, draftId: string, chapterId: string, baseRevision: number, reviewedContent: string): Promise<Draft> {
    return this.run(() => this.service().discardDraft(bookId, draftId, chapterId, baseRevision, reviewedContent))
  }

  /**
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns revision records oldest first.
   */
  @Remote
  listRevisions(bookId: string, chapterId: string): Promise<RevisionRecord[]> {
    return this.run(() => this.service().listRevisions(bookId, chapterId))
  }

  /**
   * Describe whether the latest revision is an undoable AI change.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns availability, target revision, and reason when unavailable.
   */
  @Remote
  undoInfo(bookId: string, chapterId: string): Promise<UndoAvailability> {
    return this.run(() => this.service().undoInfo(bookId, chapterId))
  }

  /**
   * Undo the latest applied AI revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   */
  @Remote
  undoAgentChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.run(() => this.service().undoAgentChange(bookId, chapterId, baseRevision))
  }

  /**
   * Undo the latest author save.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and restored revision.
   */
  @Remote
  undoAuthorChange(bookId: string, chapterId: string, baseRevision: number): Promise<UndoResult> {
    return this.run(() => this.service().undoAuthorChange(bookId, chapterId, baseRevision))
  }

  /**
   * Undo several consecutive applied AI revisions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @param count - how many consecutive agent revisions to undo.
   * @returns the new chapter and restored revision.
   */
  @Remote
  undoAgentChanges(
    bookId: string,
    chapterId: string,
    baseRevision: number,
    count: number,
  ): Promise<UndoResult> {
    return this.run(() => this.service().undoAgentChanges(bookId, chapterId, baseRevision, count))
  }

  /**
   * Count books and chapters whose focus contains one exact term.
   * @param term - focus term without a prefix.
   * @returns book and chapter counts.
   */
  @Remote
  focusTermUsage(term: string): Promise<{ books: number; chapters: number }> {
    return this.run(() => this.service().focusTermUsage(term))
  }

  /**
   * Rename or remove one exact focus term across every book.
   * @param from - focus term to replace.
   * @param to - replacement term, or null to remove it.
   * @returns changed book ids and chapter count.
   */
  @Remote
  renameFocusTerm(from: string, to: string | null): Promise<{ books: string[]; chapters: number }> {
    return this.run(() => this.service().renameFocusTerm(from, to))
  }

  /**
   * Describe whether the latest undo can be redone.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns availability, target revision, and reason when unavailable.
   */
  @Remote
  redoInfo(bookId: string, chapterId: string): Promise<RedoAvailability> {
    return this.run(() => this.service().redoInfo(bookId, chapterId))
  }

  /**
   * Redo the latest undo.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   */
  @Remote
  redoAgentChanges(bookId: string, chapterId: string, baseRevision: number): Promise<RedoResult> {
    return this.run(() => this.service().redoAgentChanges(bookId, chapterId, baseRevision))
  }

  /**
   * Restore the prose of one earlier revision as a new revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param revision - earlier revision whose prose should replace the current prose.
   * @param baseRevision - revision the author is looking at.
   * @returns the new chapter and the restored revision.
   */
  @Remote
  restoreRevision(
    bookId: string,
    chapterId: string,
    revision: number,
    baseRevision: number,
  ): Promise<UndoResult> {
    return this.run(() => this.service().restoreRevision(bookId, chapterId, revision, baseRevision))
  }

  /**
   * Record the author's gate decision on the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - approved or rework, plus an optional note.
   * @returns the recorded decision.
   */
  @Remote
  recordDecision(bookId: string, chapterId: string, input: RecordDecisionInput): Promise<ChapterDecision> {
    return this.run(() => this.service().recordDecision(bookId, chapterId, input))
  }

  /**
   * List chapter decisions newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded decisions.
   */
  @Remote
  listDecisions(bookId: string, chapterId?: string): Promise<ChapterDecision[]> {
    return this.run(() => this.service().listDecisions(bookId, chapterId))
  }

  /**
   * Record a reader-perspective rating of the chapter's current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - payoff, prose, and hook scores, plus an optional note.
   * @returns the recorded review.
   */
  @Remote
  rateChapter(bookId: string, chapterId: string, input: RateChapterInput): Promise<ChapterReview> {
    return this.run(() => this.service().rateChapter(bookId, chapterId, input))
  }

  /**
   * List chapter reviews newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns recorded reviews.
   */
  @Remote
  listReviews(bookId: string, chapterId?: string): Promise<ChapterReview[]> {
    return this.run(() => this.service().listReviews(bookId, chapterId))
  }

  /**
   * Add a reader comment on the current revision.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - comment body.
   * @returns the saved comment.
   */
  @Remote
  addComment(bookId: string, chapterId: string, input: AddCommentInput): Promise<ChapterComment> {
    return this.run(() => this.service().addComment(bookId, chapterId, input))
  }

  /**
   * List reader comments newest first.
   * @param bookId - book id.
   * @param chapterId - optional chapter filter.
   * @returns saved comments.
   */
  @Remote
  listComments(bookId: string, chapterId?: string): Promise<ChapterComment[]> {
    return this.run(() => this.service().listComments(bookId, chapterId))
  }

  /**
   * Delete one reader comment.
   * @param bookId - book id.
   * @param commentId - comment id.
   * @returns whether a comment was removed.
   */
  @Remote
  deleteComment(bookId: string, commentId: string): Promise<boolean> {
    return this.run(() => this.service().deleteComment(bookId, commentId))
  }

  /**
   * Read one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @returns excluded material and canon ids.
   */
  @Remote
  getContextOverrides(bookId: string, chapterId: string): Promise<ContextOverrides> {
    return this.run(() => this.service().getContextOverrides(bookId, chapterId))
  }

  /**
   * Replace one chapter's context exclusions.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param input - excluded ids.
   * @returns the saved exclusions.
   */
  @Remote
  setContextOverrides(
    bookId: string,
    chapterId: string,
    input: SetContextOverridesInput,
  ): Promise<ContextOverrides> {
    return this.run(() => this.service().setContextOverrides(bookId, chapterId, input))
  }

  /**
   * Write one focus value across a contiguous chapter range.
   * @param bookId - book id.
   * @param chapterId - first chapter in the range.
   * @param input - focus text and either a chapter count or the last chapter.
   * @returns updated chapter ids and the applied focus, if any.
   */
  @Remote
  setContextFocusRange(
    bookId: string,
    chapterId: string,
    input: SetContextFocusRangeInput,
  ): Promise<ContextFocusRangeResult> {
    return this.run(() => this.service().setContextFocusRange(bookId, chapterId, input))
  }

  /**
   * Write a different focus value to each listed chapter in one file write.
   * @param bookId - book id.
   * @param input - per-chapter focus entries; empty focus clears that chapter.
   * @returns updated chapter ids in book order.
   */
  @Remote
  setContextFocusEntries(
    bookId: string,
    input: SetContextFocusEntriesInput,
  ): Promise<ContextFocusEntriesResult> {
    return this.run(() => this.service().setContextFocusEntries(bookId, input))
  }

  /**
   * Read the book's persona card.
   * @param bookId - book id.
   * @returns the persona, or null before one is saved.
   */
  @Remote
  getPersona(bookId: string): Promise<BookPersona | null> {
    return this.run(() => this.service().getPersona(bookId))
  }

  /**
   * Save the book's persona card.
   * @param bookId - book id.
   * @param input - protagonist, narrative person, voice, and constraints.
   * @returns the saved persona.
   */
  @Remote
  savePersona(bookId: string, input: SavePersonaInput): Promise<BookPersona> {
    return this.run(() => this.service().savePersona(bookId, input))
  }

  /**
   * Add a structured canon entry.
   * @param bookId - book id.
   * @param input - kind, name, and optional detail.
   * @returns the created entry.
   */
  @Remote
  addCanon(bookId: string, input: AddCanonInput): Promise<CanonEntry> {
    return this.run(() => this.service().addCanon(bookId, input))
  }

  /**
   * List a book's canon entries.
   * @param bookId - book id.
   * @returns canon entries newest first.
   */
  @Remote
  listCanon(bookId: string): Promise<CanonEntry[]> {
    return this.run(() => this.service().listCanon(bookId))
  }

  /**
   * Check one chapter or every chapter against the book's structured canon.
   * @param bookId - book id.
   * @param chapterId - optional chapter id; omitted scans the whole book.
   * @returns deterministic findings and checked entry count; whole-book results also carry chapter fields and counts.
   */
  @Remote
  checkCanon(bookId: string, chapterId?: string): Promise<CanonCheckResult> {
    return this.run(() => this.service().checkCanon(bookId, chapterId))
  }

  /**
   * Check one branch chapter or every branch chapter against the book's structured canon.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional branch chapter id; omitted scans the whole branch.
   * @returns findings tagged with the branch chapter and checked entry count.
   */
  @Remote
  checkFanficBranchCanon(bookId: string, branchId: string, chapterId?: string): Promise<CanonCheckResult> {
    return this.run(() => this.service().checkFanficBranchCanon(bookId, branchId, chapterId))
  }

  /**
   * Delete one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   */
  @Remote
  deleteCanon(bookId: string, entryId: string): Promise<void> {
    return this.run(() => this.service().deleteCanon(bookId, entryId))
  }

  /**
   * Update one canon entry.
   * @param bookId - book id.
   * @param entryId - canon entry id.
   * @param input - new kind, name, and optional detail.
   * @returns the updated entry.
   */
  @Remote
  updateCanon(bookId: string, entryId: string, input: UpdateCanonInput): Promise<CanonEntry> {
    return this.run(() => this.service().updateCanon(bookId, entryId, input))
  }

  /**
   * List a book's branch-scoped canon exceptions.
   * @param bookId - book id.
   * @returns stored exception records in file order.
   */
  @Remote
  listCanonExceptions(bookId: string): Promise<CanonException[]> {
    return this.run(() => this.service().listCanonExceptions(bookId))
  }

  /**
   * Record or replace one branch-scoped author exception to a canon finding.
   * @param bookId - book id.
   * @param input - finding, branch, decision, non-empty author reason, timestamp, and optional pinned chapter revision.
   * @returns the written record and the complete new exception list.
   */
  @Remote
  recordCanonException(bookId: string, input: RecordCanonExceptionInput): Promise<RecordCanonExceptionResult> {
    return this.run(() => this.service().recordCanonException(bookId, input))
  }

  /**
   * Revoke one branch-scoped canon exception by id.
   * @param bookId - book id.
   * @param id - exception id.
   * @returns the remaining exception records.
   */
  @Remote
  revokeCanonException(bookId: string, id: string): Promise<CanonException[]> {
    return this.run(() => this.service().revokeCanonException(bookId, id))
  }

  /**
   * List a book's independent fanfic branches.
   * @param bookId - book id.
   * @returns branch metadata, oldest first.
   */
  @Remote
  listFanficBranches(bookId: string): Promise<FanficBranch[]> {
    return this.run(() => this.service().listFanficBranches(bookId))
  }

  /**
   * Read one fanfic branch with its own chapter copies.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns the branch record and its independent chapters.
   */
  @Remote
  readFanficBranch(bookId: string, branchId: string): Promise<FanficBranchFile> {
    return this.run(() => this.service().readFanficBranch(bookId, branchId))
  }

  /**
   * Fork a new independent fanfic branch from main or another branch.
   * @param bookId - book id.
   * @param input - name, optional parent branch, fork anchor, and timestamp.
   * @returns the created branch metadata.
   */
  @Remote
  createFanficBranch(bookId: string, input: CreateFanficBranchInput): Promise<FanficBranch> {
    return this.run(() => this.service().createFanficBranch(bookId, input))
  }

  /**
   * Write one branch-local chapter with optimistic revision checking.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - chapter id inside the branch copy.
   * @param input - new prose and expected branch chapter revision.
   * @returns the updated branch chapter.
   */
  @Remote
  writeFanficBranchChapter(
    bookId: string,
    branchId: string,
    chapterId: string,
    input: WriteFanficBranchChapterInput,
  ): Promise<Chapter> {
    return this.run(() => this.service().writeFanficBranchChapter(bookId, branchId, chapterId, input))
  }

  /**
   * List stored revision snapshots of a fanfic branch's chapters.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param chapterId - optional chapter filter.
   * @returns revisions ordered by chapter id then revision ascending.
   */
  @Remote
  listFanficBranchRevisions(bookId: string, branchId: string, chapterId?: string): Promise<FanficBranchRevision[]> {
    return this.run(() => this.service().listFanficBranchRevisions(bookId, branchId, chapterId))
  }

  /**
   * Restore one branch chapter to an earlier stored revision as a new revision.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param input - chapter id, target revision, expected current revision, and optional time.
   * @returns the updated branch chapter.
   */
  @Remote
  restoreFanficBranchRevision(
    bookId: string,
    branchId: string,
    input: RestoreFanficBranchRevisionInput,
  ): Promise<Chapter> {
    return this.run(() => this.service().restoreFanficBranchRevision(bookId, branchId, input))
  }

  /**
   * Rename a fanfic branch without touching its chapters.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @param name - new display name.
   * @returns the updated branch metadata.
   */
  @Remote
  renameFanficBranch(bookId: string, branchId: string, name: string): Promise<FanficBranch> {
    return this.run(() => this.service().renameFanficBranch(bookId, branchId, name))
  }

  /**
   * Delete one leaf fanfic branch.
   * @param bookId - book id.
   * @param branchId - branch id.
   * @returns whether a branch file was removed.
   */
  @Remote
  deleteFanficBranch(bookId: string, branchId: string): Promise<boolean> {
    return this.run(() => this.service().deleteFanficBranch(bookId, branchId))
  }

  /**
   * Generate one in-character reply from the current local thread.
   * @param input - character profile and local thread.
   * @returns the character's reply text.
   */
  @Remote
  async characterReply(input: CharacterReplyInput): Promise<string> {
    const selection = resolveModelSelection(
      input.modelSelection,
      this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined,
    )
    const llm = this.ctx.get('llm') as CharacterLlm | undefined
    if (llm === undefined) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
    const relationshipMemory = input.relationshipMemory?.trim() ?? ''
    if (relationshipMemory.length > 2000) {
      throw new NovelError('INVALID_INPUT', '角色关系记忆不能超过 2000 字')
    }
    const system = [
      `你是《${input.name}》中的角色${input.remark === '' ? '' : `（${input.remark}）`}。`,
      '只以该角色的身份、口吻和知识边界回复作者；不要解释自己是 AI，不要替作者写正文，不要输出分析。',
      input.persona === '' ? '' : `角色设定：${input.persona}`,
      relationshipMemory === '' ? '' : `作者确认的关系记忆：${relationshipMemory}`,
    ].filter(Boolean).join('\n')
    const history = input.history
      .map(item => `${item.role === 'author' ? '作者' : input.name}：${item.text}`)
      .join('\n')
    let reply = ''
    try {
      const stream = llm.stream({
        provider: selection.provider,
        model: selection.model,
        ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort },
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: `${history}\n作者：${input.message}` }] }],
        maxTokens: 800,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
      }
    } catch (error: unknown) {
      throw new NovelError('INVALID_INPUT', error instanceof Error ? error.message : String(error))
    }
    if (reply.trim() === '') throw new NovelError('INVALID_INPUT', '角色没有返回内容')
    return reply.trim()
  }

  /**
   * Generate one complete candidate draft from the current chapter and save it
   * as a proposal. Nothing reaches the chapter until the author applies it.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param stage - draft (write a complete candidate) or revise (rewrite the current prose).
   * @param instruction - optional author instruction for this generation.
   * @param modelSelection - explicit model route for this request; omitted uses the Host default model.
   * @param writingMode - writing conventions and context layout for this draft. Defaults to long-form for existing callers.
   * @returns the proposed draft at the revision that was read.
   * @throws NovelError with code `INVALID_INPUT` when the current chapter prose
   * exceeds the whole-content send limit; a failed task is recorded and no model,
   * draft, or chapter write happens.
   */
  @Remote
  async generateDraft(
    bookId: string,
    chapterId: string,
    stage: 'draft' | 'revise',
    instruction: string,
    modelSelection?: ModelSelection,
    writingMode?: 'long-form' | 'fanfic',
  ): Promise<Draft> {
    const mode = writingMode === undefined ? 'long-form' : writingMode
    if (mode !== 'long-form' && mode !== 'fanfic') throw new NovelError('INVALID_INPUT', '写作模式无效')
    if (stage !== 'draft' && stage !== 'revise') throw new NovelError('INVALID_INPUT', '写作阶段无效')
    const chapter = await this.run(() => this.service().readChapter(bookId, chapterId))
    const [canon, materials, overrides, persona, chapters] = await Promise.all([
      this.run(() => this.service().listCanon(bookId)),
      this.run(() => this.service().listMaterials()),
      this.run(() => this.service().getContextOverrides(bookId, chapterId)),
      this.run(() => this.service().getPersona(bookId)),
      this.run(() => this.service().listChapters(bookId)),
    ])
    const contextSelection = selectContext({
      title: chapter.title,
      content: chapter.content,
      materials,
      canonEntries: canon,
      bookId,
      excludeMaterialIds: overrides.materialIds,
      excludeCanonIds: overrides.canonIds,
      includeMaterialIds: overrides.includeMaterialIds ?? [],
      includeCanonIds: overrides.includeCanonIds ?? [],
      ...(overrides.focus === undefined ? {} : { focus: overrides.focus }),
    })
    const recentSummaries = selectRecentChapterSummaries(
      chapters,
      materials.filter(material => !overrides.materialIds.includes(material.id)),
      chapterId,
      3,
    )
    const writingContext = buildToolWritingContext({
      mode,
      // The current prose travels in the user message; omit it from the context
      // bundle so the model does not see and revise two copies.
      chapter: { ...chapter, content: '' },
      persona,
      materials,
      canonEntries: canon,
      chapters,
      overrides,
      sources: { selection: contextSelection, recentSummaries },
    })
    const route = resolveWritingRoute(stage, mode)
    let chapterPrompt: string
    try {
      chapterPrompt = buildDraftChapterPrompt(chapter.content)
    } catch (error) {
      await this.writingTasks.record({
        bookId,
        chapterId,
        baseRevision: chapter.revision,
        stage,
        status: 'failed',
        elapsedMs: 0,
        outputChars: 0,
        route,
        instruction,
        contextSections: writingContext.sectionKinds.length,
        contextCitations: writingContext.citations.length,
        contextGaps: writingContext.gaps,
        contextTextTruncated: writingContext.textTruncated,
        error: error instanceof Error ? error.message : String(error),
      })
      throw error
    }
    const selection = resolveModelSelection(
      modelSelection,
      this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined,
    )
    const observedModel = {
      provider: selection.provider,
      model: selection.model,
      ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
    }
    const llm = this.ctx.get('llm') as CharacterLlm | undefined
    if (llm === undefined) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
    const dailyBudget = await this.writingBudget.get()
    const usedToday = await this.writingTasks.dailyOutputChars()
    const budgetStop = writingBudgetStop(dailyBudget, usedToday)
    if (budgetStop !== undefined) {
      await this.writingTasks.record({
        bookId,
        chapterId,
        baseRevision: chapter.revision,
        stage,
        status: 'budget',
        elapsedMs: 0,
        outputChars: 0,
        route,
        instruction,
        contextSections: writingContext.sectionKinds.length,
        contextCitations: writingContext.citations.length,
        contextGaps: writingContext.gaps,
        contextTextTruncated: writingContext.textTruncated,
        model: observedModel,
        error: budgetStop,
      })
      throw new NovelError('INVALID_INPUT', budgetStop)
    }
    const perspective = mode === 'fanfic'
      ? '按同人分支写。原作设定、本文已经发生的事和作者有意改变的前提要分清。尊重当前分支的偏离，别让角色提前知道原作后文，别编造原作引文。'
      : '接住当前视角和已有的叙述口气。人物可以误会、犹豫或说反话，别让旁白替他们把动机和情绪都解释完。'
    const system = stage === 'draft'
      ? [
        mode === 'fanfic'
          ? '你在为同人小说作者起草候选正文。只输出完整候选正文，不要标题、说明、评价或分析。'
          : '你在为长篇小说作者起草候选正文。只输出完整候选正文，不要标题、说明、评价或分析。',
        perspective,
        chapter.content.trim() === ''
          ? '本章当前为空，直接写出可用的完整初稿。'
          : '在现有正文的基础上续写，并输出“现有正文 + 续写”的完整候选正文。',
        instruction.trim() === '' ? '' : `作者要求：${instruction.trim()}`,
        '--- 写作上下文（编译） ---',
        writingContext.text,
      ].filter(Boolean).join('\n')
      : [
        mode === 'fanfic'
          ? '你在为同人小说作者修订候选正文。只输出完整修订正文，不要标题、说明、评价或分析。'
          : '你在为长篇小说作者修订候选正文。只输出完整修订正文，不要标题、说明、评价或分析。',
        perspective,
        '必须输出完整全文，保留所有未被要求修改的段落；不要只给改动片段或摘要。',
        '保留未被要求修改的内容，不要擅自改变人物、时间线或已确定的事实。',
        instruction.trim() === '' ? '请做一次保守的语句和节奏修订。' : `作者要求：${instruction.trim()}`,
        '--- 写作上下文（编译） ---',
        writingContext.text,
      ].join('\n')
    const result = await runWritingAttempt({
      stage,
      mode,
      generate: async (signal) => {
        let reply = ''
        const stream = llm.stream({
          provider: selection.provider,
          model: selection.model,
          ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort },
          system,
          messages: [{
            role: 'user',
            content: [{ type: 'text', text: chapterPrompt }],
          }],
          maxTokens: route.maxOutputTokens,
          temperature: route.temperature,
          signal,
        })
        for await (const chunk of stream) {
          if (signal.aborted) throw new Error('写作生成已取消')
          if (chunk.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
        }
        return reply
      },
    })
    await this.writingTasks.record({
      bookId,
      chapterId,
      baseRevision: chapter.revision,
      stage,
      status: result.ok ? 'ok' : result.error.kind,
      elapsedMs: result.elapsedMs,
      outputChars: result.ok ? result.text.length : 0,
      route: result.route,
      instruction,
      contextSections: writingContext.sectionKinds.length,
      contextCitations: writingContext.citations.length,
      contextGaps: writingContext.gaps,
      contextTextTruncated: writingContext.textTruncated,
      model: observedModel,
      ...(result.ok ? {} : { error: result.error.message }),
    })
    if (!result.ok) {
      throw new NovelError('INVALID_INPUT', `写作生成失败（${result.error.kind}）：${result.error.message}`)
    }
    const titles = new Map<string, string>()
    for (const material of materials) titles.set(`material:${material.id}`, material.title)
    for (const entry of canon) titles.set(`canon:${entry.id}`, entry.name)
    for (const meta of chapters) {
      titles.set(`chapter:${meta.id}`, meta.title)
      titles.set(`current:${meta.id}`, meta.title)
    }
    const evidence = buildDraftEvidence({
      stage,
      instruction,
      model: observedModel,
      context: {
        sectionKinds: writingContext.sectionKinds,
        citations: writingContext.citations,
        gaps: writingContext.gaps,
        textTruncated: writingContext.textTruncated,
        titles,
      },
    })
    return this.run(() => this.service().proposeDraft(bookId, chapterId, {
      baseRevision: chapter.revision,
      content: result.text,
      evidence,
    }))
  }

  /**
   * List recent generation tasks for one chapter.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param limit - maximum records (1–100).
   * @returns newest first.
   */
  @Remote
  async listWritingTasks(bookId: string, chapterId: string, limit: number): Promise<WritingTaskRecord[]> {
    const tasks = await this.writingTasks.list({ bookId, chapterId, limit })
    return tasks.map(task => ({
      id: task.id,
      bookId: task.bookId,
      chapterId: task.chapterId,
      baseRevision: task.baseRevision,
      stage: task.stage,
      status: task.status,
      elapsedMs: task.elapsedMs,
      outputChars: task.outputChars,
      temperature: task.route.temperature,
      maxOutputTokens: task.route.maxOutputTokens,
      timeoutMs: task.route.timeoutMs,
      instruction: task.instruction,
      ...(task.contextSections === undefined ? {} : { contextSections: task.contextSections }),
      ...(task.contextCitations === undefined ? {} : { contextCitations: task.contextCitations }),
      ...(task.contextGaps === undefined ? {} : { contextGaps: task.contextGaps }),
      ...(task.contextTextTruncated === undefined ? {} : { contextTextTruncated: task.contextTextTruncated }),
      ...(task.model === undefined ? {} : { model: task.model }),
      ...(task.error === undefined ? {} : { error: task.error }),
      createdAt: task.createdAt,
    }))
  }

  /** @returns configured daily output-character budget; zero means unlimited. */
  @Remote
  getWritingBudget(): Promise<number> {
    return this.writingBudget.get()
  }

  /**
   * Persist the daily output-character budget.
   * @param limit - characters per day; zero disables the limit.
   * @returns stored limit.
   */
  @Remote
  setWritingBudget(limit: number): Promise<number> {
    return this.writingBudget.set(limit)
  }

  /** @returns budget, current-day usage, and remaining characters. */
  @Remote
  async writingBudgetStatus(): Promise<WritingBudgetStatus> {
    const [limit, used] = await Promise.all([
      this.writingBudget.get(),
      this.writingTasks.dailyOutputChars(),
    ])
    return { ...this.writingBudget.status(used), limit }
  }

  /**
   * Analyze one sample into a voice, canon, or memory profile.
   * @param input - profile kind and sample text.
   * @returns the profile text to save as a material.
   */
  @Remote
  async analyzeMaterial(input: MaterialAnalysisInput): Promise<string> {
    if (input.sample.trim() === '') throw new NovelError('INVALID_INPUT', '样章不能为空')
    const sample = requireWholePromptText(input.sample, {
      subject: '样章',
      unchanged: '未返回分析档案，样章内容与既有记忆均未改动',
      suggestion: '请先分段处理或手动精简样章后重试。',
    })
    const selection = resolveModelSelection(
      input.modelSelection,
      this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined,
    )
    const llm = this.ctx.get('llm') as CharacterLlm | undefined
    if (llm === undefined) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
    const system = input.kind === 'voice'
      ? [
        '你在为长篇小说作者整理文风档案。只输出可直接保存的中文档案，不要评价好坏。',
        '分析：叙述人称与视角、句长与节奏、对话与叙述比例、用词与意象、标点习惯、能模仿的具体规则、应避免的写法。',
        '用短段落或列表，控制在 600 字以内。',
      ].join('\n')
      : input.kind === 'canon'
        ? [
          '你在整理同人写作的 canon 依据。只列样章中明确出现或可直接推出的设定，不编造。',
          '按人物、地点、时间线、关键事实、未解问题分组；标注“确定”或“推测”。',
          '控制在 700 字以内。',
        ].join('\n')
        : [
          '你在整理长篇小说的长期记忆。只提取样章中可长期复用的信息，不编造。',
          '按人物关系、承诺与约定、伏笔、时间线、未解问题分组；标注“确定”或“推测”。',
          '控制在 700 字以内。',
        ].join('\n')
    let reply = ''
    try {
      const stream = llm.stream({
        provider: selection.provider,
        model: selection.model,
        ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort },
        system,
        messages: [{ role: 'user', content: [{ type: 'text', text: sample }] }],
        maxTokens: 1_200,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
      }
    } catch (error: unknown) {
      throw new NovelError('INVALID_INPUT', error instanceof Error ? error.message : String(error))
    }
    if (reply.trim() === '') throw new NovelError('INVALID_INPUT', '模型没有返回内容')
    return reply.trim()
  }

  /**
   * Summarize one chapter for later writing and memory recall.
   * @param bookId - book id.
   * @param chapterId - chapter id.
   * @param modelSelection - explicit model route for this request; omitted uses the Host default model.
   * @returns the summary text to save as a memory material.
   */
  @Remote
  async summarizeChapter(bookId: string, chapterId: string, modelSelection?: ModelSelection): Promise<string> {
    const chapter = await this.run(() => this.service().readChapter(bookId, chapterId))
    if (chapter.content.trim() === '') throw new NovelError('INVALID_INPUT', '本章还没有正文')
    const content = requireWholePromptText(chapter.content, {
      subject: '章节正文',
      unchanged: '未返回或保存摘要，章节正文与既有记忆均未改动',
      suggestion: '请先分段处理或手动精简正文后重试。',
    })
    const selection = resolveModelSelection(
      modelSelection,
      this.ctx.get('agentDefaultModel') as DefaultModelSource | undefined,
    )
    const llm = this.ctx.get('llm') as CharacterLlm | undefined
    if (llm === undefined) throw new NovelError('INVALID_INPUT', '模型服务尚未启动')
    let reply = ''
    try {
      const stream = llm.stream({
        provider: selection.provider,
        model: selection.model,
        ...selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort },
        system: [
          '你在为长篇小说作者整理章节摘要，供后续写作与记忆检索使用。',
          '用 120 到 200 字概括：本章发生了什么、人物关系或状态的变化、埋下的伏笔。',
          '只输出摘要正文，不要标题、评价或分析过程。',
        ].join('\n'),
        messages: [{ role: 'user', content: [{ type: 'text', text: content }] }],
        maxTokens: 600,
      })
      for await (const chunk of stream) {
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') reply += chunk.text
      }
    } catch (error: unknown) {
      throw new NovelError('INVALID_INPUT', error instanceof Error ? error.message : String(error))
    }
    if (reply.trim() === '') throw new NovelError('INVALID_INPUT', '模型没有返回摘要')
    return reply.trim()
  }
}

export default NovelController
