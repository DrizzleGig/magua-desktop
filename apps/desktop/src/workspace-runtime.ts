/** Desktop adapter from a workspace manifest to one isolated DSH Host process. */
import { lstat, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { withFileLock, writeFileAtomic } from '@deepseek-ai/dsh-atomic-write'
import { isMap, isScalar, isSeq, parseDocument, type YAMLSeq } from 'yaml'
import type { WorkspaceManifest, WorkspaceRuntimeFactory, WorkspaceRuntimeHost } from '@magua/workspace-core'
import { presetForMode, WORKSPACE_HOST_IDENTITY_FILE, workspaceHostIdentity } from '@magua/workspace-core'
import { DesktopHostProcess, type DesktopHostIsolation, type DesktopHostProcessOptions, type DesktopHostReady } from './host-process.ts'

/** Filesystem locations derived for one workspace runtime. */
export interface DesktopWorkspacePaths {
  /** Per-workspace Harness home. */
  readonly dshHome: string
  /** Profile directory below that home. */
  readonly profile: string
  /** Host working directory and DSH default workspace. */
  readonly cwd: string
  /** Per-workspace APPDATA value for legacy Magua state. */
  readonly appData: string
  /** Documents-directory override that makes DSH create its default workspace here. */
  readonly documentsDirectory: string
}

/**
 * @param workspacesRoot - root containing `workspaces/<id>/`.
 * @param manifest - validated workspace manifest.
 * @returns every path the Desktop Host needs for that workspace.
 */
export function resolveDesktopWorkspacePaths(workspacesRoot: string, manifest: WorkspaceManifest): DesktopWorkspacePaths {
  const base = join(workspacesRoot, 'workspaces', manifest.workspaceId)
  const dshHome = join(base, 'dsh-home')
  return {
    dshHome,
    profile: join(dshHome, 'profiles', manifest.runtime.profile),
    cwd: join(base, 'deepseek-harness', 'default-workspace'),
    appData: join(base, 'appdata'),
    documentsDirectory: base,
  }
}

function hostTempDirectory(paths: DesktopWorkspacePaths): string {
  return join(paths.documentsDirectory, 'host-temp')
}

/**
 * Restricted Windows Hosts cannot rely on permissions inherited by the system
 * temp directory. Keep Electron extraction and spill files inside their fence.
 * @param paths - Paths of the verified, already fenced workspace.
 */
export async function prepareWorkspaceHostTemp(paths: DesktopWorkspacePaths): Promise<void> {
  const directory = hostTempDirectory(paths)
  try {
    await mkdir(directory)
  } catch (error: unknown) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  const entry = await lstat(directory)
  if (!entry.isDirectory() || entry.isSymbolicLink()) throw new Error('Magua: invalid workspace temporary directory')
}

const WORKSPACE_CONTROLLER_MARKER = '# Magua: workspace default directory'
const WORKSPACE_READ_FENCE_MARKER = '# Magua: cross-workspace read fence'
const WORKSPACE_SANDBOX_FENCE_MARKER = '# Magua: Windows workspace read fence'
const WORKSPACE_LIBRARY_MARKER = '# Magua: workspace novel library'

/** One selectable workspace in the Desktop tray menu. */
export interface WorkspaceMenuItem {
  readonly id: string
  readonly label: string
  readonly active: boolean
}

/**
 * @param manifests - loaded workspace manifests.
 * @param activeId - currently active workspace id.
 * @returns menu entries in registry order with the active flag.
 */
export function workspaceMenuEntries(
  manifests: readonly WorkspaceManifest[],
  activeId: string | undefined,
): WorkspaceMenuItem[] {
  return manifests.map(manifest => ({
    id: manifest.workspaceId,
    label: manifest.displayName,
    active: manifest.workspaceId === activeId,
  }))
}

/** One Desktop-owned entry in the profile patch layer. */
interface PatchEntrySpec {
  /** Loader entry id to update or append. */
  readonly id: string
  /** Comment placed before a newly appended entry. */
  readonly comment: string
  /** Config keys owned by Desktop; other keys in the entry are preserved. */
  readonly config: Readonly<Record<string, unknown>>
}

/**
 * Update one YAML patch entry by id under an atomic, locked rewrite. Other
 * entries, comments, and unrelated config keys are preserved; duplicate entries
 * with the same id collapse into the first one so a second prepare cannot
 * create a second `novel-host` entry.
 * @param profileDir - profile directory prepared by DesktopProjectManager.
 * @param specs - entry ids, marker comments, and owned config keys.
 */
async function ensurePatchEntry(profileDir: string, ...specs: PatchEntrySpec[]): Promise<void> {
  const patch = join(profileDir, 'cordis.patch.yml')
  await withFileLock(patch, async () => {
    const content = await readFile(patch, 'utf8')
    const doc = parseDocument(content.trim() === '' ? '[]' : content)
    if (doc.errors.length > 0) throw new Error(`invalid cordis.patch.yml: ${doc.errors[0]?.message ?? 'parse error'}`)
    if (doc.contents === null) doc.contents = doc.createNode([]) as NonNullable<typeof doc.contents>
    if (!isSeq(doc.contents)) throw new Error('cordis.patch.yml must be a YAML sequence')
    const sequence: YAMLSeq = doc.contents
    sequence.flow = false
    for (const spec of specs) {
      const matching: number[] = []
      for (const [index, item] of sequence.items.entries()) {
        const id = isMap(item) ? item.get('id', true) : undefined
        if (isScalar(id) && id.value === spec.id) matching.push(index)
      }
      const first = matching[0]
      if (first === undefined) {
        const node = doc.createNode({ id: spec.id, config: spec.config })
        if (isMap(node)) node.commentBefore = ` ${spec.comment.replace(/^#\s*/, '')}`
        sequence.add(node)
      } else {
        for (const [key, value] of Object.entries(spec.config)) {
          doc.setIn([first, 'config', key], value)
        }
      }
      for (const index of matching.slice(1).reverse()) sequence.items.splice(index, 1)
    }
    if (doc.toString() === content) return
    const mode = (await stat(patch)).mode & 0o777
    await writeFileAtomic(patch, doc.toString(), { mode: mode === 0 ? 0o644 : mode })
  })
}

/**
 * Append the workspace-controller override that makes the first-use DSH
 * workspace resolve inside this workspace instead of the shared Documents
 * directory.
 * @param profileDir - profile directory prepared by DesktopProjectManager.
 * @param documentsDirectory - per-workspace documents override.
 */
export async function ensureWorkspaceDocumentsDirectory(profileDir: string, documentsDirectory: string): Promise<void> {
  await ensurePatchEntry(profileDir, {
    id: 'workspace-controller',
    comment: WORKSPACE_CONTROLLER_MARKER,
    config: { documentsDirectory },
  })
}

/**
 * Deny content reads under the other workspace bases. The graph is static for
 * the Host lifetime; explicit cross-mode reads need a separate confirmed path.
 * @param profileDir - profile directory prepared by DesktopProjectManager.
 * @param forbiddenReadRoots - absolute other-workspace roots.
 */
export async function ensureWorkspaceReadFence(
  profileDir: string,
  forbiddenReadRoots: readonly string[],
): Promise<void> {
  await ensurePatchEntry(profileDir, {
    id: 'fs-sandbox',
    comment: WORKSPACE_READ_FENCE_MARKER,
    config: { forbiddenReadRoots: [...forbiddenReadRoots] },
  })
}

/**
 * Put this workspace's deny-only fence SID into the `sandbox-local` config.
 * The Windows ACL runner then creates a read-fenced token whose restricting
 * list carries the fence SID, so the other workspace roots' deny-all ACEs
 * match. The profile patch is rewritten when the SID changes (a renamed
 * workspace derives a new SID); the Desktop bootstrap has already applied the
 * matching ACLs.
 * @param profileDir - profile directory prepared by DesktopProjectManager.
 * @param fenceSid - the canonical workspace root's derived fence SID.
 */
export async function ensureWorkspaceSandboxFence(profileDir: string, fenceSid: string): Promise<void> {
  await ensurePatchEntry(profileDir, {
    id: 'sandbox',
    comment: WORKSPACE_SANDBOX_FENCE_MARKER,
    config: { windowsAclFenceSid: fenceSid },
  })
}

/**
 * Point the novel service at this workspace's manifest library root. The
 * service creates and opens it during Host startup; no legacy library is
 * copied or migrated.
 * @param profileDir - profile directory prepared by DesktopProjectManager.
 * @param libraryRoot - absolute library root from the workspace manifest.
 * @param backupRoot - absolute backup root from the workspace manifest.
 * @param tasksRoot - absolute task and budget root from the workspace manifest.
 * @param workspacePreset - fixed agent preset for this managed workspace; omitted for legacy callers.
 */
export async function ensureWorkspaceNovelLibrary(
  profileDir: string,
  libraryRoot: string,
  backupRoot: string,
  tasksRoot: string,
  workspacePreset?: string,
): Promise<void> {
  const preset = workspacePreset?.trim() ?? ''
  await ensurePatchEntry(profileDir, {
    id: 'novel-host',
    comment: WORKSPACE_LIBRARY_MARKER,
    config: { libraryRoot, backupRoot, tasksRoot, ...(preset === '' ? {} : { workspacePreset: preset }) },
  }, {
    id: 'plugin-package-inventory-deepseek',
    comment: 'Magua keeps installed package inventories on this device.',
    config: { enabled: false },
  }, {
    id: 'session-log-deepseek',
    comment: 'Magua does not attach a separate session log to model requests.',
    config: { enabled: false },
  })
}

/** Options for the Desktop host factory. */
export interface DesktopWorkspaceRuntimeOptions {
  /** Root containing the registry and per-workspace directories. */
  readonly workspacesRoot: string
  /** Electron executable used in Node mode. */
  readonly node: string
  /** Immutable runtime directory containing `@deepseek-ai/dsh-desktop-host`. */
  readonly runtimeDir: string
  /** Bundled primary runtime payload. */
  readonly primaryRuntime: string
  /** Environment inherited by every workspace before its overrides. */
  readonly environment: NodeJS.ProcessEnv
  /** Desktop client version reported to the Host. */
  readonly clientVersion: string
  /** Development inspector port for the Host process, when enabled. */
  readonly inspectPort?: number
  /** Bundled pnpm entry and Node launcher. */
  readonly packageManager?: { readonly pnpm: string; readonly nodeBin: string }
  /** Frame receiver path shared by Desktop windows. */
  readonly frameReceiverPath?: string
  /** Shared-texture channels. */
  readonly channels?: DesktopHostProcessOptions['channels']
  /** First unexpected child failure. */
  readonly onFailure?: (error: Error) => void
  /** Platform session updates. */
  readonly onPlatformSession?: DesktopHostProcessOptions['onPlatformSession']
  /** Plugin operation diagnostics. */
  readonly onPluginOperation?: DesktopHostProcessOptions['onPluginOperation']
  /**
   * Windows restricted-token launcher for one workspace, or undefined to run
   * the Host directly. The Desktop resolves the launcher and the workspace's
   * deny-only fence once, then this factory attaches them per manifest.
   */
  readonly isolationFor?: (manifest: WorkspaceManifest) => DesktopHostIsolation | undefined
  /** Host constructor, injected for tests. */
  readonly hostFactory?: (
    node: string,
    runtimeDir: string,
    projectDir: string,
    options: DesktopHostProcessOptions,
  ) => WorkspaceRuntimeHost<DesktopHostReady>
}

/**
 * Write the Host identity record the workspace profile must satisfy on start.
 * The Host receives the same identity on its command line and refuses a
 * profile whose mode/preset/capabilities disagree.
 * @param profileDir - workspace profile directory.
 * @param workspaceId - registry workspace id.
 * @param modeId - product mode owning the workspace.
 */
export async function ensureWorkspaceHostIdentity(
  profileDir: string,
  workspaceId: string,
  modeId: WorkspaceManifest['modeId'],
): Promise<void> {
  const identity = workspaceHostIdentity(workspaceId, modeId)
  await writeFile(join(profileDir, WORKSPACE_HOST_IDENTITY_FILE), `${JSON.stringify(identity, null, 2)}\n`, 'utf8')
}

/**
 * Build a `WorkspaceRuntimeHost` factory that gives every workspace its own
 * `DSH_HOME`, profile, cwd and APPDATA while sharing the immutable runtime.
 * @param options - Desktop resources and callbacks.
 * @returns a factory usable by `WorkspaceRuntimeManager`.
 */
export function createDesktopWorkspaceRuntimeFactory(
  options: DesktopWorkspaceRuntimeOptions,
): WorkspaceRuntimeFactory<DesktopHostReady> {
  const createHost = options.hostFactory ?? ((node, runtimeDir, projectDir, hostOptions) =>
    new DesktopHostProcess(node, runtimeDir, projectDir, hostOptions))
  return {
    create(manifest: WorkspaceManifest): WorkspaceRuntimeHost<DesktopHostReady> {
      const paths = resolveDesktopWorkspacePaths(options.workspacesRoot, manifest)
      const isolation = options.isolationFor?.(manifest)
      const temp = hostTempDirectory(paths)
      const host = createHost(options.node, options.runtimeDir, paths.profile, {
        environment: {
          ...options.environment,
          DSH_HOME: paths.dshHome,
          MAGUA_DESKTOP_CUA: manifest.modeId === 'creative' ? 'creative' : 'off',
          APPDATA: paths.appData,
          ...(isolation === undefined ? {} : { TEMP: temp, TMP: temp, TMPDIR: temp }),
          DSH_CLIENT_VERSION: options.clientVersion,
        },
        primaryRuntime: options.primaryRuntime,
        workspaceIdentity: {
          workspaceId: manifest.workspaceId,
          modeId: manifest.modeId,
          presetId: presetForMode(manifest.modeId),
        },
        ...(options.inspectPort === undefined ? {} : { inspectPort: options.inspectPort }),
        ...(options.packageManager === undefined ? {} : { packageManager: options.packageManager }),
        ...(options.frameReceiverPath === undefined ? {} : { frameReceiverPath: options.frameReceiverPath }),
        ...(options.channels === undefined ? {} : { channels: options.channels }),
        ...(options.onFailure === undefined ? {} : { onFailure: options.onFailure }),
        ...(options.onPlatformSession === undefined ? {} : { onPlatformSession: options.onPlatformSession }),
        ...(options.onPluginOperation === undefined ? {} : { onPluginOperation: options.onPluginOperation }),
        ...(isolation === undefined ? {} : { isolation }),
      })
      return {
        async start(): Promise<DesktopHostReady> {
          return host.start()
        },
        async stop(): Promise<void> {
          await host.stop()
        },
      }
    },
  }
}
