/** Canon coverage against the open chapter. */
import { describe, expect, it } from 'vitest'
import type { CanonEntry } from '@magua/novel-core/types'
import { canonCoverage } from '../src/client/canonCoverage.ts'

function entry(id: string, name: string): CanonEntry {
  return { id, bookId: 'b1', kind: 'entity', name, detail: '', createdAt: '2026-12-04T00:00:00.000Z' }
}

describe('canonCoverage', () => {
  it('reports entries mentioned in the prose and ignores the rest', () => {
    const covered = canonCoverage([entry('a', '陈默'), entry('b', '七封信')], '陈默走进河堤，数了数包里的信。')
    expect([...covered]).toEqual(['a'])
  })

  it('ignores empty names and empty prose', () => {
    expect(canonCoverage([entry('a', '')], '陈默')).toEqual(new Set())
    expect(canonCoverage([entry('a', '陈默')], '')).toEqual(new Set())
  })

  it('matches the base name of a parenthetical annotation', () => {
    const covered = canonCoverage([entry('a', '陈默（主角）')], '陈默走进河堤。')
    expect([...covered]).toEqual(['a'])
    expect(canonCoverage([entry('a', '陈默（主角）')], '陈默（主角）走进河堤。')).toEqual(new Set(['a']))
    expect(canonCoverage([entry('a', '陈默（主角）')], '另一个人走进河堤。')).toEqual(new Set())
  })

  it('matches aliases', () => {
    const withAlias = { ...entry('a', '陈默'), aliases: ['送信人'] }
    expect(canonCoverage([withAlias], '那个送信人走进河堤。')).toEqual(new Set(['a']))
    expect(canonCoverage([withAlias], '另一个人走进河堤。')).toEqual(new Set())
  })
})
