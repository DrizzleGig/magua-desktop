/** One owner-only notebook per subject. Model calls never receive an addressable file path. */
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, unlink } from 'node:fs/promises'
import { join } from 'node:path'
import {
  MaguaRuntime, NovelError, collaborate, resolveWritingRoute,
  type AgentModel, type TeamScope, type TeamBook, type TeamEdit, type TeamRequest, type TeamReport,
} from '@magua/novel-core'
import type { WritingTaskModel, WritingTaskStore } from './writing-tasks.ts'
import { writingBudgetStop, type WritingBudgetStore } from './writing-budget.ts'

declare module '@deepseek-ai/cordis' {
  interface Context {
    /** Only managed fanfic, character-chat and creative Hosts. */
    maguaTeam: TeamService
  }
}

interface Page extends TeamBook {
  version: 1
  owner: string
  events: { runId: string; content: string; memory: string[] }[]
  pending?: string
}
interface Job { id: string; controller: AbortController; done: Promise<TeamBook> }
function deny(message: string): never { throw new NovelError('INVALID_INPUT', message) }
function valid(x: unknown, max: number, empty = false): x is string {
  return typeof x === 'string' && x.length <= max && (empty || !!x.trim()) && !x.includes('\0')
}
function check(r: TeamRequest): void {
  if (!r || !valid(r.runId,64) || !/^[a-z0-9-]{16,64}$/i.test(r.runId)
    || !valid(r.anchor,64) || !/^[a-f0-9]{64}$/.test(r.anchor)
    || !valid(r.content,16000,true) || !valid(r.subject,220) || !valid(r.question,2000)
    || !Array.isArray(r.approved) || r.approved.length > 16 || !Array.isArray(r.sources)
    || r.sources.length > 24 || r.sources.some(s => !s || !valid(s.label,160) || !valid(s.text,100000,true))
    || r.sources.reduce((n,s) => n + s.text.length,0) > 300000) deny('请缩短当前内容或减少勾选资料后再试。')
}
function verify(data: Page, owner: string): void {
  if (data?.owner !== owner || data.version !== 1 || !Number.isSafeInteger(data.revision) || data.revision < 0
    || !['idle','running','failed','stopped'].includes(data.state)
    || (data.state === 'running' && !valid(data.pending,64))
    || !Array.isArray(data.notes) || data.notes.length > 16
    || data.notes.some(n => !n || !valid(n.id,64) || !valid(n.text,1000)
      || !valid(n.origin,64,true) || !valid(n.at,48) || typeof n.archived !== 'boolean')
    || !Array.isArray(data.events) || !Array.isArray(data.reports) || data.reports.length > 3
    || data.reports.some((r,i) => !r || r.runId !== data.events[i]?.runId || !valid(r.runId,64)
      || !valid(r.answer,12000) || !valid(r.review,12000) || !valid(r.anchor,64)
      || !valid(r.question,2000) || !valid(r.at,48) || !valid(r.subject,220) || !valid(r.model,512)
      || !Array.isArray(r.references) || r.references.some(s => !valid(s,160))
      || !Array.isArray(r.lookups) || r.lookups.some(l => !l || !valid(l.query,48)
        || !Array.isArray(l.matches) || l.matches.some(m => !m || !valid(m.label,160) || !valid(m.text,400,true))))) {
    deny('协作记录损坏，已保留原文件。请检查本区数据。')
  }
}

function view(page: Page): TeamBook {
  const { revision, notes, reports, state } = page
  return { revision, notes, reports, state }
}

/** Serializes changes in the managed Host. Stale dialogs cannot rewrite newer notes. */
export class TeamService {
  private job: Job | undefined
  private closed = false
  private queue = Promise.resolve()

  /** @param mode - fixed workspace mode. @param root - trusted managed task directory.
   * @param tasks - usage records. @param budget - local output allowance. */
  constructor(private readonly mode: TeamScope['mode'], private readonly root: string,
    private readonly tasks: WritingTaskStore, private readonly budget: WritingBudgetStore) {}

  private owner(scope: TeamScope) {
    if (!scope || scope.mode !== this.mode || !valid(scope.key,1024)) deny('当前工作区无权访问这组协作记录。')
    return createHash('sha256').update(JSON.stringify([this.mode,scope.key])).digest('hex')
  }
  private path(owner: string) { return join(this.root,'team-' + owner + '.json') }

  private async load(owner: string): Promise<Page> {
    const file = this.path(owner)
    let raw: string
    try {
      const stat = await lstat(file)
      if (!stat.isFile() || stat.nlink !== 1 || stat.size > 4_000_000) deny('协作记录不可用，已保留原文件。')
      raw = await readFile(file,'utf8')
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code === 'ENOENT') {
        return { owner, version: 1, revision: 0, state: 'idle', notes: [], reports: [], events: [] }
      }
      if (e instanceof NovelError) throw e
      deny('无法读取协作记录，请检查目录权限。')
    }
    let page: Page
    try { page = JSON.parse(raw) }
    catch { deny('协作记录不完整，已保留原文件。') }
    verify(page,owner)
    if (page.state === 'running' && this.job?.id !== page.pending) page.state = 'interrupted'
    return page
  }

  private async save(p: Page) {
    p.revision++
    verify(p,p.owner)
    const file = this.path(p.owner)
    const tmp = file + '.' + randomUUID()
    try {
      await mkdir(this.root,{ recursive:true })
      const handle = await open(tmp,'wx')
      try { await handle.writeFile(JSON.stringify(p)); await handle.sync() }
      finally { await handle.close() }
      await rename(tmp,file)
    } catch {
      await unlink(tmp).catch(() => undefined)
      deny('无法保存协作记录，请检查可用空间。没有改动原文或工程，请勿自动重发。')
    }
  }

  private change(fn: () => Promise<TeamBook>) {
    if (this.closed) deny('本区正在关闭。')
    const next = this.queue.then(fn)
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /** @param scope - local subject. @returns Recent reports and revocable notes. */
  async read(scope: TeamScope): Promise<TeamBook> {
    return view(await this.load(this.owner(scope)))
  }
  /** @param input - explicit local operation. @returns Committed revision. */
  async edit(input: TeamEdit): Promise<TeamBook> {
    if (this.job) deny('请等本次协作结束。')
    return this.change(async () => {
      const p = await this.load(this.owner(input?.scope))
      if (input.revision !== p.revision) deny('记录已变化，请重新打开。')
      if (input.action === 'remember') {
        if (!valid(input.text,1000) || p.notes.length >= 16 || !valid(input.id,64,true)
          || (input.id && !p.reports.some(r => r.runId === input.id))) deny('最多保留 16 条记忆，每条 1000 字。请核对来源。')
        p.notes.unshift({ id:randomUUID(), text:input.text.trim(), archived:false, origin:input.id, at:new Date().toISOString() })
      } else if (input.action === 'clear') {
        p.reports = []; p.events = []; p.state = 'idle'; delete p.pending
      } else {
        const note = p.notes.find(n => n.id === input.id)
        if (!note || !['archive','restore','remove'].includes(input.action)) deny('记忆已变化，请重新打开。')
        if (input.action === 'remove') p.notes = p.notes.filter(n => n !== note)
        else note.archived = input.action === 'archive'
      }
      if (p.state === 'interrupted') { p.state = 'stopped'; delete p.pending }
      await this.save(p)
      return view(p)
    })
  }

  /** @param request - approved context. @param model - provider bridge. @param route - resolved model.
   * @returns Durable result, never a partial model answer. */
  async run(request: TeamRequest, model: AgentModel, route: WritingTaskModel): Promise<TeamBook> {
    if (this.job) deny('本区已有协作任务，请等待或停止。')
    check(request)
    const owner = this.owner(request.scope)
    const controller = new AbortController()
    const done = this.change(() => this.execute(owner, request, model, route, controller.signal))
    this.job = { id:request.runId, controller, done }
    try { return await done }
    finally { this.job = undefined }
  }
  /** @param id - task id. @returns Whether the current task was signalled. */
  cancel(id: string): boolean {
    if (!this.job || this.job.id !== id) return false
    this.job.controller.abort()
    return true
  }
  /** Stop on Host shutdown and wait for the journal to settle. */
  async close() {
    this.closed = true
    this.job?.controller.abort()
    await this.queue
  }

  private async execute(owner: string, r: TeamRequest, model: AgentModel, route: WritingTaskModel, stop: AbortSignal) {
    const p = await this.load(owner)
    if (p.revision !== r.revision || p.reports.some(row => row.runId === r.runId) || p.pending === r.runId) {
      deny('记录已更新或任务重复，请重新打开。')
    }
    const notes = p.notes.filter(n => r.approved.includes(n.id) && !n.archived)
    if (notes.length !== r.approved.length) deny('选中的记忆不可用，请重新核对。')
    const limit = await this.budget.get()
    const used = await this.tasks.dailyOutputChars()
    const reason = writingBudgetStop(limit,used)
    if (reason) deny(reason)
    const started = Date.now()
    const timeout = AbortSignal.timeout(210000)
    const signal = AbortSignal.any([stop,timeout])
    const runtime = new MaguaRuntime(model,signal,4,limit > 0 ? limit - used : Infinity)
    p.state = 'running'
    p.pending = r.runId
    await this.save(p)
    let report: TeamReport | undefined
    let failure: unknown
    try { report = await collaborate(runtime,r,notes,route.model) }
    catch (error) { failure = error }
    if (runtime.requests) {
      try {
        await this.tasks.record({ bookId:'team', chapterId:owner, baseRevision:r.revision, stage:'review',
          status:stop.aborted?'aborted':timeout.aborted?'timeout':report?'ok':'failed', elapsedMs:Date.now()-started,
          outputChars:runtime.outputChars, model:route, instruction:'Magua · '+this.mode+' · '+runtime.requests+' · '+r.runId,
          route:resolveWritingRoute('review',this.mode), contextSections:notes.length, contextCitations:report?.lookups.length ?? 0 })
      } catch { deny('用量写入失败，模型可能已计费。请检查本区磁盘空间。') }
    }
    delete p.pending
    if (!report || signal.aborted) {
      p.state = stop.aborted?'stopped':'failed'
      await this.save(p)
      if (signal.aborted) deny(stop.aborted?'已停止，未采用部分答复。':'协作超时，原内容未改变。')
      if (failure instanceof NovelError) throw failure
      deny('协作未完成，请检查连接与模型的工具支持。')
    }
    p.state = 'idle'
    p.reports = [report,...p.reports].slice(0,3)
    p.events = [{runId:r.runId,content:r.content,memory:notes.map(n=>n.text)},...p.events].slice(0,3)
    await this.save(p)
    return view(p)
  }
}
