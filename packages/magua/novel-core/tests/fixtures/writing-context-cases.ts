/** Fixed, desensitized writing-context evaluation cases (four modes, six each). */
import type {
  CanonEntry, ChapterMeta, CompileWritingContextInput, ContextSectionKind, Material,
} from '../../src/index.ts'

/** Expected evidence for one evaluation case. */
export interface WritingContextExpectation {
  readonly sections?: readonly ContextSectionKind[]
  readonly gaps?: readonly string[]
  readonly stale?: boolean
  readonly trimmed?: boolean
  readonly maxEstimated?: number
}

/** One evaluation case and its expected P0 behavior. */
export interface WritingContextCase {
  readonly id: string
  readonly input: CompileWritingContextInput
  readonly expect: WritingContextExpectation
}

const NOW = '2026-01-10T00:00:00.000Z'

function material(
  id: string,
  title: string,
  kind: Material['kind'],
  body: string,
  updatedAt = '2025-12-01T00:00:00.000Z',
): Material {
  return {
    id,
    title,
    body,
    bookId: 'b1',
    ...(kind === undefined ? {} : { kind }),
    createdAt: updatedAt,
    updatedAt,
  }
}

function entry(id: string, name: string, detail = '主线人物'): CanonEntry {
  return { id, bookId: 'b1', kind: 'entity', name, detail, createdAt: '2025-01-01T00:00:00.000Z' }
}

function chapter(id: string, title: string, order: number): ChapterMeta {
  return {
    id, bookId: 'b1', title, order, revision: 1, wordCount: 10,
    createdAt: '2025-01-01T00:00:00.000Z', updatedAt: '2025-01-01T00:00:00.000Z',
  }
}

function base(mode: string, overrides: Partial<CompileWritingContextInput> = {}): CompileWritingContextInput {
  return {
    mode,
    stage: 'draft',
    goal: '推进剧情',
    title: '第一章',
    content: '陈默走进院子。',
    bookId: 'b1',
    persona: {
      bookId: 'b1', protagonist: '陈默', person: 'third-limited', voice: '', constraints: '主角不能死',
    },
    materials: [],
    canonEntries: [],
    chapters: [],
    now: NOW,
    ...overrides,
  }
}

/** The 24 fixed cases used by the P0 evaluation baseline. */
export const WRITING_CONTEXT_CASES: readonly WritingContextCase[] = [
  {
    id: 'long-baseline',
    input: base('long-form'),
    expect: { sections: ['constraint', 'persona', 'current'] },
  },
  {
    id: 'long-stale-summary',
    input: base('long-form', {
      title: '第二章', chapterId: 'ch2', content: '陈默回头。',
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
    }),
    expect: { stale: true, gaps: ['summary.stale:ch1'] },
  },
  {
    id: 'long-conflict',
    input: base('long-form', {
      canonEntries: [entry('e1', '陈默'), { ...entry('e2', '陈默'), detail: '反派' }],
    }),
    expect: { gaps: ['canon.conflict:陈默'] },
  },
  {
    id: 'long-budget',
    input: base('long-form', {
      content: '正文'.repeat(4_000), budgetTokens: 200,
      materials: [material('m1', '记忆', 'memory', '旧事'), material('v1', '文风', 'voice', '短句')],
    }),
    expect: { trimmed: true, gaps: ['budget.current-truncated'], maxEstimated: 200 },
  },
  {
    id: 'long-empty',
    input: base('long-form', {
      goal: '', content: '', persona: {
        bookId: 'b1', protagonist: '陈默', person: 'third-limited', voice: '', constraints: '',
      },
    }),
    expect: { gaps: ['goal.empty', 'current.empty', 'constraint.missing'] },
  },
  {
    id: 'long-focus-style',
    input: base('long-form', {
      overrides: { materialIds: [], canonIds: [], focus: '陈默' },
      materials: [material('v1', '冷峻文风', 'voice', '短句')],
    }),
    expect: { sections: ['constraint', 'persona', 'current', 'focus', 'style'] },
  },
  {
    id: 'fanfic-baseline',
    input: base('fanfic', { canonEntries: [entry('e1', '断桩')] }),
    expect: { sections: ['constraint', 'persona', 'current', 'canon'] },
  },
  {
    id: 'fanfic-stale-summary',
    input: base('fanfic', {
      title: '第二章', chapterId: 'ch2',
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
    }),
    expect: { stale: true, gaps: ['summary.stale:ch1'] },
  },
  {
    id: 'fanfic-ooc-canon',
    input: base('fanfic', {
      materials: [material('c1', 'OOC 规则', 'canon', '唐三不会杀人')],
    }),
    expect: { sections: ['constraint', 'persona', 'current', 'canon'] },
  },
  {
    id: 'fanfic-budget',
    input: base('fanfic', {
      content: '正文'.repeat(4_000), budgetTokens: 180,
      materials: [material('c1', '设定', 'canon', '很长的设定')],
    }),
    expect: { trimmed: true, maxEstimated: 180 },
  },
  {
    id: 'fanfic-no-canon',
    input: base('fanfic'),
    expect: { gaps: ['canon.empty'] },
  },
  {
    id: 'fanfic-dedupe',
    input: base('fanfic', {
      content: '同一段证据',
      materials: [
        material('m1', '同一段证据', 'memory', '同一段证据'),
        material('c1', '同一段证据', 'canon', '同一段证据'),
      ],
    }),
    expect: { sections: ['constraint', 'persona', 'current', 'canon'] },
  },
  {
    id: 'roleplay-baseline',
    input: base('character-chat', {
      persona: {
        bookId: 'b1', protagonist: '陈默', person: 'first', voice: '', constraints: '保持角色口吻',
      },
      materials: [material('m1', '旧事', 'memory', '陈默小时候')],
    }),
    expect: { sections: ['constraint', 'persona', 'current', 'memory'] },
  },
  {
    id: 'roleplay-stale-summary',
    input: base('character-chat', {
      title: '第二章', chapterId: 'ch2',
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
    }),
    expect: { stale: true, gaps: ['summary.stale:ch1'] },
  },
  {
    id: 'roleplay-budget',
    input: base('character-chat', {
      content: '台词'.repeat(4_000), budgetTokens: 150,
      materials: [material('m1', '记忆', 'memory', '旧事')],
    }),
    expect: { trimmed: true, maxEstimated: 150 },
  },
  {
    id: 'roleplay-empty',
    input: base('character-chat', { goal: '', content: '' }),
    expect: { gaps: ['goal.empty', 'current.empty'] },
  },
  {
    id: 'roleplay-focus',
    input: base('character-chat', {
      overrides: { materialIds: [], canonIds: [], focus: '陈默' },
    }),
    expect: { sections: ['constraint', 'persona', 'current', 'focus'] },
  },
  {
    id: 'roleplay-conflict',
    input: base('character-chat', {
      canonEntries: [entry('e1', '陈默'), { ...entry('e2', '陈默'), detail: '已经死亡' }],
    }),
    expect: { gaps: ['canon.conflict:陈默'] },
  },
  {
    id: 'creative-baseline',
    input: base('creative'),
    expect: { sections: ['constraint', 'persona', 'current'] },
  },
  {
    id: 'creative-empty',
    input: base('creative', { goal: '', content: '', persona: null }),
    expect: { gaps: ['goal.empty', 'current.empty', 'constraint.missing'] },
  },
  {
    id: 'creative-stale-summary',
    input: base('creative', {
      title: '第二章', chapterId: 'ch2',
      chapters: [chapter('ch1', '第一章', 1), chapter('ch2', '第二章', 2)],
      materials: [material('s1', '第一章 摘要', 'memory', '旧摘要', '2025-01-01T00:00:00.000Z')],
    }),
    expect: { stale: true, gaps: ['summary.stale:ch1'] },
  },
  {
    id: 'creative-budget',
    input: base('creative', {
      content: '点子'.repeat(4_000), budgetTokens: 160,
      materials: [material('v1', '文风', 'voice', '简短')],
    }),
    expect: { trimmed: true, maxEstimated: 160 },
  },
  {
    id: 'creative-style',
    input: base('creative', { materials: [material('v1', '文风', 'voice', '轻快')] }),
    expect: { sections: ['constraint', 'persona', 'current', 'style'] },
  },
  {
    id: 'creative-nocanon',
    input: base('creative', { canonEntries: [] }),
    expect: { gaps: ['canon.empty'] },
  },
]
