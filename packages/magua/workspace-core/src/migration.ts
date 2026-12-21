/** Idempotent migration ledger entries and summaries. */
import { WorkspaceError } from './errors.ts'
import type { MigrationEntry, MigrationStatus, MigrationSummary } from './types.ts'

/** Every migration status in lifecycle order. */
export const MIGRATION_STATUSES = ['planned', 'copied', 'verified', 'activated', 'failed'] as const

function text(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `${field} must be a non-empty string`)
  }
  return value
}

/**
 * @param value - candidate status.
 * @returns whether the value is a known migration status.
 */
export function isMigrationStatus(value: unknown): value is MigrationStatus {
  return value === 'planned' || value === 'copied' || value === 'verified' || value === 'activated' || value === 'failed'
}

/**
 * Validate one migration entry.
 * @param value - parsed JSON value.
 * @returns a new entry with the supplied strings preserved verbatim.
 */
export function parseMigrationEntry(value: unknown): MigrationEntry {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', 'migration entry must be an object')
  }
  const source = value as Record<string, unknown>
  const migrationId = text(source.migrationId, 'migrationId')
  const sourceType = text(source.sourceType, 'sourceType')
  const sourceId = text(source.sourceId, 'sourceId')
  const sourceDigest = text(source.sourceDigest, 'sourceDigest')
  const targetWorkspaceId = text(source.targetWorkspaceId, 'targetWorkspaceId')
  if (!isMigrationStatus(source.status)) {
    throw new WorkspaceError('MIGRATION_ENTRY_INVALID', `status is not a known migration state: ${String(source.status)}`)
  }
  const targetId = source.targetId === undefined ? undefined : text(source.targetId, 'targetId')
  const error = source.error === undefined ? undefined : text(source.error, 'error')
  return {
    migrationId,
    sourceType,
    sourceId,
    sourceDigest,
    targetWorkspaceId,
    status: source.status,
    ...(targetId === undefined ? {} : { targetId }),
    ...(error === undefined ? {} : { error }),
  }
}

/**
 * Stable identity of one migration attempt; repeated runs with the same key
 * must not create a second copy.
 * @param entry - migration entry.
 * @returns a delimiter-safe key.
 */
export function migrationKey(entry: MigrationEntry): string {
  return [entry.migrationId, entry.sourceType, entry.sourceId, entry.sourceDigest, entry.targetWorkspaceId].join('\u0000')
}

/**
 * Drop repeated entries while preserving the first occurrence.
 * @param entries - migration entries in input order.
 * @returns unique entries and the duplicates that were dropped.
 */
export function dedupeMigrationEntries(entries: readonly MigrationEntry[]): {
  readonly unique: MigrationEntry[]
  readonly duplicates: MigrationEntry[]
} {
  const seen = new Set<string>()
  const unique: MigrationEntry[] = []
  const duplicates: MigrationEntry[] = []
  for (const entry of entries) {
    const key = migrationKey(entry)
    if (seen.has(key)) duplicates.push(entry)
    else {
      seen.add(key)
      unique.push(entry)
    }
  }
  return { unique, duplicates }
}

/**
 * @param status - migration status.
 * @returns whether the target content has been verified or activated.
 */
export function isCommittedStatus(status: MigrationStatus): boolean {
  return status === 'verified' || status === 'activated'
}

/**
 * @param status - migration status.
 * @returns whether this attempt has reached a terminal state.
 */
export function isTerminalStatus(status: MigrationStatus): boolean {
  return status === 'activated' || status === 'failed'
}

/**
 * Count entries by status and committed/failed totals.
 * @param entries - migration entries.
 * @returns summary counts.
 */
export function summarizeMigration(entries: readonly MigrationEntry[]): MigrationSummary {
  const byStatus: Record<MigrationStatus, number> = {
    planned: 0,
    copied: 0,
    verified: 0,
    activated: 0,
    failed: 0,
  }
  let committed = 0
  for (const entry of entries) {
    byStatus[entry.status] += 1
    if (isCommittedStatus(entry.status)) committed += 1
  }
  return { total: entries.length, byStatus, committed, failed: byStatus.failed }
}
