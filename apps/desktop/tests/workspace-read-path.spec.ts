import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import { pathInsideRoot } from '../src/workspace-read-path.ts'

describe('cross-workspace read path containment', () => {
  it('accepts a descendant and rejects the root itself', () => {
    const root = join('D:', 'ws', 'library')
    expect(pathInsideRoot(root, join(root, 'book', 'chapter.md'), 'win32')).toBe(true)
    expect(pathInsideRoot(root, root, 'win32')).toBe(false)
  })

  it('rejects a sibling, an escape, and an unrelated drive', () => {
    const root = join('D:', 'ws', 'library')
    expect(pathInsideRoot(root, join('D:', 'ws', 'library2', 'a.txt'), 'win32')).toBe(false)
    expect(pathInsideRoot(root, join(root, '..', 'other', 'a.txt'), 'win32')).toBe(false)
    expect(pathInsideRoot(root, join('C:', 'ws', 'library', 'a.txt'), 'win32')).toBe(false)
  })
})
