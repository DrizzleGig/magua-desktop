import { createHash } from 'node:crypto'
import { access, mkdir, mkdtemp, readdir, readFile, rename, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { copyConfirmedCrossModeFile } from '../src/workspace-cross-mode-copy.ts'
import {
  createConfirmedCrossModeReference,
  listCrossModeReferences,
  readCrossModeReferencePreview,
  resolveCrossModeReference,
  revokeCrossModeReference,
  type CreateCrossModeReferenceInput,
} from '../src/workspace-cross-mode-reference.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'magua-cross-reference-'))
  roots.push(root)
  const library = join(root, 'viewer-library')
  const content = '来自同人工作区的已确认片段\n'
  const copy = await copyConfirmedCrossModeFile({
    viewerWorkspaceId: 'ws-novel',
    sourceWorkspaceId: 'ws-fanfic',
    viewerLibraryRoot: library,
    sourceName: 'source.txt',
    content,
    explicit: true,
    confirmed: true,
    nonce: 'fixed',
    copiedAt: '2026-12-17T00:00:00.000Z',
  })
  return { root, library, content, copy }
}

function referenceInput(
  library: string,
  metadataPath: string,
  overrides: Partial<CreateCrossModeReferenceInput> = {},
): CreateCrossModeReferenceInput {
  return {
    viewerWorkspaceId: 'ws-novel',
    sourceWorkspaceId: 'ws-fanfic',
    viewerLibraryRoot: library,
    metadataPath,
    explicit: true,
    confirmed: true,
    referenceId: 'ref-fixed',
    referencedAt: '2026-12-17T01:00:00.000Z',
    ...overrides,
  }
}

describe('confirmed cross-workspace fixed references', () => {
  it('requires both explicit reading and confirmation before writing a record', async () => {
    const { library, copy } = await setup()
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath, {
      explicit: false,
    }))).rejects.toThrow('CROSS_MODE_EXPLICIT_REQUIRED')
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath, {
      confirmed: false,
    }))).rejects.toThrow('CROSS_MODE_CONFIRM_REQUIRED')
    await expect(access(join(library, 'imports', 'cross-mode', 'references'))).rejects.toThrow()
  })

  it('writes an immutable record pointing at the verified snapshot and resolves it as active', async () => {
    const { library, copy, content } = await setup()
    const result = await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    expect(result).toEqual({
      version: 1,
      referenceId: 'ref-fixed',
      copyId: copy.copyId,
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      sourceFile: 'source.txt',
      relativePath: copy.relativePath,
      bytes: Buffer.byteLength(content, 'utf8'),
      sha256: copy.sha256,
      copiedAt: copy.copiedAt,
      referencedAt: '2026-12-17T01:00:00.000Z',
      referencePath: 'imports/cross-mode/references/ref-fixed.json',
    })
    const stored = JSON.parse(await readFile(join(library, result.referencePath), 'utf8')) as Record<string, unknown>
    expect(stored).toEqual({
      version: 1,
      referenceId: 'ref-fixed',
      copyId: copy.copyId,
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      sourceFile: 'source.txt',
      relativePath: copy.relativePath,
      bytes: result.bytes,
      sha256: copy.sha256,
      copiedAt: copy.copiedAt,
      referencedAt: '2026-12-17T01:00:00.000Z',
    })
    expect(await resolveCrossModeReference(library, 'ref-fixed')).toEqual({
      status: 'active',
      reference: stored,
    })
    expect(result.sha256).toBe(createHash('sha256').update(content, 'utf8').digest('hex'))
  })

  it('never overwrites an existing reference record', async () => {
    const { library, copy } = await setup()
    await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath, {
      referencedAt: '2026-12-17T02:00:00.000Z',
    }))).rejects.toThrow('CROSS_MODE_REFERENCE_FAILED: EEXIST')
    const stored = JSON.parse(await readFile(join(library, 'imports', 'cross-mode', 'references', 'ref-fixed.json'), 'utf8')) as Record<string, unknown>
    expect(stored.referencedAt).toBe('2026-12-17T01:00:00.000Z')
  })

  it('reports integrity mismatch and missing snapshots without falling back to the source', async () => {
    const { library, copy } = await setup()
    await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    const snapshot = join(library, copy.relativePath)
    await writeFile(snapshot, '被改写', 'utf8')
    expect(await resolveCrossModeReference(library, 'ref-fixed')).toMatchObject({ status: 'integrity-mismatch' })
    await rm(snapshot, { force: true })
    expect(await resolveCrossModeReference(library, 'ref-fixed')).toMatchObject({ status: 'snapshot-missing' })
    expect(await resolveCrossModeReference(library, 'missing-reference')).toEqual({
      status: 'reference-missing',
      reference: null,
    })
    expect(await resolveCrossModeReference(library, '../outside')).toEqual({ status: 'invalid', reference: null })
  })

  it('refuses unverifiable metadata or a tampered snapshot when creating a reference', async () => {
    const { library, copy } = await setup()
    await expect(createConfirmedCrossModeReference(referenceInput(library, '../outside.json')))
      .rejects.toThrow('CROSS_MODE_REFERENCE_INVALID_METADATA')
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath, {
      sourceWorkspaceId: 'ws-creative',
    }))).rejects.toThrow('CROSS_MODE_REFERENCE_INVALID_METADATA')
    await writeFile(join(library, copy.relativePath), '已变化', 'utf8')
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath)))
      .rejects.toThrow('CROSS_MODE_REFERENCE_INTEGRITY_MISMATCH')
    await expect(access(join(library, 'imports', 'cross-mode', 'references'))).rejects.toThrow()
  })

  it('lists references with their status and revokes only the record', async () => {
    const { library, copy } = await setup()
    await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    expect(await listCrossModeReferences(library)).toMatchObject([
      { referenceId: 'ref-fixed', status: 'active' },
    ])
    expect(await revokeCrossModeReference(library, 'ref-fixed')).toBe(true)
    expect(await revokeCrossModeReference(library, 'ref-fixed')).toBe(false)
    expect(await listCrossModeReferences(library)).toEqual([])
    await expect(access(join(library, copy.relativePath))).resolves.toBeUndefined()
    expect(await revokeCrossModeReference(library, '../outside')).toBe(false)
  })

  it('refuses a junctioned references directory when creating a reference', async () => {
    const { root, library, copy } = await setup()
    const outside = join(root, 'outside')
    await mkdir(outside, { recursive: true })
    await symlink(
      outside,
      join(library, 'imports', 'cross-mode', 'references'),
      process.platform === 'win32' ? 'junction' : 'dir',
    )
    await expect(createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath)))
      .rejects.toThrow('CROSS_MODE_REFERENCE_FAILED: CROSS_MODE_PATH_INVALID')
    expect(await readdir(outside)).toEqual([])
  })

  it('treats metadata behind a junctioned directory as invalid', async () => {
    const { root, library } = await setup()
    const outside = join(root, 'outside')
    await mkdir(outside, { recursive: true })
    const crossMode = join(library, 'imports', 'cross-mode')
    await rename(join(crossMode, 'cross-fixed-source.txt.json'), join(outside, 'metadata.json'))
    await symlink(outside, join(crossMode, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir')
    await expect(createConfirmedCrossModeReference(
      referenceInput(library, 'imports/cross-mode/redirect/metadata.json'),
    )).rejects.toThrow('CROSS_MODE_REFERENCE_INVALID_METADATA')
  })

  it('reports invalid and lists empty after the cross-mode directory is replaced by a junction', async () => {
    const { root, library, copy } = await setup()
    await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    const crossMode = join(library, 'imports', 'cross-mode')
    const outside = join(root, 'outside')
    await rename(crossMode, outside)
    await symlink(outside, crossMode, process.platform === 'win32' ? 'junction' : 'dir')
    expect(await resolveCrossModeReference(library, 'ref-fixed')).toEqual({ status: 'invalid', reference: null })
    expect(await listCrossModeReferences(library)).toEqual([])
    expect(await revokeCrossModeReference(library, 'ref-fixed')).toBe(false)
  })

  it('reads a bounded preview of an active reference and refuses modified snapshots', async () => {
    const { library, copy, content } = await setup()
    await createConfirmedCrossModeReference(referenceInput(library, copy.metadataPath))
    const preview = await readCrossModeReferencePreview(library, 'ref-fixed')
    expect(preview).toMatchObject({ status: 'active', text: content, truncated: false, limit: 8000 })
    expect(preview.reference?.referenceId).toBe('ref-fixed')

    const short = await readCrossModeReferencePreview(library, 'ref-fixed', 4)
    expect(short).toMatchObject({ status: 'active', truncated: true, limit: 4 })
    expect(short.text).toBe(Array.from(content).slice(0, 4).join(''))

    await writeFile(join(library, copy.relativePath), '被改写', 'utf8')
    const mismatch = await readCrossModeReferencePreview(library, 'ref-fixed')
    expect(mismatch).toMatchObject({ status: 'integrity-mismatch', text: null, truncated: false })
    await rm(join(library, copy.relativePath), { force: true })
    expect(await readCrossModeReferencePreview(library, 'ref-fixed'))
      .toMatchObject({ status: 'snapshot-missing', text: null })
    expect(await readCrossModeReferencePreview(library, 'missing'))
      .toMatchObject({ status: 'reference-missing', text: null })
  })
})
