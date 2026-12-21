import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readdir, readFile, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copyConfirmedCrossModeFile, crossModeCopyName } from '../src/workspace-cross-mode-copy.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('confirmed cross-workspace copy', () => {
  it('writes an independent file in the viewer library and leaves the source unchanged', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const sourceFile = join(root, 'source.txt')
    const content = '来自同人工作区的片段\n'
    await writeFile(sourceFile, content, 'utf8')
    const result = await copyConfirmedCrossModeFile({
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      content: await readFile(sourceFile, 'utf8'),
      explicit: true,
      confirmed: true,
      nonce: 'fixed',
      copiedAt: '2026-12-17T00:00:00.000Z',
    })
    const sha256 = createHash('sha256').update(content, 'utf8').digest('hex')
    expect(result).toEqual({
      copyId: 'fixed',
      name: 'cross-fixed-source.txt',
      relativePath: 'imports/cross-mode/cross-fixed-source.txt',
      metadataPath: 'imports/cross-mode/cross-fixed-source.txt.json',
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256,
      copiedAt: '2026-12-17T00:00:00.000Z',
    })
    await expect(readFile(join(library, result.relativePath), 'utf8')).resolves.toBe(content)
    await expect(readFile(sourceFile, 'utf8')).resolves.toBe(content)
    expect(JSON.parse(await readFile(join(library, result.metadataPath), 'utf8'))).toEqual({
      version: 1,
      copyId: 'fixed',
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      sourceFile: 'source.txt',
      relativePath: 'imports/cross-mode/cross-fixed-source.txt',
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256,
      copiedAt: '2026-12-17T00:00:00.000Z',
    })
  })

  it('denies missing explicit consent or confirmation without creating a directory', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const base = {
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      content: 'text',
      nonce: 'fixed',
    }
    await expect(copyConfirmedCrossModeFile({ ...base, explicit: false, confirmed: true }))
      .rejects.toThrow('CROSS_MODE_EXPLICIT_REQUIRED')
    await expect(copyConfirmedCrossModeFile({ ...base, explicit: true, confirmed: false }))
      .rejects.toThrow('CROSS_MODE_CONFIRM_REQUIRED')
    await expect(access(join(library, 'imports'))).rejects.toThrow()
  })

  it('never overwrites an existing copy when the same destination name is requested', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const base = {
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      explicit: true,
      confirmed: true,
      nonce: 'fixed',
    }
    const first = await copyConfirmedCrossModeFile({ ...base, content: 'first version' })
    await expect(copyConfirmedCrossModeFile({ ...base, content: 'second version' }))
      .rejects.toThrow('CROSS_MODE_COPY_FAILED: EEXIST')
    await expect(readFile(join(library, first.relativePath), 'utf8')).resolves.toBe('first version')
  })

  it('sanitizes path traversal and nonce separators into one safe basename', () => {
    const name = crossModeCopyName(join('..', '..', 'evil.txt'), 'a/b:c')
    expect(name).toBe('cross-abc-evil.txt')
    expect(name).not.toContain('/')
    expect(name).not.toContain('\\')
    expect(name).not.toContain('..')
  })

  it('removes this call’s new data file when the metadata sidecar cannot be written', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const blockingMetadata = join(library, 'imports', 'cross-mode', 'cross-fixed-source.txt.json')
    await mkdir(blockingMetadata, { recursive: true })
    await expect(copyConfirmedCrossModeFile({
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      content: 'must be cleaned up',
      explicit: true,
      confirmed: true,
      nonce: 'fixed',
    })).rejects.toThrow('CROSS_MODE_COPY_FAILED:')
    await expect(access(join(library, 'imports', 'cross-mode', 'cross-fixed-source.txt'))).rejects.toThrow()
    await expect(access(blockingMetadata)).resolves.toBeUndefined()
  })

  it('refuses a junction on the destination path and writes nothing outside the library', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const outside = join(root, 'outside')
    await mkdir(library, { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(library, 'imports'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(copyConfirmedCrossModeFile({
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      content: 'escape attempt',
      explicit: true,
      confirmed: true,
      nonce: 'fixed',
    })).rejects.toThrow('CROSS_MODE_COPY_FAILED: CROSS_MODE_PATH_INVALID')
    expect(await readdir(outside)).toEqual([])
  })

  it('refuses a junction for the cross-mode subdirectory itself', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-cross-copy-'))
    roots.push(root)
    const library = join(root, 'viewer-library')
    const outside = join(root, 'outside')
    await mkdir(join(library, 'imports'), { recursive: true })
    await mkdir(outside, { recursive: true })
    await symlink(outside, join(library, 'imports', 'cross-mode'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(copyConfirmedCrossModeFile({
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      viewerLibraryRoot: library,
      sourceName: 'source.txt',
      content: 'escape attempt 2',
      explicit: true,
      confirmed: true,
      nonce: 'fixed',
    })).rejects.toThrow('CROSS_MODE_COPY_FAILED: CROSS_MODE_PATH_INVALID')
    expect(await readdir(outside)).toEqual([])
  })
})
