/** Per-workspace runtime lifecycle: start on demand, isolate failures, activate one. */
import { WorkspaceActivationStaleError } from './errors.ts'
import type { WorkspaceManifest } from './types.ts'

/** Lifecycle state of one workspace host. */
export type WorkspaceRuntimeStatus = 'stopped' | 'starting' | 'ready' | 'stopping' | 'failed'

/** One started workspace runtime. */
export interface WorkspaceRuntimeHost<T> {
  /** Start the host and return its connection handle. */
  start(): Promise<T>
  /** Stop the host and release its resources. */
  stop(): Promise<void>
}

/** Creates a host for one manifest. */
export interface WorkspaceRuntimeFactory<T> {
  /**
   * @param manifest - workspace that owns the host.
   * @returns a not-yet-started host.
   */
  create(manifest: WorkspaceManifest): WorkspaceRuntimeHost<T>
}

/** Point-in-time runtime state for one workspace. */
export interface WorkspaceRuntimeSnapshot<T> {
  /** Workspace id. */
  readonly workspaceId: string
  /** Current lifecycle state. */
  readonly status: WorkspaceRuntimeStatus
  /** Started handle while ready. */
  readonly value: T | undefined
  /** Last failure message. */
  readonly error: string | undefined
}

interface Entry<T> {
  readonly manifest: WorkspaceManifest
  readonly host: WorkspaceRuntimeHost<T>
  status: WorkspaceRuntimeStatus
  value: T | undefined
  error: string | undefined
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Own the lifecycle of one host per workspace.
 *
 * Starts are deduplicated per workspace, a failure in one workspace never
 * changes another, and `activate` only commits after the target is ready.
 * Stopping the active workspace clears the active pointer.
 */
export class WorkspaceRuntimeManager<T> {
  readonly #factory: WorkspaceRuntimeFactory<T>
  readonly #entries = new Map<string, Entry<T>>()
  readonly #starts = new Map<string, Promise<T>>()
  readonly #stops = new Map<string, Promise<void>>()
  #active: string | undefined
  #activation = 0

  /** @param factory - host factory, injected so tests and Desktop share one lifecycle. */
  constructor(factory: WorkspaceRuntimeFactory<T>) {
    this.#factory = factory
  }

  /** @returns the active workspace id, if one has been activated. */
  activeId(): string | undefined {
    return this.#active
  }

  /** @returns the monotonic id of the newest activation attempt. */
  activationId(): number {
    return this.#activation
  }

  /**
   * @param workspaceId - workspace id.
   * @returns its current state, or `stopped` when never started.
   */
  snapshot(workspaceId: string): WorkspaceRuntimeSnapshot<T> {
    const entry = this.#entries.get(workspaceId)
    return {
      workspaceId,
      status: entry?.status ?? 'stopped',
      value: entry?.value,
      error: entry?.error,
    }
  }

  /**
   * Start one workspace host. Concurrent calls share one start.
   * @param manifest - workspace to start.
   * @returns the started handle.
   */
  async start(manifest: WorkspaceManifest): Promise<T> {
    const running = this.#starts.get(manifest.workspaceId)
    if (running !== undefined) return running
    const existing = this.#entries.get(manifest.workspaceId)
    if (existing?.status === 'ready' && existing.value !== undefined) return existing.value
    if (existing?.status === 'starting') {
      const pending = this.#starts.get(manifest.workspaceId)
      if (pending !== undefined) return pending
    }

    const entry: Entry<T> = {
      manifest,
      host: this.#factory.create(manifest),
      status: 'starting',
      value: undefined,
      error: undefined,
    }
    this.#entries.set(manifest.workspaceId, entry)
    const start = Promise.resolve().then(async (): Promise<T> => {
      try {
        const value = await entry.host.start()
        entry.status = 'ready'
        entry.value = value
        entry.error = undefined
        return value
      } catch (error) {
        entry.status = 'failed'
        entry.value = undefined
        entry.error = messageOf(error)
        throw error
      } finally {
        this.#starts.delete(manifest.workspaceId)
      }
    })
    this.#starts.set(manifest.workspaceId, start)
    return start
  }

  /**
   * Stop one workspace host. A failed start is still cleaned up. Concurrent
   * calls share one stop; a cleanup failure keeps the workspace failed so a
   * later stop can retry it instead of reporting a stopped host.
   * @param workspaceId - workspace id.
   */
  async stop(workspaceId: string): Promise<void> {
    const inFlight = this.#stops.get(workspaceId)
    if (inFlight !== undefined) return inFlight
    const operation = this.#stopOnce(workspaceId)
    this.#stops.set(workspaceId, operation)
    try {
      await operation
    } finally {
      if (this.#stops.get(workspaceId) === operation) this.#stops.delete(workspaceId)
    }
  }

  async #stopOnce(workspaceId: string): Promise<void> {
    const entry = this.#entries.get(workspaceId)
    if (entry === undefined || entry.status === 'stopped') return
    if (entry.status === 'starting') {
      await this.#starts.get(workspaceId)?.catch(() => undefined)
    }
    entry.status = 'stopping'
    try {
      await entry.host.stop()
    } catch (error) {
      entry.status = 'failed'
      entry.error = messageOf(error)
      throw error
    }
    entry.status = 'stopped'
    entry.value = undefined
    if (this.#active === workspaceId) this.#active = undefined
  }

  /**
   * Start the target, run its publish callback, then make it active. A start
   * that finishes after a newer activation cannot become active, and a failed
   * publish leaves the previous active pointer untouched.
   * @param manifest - workspace to activate.
   * @param publish - optional side effect run after the target is ready.
   * @returns the started handle.
   * @throws `WorkspaceActivationStaleError` when a newer activation superseded this one.
   */
  async activate(manifest: WorkspaceManifest, publish?: (value: T) => Promise<void> | void): Promise<T> {
    const activation = ++this.#activation
    const value = await this.start(manifest)
    if (activation !== this.#activation) throw new WorkspaceActivationStaleError(manifest.workspaceId)
    if (publish !== undefined) {
      await publish(value)
      if (activation !== this.#activation) throw new WorkspaceActivationStaleError(manifest.workspaceId)
    }
    this.#active = manifest.workspaceId
    return value
  }

  /**
   * Stop every started host without changing the factory or manifests.
   */
  async stopAll(): Promise<void> {
    await Promise.all([...this.#entries.keys()].map(async id => this.stop(id)))
  }

  /** @returns every workspace this manager has seen, in insertion order. */
  list(): WorkspaceRuntimeSnapshot<T>[] {
    return [...this.#entries.values()].map(entry => ({
      workspaceId: entry.manifest.workspaceId,
      status: entry.status,
      value: entry.value,
      error: entry.error,
    }))
  }
}
