/**
 * Local user-skill store under `$DSH_HOME/skills`.
 *
 * DSH's filesystem skill provider discovers `$DSH_HOME/skills`; this store
 * installs and retires directories there without writing arbitrary host paths.
 * Every mutation is a same-filesystem rename: a successful response means the
 * catalog now contains the new state, and a failed install restores the prior
 * directory.
 */
import { createHash } from 'node:crypto'
import { cp, lstat, mkdir, readdir, readFile, rename, rm, stat } from 'node:fs/promises'
import { join, relative, resolve, sep } from 'node:path'
import { parse as parseYaml } from 'yaml'
import { resolveDshHome } from '@deepseek-ai/dsh-home-paths'

/** One managed skill directory. */
export interface LocalSkillSummary {
  readonly name: string
  readonly description: string
  readonly enabled: boolean
  readonly path: string
  readonly updatedAt: string
  readonly version?: string
  readonly error?: string
}

/** A reversible local skill removal. */
export interface LocalSkillTrashEntry {
  readonly id: string
  readonly name: string
  readonly removedAt: string
}

/** One previous skill version saved when an install replaced a same-named skill. */
export interface LocalSkillBackupEntry {
  /** Backup id accepted by {@link LocalSkillStore.rollback}. */
  readonly id: string
  /** Name of the replaced skill. */
  readonly name: string
  /** Whether the replaced version was enabled before it was backed up. */
  readonly previousEnabled: boolean
  /** Filesystem modification time of the backup directory. */
  readonly createdAt: string
}

/** Result of installing or restoring a skill. */
export interface LocalSkillChange {
  readonly skill: LocalSkillSummary
  readonly backupId?: string
}

const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const MAX_FILES = 200
const MAX_BYTES = 8 * 1024 * 1024

/** Parsed SKILL.md metadata for one source directory. */
export interface LocalSkillManifest {
  readonly name: string
  readonly description: string
  readonly version?: string
  /** Safe files inside the inspected source (inspect results only). */
  readonly files?: readonly LocalSkillFileInfo[]
  /** Sum of the inspected files' byte sizes (inspect results only). */
  readonly totalBytes?: number
}

/** One file inside an inspected local Skill source. */
export interface LocalSkillFileInfo {
  readonly path: string
  readonly bytes: number
  readonly sha256?: string
}

interface ParsedSkill extends LocalSkillManifest {}

function isInside(parent: string, child: string): boolean {
  const rel = relative(parent, child)
  return rel !== '' && !rel.startsWith('..') && !rel.startsWith(sep)
}

function timestamp(): string {
  return new Date().toISOString().replace(/[:.]/gu, '-')
}

function parseBackupId(id: string): { name: string; previousEnabled: boolean } | null {
  const separator = id.indexOf('~')
  if (separator <= 0) return null
  const rest = id.slice(separator + 1)
  const stateSeparator = rest.lastIndexOf('~')
  let previousEnabled = true
  let name = rest
  if (stateSeparator > 0) {
    const state = rest.slice(stateSeparator + 1)
    if (state === 'enabled' || state === 'disabled') {
      previousEnabled = state === 'enabled'
      name = rest.slice(0, stateSeparator)
    }
  }
  return NAME_PATTERN.test(name) ? { name, previousEnabled } : null
}

async function assertSafeSource(source: string): Promise<LocalSkillFileInfo[]> {
  const root = await lstat(source)
  if (!root.isDirectory()) throw new Error('Skill 源必须是包含 SKILL.md 的目录')
  let files = 0
  let bytes = 0
  const details: LocalSkillFileInfo[] = []
  const walk = async (directory: string): Promise<void> => {
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      files += 1
      if (files > MAX_FILES) throw new Error(`Skill 文件数超过 ${String(MAX_FILES)}`)
      const path = join(directory, entry.name)
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new Error('Skill 不能包含符号链接')
      if (info.isDirectory()) {
        await walk(path)
        continue
      }
      if (!info.isFile()) throw new Error('Skill 只能包含普通文件和目录')
      bytes += info.size
      if (bytes > MAX_BYTES) throw new Error(`Skill 体积超过 ${String(MAX_BYTES)} 字节`)
      details.push({
        path: relative(source, path).replaceAll('\\', '/'),
        bytes: info.size,
        sha256: createHash('sha256').update(await readFile(path)).digest('hex'),
      })
    }
  }
  await walk(source)
  return details
}

async function parseSkill(source: string): Promise<ParsedSkill> {
  const files = await assertSafeSource(source)
  const file = join(source, 'SKILL.md')
  const content = await readFile(file, 'utf8')
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/u.exec(content)
  if (match === null) throw new Error('SKILL.md 缺少 YAML frontmatter')
  const frontmatter: unknown = parseYaml(match[1] ?? '')
  if (typeof frontmatter !== 'object' || frontmatter === null) throw new Error('frontmatter 必须是对象')
  const record = frontmatter as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name.trim() : ''
  const description = typeof record.description === 'string' ? record.description.trim() : ''
  if (!NAME_PATTERN.test(name)) throw new Error('Skill 名称必须是 kebab-case')
  if (description === '') throw new Error('Skill 描述不能为空')
  if (description.length > 500) throw new Error('Skill 描述不能超过 500 字')
  const version = typeof record.version === 'string' ? record.version.trim() : undefined
  if (version !== undefined && !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) {
    throw new Error('Skill 版本必须是 semver')
  }
  return {
    name,
    description,
    ...(version === undefined ? {} : { version }),
    files: files.sort((left, right) => left.path < right.path ? -1 : left.path > right.path ? 1 : 0),
    totalBytes: files.reduce((total, file) => total + file.bytes, 0),
  }
}

/** Filesystem store for author-installed user skills. */
export class LocalSkillStore {
  readonly root: string
  private readonly disabled: string
  private readonly backups: string
  private readonly trash: string
  private readonly staging: string

  /**
   * @param root - skill root; defaults to `$DSH_HOME/skills`.
   */
  constructor(root = join(resolveDshHome(), 'skills')) {
    this.root = resolve(root)
    this.disabled = join(this.root, '.disabled')
    this.backups = join(this.root, '.backup')
    this.trash = join(this.root, '.trash')
    this.staging = join(this.root, '.staging')
  }

  private async ensure(): Promise<void> {
    for (const directory of [this.root, this.disabled, this.backups, this.trash, this.staging]) {
      await mkdir(directory, { recursive: true })
    }
  }

  private async pathExists(path: string): Promise<boolean> {
    try {
      await lstat(path)
      return true
    } catch {
      return false
    }
  }

  /** Move one skill directory into the trash with an id `listTrash()` can parse. */
  private async moveToTrash(source: string, name: string): Promise<string> {
    const stamp = timestamp()
    let id = `${stamp}~${name}`
    let suffix = 0
    while (await this.pathExists(join(this.trash, id))) {
      suffix += 1
      id = `${stamp}-${String(suffix)}~${name}`
    }
    await rename(source, join(this.trash, id))
    return id
  }

  private async summarize(directory: string, enabled: boolean): Promise<LocalSkillSummary> {
    const name = directory.split(/[\\/]/u).pop() ?? ''
    try {
      const parsed = await parseSkill(directory)
      const info = await stat(directory)
      return {
        name: parsed.name,
        description: parsed.description,
        enabled,
        path: directory,
        updatedAt: info.mtime.toISOString(),
        ...(parsed.version === undefined ? {} : { version: parsed.version }),
      }
    } catch (error: unknown) {
      return {
        name,
        description: '',
        enabled,
        path: directory,
        updatedAt: new Date(0).toISOString(),
        error: error instanceof Error ? error.message : String(error),
      }
    }
  }

  /** List enabled and disabled managed skills. */
  async list(): Promise<LocalSkillSummary[]> {
    await this.ensure()
    const result: LocalSkillSummary[] = []
    for (const entry of await readdir(this.root, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      result.push(await this.summarize(join(this.root, entry.name), true))
    }
    for (const entry of await readdir(this.disabled, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      result.push(await this.summarize(join(this.disabled, entry.name), false))
    }
    return result.sort((left, right) => left.name.localeCompare(right.name))
  }

  /** Parse a source directory without changing the store. */
  async inspect(source: string): Promise<LocalSkillManifest> {
    return parseSkill(resolve(source))
  }

  /**
   * Install one skill directory, replacing an existing same-named skill.
   * @param source - directory containing a valid SKILL.md.
   * @returns installed summary and the backup directory id, when replaced.
   */
  async install(source: string): Promise<LocalSkillChange> {
    await this.ensure()
    const parsed = await parseSkill(resolve(source))
    const destination = join(this.root, parsed.name)
    const disabledDestination = join(this.disabled, parsed.name)
    const staging = join(this.staging, `${timestamp()}~${parsed.name}`)
    await cp(resolve(source), staging, { recursive: true, errorOnExist: true, force: false })
    let backupId: string | undefined
    let previousEnabled: boolean | undefined
    try {
      for (const [current, enabled] of [[destination, true], [disabledDestination, false]] as const) {
        if (!(await this.pathExists(current))) continue
        // The suffix records which directory the replaced version came from,
        // so a rollback restores both the old files and the old enabled state.
        let backupName = `${timestamp()}~${parsed.name}~${enabled ? 'enabled' : 'disabled'}`
        let suffix = 0
        while (await this.pathExists(join(this.backups, backupName))) {
          suffix += 1
          backupName = `${timestamp()}-${String(suffix)}~${parsed.name}~${enabled ? 'enabled' : 'disabled'}`
        }
        await rename(current, join(this.backups, backupName))
        backupId = backupName
        previousEnabled = enabled
        break
      }
      await rename(staging, destination)
    } catch (error: unknown) {
      await rm(staging, { recursive: true, force: true })
      if (backupId !== undefined) {
        const previous = join(this.backups, backupId)
        const target = previousEnabled === false ? disabledDestination : destination
        await rm(destination, { recursive: true, force: true })
        await rm(disabledDestination, { recursive: true, force: true })
        await rename(previous, target).catch(() => undefined)
      }
      throw error
    }
    return {
      skill: await this.summarize(destination, true),
      ...(backupId === undefined ? {} : { backupId }),
    }
  }

  /**
   * Enable or disable one skill by moving it out of or into the discovery root.
   * @param name - installed skill name.
   * @param enabled - target state.
   * @returns updated summary.
   */
  async setEnabled(name: string, enabled: boolean): Promise<LocalSkillSummary> {
    await this.ensure()
    if (!NAME_PATTERN.test(name)) throw new Error('Skill 名称必须是 kebab-case')
    const active = join(this.root, name)
    const disabled = join(this.disabled, name)
    if (enabled) {
      await rename(disabled, active)
      return this.summarize(active, true)
    }
    await rename(active, disabled)
    return this.summarize(disabled, false)
  }

  /**
   * Move one installed skill into the reversible trash.
   * @param name - installed skill name.
   * @returns trash entry id.
   */
  async remove(name: string): Promise<LocalSkillTrashEntry> {
    await this.ensure()
    if (!NAME_PATTERN.test(name)) throw new Error('Skill 名称必须是 kebab-case')
    const active = join(this.root, name)
    const disabled = join(this.disabled, name)
    const source = await lstat(active).then(() => active, () => disabled)
    const id = await this.moveToTrash(source, name)
    return { id, name, removedAt: new Date().toISOString() }
  }

  /** List reversible removals, newest first. */
  async listTrash(): Promise<LocalSkillTrashEntry[]> {
    await this.ensure()
    const entries: LocalSkillTrashEntry[] = []
    for (const entry of await readdir(this.trash, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const separator = entry.name.indexOf('~')
      if (separator <= 0) continue
      entries.push({
        id: entry.name,
        name: entry.name.slice(separator + 1),
        removedAt: entry.name.slice(0, separator),
      })
    }
    return entries.sort((left, right) => right.id.localeCompare(left.id))
  }

  /**
   * List previous skill versions left by installs, newest first.
   * Backup ids survive a store restart and can be passed to {@link rollback}.
   * @returns backup entries with the original enabled state.
   */
  async listBackups(): Promise<LocalSkillBackupEntry[]> {
    await this.ensure()
    const entries: LocalSkillBackupEntry[] = []
    for (const entry of await readdir(this.backups, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const parsed = parseBackupId(entry.name)
      if (parsed === null) continue
      const info = await stat(join(this.backups, entry.name))
      entries.push({
        id: entry.name,
        name: parsed.name,
        previousEnabled: parsed.previousEnabled,
        createdAt: info.mtime.toISOString(),
      })
    }
    return entries.sort((left, right) => right.id.localeCompare(left.id))
  }

  /**
   * Restore one trashed skill.
   * @param id - id returned by {@link remove} or {@link listTrash}.
   * @returns restored summary.
   */
  async restore(id: string): Promise<LocalSkillSummary> {
    await this.ensure()
    if (id.includes('/') || id.includes('\\') || id.includes('..')) throw new Error('无效的回收站 id')
    const source = join(this.trash, id)
    const name = id.slice(id.indexOf('~') + 1)
    if (!NAME_PATTERN.test(name)) throw new Error('无效的回收站条目')
    const destination = join(this.root, name)
    await rename(source, destination)
    return this.summarize(destination, true)
  }

  /**
   * Restore the previous version saved by an install.
   * @param id - backup id returned by {@link install}.
   * @returns restored summary.
   */
  async rollback(id: string): Promise<LocalSkillSummary> {
    await this.ensure()
    if (id.includes('/') || id.includes('\\') || id.includes('..')) throw new Error('无效的备份 id')
    const parsed = parseBackupId(id)
    if (parsed === null) throw new Error('无效的备份条目')
    const { name, previousEnabled } = parsed
    const backup = join(this.backups, id)
    if (!(await this.pathExists(backup))) throw new Error('备份不存在')
    const active = join(this.root, name)
    const disabled = join(this.disabled, name)
    // Account for both current copies so a rollback never leaves the same name
    // enabled and disabled at once, and so the displaced version stays visible.
    for (const current of [active, disabled]) {
      if (await this.pathExists(current)) await this.moveToTrash(current, name)
    }
    const destination = previousEnabled ? active : disabled
    await rename(backup, destination)
    return this.summarize(destination, previousEnabled)
  }

  /** Whether a path belongs to this store root. */
  owns(path: string): boolean {
    return isInside(this.root, resolve(path))
  }

  /** Whether a skill name is valid for this store. */
  validName(name: string): boolean {
    return NAME_PATTERN.test(name)
  }
}
