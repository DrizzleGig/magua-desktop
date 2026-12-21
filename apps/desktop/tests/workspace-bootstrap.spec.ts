import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { bootstrapWorkspaces } from '../src/workspace-bootstrap.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'magua-r23b1c-'))
  roots.push(value)
  return value
}

describe('desktop workspace bootstrap', () => {
  it('does nothing when the registry is absent and creation is not requested', async () => {
    const base = await root()
    const result = await bootstrapWorkspaces({ root: base, profileId: 'profile_local', syntax: 'win32' })
    expect(result.manifests).toEqual([])
    expect(result.active).toBeUndefined()
  })

  it('creates four workspaces only when explicitly requested', async () => {
    const base = await root()
    const result = await bootstrapWorkspaces({ root: base, profileId: 'profile_local', syntax: 'win32', create: true })
    expect(result.manifests.map(item => item.workspaceId)).toEqual([
      'ws-novel', 'ws-fanfic', 'ws-roleplay', 'ws-creative',
    ])
    expect(result.active?.workspaceId).toBe('ws-novel')
    expect(result.manifests.every(item => item.status === 'preparing')).toBe(true)
  })

  it('loads an existing registry without recreating it and honors the active id', async () => {
    const base = await root()
    await bootstrapWorkspaces({ root: base, profileId: 'profile_local', syntax: 'win32', create: true })
    const result = await bootstrapWorkspaces({
      root: base,
      profileId: 'profile_local',
      syntax: 'win32',
      activeId: 'ws-fanfic',
    })
    expect(result.manifests).toHaveLength(4)
    expect(result.active?.workspaceId).toBe('ws-fanfic')
  })

  it('rejects an active id that is not registered', async () => {
    const base = await root()
    await expect(bootstrapWorkspaces({
      root: base,
      profileId: 'profile_local',
      syntax: 'win32',
      activeId: 'ws-missing',
    })).rejects.toThrow('not registered')
  })
})
