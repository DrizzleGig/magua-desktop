import { access, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { planDirectoryMigration, runMigrationRehearsal } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setup(): Promise<{ sourceRoot: string; targetRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-migration-plan-'))
  roots.push(root)
  const sourceRoot = join(root, 'legacy')
  const targetRoot = join(root, 'workspace')
  await mkdir(sourceRoot)
  await mkdir(targetRoot)
  return { sourceRoot, targetRoot }
}

async function exists(path: string): Promise<boolean> {
  try { await access(path); return true } catch { return false }
}

describe('directory migration preview', () => {
  it('maps nested regular files into imports without writing targets', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await writeFile(join(sourceRoot, 'notes.md'), 'note body', 'utf8')
    await mkdir(join(sourceRoot, 'nested'))
    await writeFile(join(sourceRoot, 'nested', 'chapter.md'), 'chapter body', 'utf8')

    const plan = await planDirectoryMigration({ sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel' })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['nested/chapter.md', 'notes.md'])
    expect(plan.entries.every(entry => entry.targetPath.includes(join('workspace', 'imports')))).toBe(true)
    expect(plan.entries.map(entry => entry.migrationId)).toEqual([
      expect.stringMatching(/^import-[a-f0-9]{16}$/u),
      expect.stringMatching(/^import-[a-f0-9]{16}$/u),
    ])
    expect(await exists(join(targetRoot, 'imports'))).toBe(false)

    const result = await runMigrationRehearsal({
      entries: plan.entries,
      sourceRoot,
      targetRoot,
      dryRun: true,
    })
    expect(result.report).toMatchObject({ dryRun: true, total: 2, planned: 2, verified: 0, failed: 0, bytesCopied: 0 })
    expect(await exists(join(targetRoot, 'imports'))).toBe(false)
  })

  it('skips oversized files and reports them', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await writeFile(join(sourceRoot, 'small.txt'), 'ok', 'utf8')
    await writeFile(join(sourceRoot, 'large.txt'), 'too large', 'utf8')
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 10, maxFileBytes: 4 },
    })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['small.txt'])
    expect(plan.skipped).toEqual([{ relativePath: 'large.txt', reason: 'file exceeds 4 bytes' }])
    expect(plan.truncated).toBe(false)
  })

  it('stops at the file limit and marks the plan truncated', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await writeFile(join(sourceRoot, 'a.txt'), 'a', 'utf8')
    await writeFile(join(sourceRoot, 'b.txt'), 'b', 'utf8')
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 1, maxFileBytes: 100 },
    })
    expect(plan.entries).toHaveLength(1)
    expect(plan.truncated).toBe(true)
  })

  it('applies the file limit across every subdirectory', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await mkdir(join(sourceRoot, 'a'))
    await mkdir(join(sourceRoot, 'b'))
    await writeFile(join(sourceRoot, 'a', 'one.txt'), 'one', 'utf8')
    await writeFile(join(sourceRoot, 'b', 'two.txt'), 'two', 'utf8')
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 1, maxFileBytes: 100 },
    })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['a/one.txt'])
    expect(plan.truncated).toBe(true)
    expect(plan.truncatedBy).toBe('files')
  })

  it('stops when included files exceed the total byte budget', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await writeFile(join(sourceRoot, 'a.txt'), 'abc', 'utf8')
    await writeFile(join(sourceRoot, 'b.txt'), 'def', 'utf8')
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 10, maxFileBytes: 100, maxTotalBytes: 4 },
    })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['a.txt'])
    expect(plan.truncated).toBe(true)
    expect(plan.truncatedBy).toBe('totalBytes')

    const exact = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 10, maxFileBytes: 100, maxTotalBytes: 6 },
    })
    expect(exact.entries).toHaveLength(2)
    expect(exact.truncated).toBe(false)
  })

  it('bounds the number of directories read', async () => {
    const { sourceRoot, targetRoot } = await setup()
    for (const name of ['a', 'b', 'c']) {
      await mkdir(join(sourceRoot, name))
      await writeFile(join(sourceRoot, name, 'file.txt'), name, 'utf8')
    }
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 10, maxFileBytes: 100, maxDirectories: 2 },
    })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['a/file.txt'])
    expect(plan.truncated).toBe(true)
    expect(plan.truncatedBy).toBe('directories')
  })

  it('bounds the number of visited directory entries', async () => {
    const { sourceRoot, targetRoot } = await setup()
    for (const name of ['a.txt', 'b.txt', 'c.txt']) {
      await writeFile(join(sourceRoot, name), name, 'utf8')
    }
    const plan = await planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel',
      limits: { maxFiles: 10, maxFileBytes: 100, maxEntries: 2 },
    })
    expect(plan.entries.map(entry => entry.sourceId)).toEqual(['a.txt', 'b.txt'])
    expect(plan.truncated).toBe(true)
    expect(plan.truncatedBy).toBe('entries')
  })

  it('rejects non-positive total, directory and entry limits', async () => {
    const { sourceRoot, targetRoot } = await setup()
    for (const limits of [
      { maxFiles: 1, maxFileBytes: 1, maxTotalBytes: 0 },
      { maxFiles: 1, maxFileBytes: 1, maxDirectories: 0 },
      { maxFiles: 1, maxFileBytes: 1, maxEntries: 0 },
    ]) {
      await expect(planDirectoryMigration({ sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel', limits }))
        .rejects.toThrow('positive integers')
    }
  })

  it('rejects overlapping source and target roots', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await expect(planDirectoryMigration({ sourceRoot, targetRoot: sourceRoot, targetWorkspaceId: 'ws-novel' }))
      .rejects.toThrow('must not overlap')
    await expect(planDirectoryMigration({ sourceRoot: targetRoot, targetRoot, targetWorkspaceId: 'ws-novel' }))
      .rejects.toThrow('must not overlap')
  })

  it('rejects an imports directory that can escape the target', async () => {
    const { sourceRoot, targetRoot } = await setup()
    await writeFile(join(sourceRoot, 'a.txt'), 'a', 'utf8')
    await expect(planDirectoryMigration({
      sourceRoot, targetRoot, targetWorkspaceId: 'ws-novel', importsDirectory: '../escape',
    })).rejects.toThrow('simple relative path')
  })
})
