/** Electron Main's entry to Desktop shared textures, with one presenter and channel per Host instance. */
import type { BrowserWindow } from 'electron'
import type { DesktopHostChannel } from '../host-process.ts'
import { createSharedTextureChannel } from './channel.ts'
import { loadSharedTextureIngressBindings, sharedTextureHopAddonPath, sharedTextureIngressAddonPath } from './ingress.ts'
import { DesktopSharedTexturePresenter, type SharedTextureResetOptions } from './presenter.ts'

/** One Host instance's exclusive shared-texture binding to its workspace. */
export interface DesktopSharedTextureHostBinding {
  /** Workspace whose Host owns this channel and frame admission. */
  readonly workspaceId: string
  /** Monotonic identity of this Host instance, independent of process ids. */
  readonly instanceId: number
  /** IPC channel attached only to this Host process. */
  readonly channel: DesktopHostChannel
  /** Let this Host's frames reach the renderer after its workspace becomes active. */
  activate(): void
  /** Revoke the binding and close its ingress; repeated calls share one completion. */
  dispose(): Promise<void>
}

interface HostBindingRecord extends DesktopSharedTextureHostBinding {
  readonly presenter: DesktopSharedTexturePresenter
}

/** Shared textures for the product window, as Electron Main wires them. */
export interface DesktopSharedTextures {
  /** Channel for the single-Host application mode. */
  readonly channel: DesktopHostChannel
  /**
   * Create a fresh channel and presenter for one workspace Host instance. A prior
   * binding for the same workspace is revoked before the new one is returned;
   * the new binding stays inactive until its workspace is published active.
   * @param workspaceId - Workspace id owning this Host.
   * @returns the instance-bound channel and its lifecycle operations.
   */
  bindHost(workspaceId: string): DesktopSharedTextureHostBinding
  /**
   * Window-level cleanup after a committed cross-document navigation, renderer
   * or GPU loss, or window closure; every Host presenter settles its sent
   * textures as invalidated, while each ingress stays with its Host.
   * @param options - Pass `gpuProcessGone` after Chromium's GPU process exited, so the next adapter query reads the
   *   compositor's adapter again.
   * @returns Completion after pending operations settle.
   */
  reset(options?: SharedTextureResetOptions): Promise<void>
  /**
   * Global teardown after every Host has stopped: all presenter cleanup. The
   * single-Host channel remains reusable; workspace channels are revoked so
   * they cannot reopen after global teardown.
   * @returns Completion of every presenter's cleanup.
   */
  dispose(): Promise<void>
  /**
   * Apply the product renderer's import result for a sent texture; call only for messages from the product main frame.
   * @param id - Presentation identifier issued by the shared receipt allocator.
   * @param result - The renderer's unvalidated report.
   */
  rendererImported(id: number, result: unknown): void
  /**
   * Record that the product renderer released a sent texture; call only for messages from the product main frame.
   * @param id - Presentation identifier issued by the shared receipt allocator.
   */
  rendererReleased(id: number): void
}

/**
 * Create Main's shared textures for the product window. Workspace Hosts each
 * get their own presenter, ingress and IPC channel; only the Host instance
 * whose workspace is active can submit frames to the common renderer.
 * @param appPath - Application directory holding `lib/native`; ingress addons load lazily.
 * @param window - Current product window, or undefined while none exists.
 * @returns The Host channels and the cleanup operations.
 */
export function createDesktopSharedTextures(appPath: string, window: () => BrowserWindow | undefined): DesktopSharedTextures {
  const hopAddon = sharedTextureHopAddonPath(appPath)
  const loadIngress = (): ReturnType<typeof loadSharedTextureIngressBindings> =>
    loadSharedTextureIngressBindings(sharedTextureIngressAddonPath(appPath))
  let nextInstance = 0
  let nextReceipt = 0
  let activeInstance: number | undefined
  const bindings = new Map<number, HostBindingRecord>()
  const latestByWorkspace = new Map<string, number>()

  const createBinding = (workspaceId: string, alwaysActive: boolean): HostBindingRecord => {
    const instanceId = ++nextInstance
    let revoked = false
    let disposing: Promise<void> | undefined
    const presenter = new DesktopSharedTexturePresenter(window, hopAddon, loadIngress, {
      allocateReceipt: () => ++nextReceipt,
      isActive: () => !revoked && (alwaysActive || activeInstance === instanceId),
    })
    const channel = createSharedTextureChannel((request, host) => {
      if (revoked) throw new Error('Shared-texture Host binding is no longer current')
      return presenter.request(request, host)
    }, { workspaceId, instanceId })
    const binding: HostBindingRecord = {
      workspaceId,
      instanceId,
      channel,
      presenter,
      activate() {
        if (revoked) throw new Error('Shared-texture Host binding is no longer current')
        if (!alwaysActive) activeInstance = instanceId
      },
      dispose() {
        if (disposing !== undefined) return disposing
        revoked = true
        if (!alwaysActive) {
          if (activeInstance === instanceId) activeInstance = undefined
          if (latestByWorkspace.get(workspaceId) === instanceId) latestByWorkspace.delete(workspaceId)
        }
        bindings.delete(instanceId)
        disposing = presenter.dispose()
        return disposing
      },
    }
    bindings.set(instanceId, binding)
    if (!alwaysActive) latestByWorkspace.set(workspaceId, instanceId)
    return binding
  }

  const single = createBinding('single', true)
  return {
    channel: single.channel,
    bindHost(workspaceId) {
      const previousId = latestByWorkspace.get(workspaceId)
      if (previousId !== undefined) {
        const previous = bindings.get(previousId)
        if (previous !== undefined) {
          void previous.dispose().catch((error: unknown) => {
            console.error('Shared-texture Host binding cleanup failed', error)
          })
        }
      }
      return createBinding(workspaceId, false)
    },
    async reset(options: SharedTextureResetOptions = {}) {
      await Promise.all([...bindings.values()].map(binding => binding.presenter.reset(options)))
    },
    async dispose() {
      await Promise.all([...bindings.values()].map(binding =>
        binding === single ? binding.presenter.dispose() : binding.dispose()))
    },
    rendererImported(id, result) {
      for (const binding of bindings.values()) binding.presenter.rendererImported(id, result)
    },
    rendererReleased(id) {
      for (const binding of bindings.values()) binding.presenter.rendererReleased(id)
    },
  }
}
