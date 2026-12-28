import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceManifest } from '@magua/workspace-core'
import { workspaceFenceSid } from '@deepseek-ai/dsh-sandbox-windows-acl'
import {
  applyWorkspaceReadFences, assertCompleteFenceAudit, fenceRendererStorage, reverifyWorkspaceReadFences, workspaceRootFor,
} from '../src/workspace-read-fence.ts'
import type { WorkspaceFenceVerification, WorkspaceFenceVerify } from '../src/workspace-read-fence.ts'

const VERIFIED: WorkspaceFenceVerification = { auditedObjects: 9, checkedObjects: 2, skippedObjects: 0, repairedObjects: 0, coverage: 'complete' }

function manifest(id: string, mode: WorkspaceManifest['modeId'], root: string): WorkspaceManifest {
  const workspaceRoot = join(root, 'workspaces', id)
  return {
    schemaVersion: 1,
    workspaceId: id,
    profileId: 'profile_local',
    modeId: mode,
    displayName: id,
    storageGeneration: 1,
    runtime: { homeRef: `home_${mode}`, profile: 'desktop', defaultPreset: mode },
    dataRoots: {
      library: join(workspaceRoot, 'library'),
      tasks: join(workspaceRoot, 'tasks'),
      backups: join(workspaceRoot, 'backups'),
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
}

describe('desktop workspace read fence', () => {
  it('applies every workspace root with exactly the other workspaces denied', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      const manifests = [manifest('ws-novel', 'novel', root), manifest('ws-fanfic', 'fanfic', root)]
      const calls: Array<{ root: string; denied: readonly string[]; own: string | undefined }> = []
      const verified: Array<{ root: string; own: string; denied: readonly string[] }> = []
      const applications = applyWorkspaceReadFences(manifests, root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: (workspaceRoot, denied, own) => {
            calls.push({ root: workspaceRoot, denied, own })
            return 3
          },
          verifyWorkspaceFence: (workspaceRoot, ownFenceSid, denied) => {
            verified.push({ root: workspaceRoot, own: ownFenceSid, denied })
            return VERIFIED
          },
          verifyWorkspaceDeniedForAll: () => VERIFIED,
        },
      })
      const novelRoot = realpathSync.native(workspaceRootFor(root, manifests[0]!))
      const fanficRoot = realpathSync.native(workspaceRootFor(root, manifests[1]!))
      const novelFence = workspaceFenceSid(novelRoot)
      const fanficFence = workspaceFenceSid(fanficRoot)
      expect(applications).toEqual([
        { workspaceId: 'ws-novel', workspaceRoot: novelRoot, fenceSid: novelFence, applied: 3, verification: VERIFIED },
        { workspaceId: 'ws-fanfic', workspaceRoot: fanficRoot, fenceSid: fanficFence, applied: 3, verification: VERIFIED },
      ])
      expect(calls).toEqual([
        { root: novelRoot, denied: [fanficFence], own: novelFence },
        { root: fanficRoot, denied: [novelFence], own: fanficFence },
      ])
      expect(verified).toEqual([
        { root: novelRoot, own: novelFence, denied: [fanficFence] },
        { root: fanficRoot, own: fanficFence, denied: [novelFence] },
      ])
      expect(applications[0]?.verification.coverage).toBe('complete')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('is a no-op off Windows and never calls the ACL seam', () => {
    const applyWorkspaceFence = vi.fn(() => 1)
    const verifyWorkspaceFence = vi.fn(() => VERIFIED)
    const verifyWorkspaceDeniedForAll = vi.fn(() => VERIFIED)
    expect(applyWorkspaceReadFences([manifest('ws-novel', 'novel', 'C:\\Magua')], 'C:\\Magua', {
      platform: 'linux',
      module: { workspaceFenceSid, applyWorkspaceFence, verifyWorkspaceFence, verifyWorkspaceDeniedForAll },
    })).toEqual([])
    expect(applyWorkspaceFence).not.toHaveBeenCalled()
    expect(verifyWorkspaceFence).not.toHaveBeenCalled()
    expect(verifyWorkspaceDeniedForAll).not.toHaveBeenCalled()
  })

  it('propagates an ACL failure so the Host never starts against an unfenced tree', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      expect(() => applyWorkspaceReadFences([manifest('ws-novel', 'novel', root)], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: () => { throw new Error('ACL denied') },
          verifyWorkspaceFence: () => VERIFIED,
          verifyWorkspaceDeniedForAll: () => VERIFIED,
        },
      })).toThrow('ACL denied')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('propagates a proven effective-access violation before any Host starts', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      expect(() => applyWorkspaceReadFences([manifest('ws-novel', 'novel', root)], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: () => 0,
          verifyWorkspaceFence: () => { throw new Error('readable-by-foreign-fence') },
          verifyWorkspaceDeniedForAll: () => VERIFIED,
        },
        verifyOptions: { maxObjects: 10, deadlineMs: 50 },
      })).toThrow('readable-by-foreign-fence')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('fences the stable renderer storage against every workspace token', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      const manifests = [manifest('ws-novel', 'novel', root), manifest('ws-fanfic', 'fanfic', root)]
      const legacy = join(root, 'workspaces', 'ws-novel', 'electron-user-data', 'Partitions', 'magua-ws-novel')
      mkdirSync(legacy, { recursive: true })
      writeFileSync(join(legacy, 'Local Storage'), 'LEGACY')
      const applied: Array<{ root: string; denied: readonly string[] }> = []
      const verified: Array<{ root: string; denied: readonly string[] }> = []
      const result = fenceRendererStorage(manifests, root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: (workspaceRoot, denied) => {
            applied.push({ root: workspaceRoot, denied })
            return 2
          },
          verifyWorkspaceFence: () => VERIFIED,
          verifyWorkspaceDeniedForAll: (storageRoot, denied) => {
            verified.push({ root: storageRoot, denied })
            return VERIFIED
          },
        },
      })
      const storageRoot = realpathSync.native(join(root, 'renderer-storage'))
      const novelFence = workspaceFenceSid(realpathSync.native(workspaceRootFor(root, manifests[0]!)))
      const fanficFence = workspaceFenceSid(realpathSync.native(workspaceRootFor(root, manifests[1]!)))
      const partitionTarget = join(storageRoot, 'Partitions', 'magua-ws-novel')
      expect(result).toMatchObject({
        root: storageRoot,
        applied: 4,
        migrations: [],
        verification: VERIFIED,
      })
      expect(applied).toEqual([
        { root: storageRoot, denied: [novelFence, fanficFence] },
        { root: legacy, denied: [novelFence, fanficFence] },
      ])
      expect(verified).toEqual([
        { root: legacy, denied: [novelFence, fanficFence] },
        { root: storageRoot, denied: [novelFence, fanficFence] },
      ])
      expect(existsSync(partitionTarget)).toBe(false)
      expect(readFileSync(join(legacy, 'Local Storage'), 'utf8')).toBe('LEGACY')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([
    { errors: [], expected: 1, success: true },
    { errors: [2], expected: 2, success: true },
    { errors: [2, 2], expected: 3, success: true },
    { errors: [2, 2, 2], expected: 4, success: true },
    { errors: [2, 2, 2, 2], expected: 4, success: false },
    { errors: [5], expected: 1, success: false },
    { errors: [2, 5], expected: 2, success: false },
    { errors: [3], expected: 1, success: false },
    { errors: [2, 2], expected: 2, success: false, slow: true },
    { errors: [2, 2], expected: 3, success: false, partial: true },
  ])('requires a full renderer audit after temporary journal loss %#',
    ({ errors, expected, success, slow = false, partial = false }) => {
      const root = mkdtempSync(join(tmpdir(), 'magua-renderer-race-'))
      const calls: string[] = []
      const clock = vi.spyOn(performance, 'now').mockImplementation(() => slow && calls.length >= 2 ? 300 : 0)
      try {
        const verify = () => fenceRendererStorage([manifest('ws-novel', 'novel', root)], root, {
          platform: 'win32',
          module: {
            workspaceFenceSid,
            applyWorkspaceFence: () => 1,
            verifyWorkspaceFence: () => VERIFIED,
            verifyWorkspaceDeniedForAll: storageRoot => {
              const code = errors[calls.length]
              calls.push(storageRoot)
              if (code !== undefined) {
                throw Object.assign(new Error('DIPS-journal'), { api: 'GetNamedSecurityInfoW', win32Code: code })
              }
              return partial ? { ...VERIFIED, coverage: 'bounded' } : VERIFIED
            },
          },
        })
        if (success) expect(verify()?.verification).toBe(VERIFIED)
        else if (partial) expect(verify).toThrow(/bounded/)
        else expect(verify).toThrow('DIPS-journal')
        expect(calls).toHaveLength(expected)
        expect(new Set(calls).size).toBe(1)
      } finally {
        clock.mockRestore()
        rmSync(root, { recursive: true, force: true })
      }
    })

  it('leaves renderer storage alone off Windows', () => {
    const applied = vi.fn(() => 0)
    expect(fenceRendererStorage([manifest('ws-novel', 'novel', 'C:\\Magua')], 'C:\\Magua', {
      platform: 'linux',
      module: {
        workspaceFenceSid,
        applyWorkspaceFence: applied,
        verifyWorkspaceFence: () => VERIFIED,
        verifyWorkspaceDeniedForAll: () => VERIFIED,
      },
    })).toBeUndefined()
    expect(applied).not.toHaveBeenCalled()
  })

  it('refuses to start when the workspace effective-access audit is bounded', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      expect(() => applyWorkspaceReadFences([manifest('ws-novel', 'novel', root)], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: () => 0,
          verifyWorkspaceFence: () => ({ ...VERIFIED, coverage: 'bounded' }),
          verifyWorkspaceDeniedForAll: () => VERIFIED,
        },
      })).toThrow('workspace fence ws-novel effective-access audit stopped early (bounded')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses an incomplete effective-access audit with skipped objects', () => {
    expect(() => assertCompleteFenceAudit(
      { ...VERIFIED, skippedObjects: 1, coverage: 'incomplete' },
      'workspace fence ws-novel',
    )).toThrow('effective-access audit stopped early (incomplete; audited 9, probed 2, skipped 1)')
  })

  it('refuses to start when the renderer storage effective-access audit is bounded', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      expect(() => fenceRendererStorage([manifest('ws-novel', 'novel', root)], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: () => 0,
          verifyWorkspaceFence: () => VERIFIED,
          verifyWorkspaceDeniedForAll: () => ({ ...VERIFIED, coverage: 'bounded' }),
        },
      })).toThrow('renderer storage fence')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses to start when a legacy partition audit is bounded', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      const legacy = join(root, 'workspaces', 'ws-novel', 'electron-user-data', 'Partitions', 'magua-ws-novel')
      mkdirSync(legacy, { recursive: true })
      writeFileSync(join(legacy, 'Local Storage'), 'LEGACY')
      expect(() => fenceRendererStorage([manifest('ws-novel', 'novel', root)], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence: () => 0,
          verifyWorkspaceFence: () => VERIFIED,
          verifyWorkspaceDeniedForAll: (storageRoot) => (
            storageRoot === legacy ? { ...VERIFIED, coverage: 'bounded' } : VERIFIED
          ),
        },
      })).toThrow('legacy renderer storage fence')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('re-runs the effective-access audit with repair on every fence before a Host is prepared again', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      const manifests = [manifest('ws-novel', 'novel', root), manifest('ws-fanfic', 'fanfic', root)]
      const verifyWorkspaceFence = vi.fn<WorkspaceFenceVerify>(() => VERIFIED)
      const verifyWorkspaceDeniedForAll = (): WorkspaceFenceVerification => VERIFIED
      const module = {
        workspaceFenceSid,
        applyWorkspaceFence: () => 0,
        verifyWorkspaceFence,
        verifyWorkspaceDeniedForAll,
      }
      const cached = applyWorkspaceReadFences(manifests, root, { platform: 'win32', module })
      verifyWorkspaceFence.mockClear()
      reverifyWorkspaceReadFences(cached, manifests, root, { platform: 'win32', module })
      expect(verifyWorkspaceFence).toHaveBeenCalledTimes(2)
      for (const call of verifyWorkspaceFence.mock.calls) {
        expect(call[3]).toMatchObject({ repair: true })
      }
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('refuses to start when a workspace fence root or SID drifted from the boot record', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-read-fence-'))
    try {
      const manifests = [manifest('ws-novel', 'novel', root)]
      const module = {
        workspaceFenceSid,
        applyWorkspaceFence: () => 0,
        verifyWorkspaceFence: () => VERIFIED,
        verifyWorkspaceDeniedForAll: () => VERIFIED,
      }
      const cached = applyWorkspaceReadFences(manifests, root, { platform: 'win32', module })
      const drifted = cached.map((item, index) => index === 0 ? { ...item, fenceSid: 'S-1-4-0-0-0' } : item)
      expect(() => reverifyWorkspaceReadFences(drifted, manifests, root, { platform: 'win32', module }))
        .toThrow('workspace fence identity changed for ws-novel')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
