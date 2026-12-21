import { describe, expect, it } from 'vitest'
import { workspaceSessionPartition } from '../src/workspace-session.ts'

describe('workspace session partition', () => {
  it('gives each workspace a distinct persistent partition', () => {
    expect(workspaceSessionPartition('ws-novel')).toBe('persist:magua-ws-novel')
    expect(workspaceSessionPartition('ws-fanfic')).toBe('persist:magua-ws-fanfic')
    expect(workspaceSessionPartition('ws-novel')).not.toBe(workspaceSessionPartition('ws-fanfic'))
  })

  it('keeps the default session when no workspace is active', () => {
    expect(workspaceSessionPartition(undefined)).toBeUndefined()
  })
})
