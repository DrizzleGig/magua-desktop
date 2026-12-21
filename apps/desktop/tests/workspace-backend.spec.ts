import { describe, expect, it } from 'vitest'
import { WorkspaceRuntimeManager } from '@magua/workspace-core'
import type { WorkspaceManifest, WorkspaceRuntimeHost } from '@magua/workspace-core'
import { DesktopWorkspaceBackend } from '../src/workspace-backend.ts'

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

interface FakeHost {
  readonly id: string
  starts: number
  stops: number
}

interface Ready {
  readonly url: string
}

function setup(options: {
  fail?: (id: string) => Error | undefined
  startGate?: (id: string) => Promise<void> | undefined
  prepareGate?: (id: string) => Promise<void> | undefined
  activateFail?: (id: string) => Error | undefined
} = {}) {
  const hosts = new Map<string, FakeHost>()
  const prepared: string[] = []
  const activated: string[] = []
  const manager = new WorkspaceRuntimeManager<Ready>({
    create: (item): WorkspaceRuntimeHost<Ready> => {
      const host: FakeHost = { id: item.workspaceId, starts: 0, stops: 0 }
      hosts.set(item.workspaceId, host)
      return {
        start: async () => {
          host.starts += 1
          await options.startGate?.(item.workspaceId)
          const failure = options.fail?.(item.workspaceId)
          if (failure !== undefined) throw failure
          return { url: `http://127.0.0.1/${item.workspaceId}/` }
        },
        stop: async () => { host.stops += 1 },
      }
    },
  })
  const backend = new DesktopWorkspaceBackend<Ready, FakeHost>({
    manifests: [manifest('ws-novel'), manifest('ws-fanfic'), manifest('ws-creative')],
    initialActiveId: 'ws-novel',
    manager,
    hostFor: id => hosts.get(id),
    prepare: async (id) => {
      prepared.push(id)
      await options.prepareGate?.(id)
    },
    activate: async (id) => {
      const failure = options.activateFail?.(id)
      if (failure !== undefined) throw failure
      activated.push(id)
    },
  })
  return { backend, hosts, prepared, activated, manager }
}

describe('DesktopWorkspaceBackend', () => {
  it('starts the active workspace and keeps old hosts running across switches', async () => {
    const { backend, hosts, prepared, activated } = setup()
    await backend.start()
    expect(backend.state.phase).toBe('ready')
    expect(backend.activeId).toBe('ws-novel')
    expect(backend.host?.id).toBe('ws-novel')
    expect(prepared).toEqual(['ws-novel'])
    expect(activated).toEqual(['ws-novel'])

    await backend.switchWorkspace('ws-fanfic')
    expect(backend.activeId).toBe('ws-fanfic')
    expect(backend.host?.id).toBe('ws-fanfic')
    expect(hosts.get('ws-novel')?.starts).toBe(1)
    expect(hosts.get('ws-novel')?.stops).toBe(0)
    expect(hosts.get('ws-fanfic')?.starts).toBe(1)

    await backend.switchWorkspace('ws-novel')
    expect(backend.activeId).toBe('ws-novel')
    expect(hosts.get('ws-novel')?.starts).toBe(1)
    expect(backend.list()).toEqual([
      { id: 'ws-novel', label: 'ws-novel', active: true, status: 'ready' },
      { id: 'ws-fanfic', label: 'ws-fanfic', active: false, status: 'ready' },
      { id: 'ws-creative', label: 'ws-creative', active: false, status: 'stopped' },
    ])
  })

  it('leaves the previous active workspace untouched when the target fails', async () => {
    const failure = new Error('target start failed')
    const { backend } = setup({ fail: id => (id === 'ws-fanfic' ? failure : undefined) })
    await backend.start()
    await expect(backend.switchWorkspace('ws-fanfic')).rejects.toBe(failure)
    expect(backend.activeId).toBe('ws-novel')
    expect(backend.host?.id).toBe('ws-novel')
    expect(backend.state.phase).toBe('ready')
    expect(backend.list().find(item => item.id === 'ws-fanfic')?.status).toBe('failed')
  })

  it('keeps the runtime active pointer on the old workspace when publishing fails', async () => {
    const failure = new Error('publish failed')
    const { backend, manager } = setup({ activateFail: id => (id === 'ws-fanfic' ? failure : undefined) })
    await backend.start()
    await expect(backend.switchWorkspace('ws-fanfic')).rejects.toBe(failure)
    expect(backend.activeId).toBe('ws-novel')
    expect(manager.activeId()).toBe('ws-novel')
    expect(manager.snapshot('ws-fanfic').status).toBe('ready')
  })

  it('lets the newest switch win when an older target becomes ready later', async () => {
    let releaseFanfic!: () => void
    const fanficGate = new Promise<void>((resolve) => { releaseFanfic = resolve })
    const { backend } = setup({ startGate: id => (id === 'ws-fanfic' ? fanficGate : undefined) })
    await backend.start()
    const first = backend.switchWorkspace('ws-fanfic')
    const second = backend.switchWorkspace('ws-creative')
    releaseFanfic()
    await expect(first).resolves.toBeUndefined()
    await second
    expect(backend.activeId).toBe('ws-creative')
    expect(backend.host?.id).toBe('ws-creative')
  })

  it('publishes a Host failure and stops only that host', async () => {
    const { backend, hosts } = setup()
    await backend.start()
    backend.hostFailed('ws-novel', new Error('child died'))
    expect(backend.state.phase).toBe('error')
    expect(backend.host).toBeUndefined()
    await Promise.resolve()
    expect(hosts.get('ws-novel')?.stops).toBe(1)
    await backend.stop()
    expect(hosts.get('ws-novel')?.stops).toBe(1)
  })

  it('stops every started host on close', async () => {
    const { backend, hosts } = setup()
    await backend.start()
    await backend.switchWorkspace('ws-fanfic')
    await backend.close()
    expect(hosts.get('ws-novel')?.stops).toBe(1)
    expect(hosts.get('ws-fanfic')?.stops).toBe(1)
    expect(backend.state.phase).toBe('starting')
  })

  it('cancels an in-flight startup and rejects work after close', async () => {
    let release!: () => void
    const gate = new Promise<void>((resolve) => { release = resolve })
    const { backend, hosts } = setup({ startGate: () => gate })
    const starting = backend.start()
    const closing = backend.close()
    release()
    await expect(starting).rejects.toThrow('closed')
    await closing
    expect(hosts.get('ws-novel')?.stops ?? 0).toBe(0)
    await expect(backend.start()).rejects.toThrow('closed')
    await expect(backend.switchWorkspace('ws-fanfic')).rejects.toThrow('closed')
  })

  it('waits for an in-flight switch and stops every host before close resolves', async () => {
    let entered!: () => void
    let release!: () => void
    const switchEntered = new Promise<void>((resolve) => { entered = resolve })
    const gate = new Promise<void>((resolve) => { release = resolve })
    const { backend, hosts } = setup({
      prepareGate: (id) => {
        if (id !== 'ws-fanfic') return undefined
        entered()
        return gate
      },
    })
    await backend.start()

    const switching = backend.switchWorkspace('ws-fanfic')
    await switchEntered
    let closed = false
    const closing = backend.close().then(() => { closed = true })
    await Promise.resolve()
    expect(closed).toBe(false)

    release()
    await expect(switching).resolves.toBeUndefined()
    await closing
    expect(closed).toBe(true)
    expect(backend.activeId).toBe('ws-novel')
    expect(hosts.get('ws-novel')?.stops).toBe(1)
    expect(hosts.get('ws-fanfic')?.starts ?? 0).toBe(0)
  })
})
