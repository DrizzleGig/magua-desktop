/** Renderer adapter for the Desktop global-preference port, with browser-storage fallback. */
import {
  GLOBAL_PREFERENCE_KEYS,
  GLOBAL_PREFERENCE_SCHEMA_VERSION,
  isValidGlobalPreferenceValue,
  parseGlobalPreferenceDocument,
  planGlobalPreferenceUpdate,
  type GlobalPreferenceKey,
  type GlobalPreferencePort,
  type GlobalPreferenceSnapshot,
  type GlobalPreferenceUpdateResult,
} from '@magua/workspace-core/preferences'

/** Desktop bridge also notifies this window about committed changes. */
export interface SubscribableGlobalPreferencePort extends GlobalPreferencePort {
  subscribe?(listener: (snapshot: GlobalPreferenceSnapshot) => void): () => void
}

/** LocalStorage-like mirror for the adopted global keys in one renderer partition. */
export interface GlobalPreferenceStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Options for one plugin-owned preference client. */
export interface GlobalPreferenceClientOptions {
  /** Desktop main-process port; omitted for a browser-only build. */
  readonly port?: SubscribableGlobalPreferencePort | undefined
  /** Renderer-local mirror and legacy source; omitted outside a browser. */
  readonly storage?: GlobalPreferenceStorage | undefined
  /** Keys whose values this renderer is ready to read and write through the port. */
  readonly keys?: readonly GlobalPreferenceKey[] | undefined
}

/** Observable client face used by the Magua plugin assembly. */
export interface GlobalPreferenceClient {
  /** @returns the last committed snapshot, or revision 0 before hydration. */
  snapshot(): GlobalPreferenceSnapshot
  /** @returns the hydrated snapshot after optional one-time legacy import and local mirroring. */
  hydrate(): Promise<GlobalPreferenceSnapshot>
  /**
   * Update one allowlisted preference and mirror a successful snapshot.
   * @param key - adopted global preference key.
   * @param value - value to validate and persist.
   * @returns the Desktop or local-fallback result, including a receipt or rejection.
   */
  update(key: GlobalPreferenceKey, value: string): Promise<GlobalPreferenceUpdateResult>
  /** @param listener - called after each newly published committed snapshot. @returns unsubscribe. */
  subscribe(listener: (snapshot: GlobalPreferenceSnapshot) => void): () => void
  /** Detach the main-process subscription and release listeners. */
  dispose(): void
}

/**
 * Read the origin-scoped preload bridge without creating one in browser-only builds.
 * @returns the Desktop global preference API when this is a product window.
 */
export function desktopGlobalPreferencePort(): SubscribableGlobalPreferencePort | undefined {
  if (typeof window === 'undefined') return undefined
  const bridge = (window as Window & { dshDesktop?: { preferences?: SubscribableGlobalPreferencePort } })
    .dshDesktop?.preferences
  if (bridge === undefined || typeof bridge.read !== 'function' || typeof bridge.update !== 'function') return undefined
  return bridge
}

function emptySnapshot(): GlobalPreferenceSnapshot {
  return { schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION, revision: 0, values: {} }
}

function legacyValues(
  storage: GlobalPreferenceStorage | undefined,
  keys: readonly GlobalPreferenceKey[],
): GlobalPreferenceSnapshot['values'] {
  if (storage === undefined) return {}
  const values: Partial<Record<GlobalPreferenceKey, string>> = {}
  for (const key of keys) {
    let value: string | null
    try {
      value = storage.getItem(key)
    } catch {
      continue
    }
    if (value !== null && isValidGlobalPreferenceValue(key, value)) values[key] = value
  }
  return values
}

function sameSnapshot(left: GlobalPreferenceSnapshot, right: GlobalPreferenceSnapshot): boolean {
  if (left.revision !== right.revision) return false
  const leftKeys = Object.keys(left.values) as GlobalPreferenceKey[]
  const rightKeys = Object.keys(right.values) as GlobalPreferenceKey[]
  return leftKeys.length === rightKeys.length && leftKeys.every(key => left.values[key] === right.values[key])
}

/**
 * Create the renderer-side preference client. Desktop hydration imports valid
 * legacy values only when the shared document is still empty, then mirrors
 * adopted values into the current partition for synchronous local readers.
 * @param options - port, renderer storage, and adopted keys.
 * @returns a client whose writes are revision-checked by the port.
 */
export function createGlobalPreferenceClient(options: GlobalPreferenceClientOptions = {}): GlobalPreferenceClient {
  const { port, storage } = options
  const adopted = options.keys ?? GLOBAL_PREFERENCE_KEYS
  const listeners = new Set<(snapshot: GlobalPreferenceSnapshot) => void>()
  let snapshot = emptySnapshot()
  let hydration: Promise<GlobalPreferenceSnapshot> | undefined
  let detachPort: (() => void) | undefined
  let disposed = false
  let lastPublished = ''

  const mirror = (next: GlobalPreferenceSnapshot): void => {
    if (storage === undefined) return
    for (const key of adopted) {
      try {
        const value = next.values[key]
        // Missing global values are left alone so a legacy value outside the port's domain is never deleted.
        if (value !== undefined) storage.setItem(key, value)
      } catch (_mirrorUnavailable) {
        // The committed snapshot remains authoritative; local sync readers may stay stale until the next hydration.
      }
    }
  }

  const publish = (next: GlobalPreferenceSnapshot): void => {
    if (disposed || next.revision < snapshot.revision || sameSnapshot(next, snapshot) && lastPublished !== '') return
    const serialized = JSON.stringify(next)
    snapshot = next
    mirror(next)
    if (serialized === lastPublished) return
    lastPublished = serialized
    for (const listener of [...listeners]) listener(next)
  }

  const attach = (): void => {
    if (disposed || detachPort !== undefined || port?.subscribe === undefined) return
    detachPort = port.subscribe((incoming) => {
      const checked = parseGlobalPreferenceDocument(incoming)
      if (checked !== null) publish(checked)
    })
  }

  const hydrate = (): Promise<GlobalPreferenceSnapshot> => {
    if (hydration !== undefined) return hydration
    hydration = (async (): Promise<GlobalPreferenceSnapshot> => {
      if (port === undefined) {
        const local: GlobalPreferenceSnapshot = {
          schemaVersion: GLOBAL_PREFERENCE_SCHEMA_VERSION,
          revision: 0,
          values: legacyValues(storage, adopted),
        }
        publish(local)
        return snapshot
      }
      // Subscribe before the first await so a commit that lands between the last
      // migration write and the end of hydration cannot be missed.
      attach()
      let latest = parseGlobalPreferenceDocument(await port.read())
      if (latest === null) throw new Error('global preferences: invalid snapshot from Desktop')
      if (latest.revision === 0 && Object.keys(latest.values).length === 0) {
        const legacy = legacyValues(storage, adopted)
        for (const key of adopted) {
          const value = legacy[key]
          if (value === undefined) continue
          const result = await port.update({ key, value, expectedRevision: latest.revision })
          if (result.ok) {
            latest = result.snapshot
            continue
          }
          if (result.reason === 'revision-mismatch' && result.snapshot !== null) {
            latest = result.snapshot
            break
          }
          throw new Error(`global preferences: legacy value for ${key} was rejected (${result.reason})`)
        }
      }
      publish(latest)
      return snapshot
    })().catch((error: unknown) => {
      hydration = undefined
      throw error
    })
    return hydration
  }

  return {
    snapshot: () => snapshot,
    hydrate,
    async update(key, value) {
      if (port === undefined) {
        const result = planGlobalPreferenceUpdate(snapshot, { key, value, expectedRevision: snapshot.revision })
        if (result.ok) publish(result.snapshot)
        return result
      }
      await hydrate()
      const result = await port.update({ key, value, expectedRevision: snapshot.revision })
      if (result.snapshot !== null) {
        const checked = parseGlobalPreferenceDocument(result.snapshot)
        if (checked === null) throw new Error('global preferences: invalid snapshot from Desktop')
        if (checked.revision > snapshot.revision) publish(checked)
      }
      return result
    },
    subscribe(listener) {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    dispose() {
      disposed = true
      detachPort?.()
      detachPort = undefined
      listeners.clear()
    },
  }
}
