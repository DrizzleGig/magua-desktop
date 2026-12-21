/** Pre-writing brief selection from library materials. */
import { describe, expect, it } from 'vitest'
import type { ChapterMeta, Material } from '@magua/novel-core/types'
import { buildPrewriteBrief } from '../src/client/prewriteBrief.ts'

function material(
  title: string,
  kind: Material['kind'],
  updatedAt: string,
  bookId: string | null = null,
  body = title,
): Material {
  return {
    id: title,
    title,
    body,
    bookId,
    ...(kind === undefined ? {} : { kind }),
    createdAt: updatedAt,
    updatedAt,
  }
}

describe('buildPrewriteBrief', () => {
  it('finds this book summary, recent memories, and newest voice', () => {
    const brief = buildPrewriteBrief('第一章', 'b1', [
      material('第一章 摘要', 'memory', '2026-12-04T01:00:00.000Z', 'b1', '本章摘要'),
      material('第一章 摘要', 'memory', '2026-12-04T05:00:00.000Z', 'b2', '另一本书的摘要'),
      material('第二章 摘要', 'memory', '2026-12-04T03:00:00.000Z', 'b1'),
      material('人物关系', 'memory', '2026-12-04T02:00:00.000Z'),
      material('旧文风', 'voice', '2026-12-03T01:00:00.000Z'),
      material('新文风', 'voice', '2026-12-04T04:00:00.000Z'),
      material('素材', 'note', '2026-12-04T06:00:00.000Z'),
    ])
    expect(brief.summary?.body).toBe('本章摘要')
    expect(brief.memories.map(item => item.title)).toEqual(['人物关系'])
    expect(brief.voice?.title).toBe('新文风')
  })

  it('keeps three recent memories, excludes other books, and tolerates no chapter', () => {
    const brief = buildPrewriteBrief(null, 'b1', [
      material('一', 'memory', '2026-12-04T01:00:00.000Z', 'b1'),
      material('二', 'memory', '2026-12-04T02:00:00.000Z'),
      material('三', 'memory', '2026-12-04T03:00:00.000Z', 'b2'),
      material('四', 'memory', '2026-12-04T04:00:00.000Z', 'b1'),
    ])
    expect(brief.summary).toBeUndefined()
    expect(brief.memories.map(item => item.title)).toEqual(['四', '二', '一'])
    expect(brief.voice).toBeUndefined()
  })
  it('shows the persona once any field is set and hides an empty one', () => {
    const set = buildPrewriteBrief('第一章', 'b1', [], {
      protagonist: '陈默',
      person: 'first',
      voice: '冷硬、短句',
      constraints: '不出现现代词汇',
    })
    expect(set.persona?.protagonist).toBe('陈默')
    expect(set.persona?.person).toBe('first')

    const empty = buildPrewriteBrief('第一章', 'b1', [], {
      protagonist: '',
      person: 'third-limited',
      voice: '',
      constraints: '',
    })
    expect(empty.persona).toBeUndefined()
  })

  it('shows at most three canon notes for this book and library-wide', () => {
    const brief = buildPrewriteBrief('第一章', 'b1', [
      material('旧 canon', 'canon', '2026-12-04T01:00:00.000Z', 'b1'),
      material('共享 canon', 'canon', '2026-12-04T02:00:00.000Z'),
      material('别的书 canon', 'canon', '2026-12-04T03:00:00.000Z', 'b2'),
      material('新 canon', 'canon', '2026-12-04T04:00:00.000Z', 'b1'),
      material('第四 canon', 'canon', '2026-12-04T05:00:00.000Z', 'b1'),
    ])
    expect(brief.canon.map(item => item.title)).toEqual(['第四 canon', '新 canon', '共享 canon'])
  })

  it('passes at most three structured canon entries', () => {
    const entries = [1, 2, 3, 4].map(index => ({
      id: `c${index}`,
      bookId: 'b1',
      kind: 'fact' as const,
      name: `条目${index}`,
      detail: '',
      createdAt: `2026-12-0${index}T00:00:00.000Z`,
    }))
    const brief = buildPrewriteBrief('第一章', 'b1', [], null, entries)
    expect(brief.canonEntries.map(entry => entry.name)).toEqual(['条目1', '条目2', '条目3'])
  })

  it('ranks canon and memories mentioned by the current chapter', () => {
    const entries = [
      {
        id: 'unrelated',
        bookId: 'b1',
        kind: 'entity' as const,
        name: '无关角色',
        detail: '',
        createdAt: '2026-12-05T06:00:00.000Z',
      },
      {
        id: 'hero',
        bookId: 'b1',
        kind: 'entity' as const,
        name: '陈默',
        detail: '主角',
        createdAt: '2026-12-04T01:00:00.000Z',
      },
      {
        id: 'stump',
        bookId: 'b1',
        kind: 'fact' as const,
        name: '断桩',
        detail: '刻着名字',
        createdAt: '2026-12-04T02:00:00.000Z',
      },
    ]
    const materials = [
      material('无关记忆', 'memory', '2026-12-05T06:00:00.000Z', 'b1', '城门与钥匙'),
      material('陈默的师父', 'memory', '2026-12-04T01:00:00.000Z', 'b1', '陈默七年前拜师'),
    ]
    const brief = buildPrewriteBrief(
      '第一章',
      'b1',
      materials,
      null,
      entries,
      '陈默走到断桩前，看见刻痕。',
    )
    expect(brief.canonEntries.slice(0, 2).map(entry => entry.name)).toEqual(['陈默', '断桩'])
    expect(brief.canonEntryReasons?.hero).toContain('陈默')
    expect(brief.memories[0]?.title).toBe('陈默的师父')
    expect(brief.memoryReasons?.['陈默的师父']).toContain('陈默')
  })

  it('includes previous chapters that have summaries', () => {
    const chapters: ChapterMeta[] = [1, 2, 3].map(index => ({
      id: `c${index}`,
      bookId: 'b1',
      title: `第${index}章`,
      order: index,
      revision: 1,
      wordCount: 10,
      createdAt: '2026-12-05T00:00:00.000Z',
      updatedAt: '2026-12-05T00:00:00.000Z',
    }))
    const brief = buildPrewriteBrief('第3章', 'b1', [
      material('第1章 摘要', 'memory', '2026-12-01T00:00:00.000Z', 'b1', '第一章前情'),
      material('第2章 摘要', 'memory', '2026-12-02T00:00:00.000Z', 'b1', '第二章前情'),
    ], null, [], '', chapters, 'c3')
    expect(brief.recentSummaries?.map(item => item.title)).toEqual(['第1章', '第2章'])
    expect(brief.recentSummaries?.[1]?.summary.body).toBe('第二章前情')
    expect(brief.memories).toEqual([])
  })

  it('honors per-chapter context exclusions', () => {
    const brief = buildPrewriteBrief(
      '第一章',
      'b1',
      [
        material('一', 'memory', '2026-12-05T00:00:00.000Z', 'b1', '城门的钥匙'),
        material('二', 'memory', '2026-12-04T00:00:00.000Z', 'b1', '河堤的信'),
      ],
      null,
      [],
      '',
      [],
      'c1',
      { materialIds: ['一'], canonIds: [] },
    )
    expect(brief.memories.map(item => item.title)).toEqual(['二'])
  })

  it('force-includes an otherwise unselected memory', () => {
    const brief = buildPrewriteBrief(
      '第一章',
      'b1',
      [
        material('新', 'memory', '2026-12-05T00:00:00.000Z', 'b1', '城门的钥匙'),
        material('旧', 'memory', '2026-12-01T00:00:00.000Z', 'b1', '河堤的信'),
      ],
      null,
      [],
      '',
      [],
      'c1',
      { materialIds: [], canonIds: [], includeMaterialIds: ['旧'], includeCanonIds: [] },
    )
    expect(brief.memories[0]?.title).toBe('旧')
  })
})
