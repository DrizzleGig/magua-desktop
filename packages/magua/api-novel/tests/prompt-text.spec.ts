/** Material analysis and chapter summaries send their source whole or refuse before any model work. */
import { Context } from '@deepseek-ai/cordis'
import { NovelError } from '@magua/novel-core'
import { describe, expect, it, vi } from 'vitest'
import { NovelController } from '../src/index.ts'
import { DRAFT_CHAPTER_CONTENT_MAX_CHARS } from '../src/draft-prompt.ts'
import { PROMPT_SOURCE_TEXT_MAX_CHARS, requireWholePromptText } from '../src/prompt-text.ts'

const BASE_TIME = '2026-01-01T00:00:00.000Z'

interface StreamCall {
  provider: string
  model: string
  reasoningEffort?: string
  system: string
  messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
  maxTokens: number
}

const sampleContext = {
  subject: '样章',
  unchanged: '未返回分析档案，样章内容与既有记忆均未改动',
  suggestion: '请先分段处理或手动精简样章后重试。',
}

function createHarness(content: string, reply = '模型回复') {
  const chapter = {
    id: 'c1',
    bookId: 'b1',
    title: '第一章',
    order: 1,
    revision: 3,
    wordCount: content.length,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    content,
  }
  const streamCalls: StreamCall[] = []
  const llm = {
    stream: vi.fn((call: StreamCall) => {
      streamCalls.push(call)
      return (async function* () {
        yield { type: 'text-delta', text: reply }
      })()
    }),
  }
  const readChapter = vi.fn(async () => chapter)
  const createMaterial = vi.fn(async () => {
    throw new Error('超限请求不应保存记忆')
  })
  const updateMaterial = vi.fn(async () => {
    throw new Error('超限请求不应修改记忆')
  })
  const record = vi.fn(async (input: object) => ({ ...input, id: 'task', createdAt: BASE_TIME }))
  const currentSelection = vi.fn(() => ({ provider: 'default-provider', model: 'default-model' }))
  const ctx = new Context()
  ctx.provide('llm', llm)
  ctx.provide('novel', { readChapter, createMaterial, updateMaterial })
  ctx.provide('agentDefaultModel', { currentSelection })
  ctx.provide('maguaWritingTasks', {
    dailyOutputChars: async () => 0,
    record,
  })
  ctx.provide('maguaWritingBudget', { get: async () => 0 })
  return {
    controller: new NovelController(ctx),
    chapter,
    readChapter,
    createMaterial,
    updateMaterial,
    record,
    currentSelection,
    streamCalls,
    llm,
  }
}

describe('requireWholePromptText', () => {
  const limit = PROMPT_SOURCE_TEXT_MAX_CHARS

  it('shares the 12000-character whole-text limit with draft prompts', () => {
    expect(limit).toBe(12_000)
    expect(DRAFT_CHAPTER_CONTENT_MAX_CHARS).toBe(limit)
  })

  it('returns empty, in-limit, exactly-limit, and whitespace-padded text unchanged', () => {
    for (const text of ['', ' \n\t\r ', '样章。', '字'.repeat(limit)]) {
      expect(requireWholePromptText(text, sampleContext)).toBe(text)
    }
    const padded = `\n  ${'字'.repeat(limit)}\t \n`
    expect(padded.length).toBeGreaterThan(limit)
    expect(requireWholePromptText(padded, sampleContext)).toBe(padded)
  })

  it('rejects trimmed text one character over the limit without echoing its content', () => {
    const head = '保密样章开头甲乙丙丁'
    const tail = '保密样章结尾戊己庚'
    const body = `${head}${'中'.repeat(limit + 1 - head.length - tail.length)}${tail}`
    expect(body).toHaveLength(limit + 1)
    const text = `\n  ${body}\t\n`
    let failure: unknown
    try {
      requireWholePromptText(text, sampleContext)
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(NovelError)
    expect(failure).toMatchObject({ code: 'INVALID_INPUT' })
    const message = (failure as NovelError).message
    expect(message).toContain(`原文本共 ${text.length} 字`)
    expect(message).toContain(`去除首尾空白后 ${limit + 1} 字`)
    expect(message).toContain(`超过可完整发送上限 ${limit} 字`)
    expect(message).toContain('未调用模型')
    expect(message).toContain(sampleContext.unchanged)
    expect(message).toContain(sampleContext.suggestion)
    expect(message).not.toContain(head)
    expect(message).not.toContain(tail)
    expect(message).not.toContain(head.slice(0, 6))
    expect(message).not.toContain(tail.slice(-6))
  })
})

describe('NovelController.analyzeMaterial whole-sample guard', () => {
  it.each(['', ' \n\t\r '])('rejects the blank sample %j with its existing error', async (sample) => {
    const harness = createHarness('旧正文。')

    await expect(harness.controller.analyzeMaterial({ kind: 'voice', sample }))
      .rejects.toMatchObject({ code: 'INVALID_INPUT', message: '样章不能为空' })

    expect(harness.llm.stream).not.toHaveBeenCalled()
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
  })

  it('rejects an oversized sample before model resolution, streaming, returning a profile, or saving memory', async () => {
    const limit = PROMPT_SOURCE_TEXT_MAX_CHARS
    const head = '样章开头唯一标记'
    const tail = '样章结尾唯一标记'
    const sample = `\n${head}${'甲'.repeat(limit + 1 - head.length - tail.length)}${tail}\n`
    const harness = createHarness('旧正文。')
    let profile: string | undefined
    let failure: unknown
    try {
      profile = await harness.controller.analyzeMaterial({ kind: 'memory', sample })
    } catch (error) {
      failure = error
    }

    expect(profile).toBeUndefined()
    expect(failure).toBeInstanceOf(NovelError)
    expect(failure).toMatchObject({ code: 'INVALID_INPUT' })
    const message = (failure as NovelError).message
    expect(message).toContain('样章')
    expect(message).toContain(`原文本共 ${sample.length} 字`)
    expect(message).toContain(`去除首尾空白后 ${limit + 1} 字`)
    expect(message).toContain(`超过可完整发送上限 ${limit} 字`)
    expect(message).toContain('未调用模型')
    expect(message).toContain('未返回分析档案')
    expect(message).toContain('样章内容与既有记忆均未改动')
    expect(message).toContain('分段')
    expect(message).toContain('精简')
    expect(message).toContain('重试')
    expect(message).not.toContain(head)
    expect(message).not.toContain(tail)
    expect(harness.llm.stream).not.toHaveBeenCalled()
    expect(harness.streamCalls).toHaveLength(0)
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
  })

  it('sends the complete original sample at the limit and returns the profile', async () => {
    const limit = PROMPT_SOURCE_TEXT_MAX_CHARS
    const sample = `\n  ${'样'.repeat(limit)}\t\n`
    expect(sample.length).toBeGreaterThan(limit)
    const harness = createHarness('旧正文。', ' 文风档案 \n')

    const profile = await harness.controller.analyzeMaterial({
      kind: 'voice',
      sample,
      modelSelection: { provider: 'openrouter', model: 'model-explicit' },
    })

    expect(profile).toBe('文风档案')
    expect(harness.llm.stream).toHaveBeenCalledTimes(1)
    expect(harness.streamCalls).toHaveLength(1)
    expect(harness.streamCalls[0]?.messages[0]?.content[0]?.text).toBe(sample)
    expect(harness.streamCalls[0]).toMatchObject({ provider: 'openrouter', model: 'model-explicit' })
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
  })
})

describe('NovelController.summarizeChapter whole-content guard', () => {
  it.each(['', ' \n\t\r '])('rejects a blank chapter %j with its existing error after reading it', async (content) => {
    const harness = createHarness(content)

    await expect(harness.controller.summarizeChapter('b1', 'c1'))
      .rejects.toMatchObject({ code: 'INVALID_INPUT', message: '本章还没有正文' })

    expect(harness.readChapter).toHaveBeenCalledWith('b1', 'c1')
    expect(harness.llm.stream).not.toHaveBeenCalled()
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
  })

  it('rejects an oversized chapter before model resolution, streaming, returning a summary, or saving memory', async () => {
    const limit = PROMPT_SOURCE_TEXT_MAX_CHARS
    const head = '正文开头唯一标记'
    const tail = '正文结尾唯一标记'
    const content = `\n${head}${'文'.repeat(limit + 1 - head.length - tail.length)}${tail}\n`
    const harness = createHarness(content)
    const saveMemory = vi.fn(async (_summary: string) => {})
    let summary: string | undefined
    let failure: unknown
    try {
      summary = await harness.controller.summarizeChapter('b1', 'c1')
      saveMemory(summary)
    } catch (error) {
      failure = error
    }

    expect(summary).toBeUndefined()
    expect(saveMemory).not.toHaveBeenCalled()
    expect(failure).toBeInstanceOf(NovelError)
    expect(failure).toMatchObject({ code: 'INVALID_INPUT' })
    const message = (failure as NovelError).message
    expect(message).toContain('章节正文')
    expect(message).toContain(`原文本共 ${content.length} 字`)
    expect(message).toContain(`去除首尾空白后 ${limit + 1} 字`)
    expect(message).toContain(`超过可完整发送上限 ${limit} 字`)
    expect(message).toContain('未调用模型')
    expect(message).toContain('未返回或保存摘要')
    expect(message).toContain('章节正文与既有记忆均未改动')
    expect(message).toContain('分段')
    expect(message).toContain('精简')
    expect(message).toContain('重试')
    expect(message).not.toContain(head)
    expect(message).not.toContain(tail)
    expect(harness.readChapter).toHaveBeenCalledTimes(1)
    expect(harness.llm.stream).not.toHaveBeenCalled()
    expect(harness.streamCalls).toHaveLength(0)
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
    expect(harness.chapter.content).toBe(content)
    expect(harness.chapter.revision).toBe(3)
  })

  it('sends the complete original chapter at the limit and returns the summary', async () => {
    const limit = PROMPT_SOURCE_TEXT_MAX_CHARS
    const content = `\n  ${'章'.repeat(limit)}\t\n`
    expect(content.length).toBeGreaterThan(limit)
    const harness = createHarness(content, ' 本章摘要 \n')

    const summary = await harness.controller.summarizeChapter('b1', 'c1', {
      provider: 'openrouter',
      model: 'model-explicit',
      reasoningEffort: 'high',
    })

    expect(summary).toBe('本章摘要')
    expect(harness.readChapter).toHaveBeenCalledWith('b1', 'c1')
    expect(harness.llm.stream).toHaveBeenCalledTimes(1)
    expect(harness.streamCalls).toHaveLength(1)
    expect(harness.streamCalls[0]?.messages[0]?.content[0]?.text).toBe(content)
    expect(harness.streamCalls[0]).toMatchObject({
      provider: 'openrouter',
      model: 'model-explicit',
      reasoningEffort: 'high',
    })
    expect(harness.currentSelection).not.toHaveBeenCalled()
    expect(harness.record).not.toHaveBeenCalled()
    expect(harness.createMaterial).not.toHaveBeenCalled()
    expect(harness.updateMaterial).not.toHaveBeenCalled()
    expect(harness.chapter.content).toBe(content)
  })
})
