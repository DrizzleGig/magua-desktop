/** Validation and transport for the internal Magua skill catalog. */
import { createHash } from 'node:crypto'

/** One installable skill advertised by the internal catalog. */
export interface SkillCatalogEntry {
  readonly id: string
  readonly name: string
  readonly description: string
  readonly version: string
  readonly url: string
  readonly sha256: string
}

/** A validated catalog snapshot. */
export interface SkillCatalog {
  readonly schemaVersion: 1
  readonly generatedAt: string
  readonly entries: readonly SkillCatalogEntry[]
}

/** Loaded catalog plus the exact host it came from. */
export interface SkillCatalogSnapshot {
  readonly catalog: SkillCatalog
  readonly host: string
}

/** Version relationship between one installed skill and its catalog entry. */
export type SkillReconciliationStatus =
  | 'current'
  | 'outdated'
  | 'local-ahead'
  | 'not-installed'
  | 'local-only'
  | 'unknown'

/** One installed/catalog reconciliation row. */
export interface SkillCatalogReconciliation {
  readonly name: string
  readonly installedVersion?: string
  readonly catalogVersion?: string
  readonly status: SkillReconciliationStatus
}

const MAX_BYTES = 1024 * 1024
const MAX_ENTRIES = 200
const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const VERSION = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u
const SHA256 = /^[a-f0-9]{64}$/u

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new Error('目录必须是 JSON 对象')
  return value as Record<string, unknown>
}

function text(value: unknown, field: string, max: number): string {
  if (typeof value !== 'string') throw new Error(`${field} 必须是字符串`)
  const trimmed = value.trim()
  if (trimmed === '' || trimmed.length > max) throw new Error(`${field} 长度无效`)
  return trimmed
}

function parseEntry(value: unknown, index: number): SkillCatalogEntry {
  const item = record(value)
  const id = text(item.id, `entries[${String(index)}].id`, 100)
  const name = text(item.name, `entries[${String(index)}].name`, 100)
  const version = text(item.version, `entries[${String(index)}].version`, 60)
  if (!NAME.test(id) || !NAME.test(name)) throw new Error('Skill id/name 必须是 kebab-case')
  if (!VERSION.test(version)) throw new Error('Skill version 必须是 semver')
  const url = text(item.url, `entries[${String(index)}].url`, 2000)
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Skill url 无效')
  }
  if (parsed.protocol !== 'https:') throw new Error('Skill url 必须使用 HTTPS')
  const sha256 = text(item.sha256, `entries[${String(index)}].sha256`, 64).toLowerCase()
  if (!SHA256.test(sha256)) throw new Error('Skill sha256 必须是 64 位十六进制')
  return {
    id,
    name,
    description: text(item.description, `entries[${String(index)}].description`, 500),
    version,
    url,
    sha256,
  }
}

/**
 * Validate one catalog JSON payload.
 * @param input - parsed JSON value.
 * @returns normalized catalog with unique ids and names.
 */
export function parseSkillCatalog(input: unknown): SkillCatalog {
  const root = record(input)
  if (root.schemaVersion !== 1) throw new Error('不支持的 Skill 目录版本')
  const generatedAt = text(root.generatedAt, 'generatedAt', 40)
  if (Number.isNaN(Date.parse(generatedAt))) throw new Error('generatedAt 不是有效时间')
  if (!Array.isArray(root.entries)) throw new Error('entries 必须是数组')
  if (root.entries.length > MAX_ENTRIES) throw new Error(`Skill 目录条目超过 ${String(MAX_ENTRIES)}`)
  const entries = root.entries.map((entry, index) => parseEntry(entry, index))
  const ids = new Set<string>()
  const names = new Set<string>()
  for (const entry of entries) {
    if (ids.has(entry.id) || names.has(entry.name)) throw new Error('Skill 目录存在重复 id 或 name')
    ids.add(entry.id)
    names.add(entry.name)
  }
  return { schemaVersion: 1, generatedAt, entries }
}

/**
 * Verify downloaded skill bytes against a catalog hash.
 * @param bytes - downloaded package bytes.
 * @param expected - lowercase SHA-256 from the catalog.
 * @returns whether the hash matches.
 */
export function verifySkillHash(bytes: Uint8Array, expected: string): boolean {
  if (!SHA256.test(expected)) return false
  return createHash('sha256').update(bytes).digest('hex') === expected
}

interface ParsedVersion {
  readonly core: readonly [number, number, number]
  readonly pre: readonly string[]
}

function parseVersion(value: string): ParsedVersion | undefined {
  const match = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?$/u.exec(value)
  if (match === null) return undefined
  return {
    core: [Number(match[1]), Number(match[2]), Number(match[3])],
    pre: match[4]?.split('.') ?? [],
  }
}

/**
 * Compare two semver strings, including numeric vs alphanumeric prerelease parts.
 * @param left - installed version.
 * @param right - catalog version.
 * @returns negative when left is older, zero when equal, positive when newer.
 */
export function compareSkillVersions(left: string, right: string): number {
  const a = parseVersion(left)
  const b = parseVersion(right)
  if (a === undefined || b === undefined) throw new Error('Skill 版本必须是 semver')
  for (let index = 0; index < 3; index += 1) {
    const difference = (a.core[index] ?? 0) - (b.core[index] ?? 0)
    if (difference !== 0) return difference
  }
  if (a.pre.length === 0) return b.pre.length === 0 ? 0 : 1
  if (b.pre.length === 0) return -1
  for (let index = 0; index < Math.max(a.pre.length, b.pre.length); index += 1) {
    const leftPart = a.pre[index]
    const rightPart = b.pre[index]
    if (leftPart === undefined) return -1
    if (rightPart === undefined) return 1
    if (leftPart === rightPart) continue
    const leftNumeric = /^\d+$/u.test(leftPart)
    const rightNumeric = /^\d+$/u.test(rightPart)
    if (leftNumeric && rightNumeric) return Number(leftPart) - Number(rightPart)
    if (leftNumeric) return -1
    if (rightNumeric) return 1
    return leftPart.localeCompare(rightPart)
  }
  return 0
}

/**
 * Reconcile installed skills against catalog entries by exact name.
 * @param installed - installed local skills and optional versions.
 * @param entries - validated catalog entries.
 * @returns one row per name, sorted by name.
 */
export function reconcileSkillCatalog(
  installed: readonly { readonly name: string; readonly version?: string }[],
  entries: readonly SkillCatalogEntry[],
): SkillCatalogReconciliation[] {
  const catalog = new Map(entries.map(entry => [entry.name, entry]))
  const rows: SkillCatalogReconciliation[] = []
  for (const skill of installed) {
    const entry = catalog.get(skill.name)
    if (entry === undefined) {
      rows.push({
        name: skill.name,
        ...(skill.version === undefined ? {} : { installedVersion: skill.version }),
        status: 'local-only',
      })
      continue
    }
    if (skill.version === undefined) {
      rows.push({ name: skill.name, catalogVersion: entry.version, status: 'unknown' })
      continue
    }
    const comparison = compareSkillVersions(skill.version, entry.version)
    rows.push({
      name: skill.name,
      installedVersion: skill.version,
      catalogVersion: entry.version,
      status: comparison < 0 ? 'outdated' : comparison > 0 ? 'local-ahead' : 'current',
    })
  }
  const installedNames = new Set(installed.map(skill => skill.name))
  for (const entry of entries) {
    if (installedNames.has(entry.name)) continue
    rows.push({ name: entry.name, catalogVersion: entry.version, status: 'not-installed' })
  }
  return rows.sort((left, right) => left.name.localeCompare(right.name))
}

/**
 * Fetch and validate one internal catalog.
 * @param url - HTTPS catalog URL.
 * @param fetcher - fetch implementation; tests inject one.
 * @returns catalog with its host for source display.
 */
export async function loadSkillCatalog(
  url: string,
  fetcher: typeof fetch = fetch,
): Promise<SkillCatalogSnapshot> {
  let parsed: URL
  try {
    parsed = new URL(url)
  } catch {
    throw new Error('Skill 目录 URL 无效')
  }
  if (parsed.protocol !== 'https:') throw new Error('Skill 目录必须使用 HTTPS')
  const response = await fetcher(parsed, {
    headers: { accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
  })
  if (!response.ok) throw new Error(`Skill 目录请求失败：HTTP ${String(response.status)}`)
  const declared = Number(response.headers.get('content-length') ?? Number.NaN)
  if (Number.isFinite(declared) && declared > MAX_BYTES) throw new Error('Skill 目录超过 1MB')
  const body = await response.text()
  if (Buffer.byteLength(body, 'utf8') > MAX_BYTES) throw new Error('Skill 目录超过 1MB')
  let value: unknown
  try {
    value = JSON.parse(body)
  } catch {
    throw new Error('Skill 目录不是有效 JSON')
  }
  return { catalog: parseSkillCatalog(value), host: parsed.host }
}
