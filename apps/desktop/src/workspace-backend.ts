/**
 * Desktop-side workspace lifecycle over `WorkspaceRuntimeManager`.
 *
 * The manager owns one Host per workspace and starts them on demand. This
 * adapter exposes the small surface the Electron main process already expects
 * (`state`, `host`, `start`, `stop`, `close`) plus a main-window switch that
 * prepares the target profile, activates its Host, and only then publishes it.
 * Old hosts stay running so switching back does not cold-start them; quitting
 * stops every host.
 * @module magua-desktop/workspace-backend
 */

import { WorkspaceActivationStaleError, WorkspaceRuntimeManager } from '@magua/workspace-core'
import type { WorkspaceManifest, WorkspaceRuntimeStatus } from '@magua/workspace-core'
import { desktopErrorState } from './startup-error.ts'
import type { DesktopBackendState } from './backend-controller.ts'

/** One workspace row for a menu or status surface. */
export interface DesktopWorkspaceEntry {
  /** Workspace id. */
  readonly id: string
  /** Display name from the manifest. */
  readonly label: string
  /** Whether this workspace is the published active one. */
  readonly active: boolean
  /** Current Host lifecycle state. */
  readonly status: WorkspaceRuntimeStatus
}

/** Options for {@link DesktopWorkspaceBackend}. */
export interface DesktopWorkspaceBackendOptions<Ready, Host> {
  /** Every loaded workspace manifest. */
  readonly manifests: readonly WorkspaceManifest[]
  /** Registry active workspace id at startup. */
  readonly initialActiveId: string
  /** Runtime lifecycle manager shared with the Host factory. */
  readonly manager: WorkspaceRuntimeManager<Ready>
  /** Resolve one workspace's Host process from the factory's live map. */
  readonly hostFor: (workspaceId: string) => Host | undefined
  /** Prepare one workspace's profile before its Host may start. */
  readonly prepare: (workspaceId: string) => Promise<void>
  /** Publish one ready Host: connection URL, cookies, boot injections, account bridge. */
  readonly activate: (workspaceId: string, ready: Ready, host: Host | undefined) => Promise<void> | void
  /** Called after the active pointer changes. */
  readonly onActiveChange?: (workspaceId: string) => void
  /** Called when an active Host fails after readiness. */
  readonly onFailure?: (workspaceId: string, error: Error) => void
}

/** One error state: rendered message plus the original failure. */
function errorState(failure: unknown): DesktopBackendState {
  return { ...desktopErrorState(failure), failure }
}

/**
 * Own the active workspace and the Host pool. The active pointer only moves
 * after the target Host is ready and its activation callback succeeded; a
 * failed switch leaves the previous active workspace and Host untouched.
 */
export class DesktopWorkspaceBackend<Ready, Host> {
  readonly #manifests: ReadonlyMap<string, WorkspaceManifest>
  readonly #manager: WorkspaceRuntimeManager<Ready>
  readonly #hostFor: (workspaceId: string) => Host | undefined
  readonly #prepare: (workspaceId: string) => Promise<void>
  readonly #activate: (workspaceId: string, ready: Ready, host: Host | undefined) => Promise<void> | void
  readonly #onActiveChange: ((workspaceId: string) => void) | undefined
  readonly #onFailure: ((workspaceId: string, error: Error) => void) | undefined
  #activeId: string
  #state: DesktopBackendState = { phase: 'starting' }
  #sequence = 0
  #starting: Promise<void> | undefined
  readonly #switches = new Set<Promise<void>>()
  #closed = false

  constructor(options: DesktopWorkspaceBackendOptions<Ready, Host>) {
    this.#manifests = new Map(options.manifests.map(manifest => [manifest.workspaceId, manifest]))
    if (!this.#manifests.has(options.initialActiveId)) {
      throw new Error(`desktop workspace backend: active workspace is not registered: ${options.initialActiveId}`)
    }
    this.#manager = options.manager
    this.#hostFor = options.hostFor
    this.#prepare = options.prepare
    this.#activate = options.activate
    this.#onActiveChange = options.onActiveChange
    this.#onFailure = options.onFailure
    this.#activeId = options.initialActiveId
  }

  /** Current startup/readiness state. */
  get state(): DesktopBackendState {
    return this.#state
  }

  /** Active workspace id. */
  get activeId(): string {
    return this.#activeId
  }

  /** Active Host process while ready; absent during startup and teardown. */
  get host(): Host | undefined {
    return this.#state.phase === 'ready' ? this.#hostFor(this.#activeId) : undefined
  }

  /** Monotonic manager activation id (for stale-response checks in callers). */
  get activationId(): number {
    return this.#manager.activationId()
  }

  /** Every known workspace with its Host lifecycle state. */
  list(): DesktopWorkspaceEntry[] {
    return [...this.#manifests.values()].map(manifest => ({
      id: manifest.workspaceId,
      label: manifest.displayName,
      active: manifest.workspaceId === this.#activeId,
      status: this.#manager.snapshot(manifest.workspaceId).status,
    }))
  }

  /**
   * Prepare and start the active workspace. Concurrent calls share one start.
   * @returns completion after the active Host is ready and published.
   */
  start(): Promise<void> {
    if (this.#closed) return Promise.reject(new Error('desktop workspace backend is closed'))
    if (this.#state.phase === 'ready') return Promise.resolve()
    this.#starting ??= this.#startInitial().finally(() => { this.#starting = undefined })
    return this.#starting
  }

  async #startInitial(): Promise<void> {
    const workspaceId = this.#activeId
    try {
      await this.#prepare(workspaceId)
      if (this.#closed) throw new Error('desktop workspace backend is closed')
      await this.#manager.activate(this.#manifest(workspaceId), async (value) => {
        await this.#activate(workspaceId, value, this.#hostFor(workspaceId))
      })
      // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- close can race the await.
      if (this.#closed) {
        await this.#manager.stop(workspaceId).catch(() => undefined)
        throw new Error('desktop workspace backend is closed')
      }
      this.#state = { phase: 'ready' }
    } catch (error) {
      this.#state = errorState(error)
      throw error
    }
  }

  /**
   * Switch the published active workspace without restarting the application.
   * The target Host starts on demand; the previous Host stays running. A stale
   * switch (a newer one started first) resolves without changing the active
   * pointer; a failed target leaves the previous active workspace untouched.
   * @param workspaceId - registered target workspace.
   * @returns completion after the new Host is published.
   */
  async switchWorkspace(workspaceId: string): Promise<void> {
    const task = this.#switchWorkspace(workspaceId)
    this.#switches.add(task)
    try {
      await task
    } finally {
      this.#switches.delete(task)
    }
  }

  async #switchWorkspace(workspaceId: string): Promise<void> {
    if (this.#closed) throw new Error('desktop workspace backend is closed')
    if (workspaceId === this.#activeId && this.#state.phase === 'ready') return
    const manifest = this.#manifest(workspaceId)
    const sequence = ++this.#sequence
    try {
      await this.#prepare(workspaceId)
      if (sequence !== this.#sequence) return
      await this.#manager.activate(manifest, async (value) => {
        if (sequence !== this.#sequence) throw new WorkspaceActivationStaleError(workspaceId)
        await this.#activate(workspaceId, value, this.#hostFor(workspaceId))
      })
      if (sequence !== this.#sequence) throw new WorkspaceActivationStaleError(workspaceId)
      this.#activeId = workspaceId
      this.#state = { phase: 'ready' }
      this.#onActiveChange?.(workspaceId)
    } catch (error) {
      if (error instanceof WorkspaceActivationStaleError) return
      // A failed switch keeps the previous active host and readiness. The
      // caller decides how to report it; the manager isolates the failure.
      throw error
    }
  }

  /**
   * Mark the active Host as failed after its readiness. The Host is stopped and
   * the backend publishes an error; other workspaces remain available.
   * @param workspaceId - failed workspace.
   * @param error - failure routed from the Host process.
   */
  hostFailed(workspaceId: string, error: Error): void {
    if (workspaceId !== this.#activeId) {
      void this.#manager.stop(workspaceId).catch(() => undefined)
      this.#onFailure?.(workspaceId, error)
      return
    }
    this.#state = { ...desktopErrorState(error), failure: error }
    void this.#manager.stop(workspaceId).catch(() => undefined)
    this.#onFailure?.(workspaceId, error)
  }

  /**
   * Stop every started Host and clear the active pointer. Another `start` can
   * run after this settles.
   * @returns completion after every Host stopped.
   */
  async stop(): Promise<void> {
    this.#sequence += 1
    await this.#manager.stopAll()
    this.#state = { phase: 'starting' }
  }

  /** Permanently stop every Host; later starts and switches are rejected. */
  async close(): Promise<void> {
    if (this.#closed) return
    this.#closed = true
    this.#sequence += 1
    await Promise.allSettled([...this.#switches])
    await this.#starting?.catch(() => undefined)
    await this.#manager.stopAll()
    this.#state = { phase: 'starting' }
  }

  #manifest(workspaceId: string): WorkspaceManifest {
    const manifest = this.#manifests.get(workspaceId)
    if (manifest === undefined) throw new Error(`desktop workspace backend: workspace is not registered: ${workspaceId}`)
    return manifest
  }
}
