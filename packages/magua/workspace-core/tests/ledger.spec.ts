import { afterEach, describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { mkdtemp, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { MigrationLedger, migrationKey } from '../src/index.ts'
import type { MigrationEntry } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function base(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'magua-ledger-'))
  roots.push(root)
  return root
}

function entry(overrides: Partial<MigrationEntry> = {}): MigrationEntry {
  return {
    migrationId: 'm1',
    sourceType: 'book',
    sourceId: 'legacy-book',
    sourceDigest: 'sha256:aaa',
    targetWorkspaceId: 'ws-novel',
    status: 'planned',
    ...overrides,
  }
}

describe('migration ledger', () => {
  it('records a migration once and updates its status in place', async () => {
    const root = await base()
    const ledger = new MigrationLedger({ path: MigrationLedger.pathFor(root), now: () => new Date('2026-12-13T00:00:00.000Z') })
    await ledger.record(entry())
    await ledger.record(entry({ status: 'verified', targetId: 'book-1' }))
    const entries = await ledger.load()
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ status: 'verified', targetId: 'book-1' })
    expect(entries[0]?.key).toBe(migrationKey(entry()))

    const reopened = new MigrationLedger({ path: MigrationLedger.pathFor(root) })
    expect(await reopened.load()).toHaveLength(1)
    expect((await reopened.get(migrationKey(entry())))?.status).toBe('verified')
  })

  it('keeps distinct keys and serializes concurrent records', async () => {
    const ledger = new MigrationLedger({ path: MigrationLedger.pathFor(await base()) })
    await Promise.all([
      ledger.record(entry({ sourceId: 'one' })),
      ledger.record(entry({ sourceId: 'two' })),
    ])
    expect((await ledger.load()).map(item => item.sourceId).sort()).toEqual(['one', 'two'])
  })

  it('serializes concurrent records across instances sharing one ledger path', async () => {
    const path = MigrationLedger.pathFor(await base())
    await Promise.all(Array.from({ length: 20 }, (_, index) =>
      new MigrationLedger({ path }).record(entry({ sourceId: `source-${String(index).padStart(2, '0')}` }))))
    const reopened = new MigrationLedger({ path })
    const entries = await reopened.load()
    expect(entries).toHaveLength(20)
    expect(entries.map(item => item.sourceId).sort()).toEqual(
      Array.from({ length: 20 }, (_, index) => `source-${String(index).padStart(2, '0')}`),
    )
  })

  it('does not reuse a stale snapshot after another instance commits', async () => {
    const path = MigrationLedger.pathFor(await base())
    const reader = new MigrationLedger({ path })
    const writer = new MigrationLedger({ path })
    expect(await reader.load()).toEqual([])
    await writer.record(entry({ sourceId: 'writer-entry' }))
    await reader.record(entry({ sourceId: 'reader-entry' }))
    expect((await new MigrationLedger({ path }).load()).map(item => item.sourceId).sort())
      .toEqual(['reader-entry', 'writer-entry'])
  })

  it('round-trips leading-space fields with matching persisted keys', async () => {
    const path = MigrationLedger.pathFor(await base())
    const raw = entry({ sourceId: '  leading-space.md  ', targetId: '  target-id  ' })
    const saved = await new MigrationLedger({ path }).record(raw)
    expect(saved.sourceId).toBe(raw.sourceId)
    expect(saved.targetId).toBe(raw.targetId)
    expect(saved.key).toBe(migrationKey(raw))
    const reopened = new MigrationLedger({ path })
    expect(await reopened.load()).toEqual([saved])
    expect((await reopened.get(migrationKey(raw)))?.sourceId).toBe(raw.sourceId)
    await reopened.record({ ...raw, status: 'verified' })
    expect(await reopened.load()).toHaveLength(1)
  })

  it('keeps whitespace-distinct source ids as distinct batch records', async () => {
    const path = MigrationLedger.pathFor(await base())
    const ledger = new MigrationLedger({ path })
    await ledger.recordMany([entry({ sourceId: ' book.md' }), entry({ sourceId: 'book.md' })])
    expect((await ledger.load()).map(item => item.sourceId)).toEqual([' book.md', 'book.md'])
  })

  it('commits a batch atomically with one timestamp and last duplicate', async () => {
    const path = MigrationLedger.pathFor(await base())
    const timestamps = ['2026-12-14T01:00:00.000Z', '2026-12-14T02:00:00.000Z']
    let calls = 0
    const ledger = new MigrationLedger({ path, now: () => new Date(timestamps[calls++] ?? '2030-01-01T00:00:00.000Z') })
    const records = await ledger.recordMany([
      entry({ sourceId: 'first' }),
      entry({ sourceId: 'second' }),
      entry({ sourceId: 'first', status: 'verified' }),
    ])
    expect(calls).toBe(1)
    expect(records).toHaveLength(3)
    expect(records.every(record => record.updatedAt === timestamps[0])).toBe(true)
    expect(records[2]).toMatchObject({ sourceId: 'first', status: 'verified' })
    const persisted = await new MigrationLedger({ path }).load()
    expect(persisted.map(item => [item.sourceId, item.status, item.updatedAt])).toEqual([
      ['first', 'verified', timestamps[0]],
      ['second', 'planned', timestamps[0]],
    ])
  })

  it('leaves the ledger unchanged when a batch contains an invalid entry', async () => {
    const path = MigrationLedger.pathFor(await base())
    const ledger = new MigrationLedger({ path })
    await ledger.record(entry())
    const before = await ledger.load()
    await expect(ledger.recordMany([
      entry({ sourceId: 'new' }),
      entry({ status: 'unknown' as never }),
    ])).rejects.toThrow('status is not a known migration state')
    expect(await ledger.load()).toEqual(before)
  })

  it('rejects a ledger parent junction outside its owning root', async () => {
    const root = await base()
    const outside = await base()
    await symlink(outside, join(root, 'magua'), process.platform === 'win32' ? 'junction' : 'dir')
    const ledger = new MigrationLedger({ path: join(root, 'magua', 'migration-ledger.json'), ownerRoot: root })
    await expect(ledger.record(entry())).rejects.toThrow('symbolic link or junction')
    expect(existsSync(join(outside, 'migration-ledger.json'))).toBe(false)
  })

  it('rejects a ledger path outside its owning root', async () => {
    const root = await base()
    const outside = await base()
    const ledger = new MigrationLedger({ path: join(outside, 'migration-ledger.json'), ownerRoot: root })
    await expect(ledger.record(entry())).rejects.toThrow('must be inside')
    expect(existsSync(join(outside, 'migration-ledger.json'))).toBe(false)
  })

  it('writes a ledger owned by a real root', async () => {
    const root = await base()
    const path = join(root, 'nested', 'migration-ledger.json')
    const ledger = new MigrationLedger({ path, ownerRoot: root })
    await ledger.record(entry())
    expect(existsSync(path)).toBe(true)
    expect(await new MigrationLedger({ path, ownerRoot: root }).load()).toHaveLength(1)
  })

  it('fails loudly on a corrupt ledger', async () => {
    const root = await base()
    await writeFile(MigrationLedger.pathFor(root), '{broken', 'utf8')
    await expect(new MigrationLedger({ path: MigrationLedger.pathFor(root) }).load()).rejects.toThrow()
  })
})
