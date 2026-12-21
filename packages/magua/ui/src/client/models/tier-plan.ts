/**
 * Workspace-scoped TierPlan validation and browser storage.
 *
 * Plans are product preferences, not credentials or global defaults. Each
 * workspace owns its own browser key and stored document; a missing or invalid
 * document falls back to the resolver's recommended plan without overwriting
 * the stored value. Writes are verified by reading the same key back.
 */
import {
  TIER_IDS,
  createDefaultTierPlan,
  type TierId,
  type TierPlan,
  type TierTarget,
} from './tier-resolver.ts'

/** Browser storage surface used by plan persistence. */
export interface TierPlanStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Machine-readable reasons a plan could not be read or persisted. */
export type TierPlanErrorCode =
  | 'unavailable'
  | 'read-failed'
  | 'invalid'
  | 'write-failed'
  | 'readback-mismatch'

/** Loaded plan and the failure that kept it from being restored or verified. */
export interface TierPlanReadResult {
  readonly plan: TierPlan
  readonly stored: boolean
  readonly error: TierPlanErrorCode | null
}

const PLAN_KEYS = new Set(['version', 'workspaceId', 'defaultTier', 'selections'])
const TARGET_KEYS = new Set(['provider', 'model', 'reasoningEffort'])
const TIER_KEY_SET = new Set<string>(TIER_IDS)
const STORAGE_PREFIX = 'magua.tierPlan.'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function hasOnlyKeys(record: Record<string, unknown>, allowed: ReadonlySet<string>): boolean {
  return Object.keys(record).every(key => allowed.has(key))
}

/**
 * Browser key for one workspace's plan.
 * @param workspaceId - owning DSH workspace identity.
 * @returns the localStorage key; the id is URI-encoded.
 */
export function tierPlanStorageKey(workspaceId: string): string {
  return `${STORAGE_PREFIX}${encodeURIComponent(workspaceId)}`
}

/**
 * Validate a stored or persisted value against the version 1 plan format.
 * Unknown fields, wrong versions, empty ids, and another workspace's plan are rejected.
 * @param value - untrusted decoded JSON value.
 * @param expectedWorkspaceId - workspace whose plan is being read.
 * @returns a fresh canonical plan, or null when the value is not valid for this workspace.
 */
export function parseTierPlan(value: unknown, expectedWorkspaceId: string): TierPlan | null {
  if (!isRecord(value) || !hasOnlyKeys(value, PLAN_KEYS)) return null
  if (value.version !== 1 || value.workspaceId !== expectedWorkspaceId) return null
  if (typeof value.defaultTier !== 'string' || !TIER_KEY_SET.has(value.defaultTier)) return null
  if (!isRecord(value.selections)) return null
  if (!Object.keys(value.selections).every(key => TIER_KEY_SET.has(key))) return null

  const selections: Partial<Record<TierId, TierTarget>> = {}
  for (const tier of TIER_IDS) {
    const raw = value.selections[tier]
    if (raw === undefined) continue
    if (!isRecord(raw) || !hasOnlyKeys(raw, TARGET_KEYS)) return null
    if (!isNonEmptyString(raw.model)) return null
    if (raw.provider !== undefined && !isNonEmptyString(raw.provider)) return null
    if (raw.reasoningEffort !== undefined && !isNonEmptyString(raw.reasoningEffort)) return null
    selections[tier] = {
      ...(raw.provider === undefined ? {} : { provider: raw.provider }),
      model: raw.model,
      ...(raw.reasoningEffort === undefined ? {} : { reasoningEffort: raw.reasoningEffort }),
    }
  }
  return {
    version: 1,
    workspaceId: value.workspaceId,
    defaultTier: value.defaultTier as TierId,
    selections,
  }
}

/**
 * Read one workspace plan without writing anything.
 * @param storage - browser storage, or undefined outside a browser.
 * @param workspaceId - workspace whose plan is requested.
 * @returns the stored plan or a fresh recommended plan, with a structured error when storage was unusable.
 */
export function readTierPlan(
  storage: TierPlanStorage | undefined,
  workspaceId: string,
): TierPlanReadResult {
  const fallback = createDefaultTierPlan(workspaceId)
  if (storage === undefined) return { plan: fallback, stored: false, error: 'unavailable' }
  let raw: string | null
  try {
    raw = storage.getItem(tierPlanStorageKey(workspaceId))
  } catch (_readFailure) {
    return { plan: fallback, stored: false, error: 'read-failed' }
  }
  if (raw === null) return { plan: fallback, stored: false, error: null }
  let decoded: unknown
  try {
    decoded = JSON.parse(raw)
  } catch (_invalidJson) {
    return { plan: fallback, stored: false, error: 'invalid' }
  }
  const plan = parseTierPlan(decoded, workspaceId)
  return plan === null
    ? { plan: fallback, stored: false, error: 'invalid' }
    : { plan, stored: true, error: null }
}

/**
 * Persist a plan under its workspace key and verify the value read back.
 * @param storage - browser storage, or undefined outside a browser.
 * @param plan - plan to validate and write.
 * @returns null on verified success, otherwise the failing step.
 */
export function writeTierPlan(
  storage: TierPlanStorage | undefined,
  plan: TierPlan,
): TierPlanErrorCode | null {
  if (storage === undefined) return 'unavailable'
  const canonical = parseTierPlan(plan, plan.workspaceId)
  if (canonical === null) return 'invalid'
  const key = tierPlanStorageKey(canonical.workspaceId)
  const serialized = JSON.stringify(canonical)
  try {
    storage.setItem(key, serialized)
  } catch (_writeFailure) {
    return 'write-failed'
  }
  let readback: string | null
  try {
    readback = storage.getItem(key)
  } catch (_readbackFailure) {
    return 'readback-mismatch'
  }
  if (readback === null) return 'readback-mismatch'
  let decoded: unknown
  try {
    decoded = JSON.parse(readback)
  } catch (_invalidReadback) {
    return 'readback-mismatch'
  }
  const verified = parseTierPlan(decoded, canonical.workspaceId)
  return verified === null || JSON.stringify(verified) !== serialized ? 'readback-mismatch' : null
}

/** One workspace's current confirmed plan and its latest storage error. */
export interface TierPlanEntry {
  readonly plan: TierPlan
  /** Last persistence failure; the plan stays the previously confirmed one when a save fails. */
  readonly error: TierPlanErrorCode | null
  /** Whether the browser has verified the current plan in storage. */
  readonly persisted: boolean
}

/** Immutable plan snapshot published through the slot hook seat. */
export interface TierPlanSnapshot {
  readonly entries: Readonly<Record<string, TierPlanEntry>>
}

/** Bare observable source handed to the renderer through an inject `hooks` compartment. */
export interface TierPlanSource {
  getSnapshot(): TierPlanSnapshot
  subscribe(listener: () => void): () => void
}

/** Plugin-owned TierPlan store created once per client application. */
export interface TierPlanStore {
  readonly source: TierPlanSource
  /**
   * Load a workspace plan once; missing plans are initialized from the resolver and verified in storage.
   * @param workspaceId - workspace whose plan is requested.
   */
  ensure(workspaceId: string): void
  /**
   * Persist a plan. A failed write keeps the previous entry's plan and publishes the error.
   * @param plan - next plan for its owning workspace.
   * @returns null on verified success, otherwise the failing step.
   */
  save(plan: TierPlan): TierPlanErrorCode | null
}

/**
 * Create an application-owned plan store over browser storage.
 * @param storage - browser storage, or undefined when the module is evaluated outside a browser.
 * @returns the observable source and its mutation API.
 */
export function createTierPlanStore(storage: TierPlanStorage | undefined): TierPlanStore {
  let entries: Readonly<Record<string, TierPlanEntry>> = {}
  let snapshot: TierPlanSnapshot = { entries }
  const listeners = new Set<() => void>()
  const publish = (next: Readonly<Record<string, TierPlanEntry>>): void => {
    entries = next
    snapshot = { entries }
    for (const listener of [...listeners]) listener()
  }
  const put = (workspaceId: string, entry: TierPlanEntry): void => {
    publish({ ...entries, [workspaceId]: entry })
  }
  return {
    source: {
      getSnapshot: () => snapshot,
      subscribe: (listener) => {
        listeners.add(listener)
        return () => { listeners.delete(listener) }
      },
    },
    ensure: (workspaceId) => {
      if (Object.hasOwn(entries, workspaceId)) return
      const read = readTierPlan(storage, workspaceId)
      if (read.stored) {
        put(workspaceId, { plan: read.plan, error: null, persisted: true })
        return
      }
      if (read.error !== null) {
        put(workspaceId, { plan: read.plan, error: read.error, persisted: false })
        return
      }
      const writeError = writeTierPlan(storage, read.plan)
      put(workspaceId, {
        plan: read.plan,
        error: writeError,
        persisted: writeError === null,
      })
    },
    save: (plan) => {
      const writeError = writeTierPlan(storage, plan)
      const existing = entries[plan.workspaceId]
      if (writeError === null) {
        const canonical = parseTierPlan(plan, plan.workspaceId)
        if (canonical !== null) {
          put(plan.workspaceId, { plan: canonical, error: null, persisted: true })
        }
        return null
      }
      put(plan.workspaceId, existing === undefined
        ? { plan: createDefaultTierPlan(plan.workspaceId), error: writeError, persisted: false }
        : { ...existing, error: writeError })
      return writeError
    },
  }
}
