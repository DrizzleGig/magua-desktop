import { afterEach, describe, expect, it } from 'vitest'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { runMigrationRehearsal } from '../src/index.ts'
import type { MigrationFileEntry } from '../src/index.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function digest(content: string): string {
  return `sha256:${createHash('sha256').update(content).digest('hex')}`
}

async function fixture(): Promise<{ sourceRoot: string; targetRoot: string }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-r23a3-'))
  roots.push(root)
  const sourceRoot = join(root, 'source')
  const targetRoot = join(root, 'target')
  await mkdir(sourceRoot, { recursive: true })
  await mkdir(targetRoot, { recursive: true })
  return { sourceRoot, targetRoot }
}

async function sourceFile(sourceRoot: string, name: string, content: string): Promise<string> {
  const path = join(sourceRoot, name)
  await mkdir(join(path, '..'), { recursive: true })
  await writeFile(path, content, 'utf8')
  return path
}

function entry(
  sourcePath: string,
  targetPath: string,
  sourceDigest: string,
  overrides: Partial<MigrationFileEntry> = {},
): MigrationFileEntry {
  return {
    migrationId: 'r23a3-rehearsal',
    sourceType: 'book',
    sourceId: 'legacy-book',
    sourceDigest,
    targetWorkspaceId: 'ws-novel',
    status: 'planned',
    sourcePath,
    targetPath,
    ...overrides,
  }
}

describe('migration filesystem rehearsal', () => {
  it('dry-runs without writing target files', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'books/a/book.json', 'A')
    const targetPath = join(targetRoot, 'books/a/book.json')
    const result = await runMigrationRehearsal({
      entries: [entry(sourcePath, targetPath, digest('A'))],
      sourceRoot,
      targetRoot,
      dryRun: true,
      syntax: 'win32',
    })
    expect(result.report).toMatchObject({
      dryRun: true,
      total: 1,
      planned: 1,
      verified: 0,
      failed: 0,
      bytesCopied: 0,
      sourceUnchanged: true,
    })
    await expect(readFile(targetPath, 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('copies, verifies, keeps the source unchanged, and is idempotent', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'books/a/book.json', 'same-title-A')
    const targetPath = join(targetRoot, 'books/a/book.json')
    const plan = [entry(sourcePath, targetPath, digest('same-title-A'))]

    const first = await runMigrationRehearsal({ entries: plan, sourceRoot, targetRoot, syntax: 'win32' })
    expect(first.report).toMatchObject({ total: 1, verified: 1, failed: 0, planned: 0, sourceUnchanged: true })
    expect(first.report.bytesCopied).toBeGreaterThan(0)
    expect(await readFile(targetPath, 'utf8')).toBe('same-title-A')
    expect(await readFile(sourcePath, 'utf8')).toBe('same-title-A')

    const second = await runMigrationRehearsal({ entries: plan, sourceRoot, targetRoot, syntax: 'win32' })
    expect(second.report).toMatchObject({ total: 1, verified: 1, failed: 0, bytesCopied: 0, sourceUnchanged: true })
  })

  it('refuses to overwrite a target with different content', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'books/a/book.json', 'new')
    const targetPath = join(targetRoot, 'books/a/book.json')
    await mkdir(join(targetPath, '..'), { recursive: true })
    await writeFile(targetPath, 'old', 'utf8')
    const result = await runMigrationRehearsal({
      entries: [entry(sourcePath, targetPath, digest('new'))],
      sourceRoot,
      targetRoot,
      syntax: 'win32',
    })
    expect(result.report.failed).toBe(1)
    expect(result.entries[0]?.error).toMatch(/refusing to overwrite/u)
    expect(await readFile(targetPath, 'utf8')).toBe('old')
    expect(await readFile(sourcePath, 'utf8')).toBe('new')
  })

  it('accepts an identical existing target as verified without writing bytes', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'books/a/book.json', 'same')
    const targetPath = join(targetRoot, 'books/a/book.json')
    await mkdir(join(targetPath, '..'), { recursive: true })
    await writeFile(targetPath, 'same', 'utf8')
    const result = await runMigrationRehearsal({
      entries: [entry(sourcePath, targetPath, digest('same'))],
      sourceRoot,
      targetRoot,
      syntax: 'win32',
    })
    expect(result.report).toMatchObject({ verified: 1, failed: 0, bytesCopied: 0 })
  })

  it('rejects source and target paths outside their roots', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const outsideSource = join(sourceRoot, '..', 'outside.json')
    await writeFile(outsideSource, 'outside', 'utf8')
    const outsideTarget = join(targetRoot, '..', 'outside.json')
    const result = await runMigrationRehearsal({
      entries: [
        entry(outsideSource, join(targetRoot, 'a.json'), digest('outside')),
        entry(await sourceFile(sourceRoot, 'b.json', 'b'), outsideTarget, digest('b')),
      ],
      sourceRoot,
      targetRoot,
      syntax: 'win32',
    })
    expect(result.report.failed).toBe(2)
    expect(result.entries.every(item => item.status === 'failed')).toBe(true)
  })

  it('rejects unassigned data and digest mismatches', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'a.json', 'a')
    const result = await runMigrationRehearsal({
      entries: [
        entry(sourcePath, join(targetRoot, 'unassigned.json'), digest('a'), { targetWorkspaceId: 'UNASSIGNED' }),
        entry(sourcePath, join(targetRoot, 'mismatch.json'), digest('other')),
      ],
      sourceRoot,
      targetRoot,
      syntax: 'win32',
    })
    expect(result.report.failed).toBe(2)
    expect(result.entries[0]?.error).toMatch(/unassigned/u)
    expect(result.entries[1]?.error).toMatch(/digest does not match/u)
  })

  it.skipIf(process.platform === 'win32')('rejects a symbolic-link source', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const real = await sourceFile(sourceRoot, 'real.json', 'real')
    const link = join(sourceRoot, 'link.json')
    await symlink(real, link)
    const result = await runMigrationRehearsal({
      entries: [entry(link, join(targetRoot, 'link.json'), digest('real'))],
      sourceRoot,
      targetRoot,
    })
    expect(result.report.failed).toBe(1)
    expect(result.entries[0]?.error).toMatch(/symbolic link/u)
  })

  it('rejects a source directory junction that leaves the source root', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const outside = join(sourceRoot, '..', 'outside-directory')
    await mkdir(outside, { recursive: true })
    await writeFile(join(outside, 'secret.json'), 'secret', 'utf8')
    const linked = join(sourceRoot, 'linked')
    await symlink(outside, linked, process.platform === 'win32' ? 'junction' : 'dir')
    const result = await runMigrationRehearsal({
      entries: [entry(join(linked, 'secret.json'), join(targetRoot, 'secret.json'), digest('secret'))],
      sourceRoot,
      targetRoot,
    })
    expect(result.report.failed).toBe(1)
    expect(result.entries[0]?.error).toMatch(/symbolic link or junction/u)
  })

  it('rejects a target directory junction that leaves the target root', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'a.json', 'a')
    const outside = join(targetRoot, '..', 'outside-target')
    await mkdir(outside, { recursive: true })
    const linked = join(targetRoot, 'linked')
    await symlink(outside, linked, process.platform === 'win32' ? 'junction' : 'dir')
    const result = await runMigrationRehearsal({
      entries: [entry(sourcePath, join(linked, 'a.json'), digest('a'))],
      sourceRoot,
      targetRoot,
    })
    expect(result.report.failed).toBe(1)
    expect(result.entries[0]?.error).toMatch(/symbolic link or junction/u)
    await expect(readFile(join(outside, 'a.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects a source file over the rehearsal read limit before writing a target', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const sourcePath = await sourceFile(sourceRoot, 'large.json', '0123456789')
    const result = await runMigrationRehearsal({
      entries: [entry(sourcePath, join(targetRoot, 'large.json'), digest('0123456789'))],
      sourceRoot,
      targetRoot,
      maxFileBytes: 5,
    })
    expect(result.report.failed).toBe(1)
    expect(result.entries[0]?.error).toMatch(/exceeds 5 bytes/u)
    await expect(readFile(join(targetRoot, 'large.json'), 'utf8')).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('rejects overlapping source and target roots', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    await expect(runMigrationRehearsal({
      entries: [],
      sourceRoot,
      targetRoot: sourceRoot,
    })).rejects.toThrow('must not overlap')
    await expect(runMigrationRehearsal({
      entries: [],
      sourceRoot: targetRoot,
      targetRoot,
    })).rejects.toThrow('must not overlap')
  })

  it('copies same-title books from different source paths without merging them', async () => {
    const { sourceRoot, targetRoot } = await fixture()
    const first = await sourceFile(sourceRoot, 'novel/同名作品/book.json', 'A')
    const second = await sourceFile(sourceRoot, 'fanfic/同名作品/book.json', 'B')
    const result = await runMigrationRehearsal({
      entries: [
        entry(first, join(targetRoot, 'ws-novel/同名作品/book.json'), digest('A'), { targetWorkspaceId: 'ws-novel' }),
        entry(second, join(targetRoot, 'ws-fanfic/同名作品/book.json'), digest('B'), { sourceId: 'legacy-book-2', targetWorkspaceId: 'ws-fanfic' }),
      ],
      sourceRoot,
      targetRoot,
      syntax: 'win32',
    })
    expect(result.report.verified).toBe(2)
    expect(await readFile(join(targetRoot, 'ws-novel/同名作品/book.json'), 'utf8')).toBe('A')
    expect(await readFile(join(targetRoot, 'ws-fanfic/同名作品/book.json'), 'utf8')).toBe('B')
  })
})
