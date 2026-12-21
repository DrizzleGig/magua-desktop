import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import type { WorkspaceManifest } from '@magua/workspace-core'
import { workspaceFenceSid } from '@deepseek-ai/dsh-sandbox-windows-acl'
import { assertRendererStorageRoot, assertWorkspaceDataRootCoverage } from '../src/workspace-data-roots.ts'
import { applyWorkspaceReadFences } from '../src/workspace-read-fence.ts'
import type { WorkspaceFenceVerification } from '../src/workspace-read-fence.ts'

const VERIFIED: WorkspaceFenceVerification = { auditedObjects: 1, checkedObjects: 1, skippedObjects: 0, repairedObjects: 0, coverage: 'complete' }

function manifest(
  id: string,
  root: string,
  dataRoots: Partial<Record<'library' | 'tasks' | 'backups', string>> = {},
): WorkspaceManifest {
  const workspaceRoot = join(root, 'workspaces', id)
  return {
    schemaVersion: 1,
    workspaceId: id,
    profileId: 'profile_local',
    modeId: 'novel',
    displayName: id,
    storageGeneration: 1,
    runtime: { homeRef: `home_${id}`, profile: 'desktop', defaultPreset: 'long-form' },
    dataRoots: {
      library: dataRoots.library ?? join(workspaceRoot, 'library'),
      tasks: dataRoots.tasks ?? join(workspaceRoot, 'tasks'),
      backups: dataRoots.backups ?? join(workspaceRoot, 'backups'),
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
}

function linkDirectory(target: string, path: string): void {
  symlinkSync(target, path, process.platform === 'win32' ? 'junction' : 'dir')
}

describe('desktop workspace data roots', () => {
  it('accepts missing subdirectories inside each workspace root', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const manifests = [manifest('ws-novel', root), manifest('ws-fanfic', root)]
      const resolved = assertWorkspaceDataRootCoverage(manifests, root)
      expect(resolved).toHaveLength(2)
      expect(resolved[0]).toMatchObject({
        workspaceId: 'ws-novel',
        dataRoots: [
          join(root, 'workspaces', 'ws-novel', 'library'),
          join(root, 'workspaces', 'ws-novel', 'tasks'),
          join(root, 'workspaces', 'ws-novel', 'backups'),
        ],
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a data root outside its own workspace root', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const outside = join(root, 'outside')
      const manifestA = manifest('ws-novel', root, { library: outside })
      expect(() => assertWorkspaceDataRootCoverage([manifestA], root)).toThrow('is outside its workspace root')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a data root that is the workspace root itself', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const manifestA = manifest('ws-novel', root, { library: join(root, 'workspaces', 'ws-novel') })
      expect(() => assertWorkspaceDataRootCoverage([manifestA], root)).toThrow('strictly inside its workspace root')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a data root that is a junction outside the workspace root', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const outside = join(root, 'outside')
      mkdirSync(outside, { recursive: true })
      const workspaceRoot = join(root, 'workspaces', 'ws-novel')
      mkdirSync(workspaceRoot, { recursive: true })
      linkDirectory(outside, join(workspaceRoot, 'library'))
      expect(() => assertWorkspaceDataRootCoverage([manifest('ws-novel', root)], root))
        .toThrow('symbolic link or junction')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a data root junction that points back at the workspace root', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const workspaceRoot = join(root, 'workspaces', 'ws-novel')
      mkdirSync(workspaceRoot, { recursive: true })
      linkDirectory(workspaceRoot, join(workspaceRoot, 'library'))
      expect(() => assertWorkspaceDataRootCoverage([manifest('ws-novel', root)], root))
        .toThrow('symbolic link or junction')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a workspace root that is a junction', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const outside = join(root, 'outside')
      mkdirSync(outside, { recursive: true })
      mkdirSync(join(root, 'workspaces'), { recursive: true })
      linkDirectory(outside, join(root, 'workspaces', 'ws-novel'))
      expect(() => assertWorkspaceDataRootCoverage([manifest('ws-novel', root)], root))
        .toThrow('workspace root for ws-novel must not be a symbolic link or junction')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects a data root that exists as a file', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const workspaceRoot = join(root, 'workspaces', 'ws-novel')
      mkdirSync(workspaceRoot, { recursive: true })
      writeFileSync(join(workspaceRoot, 'library'), 'not a directory')
      expect(() => assertWorkspaceDataRootCoverage([manifest('ws-novel', root)], root))
        .toThrow('is not a directory')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('rejects renderer storage redirected by a junction', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const workspaceRoot = join(root, 'workspaces', 'ws-novel')
      mkdirSync(workspaceRoot, { recursive: true })
      linkDirectory(workspaceRoot, join(root, 'renderer-storage'))
      expect(() => assertRendererStorageRoot([manifest('ws-novel', root)], root))
        .toThrow('renderer storage must not be a symbolic link or junction')
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('accepts normal renderer storage next to the workspaces', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const storage = assertRendererStorageRoot([manifest('ws-novel', root)], root)
      expect(storage).toBe(join(root, 'renderer-storage'))
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })

  it('does not touch the ACL when data roots escape the fenced tree', () => {
    const root = mkdtempSync(join(tmpdir(), 'magua-data-roots-'))
    try {
      const applyWorkspaceFence = vi.fn(() => 1)
      const manifestA = manifest('ws-novel', root, { library: join(root, 'outside') })
      expect(() => applyWorkspaceReadFences([manifestA], root, {
        platform: 'win32',
        module: {
          workspaceFenceSid,
          applyWorkspaceFence,
          verifyWorkspaceFence: () => VERIFIED,
          verifyWorkspaceDeniedForAll: () => VERIFIED,
        },
      })).toThrow('is outside its workspace root')
      expect(applyWorkspaceFence).not.toHaveBeenCalled()
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  })
})
