/** Opt-in desktop workspace bootstrap: load or create four mode manifests. */
import { join } from 'node:path'
import { WorkspaceRegistry } from '@magua/workspace-core'
import type { ModeId, WorkspaceManifest } from '@magua/workspace-core'

/** Modes created by the first explicit workspace setup. */
export const DEFAULT_WORKSPACE_MODES: readonly ModeId[] = ['novel', 'fanfic', 'roleplay', 'creative']

/** Result of desktop workspace bootstrap. */
export interface WorkspaceBootstrap {
  /** Registry rooted at the supplied directory. */
  readonly registry: WorkspaceRegistry
  /** All validated manifests, in registry order. */
  readonly manifests: readonly WorkspaceManifest[]
  /** Active workspace, when one exists. */
  readonly active: WorkspaceManifest | undefined
}

/**
 * Load the desktop workspace registry. No directory, manifest or index is
 * written unless `create` is true and the registry is empty.
 * @param options - root, profile id and optional creation/active selection.
 * @returns loaded manifests and the active one.
 */
export async function bootstrapWorkspaces(options: {
  readonly root: string
  readonly profileId: string
  readonly syntax?: 'win32' | 'posix'
  readonly create?: boolean
  /** Reject a missing or incomplete registry before any shared Host may start. */
  readonly requireIsolation?: boolean
  readonly activeId?: string
  readonly modes?: readonly ModeId[]
}): Promise<WorkspaceBootstrap> {
  const registry = new WorkspaceRegistry({
    root: options.root,
    profileId: options.profileId,
    ...(options.syntax === undefined ? {} : { syntax: options.syntax }),
  })
  let manifests = await registry.load()
  if (manifests.length === 0 && options.create === true) {
    for (const mode of options.modes ?? DEFAULT_WORKSPACE_MODES) {
      const base = join(options.root, 'workspaces', `ws-${mode}`)
      await registry.create(mode, {
        library: join(base, 'library'),
        tasks: join(base, 'tasks'),
        backups: join(base, 'backups'),
      }, mode)
    }
    manifests = await registry.load()
  }
  if (options.requireIsolation && DEFAULT_WORKSPACE_MODES.some(mode =>
    !manifests.some(item => item.modeId === mode && item.status !== 'disabled'))) {
    throw new Error('Magua Desktop 工作区注册表不完整。已停止启动并保留原数据，请从备份恢复。')
  }
  const requested = options.activeId?.trim()
  if (requested !== undefined && requested !== '') {
    if (!manifests.some(item => item.workspaceId === requested && item.status !== 'disabled')) {
      throw new Error(`workspace is not registered: ${requested}`)
    }
    await registry.setActive(requested)
  }
  let active = await registry.active()
  if ((active === undefined || active.status === 'disabled') && manifests.length > 0) {
    const enabled = manifests.filter(item=>item.status !== 'disabled')
    const fallback = enabled.find(item => item.workspaceId === 'ws-novel') ?? enabled[0]
    if (!fallback) throw new Error('No enabled workspace')
    if (fallback !== undefined) {
      await registry.setActive(fallback.workspaceId)
      active = fallback
    }
  }
  return { registry, manifests, active }
}
