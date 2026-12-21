import { describe, expect, it } from 'vitest'
import { parse } from 'yaml'
import { existsSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { WorkspaceRuntimeManager } from '@magua/workspace-core'
import type { WorkspaceManifest } from '@magua/workspace-core'
import type { DesktopHostProcessOptions, DesktopHostReady } from '../src/host-process.ts'
import {
  createDesktopWorkspaceRuntimeFactory,
  ensureWorkspaceDocumentsDirectory,
  ensureWorkspaceHostIdentity,
  ensureWorkspaceNovelLibrary,
  ensureWorkspaceReadFence,
  ensureWorkspaceSandboxFence,
  resolveDesktopWorkspacePaths,
  workspaceMenuEntries,
} from '../src/workspace-runtime.ts'

const WORKSPACES_ROOT = join(tmpdir(), 'magua-workspaces')
const RUNTIME_DIR = join(tmpdir(), 'magua-runtime')
const PRIMARY_RUNTIME = join(RUNTIME_DIR, 'primary')

interface PatchEntry { id?: string; config?: Record<string, unknown> }

function parsedPatch(content: string): PatchEntry[] {
  return (parse(content) ?? []) as PatchEntry[]
}

function entryConfig(content: string, id: string): Record<string, unknown> {
  const entry = parsedPatch(content).find(candidate => candidate.id === id)
  expect(entry).toBeDefined()
  return entry?.config ?? {}
}

function manifest(id: string, mode: WorkspaceManifest['modeId']): WorkspaceManifest {
  return {
    schemaVersion: 1,
    workspaceId: id,
    profileId: 'profile_local',
    modeId: mode,
    displayName: id,
    storageGeneration: 1,
    runtime: { homeRef: `home_${mode}`, profile: 'desktop', defaultPreset: mode === 'novel' ? 'long-form' : mode },
    dataRoots: {
      library: `C:\\Magua\\${id}\\library`,
      tasks: `C:\\Magua\\${id}\\tasks`,
      backups: `C:\\Magua\\${id}\\backups`,
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
}

describe('desktop workspace paths', () => {
  it('maps one manifest to its own home, profile, cwd and appdata', () => {
    const paths = resolveDesktopWorkspacePaths(WORKSPACES_ROOT, manifest('ws-novel', 'novel'))
    expect(paths).toEqual({
      dshHome: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'dsh-home'),
      profile: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'dsh-home', 'profiles', 'desktop'),
      cwd: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'deepseek-harness', 'default-workspace'),
      appData: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'appdata'),
      documentsDirectory: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel'),
    })
  })

  it('keeps two workspaces on different paths', () => {
    const first = resolveDesktopWorkspacePaths(WORKSPACES_ROOT, manifest('ws-novel', 'novel'))
    const second = resolveDesktopWorkspacePaths(WORKSPACES_ROOT, manifest('ws-fanfic', 'fanfic'))
    expect(first.dshHome).not.toBe(second.dshHome)
    expect(first.profile).not.toBe(second.profile)
    expect(first.cwd).not.toBe(second.cwd)
  })

  it('builds tray entries with the active workspace marked', () => {
    const entries = workspaceMenuEntries([
      manifest('ws-novel', 'novel'),
      manifest('ws-fanfic', 'fanfic'),
    ], 'ws-fanfic')
    expect(entries).toEqual([
      { id: 'ws-novel', label: 'ws-novel', active: false },
      { id: 'ws-fanfic', label: 'ws-fanfic', active: true },
    ])
  })

  it('replaces an empty profile patch and stays idempotent', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceDocumentsDirectory(profile, 'D:\\Magua\\workspaces\\ws-novel')
      await ensureWorkspaceDocumentsDirectory(profile, 'D:\\Magua\\workspaces\\ws-novel')
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: workspace-controller/gu)).toHaveLength(1)
      expect(content).not.toContain('\n[]\n')
      expect(entryConfig(content, 'workspace-controller')).toEqual({
        documentsDirectory: 'D:\\Magua\\workspaces\\ws-novel',
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('adds a cross-workspace read fence after the documents override', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceDocumentsDirectory(profile, 'D:\\Magua\\workspaces\\ws-novel')
      await ensureWorkspaceReadFence(profile, ['D:\\Magua\\workspaces\\ws-fanfic'])
      await ensureWorkspaceReadFence(profile, ['D:\\Magua\\workspaces\\ws-fanfic'])
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: fs-sandbox/gu)).toHaveLength(1)
      expect(entryConfig(content, 'fs-sandbox')).toEqual({
        forbiddenReadRoots: ['D:\\Magua\\workspaces\\ws-fanfic'],
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('writes the Windows fence SID once and replaces it when it changes', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceSandboxFence(profile, 'S-1-4-11-22-33')
      await ensureWorkspaceSandboxFence(profile, 'S-1-4-11-22-33')
      let content = await readFile(patch, 'utf8')
      expect(content.match(/- id: sandbox/gu)).toHaveLength(1)
      expect(entryConfig(content, 'sandbox')).toEqual({ windowsAclFenceSid: 'S-1-4-11-22-33' })
      await ensureWorkspaceSandboxFence(profile, 'S-1-4-44-55-66')
      content = await readFile(patch, 'utf8')
      expect(content.match(/- id: sandbox/gu)).toHaveLength(1)
      expect(entryConfig(content, 'sandbox')).toEqual({ windowsAclFenceSid: 'S-1-4-44-55-66' })
      expect(content).not.toContain('S-1-4-11-22-33')
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('points the novel service at the workspace library root', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceNovelLibrary(
        profile,
        'D:\\Magua\\workspaces\\ws-novel\\library',
        'D:\\Magua\\workspaces\\ws-novel\\backups',
        'D:\\Magua\\workspaces\\ws-novel\\tasks',
      )
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: novel-host/gu)).toHaveLength(1)
      expect(entryConfig(content, 'novel-host')).toEqual({
        libraryRoot: 'D:\\Magua\\workspaces\\ws-novel\\library',
        backupRoot: 'D:\\Magua\\workspaces\\ws-novel\\backups',
        tasksRoot: 'D:\\Magua\\workspaces\\ws-novel\\tasks',
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('writes the fixed workspace preset beside the novel library roots', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceNovelLibrary(
        profile,
        'D:\\Magua\\workspaces\\ws-fanfic\\library',
        'D:\\Magua\\workspaces\\ws-fanfic\\backups',
        'D:\\Magua\\workspaces\\ws-fanfic\\tasks',
        'fanfic',
      )
      const content = await readFile(patch, 'utf8')
      expect(entryConfig(content, 'novel-host')).toEqual({
        libraryRoot: 'D:\\Magua\\workspaces\\ws-fanfic\\library',
        backupRoot: 'D:\\Magua\\workspaces\\ws-fanfic\\backups',
        tasksRoot: 'D:\\Magua\\workspaces\\ws-fanfic\\tasks',
        workspacePreset: 'fanfic',
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('writes the Host identity record for the profile to validate', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      await ensureWorkspaceHostIdentity(profile, 'ws-creative', 'creative')
      const record: unknown = JSON.parse(await readFile(join(profile, 'magua-workspace-host.json'), 'utf8'))
      expect(record).toEqual({
        schema: 1,
        workspaceId: 'ws-creative',
        modeId: 'creative',
        presetId: 'creative',
        capabilities: { pluginCode: false, novelLibrary: false },
      })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('updates an older novel-host entry with the backup root', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, [
        '# Magua: workspace novel library',
        '- id: novel-host',
        '  config:',
        '    libraryRoot: "D:\\\\old\\\\library"',
        '- id: locale',
        '  config:',
        '    preference: zh-CN',
        '',
      ].join('\n'), 'utf8')
      await ensureWorkspaceNovelLibrary(profile, 'D:\\new\\library', 'D:\\new\\backups', 'D:\\new\\tasks')
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: novel-host/gu)).toHaveLength(1)
      expect(entryConfig(content, 'novel-host')).toEqual({
        libraryRoot: 'D:\\new\\library',
        backupRoot: 'D:\\new\\backups',
        tasksRoot: 'D:\\new\\tasks',
      })
      expect(content).toContain('- id: locale')
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('updates only the target entry and preserves following entries of any shape', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, [
        '# Magua: workspace novel library',
        '- id: novel-host',
        '  config:',
        '    libraryRoot: "D:\\\\old\\\\library"',
        '# next plugin comment',
        '- insert:',
        '    - name: "@example/plugin"',
        '- id: locale',
        '  name: "@deepseek-ai/dsh-client-locale"',
        '  config:',
        '    preference: zh-CN',
        '',
      ].join('\n'), 'utf8')
      await ensureWorkspaceNovelLibrary(profile, 'D:\\new\\library', 'D:\\new\\backups', 'D:\\new\\tasks')
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: novel-host/gu)).toHaveLength(1)
      expect(content).toContain('# next plugin comment')
      expect(content).toContain('- insert:')
      expect(content).toContain('"@example/plugin"')
      expect(content).toContain('- id: locale')
      expect(entryConfig(content, 'novel-host')).toMatchObject({ libraryRoot: 'D:\\new\\library' })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('collapses duplicate target entries to one', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, [
        '# Magua: workspace novel library',
        '- id: novel-host',
        '  config:',
        '    libraryRoot: "D:\\\\one\\\\library"',
        '# duplicate generated by an older prepare',
        '- id: novel-host',
        '  config:',
        '    libraryRoot: "D:\\\\two\\\\library"',
        '- id: locale',
        '  config:',
        '    preference: zh-CN',
        '',
      ].join('\n'), 'utf8')
      await ensureWorkspaceNovelLibrary(profile, 'D:\\new\\library', 'D:\\new\\backups', 'D:\\new\\tasks')
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: novel-host/gu)).toHaveLength(1)
      expect(parsedPatch(content).map(entry => entry.id)).toEqual([
        'novel-host', 'locale', 'plugin-package-inventory-deepseek', 'session-log-deepseek',
      ])
      expect(entryConfig(content, 'plugin-package-inventory-deepseek')).toEqual({ enabled: false })
      expect(entryConfig(content, 'session-log-deepseek')).toEqual({ enabled: false })
      expect(entryConfig(content, 'novel-host')).toMatchObject({ libraryRoot: 'D:\\new\\library' })
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('refreshes and clears stale forbidden read roots', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '# empty\n[]\n', 'utf8')
      await ensureWorkspaceReadFence(profile, ['D:\\Magua\\workspaces\\ws-old', 'D:\\Magua\\workspaces\\ws-gone'])
      expect(entryConfig(await readFile(patch, 'utf8'), 'fs-sandbox')).toEqual({
        forbiddenReadRoots: ['D:\\Magua\\workspaces\\ws-old', 'D:\\Magua\\workspaces\\ws-gone'],
      })
      await ensureWorkspaceReadFence(profile, ['D:\\Magua\\workspaces\\ws-fanfic'])
      expect(entryConfig(await readFile(patch, 'utf8'), 'fs-sandbox')).toEqual({
        forbiddenReadRoots: ['D:\\Magua\\workspaces\\ws-fanfic'],
      })
      await ensureWorkspaceReadFence(profile, [])
      const cleared = await readFile(patch, 'utf8')
      expect(entryConfig(cleared, 'fs-sandbox')).toEqual({ forbiddenReadRoots: [] })
      expect(cleared).not.toContain('ws-fanfic')
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('rejects malformed YAML without replacing the patch or leaving a lock', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      const malformed = '# broken\n- id: workspace-controller\n  config: [unclosed\n'
      await writeFile(patch, malformed, 'utf8')
      await expect(ensureWorkspaceDocumentsDirectory(profile, 'D:\\Magua\\workspaces\\ws-novel'))
        .rejects.toThrow('invalid cordis.patch.yml')
      expect(await readFile(patch, 'utf8')).toBe(malformed)
      expect(existsSync(`${patch}.lock`)).toBe(false)
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })

  it('appends to a non-empty profile patch', async () => {
    const profile = await mkdtemp(join(tmpdir(), 'magua-r23b1c-profile-'))
    try {
      const patch = join(profile, 'cordis.patch.yml')
      await writeFile(patch, '- id: locale\n  config:\n    preference: zh-CN\n', 'utf8')
      await ensureWorkspaceDocumentsDirectory(profile, 'D:\\Magua\\workspaces\\ws-novel')
      const content = await readFile(patch, 'utf8')
      expect(content.match(/- id: workspace-controller/gu)).toHaveLength(1)
      expect(content).toContain('preference: zh-CN')
    } finally {
      await rm(profile, { recursive: true, force: true })
    }
  })
})

describe('desktop workspace runtime factory', () => {
  it('passes workspace-specific env, profile and cwd to the host constructor', async () => {
    const calls: Array<{
      node: string
      runtimeDir: string
      projectDir: string
      options: DesktopHostProcessOptions
    }> = []
    const factory = createDesktopWorkspaceRuntimeFactory({
      workspacesRoot: WORKSPACES_ROOT,
      node: join(tmpdir(), 'Magua.exe'),
      runtimeDir: RUNTIME_DIR,
      primaryRuntime: PRIMARY_RUNTIME,
      environment: { PATH: 'C:\\Windows' },
      clientVersion: '0.2.3-alpha.3',
      hostFactory: (node, runtimeDir, projectDir, options) => {
        calls.push({ node, runtimeDir, projectDir, options })
        return {
          start: async (): Promise<DesktopHostReady> => ({ url: 'http://127.0.0.1:1/', authenticationCookie: 'cookie' }),
          stop: async (): Promise<void> => undefined,
        }
      },
    })
    const host = factory.create(manifest('ws-novel', 'novel'))
    await expect(host.start()).resolves.toMatchObject({ authenticationCookie: 'cookie' })
    await host.stop()
    expect(calls).toHaveLength(1)
    expect(calls[0]?.projectDir).toBe(join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'dsh-home', 'profiles', 'desktop'))
    expect(calls[0]?.options.environment).toMatchObject({
      PATH: 'C:\\Windows',
      DSH_HOME: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'dsh-home'),
      APPDATA: join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'appdata'),
      DSH_CLIENT_VERSION: '0.2.3-alpha.3',
    })
    expect(calls[0]?.options.primaryRuntime).toBe(PRIMARY_RUNTIME)
    expect(calls[0]?.options.workspaceIdentity).toEqual({
      workspaceId: 'ws-novel',
      modeId: 'novel',
      presetId: 'long-form',
    })
    expect(calls[0]?.options.isolation).toBeUndefined()
  })

  it('attaches the launcher configuration per workspace', async () => {
    const calls: DesktopHostProcessOptions[] = []
    const factory = createDesktopWorkspaceRuntimeFactory({
      workspacesRoot: WORKSPACES_ROOT,
      node: join(tmpdir(), 'Magua.exe'),
      runtimeDir: RUNTIME_DIR,
      primaryRuntime: PRIMARY_RUNTIME,
      environment: {},
      clientVersion: '0.2.3-alpha.3',
      isolationFor: manifest => ({
        launcherEntry: join(RUNTIME_DIR, 'host-launcher.js'),
        fenceSid: `fence-${manifest.workspaceId}`,
        deniedFenceSids: [`other-${manifest.workspaceId}`],
      }),
      hostFactory: (_node, _runtimeDir, _projectDir, options) => {
        calls.push(options)
        return {
          start: async (): Promise<DesktopHostReady> => ({ url: 'http://127.0.0.1:1/', authenticationCookie: 'cookie' }),
          stop: async (): Promise<void> => undefined,
        }
      },
    })
    await factory.create(manifest('ws-novel', 'novel')).start()
    const temp = join(WORKSPACES_ROOT, 'workspaces', 'ws-novel', 'host-temp')
    expect(calls[0]?.environment).toMatchObject({ TEMP: temp, TMP: temp, TMPDIR: temp })
    expect(calls[0]?.isolation).toEqual({
      launcherEntry: join(RUNTIME_DIR, 'host-launcher.js'),
      fenceSid: 'fence-ws-novel',
      deniedFenceSids: ['other-ws-novel'],
    })
  })

  it('runs two workspaces through the registry runtime manager without sharing hosts', async () => {
    const seen: string[] = []
    const factory = createDesktopWorkspaceRuntimeFactory({
      workspacesRoot: WORKSPACES_ROOT,
      node: join(tmpdir(), 'Magua.exe'),
      runtimeDir: RUNTIME_DIR,
      primaryRuntime: PRIMARY_RUNTIME,
      environment: {},
      clientVersion: '0.2.3-alpha.3',
      hostFactory: (_node, _runtimeDir, projectDir) => ({
        start: async (): Promise<DesktopHostReady> => {
          seen.push(projectDir)
          return { url: `http://127.0.0.1/${projectDir.length}/`, authenticationCookie: projectDir }
        },
        stop: async (): Promise<void> => undefined,
      }),
    })
    const manager = new WorkspaceRuntimeManager(factory)
    await manager.activate(manifest('ws-novel', 'novel'))
    await manager.start(manifest('ws-fanfic', 'fanfic'))
    expect(manager.activeId()).toBe('ws-novel')
    expect(manager.snapshot('ws-fanfic').status).toBe('ready')
    expect(seen).toHaveLength(2)
    expect(seen[0]).not.toBe(seen[1])
    await manager.stopAll()
    expect(manager.list().every(item => item.status === 'stopped')).toBe(true)
  })
})
