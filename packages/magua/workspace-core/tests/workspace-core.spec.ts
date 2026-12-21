import { describe, expect, it } from 'vitest'
import {
  canonicalRoot,
  dedupeMigrationEntries,
  findRootConflicts,
  inferModeFromPreset,
  isModeId,
  migrationKey,
  parseMigrationEntry,
  parseWorkspaceManifest,
  parseWorkspaceSet,
  rootContains,
  rootRelation,
  summarizeMigration,
  workspaceRootEntries,
  WorkspaceError,
} from '../src/index.ts'
import type { MigrationEntry, WorkspaceManifest } from '../src/index.ts'

function manifest(overrides: Partial<WorkspaceManifest> = {}): WorkspaceManifest {
  const base: WorkspaceManifest = {
    schemaVersion: 1,
    workspaceId: 'ws-novel',
    profileId: 'profile_local',
    modeId: 'novel',
    displayName: '长篇小说',
    storageGeneration: 1,
    runtime: {
      homeRef: 'home_novel',
      profile: 'desktop',
      defaultPreset: 'long-form',
    },
    dataRoots: {
      library: 'D:\\Magua\\ws-novel\\library',
      tasks: 'D:\\Magua\\ws-novel\\tasks',
      backups: 'D:\\Magua\\ws-novel\\backups',
    },
    status: 'ready',
    createdAt: '2026-12-12T00:00:00.000Z',
  }
  return { ...base, ...overrides }
}

describe('modes', () => {
  it('maps the four modes to their default presets', () => {
    const fanfic = inferModeFromPreset('fanfic')
    expect(fanfic).toMatchObject({ modeId: 'fanfic', confidence: 'high' })
    expect(typeof fanfic.reason).toBe('string')
    expect(inferModeFromPreset('character-chat').modeId).toBe('roleplay')
    expect(inferModeFromPreset('creative').modeId).toBe('creative')
    expect(inferModeFromPreset('long-form')).toMatchObject({ modeId: 'novel', confidence: 'medium' })
  })

  it('does not guess a mode for a null or unknown preset', () => {
    expect(inferModeFromPreset(null)).toMatchObject({ modeId: undefined, confidence: 'low' })
    expect(inferModeFromPreset('custom')).toMatchObject({ modeId: undefined, confidence: 'low' })
    expect(isModeId('novel')).toBe(true)
    expect(isModeId('long-form')).toBe(false)
  })
})

describe('workspace roots', () => {
  it('canonicalizes Windows case, trailing separators and parent segments', () => {
    expect(canonicalRoot('C:\\Books\\Novel\\..\\Novel\\', 'win32')).toBe('c:\\books\\novel')
    expect(canonicalRoot('C:\\Books\\', 'win32')).toBe('c:\\books')
  })

  it('keeps POSIX case significant', () => {
    expect(canonicalRoot('/Books/Novel/../Novel/', 'posix')).toBe('/Books/Novel')
    expect(canonicalRoot('/Books', 'posix')).not.toBe(canonicalRoot('/books', 'posix'))
  })

  it('detects containment without matching sibling prefixes', () => {
    expect(rootContains('C:\\Books', 'C:\\Books\\Novel', 'win32')).toBe(true)
    expect(rootContains('C:\\Books', 'C:\\Bookshelf', 'win32')).toBe(false)
    expect(rootRelation('C:\\Books', 'C:\\Books\\Novel', 'win32')).toBe('contains')
    expect(rootRelation('C:\\Books\\Novel', 'C:\\Books', 'win32')).toBe('contained')
    expect(rootRelation('C:\\Books', 'C:\\Bookshelf', 'win32')).toBe('disjoint')
  })

  it('rejects relative and empty roots', () => {
    expect(() => canonicalRoot('books\\novel', 'win32')).toThrow(WorkspaceError)
    expect(() => canonicalRoot('', 'win32')).toThrow(WorkspaceError)
  })

  it('finds same-root and nested-root conflicts', () => {
    const conflicts = findRootConflicts([
      { workspaceId: 'ws-novel', kind: 'library', path: 'D:\\Magua\\library' },
      { workspaceId: 'ws-fanfic', kind: 'library', path: 'd:\\magua\\LIBRARY\\' },
      { workspaceId: 'ws-roleplay', kind: 'tasks', path: 'D:\\Magua\\library\\tasks' },
    ], 'win32')
    expect(conflicts.map(conflict => conflict.relation)).toEqual(['same', 'contains', 'contains'])
  })
})

describe('workspace manifests', () => {
  it('parses a valid manifest and trims strings', () => {
    const parsed = parseWorkspaceManifest({ ...manifest(), displayName: '  长篇小说  ' }, 'win32')
    expect(parsed.displayName).toBe('长篇小说')
    expect(parsed.modeId).toBe('novel')
  })

  it('rejects a missing schema version, invalid mode and invalid status', () => {
    expect(() => parseWorkspaceManifest({ ...manifest(), schemaVersion: 2 }, 'win32')).toThrow(WorkspaceError)
    expect(() => parseWorkspaceManifest({ ...manifest(), modeId: 'long-form' }, 'win32')).toThrow(WorkspaceError)
    expect(() => parseWorkspaceManifest({ ...manifest(), status: 'running' }, 'win32')).toThrow(WorkspaceError)
  })

  it('rejects relative or overlapping roots inside one workspace', () => {
    expect(() => parseWorkspaceManifest(manifest({
      dataRoots: {
        library: 'relative\\library',
        tasks: 'D:\\Magua\\tasks',
        backups: 'D:\\Magua\\backups',
      },
    }), 'win32')).toThrow(WorkspaceError)
    expect(() => parseWorkspaceManifest(manifest({
      dataRoots: {
        library: 'D:\\Magua\\library',
        tasks: 'D:\\Magua\\library\\tasks',
        backups: 'D:\\Magua\\backups',
      },
    }), 'win32')).toThrow(WorkspaceError)
  })

  it('drops a legacy characters root and reports only the three real roots', () => {
    const legacy = {
      ...manifest(),
      dataRoots: { ...manifest().dataRoots, characters: 'D:\\Magua\\ws-novel\\characters' },
    }
    const parsed = parseWorkspaceManifest(legacy, 'win32')
    expect(parsed.dataRoots).not.toHaveProperty('characters')
    expect(workspaceRootEntries(parsed).map(entry => entry.kind)).toEqual(['library', 'tasks', 'backups'])
  })

  it('rejects duplicate workspace ids and roots shared across workspaces', () => {
    const fanfic = manifest({
      workspaceId: 'ws-fanfic',
      modeId: 'fanfic',
      displayName: '同人小说',
      runtime: { homeRef: 'home_fanfic', profile: 'desktop', defaultPreset: 'fanfic' },
      dataRoots: {
        library: 'D:\\Magua\\ws-fanfic\\library',
        tasks: 'D:\\Magua\\ws-fanfic\\tasks',
        backups: 'D:\\Magua\\ws-fanfic\\backups',
      },
    })
    expect(() => parseWorkspaceSet([manifest(), { ...fanfic, workspaceId: 'ws-novel' }], 'win32')).toThrow(/duplicate workspaceId/u)
    expect(() => parseWorkspaceSet([manifest(), {
      ...fanfic,
      dataRoots: { ...fanfic.dataRoots, library: 'D:\\Magua\\ws-novel\\library\\fanfic' },
    }], 'win32')).toThrow(/overlap/u)
  })

  it('accepts four disjoint workspaces', () => {
    const modes = [
      ['ws-novel', 'novel', 'long-form'],
      ['ws-fanfic', 'fanfic', 'fanfic'],
      ['ws-roleplay', 'roleplay', 'character-chat'],
      ['ws-creative', 'creative', 'creative'],
    ] as const
    const set = modes.map(([workspaceId, modeId, preset]) => manifest({
      workspaceId,
      modeId,
      displayName: modeId,
      runtime: { homeRef: `home_${modeId}`, profile: 'desktop', defaultPreset: preset },
      dataRoots: {
        library: `D:\\Magua\\${workspaceId}\\library`,
        tasks: `D:\\Magua\\${workspaceId}\\tasks`,
        backups: `D:\\Magua\\${workspaceId}\\backups`,
      },
    }))
    expect(parseWorkspaceSet(set, 'win32')).toHaveLength(4)
  })
})

function entry(overrides: Partial<MigrationEntry> = {}): MigrationEntry {
  return {
    migrationId: 'mig-1',
    sourceType: 'book',
    sourceId: 'book-1',
    sourceDigest: 'sha256:abc',
    targetWorkspaceId: 'ws-novel',
    status: 'planned',
    ...overrides,
  }
}

describe('migration ledger', () => {
  it('validates entries while preserving whitespace in values and keys', () => {
    const raw = { ...entry(), sourceId: '  book-1  ' }
    const parsed = parseMigrationEntry(raw)
    expect(parsed.sourceId).toBe('  book-1  ')
    expect(migrationKey(parsed)).toBe(migrationKey(raw))
    expect(migrationKey(parsed)).not.toBe(migrationKey(entry()))
    expect(() => parseMigrationEntry({ ...entry(), sourceId: '   ' })).toThrow('non-empty string')
    expect(() => parseMigrationEntry({ ...entry(), status: 'done' })).toThrow(WorkspaceError)
  })

  it('deduplicates repeated attempts and counts statuses', () => {
    const entries = [
      entry({ status: 'verified' }),
      entry({ targetId: 'book-copy' }),
      entry({ status: 'planned' }),
      entry({ sourceId: 'book-2', status: 'failed', error: 'disk full' }),
    ]
    const { unique, duplicates } = dedupeMigrationEntries(entries)
    expect(unique).toHaveLength(2)
    expect(duplicates).toHaveLength(2)
    expect(summarizeMigration(unique)).toMatchObject({
      total: 2,
      committed: 1,
      failed: 1,
    })
  })
})
