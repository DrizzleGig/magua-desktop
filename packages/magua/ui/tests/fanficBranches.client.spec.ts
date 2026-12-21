/** Fan-fiction branch registry: strict parsing, sanitizing, and failure-safe storage. */
import { describe, expect, it } from 'vitest'
import type { CanonException } from '@magua/api-novel/types'
import {
  availableFanficBranches,
  checkFanficBranchName,
  FANFIC_BRANCHES_STORAGE_KEY,
  FANFIC_BRANCH_NAME_MAX_LENGTH,
  isMainFanficBranch,
  loadFanficBranches,
  MAIN_FANFIC_BRANCH,
  parseFanficBranches,
  sanitizeFanficBranchIds,
  saveFanficBranches,
  type FanficBranchesStorage,
} from '../src/client/fanficBranches.ts'

interface MemoryStorage extends FanficBranchesStorage {
  readonly data: Map<string, string>
}

function memoryStorage(initial: Record<string, string> = {}): MemoryStorage {
  const data = new Map<string, string>(Object.entries(initial))
  return {
    data,
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value) },
  }
}

function exception(branchId: string): CanonException {
  return {
    id: `canon-exception.v1:${branchId}`,
    branchId,
    entryId: 'e1',
    entryName: '陈默',
    issueKind: 'state-conflict',
    chapterId: 'c1',
    evidenceHash: 'hash',
    issueFingerprint: `fingerprint-${branchId}`,
    decision: 'allow',
    reason: '理由',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    revision: 1,
  }
}

describe('fanficBranches helper', () => {
  it('defaults to main when nothing, corrupt JSON, or an unknown schema is stored', () => {
    expect(FANFIC_BRANCHES_STORAGE_KEY).toBe('magua.fanfic.branches')
    expect(MAIN_FANFIC_BRANCH).toBe('main')
    const corrupt = [
      '{',
      'null',
      '[]',
      '"main"',
      '{"schemaVersion":2,"books":{"b1":["if线"]}}',
      '{"schemaVersion":1,"books":[]}',
      '{"schemaVersion":1,"books":{"b1":"if线"}}',
      '{"books":null}',
    ]
    for (const raw of corrupt) {
      const storage = memoryStorage({ [FANFIC_BRANCHES_STORAGE_KEY]: raw })
      expect(loadFanficBranches(storage, 'b1')).toEqual(['main'])
      expect(parseFanficBranches(raw)).toEqual({})
    }
    expect(loadFanficBranches(memoryStorage(), 'b1')).toEqual(['main'])
    expect(loadFanficBranches(null, 'b1')).toEqual(['main'])
  })

  it('reads the legacy bare map, keeps main, dedupes, and drops blank or non-string ids', () => {
    const legacy = JSON.stringify({
      b1: ['  if线 ', 'if线', '', '   ', 5, null, 'main', 'Main', 'side', 'side'],
      b2: 'not-an-array',
      '': ['orphan'],
      b3: [12, false],
    })
    const storage = memoryStorage({ [FANFIC_BRANCHES_STORAGE_KEY]: legacy })
    expect(loadFanficBranches(storage, 'b1')).toEqual(['main', 'if线', 'side'])
    expect(loadFanficBranches(storage, 'b2')).toEqual(['main'])
    expect(loadFanficBranches(storage, 'b3')).toEqual(['main'])
    expect(parseFanficBranches(legacy)).toEqual({ b1: ['main', 'if线', 'side'] })
  })

  it('sanitizes a mixed list to main first with trimmed unique string ids', () => {
    expect(sanitizeFanficBranchIds([
      '  alt  ', 'ALT', 'main', 'MAIN', '主線', '', '   ', 7, undefined, null, 'alt',
    ])).toEqual(['main', 'alt', '主線'])
    expect(sanitizeFanficBranchIds([])).toEqual(['main'])
    expect(sanitizeFanficBranchIds(['x'.repeat(FANFIC_BRANCH_NAME_MAX_LENGTH + 1)])).toEqual(['main'])
    expect(sanitizeFanficBranchIds(['bad\u0000id', 'bad\nid'])).toEqual(['main'])
  })

  it('saves per book, reloads the new branch, and keeps other books intact', () => {
    const storage = memoryStorage()
    expect(saveFanficBranches(storage, 'b1', ['main', 'if线'])).toEqual(['main', 'if线'])
    expect(saveFanficBranches(storage, 'b2', ['side'])).toEqual(['main', 'side'])
    expect(loadFanficBranches(storage, 'b1')).toEqual(['main', 'if线'])
    expect(loadFanficBranches(storage, 'b2')).toEqual(['main', 'side'])
    expect(loadFanficBranches(storage, 'b3')).toEqual(['main'])

    const stored = JSON.parse(storage.data.get(FANFIC_BRANCHES_STORAGE_KEY) ?? '') as {
      schemaVersion: number
      books: Record<string, string[]>
    }
    expect(stored.schemaVersion).toBe(1)
    expect(stored.books.b1).toEqual(['main', 'if线'])
    expect(stored.books.b2).toEqual(['main', 'side'])
  })

  it('accepts a versioned document and drops invalid values inside it', () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      books: {
        b1: ['alt', 42, '', ' alt ', 'MAIN', '第二轮'],
        b2: ['side'],
      },
    })
    const storage = memoryStorage({ [FANFIC_BRANCHES_STORAGE_KEY]: raw })
    expect(loadFanficBranches(storage, 'b1')).toEqual(['main', 'alt', '第二轮'])
    expect(loadFanficBranches(storage, 'b2')).toEqual(['main', 'side'])
  })

  it('returns defaults instead of throwing when storage reads or writes fail', () => {
    const throwingRead: FanficBranchesStorage = {
      getItem: () => { throw new Error('SecurityError: storage denied') },
      setItem: () => {},
    }
    expect(loadFanficBranches(throwingRead, 'b1')).toEqual(['main'])
    expect(saveFanficBranches(throwingRead, 'b1', ['if线'])).toBeNull()

    let writes = 0
    const throwingWrite: FanficBranchesStorage = {
      getItem: () => null,
      setItem: () => { writes += 1; throw new Error('QuotaExceededError') },
    }
    expect(saveFanficBranches(throwingWrite, 'b1', ['if线'])).toBeNull()
    expect(writes).toBe(1)
  })

  it('treats main in any casing as reserved', () => {
    expect(isMainFanficBranch('main')).toBe(true)
    expect(isMainFanficBranch(' MAIN ')).toBe(true)
    expect(isMainFanficBranch('Main')).toBe(true)
    expect(isMainFanficBranch('main线')).toBe(false)
  })

  it('validates names with consistent trimming and case-insensitive comparison', () => {
    expect(checkFanficBranchName('   ', ['main'])).toEqual({ ok: false, reason: 'empty' })
    expect(checkFanficBranchName('main', ['main'])).toEqual({ ok: false, reason: 'reserved' })
    expect(checkFanficBranchName('  MAIN ', ['main'])).toEqual({ ok: false, reason: 'reserved' })
    expect(checkFanficBranchName('If线', ['if线'])).toEqual({ ok: false, reason: 'duplicate' })
    expect(checkFanficBranchName(' if线 ', ['IF线'])).toEqual({ ok: false, reason: 'duplicate' })
    expect(checkFanficBranchName(' 新线 ', ['if线'])).toEqual({ ok: true, id: '新线' })
    expect(checkFanficBranchName('x'.repeat(FANFIC_BRANCH_NAME_MAX_LENGTH + 1), [])).toEqual({ ok: false, reason: 'invalid' })
    expect(checkFanficBranchName('bad\u0007line', [])).toEqual({ ok: false, reason: 'invalid' })
  })

  it('collects branches from stored ids and exception records without duplicates', () => {
    expect(availableFanficBranches(['main', 'if线'], [exception('main'), exception('side'), exception('if线'), exception(' Main ')]))
      .toEqual(['main', 'if线', 'side'])
    expect(availableFanficBranches([], [])).toEqual(['main'])
  })
})
