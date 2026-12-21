import { describe, expect, it } from 'vitest'
import type { CreativeProjectInput } from '@magua/api-novel/types'
import { beginPassage, ownsPassage, parseTakes, withTake } from '../src/client/desk/passage.ts'
import { sameProject } from '../src/client/desk/projectComparison.ts'
import { authorWords } from '../src/client/desk/words.ts'

const chapter = { id: 'ch', bookId: 'a', createdAt: 'start', updatedAt: 'after', order: 1, wordCount: 7,
  revision: 2, title: '渡口', content: '等我。等我。风停了。' }
const trial = beginPassage(chapter, 3, 6, false, authorWords('zh-CN'))

describe('chapter-bound author trials', () => {
  it('changes only the intended occurrence, preserving the original and suffix', () => {
    const take = { ...trial, pick: 1 as const, drafts: ['等我。', '别等。'] as [string, string] }
    expect(withTake(take)).toBe('等我。别等。风停了。')
    expect(withTake({ ...take, insert: true })).toBe('等我。等我。\n\n别等。风停了。')
    expect(withTake(trial)).toBe(chapter.content)
  })
  it('refuses a new revision, foreign identity, changed prose or a closed choice', () => {
    expect(ownsPassage(trial, chapter)).toBe(true)
    for (const change of [{ revision: 3 }, { createdAt: 'next' }, { content: '变了。等我。风停了。' },
      { bookId: 'b' }, { id: 'next' }]) expect(ownsPassage(trial, { ...chapter, ...change })).toBe(false)
    expect(ownsPassage({ ...trial, status: 'kept' }, chapter)).toBe(false)
  })
  it('only accepts two distinct nonempty model replies', () => {
    for (const bad of ['[]', 'plain', '["a"," a "]', '["a",""]', '[1,2]']) expect(parseTakes(bad)).toBeNull()
    expect(parseTakes('["a","b"]')).toEqual(['a', 'b'])
  })
  it('allows reordered project keys but refuses changed files or access settings', () => {
    const p: CreativeProjectInput = { manifest: { schemaVersion: 1, kind: 'skill', name: 'draft',
      description: 'Trial', version: '1.0.0', files: ['one', 'two'], samples: [],
      permissions: { execution: 'disabled', network: 'disabled' } }, files: { one: '1', two: '2' }, samples: {} }
    expect(sameProject(p, { ...p, files: { two: '2', one: '1' } })).toBe(true)
    expect(sameProject(p, { ...p, files: { two: '2', one: '1 ' } })).toBe(false)
    expect(sameProject(p, { ...p, manifest: { ...p.manifest, permissions: { ...p.manifest.permissions, network: 'enabled' } } })).toBe(false)
  })
})
