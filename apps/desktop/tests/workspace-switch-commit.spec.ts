/** The post-drain workspace switch commit restores registry, backend, window and freeze ownership on failure. */
import { describe, expect, it, vi } from 'vitest'
import { WorkspaceActivationStaleError } from '@magua/workspace-core'
import {
  commitWorkspaceSwitch,
  type WorkspaceSwitchCommitOptions,
} from '../src/workspace-switch-commit.ts'

interface TestWindow {
  readonly id: string
  destroyed: boolean
}

function fixture() {
  const calls: string[] = []
  const previousWindow: TestWindow = { id: 'previous', destroyed: false }
  const nextWindow: TestWindow = { id: 'next', destroyed: false }
  const state: {
    activeWorkspace: string | undefined
    backendActive: string | undefined
    frozen: boolean
  } = { activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: true }
  let mainWindow: TestWindow | undefined = previousWindow
  const options: WorkspaceSwitchCommitOptions<TestWindow> = {
    previousWorkspaceId: 'ws-a',
    targetWorkspaceId: 'ws-b',
    previousWindow,
    currentWorkspaceId: () => state.activeWorkspace,
    backendActiveId: () => state.backendActive,
    setActiveWorkspace: (workspaceId) => {
      calls.push(`set-active:${workspaceId}`)
      state.activeWorkspace = workspaceId
    },
    setRegistryActive: async (workspaceId) => { calls.push(`registry:${workspaceId}`) },
    switchBackend: async (workspaceId) => {
      calls.push(`backend:${workspaceId}`)
      state.activeWorkspace = workspaceId
      state.backendActive = workspaceId
    },
    isQuitting: () => false,
    createWindow: () => {
      calls.push('create-window')
      mainWindow = nextWindow
      return nextWindow
    },
    navigateWindow: async (window) => { calls.push(`navigate:${window.id}`) },
    showWindow: (window) => { calls.push(`show:${window.id}`) },
    destroyWindow: (window) => {
      calls.push(`destroy:${window.id}`)
      window.destroyed = true
    },
    isWindowDestroyed: window => window.destroyed,
    setMainWindow: (window) => {
      calls.push(`main-window:${window?.id ?? 'none'}`)
      mainWindow = window
    },
    unfreeze: async () => {
      calls.push('unfreeze')
      state.frozen = false
    },
    logRestoreFailure: vi.fn(),
    reportRollbackFailure: vi.fn(),
    reportFailure: vi.fn(async () => {}),
  }
  return {
    calls,
    options,
    previousWindow,
    nextWindow,
    state,
    getMainWindow: () => mainWindow,
  }
}

describe('workspace switch transaction', () => {
  it('commits the target only after its replacement window has been shown', async () => {
    const test = fixture()
    expect(await commitWorkspaceSwitch(test.options)).toBe(true)
    expect(test.calls).toEqual([
      'registry:ws-b',
      'backend:ws-b',
      'create-window',
      'navigate:next',
      'show:next',
      'destroy:previous',
    ])
    expect(test.state).toEqual({ activeWorkspace: 'ws-b', backendActive: 'ws-b', frozen: true })
    expect(test.getMainWindow()).toBe(test.nextWindow)
    expect(test.calls).not.toContain('unfreeze')
    expect(test.options.reportFailure).not.toHaveBeenCalled()
  })

  it('does not touch the backend or window when persisting the target fails', async () => {
    const test = fixture()
    const error = new Error('registry unavailable')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      setRegistryActive: async () => { throw error },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.getMainWindow()).toBe(test.previousWindow)
    expect(test.calls).toEqual(['main-window:previous', 'set-active:ws-a', 'unfreeze'])
    expect(options.reportFailure).toHaveBeenCalledWith(error)
    expect(options.reportRollbackFailure).not.toHaveBeenCalled()
  })

  it('restores the registry after a backend failure and reports the original failure', async () => {
    const test = fixture()
    const error = new Error('Host unavailable')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      switchBackend: async (workspaceId) => {
        test.calls.push(`backend:${workspaceId}`)
        if (workspaceId === 'ws-b') throw error
      },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.calls).toEqual([
      'registry:ws-b',
      'backend:ws-b',
      'main-window:previous',
      'backend:ws-a',
      'set-active:ws-a',
      'registry:ws-a',
      'unfreeze',
    ])
    expect(options.reportFailure).toHaveBeenCalledWith(error)
  })

  it('restores active state and registry when a backend failure leaves the target active', async () => {
    const test = fixture()
    const error = new Error('publish failed')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      switchBackend: async (workspaceId) => {
        test.calls.push(`backend:${workspaceId}`)
        if (workspaceId === 'ws-b') {
          test.state.activeWorkspace = 'ws-b'
          throw error
        }
        test.state.activeWorkspace = 'ws-a'
        test.state.backendActive = 'ws-a'
      },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.calls).toContain('registry:ws-a')
    expect(test.calls).toContain('set-active:ws-a')
    expect(options.reportFailure).toHaveBeenCalledWith(error)
    expect(test.getMainWindow()).toBe(test.previousWindow)
  })

  it('restores the previous backend and registry when the target window fails to navigate', async () => {
    const test = fixture()
    const error = new Error('navigation failed')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      navigateWindow: async () => { throw error },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.nextWindow.destroyed).toBe(true)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.getMainWindow()).toBe(test.previousWindow)
    expect(test.calls).toContain('backend:ws-a')
    expect(test.calls).toContain('registry:ws-a')
    expect(options.reportFailure).toHaveBeenCalledWith(error)
  })

  it('restores the previous state when window creation throws before returning a window', async () => {
    const test = fixture()
    const error = new Error('window creation failed')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      createWindow: () => { throw error },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.getMainWindow()).toBe(test.previousWindow)
    expect(test.calls).toEqual([
      'registry:ws-b',
      'backend:ws-b',
      'main-window:previous',
      'backend:ws-a',
      'set-active:ws-a',
      'registry:ws-a',
      'unfreeze',
    ])
    expect(options.reportFailure).toHaveBeenCalledWith(error)
  })

  it('reports a failed rollback instead of claiming the previous workspace is restored', async () => {
    const test = fixture()
    const targetError = new Error('new window failed')
    const rollbackError = new Error('previous backend unavailable')
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      switchBackend: async (workspaceId) => {
        if (workspaceId === 'ws-b') {
          test.state.activeWorkspace = 'ws-b'
          test.state.backendActive = 'ws-b'
          throw targetError
        }
        test.calls.push(`rollback-attempt:${workspaceId}`)
        throw rollbackError
      },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(options.reportRollbackFailure).toHaveBeenCalledWith(rollbackError)
    expect(options.reportFailure).not.toHaveBeenCalled()
    expect(test.state).toEqual({ activeWorkspace: 'ws-b', backendActive: 'ws-b', frozen: false })
    expect(test.getMainWindow()).toBe(test.previousWindow)
  })

  it('restores registry and active state after a stale backend activation without a dialog', async () => {
    const test = fixture()
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      switchBackend: async () => { throw new WorkspaceActivationStaleError('ws-b') },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.calls).toEqual([
      'registry:ws-b',
      'main-window:previous',
      'set-active:ws-a',
      'registry:ws-a',
      'unfreeze',
    ])
    expect(options.reportFailure).not.toHaveBeenCalled()
    expect(options.reportRollbackFailure).not.toHaveBeenCalled()
  })

  it('rolls back when the backend publishes no active target', async () => {
    const test = fixture()
    const options: WorkspaceSwitchCommitOptions<TestWindow> = {
      ...test.options,
      switchBackend: async (workspaceId) => {
        test.calls.push(`backend:${workspaceId}`)
        test.state.activeWorkspace = workspaceId
      },
    }
    expect(await commitWorkspaceSwitch(options)).toBe(false)
    expect(test.state).toEqual({ activeWorkspace: 'ws-a', backendActive: 'ws-a', frozen: false })
    expect(test.calls).toContain('registry:ws-a')
    expect(test.calls).toContain('unfreeze')
    expect(options.reportFailure).not.toHaveBeenCalled()
  })
})
