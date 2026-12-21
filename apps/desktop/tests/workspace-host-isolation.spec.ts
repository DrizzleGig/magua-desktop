import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveHostLauncherEntry, workspaceHostIsolation } from '../src/workspace-host-isolation.ts'

const RUNTIME = join('C:\\', 'Magua', 'resources', 'app.asar', 'dsh')
const LAUNCHER = join(RUNTIME, 'node_modules', '@deepseek-ai', 'dsh-sandbox-windows-acl', 'lib', 'host-launcher.js')

describe('resolveHostLauncherEntry', () => {
  it('resolves the packaged launcher on Windows when it exists', () => {
    expect(resolveHostLauncherEntry(RUNTIME, { platform: 'win32', exists: () => true })).toBe(LAUNCHER)
  })

  it('resolves nothing off Windows', () => {
    expect(resolveHostLauncherEntry(RUNTIME, { platform: 'darwin', exists: () => true, required: true })).toBeUndefined()
  })

  it('fails closed for a packaged Windows runtime that lacks the launcher', () => {
    expect(() => resolveHostLauncherEntry(RUNTIME, { platform: 'win32', exists: () => false, required: true }))
      .toThrow('has no restricted-token Host launcher')
    expect(resolveHostLauncherEntry(RUNTIME, { platform: 'win32', exists: () => false })).toBeUndefined()
  })
})

describe('workspaceHostIsolation', () => {
  const fences = [
    { workspaceId: 'ws-novel', fenceSid: 'S-1-4-1-2-2' },
    { workspaceId: 'ws-fanfic', fenceSid: 'S-1-4-3-4-2' },
    { workspaceId: 'ws-roleplay', fenceSid: 'S-1-4-5-6-2' },
  ]

  it('carries the workspace fence and denies every other workspace on the IPC pipe', () => {
    expect(workspaceHostIsolation('C:\\rt\\host-launcher.js', fences, 'ws-fanfic')).toEqual({
      launcherEntry: 'C:\\rt\\host-launcher.js',
      fenceSid: 'S-1-4-3-4-2',
      deniedFenceSids: ['S-1-4-1-2-2', 'S-1-4-5-6-2'],
    })
  })

  it('refuses a workspace with no fence instead of starting it unisolated', () => {
    expect(() => workspaceHostIsolation('C:\\rt\\host-launcher.js', fences, 'ws-creative'))
      .toThrow('has no Windows read fence')
  })
})
