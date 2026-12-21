// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'
import { addLeaveGuard, runVersionedLeaveGuard, setLeaveGuard } from '../src/client/workspace/leave-guard.ts'
import { installWorkspaceDrain } from '../src/client/workspace-drain.ts'

describe('workspace drain hook', () => {
  afterEach(() => {
    delete window.__maguaWorkspaceDrain
    // Leave the module-level guard set empty for the next test.
    setLeaveGuard(async () => true)()
  })

  it('runs the current leave guard and removes only its own hook', async () => {
    const dispose = installWorkspaceDrain()
    const guard = async (): Promise<boolean> => false
    const removeGuard = addLeaveGuard(guard)
    await expect(window.__maguaWorkspaceDrain?.()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    removeGuard()
    dispose()
    expect(window.__maguaWorkspaceDrain).toBeUndefined()
  })

  it('reports coverage none when no editor registered a guard', async () => {
    const dispose = installWorkspaceDrain()
    await expect(window.__maguaWorkspaceDrain?.()).resolves.toEqual({ ok: true, revision: 0, coverage: 'none' })
    dispose()
  })

  it('reports the saved revision returned by a versioned editor guard', async () => {
    const dispose = installWorkspaceDrain()
    const removeGuard = addLeaveGuard(async () => ({ ok: true, revision: 7, coverage: 'editor' as const }))
    await expect(window.__maguaWorkspaceDrain?.()).resolves.toEqual({ ok: true, revision: 7, coverage: 'editor' })
    removeGuard()
    dispose()
  })

  it('combines several guards and keeps the editor revision', async () => {
    const removePanel = addLeaveGuard(async () => ({ ok: true, revision: 0, coverage: 'panel' as const }))
    const removeEditor = addLeaveGuard(async () => ({ ok: true, revision: 4, coverage: 'editor' as const }))
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 4, coverage: 'editor' })
    removeEditor()
    removePanel()
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'none' })
  })

  it('cancels when any guard refuses and rejects malformed outcomes', async () => {
    const removeRefusing = addLeaveGuard(async () => ({ ok: false, revision: 0, coverage: 'panel' as const }))
    const removeEditor = addLeaveGuard(async () => ({ ok: true, revision: 4, coverage: 'editor' as const }))
    await expect(runVersionedLeaveGuard()).resolves.toMatchObject({ ok: false })
    removeRefusing()
    removeEditor()
    const removeMalformed = addLeaveGuard(async () => ({ ok: true, revision: 3, coverage: 'panel' as const }))
    await expect(runVersionedLeaveGuard()).resolves.toMatchObject({ ok: false })
    removeMalformed()
  })

  it('rejects two different editor revisions', async () => {
    const removeFirst = addLeaveGuard(async () => ({ ok: true, revision: 4, coverage: 'editor' as const }))
    const removeSecond = addLeaveGuard(async () => ({ ok: true, revision: 5, coverage: 'editor' as const }))
    await expect(runVersionedLeaveGuard()).resolves.toMatchObject({ ok: false })
    removeFirst()
    removeSecond()
  })
})
