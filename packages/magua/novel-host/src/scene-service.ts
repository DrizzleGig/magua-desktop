/** One scene executor per managed long-form Host. No path, book, or chapter identifiers come from the model. */
import { createHash } from 'node:crypto'
import {
  MaguaRuntime, NovelError, developScene, recallScene, resolveWritingRoute,
  type AgentModel, type ChapterMeta, type SceneAnchor, type SceneLookup, type ScenePreview, type SceneReport, type SceneRequest,
} from '@magua/novel-core'
import type { NovelService } from './service.ts'
import type { WritingTaskModel, WritingTaskStore } from './writing-tasks.ts'
import { writingBudgetStop, type WritingBudgetStore } from './writing-budget.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Present only in the managed long-form workspace. */
    maguaScenes: SceneService
  }
}

type Reader = Pick<NovelService, 'readChapter' | 'listChapters' | 'listMaterials' | 'listCanon' | 'listDecisions' | 'getContextOverrides'>
interface Running { id: string; stop: AbortController; done: Promise<SceneReport> }

function refuse(message: string): never {
  throw new NovelError('INVALID_INPUT', message)
}

function checkAnchor(a: SceneAnchor): void {
  if (!a || [a.bookId, a.chapterId, a.created].some(v => typeof v !== 'string' || !v || v.length > 160)
    || !Number.isSafeInteger(a.revision) || !Number.isSafeInteger(a.start) || !Number.isSafeInteger(a.end)
    || a.start < 0 || a.end <= a.start || typeof a.quote !== 'string' || a.quote.length > 12000 || !a.quote.trim()
    || typeof a.question !== 'string' || a.question.length > 2000) refuse('请重新选择已保存的片段，问题请控制在 2000 字内。')
}

function checkRequest(r: SceneRequest): void {
  if (!r || typeof r.runId !== 'string' || !/^[a-z0-9-]{16,64}$/i.test(r.runId)
    || !['discuss', 'pair', 'read'].includes(r.kind) || typeof r.insert !== 'boolean'
    || typeof r.allowSearch !== 'boolean' || typeof r.snapshot !== 'string'
    || !Array.isArray(r.approved) || r.approved.length > 16 || new Set(r.approved).size !== r.approved.length
    || !Array.isArray(r.preferences) || typeof r.candidate !== 'string') refuse('本轮资料选择无效，请重开推敲。')
  checkAnchor(r.anchor)
  if (r.kind === 'read') {
    if (r.approved.length || r.allowSearch || !r.candidate.trim() || r.candidate.length > 12000
      || r.preferences.length !== 2 || r.preferences.some(p => typeof p !== 'string' || !p.trim() || p.length > 1000)) {
      refuse('请只为两位读者提供选稿与各自的偏好。')
    }
  } else if (r.preferences.length || r.candidate) refuse('请重新选择本轮试写资料。')
}

/** Book records are resolved again after approval. No cross-mode fallback is available. */
export class SceneService {
  private active?: Running | undefined
  private closed = false

  /** @param library - Host-bound read methods. @param tasks - local usage ledger. @param budget - daily writing limit. */
  constructor(private readonly library: Reader, private readonly tasks: WritingTaskStore,
    private readonly budget: WritingBudgetStore) {}

  private async checkCurrent(a: SceneAnchor): Promise<void> {
    const c = await this.library.readChapter(a.bookId, a.chapterId)
    if (c.bookId !== a.bookId || c.id !== a.chapterId || c.createdAt !== a.created || c.revision !== a.revision
      || a.end > c.content.length || c.content.slice(a.start, a.end) !== a.quote) {
      refuse('正文已变化，已停止协作。请重新选段。')
    }
  }

  private async prepare(a: SceneAnchor) {
    checkAnchor(a)
    await this.checkCurrent(a)
    const { bookId, chapterId } = a
    const [chapters, materials, decisions, canon, overrides] = await Promise.all([
      this.library.listChapters(bookId), this.library.listMaterials(), this.library.listDecisions(bookId),
      this.library.listCanon(bookId), this.library.getContextOverrides(bookId, chapterId),
    ])
    const sources = recallScene(a, { chapters, materials, decisions, canon, overrides })
    const index = chapters.findIndex(c => c.id === chapterId)
    const prior = chapters.slice(Math.max(0, index - 40), index).reverse()
    const snapshot = createHash('sha256').update(JSON.stringify([
      a.bookId, a.chapterId, a.created, a.revision, a.start, a.end, a.quote, a.question, sources,
      prior.map(c => [c.id, c.revision, c.createdAt, c.title]),
    ])).digest('hex')
    return { prior, preview: { sources, snapshot, preceding: prior.length } }
  }

  /** @param anchor - selected saved passage. @returns Local evidence only, with no provider interaction. */
  async preview(anchor: SceneAnchor): Promise<ScenePreview> {
    return (await this.prepare(anchor)).preview
  }

  private async search(bookId: string, prior: ChapterMeta[], query: string, signal: AbortSignal) {
    const hits: SceneLookup['excerpts'] = []
    for (const meta of prior) {
      signal.throwIfAborted()
      if (meta.bookId !== bookId) refuse('章节归属已改变，请重新核对。')
      const c = await this.library.readChapter(bookId, meta.id)
      if (c.bookId !== bookId || c.id !== meta.id || c.createdAt !== meta.createdAt || c.revision !== meta.revision) {
        refuse('前文章节已有改动，请再次确认范围。')
      }
      const at = c.content.indexOf(query)
      if (at < 0) continue
      hits.push({ title: meta.title.slice(0, 100) + ' · r' + String(c.revision),
        text: c.content.slice(Math.max(0, at - 90), at + query.length + 90) })
      if (hits.length === 3) break
    }
    return hits
  }

  /** @param request - approved scope and task. @param model - one configured adapter. @param route - display and usage identity.
   * @returns A complete decision aid. No chapter or draft is written. */
  async run(request: SceneRequest, model: AgentModel, route: WritingTaskModel): Promise<SceneReport> {
    if (this.closed || this.active) refuse('当前已有推敲任务或本区正在退出。')
    checkRequest(request)
    const stop = new AbortController()
    const done = this.execute(request, model, route, stop.signal)
    this.active = { id: request.runId, stop, done }
    try { return await done }
    finally { this.active = undefined }
  }

  /** @param id - the active run id. @returns Whether cancellation reached that task. */
  cancel(id: string): boolean {
    if (!this.active || this.active.id !== id) return false
    this.active.stop.abort()
    return true
  }

  /** Cancel and drain one in-flight request before disposing the provider. */
  async close(): Promise<void> {
    this.closed = true
    this.active?.stop.abort()
    await this.active?.done.catch(() => undefined)
  }

  private async execute(r: SceneRequest, model: AgentModel, route: WritingTaskModel, stop: AbortSignal): Promise<SceneReport> {
    const a = r.anchor
    const deadline = AbortSignal.timeout(210_000)
    const signal = AbortSignal.any([stop, deadline])
    const started = Date.now()
    const maximum = r.kind === 'pair' ? 5 : 3
    const limit = await this.budget.get()
    const used = await this.tasks.dailyOutputChars()
    const reason = writingBudgetStop(limit, used)
    if (reason) refuse(reason)
    const runtime = new MaguaRuntime(model, signal, maximum, limit > 0 ? limit - used : Infinity)
    let result: SceneReport | undefined
    try {
      const checked = r.kind === 'read' ? undefined : await this.prepare(a)
      if (!checked) await this.checkCurrent(a)
      if (checked && checked.preview.snapshot !== r.snapshot) refuse('可用记忆或章节已变化，请重新核对。')
      const sources = checked?.preview.sources.filter(s => r.approved.includes(s.id)) ?? []
      if (sources.length !== r.approved.length) refuse('本次记忆选择已失效。')
      const prior = checked?.prior ?? []
      const grants = r.allowSearch && prior.length > 0 ? {
        sources, search: (query: string, s: AbortSignal) => this.search(a.bookId, prior, query, s),
      } : { sources }
      const report = await developScene(runtime, r, grants, route.model)
      await this.checkCurrent(a)
      signal.throwIfAborted()
      result = report
    } catch (error) {
      if (signal.aborted) refuse(stop.aborted ? '本轮已停止，原稿和上次结果均保留。' : '协作超时，未采用部分答复。')
      if (error instanceof NovelError) throw error
      refuse('协作未完成。请检查模型连接及工具支持，原稿和上次结果均保留。')
    } finally {
      if (runtime.requests) {
        const stage = r.kind === 'pair' ? 'draft' : 'review'
        try {
          await this.tasks.record({
            bookId: a.bookId, chapterId: a.chapterId, baseRevision: a.revision, stage,
            status: result ? 'ok' : stop.aborted ? 'aborted' : deadline.aborted ? 'timeout' : 'failed',
            elapsedMs: Date.now() - started, outputChars: runtime.outputChars, model: route,
            instruction: 'Magua · ' + r.kind + ' · ' + String(runtime.requests) + ' · ' + r.runId,
            route: resolveWritingRoute(stage, 'long-form'), contextSections: r.approved.length,
            contextCitations: result?.lookups.flatMap(l => l.excerpts).length ?? 0,
          })
        } catch (_writeFailed) { refuse('无法保存任务用量，模型可能已经计费。请检查磁盘空间，正文未修改。') }
      }
    }
    if (signal.aborted) refuse('本轮已停止，未采用结果。')
    return result
  }
}
