import { describe, expect, it } from 'vitest'
import type { CanonEntry, Material } from '@magua/novel-core/types'
import type { CanonIssue } from '@magua/api-novel/types'
import { isCharacterEntry, isTimelineAnchor, oocWarnings, synopsisMatches } from '../src/client/fanficPanel.ts'

function entry(id: string, kind: CanonEntry['kind'], name: string, detail: string, aliases?: string[]): CanonEntry {
  return { id, bookId: 'b1', kind, name, detail, createdAt: '2026-12-10T00:00:00.000Z', ...(aliases === undefined ? {} : { aliases }) }
}

const canon = [
  entry('c1', 'entity', '唐三', '唐门外门弟子，暗器天才。', ['小三']),
  entry('c2', 'entity', '小舞', '十万年柔骨兔化形。'),
  entry('c3', 'timeline', '史莱克入学', '与七宝琉璃宗第一次接触。'),
  entry('c4', 'fact', '武魂殿立场', '公开敌视昊天宗。'),
]

const materials: Material[] = [
  { id: 'm1', kind: 'memory', bookId: 'b1', title: '七宝琉璃', body: '宁荣荣的家族与宝塔宗结盟。', createdAt: '2026-12-10T00:00:00.000Z', updatedAt: '2026-12-10T00:00:00.000Z' },
] as Material[]

function issue(message: string, entryId: string | undefined, entryName: string | undefined, evidence: string): CanonIssue {
  return { kind: 'state-conflict', severity: 'warning', evidence, message, ...(entryId === undefined ? {} : { entryId }), ...(entryName === undefined ? {} : { entryName }) }
}

describe('fan-fiction panel helpers', () => {
  it('finds canon and material synopsis hits by name, alias, and body', () => {
    expect(synopsisMatches('唐三', canon, materials).map(hit => hit.id)).toEqual(['canon:c1'])
    expect(synopsisMatches('小三', canon, materials).map(hit => hit.id)).toEqual(['canon:c1'])
    expect(synopsisMatches('结盟', canon, materials).map(hit => hit.id)).toEqual(['material:m1'])
    expect(synopsisMatches('史莱克', canon, materials).map(hit => hit.id)).toEqual(['canon:c3'])
  })

  it('returns nothing for a blank query and honors the limit', () => {
    expect(synopsisMatches('   ', canon, materials)).toEqual([])
    expect(synopsisMatches('三', canon, materials, 1)).toHaveLength(1)
  })

  it('groups warnings by entry id, name, or alias evidence', () => {
    const issues = [
      issue('唐三走形', 'c1', '唐三', '唐三不肯用暗器。'),
      issue('小舞走形', undefined, '小舞', '小舞独自离开。'),
      issue('别名命中', undefined, undefined, '小三出现在武魂殿。'),
      issue('戴沐白命中', undefined, '戴沐白', '戴沐白加入。'),
      issue('时间线绑定', 'c3', '史莱克入学', '小舞在史莱克入学时缺席。'),
    ]
    const grouped = oocWarnings(issues, canon.filter(isCharacterEntry))
    expect(grouped.map(group => group.entry.id)).toEqual(['c1', 'c2'])
    expect(grouped[0]?.warnings.map(item => item.message)).toEqual(['唐三走形', '别名命中'])
    expect(grouped[1]?.warnings.map(item => item.message)).toEqual(['小舞走形'])
  })

  it('keeps OOC evidence, chapter context, and character constraints in the grouped warnings', () => {
    const withConstraints: CanonEntry = {
      ...entry('c1', 'entity', '唐三', '唐门外门弟子，暗器天才。', ['小三']),
      constraints: '不会主动杀人',
    }
    const issue: CanonIssue = {
      kind: 'state-conflict',
      severity: 'warning',
      entryId: 'c1',
      entryName: '唐三',
      message: 'canon「唐三」写「暗器」持有状态，本章写相反状态',
      evidence: '唐三把暗器全部丢掉。',
      chapterId: 'ch1',
      chapterTitle: '第一章',
      chapterOrder: 1,
    }
    const grouped = oocWarnings([issue], [withConstraints])
    expect(grouped[0]?.entry.constraints).toBe('不会主动杀人')
    expect(grouped[0]?.warnings[0]).toMatchObject({
      evidence: '唐三把暗器全部丢掉。',
      chapterTitle: '第一章',
    })
  })

  it('classifies character cards and timeline anchors', () => {
    expect(canon.filter(isCharacterEntry).map(item => item.name)).toEqual(['唐三', '小舞'])
    expect(canon.filter(isTimelineAnchor).map(item => item.name)).toEqual(['史莱克入学'])
  })
})
