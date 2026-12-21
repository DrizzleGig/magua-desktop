/** Durable JSONL audit for the tray's explicit cross-workspace read action. */
import { appendFile, mkdir, readFile } from 'node:fs/promises'
import { dirname } from 'node:path'

/** One user-initiated cross-workspace read attempt. */
export interface CrossModeReadAudit {
  /** ISO timestamp of the attempt. */
  readonly at: string
  /** Workspace the user was in. */
  readonly sourceWorkspaceId: string | undefined
  /** Workspace whose file was opened. */
  readonly targetWorkspaceId: string
  /** File name only; the absolute path is not written. */
  readonly file: string
  /** File size when known. */
  readonly bytes?: number
  /** How the attempt ended. */
  readonly result: 'shown' | 'copied' | 'referenced' | 'too-large' | 'not-text' | 'copy-failed' | 'reference-failed' | 'error'
  /** Error code or sanitized text for `result: 'error' | 'copy-failed'`. */
  readonly error?: string
  /** Relative copy or reference destination for `result: 'copied' | 'referenced'`. */
  readonly destination?: string
}

/**
 * @param path - audit JSONL path.
 * @param record - attempt to append.
 * @returns the serialized line, including its newline.
 */
export function auditLine(record: CrossModeReadAudit): string {
  return `${JSON.stringify(record)}\n`
}

/**
 * Append one record; the caller treats audit failure as non-fatal.
 * @param path - audit JSONL path.
 * @param record - attempt to append.
 */
export async function appendCrossModeReadAudit(path: string, record: CrossModeReadAudit): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  await appendFile(path, auditLine(record), 'utf8')
}

const READ_RESULTS: readonly CrossModeReadAudit['result'][] = [
  'shown', 'copied', 'referenced', 'too-large', 'not-text', 'copy-failed', 'reference-failed', 'error',
]

/** Whether a parsed JSON value has the audit fields this module writes. */
function isAuditRecord(value: unknown): value is CrossModeReadAudit {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.at === 'string'
    && (record.sourceWorkspaceId === undefined || typeof record.sourceWorkspaceId === 'string')
    && typeof record.targetWorkspaceId === 'string'
    && typeof record.file === 'string'
    && (record.bytes === undefined || typeof record.bytes === 'number')
    && typeof record.result === 'string' && READ_RESULTS.includes(record.result as CrossModeReadAudit['result'])
    && (record.error === undefined || typeof record.error === 'string')
    && (record.destination === undefined || typeof record.destination === 'string')
}

/**
 * Read the most recent cross-workspace read audit rows. A missing file reads
 * as empty and malformed JSONL lines are skipped so the rest stays readable.
 * @param path - audit JSONL path.
 * @param limit - maximum number of most-recent rows returned.
 * @returns parsed audit rows in file order (oldest first).
 */
export async function loadCrossModeReadAudit(path: string, limit = 30): Promise<CrossModeReadAudit[]> {
  let raw: string
  try {
    raw = await readFile(path, 'utf8')
  } catch {
    return []
  }
  const entries: CrossModeReadAudit[] = []
  for (const line of raw.split('\n')) {
    if (line.trim() === '') continue
    try {
      const value: unknown = JSON.parse(line)
      if (isAuditRecord(value)) entries.push(value)
    } catch (_notJson) {
      // Skip a torn or hand-edited audit line; the rest of the log stays readable.
    }
  }
  return entries.slice(-Math.max(1, limit))
}
