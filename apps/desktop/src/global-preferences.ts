/** Atomically persisted global preferences owned by the Desktop main process. */
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import {
  GLOBAL_PREFERENCE_SCHEMA_VERSION,
  parseGlobalPreferenceDocument,
  parseGlobalPreferenceUpdate,
  planGlobalPreferenceUpdate,
  type GlobalPreferenceSnapshot,
  type GlobalPreferenceUpdateResult,
} from '@magua/workspace-core/preferences'

/** Error class for a corrupt or unreadable global preference document. */
export class GlobalPreferenceStoreError extends Error {
  readonly path: string

  constructor(path: string, options?: ErrorOptions) {
    super('global preferences: invalid persisted document', options)
    this.name = 'GlobalPreferenceStoreError'
    this.path = path
  }
}

/** Stable file below the renderer-owned root, fenced from every workspace Host. */
export function globalPreferencesPath(rendererStorage: string | undefined, userData: string): string {
  // Chromium already stores a `Preferences` file in this case-insensitive tree.
  return join(rendererStorage ?? userData, 'magua-preferences', 'global.json')
}

function missing(error: unknown): boolean {
  return typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT'
}

function emptySnapshot(): GlobalPreferenceSnapshot {
  return { schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION, revision: 0, values: {} }
}

/**
 * Read-modify-write store for the fixed global preference document. Reads are
 * lock-free over atomic replacements; updates serialize through the file lock
 * and publish only after the complete next revision is committed.
 */
export class GlobalPreferenceStore {
  readonly path: string
  private readonly listeners = new Set<(snapshot: GlobalPreferenceSnapshot) => void>()

  constructor(path: string) {
    this.path = path
  }

  /**
   * Read the latest committed snapshot, or revision 0 with no values.
   * @returns a validated snapshot.
   */
  async read(): Promise<GlobalPreferenceSnapshot> {
    let raw: string
    try {
      raw = await readFile(this.path, 'utf8')
    } catch (error) {
      if (missing(error)) return emptySnapshot()
      throw error
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(raw)
    } catch (error) {
      throw new GlobalPreferenceStoreError(this.path, { cause: error })
    }
    const document = parseGlobalPreferenceDocument(parsed)
    if (document === null) throw new GlobalPreferenceStoreError(this.path)
    return document
  }

  /**
   * Apply one revision-checked update and persist a real change atomically.
   * @param input - untrusted renderer payload with key, value, expectedRevision.
   * @returns a receipt or a structured rejection; invalid persisted state throws.
   */
  async update(input: unknown): Promise<GlobalPreferenceUpdateResult> {
    const request = parseGlobalPreferenceUpdate(input)
    if (request === null) return { ok: false, reason: 'invalid-request', snapshot: null }
    await mkdir(dirname(this.path), { recursive: true, mode: 0o700 })
    const result = await withFileLock(this.path, async () => {
      const current = await this.read()
      const planned = planGlobalPreferenceUpdate(current, request)
      if (planned.ok && planned.changed) {
        await writeFileAtomic(this.path, `${JSON.stringify(planned.snapshot)}\n`, { mode: 0o600, dirMode: 0o700 })
      }
      return planned
    })
    if (result.ok && result.changed) {
      for (const listener of [...this.listeners]) listener(result.snapshot)
    }
    return result
  }

  /**
   * Observe committed changes in this process.
   * @param listener - called after a changed snapshot was persisted.
   * @returns idempotent unsubscribe callback.
   */
  subscribe(listener: (snapshot: GlobalPreferenceSnapshot) => void): () => void {
    this.listeners.add(listener)
    return () => { this.listeners.delete(listener) }
  }
}
