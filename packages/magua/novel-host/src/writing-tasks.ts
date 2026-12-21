/**
 * Durable trace of writing-generation tasks, including the route and failure
 * class used for each attempt. This records observations only; it never stores
 * prose or changes a chapter.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'
import type { WritingRoutePolicy, WritingStage } from '@magua/novel-core'

/** Outcome of one recorded generation attempt. */
export type WritingTaskStatus = 'ok' | 'timeout' | 'aborted' | 'empty' | 'failed' | 'budget'

/** Model route observed when a task caller knows the selected model. */
export interface WritingTaskModel {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** One generation task observation. */
export interface WritingTaskRecord {
  readonly id: string
  readonly bookId: string
  readonly chapterId: string
  readonly baseRevision: number
  readonly stage: WritingStage
  readonly status: WritingTaskStatus
  readonly elapsedMs: number
  readonly outputChars: number
  readonly route: WritingRoutePolicy
  readonly instruction: string
  readonly contextSections?: number
  readonly contextCitations?: number
  readonly contextGaps?: readonly string[]
  readonly contextTextTruncated?: boolean
  readonly model?: WritingTaskModel
  readonly error?: string
  readonly createdAt: string
}

/** Input used to append one task record. */
export type WritingTaskInput = Omit<WritingTaskRecord, 'id' | 'createdAt'>

interface TaskFile {
  readonly version: 1
  readonly tasks: readonly WritingTaskRecord[]
}

const MAX_TASKS = 200

/** Bounded, atomic task trace under `$DSH_HOME/magua`. */
export class WritingTaskStore {
  readonly file: string
  private loaded = false
  private tasks: WritingTaskRecord[] = []
  private queue: Promise<unknown> = Promise.resolve()

  /**
   * @param file - trace file; defaults to `$DSH_HOME/magua/writing-tasks.json`.
   */
  constructor(file = join(resolveDshHome(), 'magua', 'writing-tasks.json')) {
    this.file = file
  }

  private async ensure(): Promise<void> {
    if (this.loaded) return
    try {
      const value: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      const root = value as Partial<TaskFile>
      if (root.version !== 1 || !Array.isArray(root.tasks)) throw new Error('任务记录版本错误')
      this.tasks = root.tasks.filter((task): task is WritingTaskRecord =>
        typeof task === 'object' && task !== null
        && typeof task.id === 'string' && typeof task.stage === 'string'
        && typeof task.status === 'string' && typeof task.createdAt === 'string')
      this.loaded = true
      return
    } catch {
      // A missing or unusable trace starts empty; generation is not blocked by trace corruption.
    }
    this.tasks = []
    this.loaded = true
  }

  private async serialize(): Promise<void> {
    const data: TaskFile = { version: 1, tasks: this.tasks.slice(0, MAX_TASKS) }
    await mkdir(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    await rename(temp, this.file)
  }

  /**
   * Append one observation, trimming the oldest record past the cap.
   * @param input - task fields without id and timestamp.
   * @returns stored record.
   */
  async record(input: WritingTaskInput): Promise<WritingTaskRecord> {
    const next = this.queue.then(async () => {
      await this.ensure()
      const record: WritingTaskRecord = {
        ...input,
        id: `task-${randomUUID()}`,
        instruction: input.instruction.slice(0, 200),
        createdAt: new Date().toISOString(),
      }
      this.tasks.unshift(record)
      if (this.tasks.length > MAX_TASKS) this.tasks.length = MAX_TASKS
      await this.serialize()
      return record
    })
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /**
   * List newest tasks first.
   * @param filter - optional book/chapter narrowing and limit.
   * @returns matching task records.
   */
  async list(filter: { bookId?: string; chapterId?: string; limit?: number } = {}): Promise<WritingTaskRecord[]> {
    await this.ensure()
    const limit = Math.min(Math.max(filter.limit ?? 20, 1), 100)
    return this.tasks
      .filter(task => filter.bookId === undefined || task.bookId === filter.bookId)
      .filter(task => filter.chapterId === undefined || task.chapterId === filter.chapterId)
      .slice(0, limit)
  }

  /**
   * Sum output characters recorded for one UTC day.
   * @param now - day to inspect; defaults to the current time.
   * @returns total successful output characters for that day.
   */
  async dailyOutputChars(now = new Date()): Promise<number> {
    await this.ensure()
    const day = now.toISOString().slice(0, 10)
    return this.tasks
      .filter(task => task.createdAt.slice(0, 10) === day)
      .reduce((total, task) => total + task.outputChars, 0)
  }
}
