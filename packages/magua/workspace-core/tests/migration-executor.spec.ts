import { createHash } from 'node:crypto'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { MigrationLedger, runMigrationRehearsal } from '../src/index.ts'
import type { MigrationFileEntry } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setup(): Promise<{ sourceRoot: string; targetRoot: string; ledgerRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-migration-executor-'))
  roots.push(root)
  const sourceRoot = join(root, 'source')
  const targetRoot = join(root, 'target')
  const ledgerRoot = join(root, 'ledger')
  await mkdir(sourceRoot)
  await mkdir(targetRoot)
  await mkdir(ledgerRoot)
  return { sourceRoot, targetRoot, ledgerRoot }
}

function digest(text: string): string {
  return `sha256:${createHash('sha256').update(text).digest('hex')}`
}

function entry(sourceRoot: string, targetRoot: string, body = 'chapter body'): MigrationFileEntry {
  return {
    migrationId: 'm1',
    sourceType: 'chapter',
    sourceId: 'legacy-chapter',
    sourceDigest: digest(body),
    targetWorkspaceId: 'ws-novel',
    status: 'planned',
    sourcePath: join(sourceRoot, 'chapter.md'),
    targetPath: join(targetRoot, 'book', 'chapter.md'),
  }
}

describe('migration executor with ledger', () => {
  it('records planned, verified, and idempotent reruns without duplicate entries', async () => {
    const { sourceRoot, targetRoot, ledgerRoot } = await setup()
    await writeFile(join(sourceRoot, 'chapter.md'), 'chapter body', 'utf8')
    const ledger = new MigrationLedger({ path: MigrationLedger.pathFor(ledgerRoot) })
    const migration = entry(sourceRoot, targetRoot)

    const dry = await runMigrationRehearsal({
      entries: [migration],
      sourceRoot,
      targetRoot,
      dryRun: true,
      recordMigration: item => ledger.record(item),
    })
    expect(dry.report).toMatchObject({ dryRun: true, planned: 1, verified: 0, failed: 0 })
    expect((await ledger.load())[0]?.status).toBe('planned')

    const real = await runMigrationRehearsal({
      entries: [migration],
      sourceRoot,
      targetRoot,
      recordMigration: item => ledger.record(item),
    })
    expect(real.report).toMatchObject({ verified: 1, planned: 0, failed: 0 })
    expect(await readFile(migration.targetPath, 'utf8')).toBe('chapter body')
    expect((await ledger.load())[0]?.status).toBe('verified')

    const rerun = await runMigrationRehearsal({
      entries: [migration],
      sourceRoot,
      targetRoot,
      recordMigration: item => ledger.record(item),
    })
    expect(rerun.report).toMatchObject({ verified: 1, bytesCopied: 0, sourceUnchanged: true })
    expect(await ledger.load()).toHaveLength(1)
  })

  it('records a failed entry when the source digest no longer matches', async () => {
    const { sourceRoot, targetRoot, ledgerRoot } = await setup()
    await writeFile(join(sourceRoot, 'chapter.md'), 'changed', 'utf8')
    const ledger = new MigrationLedger({ path: MigrationLedger.pathFor(ledgerRoot) })
    const result = await runMigrationRehearsal({
      entries: [entry(sourceRoot, targetRoot)],
      sourceRoot,
      targetRoot,
      recordMigration: item => ledger.record(item),
    })
    expect(result.report.failed).toBe(1)
    expect((await ledger.load())[0]).toMatchObject({ status: 'failed' })
  })
})
