import { describe, expect, it } from 'vitest'
import { buildCreativeFileTree } from '../src/client/creativeFileTree.ts'

describe('creative project file tree', () => {
  it('nests slash paths and sorts names', () => {
    const tree = buildCreativeFileTree(['prompt.md', 'SKILL.md', 'samples/input.md', 'notes/extra.md', 'samples/z.md'])
    expect(tree.map(entry => entry.name).sort()).toEqual(['SKILL.md', 'notes', 'prompt.md', 'samples'])
    const samples = tree.find(entry => entry.name === 'samples')
    expect(samples?.path).toBe('samples')
    expect(samples?.children.map(entry => entry.name)).toEqual(['input.md', 'z.md'])
    expect(samples?.children[1]?.path).toBe('samples/z.md')
    const notes = tree.find(entry => entry.name === 'notes')
    expect(notes?.children.map(entry => entry.path)).toEqual(['notes/extra.md'])
  })

  it('ignores empty segments and collapses a file/folder name collision into a folder', () => {
    const tree = buildCreativeFileTree(['', 'a//b.md', 'a'])
    expect(tree.map(entry => entry.name)).toEqual(['a'])
    expect(tree[0]?.children.map(entry => entry.name)).toEqual(['b.md'])
  })

  it('returns an empty tree for no paths', () => {
    expect(buildCreativeFileTree([])).toEqual([])
  })
})
