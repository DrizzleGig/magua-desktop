import { describe, expect, it } from 'vitest'
import {
  DesktopWorkspaceBusyError,
  mergeQuitInspections,
  mergeTaskActivity,
  WorkspaceOperationGate,
} from '../src/workspace-lifecycle.ts'

describe('workspace lifecycle aggregation', () => {
  it('merges every Host quit inspection', () => {
    expect(mergeQuitInspections([])).toBeUndefined()
    expect(mergeQuitInspections([
      { activeTasks: false, scheduledTasks: false },
      { activeTasks: true, scheduledTasks: false },
    ])).toEqual({ activeTasks: true, scheduledTasks: false })
    expect(mergeQuitInspections([
      { activeTasks: false, scheduledTasks: true },
      { activeTasks: true, scheduledTasks: false },
    ])).toEqual({ activeTasks: true, scheduledTasks: true })
    expect(mergeQuitInspections([
      { activeTasks: false, scheduledTasks: false },
      'unknown',
    ])).toBe('unknown')
  })

  it('reports active tasks when any Host still has them', () => {
    expect(mergeTaskActivity([])).toBe(false)
    expect(mergeTaskActivity([false, false])).toBe(false)
    expect(mergeTaskActivity([false, true])).toBe(true)
  })

  it('blocks workspace changes while an operation is prepared and releases afterwards', () => {
    const gate = new WorkspaceOperationGate()
    expect(gate.reason).toBeUndefined()
    const release = gate.begin('update')
    expect(gate.reason).toBe('update')
    expect(() => gate.assertAvailable()).toThrow(DesktopWorkspaceBusyError)
    expect(() => gate.assertAvailable()).toThrow(/update is being prepared/)
    release()
    expect(gate.reason).toBeUndefined()
    expect(() => gate.assertAvailable()).not.toThrow()
  })

  it('does not let a repeated request release the first operation', () => {
    const gate = new WorkspaceOperationGate()
    const release = gate.begin('quit')
    const noop = gate.begin('update')
    expect(gate.reason).toBe('quit')
    noop()
    expect(gate.reason).toBe('quit')
    release()
    expect(gate.reason).toBeUndefined()
  })

  it('releases only the operation that acquired the gate', () => {
    const gate = new WorkspaceOperationGate()
    const releaseQuit = gate.begin('quit')
    releaseQuit()
    const releaseUpdate = gate.begin('update')
    releaseQuit()
    expect(gate.reason).toBe('update')
    releaseUpdate()
    expect(gate.reason).toBeUndefined()
  })
})
