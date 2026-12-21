/**
 * Local skill-catalog issue reports. Reports stay on this machine until an
 * author exports them; there is no server submission or moderation queue.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Report lifecycle. */
export type SkillReportStatus = 'open' | 'resolved'

/** One local catalog issue report. */
export interface SkillReport {
  readonly id: string
  readonly name: string
  readonly version?: string
  readonly reason: string
  readonly sourceHost?: string
  readonly status: SkillReportStatus
  readonly createdAt: string
  readonly resolvedAt?: string
}

/** Input for one report. */
export interface SkillReportInput {
  readonly name: string
  readonly version?: string
  readonly reason: string
  readonly sourceHost?: string
}

interface ReportFile {
  readonly version: 1
  readonly reports: readonly SkillReport[]
}

const MAX_REPORTS = 100
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

/** Bounded local report store with atomic writes. */
export class SkillReportStore {
  readonly file: string
  private loaded = false
  private reports: SkillReport[] = []
  private queue: Promise<unknown> = Promise.resolve()

  /**
   * @param file - report file; defaults to `$DSH_HOME/magua/skill-reports.json`.
   */
  constructor(file = join(resolveDshHome(), 'magua', 'skill-reports.json')) {
    this.file = file
  }

  private async ensure(): Promise<void> {
    if (this.loaded) return
    try {
      const value: unknown = JSON.parse(await readFile(this.file, 'utf8'))
      const root = value as Partial<ReportFile>
      if (root.version !== 1) throw new Error('问题记录版本错误')
      const rawReports = (value as { reports?: unknown }).reports
      if (!Array.isArray(rawReports)) throw new Error('问题记录条目错误')
      this.reports = rawReports.flatMap((report): SkillReport[] => {
        if (typeof report !== 'object' || report === null) return []
        const item = report as Record<string, unknown>
        if (typeof item.id !== 'string' || typeof item.name !== 'string') return []
        if (typeof item.reason !== 'string' || typeof item.createdAt !== 'string') return []
        if (item.status !== 'open' && item.status !== 'resolved') return []
        return [{
          id: item.id,
          name: item.name,
          ...(typeof item.version === 'string' ? { version: item.version } : {}),
          reason: item.reason,
          ...(typeof item.sourceHost === 'string' ? { sourceHost: item.sourceHost } : {}),
          status: item.status,
          createdAt: item.createdAt,
          ...(typeof item.resolvedAt === 'string' ? { resolvedAt: item.resolvedAt } : {}),
        }]
      })
      this.loaded = true
      return
    } catch {
      // An unreadable report file starts empty; reporting itself still works.
    }
    this.reports = []
    this.loaded = true
  }

  private async serialize(): Promise<void> {
    const data: ReportFile = { version: 1, reports: this.reports.slice(0, MAX_REPORTS) }
    await mkdir(dirname(this.file), { recursive: true })
    const temp = `${this.file}.tmp`
    await writeFile(temp, `${JSON.stringify(data, null, 2)}\n`, 'utf8')
    await rename(temp, this.file)
  }

  /**
   * Record one catalog issue.
   * @param input - skill name/version, reason, and optional catalog host.
   * @returns stored report.
   */
  async report(input: SkillReportInput): Promise<SkillReport> {
    const name = input.name.trim()
    const reason = input.reason.trim()
    const version = input.version?.trim() ?? ''
    if (!NAME.test(name)) throw new Error('Skill 名称必须是 kebab-case')
    if (reason === '' || reason.length > 500) throw new Error('问题说明需为 1–500 字')
    if (version !== '' && !VERSION.test(version)) throw new Error('Skill 版本必须是 semver')
    const sourceHost = input.sourceHost?.trim() ?? ''
    return this.mutate(() => {
      const report: SkillReport = {
        id: `report-${randomUUID()}`,
        name,
        ...(version === '' ? {} : { version }),
        reason,
        ...(sourceHost === '' ? {} : { sourceHost }),
        status: 'open',
        createdAt: new Date().toISOString(),
      }
      this.reports.unshift(report)
      if (this.reports.length > MAX_REPORTS) this.reports.length = MAX_REPORTS
      return { ...report }
    })
  }

  private async mutate<T>(operation: () => T): Promise<T> {
    const next = this.queue.then(async () => {
      await this.ensure()
      const result = operation()
      await this.serialize()
      return result
    })
    this.queue = next.then(() => undefined, () => undefined)
    return next
  }

  /** @returns newest-first reports, optionally filtered by status. */
  async list(filter: { status?: SkillReportStatus; limit?: number } = {}): Promise<SkillReport[]> {
    await this.ensure()
    const limit = Math.min(Math.max(filter.limit ?? 20, 1), 100)
    return this.reports
      .filter(report => filter.status === undefined || report.status === filter.status)
      .slice(0, limit)
      .map(report => ({ ...report }))
  }

  /**
   * Mark one report resolved.
   * @param id - report id.
   * @returns updated report.
   */
  async resolve(id: string): Promise<SkillReport> {
    return this.mutate(() => {
      const index = this.reports.findIndex(item => item.id === id)
      if (index < 0) throw new Error('问题记录不存在')
      const report = this.reports[index]
      if (report === undefined) throw new Error('问题记录不存在')
      if (report.status !== 'resolved') {
        const resolved: SkillReport = {
          ...report,
          status: 'resolved',
          resolvedAt: new Date().toISOString(),
        }
        this.reports[index] = resolved
        return { ...resolved }
      }
      return { ...report }
    })
  }
}
