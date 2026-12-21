import { describe, expect, it } from 'vitest'
import { assistantStorageKey, defaultAssistantOpen, readAssistantOpen } from '../src/client/layoutState.ts'

function storage(initial: Record<string, string> = {}) {
  const entries = new Map(Object.entries(initial))
  return { getItem: (key: string) => entries.get(key) ?? null, entries }
}

describe('per-mode layout state', () => {
  it('scopes the assistant key by mode', () => {
    expect(assistantStorageKey('novel')).toBe('magua.assistantOpen.novel')
    expect(assistantStorageKey('fanfic')).toBe('magua.assistantOpen.fanfic')
    expect(assistantStorageKey(null)).toBe('magua.assistantOpen.none')
  })

  it('opens the fan-fiction assistant by default and widens the novel default', () => {
    expect(defaultAssistantOpen('fanfic', 1024)).toBe(true)
    expect(defaultAssistantOpen('novel', 1024)).toBe(false)
    expect(defaultAssistantOpen('novel', 1500)).toBe(true)
    expect(defaultAssistantOpen(null, 1024)).toBe(false)
  })

  it('honors a stored preference for the current mode only', () => {
    const store = storage({
      'magua.assistantOpen.novel': '0',
      'magua.assistantOpen.fanfic': '0',
    })
    expect(readAssistantOpen(store, 'novel', 1500)).toBe(false)
    expect(readAssistantOpen(store, 'fanfic', 1500)).toBe(false)
    expect(readAssistantOpen(store, 'roleplay', 1500)).toBe(true)
  })
})
