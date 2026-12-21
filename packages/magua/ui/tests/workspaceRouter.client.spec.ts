import { afterEach, describe, expect, it, vi } from 'vitest'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { ONBOARDING_STORAGE_KEY, type OnboardingStorage } from '../src/client/onboarding/state.ts'
import { PANEL } from '../src/client/workspace/mode-registry.ts'
import { createWorkspaceRouter } from '../src/client/workspace/workspace-router.ts'
import { WORKSPACE_STORAGE_KEY } from '../src/client/workspace/workspace-state.ts'
import { setLeaveGuard } from '../src/client/workspace/leave-guard.ts'

class MemoryStorage implements OnboardingStorage {
  readonly values = new Map<string, string>()
  getItem(key: string): string | null { return this.values.get(key) ?? null }
  setItem(key: string, value: string): void { this.values.set(key, value) }
  removeItem(key: string): void { this.values.delete(key) }
}

function storageWithMode(mode: 'novel' | 'fanfic' | 'roleplay' | 'creative' | null): MemoryStorage {
  const storage = new MemoryStorage()
  storage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({
    version: 1,
    hasApiKey: true,
    hasCompletedOnboarding: true,
    activeMode: mode,
  }))
  return storage
}

afterEach(() => {
  vi.restoreAllMocks()
})

describe('workspace router', () => {
  it('opens an allowed panel and remembers it for the mode', async () => {
    const storage = storageWithMode('novel')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })

    await expect(router.openPanel(PANEL.library, 'sidebar')).resolves.toMatchObject({
      status: 'opened',
      panelId: PANEL.library,
      mode: 'novel',
    })
    expect(panels).toEqual([PANEL.library])
    expect(JSON.parse(storage.getItem(WORKSPACE_STORAGE_KEY) ?? '{}')).toMatchObject({
      lastPanel: { novel: PANEL.library },
    })
    await router.openPanel(PANEL.settings, 'page')
    expect(JSON.parse(storage.getItem(WORKSPACE_STORAGE_KEY) ?? '{}')).toMatchObject({
      lastPanel: { novel: PANEL.library },
    })
  })

  it('opens global panels in every mode and blocks a hidden panel without selecting it', async () => {
    const storage = storageWithMode('roleplay')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })

    await expect(router.openPanel(PANEL.settings, 'page')).resolves.toMatchObject({ status: 'opened' })
    await expect(router.openPanel(PANEL.home, 'sidebar')).resolves.toMatchObject({
      status: 'blocked',
      allowedModes: ['novel', 'fanfic'],
    })
    expect(panels).toEqual([PANEL.settings])
  })

  it('restores the last valid panel and falls back to the mode default', async () => {
    const storage = storageWithMode('novel')
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      version: 1,
      lastPanel: { novel: PANEL.library },
    }))
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    await expect(router.restore()).resolves.toMatchObject({ status: 'opened', panelId: PANEL.library })
    expect(panels).toEqual([PANEL.library])

    const second = storageWithMode('roleplay')
    second.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      version: 1,
      lastPanel: { roleplay: PANEL.library },
    }))
    const secondPanels: MainPanelId[] = []
    const secondRouter = createWorkspaceRouter({ selectPanel: (id) => { secondPanels.push(id) }, storage: second })
    await secondRouter.restore()
    expect(secondPanels).toEqual([PANEL.roleplay])
  })

  it('lets the newest navigation win when an older guard resolves later', async () => {
    const storage = storageWithMode('novel')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    let releaseFirst!: () => void
    const firstGate = new Promise<boolean>((resolve) => { releaseFirst = () => { resolve(true) } })
    let calls = 0
    const dispose = setLeaveGuard(async () => {
      calls += 1
      return calls === 1 ? firstGate : true
    })
    const first = router.openPanel(PANEL.library, 'sidebar')
    const second = router.openPanel(PANEL.settings, 'page')
    expect(router.activationId()).toBeGreaterThanOrEqual(2)
    releaseFirst()
    await expect(first).resolves.toMatchObject({ status: 'cancelled', panelId: PANEL.library })
    await expect(second).resolves.toMatchObject({ status: 'opened', panelId: PANEL.settings })
    expect(panels).toEqual([PANEL.settings])
    dispose()
  })

  it('asks the editor guard before changing panels in the same mode', async () => {
    const storage = storageWithMode('novel')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    const guard = vi.fn(async () => false)
    const dispose = setLeaveGuard(guard)
    await expect(router.openPanel(PANEL.library, 'sidebar')).resolves.toMatchObject({ status: 'cancelled' })
    expect(guard).toHaveBeenCalledTimes(1)
    expect(panels).toEqual([])
    dispose()
  })

  it('cancels a mode switch when the editor guard refuses, then completes it when allowed', async () => {
    const storage = storageWithMode('novel')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    const clearGuard = setLeaveGuard(async () => false)
    await expect(router.requestModeSwitch()).resolves.toMatchObject({ status: 'cancelled' })
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('novel')
    clearGuard()

    const allowGuard = setLeaveGuard(async () => true)
    await expect(router.requestModeSwitch()).resolves.toMatchObject({ status: 'mode-switch' })
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBeNull()
    expect(panels).toEqual([PANEL.onboarding])
    allowGuard()
  })

  it('enters a mode at its default panel and persists the mode', async () => {
    const storage = storageWithMode(null)
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    await expect(router.enterMode('creative')).resolves.toMatchObject({
      status: 'opened',
      panelId: PANEL.creative,
      mode: 'creative',
    })
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('creative')
    expect(panels).toEqual([PANEL.creative])
  })

  it('cancels a pending mode switch back to the previous mode and remembered panel', async () => {
    const storage = storageWithMode('novel')
    storage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify({
      version: 1,
      lastPanel: { novel: PANEL.library },
    }))
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    const allowGuard = setLeaveGuard(async () => true)
    await router.requestModeSwitch()
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBeNull()

    await expect(router.cancelModeSwitch()).resolves.toMatchObject({
      status: 'opened', mode: 'novel', panelId: PANEL.library,
    })
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('novel')
    expect(panels).toEqual([PANEL.onboarding, PANEL.library])
    await expect(router.cancelModeSwitch()).resolves.toMatchObject({ status: 'invalid' })
    allowGuard()
  })

  it('lets a confirmed deep link switch to an owning mode', async () => {
    const storage = storageWithMode('roleplay')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({
      selectPanel: (id) => { panels.push(id) },
      storage,
      confirm: () => true,
    })
    await expect(router.openPanel(PANEL.library, 'deep-link')).resolves.toMatchObject({
      status: 'opened',
      mode: 'novel',
    })
    expect(panels).toEqual([PANEL.library])
  })

  it('blocks a deep link when Desktop cannot activate the owning workspace', async () => {
    const storage = storageWithMode('roleplay')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({
      selectPanel: (id) => { panels.push(id) },
      storage,
      confirm: () => true,
      switchMode: async () => false,
    })
    await expect(router.openPanel(PANEL.library, 'deep-link')).resolves.toMatchObject({
      status: 'blocked',
      allowedModes: ['novel', 'fanfic'],
    })
    expect(panels).toEqual([])
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('roleplay')
  })

  it('does not commit a deep-link mode switch after a newer navigation wins', async () => {
    const storage = storageWithMode('roleplay')
    const panels: MainPanelId[] = []
    let entered!: () => void
    let release!: (value: boolean) => void
    const switchEntered = new Promise<void>((resolve) => { entered = resolve })
    const switchResult = new Promise<boolean>((resolve) => { release = resolve })
    const router = createWorkspaceRouter({
      selectPanel: (id) => { panels.push(id) },
      storage,
      confirm: () => true,
      switchMode: () => {
        entered()
        return switchResult
      },
    })

    const first = router.openPanel(PANEL.library, 'deep-link')
    await switchEntered
    await expect(router.openPanel(PANEL.settings, 'page')).resolves.toMatchObject({ status: 'opened' })
    release(true)

    await expect(first).resolves.toMatchObject({ status: 'cancelled', panelId: PANEL.library })
    expect(panels).toEqual([PANEL.settings])
    expect(JSON.parse(storage.getItem(ONBOARDING_STORAGE_KEY) ?? '{}').activeMode).toBe('roleplay')
  })

  it('blocks an unconfirmed deep link and an unknown panel', async () => {
    const storage = storageWithMode('roleplay')
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    await expect(router.openPanel(PANEL.library, 'deep-link')).resolves.toMatchObject({ status: 'blocked' })
    await expect(router.openPanel('missing-panel' as MainPanelId, 'page')).resolves.toMatchObject({ status: 'blocked' })
    expect(panels).toEqual([])
  })

  it('routes a missing mode to onboarding', async () => {
    const storage = storageWithMode(null)
    const panels: MainPanelId[] = []
    const router = createWorkspaceRouter({ selectPanel: (id) => { panels.push(id) }, storage })
    await expect(router.openPanel(PANEL.library, 'sidebar')).resolves.toMatchObject({ status: 'invalid' })
    expect(panels).toEqual([PANEL.onboarding])
  })
})
