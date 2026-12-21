import { describe, expect, it } from 'vitest'
import { chapterPreview, summarizeNovelTool } from '../src/client/novel-tool-cards.ts'

function text(value: unknown) {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

describe('summarizeNovelTool', () => {
  it('reads the book list payload', () => {
    const data = summarizeNovelTool('novel_book_list', text({
      books: [{ id: 'b1', title: '长夜', chapterCount: 2, wordCount: 1200 }],
    }))
    expect(data).toEqual({
      kind: 'books',
      books: [{ id: 'b1', title: '长夜', chapterCount: 2, wordCount: 1200 }],
    })
  })

  it('reads the chapter list payload', () => {
    const data = summarizeNovelTool('novel_chapter_list', text({
      chapters: [{ id: 'c1', title: '第一章', revision: 3, wordCount: 196 }],
    }))
    expect(data?.kind).toBe('chapters')
    expect(data?.kind === 'chapters' ? data.chapters[0]?.revision : null).toBe(3)
  })

  it('reads one chapter and requires its prose', () => {
    const chapter = { id: 'c1', title: '第一章', revision: 4, wordCount: 196, content: '正文。' }
    expect(summarizeNovelTool('novel_chapter_read', text({ chapter }))?.kind).toBe('chapter')
    expect(summarizeNovelTool('novel_chapter_read', text({
      chapter: { id: 'c1', title: '第一章', revision: 4, wordCount: 196 },
    }))).toBeNull()
  })

  it('reads the revision history payload', () => {
    const revisions = [{
      revision: 5, contentHash: 'abc', at: '2026-12-03T12:00:00.000Z', source: 'author',
    }]
    const data = summarizeNovelTool('novel_revision_list', text({ revisions }))
    expect(data?.kind).toBe('revisions')
    expect(data?.kind === 'revisions' ? data.revisions[0]?.source : null).toBe('author')
  })

  it('reads the legacy import result', () => {
    expect(summarizeNovelTool('novel_import_legacy', text({ books: 4, chapters: 6, skipped: 0 })))
      .toEqual({ kind: 'import', result: { books: 4, chapters: 6, skipped: 0 } })
  })

  it('returns null for non-JSON, unknown tools, and malformed payloads', () => {
    expect(summarizeNovelTool('novel_book_list', [{ type: 'text', text: 'not json' }])).toBeNull()
    expect(summarizeNovelTool('novel_book_list', [{ type: 'image', text: '{}' }])).toBeNull()
    expect(summarizeNovelTool('other_tool', text({ books: [] }))).toBeNull()
    expect(summarizeNovelTool('novel_book_list', text({ books: [{ id: 1 }] }))).toBeNull()
    expect(summarizeNovelTool('novel_chapter_list', text({ chapters: 'none' }))).toBeNull()
  })
})

describe('chapterPreview', () => {
  it('collapses whitespace and keeps short prose intact', () => {
    expect(chapterPreview('第一段。\n\n第二段。')).toBe('第一段。 第二段。')
  })

  it('cuts prose at the limit and marks the cut', () => {
    expect(chapterPreview('天地玄黄宇宙洪荒', 4)).toBe('天地玄黄…')
  })

  it('counts characters rather than UTF-16 units', () => {
    expect(chapterPreview('𠀀𠀁𠀂𠀃𠀄', 3)).toBe('𠀀𠀁𠀂…')
  })
})
