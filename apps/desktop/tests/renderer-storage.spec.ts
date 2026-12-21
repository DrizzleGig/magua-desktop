import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { migrateLegacyWorkspacePartitions, workspaceRendererStorageRoot } from '../src/renderer-storage.ts'

const roots: string[] = []

function scratch(): string {
  const root = mkdtempSync(join(tmpdir(), 'magua-renderer-storage-'))
  roots.push(root)
  return root
}

function partition(root: string, workspace: string, name: string, content: string): string {
  const directory = join(root, 'workspaces', workspace, 'electron-user-data', 'Partitions', name)
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'Local Storage'), content)
  return directory
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('renderer storage root', () => {
  it('is a stable directory beside the registry, not inside a workspace userData', () => {
    const root = scratch()
    expect(workspaceRendererStorageRoot(root)).toBe(join(root, 'renderer-storage'))
  })

  it('moves every legacy magua partition into the stable root', () => {
    const root = scratch()
    const novel = partition(root, 'ws-novel', 'magua-ws-novel', 'NOVEL')
    const fanfic = partition(root, 'ws-novel', 'magua-ws-fanfic', 'FANFIC')
    // Non-Magua partitions are not ours to move.
    const foreign = join(root, 'workspaces', 'ws-novel', 'electron-user-data', 'Partitions', 'other-partition')
    mkdirSync(foreign, { recursive: true })

    const migrations = migrateLegacyWorkspacePartitions(root)
    expect(migrations).toHaveLength(2)
    expect(migrations.every(migration => migration.moved)).toBe(true)
    expect(existsSync(novel)).toBe(false)
    expect(existsSync(fanfic)).toBe(false)
    expect(existsSync(foreign)).toBe(true)
    const target = join(workspaceRendererStorageRoot(root), 'Partitions')
    expect(readFileSync(join(target, 'magua-ws-novel', 'Local Storage'), 'utf8')).toBe('NOVEL')
    expect(readFileSync(join(target, 'magua-ws-fanfic', 'Local Storage'), 'utf8')).toBe('FANFIC')
  })

  it('keeps an existing target partition and leaves the legacy copy in place', () => {
    const root = scratch()
    const legacy = partition(root, 'ws-novel', 'magua-ws-novel', 'OLD')
    const target = join(workspaceRendererStorageRoot(root), 'Partitions', 'magua-ws-novel')
    mkdirSync(target, { recursive: true })
    writeFileSync(join(target, 'Local Storage'), 'LIVE')

    const migrations = migrateLegacyWorkspacePartitions(root)
    expect(migrations).toEqual([{ partition: 'magua-ws-novel', from: legacy, to: target, moved: false }])
    expect(readFileSync(join(target, 'Local Storage'), 'utf8')).toBe('LIVE')
    expect(readFileSync(join(legacy, 'Local Storage'), 'utf8')).toBe('OLD')
  })

  it('resolves a duplicated partition to its newest copy and leaves the stale one', () => {
    const root = scratch()
    const stale = partition(root, 'ws-fanfic', 'magua-ws-fanfic', 'STALE')
    const newest = partition(root, 'ws-novel', 'magua-ws-fanfic', 'NEWEST')
    const oldTime = new Date(2020, 0, 1)
    utimesSync(join(stale, 'Local Storage'), oldTime, oldTime)

    const migrations = migrateLegacyWorkspacePartitions(root)
    expect(migrations).toHaveLength(2)
    expect(migrations.filter(migration => migration.moved)).toEqual([
      { partition: 'magua-ws-fanfic', from: newest, to: join(workspaceRendererStorageRoot(root), 'Partitions', 'magua-ws-fanfic'), moved: true },
    ])
    expect(readFileSync(join(workspaceRendererStorageRoot(root), 'Partitions', 'magua-ws-fanfic', 'Local Storage'), 'utf8')).toBe('NEWEST')
    expect(existsSync(stale)).toBe(true)
    expect(readFileSync(join(stale, 'Local Storage'), 'utf8')).toBe('STALE')
  })

  it('is a no-op when the workspaces directory does not exist', () => {
    expect(migrateLegacyWorkspacePartitions(scratch())).toEqual([])
  })
})
