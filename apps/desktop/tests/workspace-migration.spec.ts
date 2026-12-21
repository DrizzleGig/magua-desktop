import { access, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { loadMigrationLedger, migrationPreviewDetails, previewDirectoryMigration } from '../src/workspace-migration.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setup(): Promise<{ sourceRoot: string; targetRoot: string; ledgerPath: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-desktop-migration-'))
  roots.push(root)
  const sourceRoot = join(root, 'legacy')
  const targetRoot = join(root, 'workspace')
  const ledgerPath = join(targetRoot, 'dsh-home', 'magua', 'migration-ledger.json')
  await mkdir(sourceRoot)
  await mkdir(targetRoot)
  return { sourceRoot, targetRoot, ledgerPath }
}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true } catch { return false }
}

describe('desktop migration preview', () => {
  it('records planned entries and writes no target files', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    await writeFile(join(sourceRoot, 'a.md'), 'alpha', 'utf8')
    await mkdir(join(sourceRoot, 'nested'))
    await writeFile(join(sourceRoot, 'nested', 'b.md'), 'beta', 'utf8')

    const preview = await previewDirectoryMigration({
      sourceRoot, targetRoot, workspaceId: 'ws-novel', ledgerPath,
    })
    expect(preview.result.report).toMatchObject({ dryRun: true, total: 2, planned: 2, failed: 0, bytesCopied: 0 })
    expect(await exists(join(targetRoot, 'imports'))).toBe(false)
    expect(migrationPreviewDetails(preview)).toBe('')

    const ledger = await loadMigrationLedger(ledgerPath)
    expect(ledger.map(entry => entry.status)).toEqual(['planned', 'planned'])
    expect(ledger.map(entry => entry.sourceId).sort()).toEqual(['a.md', 'nested/b.md'])
  })

  it('keeps one ledger record per migration key across previews', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    await writeFile(join(sourceRoot, 'a.md'), 'alpha', 'utf8')
    const input = { sourceRoot, targetRoot, workspaceId: 'ws-novel', ledgerPath }
    await previewDirectoryMigration(input)
    await previewDirectoryMigration(input)
    expect(await loadMigrationLedger(ledgerPath)).toHaveLength(1)
  })

  it('keeps records from concurrent previews sharing one ledger', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    const sources: string[] = []
    for (let index = 0; index < 8; index += 1) {
      const source = join(sourceRoot, `batch-${String(index)}`)
      await mkdir(source)
      await writeFile(join(source, 'chapter.md'), `body-${String(index)}`, 'utf8')
      sources.push(source)
    }
    await Promise.all(sources.map(source => previewDirectoryMigration({
      sourceRoot: source,
      targetRoot,
      workspaceId: 'ws-novel',
      ledgerPath,
    })))
    const entries = await loadMigrationLedger(ledgerPath)
    expect(entries).toHaveLength(8)
    expect(entries.map(item => item.sourceId).sort()).toEqual(Array.from({ length: 8 }, () => 'chapter.md'))
    expect(new Set(entries.map(item => item.migrationId)).size).toBe(8)
  })

  it('reports skipped files and keeps the ledger read-only on failure', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    await writeFile(join(sourceRoot, 'large.bin'), 'too large', 'utf8')
    const preview = await previewDirectoryMigration({
      sourceRoot, targetRoot, workspaceId: 'ws-novel', ledgerPath,
      limits: { maxFiles: 10, maxFileBytes: 2 },
    })
    expect(preview.plan.skipped).toHaveLength(1)
    expect(migrationPreviewDetails(preview)).toContain('large.bin')
    expect(await exists(ledgerPath)).toBe(false)
  })

  it('rejects a ledger whose parent leaves the supplied owner root', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    await writeFile(join(sourceRoot, 'a.md'), 'alpha', 'utf8')
    const outside = await mkdtemp(join(tmpdir(), 'magua-desktop-migration-outside-'))
    roots.push(outside)
    await symlink(outside, join(targetRoot, 'dsh-home'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(previewDirectoryMigration({
      sourceRoot,
      targetRoot,
      workspaceId: 'ws-novel',
      ledgerPath,
      ledgerOwnerRoot: targetRoot,
    })).rejects.toThrow('symbolic link or junction')
    expect(await exists(join(outside, 'magua', 'migration-ledger.json'))).toBe(false)
    expect(await exists(join(targetRoot, 'imports'))).toBe(false)
  })

  it('leaves an absent ledger empty and returns newest records first', async () => {
    const { sourceRoot, targetRoot, ledgerPath } = await setup()
    expect(await loadMigrationLedger(ledgerPath)).toEqual([])
    await writeFile(join(sourceRoot, 'a.md'), 'alpha', 'utf8')
    await previewDirectoryMigration({ sourceRoot, targetRoot, workspaceId: 'ws-novel', ledgerPath })
    await writeFile(join(sourceRoot, 'b.md'), 'beta', 'utf8')
    await previewDirectoryMigration({ sourceRoot, targetRoot, workspaceId: 'ws-novel', ledgerPath })
    const ledger = await loadMigrationLedger(ledgerPath)
    expect(ledger.map(entry => entry.sourceId)).toEqual(['b.md', 'a.md'])
    expect(JSON.parse(await readFile(ledgerPath, 'utf8'))).toMatchObject({ schemaVersion: 1 })
  })
})
