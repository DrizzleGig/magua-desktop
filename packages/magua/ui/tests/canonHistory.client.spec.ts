/** Whole-book canon check history storage. */
import { describe, expect, it } from 'vitest'
import type { CanonIssue } from '@magua/api-novel/types'
import {
  CANON_HISTORY_LIMIT,
  CANON_HISTORY_STORAGE_KEY,
  loadCanonHistory,
  saveCanonHistory,
  type CanonHistoryEntry,
  type CanonHistoryStorage,
} from '../src/client/canonHistory.ts'

class MemoryStorage implements CanonHistoryStorage {
  readonly values = new Map<string, string>()

  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

function issue(message: string): CanonIssue {
  return { kind: 'state-conflict', severity: 'warning', message }
}

function entry(id: string, messages: string[] = ['一个问题']): CanonHistoryEntry {
  return {
    id,
    checkedAt: `2026-12-07T00:00:0${id}.000Z`,
    checkedChapters: 3,
    checkedEntries: 2,
    truncated: false,
    issues: messages.map(issue),
  }
}

describe('canon history', () => {
  it('keeps each book separate, newest first, capped at the limit', () => {
    const storage = new MemoryStorage()
    for (let id = 1; id <= CANON_HISTORY_LIMIT + 1; id += 1) {
      saveCanonHistory(storage, 'b1', entry(String(id)))
    }
    saveCanonHistory(storage, 'b2', entry('9'))
    const first = loadCanonHistory(storage, 'b1')
    expect(first).toHaveLength(CANON_HISTORY_LIMIT)
    expect(first[0]?.id).toBe(String(CANON_HISTORY_LIMIT + 1))
    expect(first.at(-1)?.id).toBe('2')
    expect(loadCanonHistory(storage, 'b2')).toHaveLength(1)
  })

  it('replaces an entry with the same id instead of duplicating it', () => {
    const storage = new MemoryStorage()
    saveCanonHistory(storage, 'b1', entry('1', ['旧问题']))
    saveCanonHistory(storage, 'b1', entry('1', ['新问题']))
    const entries = loadCanonHistory(storage, 'b1')
    expect(entries).toHaveLength(1)
    expect(entries[0]?.issues[0]?.message).toBe('新问题')
  })

  it('ignores corrupt documents and invalid entries', () => {
    const storage = new MemoryStorage()
    storage.setItem(CANON_HISTORY_STORAGE_KEY, '{not json')
    expect(loadCanonHistory(storage, 'b1')).toEqual([])

    storage.setItem(CANON_HISTORY_STORAGE_KEY, JSON.stringify({
      schemaVersion: 1,
      books: {
        b1: [entry('1'), { id: 'bad', checkedAt: 'x' }, { ...entry('2'), issues: [{ kind: 1 }] }],
      },
    }))
    const entries = loadCanonHistory(storage, 'b1')
    expect(entries.map(item => item.id)).toEqual(['1'])
  })

  it('returns the new entry even when storage refuses the write', () => {
    const storage: CanonHistoryStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded') },
    }
    const entries = saveCanonHistory(storage, 'b1', entry('1'))
    expect(entries).toHaveLength(1)
    expect(entries[0]?.id).toBe('1')
  })
})
