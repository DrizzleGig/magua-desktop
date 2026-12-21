import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { resolveRecoveryProfileTarget } from '../src/recovery-profile.ts'

describe('fatal-recovery profile target', () => {
  it('uses the default desktop profile outside workspace mode', () => {
    const fallback = { profile: 'D:\\DSH\\profiles\\desktop', lock: 'D:\\DSH\\profiles\\desktop\\lock' }
    expect(resolveRecoveryProfileTarget(undefined, fallback)).toBe(fallback)
  })

  it('binds recovery to the active workspace profile', () => {
    const fallback = { profile: 'D:\\DSH\\profiles\\desktop', lock: 'D:\\DSH\\profiles\\desktop\\lock' }
    const active = { workspaceId: 'ws-fanfic', profile: 'D:\\Magua\\workspaces\\ws-fanfic\\dsh-home\\profiles\\desktop' }
    expect(resolveRecoveryProfileTarget(active, fallback)).toEqual({
      profile: active.profile,
      lock: join(active.profile, 'lock'),
      workspaceId: 'ws-fanfic',
    })
  })
})
