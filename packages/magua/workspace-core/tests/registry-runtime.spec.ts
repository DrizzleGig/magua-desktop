import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import {
  WorkspaceError,
  WorkspaceRegistry,
  WorkspaceRuntimeManager,
} from '../src/index.ts'
import type { WorkspaceManifest, WorkspaceRuntimeHost } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function base(): Promise<{ root: string; registry: WorkspaceRegistry }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-r23b1-'))
  roots.push(root)
  return {
    root,
    registry: new WorkspaceRegistry({ root, profileId: 'profile_local', syntax: 'win32' }),
  }
}

function rootsFor(root: string, id: string): { library: string; tasks: string; backups: string } {
  return {
    library: join(root, 'workspaces', id, 'library'),
    tasks: join(root, 'workspaces', id, 'tasks'),
    backups: join(root, 'workspaces', id, 'backups'),
  }
}

describe('workspace registry', () => {
  it('starts empty, creates four modes and persists the active workspace', async () => {
    const { root, registry } = await base()
    expect(await registry.load()).toEqual([])
    for (const mode of ['novel', 'fanfic', 'roleplay', 'creative'] as const) {
      await registry.create(mode, rootsFor(root, `ws-${mode}`), mode)
    }
    expect(await registry.load()).toHaveLength(4)
    expect(await registry.active()).toBeUndefined()
    await registry.setActive('ws-fanfic')
    expect((await registry.active())?.modeId).toBe('fanfic')

    const reopened = new WorkspaceRegistry({ root, profileId: 'profile_local', syntax: 'win32' })
    expect((await reopened.active())?.workspaceId).toBe('ws-fanfic')
    expect(await reopened.load()).toHaveLength(4)
  })

  it('rejects duplicate mode creation and duplicate roots across workspaces', async () => {
    const { root, registry } = await base()
    await registry.create('novel', rootsFor(root, 'ws-novel'))
    await expect(registry.create('novel', rootsFor(root, 'ws-novel'))).rejects.toBeInstanceOf(WorkspaceError)
    await expect(registry.create('fanfic', rootsFor(root, 'ws-novel'))).rejects.toBeInstanceOf(WorkspaceError)
  })

  it('rejects overlapping roots inside one workspace', async () => {
    const { root, registry } = await base()
    await expect(registry.create('novel', {
      library: join(root, 'library'),
      tasks: join(root, 'library', 'tasks'),
      backups: join(root, 'backups'),
    })).rejects.toMatchObject({ code: 'WORKSPACE_ROOT_CONFLICT' })
  })

  it('fails loudly for a corrupt or missing manifest', async () => {
    const { root, registry } = await base()
    await registry.create('novel', rootsFor(root, 'ws-novel'))
    const manifest = registry.manifestPath('ws-novel')
    const original = await readFile(manifest, 'utf8')
    await writeFile(manifest, '{not json', 'utf8')
    await expect(registry.load()).rejects.toBeInstanceOf(SyntaxError)
    await writeFile(manifest, original, 'utf8')
    await rm(manifest)
    await expect(registry.load()).rejects.toMatchObject({ code: 'WORKSPACE_MANIFEST_INVALID' })
  })

  it('updates an existing manifest atomically and keeps the index stable', async () => {
    const { root, registry } = await base()
    const created = await registry.create('novel', rootsFor(root, 'ws-novel'))
    await registry.save({ ...created, status: 'ready', displayName: '长篇小说' })
    const loaded = await registry.load()
    expect(loaded).toHaveLength(1)
    expect(loaded[0]).toMatchObject({ status: 'ready', displayName: '长篇小说' })
    await registry.setActive('ws-novel')
    await expect(registry.setActive('ws-missing')).rejects.toBeInstanceOf(WorkspaceError)
  })
})

class FakeHost implements WorkspaceRuntimeHost<{ id: string }> {
  started = 0
  stopped = 0
  constructor(
    readonly id: string,
    private readonly failure?: string,
  ) {}

  async start(): Promise<{ id: string }> {
    this.started += 1
    if (this.failure !== undefined) throw new Error(this.failure)
    return { id: this.id }
  }

  async stop(): Promise<void> {
    this.stopped += 1
  }
}

class DeferredHost extends FakeHost {
  private release: (() => void) | undefined
  override start(): Promise<{ id: string }> {
    return new Promise((resolve) => {
      this.release = () => { resolve({ id: this.id }) }
    })
  }
  finish(): void {
    this.release?.()
  }
}

class DeferredStopHost extends FakeHost {
  private release: (() => void) | undefined
  override stop(): Promise<void> {
    this.stopped += 1
    return new Promise((resolve) => {
      this.release = resolve
    })
  }
  finishStop(): void {
    this.release?.()
  }
}

class FailingStopHost extends FakeHost {
  fail = true
  override async stop(): Promise<void> {
    this.stopped += 1
    if (this.fail) throw new Error('stop failed')
  }
}

function manifest(id: string): WorkspaceManifest {
  return {
    schemaVersion: 1,
    workspaceId: id,
    profileId: 'profile_local',
    modeId: 'novel',
    displayName: id,
    storageGeneration: 1,
    runtime: { homeRef: `home_${id}`, profile: 'desktop', defaultPreset: 'long-form' },
    dataRoots: {
      library: `C:\\Magua\\${id}\\library`,
      tasks: `C:\\Magua\\${id}\\tasks`,
      backups: `C:\\Magua\\${id}\\backups`,
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
}

describe('workspace runtime manager', () => {
  it('deduplicates concurrent starts and reports ready', async () => {
    const hosts = new Map<string, FakeHost>()
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: (item) => {
        const host = new FakeHost(item.workspaceId)
        hosts.set(item.workspaceId, host)
        return host
      },
    })
    const [first, second] = await Promise.all([
      manager.start(manifest('ws-novel')),
      manager.start(manifest('ws-novel')),
    ])
    expect(first).toEqual({ id: 'ws-novel' })
    expect(second).toEqual(first)
    expect(hosts.get('ws-novel')?.started).toBe(1)
    expect(manager.snapshot('ws-novel')).toMatchObject({ status: 'ready', error: undefined })
  })

  it('keeps a failure in one workspace from changing another', async () => {
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: item => item.workspaceId === 'ws-bad'
        ? new FakeHost(item.workspaceId, 'boot failed')
        : new FakeHost(item.workspaceId),
    })
    await expect(manager.start(manifest('ws-bad'))).rejects.toThrow('boot failed')
    expect(manager.snapshot('ws-bad')).toMatchObject({ status: 'failed', error: 'boot failed' })
    await expect(manager.start(manifest('ws-good'))).resolves.toEqual({ id: 'ws-good' })
    expect(manager.snapshot('ws-good').status).toBe('ready')
  })

  it('commits active only after the target starts, and keeps the old active on failure', async () => {
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: item => item.workspaceId === 'ws-bad'
        ? new FakeHost(item.workspaceId, 'cannot start')
        : new FakeHost(item.workspaceId),
    })
    await manager.activate(manifest('ws-novel'))
    expect(manager.activeId()).toBe('ws-novel')
    await expect(manager.activate(manifest('ws-bad'))).rejects.toThrow('cannot start')
    expect(manager.activeId()).toBe('ws-novel')
    await manager.activate(manifest('ws-fanfic'))
    expect(manager.activeId()).toBe('ws-fanfic')
  })

  it('does not let an older start become active after a newer activation', async () => {
    const delayed = new DeferredHost('ws-slow')
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: item => item.workspaceId === 'ws-slow' ? delayed : new FakeHost(item.workspaceId),
    })
    const slow = manager.activate(manifest('ws-slow'))
    await manager.activate(manifest('ws-fast'))
    expect(manager.activeId()).toBe('ws-fast')
    delayed.finish()
    await expect(slow).rejects.toMatchObject({ code: 'WORKSPACE_ACTIVATION_STALE' })
    expect(manager.activeId()).toBe('ws-fast')
    expect(manager.activationId()).toBe(2)
  })

  it('stops a workspace, clears the active pointer, and restarts with a new host', async () => {
    const hosts: FakeHost[] = []
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: (item) => {
        const host = new FakeHost(item.workspaceId)
        hosts.push(host)
        return host
      },
    })
    await manager.activate(manifest('ws-novel'))
    await manager.stop('ws-novel')
    expect(manager.activeId()).toBeUndefined()
    expect(manager.snapshot('ws-novel').status).toBe('stopped')
    expect(hosts[0]?.stopped).toBe(1)
    await manager.stop('ws-novel')
    expect(hosts[0]?.stopped).toBe(1)
    await manager.start(manifest('ws-novel'))
    expect(hosts).toHaveLength(2)
    expect(manager.snapshot('ws-novel').status).toBe('ready')
  })

  it('shares one stop across concurrent callers', async () => {
    const host = new DeferredStopHost('ws-novel')
    const manager = new WorkspaceRuntimeManager<{ id: string }>({ create: () => host })
    await manager.start(manifest('ws-novel'))
    const first = manager.stop('ws-novel')
    const second = manager.stop('ws-novel')
    expect(host.stopped).toBe(1)
    host.finishStop()
    await Promise.all([first, second])
    expect(manager.snapshot('ws-novel').status).toBe('stopped')
  })

  it('keeps a cleanup failure retryable instead of reporting stopped', async () => {
    const host = new FailingStopHost('ws-novel')
    const manager = new WorkspaceRuntimeManager<{ id: string }>({ create: () => host })
    await manager.start(manifest('ws-novel'))
    await expect(manager.stop('ws-novel')).rejects.toThrow('stop failed')
    expect(manager.snapshot('ws-novel')).toMatchObject({ status: 'failed', error: 'stop failed' })
    host.fail = false
    await manager.stop('ws-novel')
    expect(host.stopped).toBe(2)
    expect(manager.snapshot('ws-novel').status).toBe('stopped')
  })

  it('does not switch the active pointer when the publish callback fails', async () => {
    const manager = new WorkspaceRuntimeManager<{ id: string }>({ create: item => new FakeHost(item.workspaceId) })
    await manager.activate(manifest('ws-novel'))
    await expect(manager.activate(manifest('ws-fanfic'), () => { throw new Error('publish failed') }))
      .rejects.toThrow('publish failed')
    expect(manager.activeId()).toBe('ws-novel')
    expect(manager.snapshot('ws-fanfic').status).toBe('ready')
  })

  it('stops a failed host during cleanup and stops every host', async () => {    const failed = new FakeHost('ws-bad', 'nope')
    const good = new FakeHost('ws-good')
    const manager = new WorkspaceRuntimeManager<{ id: string }>({
      create: item => item.workspaceId === 'ws-bad' ? failed : good,
    })
    await expect(manager.start(manifest('ws-bad'))).rejects.toThrow('nope')
    await manager.stop('ws-bad')
    expect(failed.stopped).toBe(1)
    expect(manager.snapshot('ws-bad').status).toBe('stopped')
    await manager.start(manifest('ws-good'))
    await manager.stopAll()
    expect(good.stopped).toBe(1)
    expect(manager.list().every(item => item.status === 'stopped')).toBe(true)
  })
})
