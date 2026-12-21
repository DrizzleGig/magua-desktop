/** Durable workspace registry: manifest files, active workspace and atomic updates. */
import { randomUUID } from 'node:crypto'
import { mkdir, open, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { WorkspaceError } from './errors.ts'
import { parseWorkspaceManifest, parseWorkspaceSet } from './manifest.ts'
import { presetForMode } from './modes.ts'
import { pathSyntax } from './roots.ts'
import type { PathSyntax } from './roots.ts'
import type { ModeId, WorkspaceDataRoots, WorkspaceManifest } from './types.ts'

/** Registry file schema. */
interface RegistryFile {
  readonly schemaVersion: 1
  readonly workspaceIds: readonly string[]
  readonly activeWorkspaceId?: string
}

/** Options for {@link WorkspaceRegistry}. */
export interface WorkspaceRegistryOptions {
  /** Base directory containing the registry file and `workspaces/`. */
  readonly root: string
  /** Local profile id written into new manifests. */
  readonly profileId: string
  /** Path syntax for manifest validation. */
  readonly syntax?: PathSyntax
}

/**
 * Read a JSON file, returning undefined only for ENOENT.
 * @param path - absolute path.
 * @returns parsed value or undefined.
 */
async function readJson(path: string): Promise<unknown> {
  try {
    return JSON.parse(await readFile(path, 'utf8'))
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
}

async function syncFile(path: string): Promise<void> {
  const handle = await open(path, 'r+')
  try {
    await handle.sync()
  } finally {
    await handle.close()
  }
}

async function syncDirectory(path: string): Promise<void> {
  try {
    const handle = await open(path, 'r')
    try {
      await handle.sync()
    } finally {
      await handle.close()
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    // Windows cannot open a directory for fsync; the rename is still atomic
    // on the same volume there. Other platforms sync the rename's directory
    // entry so a crash cannot drop the committed name.
    if (code === 'EISDIR' || code === 'EPERM' || code === 'EINVAL' || code === 'ENOTSUP' || code === 'EBADF') return
    throw error
  }
}

async function writeJsonAtomic(path: string, value: unknown): Promise<void> {
  await mkdir(dirname(path), { recursive: true })
  const temporary = `${path}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, `${JSON.stringify(value, undefined, 2)}\n`, 'utf8')
    await syncFile(temporary)
    await rename(temporary, path)
    await syncDirectory(dirname(path))
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}

function parseRegistry(value: unknown): RegistryFile {
  if (value === undefined) return { schemaVersion: 1, workspaceIds: [] }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', 'workspace registry must be an object')
  }
  const record = value as Record<string, unknown>
  if (record.schemaVersion !== 1 || !Array.isArray(record.workspaceIds)) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', 'workspace registry must use schemaVersion 1')
  }
  const ids = record.workspaceIds
  if (!ids.every(id => typeof id === 'string' && id.trim() !== '')) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', 'workspace registry ids must be non-empty strings')
  }
  if (new Set(ids).size !== ids.length) {
    throw new WorkspaceError('WORKSPACE_ID_DUPLICATE', 'workspace registry contains duplicate ids')
  }
  const activeWorkspaceId = record.activeWorkspaceId
  if (activeWorkspaceId !== undefined && (typeof activeWorkspaceId !== 'string' || !ids.includes(activeWorkspaceId))) {
    throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', 'activeWorkspaceId must name a registered workspace')
  }
  return {
    schemaVersion: 1,
    workspaceIds: ids,
    ...(activeWorkspaceId === undefined ? {} : { activeWorkspaceId }),
  }
}

/**
 * Store and validate the four mode workspaces under one base directory.
 * A manifest is written before the index that names it; a crash between the
 * two leaves an unreferenced manifest rather than a dangling index entry.
 */
export class WorkspaceRegistry {
  readonly root: string
  readonly profileId: string
  readonly syntax: PathSyntax

  /**
   * @param options - base root, profile id and path syntax.
   */
  constructor(options: WorkspaceRegistryOptions) {
    this.root = options.root
    this.profileId = options.profileId
    this.syntax = options.syntax ?? pathSyntax()
  }

  /** @returns absolute path of the registry index. */
  get indexPath(): string {
    return join(this.root, 'workspace-registry.json')
  }

  /**
   * @param workspaceId - registered workspace id.
   * @returns absolute path of that workspace's manifest.
   */
  manifestPath(workspaceId: string): string {
    return join(this.root, 'workspaces', workspaceId, 'workspace.json')
  }

  private async readIndex(): Promise<RegistryFile> {
    return parseRegistry(await readJson(this.indexPath))
  }

  private async writeIndex(index: RegistryFile): Promise<void> {
    await writeJsonAtomic(this.indexPath, index)
  }

  /**
   * Load and validate every registered manifest.
   * @returns manifests in registry order.
   * @throws `WorkspaceError` for a missing, corrupt or conflicting manifest.
   */
  async load(): Promise<WorkspaceManifest[]> {
    const index = await this.readIndex()
    const manifests: WorkspaceManifest[] = []
    for (const id of index.workspaceIds) {
      const value = await readJson(this.manifestPath(id))
      if (value === undefined) {
        throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `workspace manifest is missing: ${id}`)
      }
      manifests.push(parseWorkspaceManifest(value, this.syntax))
    }
    return parseWorkspaceSet(manifests, this.syntax)
  }

  /**
   * Persist one manifest and add it to the index, or replace its existing row.
   * @param manifest - typed manifest to validate and write atomically.
   * @returns the validated manifest.
   */
  async save(manifest: WorkspaceManifest): Promise<WorkspaceManifest> {
    const parsed = parseWorkspaceManifest(manifest, this.syntax)
    const index = await this.readIndex()
    const existing = await this.load()
    const next = existing.filter(item => item.workspaceId !== parsed.workspaceId)
    next.push(parsed)
    parseWorkspaceSet(next, this.syntax)
    await writeJsonAtomic(this.manifestPath(parsed.workspaceId), parsed)
    await this.writeIndex({
      schemaVersion: 1,
      workspaceIds: index.workspaceIds.includes(parsed.workspaceId)
        ? index.workspaceIds
        : [...index.workspaceIds, parsed.workspaceId],
      ...(index.activeWorkspaceId === undefined ? {} : { activeWorkspaceId: index.activeWorkspaceId }),
    })
    return parsed
  }

  /**
   * Create the first workspace for one mode. No data roots are created here.
   * @param modeId - product mode.
   * @param dataRoots - four absolute business roots.
   * @param displayName - author-facing name; defaults to the mode id.
   * @returns the stored manifest with status `preparing`.
   */
  async create(modeId: ModeId, dataRoots: WorkspaceDataRoots, displayName = modeId): Promise<WorkspaceManifest> {
    const workspaceId = `ws-${modeId}`
    const existing = await this.load()
    if (existing.some(item => item.workspaceId === workspaceId)) {
      throw new WorkspaceError('WORKSPACE_ID_DUPLICATE', `workspace already exists: ${workspaceId}`)
    }
    const manifest: WorkspaceManifest = {
      schemaVersion: 1,
      workspaceId,
      profileId: this.profileId,
      modeId,
      displayName,
      storageGeneration: 1,
      runtime: {
        homeRef: `home_${modeId}`,
        profile: 'desktop',
        defaultPreset: presetForMode(modeId),
      },
      dataRoots,
      status: 'preparing',
      createdAt: new Date().toISOString(),
    }
    return this.save(manifest)
  }

  /**
   * Persist the active workspace id.
   * @param workspaceId - registered workspace id.
   */
  async setActive(workspaceId: string): Promise<void> {
    const index = await this.readIndex()
    if (!index.workspaceIds.includes(workspaceId)) {
      throw new WorkspaceError('WORKSPACE_MANIFEST_INVALID', `workspace is not registered: ${workspaceId}`)
    }
    await this.writeIndex({ ...index, activeWorkspaceId: workspaceId })
  }

  /**
   * @returns the active manifest, or undefined when no workspace is active.
   */
  async active(): Promise<WorkspaceManifest | undefined> {
    const index = await this.readIndex()
    if (index.activeWorkspaceId === undefined) return undefined
    return (await this.load()).find(item => item.workspaceId === index.activeWorkspaceId)
  }
}
