import { describe, expect, it, vi } from 'vitest'
import { handleWorkspaceHostFailure } from '../src/workspace-host-failure.ts'

describe('workspace Host failure routing', () => {
  it('reports the active workspace failure for global recovery', () => {
    const reportFatal = vi.fn()
    const log = vi.fn()
    const error = new Error('active host died')
    handleWorkspaceHostFailure({ workspaceId: 'ws-novel', activeWorkspaceId: 'ws-novel', error, reportFatal, log })
    expect(reportFatal).toHaveBeenCalledWith(error)
    expect(log).not.toHaveBeenCalled()
  })

  it('isolates a background or target workspace failure', () => {
    const reportFatal = vi.fn()
    const log = vi.fn()
    const error = new Error('background host died')
    handleWorkspaceHostFailure({ workspaceId: 'ws-fanfic', activeWorkspaceId: 'ws-novel', error, reportFatal, log })
    expect(reportFatal).not.toHaveBeenCalled()
    expect(log).toHaveBeenCalledWith('desktop: workspace ws-fanfic host failed (isolated)', error)
  })

  it('isolates failures when no workspace is active', () => {
    const reportFatal = vi.fn()
    handleWorkspaceHostFailure({
      workspaceId: 'ws-novel', activeWorkspaceId: undefined, error: new Error('no active window'), reportFatal,
      log: vi.fn(),
    })
    expect(reportFatal).not.toHaveBeenCalled()
  })
})
