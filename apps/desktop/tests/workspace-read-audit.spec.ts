import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { appendCrossModeReadAudit, auditLine, loadCrossModeReadAudit } from '../src/workspace-read-audit.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

describe('cross-mode read audit', () => {
  it('serializes one JSON object per line without an absolute path field', () => {
    const line = auditLine({
      at: '2026-12-13T00:00:00.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-fanfic',
      file: 'cross-mode.txt',
      bytes: 20,
      result: 'shown',
    })
    expect(line.endsWith('\n')).toBe(true)
    expect(JSON.parse(line)).toMatchObject({ targetWorkspaceId: 'ws-fanfic', file: 'cross-mode.txt', result: 'shown' })
    expect(line).not.toContain('D:\\\\')
  })

  it('records a copied result with only a relative destination', () => {
    const line = auditLine({
      at: '2026-12-13T00:00:00.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-fanfic',
      file: 'cross-mode.txt',
      bytes: 20,
      result: 'copied',
      destination: 'imports/cross-mode/cross-fixed-cross-mode.txt',
    })
    expect(JSON.parse(line)).toMatchObject({
      result: 'copied',
      destination: 'imports/cross-mode/cross-fixed-cross-mode.txt',
    })
    expect(line).not.toContain('D:\\\\')
  })

  it('records fixed-reference outcomes with a relative reference path and error code only', () => {
    const referenced = JSON.parse(auditLine({
      at: '2026-12-13T00:00:00.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-fanfic',
      file: 'cross-mode.txt',
      bytes: 20,
      result: 'referenced',
      destination: 'imports/cross-mode/references/ref-fixed.json',
    }))
    expect(referenced).toMatchObject({
      result: 'referenced',
      destination: 'imports/cross-mode/references/ref-fixed.json',
    })
    const failed = JSON.parse(auditLine({
      at: '2026-12-13T00:00:00.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-fanfic',
      file: 'cross-mode.txt',
      result: 'reference-failed',
      error: 'CROSS_MODE_REFERENCE_INTEGRITY_MISMATCH',
    }))
    expect(failed).toMatchObject({
      result: 'reference-failed',
      error: 'CROSS_MODE_REFERENCE_INTEGRITY_MISMATCH',
    })
  })

  it('creates the parent directory and appends records', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-read-audit-'))
    roots.push(root)
    const path = join(root, 'nested', 'cross-mode-reads.jsonl')
    await appendCrossModeReadAudit(path, {
      at: '2026-12-13T00:00:00.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-fanfic',
      file: 'a.txt',
      result: 'shown',
    })
    await appendCrossModeReadAudit(path, {
      at: '2026-12-13T00:00:01.000Z',
      sourceWorkspaceId: 'ws-novel',
      targetWorkspaceId: 'ws-roleplay',
      file: 'b.txt',
      result: 'error',
      error: 'failed',
    })
    const lines = (await readFile(path, 'utf8')).trim().split('\n')
    expect(lines).toHaveLength(2)
    expect(JSON.parse(lines[1] ?? '')).toMatchObject({ targetWorkspaceId: 'ws-roleplay', result: 'error' })
  })

  it('loads only valid audit rows and keeps the newest rows within the limit', async () => {
    const root = await mkdtemp(join(tmpdir(), 'magua-read-audit-'))
    roots.push(root)
    const path = join(root, 'cross-mode-reads.jsonl')
    const first = {
      at: '2026-12-13T00:00:00.000Z', sourceWorkspaceId: 'ws-novel', targetWorkspaceId: 'ws-fanfic',
      file: 'a.txt', result: 'shown' as const,
    }
    const second = {
      at: '2026-12-13T00:00:01.000Z', sourceWorkspaceId: 'ws-novel', targetWorkspaceId: 'ws-roleplay',
      file: 'b.txt', result: 'copied' as const, destination: 'imports/cross-mode/b.txt',
    }
    await writeFile(path, `${JSON.stringify(first)}\nnot-json\n${JSON.stringify({ ...second, result: 'mystery' })}\n${JSON.stringify(second)}\n`, 'utf8')
    expect(await loadCrossModeReadAudit(path)).toEqual([first, second])
    expect(await loadCrossModeReadAudit(path, 1)).toEqual([second])
  })

  it('reads a missing audit file as empty', async () => {
    expect(await loadCrossModeReadAudit(join(tmpdir(), 'magua-read-audit-does-not-exist', 'cross-mode-reads.jsonl'))).toEqual([])
  })
})
