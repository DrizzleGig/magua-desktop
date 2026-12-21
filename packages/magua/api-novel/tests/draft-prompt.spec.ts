/** Draft and revise send a chapter whole or record a failed task instead of silently truncating it. */
import { Context } from '@deepseek-ai/cordis'
import { NovelError, resolveWritingRoute } from '@magua/novel-core'
import type { BookPersona, CanonEntry, ContextOverrides, Material } from '@magua/novel-core/types'
import { describe, expect, it, vi } from 'vitest'
import { NovelController } from '../src/index.ts'
import { buildDraftChapterPrompt, DRAFT_CHAPTER_CONTENT_MAX_CHARS } from '../src/draft-prompt.ts'
import type { Draft, DraftEvidence } from '../src/types.ts'

const BASE_TIME = '2026-01-01T00:00:00.000Z'

interface StreamOptions {
  provider: string
  model: string
  reasoningEffort?: string
  system: string
  messages: Array<{ role: 'user'; content: Array<{ type: 'text'; text: string }> }>
  maxTokens: number
  temperature: number
  signal?: AbortSignal
}

interface RecordedTask {
  bookId: string
  chapterId: string
  baseRevision: number
  stage: 'draft' | 'revise'
  status: string
  elapsedMs: number
  outputChars: number
  route: ReturnType<typeof resolveWritingRoute>
  instruction: string
  contextSections?: number
  contextCitations?: number
  contextGaps?: readonly string[]
  contextTextTruncated?: boolean
  error?: string
}

function makeChapter(content: string, revision: number) {
  return {
    id: 'c1',
    bookId: 'b1',
    title: '第一章',
    order: 1,
    revision,
    wordCount: content.length,
    createdAt: BASE_TIME,
    updatedAt: BASE_TIME,
    content,
  }
}

function createHarness(options: {
  content: string
  revision?: number
  reply?: string
  persona?: BookPersona | null
  materials?: Material[]
  canon?: CanonEntry[]
  overrides?: ContextOverrides
  dailyBudget?: number
  usedToday?: number
  streamError?: string
}) {
  const chapter = makeChapter(options.content, options.revision ?? 1)
  const reply = options.reply ?? '候选正文'
  const readChapter = vi.fn(async () => chapter)
  const proposedDraft: Draft = {
    id: 'd1',
    bookId: 'b1',
    chapterId: 'c1',
    baseRevision: chapter.revision,
    content: reply,
    status: 'proposed',
    createdAt: BASE_TIME,
  }
  const proposeDraft = vi.fn(async (
    _bookId: string,
    _chapterId: string,
    input: { baseRevision: number; content: string; evidence?: DraftEvidence },
  ) => (input.evidence === undefined ? proposedDraft : { ...proposedDraft, evidence: input.evidence }))
  const streamCalls: StreamOptions[] = []
  const taskRecords: RecordedTask[] = []
  const llm = {
    stream(call: StreamOptions) {
      streamCalls.push(call)
      return (async function* () {
        if (options.streamError !== undefined) throw new Error(options.streamError)
        yield { type: 'text-delta', text: reply }
      })()
    },
  }
  const service = {
    readChapter,
    proposeDraft,
    listCanon: vi.fn(async () => options.canon ?? []),
    listMaterials: vi.fn(async () => options.materials ?? []),
    getContextOverrides: vi.fn(async () => options.overrides ?? { materialIds: [], canonIds: [] }),
    getPersona: vi.fn(async () => options.persona ?? null),
    listChapters: vi.fn(async () => [
      {
        id: chapter.id,
        bookId: chapter.bookId,
        title: chapter.title,
        order: chapter.order,
        revision: chapter.revision,
        wordCount: chapter.wordCount,
        createdAt: chapter.createdAt,
        updatedAt: chapter.updatedAt,
      },
    ]),
  }
  const ctx = new Context()
  ctx.provide('llm', llm)
  ctx.provide('novel', service)
  ctx.provide('agentDefaultModel', { currentSelection: () => ({ provider: 'p', model: 'm' }) })
  ctx.provide('maguaWritingTasks', {
    dailyOutputChars: async () => options.usedToday ?? 0,
    record: async (input: RecordedTask) => {
      taskRecords.push(input)
      return { ...input, id: 'task', createdAt: BASE_TIME }
    },
  })
  ctx.provide('maguaWritingBudget', { get: async () => options.dailyBudget ?? 0 })
  return {
    controller: new NovelController(ctx),
    chapter,
    readChapter,
    proposeDraft,
    streamCalls,
    taskRecords,
  }
}

describe('buildDraftChapterPrompt', () => {
  const limit = DRAFT_CHAPTER_CONTENT_MAX_CHARS

  it('keeps the explicit whole-chapter send limit at 12000 characters', () => {
    expect(limit).toBe(12_000)
  })

  it('asks for a draft when the chapter is empty or only whitespace', () => {
    expect(buildDraftChapterPrompt('')).toBe('请起草本章。')
    expect(buildDraftChapterPrompt(' \n\t\r ')).toBe('请起草本章。')
  })

  it('returns the complete prose unchanged when trimmed length equals the limit', () => {
    const content = '字'.repeat(limit)
    expect(content).toHaveLength(limit)
    expect(buildDraftChapterPrompt(content)).toBe(content)
  })

  it('sends surrounding whitespace too, counting only trimmed prose against the limit', () => {
    const prose = '字'.repeat(limit)
    const padded = `\n  ${prose}\t \n`
    expect(padded.length).toBeGreaterThan(limit)
    expect(buildDraftChapterPrompt(padded)).toBe(padded)
  })

  it('rejects trimmed prose one character over the limit without returning a prefix', () => {
    const prefix = '甲'.repeat(limit)
    const content = `\n${prefix}乙\n`
    let failure: unknown
    try {
      buildDraftChapterPrompt(content)
    } catch (error) {
      failure = error
    }
    expect(failure).toBeInstanceOf(NovelError)
    expect(failure).toMatchObject({ code: 'INVALID_INPUT' })
    const message = (failure as NovelError).message
    expect(message).toContain(`${limit + 1}`)
    expect(message).toContain(`${limit}`)
    expect(message).toContain('超过可完整发送上限')
    expect(message).toContain('未调用模型')
    expect(message).toContain('未生成候选稿')
    expect(message).toContain('原稿保持不变')
    expect(message).toContain('分段')
    expect(message).toContain('手动编辑')
    expect(message).not.toContain(prefix.slice(0, 32))
  })
})

describe('NovelController.generateDraft whole-chapter guard', () => {
  it.each(['draft', 'revise'] as const)(
    '%s over the limit records a failed task and never streams, proposes, or edits the chapter',
    async (stage) => {
      const content = `\n${'长'.repeat(DRAFT_CHAPTER_CONTENT_MAX_CHARS + 1)}\n`
      const harness = createHarness({ content, revision: 4 })
      const instruction = '保留人物语气'

      let failure: unknown
      try {
        await harness.controller.generateDraft('b1', 'c1', stage, instruction)
      } catch (error) {
        failure = error
      }

      expect(failure).toBeInstanceOf(NovelError)
      expect(failure).toMatchObject({ code: 'INVALID_INPUT' })
      const message = (failure as NovelError).message
      expect(message).toContain('超过可完整发送上限')
      expect(harness.readChapter).toHaveBeenCalledWith('b1', 'c1')
      expect(harness.streamCalls).toHaveLength(0)
      expect(harness.proposeDraft).not.toHaveBeenCalled()
      expect(harness.chapter.content).toBe(content)
      expect(harness.chapter.revision).toBe(4)
      expect(harness.taskRecords).toHaveLength(1)
      expect(harness.taskRecords[0]).toMatchObject({
        bookId: 'b1',
        chapterId: 'c1',
        baseRevision: 4,
        stage,
        status: 'failed',
        elapsedMs: 0,
        outputChars: 0,
        route: resolveWritingRoute(stage, 'long-form'),
        instruction,
        error: message,
      })
      const record = harness.taskRecords[0]
      expect(record?.contextSections).toEqual(expect.any(Number))
      expect(record?.contextCitations).toEqual(expect.any(Number))
      expect(record?.contextGaps).toEqual(expect.any(Array))
    },
  )

  it('streams the complete prose and proposes at the read baseRevision when the chapter fits', async () => {
    const content = `\n${'字'.repeat(DRAFT_CHAPTER_CONTENT_MAX_CHARS)}\n`
    const harness = createHarness({ content, revision: 7, reply: '完整候选正文' })

    const draft = await harness.controller.generateDraft('b1', 'c1', 'revise', '收束节奏')

    expect(draft).toMatchObject({
      id: 'd1',
      bookId: 'b1',
      chapterId: 'c1',
      baseRevision: 7,
      content: '完整候选正文',
      status: 'proposed',
      createdAt: BASE_TIME,
    })
    expect(harness.streamCalls).toHaveLength(1)
    expect(harness.streamCalls[0]?.messages[0]?.content[0]?.text).toBe(content)
    expect(harness.proposeDraft).toHaveBeenCalledTimes(1)
    expect(harness.proposeDraft).toHaveBeenCalledWith('b1', 'c1', {
      baseRevision: 7,
      content: '完整候选正文',
      evidence: {
        stage: 'revise',
        instruction: '收束节奏',
        model: { provider: 'p', model: 'm' },
        context: { sectionKinds: [], sectionCount: 0, citationCount: 0 },
        citations: [],
        gaps: ['current.empty', 'constraint.missing', 'canon.empty'],
        textTruncated: false,
      },
    })
    expect(harness.taskRecords).toHaveLength(1)
    expect(harness.taskRecords[0]).toMatchObject({
      bookId: 'b1',
      chapterId: 'c1',
      baseRevision: 7,
      stage: 'revise',
      status: 'ok',
      outputChars: '完整候选正文'.length,
    })
    expect(harness.taskRecords[0]?.error).toBeUndefined()
  })

  it('still streams the empty-chapter draft instruction for a blank chapter', async () => {
    const harness = createHarness({ content: ' \n\t ', revision: 2, reply: '新草稿' })

    await harness.controller.generateDraft('b1', 'c1', 'draft', '')

    expect(harness.streamCalls).toHaveLength(1)
    expect(harness.streamCalls[0]?.messages[0]?.content[0]?.text).toBe('请起草本章。')
    expect(harness.proposeDraft).toHaveBeenCalledWith('b1', 'c1', {
      baseRevision: 2,
      content: '新草稿',
      evidence: {
        stage: 'draft',
        instruction: '',
        model: { provider: 'p', model: 'm' },
        context: { sectionKinds: [], sectionCount: 0, citationCount: 0 },
        citations: [],
        gaps: ['current.empty', 'constraint.missing', 'canon.empty'],
        textTruncated: false,
      },
    })
  })

  it('freezes the actual model selection and compiled context into the proposed draft evidence', async () => {
    const explicit = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const harness = createHarness({
      content: '萧遥推开旧门。',
      revision: 3,
      reply: '修订后的候选正文',
      persona: {
        bookId: 'b1', protagonist: '萧遥', person: 'third-limited', voice: '克制',
        constraints: '不出现现代科技', updatedAt: BASE_TIME,
      },
      canon: [{
        id: 'k1', bookId: 'b1', kind: 'entity', name: '萧遥', detail: '谨慎的守门人', createdAt: BASE_TIME,
      }],
      materials: [
        {
          id: 'm1', title: '旧门设定', body: '旧门之后是渡口。', bookId: 'b1', kind: 'canon',
          createdAt: BASE_TIME, updatedAt: BASE_TIME,
        },
        {
          id: 'm2', title: '人物记忆', body: '萧遥怕水。', bookId: 'b1', kind: 'memory',
          createdAt: BASE_TIME, updatedAt: BASE_TIME,
        },
        {
          id: 'v1', title: '克制文风', body: '短句为主，不写心理独白。', bookId: 'b1', kind: 'voice',
          createdAt: BASE_TIME, updatedAt: BASE_TIME,
        },
      ],
      overrides: { materialIds: [], canonIds: [], focus: '萧遥' },
    })

    const draft = await harness.controller.generateDraft('b1', 'c1', 'revise', '保留旧门的悬念', explicit)

    const expectedEvidence: DraftEvidence = {
      stage: 'revise',
      instruction: '保留旧门的悬念',
      model: explicit,
      context: {
        sectionKinds: ['constraint', 'persona', 'canon', 'memory', 'focus', 'style'],
        sectionCount: 6,
        citationCount: 7,
      },
      citations: [
        { section: 'constraint', sourceKind: 'persona', sourceId: 'b1' },
        { section: 'persona', sourceKind: 'persona', sourceId: 'b1' },
        { section: 'canon', sourceKind: 'canon', sourceId: 'k1', title: '萧遥' },
        { section: 'canon', sourceKind: 'material', sourceId: 'm1', title: '旧门设定' },
        { section: 'memory', sourceKind: 'material', sourceId: 'm2', title: '人物记忆' },
        { section: 'focus', sourceKind: 'current', sourceId: 'c1', title: '第一章' },
        { section: 'style', sourceKind: 'material', sourceId: 'v1', title: '克制文风' },
      ],
      gaps: ['current.empty'],
      textTruncated: false,
    }
    expect(draft.evidence).toEqual(expectedEvidence)
    expect(harness.streamCalls[0]).toMatchObject(explicit)
    expect(harness.proposeDraft).toHaveBeenCalledTimes(1)
    const proposal = harness.proposeDraft.mock.calls[0]?.[2]
    expect(proposal).toEqual({
      baseRevision: 3,
      content: '修订后的候选正文',
      evidence: expectedEvidence,
    })
    const serialized = JSON.stringify(proposal?.evidence)
    expect(serialized).not.toContain('萧遥怕水')
    expect(serialized).not.toContain('不出现现代科技')
    expect(serialized).not.toContain('旧门之后是渡口')
    expect(serialized).not.toContain('短句为主')
    expect(serialized).not.toContain('matchTerms')
    expect(serialized).not.toContain('你在为长篇小说作者')
    expect(harness.taskRecords[0]).toMatchObject({
      stage: 'revise',
      status: 'ok',
      contextSections: 6,
      contextCitations: 7,
      contextGaps: ['current.empty'],
    })
  })

  it('does not propose a candidate when the daily budget is exhausted', async () => {
    const harness = createHarness({ content: '原文。', reply: '不应生成', dailyBudget: 100, usedToday: 100 })

    await expect(harness.controller.generateDraft('b1', 'c1', 'draft', '继续'))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })

    expect(harness.streamCalls).toHaveLength(0)
    expect(harness.proposeDraft).not.toHaveBeenCalled()
    expect(harness.chapter.content).toBe('原文。')
    expect(harness.taskRecords).toHaveLength(1)
    expect(harness.taskRecords[0]).toMatchObject({ status: 'budget', outputChars: 0 })
  })

  it.each([
    ['empty output', { reply: '' }, 'empty'],
    ['provider failure', { streamError: 'upstream refused' }, 'failed'],
  ] as const)('does not propose a candidate after %s', async (_label, failure, kind) => {
    const harness = createHarness({ content: '原文。', ...failure })

    await expect(harness.controller.generateDraft('b1', 'c1', 'revise', '修改'))
      .rejects.toMatchObject({ code: 'INVALID_INPUT' })

    expect(harness.proposeDraft).not.toHaveBeenCalled()
    expect(harness.chapter.content).toBe('原文。')
    expect(harness.chapter.revision).toBe(1)
    expect(harness.taskRecords).toHaveLength(1)
    expect(harness.taskRecords[0]).toMatchObject({ status: kind, outputChars: 0 })
  })
})
