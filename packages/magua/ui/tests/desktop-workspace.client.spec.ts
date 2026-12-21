// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  enableDesktopWorkspaceIsolation,
  readDesktopWorkspaceIsolation,
  switchDesktopWorkspace,
  type DesktopWorkspaceBridge,
} from '../src/client/desktop-workspace.ts'

function setBridge(bridge: DesktopWorkspaceBridge | undefined): void {
  Object.defineProperty(window, 'dshDesktopWorkspace', { configurable: true, value: bridge })
}

afterEach(() => {
  setBridge(undefined)
})

describe('desktop workspace bridge', () => {
  it('keeps Web behavior when the Desktop bridge is absent', async () => {
    await expect(switchDesktopWorkspace('novel')).resolves.toBe(true)
  })

  it('activates the Desktop workspace for the selected mode', async () => {
    const switchMode = vi.fn(async () => true)
    setBridge({ switchMode })
    await expect(switchDesktopWorkspace('fanfic')).resolves.toBe(true)
    expect(switchMode).toHaveBeenCalledWith('fanfic')
  })

  it('refuses to commit the UI mode when Desktop activation fails', async () => {
    setBridge({ switchMode: async () => false })
    await expect(switchDesktopWorkspace('creative')).resolves.toBe(false)
  })

  it('reads the Desktop isolation status without inventing one for Web', async () => {
    await expect(readDesktopWorkspaceIsolation()).resolves.toBeNull()
    setBridge({ switchMode: async () => true, isolationStatus: async () => ({ isolated: false }) })
    await expect(readDesktopWorkspaceIsolation()).resolves.toBe(false)
    setBridge({ switchMode: async () => true, isolationStatus: async () => ({ isolated: true }) })
    await expect(readDesktopWorkspaceIsolation()).resolves.toBe(true)
    setBridge({ switchMode: async () => true, isolationStatus: async () => { throw new Error('unreadable') } })
    await expect(readDesktopWorkspaceIsolation()).resolves.toBeNull()
  })

  it('creates isolated workspaces only through an explicit Desktop bridge result', async () => {
    await expect(enableDesktopWorkspaceIsolation()).resolves.toBe(false)
    setBridge({ switchMode: async () => true, enableIsolation: async () => true })
    await expect(enableDesktopWorkspaceIsolation()).resolves.toBe(true)
    setBridge({ switchMode: async () => true, enableIsolation: async () => false })
    await expect(enableDesktopWorkspaceIsolation()).resolves.toBe(false)
    setBridge({ switchMode: async () => true, enableIsolation: async () => { throw new Error('failed') } })
    await expect(enableDesktopWorkspaceIsolation()).resolves.toBe(false)
  })
})
