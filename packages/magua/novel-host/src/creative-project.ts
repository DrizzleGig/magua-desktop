/**
 * Creative project declarations: manifest shape, listed files and samples,
 * requested permissions, runner capability, and a digest that binds a
 * validation report to the exact declaration it checked. This module is pure
 * and never executes project content.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** Maximum number of listed project files plus samples. */
export const CREATIVE_PROJECT_MAX_FILES = 32
/** Maximum UTF-8 size of one project file or sample. */
export const CREATIVE_PROJECT_MAX_FILE_BYTES = 200_000
/** Maximum UTF-8 size of all project files plus samples. */
export const CREATIVE_PROJECT_MAX_TOTAL_BYTES = 1_000_000

/** Whether a capability is requested by the declaration. */
export type CreativeProjectPermission = 'enabled' | 'disabled'

/** Capabilities a creative project may request. */
export interface CreativeProjectPermissions {
  readonly execution: CreativeProjectPermission
  readonly network: CreativeProjectPermission
}

/** Declaration of one creative project. All paths are relative POSIX paths. */
export interface CreativeProjectManifest {
  readonly schemaVersion: 1
  readonly kind: 'skill' | 'restricted-template'
  readonly name: string
  readonly description: string
  readonly version: string
  readonly files: readonly string[]
  readonly samples: readonly string[]
  readonly permissions: CreativeProjectPermissions
}

/** A project declaration together with its file and sample contents. */
export interface CreativeProjectInput {
  readonly manifest: CreativeProjectManifest
  readonly files: Readonly<Record<string, string>>
  readonly samples: Readonly<Record<string, string>>
}

/** The capabilities the current host can actually offer. */
export interface CreativeProjectRunner {
  readonly available: boolean
  readonly verified: boolean
  readonly capabilities: readonly string[]
}

/** Stable, path-located reason a declaration failed validation. */
export type CreativeProjectIssueCode =
  | 'manifest-version'
  | 'manifest-kind'
  | 'manifest-name'
  | 'manifest-description'
  | 'manifest-version-invalid'
  | 'files-missing'
  | 'file-path'
  | 'file-missing'
  | 'file-unlisted'
  | 'file-empty'
  | 'file-too-large'
  | 'files-too-many'
  | 'total-too-large'
  | 'sample-missing'
  | 'sample-path'
  | 'sample-file-missing'
  | 'sample-too-large'
  | 'sample-unlisted'
  | 'runner-unavailable'
  | 'runner-unverified'
  | 'network-unsupported'

/** One validation failure. `path` names the manifest field or project path. */
export interface CreativeProjectIssue {
  readonly code: CreativeProjectIssueCode
  readonly message: string
  readonly path?: string
}

/** Result of validating one declaration; `digest` changes with files, samples, or permissions. */
export interface CreativeProjectReport {
  readonly ok: boolean
  readonly digest: string
  readonly issues: readonly CreativeProjectIssue[]
  readonly mode: 'validation-only' | 'blocked' | 'runnable'
}

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isSafeRelativePath(path: string): boolean {
  if (path === '' || path.length > 200 || path.includes('\\')) return false
  if (path.startsWith('/') || /^[A-Za-z]:/u.test(path)) return false
  return path.split('/').every(part => part !== '' && part !== '.' && part !== '..')
}

const NO_RUNNER: CreativeProjectRunner = { available: false, verified: false, capabilities: [] }

function canonicalProject(input: CreativeProjectInput): Record<string, unknown> {
  const sortRecord = (record: Readonly<Record<string, string>>): Record<string, string> => Object.fromEntries(
    Object.keys(record).sort().map(key => [key, record[key] ?? '']),
  )
  const manifest = input.manifest
  return {
    manifest: {
      schemaVersion: manifest.schemaVersion,
      kind: manifest.kind,
      name: manifest.name,
      description: manifest.description,
      version: manifest.version,
      files: [...manifest.files].sort(),
      samples: [...manifest.samples].sort(),
      permissions: {
        execution: manifest.permissions?.execution ?? '',
        network: manifest.permissions?.network ?? '',
      },
    },
    files: sortRecord(input.files),
    samples: sortRecord(input.samples),
  }
}

/**
 * Hash the exact declaration, file, sample, and permission contents.
 * Changing any of them (or a listed path) changes the digest.
 * @param input - complete project content.
 * @returns a `sha256:<hex>` digest.
 */
export function creativeProjectDigest(input: CreativeProjectInput): string {
  return `sha256:${createHash('sha256').update(JSON.stringify(canonicalProject(input))).digest('hex')}`
}

/**
 * Tell whether a previously produced report still describes this project input.
 * @param report - report returned by {@link validateCreativeProject}.
 * @param input - current project content.
 * @returns true only when the current digest equals the report's digest.
 */
export function isCreativeProjectReportCurrent(report: CreativeProjectReport, input: CreativeProjectInput): boolean {
  return report.digest === creativeProjectDigest(input)
}

/**
 * Validate a creative project declaration without executing anything.
 * Missing listed files, unlisted content, unsafe paths, oversized content,
 * missing samples, or a requested capability that the runner cannot offer are
 * reported as located issues. With no execution permission, a valid project is
 * `validation-only`; an execution request without a verified runner is blocked.
 * @param input - complete project content.
 * @param runner - current host runner capability; absent means no runner.
 * @returns validation report with a stable digest of the checked input.
 */
export function validateCreativeProject(
  input: CreativeProjectInput,
  runner: CreativeProjectRunner = NO_RUNNER,
): CreativeProjectReport {
  const issues: CreativeProjectIssue[] = []
  const add = (code: CreativeProjectIssueCode, message: string, path?: string): void => {
    issues.push({ code, message, ...(path === undefined ? {} : { path }) })
  }
  const manifest = input.manifest
  const files = isRecord(input.files) ? input.files : {}
  const samples = isRecord(input.samples) ? input.samples : {}
  const listedFiles: readonly unknown[] = Array.isArray(manifest.files) ? manifest.files : []
  const listedSamples: readonly unknown[] = Array.isArray(manifest.samples) ? manifest.samples : []

  if (manifest.schemaVersion !== 1) add('manifest-version', '清单 schemaVersion 必须为 1', 'schemaVersion')
  if (manifest.kind !== 'skill' && manifest.kind !== 'restricted-template') {
    add('manifest-kind', '清单 kind 必须是 skill 或 restricted-template', 'kind')
  }
  if (typeof manifest.name !== 'string' || manifest.name.length > 48 || !NAME.test(manifest.name)) {
    add('manifest-name', '工程名称必须是 1–48 个字符的 kebab-case', 'name')
  }
  if (typeof manifest.description !== 'string' || manifest.description.trim() === '' || manifest.description.length > 500) {
    add('manifest-description', '工程描述不能为空且不能超过 500 字符', 'description')
  }
  if (typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) {
    add('manifest-version-invalid', '工程版本必须是 semver', 'version')
  }

  if (listedFiles.length === 0) add('files-missing', '工程至少需要一个清单文件', 'files')
  if (listedFiles.length > CREATIVE_PROJECT_MAX_FILES) {
    add('files-too-many', `工程文件数不能超过 ${String(CREATIVE_PROJECT_MAX_FILES)}`, 'files')
  }
  const seenFiles = new Set<string>()
  for (const entry of listedFiles) {
    if (typeof entry !== 'string' || !isSafeRelativePath(entry)) {
      add('file-path', '文件路径必须是不含 .. 或绝对路径前缀的相对路径', typeof entry === 'string' ? entry : 'files')
      continue
    }
    if (seenFiles.has(entry)) add('file-path', '文件路径不能重复', entry)
    seenFiles.add(entry)
  }
  if (!seenFiles.has('SKILL.md')) add('files-missing', '工程清单必须包含 SKILL.md', 'SKILL.md')
  for (const path of seenFiles) {
    if (!Object.prototype.hasOwnProperty.call(files, path)) {
      add('file-missing', '清单列出的文件没有内容', path)
      continue
    }
    const content = files[path]
    if (typeof content !== 'string') { add('file-missing', '文件内容必须是字符串', path); continue }
    if (content.trim() === '') add('file-empty', '文件内容不能为空', path)
    if (Buffer.byteLength(content, 'utf8') > CREATIVE_PROJECT_MAX_FILE_BYTES) {
      add('file-too-large', `单个文件不能超过 ${String(CREATIVE_PROJECT_MAX_FILE_BYTES)} 字节`, path)
    }
  }
  for (const path of Object.keys(files)) {
    if (!seenFiles.has(path)) add('file-unlisted', '文件内容未在清单 files 中列出', path)
  }

  if (listedSamples.length === 0) add('sample-missing', '工程至少需要一个离线样例', 'samples')
  const seenSamples = new Set<string>()
  for (const entry of listedSamples) {
    if (typeof entry !== 'string' || !isSafeRelativePath(entry)) {
      add('sample-path', '样例路径必须是安全的相对路径', typeof entry === 'string' ? entry : 'samples')
      continue
    }
    if (seenSamples.has(entry)) add('sample-path', '样例路径不能重复', entry)
    seenSamples.add(entry)
    const sampleContent = Object.prototype.hasOwnProperty.call(samples, entry) ? samples[entry] : undefined
    if (!Object.prototype.hasOwnProperty.call(samples, entry)) {
      add('sample-file-missing', '清单列出的样例没有内容', entry)
    } else if (typeof sampleContent !== 'string' || sampleContent.trim() === '') {
      add('sample-file-missing', '样例内容不能为空', entry)
    } else if (Buffer.byteLength(sampleContent, 'utf8') > CREATIVE_PROJECT_MAX_FILE_BYTES) {
      add('sample-too-large', `单个样例不能超过 ${String(CREATIVE_PROJECT_MAX_FILE_BYTES)} 字节`, entry)
    }
  }
  for (const path of Object.keys(samples)) {
    if (!seenSamples.has(path)) add('sample-unlisted', '样例内容未在清单 samples 中列出', path)
  }
  if (seenFiles.size + seenSamples.size > CREATIVE_PROJECT_MAX_FILES) {
    add('files-too-many', `清单文件与样例总数不能超过 ${String(CREATIVE_PROJECT_MAX_FILES)}`, 'files')
  }
  let totalBytes = 0
  for (const content of Object.values(files)) if (typeof content === 'string') totalBytes += Buffer.byteLength(content, 'utf8')
  for (const content of Object.values(samples)) if (typeof content === 'string') totalBytes += Buffer.byteLength(content, 'utf8')
  if (totalBytes > CREATIVE_PROJECT_MAX_TOTAL_BYTES) {
    add('total-too-large', `工程总内容不能超过 ${String(CREATIVE_PROJECT_MAX_TOTAL_BYTES)} 字节`)
  }

  const execution = manifest.permissions?.execution
  const network = manifest.permissions?.network
  if (execution !== 'disabled' && execution !== 'enabled') {
    add('manifest-kind', 'permissions.execution 必须是 enabled 或 disabled', 'permissions.execution')
  }
  if (network !== 'disabled' && network !== 'enabled') {
    add('manifest-kind', 'permissions.network 必须是 enabled 或 disabled', 'permissions.network')
  }
  if (execution === 'enabled') {
    if (!runner.available) {
      add('runner-unavailable', '当前没有可用运行器，只能做声明校验', 'permissions.execution')
    } else if (!runner.verified || !runner.capabilities.includes('execute')) {
      add('runner-unverified', '当前运行器未通过校验或没有 execute 能力', 'permissions.execution')
    }
  }
  if (network === 'enabled') add('network-unsupported', '创造工程的网络权限保持禁用', 'permissions.network')

  const executionReady = execution === 'enabled' && runner.available && runner.verified
    && runner.capabilities.includes('execute') && network === 'disabled'
  return {
    ok: issues.length === 0,
    digest: creativeProjectDigest(input),
    issues,
    mode: issues.length > 0 ? 'blocked' : executionReady ? 'runnable' : 'validation-only',
  }
}

/** Summary returned when listing stored creative projects. */
export interface CreativeProjectSummary {
  readonly name: string
  readonly kind: CreativeProjectManifest['kind']
  readonly version: string
  readonly description: string
  readonly updatedAt: string
  readonly digest: string
  readonly ok: boolean
  readonly issueCount: number
}

/** Thrown when a project is saved with blocking declaration issues. */
export class CreativeProjectValidationError extends Error {
  readonly report: CreativeProjectReport

  /** @param report - validation report with located issues. */
  constructor(report: CreativeProjectReport) {
    super(`创造工程校验失败（${String(report.issues.length)} 项）`)
    this.name = 'CreativeProjectValidationError'
    this.report = report
  }
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every(item => typeof item === 'string')
}

interface StoredCreativeProject {
  readonly schemaVersion: 1
  readonly manifest: CreativeProjectManifest
  readonly files: Record<string, string>
  readonly samples: Record<string, string>
  readonly digest: string
  readonly updatedAt: string
}

function isCreativeProjectManifest(value: unknown): value is CreativeProjectManifest {
  if (!isRecord(value) || value.schemaVersion !== 1) return false
  if (value.kind !== 'skill' && value.kind !== 'restricted-template') return false
  if (typeof value.name !== 'string' || typeof value.description !== 'string' || typeof value.version !== 'string') return false
  if (!Array.isArray(value.files) || !value.files.every(item => typeof item === 'string')) return false
  if (!Array.isArray(value.samples) || !value.samples.every(item => typeof item === 'string')) return false
  if (!isRecord(value.permissions)) return false
  return (value.permissions.execution === 'enabled' || value.permissions.execution === 'disabled')
    && (value.permissions.network === 'enabled' || value.permissions.network === 'disabled')
}

function parseStoredProject(value: unknown): StoredCreativeProject | null {
  if (!isRecord(value) || value.schemaVersion !== 1 || !isCreativeProjectManifest(value.manifest)) return null
  if (!isStringRecord(value.files) || !isStringRecord(value.samples)) return null
  if (typeof value.digest !== 'string' || typeof value.updatedAt !== 'string') return null
  const input = {
    manifest: value.manifest,
    files: value.files,
    samples: value.samples,
  } satisfies CreativeProjectInput
  return {
    schemaVersion: 1,
    manifest: input.manifest,
    files: { ...input.files },
    samples: { ...input.samples },
    digest: value.digest,
    updatedAt: value.updatedAt,
  }
}

/**
 * File-backed store for validated creative projects. Each project is one JSON
 * document named by its manifest name. Saving rejects invalid declarations and
 * writes atomically; reading never executes project content.
 */
export class CreativeProjectStore {
  readonly root: string

  /**
   * @param root - project root; defaults to `$DSH_HOME/magua/creative-projects`.
   */
  constructor(root = join(resolveDshHome(), 'magua', 'creative-projects')) {
    this.root = root
  }

  private file(name: string): string {
    return join(this.root, `${name}.json`)
  }

  private async readStored(name: string): Promise<StoredCreativeProject> {
    if (!NAME.test(name)) throw new Error('创造工程名称无效')
    let raw: string
    try {
      raw = await readFile(this.file(name), 'utf8')
    } catch (error: unknown) {
      if (isRecord(error) && error.code === 'ENOENT') throw new Error('创造工程不存在')
      throw error
    }
    const parsed: unknown = JSON.parse(raw)
    const stored = parseStoredProject(parsed)
    if (stored === null || stored.manifest.name !== name) throw new Error('创造工程文件损坏')
    return stored
  }

  /**
   * Validate and save one project atomically. Invalid declarations are rejected
   * with a CreativeProjectValidationError carrying the located report.
   * @param input - complete project content.
   * @param runner - current runner capability; defaults to no runner.
   * @returns the validation report of the saved declaration.
   */
  async save(input: CreativeProjectInput, runner: CreativeProjectRunner = NO_RUNNER): Promise<CreativeProjectReport> {
    const report = validateCreativeProject(input, runner)
    if (!report.ok) throw new CreativeProjectValidationError(report)
    const manifest = input.manifest
    await mkdir(this.root, { recursive: true })
    const stored: StoredCreativeProject = {
      schemaVersion: 1,
      manifest,
      files: { ...input.files },
      samples: { ...input.samples },
      digest: report.digest,
      updatedAt: new Date().toISOString(),
    }
    const temporary = `${this.file(manifest.name)}.tmp-${process.pid}-${String(Date.now())}`
    await writeFile(temporary, `${JSON.stringify(stored, undefined, 2)}\n`, 'utf8')
    try {
      await rename(temporary, this.file(manifest.name))
    } catch (error: unknown) {
      await rm(temporary, { force: true }).catch(() => undefined)
      throw error
    }
    return report
  }

  /**
   * Read one stored project. A stored project whose content no longer validates
   * (or whose saved digest differs from its content) is rejected.
   * @param name - manifest name.
   * @returns the stored declaration and content.
   */
  async read(name: string): Promise<CreativeProjectInput> {
    const stored = await this.readStored(name)
    const input: CreativeProjectInput = { manifest: stored.manifest, files: stored.files, samples: stored.samples }
    const report = validateCreativeProject(input)
    if (!report.ok) throw new CreativeProjectValidationError(report)
    if (report.digest !== stored.digest) throw new Error('创造工程内容与保存摘要不一致')
    return input
  }

  /**
   * List stored projects with a fresh validation summary.
   * @returns summaries ordered by manifest name.
   */
  async list(): Promise<CreativeProjectSummary[]> {
    let names: string[]
    try {
      names = await readdir(this.root)
    } catch (error: unknown) {
      if (isRecord(error) && error.code === 'ENOENT') return []
      throw error
    }
    const summaries: CreativeProjectSummary[] = []
    for (const file of names.filter(item => item.endsWith('.json')).sort()) {
      const name = file.slice(0, -'.json'.length)
      try {
        const stored = await this.readStored(name)
        const report = validateCreativeProject({ manifest: stored.manifest, files: stored.files, samples: stored.samples })
        const digestMatches = report.digest === stored.digest
        summaries.push({
          name: stored.manifest.name,
          kind: stored.manifest.kind,
          version: stored.manifest.version,
          description: stored.manifest.description,
          updatedAt: stored.updatedAt,
          digest: report.digest,
          ok: report.ok && digestMatches,
          issueCount: report.issues.length + (digestMatches ? 0 : 1),
        })
      } catch {
        // Unreadable project files stay on disk but are omitted from the list.
        continue
      }
    }
    return summaries
  }

  /**
   * Remove one stored project file.
   * @param name - manifest name.
   * @returns whether a project file existed.
   */
  async remove(name: string): Promise<boolean> {
    if (!NAME.test(name)) throw new Error('创造工程名称无效')
    try {
      const info = await stat(this.file(name))
      if (!info.isFile()) return false
      await rm(this.file(name), { force: true })
      return true
    } catch (error: unknown) {
      if (isRecord(error) && error.code === 'ENOENT') return false
      throw error
    }
  }
}
