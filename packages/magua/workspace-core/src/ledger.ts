/** Durable migration ledger: one latest record per migration key. */
import { lstat, mkdir, readFile, realpath, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { WorkspaceError } from './errors.ts'
import { migrationKey, parseMigrationEntry } from './migration.ts'
import { rootContains } from './roots.ts'
import type { MigrationEntry } from './types.ts'

/** A persisted migration attempt with its stable key and update time. */
export interface MigrationLedgerEntry extends MigrationEntry {
  /** Stable key derived from the migration identity. */
  readonly key: string
  /** ISO timestamp of the latest status update. */
  readonly updatedAt: string
}

interface LedgerFile {
  readonly schemaVersion: 1
  readonly entries: readonly MigrationLedgerEntry[]
}

const ledgerQueues = new Map<string, Promise<void>>()

function ledgerQueueKey(path: string): string {
  const resolved = resolve(path)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

/**
 * Serialize commits to one ledger file across every in-process instance.
 * The tail is removed once its queue drains, so the map retains no idle paths.
 */
async function withLedgerQueue<T>(path: string, task: () => Promise<T>): Promise<T> {
  const key = ledgerQueueKey(path)
  const previous = ledgerQueues.get(key) ?? Promise.resolve()
  const run = previous.then(task, task)
  const tail = run.then(() => undefined, () => undefined)
  ledgerQueues.set(key, tail)
  try {
    return await run
  } finally {
    if (ledgerQueues.get(key) === tail) ledgerQueues.delete(key)
  }
}

function parseLedgerEntry(value: unknown): MigrationLedgerEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration ledger entry must be an object')
  }
  const source = value as Record<string, unknown>
  const entry = parseMigrationEntry(source)
  if (typeof source.key !== 'string' || source.key !== migrationKey(entry)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration ledger key does not match its entry')
  }
  if (typeof source.updatedAt !== 'string' || Number.isNaN(Date.parse(source.updatedAt))) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration ledger updatedAt must be an ISO timestamp')
  }
  return { ...entry, key: source.key, updatedAt: source.updatedAt }
}

/** Reject a ledger whose real directory chain leaves its owner root or uses a reparse point. */
async function validateLedgerOwnership(path: string, ownerRoot: string): Promise<void> {
  const ownerLexical = resolve(ownerRoot)
  let ownerInfo
  try {
    ownerInfo = await lstat(ownerLexical)
  } catch {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `ledger owner root is unavailable: ${ownerRoot}`)
  }
  if (ownerInfo.isSymbolicLink() || !ownerInfo.isDirectory()) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `ledger owner root must be a real directory: ${ownerRoot}`)
  }
  const ownerReal = await realpath(ownerLexical)
  const ledgerPath = resolve(path)
  if (!isAbsolute(path)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger path must be absolute: ${path}`)
  }
  const relativePath = relative(ownerLexical, ledgerPath)
  if (relativePath === '' || relativePath === '..' || relativePath.startsWith('../') || relativePath.startsWith('..\\')
    || isAbsolute(relativePath)) {
    throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger must be inside ${ownerRoot}: ${path}`)
  }
  const segments = relativePath.split(/[\\/]+/u).filter(Boolean)
  let current = ownerLexical
  for (const [index, segment] of segments.entries()) {
    current = join(current, segment)
    let info
    try {
      info = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') break
      throw error
    }
    if (info.isSymbolicLink()) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger path contains a symbolic link or junction: ${current}`)
    }
    if (index === segments.length - 1) {
      if (!info.isFile()) {
        throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger must be a regular file: ${path}`)
      }
    } else if (!info.isDirectory()) {
      throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger parent is not a directory: ${current}`)
    }
  }
  let parent = dirname(ledgerPath)
  while (true) {
    try {
      const real = await realpath(parent)
      if (!rootContains(ownerReal, real)) {
        throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger parent resolves outside ${ownerRoot}: ${parent}`)
      }
      return
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      const next = dirname(parent)
      if (next === parent) throw new WorkspaceError('MIGRATION_PATH_INVALID', `migration ledger parent is unavailable: ${path}`)
      parent = next
    }
  }
}

async function readLedger(path: string, ownerRoot: string | undefined): Promise<MigrationLedgerEntry[]> {
  if (ownerRoot !== undefined) await validateLedgerOwnership(path, ownerRoot)
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
  const parsed: unknown = JSON.parse(raw)
  if (typeof parsed !== 'object' || parsed === null || (parsed as { schemaVersion?: unknown }).schemaVersion !== 1) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration ledger schemaVersion must be 1')
  }
  const entries = (parsed as { entries?: unknown }).entries
  if (!Array.isArray(entries)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration ledger entries must be an array')
  }
  return entries.map(parseLedgerEntry)
}

async function writeLedger(
  path: string,
  entries: readonly MigrationLedgerEntry[],
  ownerRoot: string | undefined,
): Promise<void> {
  if (ownerRoot !== undefined) await validateLedgerOwnership(path, ownerRoot)
  await mkdir(dirname(path), { recursive: true })
  if (ownerRoot !== undefined) await validateLedgerOwnership(path, ownerRoot)
  const temporary = `${path}.${randomUUID()}.tmp`
  const value: LedgerFile = { schemaVersion: 1, entries }
  await writeFile(temporary, `${JSON.stringify(value, undefined, 2)}\n`, { encoding: 'utf8', flag: 'wx' })
  await rename(temporary, path)
}

/**
 * Persist the latest status of every attempted migration. Recording the same
 * key again updates that record instead of adding a second one.
 */
export class MigrationLedger {
  readonly #path: string
  readonly #ownerRoot: string | undefined
  readonly #now: () => Date

  /**
   * @param options - ledger file path, optional owning root, and clock. When
   * `ownerRoot` is set, the file must resolve inside a real directory chain
   * below that root.
   */
  constructor(options: { path: string; ownerRoot?: string; now?: () => Date }) {
    this.#path = options.path
    this.#ownerRoot = options.ownerRoot
    this.#now = options.now ?? (() => new Date())
  }

  /** @returns the default ledger path below a workspace registry root. */
  static pathFor(root: string): string {
    return join(root, 'migration-ledger.json')
  }

  /**
   * @returns every persisted entry in insertion order.
   */
  async load(): Promise<MigrationLedgerEntry[]> {
    return readLedger(this.#path, this.#ownerRoot)
  }

  /**
   * Atomically insert or replace a batch of migration records under one
   * per-path lock. Every input is validated before the ledger is read, all
   * records in the batch share one `updatedAt`, and a single atomic file
   * write commits the merged ledger. Duplicate keys within the batch keep
   * the last supplied status at the first key's position.
   * @param inputs - current migration states.
   * @returns the persisted records in input order, including duplicate keys.
   */
  async recordMany(inputs: readonly MigrationEntry[]): Promise<MigrationLedgerEntry[]> {
    if (inputs.length === 0) return []
    const prepared = inputs.map((input) => {
      const entry = parseMigrationEntry(input)
      return { entry, key: migrationKey(entry) }
    })
    return withLedgerQueue(this.#path, async () => {
      const entries = await readLedger(this.#path, this.#ownerRoot)
      const updatedAt = this.#now().toISOString()
      const records = prepared.map(item => ({ ...item.entry, key: item.key, updatedAt }))
      for (const record of records) {
        const index = entries.findIndex(item => item.key === record.key)
        if (index === -1) entries.push(record)
        else entries[index] = record
      }
      await writeLedger(this.#path, entries, this.#ownerRoot)
      return records
    })
  }

  /**
   * Insert or replace one migration record.
   * @param entry - current migration state.
   * @returns the persisted record.
   */
  async record(entry: MigrationEntry): Promise<MigrationLedgerEntry> {
    const [record] = await this.recordMany([entry])
    if (record === undefined) throw new Error('migration ledger record was not persisted')
    return record
  }

  /**
   * @param key - migration key.
   * @returns the latest record, if any.
   */
  async get(key: string): Promise<MigrationLedgerEntry | undefined> {
    return (await this.load()).find(entry => entry.key === key)
  }
}
