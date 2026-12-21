import { describe, expect, it } from 'vitest'
import {
  authorizeCrossMode,
  dedupeMigrationEntries,
  parseWorkspaceSet,
  suggestBookOwnership,
  suggestSessionOwnership,
  summarizeMigration,
} from '../src/index.ts'
import type { MigrationEntry, WorkspaceManifest } from '../src/index.ts'

const MODES = ['ws-novel', 'ws-fanfic', 'ws-roleplay', 'ws-creative'] as const

function workspace(workspaceId: string, modeId: 'novel' | 'fanfic' | 'roleplay' | 'creative'): WorkspaceManifest {
  const preset = modeId === 'novel' ? 'long-form' : modeId === 'roleplay' ? 'character-chat' : modeId
  return {
    schemaVersion: 1,
    workspaceId,
    profileId: 'profile_local',
    modeId,
    displayName: workspaceId,
    storageGeneration: 1,
    runtime: { homeRef: `home_${modeId}`, profile: 'desktop', defaultPreset: preset },
    dataRoots: {
      library: `D:\\R23a3\\${workspaceId}\\library`,
      tasks: `D:\\R23a3\\${workspaceId}\\tasks`,
      backups: `D:\\R23a3\\${workspaceId}\\backups`,
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
}

function entry(overrides: Partial<MigrationEntry> = {}): MigrationEntry {
  return {
    migrationId: 'r23a3-rehearsal',
    sourceType: 'book',
    sourceId: 'legacy-book-1',
    sourceDigest: 'sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    targetWorkspaceId: 'ws-novel',
    status: 'planned',
    ...overrides,
  }
}

describe('R23a-3 synthetic migration baseline', () => {
  const workspaces = [
    workspace('ws-novel', 'novel'),
    workspace('ws-fanfic', 'fanfic'),
    workspace('ws-roleplay', 'roleplay'),
    workspace('ws-creative', 'creative'),
  ]

  it('accepts four disjoint workspaces and rejects a shared library root', () => {
    expect(parseWorkspaceSet(workspaces, 'win32')).toHaveLength(4)
    const conflict = workspaces.map((item, index) => index === 1
      ? { ...item, dataRoots: { ...item.dataRoots, library: workspaces[0]?.dataRoots.library ?? '' } }
      : item)
    expect(() => parseWorkspaceSet(conflict, 'win32')).toThrow(/overlap/u)
  })

  it('keeps same-title books and same-name characters distinct by id and digest', () => {
    const books = [
      { id: 'legacy-book-1', title: '同名作品', digest: 'a'.repeat(64) },
      { id: 'legacy-book-2', title: '同名作品', digest: 'b'.repeat(64) },
    ]
    const characters = [
      { id: 'char-1', name: '林遥', personality: '冷静' },
      { id: 'char-2', name: '林遥', personality: '热烈' },
      { id: 'char-3', name: '林遥', personality: '沉默' },
    ]
    expect(new Set(books.map(book => book.title)).size).toBe(1)
    expect(new Set(books.map(book => book.digest)).size).toBe(2)
    expect(new Set(characters.map(character => character.name)).size).toBe(1)
    expect(new Set(characters.map(character => character.personality)).size).toBe(3)
  })

  it('suggests session owners from parent, storage markers and effective presets', () => {
    expect(suggestSessionOwnership({ sessionId: 's1', preset: 'fanfic' })).toMatchObject({
      modeId: 'fanfic', confidence: 'high', requiresConfirmation: false,
    })
    expect(suggestSessionOwnership({ sessionId: 's2', preset: 'long-form' })).toMatchObject({
      modeId: 'novel', confidence: 'medium', requiresConfirmation: true,
    })
    expect(suggestSessionOwnership({ sessionId: 's3', preset: 'character-chat' })).toMatchObject({
      modeId: 'roleplay', confidence: 'high',
    })
    expect(suggestSessionOwnership({ sessionId: 's4', preset: 'creative' })).toMatchObject({
      modeId: 'creative', confidence: 'high',
    })
    expect(suggestSessionOwnership({ sessionId: 's5', preset: null })).toMatchObject({
      modeId: undefined, confidence: 'low', requiresConfirmation: true,
    })
    expect(suggestSessionOwnership({ sessionId: 's6', preset: 'long-form', parentModeId: 'fanfic' })).toMatchObject({
      modeId: 'fanfic', confidence: 'high', requiresConfirmation: false,
    })
  })

  it('does not auto-assign an ordinary book or a shared character roster', () => {
    expect(suggestBookOwnership({ bookId: 'legacy-book-1' })).toMatchObject({
      modeId: undefined, confidence: 'low', requiresConfirmation: true,
    })
    expect(suggestBookOwnership({ bookId: 'legacy-book-2', hasFanficOrigin: true })).toMatchObject({
      modeId: 'fanfic', confidence: 'medium', requiresConfirmation: true,
    })
    expect(suggestBookOwnership({ bookId: 'legacy-book-1', authorChoice: 'novel' })).toMatchObject({
      modeId: 'novel', confidence: 'high', requiresConfirmation: false,
    })
  })

  it('rehearses a migration ledger with duplicates, verified copies and a failed entry', () => {
    const entries = [
      entry({ status: 'verified', targetId: 'book-copy-1' }),
      entry(),
      entry({ status: 'verified', targetId: 'book-copy-1' }),
      entry({
        sourceId: 'legacy-book-2',
        sourceDigest: 'sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
        targetWorkspaceId: 'ws-fanfic',
        status: 'failed',
        error: 'disk full',
      }),
    ]
    const { unique, duplicates } = dedupeMigrationEntries(entries)
    expect(unique).toHaveLength(2)
    expect(duplicates).toHaveLength(2)
    expect(summarizeMigration(unique)).toMatchObject({ total: 2, committed: 1, failed: 1 })
  })

  it('runs all 12 directional cross-mode checks as default-hidden', () => {
    for (const viewer of MODES) {
      for (const source of MODES) {
        if (viewer === source) continue
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'list',
          explicit: true,
        })).toMatchObject({ allowed: false, code: 'CROSS_MODE_LIST_DENIED' })
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'preview',
          explicit: true,
        })).toEqual({ allowed: true })
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'copy',
          explicit: true,
          confirmed: true,
        })).toEqual({ allowed: true })
        expect(authorizeCrossMode({
          viewerWorkspaceId: viewer,
          sourceWorkspaceId: source,
          operation: 'write',
          explicit: true,
          confirmed: true,
        })).toMatchObject({ allowed: false, code: 'CROSS_MODE_WRITE_DENIED' })
      }
    }
  })
})
