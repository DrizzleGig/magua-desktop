/**
 * Desktop-side materialization of the Windows cross-workspace deny fence.
 *
 * Each workspace root gets one inheritable deny-all ACE for every OTHER
 * workspace's fence SID. The Host token for a workspace carries only its own
 * fence SID, so the deny ACEs match foreign workspaces and never the user's
 * ordinary Desktop process. This module owns the workspace-set iteration and
 * canonicalization; the SID derivation and ACL write live in the packaged
 * runtime's `@deepseek-ai/dsh-sandbox-windows-acl`, loaded by absolute runtime
 * path so the Desktop bundle never depends on that package's skill/peer graph.
 * @module magua-desktop/workspace-read-fence
 */

import { mkdirSync, realpathSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type { WorkspaceManifest } from '@magua/workspace-core'
import { legacyWorkspacePartitionDirectories } from './renderer-storage.ts'
import type { RendererPartitionMigration } from './renderer-storage.ts'
import { assertRendererStorageRoot, assertWorkspaceDataRootCoverage } from './workspace-data-roots.ts'

/** Bounded startup-audit coverage for one workspace fence. */
export interface WorkspaceFenceVerification {
  /** Objects whose DACL shape was classified. */
  readonly auditedObjects: number
  /** Objects whose real open ran. */
  readonly checkedObjects: number
  /** Objects without a usable descriptor (unreadable or reparse point). */
  readonly skippedObjects: number
  /** Objects repaired with explicit deny ACEs and re-verified. */
  readonly repairedObjects: number
  /** Whether the walk proved the whole tree; only `complete` may start a Host. */
  readonly coverage: 'complete' | 'bounded' | 'incomplete'
}

/** Options for the bounded fence audit. */
export interface WorkspaceFenceVerifyOptions {
  /** Maximum objects per workspace. */
  readonly maxObjects?: number
  /** Wall-clock budget per workspace in milliseconds. */
  readonly deadlineMs?: number
  /** Repair objects that prove readable by adding explicit deny ACEs (default true for startup). */
  readonly repair?: boolean
}

/** ACL application seam, injected by tests. */
export type WorkspaceFenceApply = (
  workspaceRoot: string,
  deniedFenceSids: readonly string[],
  ownFenceSid?: string,
) => number

/** Effective-access verification seam, injected by tests. */
export type WorkspaceFenceVerify = (
  workspaceRoot: string,
  ownFenceSid: string,
  deniedFenceSids: readonly string[],
  options?: WorkspaceFenceVerifyOptions,
) => WorkspaceFenceVerification

/** Verify that every fence token is denied read on a shared directory. */
export type WorkspaceFenceDenyAllVerify = (
  root: string,
  fenceSids: readonly string[],
  options?: WorkspaceFenceVerifyOptions,
) => WorkspaceFenceVerification

/** One fenced shared directory (renderer storage). */
export interface RendererStorageFenceApplication {
  /** Canonical renderer storage root. */
  readonly root: string
  /** Number of deny ACEs the call added. */
  readonly applied: number
  /** Legacy partitions considered by the migration. */
  readonly migrations: readonly RendererPartitionMigration[]
  /** Bounded effective-access audit run after the ACL edit. */
  readonly verification: WorkspaceFenceVerification
}

/** One applied workspace fence, for startup logging and tests. */
export interface WorkspaceReadFenceApplication {
  /** Workspace whose root now denies the other fence SIDs. */
  readonly workspaceId: string
  /** Canonical workspace root the ACL edit targeted. */
  readonly workspaceRoot: string
  /** This workspace's own deny-only fence SID. */
  readonly fenceSid: string
  /** Number of deny ACEs the call added (0 when the fence already stood). */
  readonly applied: number
  /** Bounded effective-access audit run after the ACL edit. */
  readonly verification: WorkspaceFenceVerification
}

/** The runtime functions the Desktop needs from the packaged ACL package. */
export interface WorkspaceFenceModule {
  /** Add the user FullControl ACE and the other workspaces' deny ACEs. */
  readonly applyWorkspaceFence: WorkspaceFenceApply
  /** Derive one canonical workspace root's deny-only fence SID. */
  readonly workspaceFenceSid: (workspaceRoot: string) => string
  /** Evaluate the real read access a foreign fence token gets on the root and its children. */
  readonly verifyWorkspaceFence: WorkspaceFenceVerify
  /** Evaluate that every fence token is denied on a shared directory. */
  readonly verifyWorkspaceDeniedForAll: WorkspaceFenceDenyAllVerify
}

/** Options for {@link applyWorkspaceReadFences}. */
export interface ApplyWorkspaceReadFencesOptions {
  /** Platform gate; defaults to `process.platform`. */
  readonly platform?: NodeJS.Platform
  /** Loaded runtime module; required on Windows. */
  readonly module?: WorkspaceFenceModule
  /** Object/deadline budget for the effective-access audit. */
  readonly verifyOptions?: WorkspaceFenceVerifyOptions
}

/** Resolve one manifest's workspace root below the registry root. */
export function workspaceRootFor(workspacesRoot: string, manifest: WorkspaceManifest): string {
  return join(workspacesRoot, 'workspaces', manifest.workspaceId)
}

/**
 * Refuse an incomplete effective-access audit. A bounded walk leaves part of
 * the tree unproven, so the Desktop must not start a Host on it.
 * @param verification - report returned for the fenced root.
 * @param subject - label naming the audited location.
 * @throws Error when the audit budget stopped before the whole tree was covered.
 */
export function assertCompleteFenceAudit(verification: WorkspaceFenceVerification, subject: string): void {
  if (verification.coverage !== 'complete') {
    throw new Error(
      `desktop: ${subject} effective-access audit stopped early (${verification.coverage}; `
      + `audited ${String(verification.auditedObjects)}, probed ${String(verification.checkedObjects)}, `
      + `skipped ${String(verification.skippedObjects)}). Refusing to start a Host while access is unverified.`,
    )
  }
}

/**
 * Canonicalize one workspace root. The fence SID is derived from this exact
 * path, so the Host-side `windowsAclFenceSid` profile value and the ACL written
 * here must use the same spelling across restarts.
 * @param workspaceRoot - the registry-derived root.
 * @returns the existing directory's native canonical path.
 */
export function canonicalWorkspaceRoot(workspaceRoot: string): string {
  mkdirSync(workspaceRoot, { recursive: true })
  return realpathSync.native(workspaceRoot)
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * Load the packaged runtime's ACL module by absolute path. The Desktop bundle
 * deliberately does not import the package statically: electron-builder would
 * copy it (and its skill/peer dependencies) beside the app, where the runtime's
 * node_modules are not on its resolution path. The runtime directory already
 * carries the package and every peer it imports.
 * @param runtimeDir - the packaged DSH runtime (`resources/app.asar/dsh`).
 * @returns the validated fence, SID, and verification functions.
 */
export async function loadWorkspaceFenceModule(runtimeDir: string): Promise<WorkspaceFenceModule> {
  const modulePath = join(runtimeDir, 'node_modules', '@deepseek-ai', 'dsh-sandbox-windows-acl', 'lib', 'index.js')
  const imported: unknown = await import(pathToFileURL(modulePath).href)
  if (!isRecord(imported)
    || typeof imported.applyWorkspaceFence !== 'function'
    || typeof imported.workspaceFenceSid !== 'function'
    || typeof imported.verifyWorkspaceFence !== 'function'
    || typeof imported.verifyWorkspaceDeniedForAll !== 'function') {
    throw new Error(`desktop: packaged workspace fence module is incomplete: ${modulePath}`)
  }
  return {
    applyWorkspaceFence: imported.applyWorkspaceFence as WorkspaceFenceApply,
    workspaceFenceSid: imported.workspaceFenceSid as (workspaceRoot: string) => string,
    verifyWorkspaceFence: imported.verifyWorkspaceFence as WorkspaceFenceVerify,
    verifyWorkspaceDeniedForAll: imported.verifyWorkspaceDeniedForAll as WorkspaceFenceDenyAllVerify,
  }
}

/**
 * Apply every workspace's deny fence before a Host starts, then audit the real
 * access each foreign fence token gets. Windows only: other platforms have no
 * ACL fence, and the workspace Host runs unconfined there exactly as before. A
 * missing workspace root is created so a later Host cannot start against an
 * unfenced tree.
 *
 * Fail-closed: any native ACL or verification failure propagates, so the
 * Desktop reports a fatal startup error instead of starting a Host whose peers
 * are readable (through an explicit ACE or an inheritance-blocked child).
 * @param manifests - every loaded workspace manifest.
 * @param workspacesRoot - the registry root containing `workspaces/<id>/`.
 * @param options - platform gate, the loaded runtime module, and audit budget (tests inject).
 * @returns one application record per workspace; empty off Windows.
 */
export function applyWorkspaceReadFences(
  manifests: readonly WorkspaceManifest[],
  workspacesRoot: string,
  options: ApplyWorkspaceReadFencesOptions = {},
): WorkspaceReadFenceApplication[] {
  if ((options.platform ?? process.platform) !== 'win32') return []
  const module = options.module
  if (module === undefined) throw new Error('desktop: Windows workspace fence requires the packaged ACL module')
  assertWorkspaceDataRootCoverage(manifests, workspacesRoot)
  const targets = manifests.map((manifest) => {
    const workspaceRoot = canonicalWorkspaceRoot(workspaceRootFor(workspacesRoot, manifest))
    return { manifest, workspaceRoot, fenceSid: module.workspaceFenceSid(workspaceRoot) }
  })
  return targets.map((target) => {
    const denied = targets
      .filter(candidate => candidate.manifest.workspaceId !== target.manifest.workspaceId)
      .map(candidate => candidate.fenceSid)
    const applied = module.applyWorkspaceFence(target.workspaceRoot, denied, target.fenceSid)
    const verification = module.verifyWorkspaceFence(
      target.workspaceRoot,
      target.fenceSid,
      denied,
      { repair: true, ...options.verifyOptions },
    )
    assertCompleteFenceAudit(verification, `workspace fence ${target.manifest.workspaceId}`)
    return {
      workspaceId: target.manifest.workspaceId,
      workspaceRoot: target.workspaceRoot,
      fenceSid: target.fenceSid,
      applied,
      verification,
    }
  })
}

/**
 * Fence the stable renderer-storage root against every workspace token. The
 * root holds all partitions' localStorage/cookies/cache and sits beside the
 * workspace roots, so it is not covered by any single workspace fence; without
 * this deny a Host could read another workspace's renderer state.
 *
 * Fail-closed: ACL or verification failures propagate. Legacy partitions are
 * never moved here; relocation requires a separate explicit migration flow.
 * @param manifests - every loaded workspace manifest.
 * @param workspacesRoot - the registry root.
 * @param options - platform gate, module, and audit budget.
 * @returns the audit record, or undefined off Windows.
 */
export function fenceRendererStorage(
  manifests: readonly WorkspaceManifest[],
  workspacesRoot: string,
  options: ApplyWorkspaceReadFencesOptions = {},
): RendererStorageFenceApplication | undefined {
  if ((options.platform ?? process.platform) !== 'win32') return undefined
  const module = options.module
  if (module === undefined) throw new Error('desktop: Windows renderer storage fence requires the packaged ACL module')
  const canonicalRoot = assertRendererStorageRoot(manifests, workspacesRoot)
  const fenceSids = manifests.map(manifest =>
    module.workspaceFenceSid(canonicalWorkspaceRoot(workspaceRootFor(workspacesRoot, manifest))))
  let applied = module.applyWorkspaceFence(canonicalRoot, fenceSids)
  const legacyPartitions = legacyWorkspacePartitionDirectories(workspacesRoot)
  for (const legacy of legacyPartitions) {
    applied += module.applyWorkspaceFence(legacy, fenceSids)
    const legacyVerification = module.verifyWorkspaceDeniedForAll(legacy, fenceSids, {
      repair: true,
      ...options.verifyOptions,
    })
    assertCompleteFenceAudit(legacyVerification, `legacy renderer storage fence ${legacy}`)
  }
  const migrations: readonly RendererPartitionMigration[] = []
  const audit = () => module.verifyWorkspaceDeniedForAll(
    canonicalRoot,
    fenceSids,
    { repair: true, ...options.verifyOptions },
  )
  // Chromium can create and remove successive SQLite journals during startup.
  // Retry only a vanishing file, always starting from a complete root audit.
  // Limit the extra work even when Chromium keeps rotating the journal.
  const started = performance.now()
  let verification: WorkspaceFenceVerification
  for (let attempt = 1; ; attempt += 1) {
    try {
      verification = audit()
      break
    } catch (error) {
      if (!(error instanceof Error) || !('api' in error) || error.api !== 'GetNamedSecurityInfoW'
        || !('win32Code' in error) || error.win32Code !== 2
        || attempt >= 4 || (attempt >= 2 && performance.now() - started > 250)
        || realpathSync.native(canonicalRoot) !== canonicalRoot) throw error
    }
  }
  assertCompleteFenceAudit(verification, `renderer storage fence ${canonicalRoot}`)
  return { root: canonicalRoot, applied, migrations, verification }
}

/**
 * Re-run the effective-access fences before a Host is started again or a
 * workspace is activated again. The startup records are not trusted alone: a
 * changed ACL or a swapped root must be repaired or the operation fails
 * closed. A bounded audit or a changed workspace set/root/fence SID throws.
 * @param cached - applications recorded when the Desktop booted.
 * @param manifests - the current registered workspace manifests.
 * @param workspacesRoot - the registry root containing `workspaces/<id>/`.
 * @param options - platform gate, loaded runtime module, and audit budget (tests inject).
 */
export function reverifyWorkspaceReadFences(
  cached: readonly WorkspaceReadFenceApplication[],
  manifests: readonly WorkspaceManifest[],
  workspacesRoot: string,
  options: ApplyWorkspaceReadFencesOptions = {},
): void {
  if ((options.platform ?? process.platform) !== 'win32') return
  const fresh = applyWorkspaceReadFences(manifests, workspacesRoot, options)
  if (fresh.length !== cached.length) {
    throw new Error('desktop: workspace fence set changed; refusing to start a Host')
  }
  for (const application of fresh) {
    const previous = cached.find(item => item.workspaceId === application.workspaceId)
    if (previous === undefined || previous.workspaceRoot !== application.workspaceRoot
      || previous.fenceSid !== application.fenceSid) {
      throw new Error(`desktop: workspace fence identity changed for ${application.workspaceId}; refusing to start a Host`)
    }
  }
  fenceRendererStorage(manifests, workspacesRoot, options)
}
