/** Persisted daily output-character budget for writing generation. */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

const DEFAULT_LIMIT = 120_000
const MAX_LIMIT = 1_000_000

interface BudgetFile {
  readonly version: 1
  readonly dailyOutputChars: number
}

/** Budget value plus current-day usage. */
export interface WritingBudgetStatus {
  readonly limit: number
  readonly used: number
  readonly remaining: number
}

/**
 * Decide whether today's usage has exhausted the configured budget.
 * @param limit - daily output-character limit; zero means unlimited.
 * @param used - output characters already recorded today.
 * @returns an actionable message, or undefined when generation may proceed.
 */
export function writingBudgetStop(limit: number, used: number): string | undefined {
  if (limit <= 0 || used < limit) return undefined
  return `今日写作生成预算已用完（${String(used)}/${String(limit)} 字符）`
}

/** Validation and persistence for the daily writing budget. */
export class WritingBudgetStore {  readonly file: string
  private loaded = false
  private limit = DEFAULT_LIMIT

  /**
   * @param file - budget file; defaults to `$DSH_HOME/magua/writing-budget.json`.
   */
  constructor(file = join(resolveDshHome(), 'magua', 'writing-budget.json')) {
    this.file = file
  }

  private async ensure(): Promise<void> {
    if (this.loaded) return
    try {
      const value = JSON.parse(await readFile(this.file, 'utf8')) as Partial<BudgetFile>
      if (value.version !== 1 || typeof value.dailyOutputChars !== 'number') throw new Error('预算文件错误')
      if (!Number.isInteger(value.dailyOutputChars) || value.dailyOutputChars < 0 || value.dailyOutputChars > MAX_LIMIT) {
        throw new Error('预算值越界')
      }
      this.limit = value.dailyOutputChars
    } catch {
      // Missing or invalid budget uses the documented default; generation still works.
    }
    this.loaded = true
  }

  /** @returns configured daily limit; zero means unlimited. */
  async get(): Promise<number> {
    await this.ensure()
    return this.limit
  }

  /**
   * Persist a daily limit.
   * @param limit - output characters; 0 disables the limit.
   * @returns stored limit.
   */
  async set(limit: number): Promise<number> {
    await this.ensure()
    if (!Number.isInteger(limit) || limit < 0 || limit > MAX_LIMIT) {
      throw new Error(`预算必须是 0–${String(MAX_LIMIT)} 的整数`)
    }
    this.limit = limit
    const data: BudgetFile = { version: 1, dailyOutputChars: limit }
    await mkdir(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    await rename(temp, this.file)
    return limit
  }

  /**
   * Combine the limit with characters already produced today.
   * @param used - output characters recorded for the current day.
   * @returns limit, used, and non-negative remaining characters.
   */
  status(used: number): WritingBudgetStatus {
    const normalized = Math.max(0, used)
    return {
      limit: this.limit,
      used: normalized,
      remaining: this.limit === 0 ? 0 : Math.max(0, this.limit - normalized),
    }
  }
}
