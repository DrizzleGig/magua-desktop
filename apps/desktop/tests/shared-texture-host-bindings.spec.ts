import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { DesktopHostChild, DesktopHostChannel } from '../src/host-process.ts'

const fake = vi.hoisted(() => {
  interface PresenterOptions {
    allocateReceipt?: () => number
    isActive?: () => boolean
  }
  const instances: FakePresenter[] = []
  class FakePresenter {
    readonly options: PresenterOptions
    readonly requests: Array<{ request: unknown; host: unknown }> = []
    readonly reset = vi.fn(async (_options?: unknown) => {})
    readonly dispose = vi.fn(async () => {})
    readonly rendererImported = vi.fn()
    readonly rendererReleased = vi.fn()
    constructor(_window: unknown, _hop: string, _load: unknown, options: PresenterOptions = {}) {
      this.options = options
      instances.push(this)
    }
    async request(request: unknown, host: unknown): Promise<unknown> {
      this.requests.push({ request, host })
      return { echoed: request, host }
    }
  }
  return { instances, FakePresenter }
})
vi.mock('../src/shared-texture/presenter.ts', () => ({
  DesktopSharedTexturePresenter: fake.FakePresenter,
}))
import { createDesktopSharedTextures } from '../src/shared-texture/main.ts'

function attach(channel: DesktopHostChannel, pid: number, sent: unknown[]) {
  const child: DesktopHostChild = {
    pid,
    connected: true,
    send: (message, callback) => {
      sent.push(message)
      callback?.(null)
      return true
    },
    kill: () => true,
  }
  return channel.attach(child, { fail: vi.fn(), stopping: () => false })
}

describe('shared-texture Host bindings', () => {
  beforeEach(() => { fake.instances.length = 0 })

  it('creates an independent presenter and channel for each workspace Host instance', () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    const single = fake.instances[0]!
    expect(single.options.isActive?.()).toBe(true)
    const novel = textures.bindHost('ws-novel')
    const fanfic = textures.bindHost('ws-fanfic')
    const [novelPresenter, fanficPresenter] = fake.instances.slice(1)
    expect(novel.channel).not.toBe(fanfic.channel)
    expect(novel.channel).not.toBe(textures.channel)
    expect(novel.instanceId).not.toBe(fanfic.instanceId)
    expect(novelPresenter!.options.isActive?.()).toBe(false)
    expect(fanficPresenter!.options.isActive?.()).toBe(false)
    novel.activate()
    expect(novelPresenter!.options.isActive?.()).toBe(true)
    expect(fanficPresenter!.options.isActive?.()).toBe(false)
    fanfic.activate()
    expect(novelPresenter!.options.isActive?.()).toBe(false)
    expect(fanficPresenter!.options.isActive?.()).toBe(true)
  })

  it('routes a control request only through the channel bound to its Host instance', async () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    const novel = textures.bindHost('ws-novel')
    textures.bindHost('ws-fanfic')
    const [novelPresenter, fanficPresenter] = fake.instances.slice(1)
    const sent: unknown[] = []
    const receive = attach(novel.channel, 101, sent)
    expect(receive({ type: 'shared-texture', requestId: 1, request: { op: 'capabilities' } })).toBe(true)
    await vi.waitFor(() => { expect(sent).toHaveLength(1) })
    expect(novelPresenter!.requests).toHaveLength(1)
    expect(novelPresenter!.requests[0]?.host).toMatchObject({
      pid: 101, workspaceId: 'ws-novel', instanceId: novel.instanceId,
    })
    expect(fanficPresenter!.requests).toHaveLength(0)
    expect(sent[0]).toMatchObject({ type: 'shared-texture', requestId: 1, value: { echoed: { op: 'capabilities' } } })
  })

  it('revokes and rejects an older Host instance when its workspace gets a new binding', async () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    const first = textures.bindHost('ws-novel')
    first.activate()
    const firstPresenter = fake.instances[1]!
    const sent: unknown[] = []
    const receive = attach(first.channel, 111, sent)
    const replacement = textures.bindHost('ws-novel')
    const replacementPresenter = fake.instances[2]!
    expect(firstPresenter.dispose).toHaveBeenCalledOnce()
    expect(firstPresenter.options.isActive?.()).toBe(false)
    expect(replacementPresenter.options.isActive?.()).toBe(false)
    expect(receive({ type: 'shared-texture', requestId: 1, request: { op: 'capabilities' } })).toBe(true)
    await vi.waitFor(() => { expect(sent).toHaveLength(1) })
    expect(sent[0]).toMatchObject({
      type: 'shared-texture',
      requestId: 1,
      error: 'Shared-texture Host binding is no longer current',
    })
    expect(firstPresenter.requests).toHaveLength(0)
    expect(() => first.activate()).toThrow('no longer current')
    replacement.activate()
    expect(replacementPresenter.options.isActive?.()).toBe(true)
  })

  it('uses one receipt sequence and forwards renderer settlement to every Host presenter', () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    textures.bindHost('ws-novel')
    textures.bindHost('ws-fanfic')
    const [single, novel, fanfic] = fake.instances
    const allocate = [single!.options.allocateReceipt!, novel!.options.allocateReceipt!, fanfic!.options.allocateReceipt!]
    expect(allocate.map(next => next())).toEqual([1, 2, 3])
    textures.rendererImported(7, { syncToken: 'token' })
    textures.rendererReleased(7)
    for (const presenter of [single!, novel!, fanfic!]) {
      expect(presenter.rendererImported).toHaveBeenCalledWith(7, { syncToken: 'token' })
      expect(presenter.rendererReleased).toHaveBeenCalledWith(7)
    }
  })

  it('fans reset and dispose out across live bindings and stops using disposed Hosts', async () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    textures.bindHost('ws-novel')
    const fanfic = textures.bindHost('ws-fanfic')
    const [single, novelPresenter, fanficPresenter] = fake.instances
    await textures.reset({ gpuProcessGone: true })
    expect(single!.reset).toHaveBeenCalledWith({ gpuProcessGone: true })
    expect(novelPresenter!.reset).toHaveBeenCalledWith({ gpuProcessGone: true })
    expect(fanficPresenter!.reset).toHaveBeenCalledWith({ gpuProcessGone: true })
    await fanfic.dispose()
    await fanfic.dispose()
    expect(fanficPresenter!.dispose).toHaveBeenCalledOnce()
    const resets = fanficPresenter!.reset.mock.calls.length
    await textures.reset()
    expect(single!.reset).toHaveBeenCalledTimes(2)
    expect(novelPresenter!.reset).toHaveBeenCalledTimes(2)
    expect(fanficPresenter!.reset.mock.calls.length).toBe(resets)
    textures.rendererReleased(9)
    expect(single!.rendererReleased).toHaveBeenCalledWith(9)
    expect(novelPresenter!.rendererReleased).toHaveBeenCalledWith(9)
    expect(fanficPresenter!.rendererReleased).not.toHaveBeenCalledWith(9)
    expect(() => fanfic.activate()).toThrow('no longer current')
  })

  it('global dispose revokes workspace bindings and keeps only the single-Host channel', async () => {
    const textures = createDesktopSharedTextures('/app', () => undefined)
    const novel = textures.bindHost('ws-novel')
    novel.activate()
    const [single, novelPresenter] = fake.instances
    await textures.dispose()
    expect(single!.dispose).toHaveBeenCalledOnce()
    expect(novelPresenter!.dispose).toHaveBeenCalledOnce()
    expect(novelPresenter!.options.isActive?.()).toBe(false)
    expect(() => novel.activate()).toThrow('no longer current')
    expect(single!.options.isActive?.()).toBe(true)
  })
})
