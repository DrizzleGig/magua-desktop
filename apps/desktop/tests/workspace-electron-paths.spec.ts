import { afterEach, describe, expect, it } from 'vitest'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { resolveWorkspaceElectronPaths, stableWindowsWorkspaceEnvironment } from '../src/workspace-electron-paths.ts'
import { bootstrapWorkspaces } from '../src/workspace-bootstrap.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'magua-electron-paths-'))
  roots.push(value)
  return value
}

async function writeRegistry(root: string, activeWorkspaceId: string): Promise<void> {
  await mkdir(root, { recursive: true })
  await writeFile(join(root, 'workspace-registry.json'), JSON.stringify({ activeWorkspaceId }), 'utf8')
}

describe('workspace Electron early paths', () => {
  it('isolates the installed registry from Chromium and refuses a partial stable registry', async () => {
    const appData = await root()
    await mkdir(join(appData, 'Magua Desktop', 'Cache'), { recursive: true })
    const result = resolveWorkspaceElectronPaths({ appDataPath: appData, env: stableWindowsWorkspaceEnvironment(appData) })
    expect(result.root).toBe(join(appData, 'Magua Desktop', 'registry'))
    expect(result.startup.create).toBe(true)
    const options = { root: result.root, profileId: 'profile_local', requireIsolation: true, syntax: 'win32' } as const
    await expect(bootstrapWorkspaces({ ...options, create: false })).rejects.toThrow(/注册表不完整/)
    const boot = await bootstrapWorkspaces({ ...options, create: true })
    expect(boot.manifests).toHaveLength(4)
    expect((await bootstrapWorkspaces({ ...options, create: false })).active?.workspaceId).toBe('ws-novel')
  })

  it('defaults a fresh Magua root to the four independent workspaces', async () => {
    const appData = await root()
    const workspaceRoot = join(resolve(appData), 'Magua')
    const result = resolveWorkspaceElectronPaths({ appDataPath: appData, env: {} })
    expect(result).toMatchObject({
      root: join(resolve(appData), 'Magua'),
      activeId: 'ws-novel',
      userData: join(workspaceRoot, 'workspaces', 'ws-novel', 'electron-user-data'),
      rendererStorage: join(workspaceRoot, 'renderer-storage'),
      startup: { create: true, reason: 'fresh-default' },
    })
    const boot = await bootstrapWorkspaces({
      root: result.root,
      profileId: 'profile_local',
      syntax: 'win32',
      create: result.startup.create,
    })
    expect(boot.manifests.map(item => item.workspaceId)).toEqual([
      'ws-novel', 'ws-fanfic', 'ws-roleplay', 'ws-creative',
    ])
    expect(boot.active?.workspaceId).toBe('ws-novel')
  })

  it('keeps existing legacy data on the shared path until the author opts in', async () => {
    const appData = await root()
    const workspaceRoot = join(appData, 'Magua')
    await mkdir(join(workspaceRoot, 'desktop'), { recursive: true })
    await writeFile(join(workspaceRoot, 'desktop', 'settings.json'), '{"updates":{}}', 'utf8')
    const result = resolveWorkspaceElectronPaths({ appDataPath: appData, env: {} })
    expect(result.root).toBe(workspaceRoot)
    expect(result.startup).toEqual({ create: false, reason: 'existing-data' })
    expect(result.activeId).toBeUndefined()
    expect(result.userData).toBeUndefined()
    expect(result.rendererStorage).toBeUndefined()
  })

  it('allows an explicit opt-out of automatic setup without changing legacy behavior', async () => {
    const appData = await root()
    const result = resolveWorkspaceElectronPaths({ appDataPath: appData, env: { MAGUA_WORKSPACE_SETUP: '0' } })
    expect(result.startup).toEqual({ create: false, reason: 'setup-disabled' })
    expect(result.activeId).toBeUndefined()
    expect(result.userData).toBeUndefined()
  })

  it('creates four manifests beside existing legacy data only when explicitly requested', async () => {
    const appData = await root()
    const workspaceRoot = join(appData, 'Magua')
    await mkdir(join(workspaceRoot, 'desktop'), { recursive: true })
    const legacy = join(workspaceRoot, 'desktop', 'settings.json')
    await writeFile(legacy, '{"legacy":true}', 'utf8')
    expect(resolveWorkspaceElectronPaths({ appDataPath: appData, env: {} }).startup)
      .toEqual({ create: false, reason: 'existing-data' })

    const boot = await bootstrapWorkspaces({
      root: workspaceRoot,
      profileId: 'profile_local',
      syntax: 'win32',
      create: true,
      activeId: 'ws-novel',
    })
    expect(boot.manifests.map(item => item.workspaceId)).toEqual([
      'ws-novel', 'ws-fanfic', 'ws-roleplay', 'ws-creative',
    ])
    expect(boot.active?.workspaceId).toBe('ws-novel')
    expect(await readFile(legacy, 'utf8')).toBe('{"legacy":true}')
  })

  it('uses the default Magua registry before Electron creates its cache', async () => {
    const appData = await root()
    const workspaceRoot = join(appData, 'Magua')
    await writeRegistry(workspaceRoot, 'ws-fanfic')
    const result = resolveWorkspaceElectronPaths({ appDataPath: appData, env: {} })
    expect(result).toMatchObject({
      root: workspaceRoot,
      activeId: 'ws-fanfic',
      userData: join(workspaceRoot, 'workspaces', 'ws-fanfic', 'electron-user-data'),
      rendererStorage: join(workspaceRoot, 'renderer-storage'),
      startup: { create: false, reason: 'registry' },
    })
  })

  it('prefers an explicit root and active workspace over the default registry', async () => {
    const appData = await root()
    await writeRegistry(join(appData, 'Magua'), 'ws-fanfic')
    const explicit = join(appData, 'explicit')
    const result = resolveWorkspaceElectronPaths({
      appDataPath: appData,
      env: { MAGUA_WORKSPACE_ROOT: explicit, MAGUA_WORKSPACE_ACTIVE: 'ws-creative' },
    })
    expect(result.activeId).toBe('ws-creative')
    expect(result.userData).toBe(join(explicit, 'workspaces', 'ws-creative', 'electron-user-data'))
    expect(result.rendererStorage).toBe(join(explicit, 'renderer-storage'))
  })

  it('reserves isolated paths for a first explicit workspace setup', async () => {
    const appData = await root()
    const result = resolveWorkspaceElectronPaths({
      appDataPath: appData,
      env: { MAGUA_WORKSPACE_SETUP: '1' },
    })
    expect(result.activeId).toBe('ws-novel')
    expect(result.userData).toBe(join(appData, 'Magua', 'workspaces', 'ws-novel', 'electron-user-data'))
    expect(result.rendererStorage).toBe(join(appData, 'Magua', 'renderer-storage'))
    expect(result.startup).toEqual({ create: true, reason: 'explicit-setup' })
  })
})
