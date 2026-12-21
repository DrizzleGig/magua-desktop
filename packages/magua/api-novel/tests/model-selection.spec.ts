/** Generation requests send the explicit Session selection, or fall back to the current default without changing it. */
import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it, vi } from 'vitest'
import { NovelController } from '../src/index.ts'
import { parseModelSelection, resolveModelSelection } from '../src/model-selection.ts'
import type { Draft } from '../src/types.ts'

const EXPLICIT = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
const DEFAULT_SELECTION = { provider: 'deepseek-official', model: 'model-default', reasoningEffort: 'low' }

interface StreamOptions {
  provider: string
  model: string
  reasoningEffort?: string
  system?: string
  messages?: Array<{ role: string; content: Array<{ type: string; text: string }> }>
}

function createLlm(reply = '回复内容') {
  const calls: StreamOptions[] = []
  const llm = {
    stream(options: StreamOptions) {
      calls.push(options)
      return (async function* () {
        yield { type: 'text-delta', text: reply }
      })()
    },
  }
  return { llm, calls }
}

const chapter = {
  id: 'c1', bookId: 'b1', title: '第一章', order: 1, revision: 1, wordCount: 5,
  createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z', content: '旧正文。',
}

const proposedDraft: Draft = {
  id: 'd1', bookId: 'b1', chapterId: 'c1', baseRevision: 1, content: '回复内容',
  status: 'proposed', createdAt: '2026-01-01T00:00:00.000Z',
}

function createService() {
  const readChapter = vi.fn(async () => chapter)
  const proposeDraft = vi.fn(async () => proposedDraft)
  const service = {
    readChapter,
    proposeDraft,
    listCanon: vi.fn(async () => []),
    listMaterials: vi.fn(async () => []),
    getContextOverrides: vi.fn(async () => ({ materialIds: [], canonIds: [] })),
    getPersona: vi.fn(async () => null),
    listChapters: vi.fn(async () => [
      { id: chapter.id, bookId: chapter.bookId, title: chapter.title, order: chapter.order, revision: chapter.revision, wordCount: chapter.wordCount, createdAt: chapter.createdAt, updatedAt: chapter.updatedAt },
    ]),
  }
  return { service, readChapter, proposeDraft }
}

function createController(options: {
  llm?: object
  defaultSelection?: (() => unknown) | undefined
  service?: object
  records?: object[]
  tasks?: object[]
}) {
  const ctx = new Context()
  if (options.llm !== undefined) ctx.provide('llm', options.llm)
  if (options.defaultSelection !== undefined) {
    ctx.provide('agentDefaultModel', { currentSelection: options.defaultSelection })
  }
  if (options.service !== undefined) ctx.provide('novel', options.service)
  ctx.provide('maguaWritingTasks', {
    dailyOutputChars: async () => 0,
    list: async () => options.tasks ?? [],
    record: async (input: object) => {
      options.records?.push(input)
      return { ...input, id: 'task', createdAt: '2026-01-01T00:00:00.000Z' }
    },
  })
  ctx.provide('maguaWritingBudget', { get: async () => 0 })
  return new NovelController(ctx)
}

describe('model selection helper', () => {
  it('uses an explicit selection verbatim without reading the default', () => {
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const selection = resolveModelSelection(
      { provider: ' openrouter ', model: 'model-explicit ', reasoningEffort: 'high ' },
      { currentSelection },
    )
    expect(selection).toEqual({ provider: ' openrouter ', model: 'model-explicit ', reasoningEffort: 'high ' })
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('omits an absent reasoning effort from the resolved selection', () => {
    const selection = resolveModelSelection({ provider: 'p', model: 'm' }, undefined)
    expect(selection).toEqual({ provider: 'p', model: 'm' })
    expect('reasoningEffort' in selection).toBe(false)
  })

  it('falls back to the current default only when the selection is omitted', () => {
    const fallback = { ...DEFAULT_SELECTION }
    const currentSelection = vi.fn(() => fallback)
    expect(resolveModelSelection(undefined, { currentSelection })).toEqual(DEFAULT_SELECTION)
    expect(currentSelection).toHaveBeenCalledOnce()
    expect(fallback).toEqual(DEFAULT_SELECTION)
    expect(() => resolveModelSelection(undefined, undefined)).toThrowError('没有可用的默认模型')
  })

  it.each([
    null,
    'selection',
    [],
    {},
    { provider: '', model: 'm' },
    { provider: '   ', model: 'm' },
    { provider: 42, model: 'm' },
    { provider: 'p', model: '' },
    { provider: 'p', model: '   ' },
    { provider: 'p', model: null },
    { provider: 'p', model: 'm', reasoningEffort: '' },
    { provider: 'p', model: 'm', reasoningEffort: '   ' },
    { provider: 'p', model: 'm', reasoningEffort: null },
    { provider: 'p', model: 'm', reasoningEffort: 3 },
  ])('rejects an invalid explicit selection without reading the default: %j', (value) => {
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    expect(() => parseModelSelection(value)).toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }))
    expect(() => resolveModelSelection(value, { currentSelection }))
      .toThrowError(expect.objectContaining({ code: 'INVALID_INPUT' }))
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('rejects an invalid default instead of sending it', () => {
    const currentSelection = vi.fn(() => ({ provider: '', model: 'm' }))
    expect(() => resolveModelSelection(undefined, { currentSelection }))
      .toThrowError(expect.objectContaining({ code: 'INVALID_INPUT', message: '默认模型配置无效，请先在设置里重新选择模型' }))
  })
})

describe('NovelController independent generation routes', () => {
  it('characterReply sends the explicit route and leaves the default untouched', async () => {
    const { llm, calls } = createLlm('角色回复')
    const fallback = { ...DEFAULT_SELECTION }
    const currentSelection = vi.fn(() => fallback)
    const controller = createController({ llm, defaultSelection: currentSelection })

    const reply = await controller.characterReply({
      name: '甲', remark: '', persona: '', history: [], message: '你好', modelSelection: EXPLICIT,
    })

    expect(reply).toBe('角色回复')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject(EXPLICIT)
    expect(currentSelection).not.toHaveBeenCalled()
    expect(fallback).toEqual(DEFAULT_SELECTION)
  })

  it('characterReply falls back to the default when the selection is omitted', async () => {
    const { llm, calls } = createLlm('角色回复')
    const controller = createController({ llm, defaultSelection: () => DEFAULT_SELECTION })
    await controller.characterReply({ name: '甲', remark: '', persona: '', history: [], message: '你好' })
    expect(calls[0]).toMatchObject(DEFAULT_SELECTION)
  })

  it('characterReply rejects an invalid explicit route before any stream request', async () => {
    const { llm, calls } = createLlm()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const controller = createController({ llm, defaultSelection: currentSelection })
    await expect(controller.characterReply({
      name: '甲', remark: '', persona: '', history: [], message: '你好',
      modelSelection: { provider: '', model: 'm' },
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(calls).toHaveLength(0)
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('characterReply adds trimmed relationship memory to the system prompt and rejects oversized notes', async () => {
    const { llm, calls } = createLlm('角色回复')
    const controller = createController({ llm })
    await controller.characterReply({
      name: '甲', remark: '', persona: '', history: [], message: '你好',
      relationshipMemory: '  她信任我  ', modelSelection: EXPLICIT,
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]?.system).toContain('作者确认的关系记忆：她信任我')
    expect(calls[0]?.messages?.[0]?.content[0]?.text).not.toContain('关系记忆')

    const empty = createLlm('角色回复')
    const blank = createController({ llm: empty.llm })
    await blank.characterReply({
      name: '甲', remark: '', persona: '', history: [], message: '你好',
      relationshipMemory: '   ', modelSelection: EXPLICIT,
    })
    expect(empty.calls[0]?.system).not.toContain('关系记忆')

    const oversized = createLlm('不应发送')
    const reject = createController({ llm: oversized.llm })
    await expect(reject.characterReply({
      name: '甲', remark: '', persona: '', history: [], message: '你好',
      relationshipMemory: 'x'.repeat(2001), modelSelection: EXPLICIT,
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(oversized.calls).toHaveLength(0)
  })

  it('analyzeMaterial sends the explicit route with or without effort', async () => {
    const explicitLlm = createLlm('文风档案')
    const controller = createController({ llm: explicitLlm.llm })
    const profile = await controller.analyzeMaterial({ kind: 'voice', sample: '样章', modelSelection: EXPLICIT })
    expect(profile).toBe('文风档案')
    expect(explicitLlm.calls[0]).toMatchObject(EXPLICIT)

    const bareLlm = createLlm('文风档案')
    const bare = createController({ llm: bareLlm.llm })
    await bare.analyzeMaterial({ kind: 'voice', sample: '样章', modelSelection: { provider: 'p', model: 'm' } })
    expect(bareLlm.calls[0]).toMatchObject({ provider: 'p', model: 'm' })
    expect('reasoningEffort' in (bareLlm.calls[0] ?? {})).toBe(false)
  })

  it('analyzeMaterial falls back to the default and rejects an invalid explicit route', async () => {
    const fallbackLlm = createLlm('文风档案')
    const fallback = createController({ llm: fallbackLlm.llm, defaultSelection: () => DEFAULT_SELECTION })
    await fallback.analyzeMaterial({ kind: 'voice', sample: '样章' })
    expect(fallbackLlm.calls[0]).toMatchObject(DEFAULT_SELECTION)

    const invalidLlm = createLlm()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const invalid = createController({ llm: invalidLlm.llm, defaultSelection: currentSelection })
    await expect(invalid.analyzeMaterial({
      kind: 'voice', sample: '样章', modelSelection: { provider: 'p', model: '' },
    })).rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(invalidLlm.calls).toHaveLength(0)
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('summarizeChapter sends the explicit route and leaves the default untouched', async () => {
    const { llm, calls } = createLlm('章节摘要')
    const { service } = createService()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const controller = createController({ llm, service, defaultSelection: currentSelection })

    const summary = await controller.summarizeChapter('b1', 'c1', EXPLICIT)

    expect(summary).toBe('章节摘要')
    expect(calls[0]).toMatchObject(EXPLICIT)
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('summarizeChapter falls back to the default, rejects an invalid explicit route, and keeps its old signature', async () => {
    const fallbackLlm = createLlm('章节摘要')
    const { service } = createService()
    const fallback = createController({ llm: fallbackLlm.llm, service, defaultSelection: () => DEFAULT_SELECTION })
    await fallback.summarizeChapter('b1', 'c1')
    expect(fallbackLlm.calls[0]).toMatchObject(DEFAULT_SELECTION)

    const invalidLlm = createLlm()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const invalid = createController({ llm: invalidLlm.llm, service, defaultSelection: currentSelection })
    await expect(invalid.summarizeChapter('b1', 'c1', { provider: 'p', model: 'm', reasoningEffort: '' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(invalidLlm.calls).toHaveLength(0)
    expect(currentSelection).not.toHaveBeenCalled()
  })

  it('generateDraft sends the explicit route into the writing attempt and leaves the default untouched', async () => {
    const { llm, calls } = createLlm('候选正文')
    const { service, readChapter, proposeDraft } = createService()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const records: object[] = []
    const controller = createController({ llm, service, defaultSelection: currentSelection, records })

    const draft = await controller.generateDraft('b1', 'c1', 'draft', '保持克制', EXPLICIT)

    expect(draft).toEqual(proposedDraft)
    expect(readChapter).toHaveBeenCalledWith('b1', 'c1')
    expect(calls).toHaveLength(1)
    expect(calls[0]).toMatchObject(EXPLICIT)
    expect(currentSelection).not.toHaveBeenCalled()
    expect(records.at(-1)).toMatchObject({ stage: 'draft', status: 'ok', model: EXPLICIT })
    expect(proposeDraft).toHaveBeenCalledWith('b1', 'c1', expect.objectContaining({
      baseRevision: 1,
      content: '候选正文',
      evidence: expect.objectContaining({
        stage: 'draft',
        instruction: '保持克制',
        model: EXPLICIT,
      }),
    }))
  })

  it('listWritingTasks carries the recorded model through the public record view', async () => {
    const task = {
      id: 'task-review', bookId: 'b1', chapterId: 'c1', baseRevision: 1, stage: 'review', status: 'ok',
      elapsedMs: 1200, outputChars: 42,
      route: { stage: 'review', mode: 'long-form', temperature: 0.1, maxOutputTokens: 1200, timeoutMs: 60_000 },
      instruction: '审校', createdAt: '2026-01-01T00:00:00.000Z',
      model: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    }
    const controller = createController({ tasks: [task] })
    expect(await controller.listWritingTasks('b1', 'c1', 20)).toEqual([{
      id: 'task-review', bookId: 'b1', chapterId: 'c1', baseRevision: 1, stage: 'review', status: 'ok',
      elapsedMs: 1200, outputChars: 42, temperature: 0.1, maxOutputTokens: 1200, timeoutMs: 60_000,
      instruction: '审校', createdAt: '2026-01-01T00:00:00.000Z',
      model: { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' },
    }])
  })

  it('uses writing task and budget services registered after the controller is constructed', async () => {
    const ctx = new Context()
    const controller = new NovelController(ctx)
    ctx.provide('maguaWritingTasks', {
      dailyOutputChars: async () => 0,
      record: vi.fn(),
      list: async () => [{
        id: 'late-task', bookId: 'b1', chapterId: 'c1', baseRevision: 1, stage: 'review', status: 'ok',
        elapsedMs: 100, outputChars: 0,
        route: { stage: 'review', mode: 'long-form', temperature: 0.1, maxOutputTokens: 1200, timeoutMs: 60_000 },
        instruction: '', createdAt: '2026-01-01T00:00:00.000Z',
      }],
    })
    ctx.provide('maguaWritingBudget', { get: async () => 777 })
    expect((await controller.listWritingTasks('b1', 'c1', 20))[0]?.id).toBe('late-task')
    expect(await controller.getWritingBudget()).toBe(777)
  })

  it('generateDraft falls back to the default, rejects an invalid explicit route, and keeps its old signature', async () => {
    const fallbackLlm = createLlm('候选正文')
    const { service, proposeDraft } = createService()
    const fallback = createController({ llm: fallbackLlm.llm, service, defaultSelection: () => DEFAULT_SELECTION })
    await fallback.generateDraft('b1', 'c1', 'draft', '')
    expect(fallbackLlm.calls[0]).toMatchObject(DEFAULT_SELECTION)
    expect(proposeDraft).toHaveBeenCalledWith('b1', 'c1', expect.objectContaining({
      evidence: expect.objectContaining({
        stage: 'draft',
        instruction: '',
        model: DEFAULT_SELECTION,
      }),
    }))

    const invalidLlm = createLlm()
    const { service: invalidService, proposeDraft: invalidProposeDraft } = createService()
    const currentSelection = vi.fn(() => DEFAULT_SELECTION)
    const invalid = createController({
      llm: invalidLlm.llm, service: invalidService, defaultSelection: currentSelection,
    })
    await expect(invalid.generateDraft('b1', 'c1', 'draft', '', { provider: 'p', model: ' ' }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })
    expect(invalidLlm.calls).toHaveLength(0)
    expect(invalidProposeDraft).not.toHaveBeenCalled()
    expect(currentSelection).not.toHaveBeenCalled()
  })
})
