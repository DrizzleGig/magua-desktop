/** Desktop-side read-only migration preview and ledger reader. */
import {
  MigrationLedger,
  planDirectoryMigration,
  runMigrationRehearsal,
  type DirectoryMigrationLimits,
  type DirectoryMigrationPlan,
  type MigrationLedgerEntry,
  type MigrationRehearsalResult,
} from '@magua/workspace-core'

/** Plan plus dry-run settlement for one selected source directory. */
export interface MigrationPreview {
  /** Read-only directory plan. */
  readonly plan: DirectoryMigrationPlan
  /** Settled dry-run result; no target bytes are written. */
  readonly result: MigrationRehearsalResult
}

/**
 * Plan a directory into `<targetRoot>/imports` and settle it as a dry run.
 * The optional ledger records the planned entries after the whole plan settles;
 * it is an audit file, not a data migration.
 * @param input - selected source, active workspace root, owner and ledger path.
 * @returns the plan and its settled dry-run report.
 */
export async function previewDirectoryMigration(input: {
  readonly sourceRoot: string
  readonly targetRoot: string
  readonly workspaceId: string
  readonly ledgerPath?: string
  /** Workspace root that must own the ledger's real directory chain. */
  readonly ledgerOwnerRoot?: string
  readonly limits?: DirectoryMigrationLimits
}): Promise<MigrationPreview> {
  const plan = await planDirectoryMigration({
    sourceRoot: input.sourceRoot,
    targetRoot: input.targetRoot,
    targetWorkspaceId: input.workspaceId,
    ...(input.limits === undefined ? {} : { limits: input.limits }),
  })
  const ledger = input.ledgerPath === undefined
    ? undefined
    : new MigrationLedger({
      path: input.ledgerPath,
      ...(input.ledgerOwnerRoot === undefined ? {} : { ownerRoot: input.ledgerOwnerRoot }),
    })
  const result = await runMigrationRehearsal({
    entries: plan.entries,
    sourceRoot: input.sourceRoot,
    targetRoot: input.targetRoot,
    dryRun: true,
  })
  if (ledger !== undefined) await ledger.recordMany(result.entries)
  return { plan, result }
}

/**
 * @param ledgerPath - migration ledger file path.
 * @param limit - maximum records to return, newest first.
 * @param ownerRoot - optional workspace root that must own the ledger path.
 * @returns the newest records; an absent ledger is an empty list.
 */
export async function loadMigrationLedger(
  ledgerPath: string,
  limit = 20,
  ownerRoot?: string,
): Promise<MigrationLedgerEntry[]> {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error('migration ledger limit must be a positive integer')
  const entries = await new MigrationLedger({
    path: ledgerPath,
    ...(ownerRoot === undefined ? {} : { ownerRoot }),
  }).load()
  return entries.slice(-limit).reverse()
}

/**
 * @param preview - settled preview.
 * @param maxDetails - maximum failed/skipped lines to include.
 * @returns plain-text details for the native preview dialog.
 */
export function migrationPreviewDetails(preview: MigrationPreview, maxDetails = 10): string {
  const lines: string[] = []
  for (const entry of preview.result.entries.filter(item => item.status === 'failed').slice(0, maxDetails)) {
    lines.push(`failed: ${entry.sourceId} — ${entry.error ?? 'unknown error'}`)
  }
  for (const skipped of preview.plan.skipped.slice(0, maxDetails)) {
    lines.push(`skipped: ${skipped.relativePath} — ${skipped.reason}`)
  }
  if (preview.plan.truncated) {
    const limit = preview.plan.truncatedBy === 'totalBytes'
      ? 'total bytes'
      : preview.plan.truncatedBy === 'directories'
        ? 'directory'
        : preview.plan.truncatedBy === 'entries' ? 'entry' : 'file'
    lines.push(`truncated: ${limit} limit reached`)
  }
  return lines.join('\n')
}
