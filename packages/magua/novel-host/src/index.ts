/**
 * Magua novel host plugin. Provides the single `novel` service and the
 * model-facing read/propose tools. The agent never receives an apply tool:
 * candidate prose is applied by an explicit author action in the UI.
 */
import type { Context } from '@deepseek-ai/cordis'
import type { Agent } from '@deepseek-ai/dsh-agent'
import type {} from '@deepseek-ai/dsh-agent-preset-registry'
import z from '@deepseek-ai/schemastery'
import { join } from 'node:path'
import { defineTool } from '@deepseek-ai/dsh-tools'
import type { JsonValue } from '@deepseek-ai/dsh-util-values'
import { selectContext, selectRecentChapterSummaries, resolveWritingRoute, type CanonEntry, type Material } from '@magua/novel-core'
import { TeamService } from './team-service.ts'
import { SceneService } from './scene-service.ts'
export { sceneModel } from './scene-model.ts'
export { SceneService } from './scene-service.ts'
import { NovelService } from './service.ts'
import { buildToolWritingContext } from './context.ts'
import { WritingTaskStore } from './writing-tasks.ts'
import { WritingBudgetStore, writingBudgetStop } from './writing-budget.ts'
import { parseReviewFindings } from './review-result.ts'
import { NOVEL_PROMPT_TEXT, NOVEL_TOOL_NAMES, novelPresetScope } from './scope.ts'

export { NovelService } from './service.ts'
export { buildToolWritingContext } from './context.ts'
export type { ToolWritingContext, ToolWritingContextInput } from './context.ts'
export { LocalSkillStore } from './skill-store.ts'
export type {
  LocalSkillBackupEntry, LocalSkillChange, LocalSkillFileInfo, LocalSkillManifest, LocalSkillSummary,
  LocalSkillTrashEntry,
} from './skill-store.ts'
export { CreativeSkillStore, CreativeTemplateStore, creativeSkillName, renderCreativeSkill, renderRestrictedTemplate } from './creative-skill.ts'
export type { CreativeRestrictedTemplate, CreativeSkillDraft, CreativeSkillInput } from './creative-skill.ts'
export {
  CREATIVE_PROJECT_MAX_FILES, CREATIVE_PROJECT_MAX_FILE_BYTES, CREATIVE_PROJECT_MAX_TOTAL_BYTES,
  creativeProjectDigest, CreativeProjectStore, CreativeProjectValidationError, isCreativeProjectReportCurrent,
  validateCreativeProject,
} from './creative-project.ts'
export type {
  CreativeProjectInput, CreativeProjectIssue, CreativeProjectIssueCode, CreativeProjectManifest,
  CreativeProjectPermission, CreativeProjectPermissions, CreativeProjectReport, CreativeProjectRunner,
  CreativeProjectSummary,
} from './creative-project.ts'
export { loadSkillCatalog, parseSkillCatalog, verifySkillHash } from './skill-catalog.ts'
export { compareSkillVersions, reconcileSkillCatalog } from './skill-catalog.ts'
export type {
  SkillCatalog, SkillCatalogEntry, SkillCatalogReconciliation, SkillCatalogSnapshot, SkillReconciliationStatus,
} from './skill-catalog.ts'
export { DemandBoardStore } from './demand-board.ts'
export type {
  CreateDemandInput, DemandCategory, DemandFilter, DemandPost, DemandStatus,
} from './demand-board.ts'
export { WritingTaskStore } from './writing-tasks.ts'
export type { WritingTaskInput, WritingTaskRecord, WritingTaskStatus } from './writing-tasks.ts'
export { WritingBudgetStore, writingBudgetStop } from './writing-budget.ts'
export type { WritingBudgetStatus } from './writing-budget.ts'
export { parseReviewFindings } from './review-result.ts'
export type { ReviewFindings, ReviewIssue } from './review-result.ts'
export { SkillReportStore } from './skill-reports.ts'
export type { SkillReport, SkillReportInput, SkillReportStatus } from './skill-reports.ts'
export type { TextBookImportInput, TextBookImportResult, TextBookPreview } from './service.ts'

export const name = 'novel-host'
export const inject = ['tools', 'systemPrompt', 'agents']

/** The subset of the preset registry the novel host needs for per-session scope. */
interface PresetLookup {
  presetForSession(session: Agent['session']): string | null
}

/** Per-agent registrations installed by the preset policy. */
interface AppliedScope {
  restriction?: () => void
  guard?: () => void
  prompt?: () => void
}

/** Host plugin configuration. */
export interface Config {
  /** Author-selected library root; empty means the UI must choose one first. */
  libraryRoot?: string
  /** Explicit backup directory; empty means `<libraryRoot>/backups`. */
  backupRoot?: string
  /** Explicit writing-task/budget directory; empty means `$DSH_HOME/magua`. */
  tasksRoot?: string
  /** Preset fixed for this managed workspace; empty keeps the legacy cross-preset policy. */
  workspacePreset?: string
}

/** Schemastery configuration for the novel host. */
export const Config: z<Config> = z.object({
  libraryRoot: z.string().default(''),
  backupRoot: z.string().default(''),
  tasksRoot: z.string().default(''),
  workspacePreset: z.string().default(''),
})

/** Normalize a domain result to the lossless JSON value the tool pipeline accepts. */
function json(value: unknown): JsonValue {
  return JSON.parse(JSON.stringify(value)) as JsonValue
}

const jsonOutput = {
  schema: { type: 'json' as const },
  render: (_args: unknown, value: unknown) => [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }],
}

function clipMaterial(material: Material): Material {
  return material.body.length > 1200
    ? { ...material, body: `${material.body.slice(0, 1200)}…` }
    : material
}

function clipEntry(entry: CanonEntry): CanonEntry {
  return entry.detail.length > 800
    ? { ...entry, detail: `${entry.detail.slice(0, 800)}…` }
    : entry
}

/** Minimal shape of one caller-delivered subagent activation used by the optional review tool. */
interface ReviewSubagent {
  readonly result: Promise<{
    readonly output: readonly { readonly type: string; readonly text?: string }[]
    readonly stopReason: string
    readonly diagnostic?: string
  }>
  dispose(): Promise<void>
}

/** Minimal subset of `ctx.subagents` used by the optional review tool. */
interface ReviewSubagentRuntime {
  startActivation(spec: {
    readonly provider: string
    readonly label: string
    readonly prompt: readonly { readonly type: 'text'; readonly text: string }[]
    readonly parent: Agent
    readonly signal: AbortSignal
    readonly delivery: 'caller'
  }): Promise<ReviewSubagent>
}

function subagentText(output: readonly { readonly type: string; readonly text?: string }[]): string {
  return output
    .filter(block => block.type === 'text' && typeof block.text === 'string')
    .map(block => block.text)
    .join('\n')
    .trim()
}

/**
 * Register the novel service and tools.
 * @param ctx - host plugin context.
 * @param config - optional library root.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const appData = process.env.APPDATA
  const stateFile = appData === undefined ? undefined : join(appData, 'Magua', 'novel-library.json')
  const backupRoot = config.backupRoot ?? ''
  const libraryRoot = config.libraryRoot ?? ''
  const service = new NovelService({
    ...(stateFile === undefined ? {} : { stateFile }),
    ...(backupRoot === '' ? {} : { backupRoot }),
    ...(libraryRoot === '' ? {} : { libraryRoot }),
  })
  const tasksRoot = config.tasksRoot ?? ''
  const taskFile = tasksRoot === '' ? undefined : join(tasksRoot, 'writing-tasks.json')
  const budgetFile = tasksRoot === '' ? undefined : join(tasksRoot, 'writing-budget.json')
  const writingTasks = new WritingTaskStore(taskFile)
  const writingBudget = new WritingBudgetStore(budgetFile)
  const workspacePreset = (config.workspacePreset ?? '').trim()
  ctx.provide('maguaWritingTasks', writingTasks)
  ctx.provide('maguaWritingBudget', writingBudget)
  if (libraryRoot !== '') await service.open(libraryRoot)
  else await service.restoreLast()
  if (workspacePreset === 'long-form' && libraryRoot && tasksRoot) {
    const scenes = new SceneService(service, writingTasks, writingBudget)
    ctx.provide('maguaScenes', scenes)
    ctx.effect(() => () => scenes.close())
  }
  if (libraryRoot && tasksRoot && (workspacePreset === 'fanfic' || workspacePreset === 'character-chat' || workspacePreset === 'creative')) {
    const team = new TeamService(workspacePreset === 'character-chat' ? 'roleplay' : workspacePreset, tasksRoot, writingTasks, writingBudget)
    ctx.provide('maguaTeam', team)
    ctx.effect(() => () => team.close())
  }
  ctx.provide('novel', service)

  const presetLookup = (): PresetLookup | undefined => ctx.get('agentPresets') as PresetLookup | undefined
  const presetOf = (agent: Agent): string | null => {
    try {
      return presetLookup()?.presetForSession(agent.session) ?? null
    } catch {
      return null
    }
  }

  const applied = new Map<Agent, AppliedScope>()
  const dropScope = (agent: Agent, dispose: boolean): void => {
    const scope = applied.get(agent)
    if (scope === undefined) return
    if (dispose) {
      scope.restriction?.()
      scope.guard?.()
      scope.prompt?.()
    }
    applied.delete(agent)
  }

  /**
   * Hide novel tools from non-writing presets and install the writing prompt only where it belongs.
   * @param agent - live agent whose scoped context receives the registrations.
   * @param preset - effective preset id; looked up when omitted.
   */
  const applyNovelScope = (agent: Agent, preset?: string | null): void => {
    const effective = preset === undefined ? presetOf(agent) : preset
    dropScope(agent, true)
    const scopeDecision = novelPresetScope(effective, workspacePreset)
    if (scopeDecision === 'writing') {
      applied.set(agent, {
        prompt: agent.ctx.systemPrompt.section({ name: 'magua.novel', order: 40, text: NOVEL_PROMPT_TEXT }),
      })
      return
    }
    const scope: AppliedScope = {}
    if (scopeDecision === 'blocked') {
      try {
        scope.restriction = agent.ctx.tools.restrict({ allow: [] })
      } catch {
        // The guard still denies every call even when no inherited tool can be masked.
      }
      scope.guard = agent.ctx.tools.guard(() => (
        `当前会话的 Agent preset 不属于本工作区（需要 ${workspacePreset}），不能使用任何工具。`
      ))
      applied.set(agent, scope)
      return
    }
    try {
      scope.restriction = agent.ctx.tools.restrict({ deny: NOVEL_TOOL_NAMES })
    } catch {
      // The guard still denies direct calls even when no inherited tool exists to mask.
    }
    scope.guard = agent.ctx.tools.guard(execution => (
      NOVEL_TOOL_NAMES.includes(execution.name)
        ? '当前会话不是小说写作模式，不能使用小说工具。'
        : undefined
    ))
    applied.set(agent, scope)
  }

  ctx.effect(() => {
    for (const agent of ctx.agents.list()) applyNovelScope(agent)
    const offCreated = ctx.on('agent/created', ({ agent }) => { applyNovelScope(agent) })
    const offDisposed = ctx.on('agent/disposed', ({ agent }) => { dropScope(agent, false) })
    // A blank session can change preset without a creation event. Reapply the
    // scope from the committed selection so a switched preset cannot keep the
    // previous preset's tool permissions or novel prompt.
    const offSelected = ctx.on('session/event', (session, event) => {
      if (event.type !== 'agent-preset/selected') return
      const agent = ctx.agents.get(session.id)
      if (agent !== undefined) applyNovelScope(agent, event.data.agentPreset)
    })
    return () => {
      offCreated()
      offDisposed()
      offSelected()
      for (const agent of [...applied.keys()]) dropScope(agent, true)
    }
  }, 'magua.novel: preset scope')

  ctx.tools.register(defineTool({
    name: 'novel_book_list',
    description: '列出当前书库里的作品。返回 bookId、书名、字数、章节数和最近更新时间。',
    parameters: {},
    output: jsonOutput,
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '查看作品列表', kind: 'read' }),
    async execute() {
      return json({ books: await service.listBooks() })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_chapter_list',
    description: '列出一本书的章节树。先用 novel_book_list 拿到 bookId；返回章节 id、标题、顺序、revision 和字数。',
    parameters: {
      bookId: { type: 'string', required: true, description: '作品 id（来自 novel_book_list）。' },
    },
    output: jsonOutput,
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '查看章节树', kind: 'read' }),
    async execute(args) {
      return json({ chapters: await service.listChapters(args.bookId) })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_chapter_read',
    description: '读取一章的正文、本书人设与约束、canon、以及按本章相关度选出的记忆与 canon 依据。写候选稿前必须先读，拿到 baseRevision；不得违反返回的 constraints。writingContext 给出编译后的上下文来源、预算和缺口。',
    parameters: {
      bookId: { type: 'string', required: true, description: '作品 id。' },
      chapterId: { type: 'string', required: true, description: '章节 id。' },
    },
    output: jsonOutput,
    isConcurrencySafe: () => true,
    presentCall: args => ({ card: 'generic', title: '阅读当前章节', kind: 'read', rawInput: args.chapterId }),
    async execute(args, execution) {
      const chapter = await service.readChapter(args.bookId, args.chapterId)
      const canon = await service.listCanon(args.bookId)
      const materials = await service.listMaterials()
      const overrides = await service.getContextOverrides(args.bookId, args.chapterId)
      const persona = await service.getPersona(args.bookId)
      const chapters = await service.listChapters(args.bookId)
      const context = selectContext({
        title: chapter.title,
        content: chapter.content,
        materials,
        canonEntries: canon,
        bookId: args.bookId,
        excludeMaterialIds: overrides.materialIds,
        excludeCanonIds: overrides.canonIds,
        includeMaterialIds: overrides.includeMaterialIds ?? [],
        includeCanonIds: overrides.includeCanonIds ?? [],
        ...(overrides.focus === undefined ? {} : { focus: overrides.focus }),
      })
      const recentSummaries = selectRecentChapterSummaries(
        chapters,
        materials.filter(material => !overrides.materialIds.includes(material.id)),
        args.chapterId,
        3,
      )
      const mode = execution.agent === undefined ? 'long-form' : presetOf(execution.agent) ?? 'long-form'
      return json({
        chapter,
        persona,
        canon: canon.map(clipEntry),
        context: {
          summary: context.summary === undefined ? null : clipMaterial(context.summary),
          ...(overrides.focusExcerpt === undefined ? {} : { focusExcerpt: overrides.focusExcerpt }),
          memories: context.memories.map(clipMaterial),
          canonNotes: context.canonNotes.map(clipMaterial),
          canonEntries: context.canonEntries.map(clipEntry),
          recentSummaries: recentSummaries.map(item => ({
            chapterId: item.chapterId,
            title: item.title,
            summary: clipMaterial(item.summary),
          })),
          reasons: context.reasons,
        },
        writingContext: buildToolWritingContext({
          mode,
          chapter,
          persona,
          materials,
          canonEntries: canon,
          chapters,
          overrides,
          sources: { selection: context, recentSummaries },
        }),
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_draft_propose',
    description: '提出一份正文候选稿。不会改正文；作者在界面上确认后才写入。必须带刚刚读到的 baseRevision；版本不一致会被拒绝。',
    parameters: {
      bookId: { type: 'string', required: true, description: '作品 id。' },
      chapterId: { type: 'string', required: true, description: '章节 id。' },
      baseRevision: { type: 'integer', required: true, description: '当前章节 revision，来自 novel_chapter_read。' },
      content: { type: 'string', required: true, description: '完整候选正文，不是 diff。' },
    },
    output: jsonOutput,
    isConcurrencySafe: () => true,
    presentCall: args => ({ card: 'generic', title: '提出正文候选稿', kind: 'other', rawInput: args.chapterId }),
    async execute(args) {
      return json({
        draft: await service.proposeDraft(args.bookId, args.chapterId, {
          baseRevision: args.baseRevision,
          content: args.content,
        }),
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_subagent_review',
    description: '可选：委派一个独立子代理审校本章，只返回问题与建议，不改正文。仅当作者明确要求独立审校时调用。',
    parameters: {
      bookId: { type: 'string', required: true, description: '作品 id。' },
      chapterId: { type: 'string', required: true, description: '章节 id。' },
      focus: { type: 'string', description: '可选审校重点，例如节奏、人物一致性、OOC。' },
    },
    output: jsonOutput,
    presentCall: () => ({ card: 'generic', title: '子代理审校', kind: 'read' }),
    async execute(args, execution) {
      const parent = execution.agent
      if (parent === undefined) throw new Error('子代理审校需要一个调用中的写作 Agent')
      const runtime = ctx.get('subagents') as ReviewSubagentRuntime | undefined
      if (runtime === undefined) throw new Error('子代理服务尚未挂载')
      if (typeof args.bookId !== 'string' || typeof args.chapterId !== 'string') {
        throw new Error('作品和章节 id 必须是字符串')
      }
      const selected = parent.model.current()
      const model = selected === undefined ? undefined : {
        provider: selected.provider,
        model: selected.model,
        ...(selected.reasoningEffort === undefined ? {} : { reasoningEffort: selected.reasoningEffort }),
      }
      const chapter = await service.readChapter(args.bookId, args.chapterId)
      const focus = typeof args.focus === 'string' ? args.focus.trim() : ''
      const usedToday = await writingTasks.dailyOutputChars()
      const budgetStop = writingBudgetStop(await writingBudget.get(), usedToday)
      if (budgetStop !== undefined) {
        await writingTasks.record({
          bookId: args.bookId,
          chapterId: args.chapterId,
          baseRevision: chapter.revision,
          stage: 'review',
          status: 'budget',
          elapsedMs: 0,
          outputChars: 0,
          route: resolveWritingRoute('review', 'long-form'),
          instruction: focus,
          ...(model === undefined ? {} : { model }),
          error: budgetStop,
        })
        throw new Error(budgetStop)
      }
      const startedAt = Date.now()
      const prompt = [
        '你是独立审校子代理。只审校，不改正文，不输出改写全文。',
        `书籍 id：${args.bookId}；章节 id：${args.chapterId}；章节：${chapter.title}（revision ${String(chapter.revision)}）`,
        '正文已随本消息完整附带，只审下方正文；不要调用小说工具改读其他书/章节，也不要把其他书的 canon 当成本章依据。',
        focus === '' ? '重点：情节连续性、人物一致性、节奏与重复表达。' : `重点：${focus}`,
        '输出问题清单，每条包含：问题、原文依据（短引）、建议；最多 8 条。',
        '在清单后追加一行 JSON（不要代码围栏）：{"summary":"一句话总评","issues":[{"problem":"问题","evidence":"原文依据","suggestion":"建议"}]}。',
        '--- 正文 ---',
        chapter.content.slice(0, 12_000),
      ].join('\n')
      const started = await runtime.startActivation({
        provider: 'spawn',
        label: '章节审校',
        prompt: [{ type: 'text', text: prompt }],
        parent,
        signal: execution.signal,
        delivery: 'caller',
      })
      try {
        const result = await started.result
        const review = subagentText(result.output)
        const structured = parseReviewFindings(review)
        await writingTasks.record({
          bookId: args.bookId,
          chapterId: args.chapterId,
          baseRevision: chapter.revision,
          stage: 'review',
          status: result.stopReason === 'completed' ? 'ok' : 'failed',
          elapsedMs: Math.max(0, Date.now() - startedAt),
          outputChars: review.length,
          route: resolveWritingRoute('review', 'long-form'),
          instruction: focus,
          ...(model === undefined ? {} : { model }),
          ...(result.diagnostic === undefined ? {} : { error: result.diagnostic }),
        })
        return json({
          revision: chapter.revision,
          stopReason: result.stopReason,
          review,
          ...(structured === undefined ? {} : { structured }),
          ...(result.diagnostic === undefined ? {} : { diagnostic: result.diagnostic }),
        })
      } finally {
        await started.dispose()
      }
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_revision_list',
    description: '查看一章的 revision 历史，用来核对作者确认过哪些修改、来源和 draftId。',
    parameters: {
      bookId: { type: 'string', required: true, description: '作品 id。' },
      chapterId: { type: 'string', required: true, description: '章节 id。' },
    },
    output: jsonOutput,
    isConcurrencySafe: () => true,
    presentCall: () => ({ card: 'generic', title: '查看修改历史', kind: 'read' }),
    async execute(args) {
      return json({ revisions: await service.listRevisions(args.bookId, args.chapterId) })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'novel_import_legacy',
    description: '把本机旧版 Magua v0.1 工作区的 books/chapters 导入当前书库；只在作者明确要求迁移旧稿时调用。',
    parameters: {},
    output: jsonOutput,
    isConcurrencySafe: () => false,
    presentCall: () => ({ card: 'generic', title: '导入旧版数据', kind: 'other' }),
    async execute() {
      return json(await service.importLegacy())
    },
  }))
}
