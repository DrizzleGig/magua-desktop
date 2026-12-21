import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { resolveWritingRoute } from '@magua/novel-core'
import { WritingTaskStore } from '../src/writing-tasks.ts'

let dir: string
let file: string

const route = resolveWritingRoute('draft', 'long-form')

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'magua-tasks-'))
  file = join(dir, 'tasks.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('WritingTaskStore', () => {
  it('records newest first and filters by chapter', async () => {
    const store = new WritingTaskStore(file)
    await store.record({
      bookId: 'b1', chapterId: 'c1', baseRevision: 2, stage: 'draft', status: 'ok',
      elapsedMs: 1200, outputChars: 800, route, instruction: '写一段',
      contextSections: 7, contextCitations: 11, contextGaps: ['summary.stale:c0'], contextTextTruncated: false,
    })
    await store.record({
      bookId: 'b1', chapterId: 'c2', baseRevision: 3, stage: 'revise', status: 'timeout',
      elapsedMs: 180_000, outputChars: 0, route, instruction: '修订', error: '写作生成超时',
    })
    const all = await store.list()
    expect(all[0]?.chapterId).toBe('c2')
    expect(all[0]?.status).toBe('timeout')
    expect((await store.list({ chapterId: 'c1' }))).toHaveLength(1)
    expect((await store.list({ chapterId: 'c1' }))[0]?.contextSections).toBe(7)
    expect((await store.list({ chapterId: 'c1' }))[0]?.contextGaps).toEqual(['summary.stale:c0'])
  })

  it('clips instruction and survives a corrupt trace', async () => {
    await writeFile(file, '{bad', 'utf8')
    const store = new WritingTaskStore(file)
    const record = await store.record({
      bookId: 'b1', chapterId: 'c1', baseRevision: 2, stage: 'revise', status: 'failed',
      elapsedMs: 20, outputChars: 0, route, instruction: 'x'.repeat(500), error: 'provider down',
    })
    expect(record.instruction).toHaveLength(200)
    expect(await store.list()).toHaveLength(1)
  })

  it('preserves the observed model route across reloads', async () => {
    const store = new WritingTaskStore(file)
    await store.record({
      bookId: 'b1', chapterId: 'c1', baseRevision: 2, stage: 'review', status: 'ok',
      elapsedMs: 40, outputChars: 20, route: resolveWritingRoute('review', 'long-form'), instruction: '审校',
      model: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    })
    expect((await new WritingTaskStore(file).list())[0]?.model).toEqual({
      provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high',
    })
  })
})
