import { describe, expect, it } from 'vitest'
import {
  assertWorkspaceHostRuntimeIdentity,
  capabilitiesForMode,
  parseWorkspaceHostIdentity,
  workspaceHostIdentity,
} from '../src/index.ts'

describe('workspace Host identity', () => {
  it('fixes the preset and capabilities for each mode', () => {
    expect(workspaceHostIdentity('ws-novel', 'novel')).toEqual({
      schema: 1,
      workspaceId: 'ws-novel',
      modeId: 'novel',
      presetId: 'long-form',
      capabilities: { pluginCode: true, novelLibrary: true },
    })
    expect(workspaceHostIdentity('ws-fanfic', 'fanfic').presetId).toBe('fanfic')
    expect(workspaceHostIdentity('ws-roleplay', 'roleplay').presetId).toBe('character-chat')
    expect(workspaceHostIdentity('ws-creative', 'creative')).toMatchObject({
      presetId: 'creative',
      capabilities: { pluginCode: false, novelLibrary: false },
    })
    expect(capabilitiesForMode('creative')).toEqual({ pluginCode: false, novelLibrary: false })
  })

  it('rejects an unsafe workspace id or unknown mode', () => {
    expect(() => workspaceHostIdentity('../escape', 'novel')).toThrow(/invalid workspace id/)
    expect(() => workspaceHostIdentity('ws-a', 'unknown' as never)).toThrow(/invalid mode/)
  })

  it('parses a complete record and rejects malformed fields', () => {
    expect(parseWorkspaceHostIdentity(workspaceHostIdentity('ws-a', 'fanfic'))).toEqual(workspaceHostIdentity('ws-a', 'fanfic'))
    const valid = workspaceHostIdentity('ws-a', 'novel')
    expect(() => parseWorkspaceHostIdentity(null)).toThrow(/object/)
    expect(() => parseWorkspaceHostIdentity({ ...valid, schema: 2 })).toThrow(/schema/)
    expect(() => parseWorkspaceHostIdentity({ ...valid, workspaceId: 'bad id' })).toThrow(/workspaceId/)
    expect(() => parseWorkspaceHostIdentity({ ...valid, modeId: 'other' })).toThrow(/modeId/)
    expect(() => parseWorkspaceHostIdentity({ ...valid, presetId: '' })).toThrow(/presetId/)
    expect(() => parseWorkspaceHostIdentity({ ...valid, capabilities: { pluginCode: true } })).toThrow(/booleans/)
  })

  it('requires the launch fields to match the profile identity exactly', () => {
    const identity = workspaceHostIdentity('ws-a', 'novel')
    const launch = { workspaceId: 'ws-a', modeId: 'novel', presetId: 'long-form' }
    expect(() => assertWorkspaceHostRuntimeIdentity(identity, launch)).not.toThrow()
    expect(() => assertWorkspaceHostRuntimeIdentity(identity, { ...launch, workspaceId: 'ws-b' })).toThrow(/profile is ws-a/)
    expect(() => assertWorkspaceHostRuntimeIdentity(identity, { ...launch, modeId: 'fanfic' })).toThrow(/profile mode novel/)
    expect(() => assertWorkspaceHostRuntimeIdentity(identity, { ...launch, modeId: 'nope' })).toThrow(/invalid modeId/)
    expect(() => assertWorkspaceHostRuntimeIdentity(identity, { ...launch, presetId: 'fanfic' })).toThrow(/launch preset/)
    expect(() => assertWorkspaceHostRuntimeIdentity({ ...identity, presetId: 'fanfic' }, launch)).toThrow(/does not match mode/)
    expect(() => assertWorkspaceHostRuntimeIdentity({
      ...identity,
      capabilities: { pluginCode: false, novelLibrary: true },
    }, launch)).toThrow(/capabilities do not match/)
  })
})
