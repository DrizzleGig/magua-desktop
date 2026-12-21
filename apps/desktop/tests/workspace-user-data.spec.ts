import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { readActiveWorkspaceIdSync, resolveWorkspaceUserDataDirectory } from '../src/workspace-user-data.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'magua-user-data-'))
  roots.push(value)
  return value
}

describe('workspace userData directory', () => {
  it('isolates Electron state by active workspace', () => {
    expect(resolveWorkspaceUserDataDirectory('D:\\Magua', 'ws-novel'))
      .toBe(join(resolve('D:\\Magua'), 'workspaces', 'ws-novel', 'electron-user-data'))
  })

  it('stays on the default path without a valid root and active id', () => {
    expect(resolveWorkspaceUserDataDirectory(undefined, 'ws-novel')).toBeUndefined()
    expect(resolveWorkspaceUserDataDirectory('', 'ws-novel')).toBeUndefined()
    expect(resolveWorkspaceUserDataDirectory('D:\\Magua', undefined)).toBeUndefined()
    expect(resolveWorkspaceUserDataDirectory('D:\\Magua', '../escape')).toBeUndefined()
    expect(resolveWorkspaceUserDataDirectory('D:\\Magua', 'ws/novel')).toBeUndefined()
  })

  it('reads a persisted active id and rejects corrupt registries', async () => {
    const base = await root()
    await writeFile(join(base, 'workspace-registry.json'), JSON.stringify({ activeWorkspaceId: 'ws-fanfic' }), 'utf8')
    expect(readActiveWorkspaceIdSync(base)).toBe('ws-fanfic')
    await writeFile(join(base, 'workspace-registry.json'), '{broken', 'utf8')
    expect(readActiveWorkspaceIdSync(base)).toBeUndefined()
    expect(readActiveWorkspaceIdSync(join(base, 'missing'))).toBeUndefined()
  })
})
