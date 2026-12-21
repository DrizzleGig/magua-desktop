/** Markdown export for loaded prose-search hits. */
import { describe, expect, it } from 'vitest'
import type { BookSearchHit } from '@magua/api-novel/types'
import { searchExportMarkdown } from '../src/client/searchExport.ts'

const labels = {
  title: '正文搜索命中',
  query: '搜索词',
  total: '命中总数',
  loaded: '已导出',
  truncated: '还有更多匹配，可继续加载',
  hitUnit: '处',
}

function hit(chapterTitle: string, offset: number, snippet: string): BookSearchHit {
  return { chapterId: 'c1', chapterTitle, order: 1, offset, snippet }
}

describe('searchExportMarkdown', () => {
  it('renders metadata and hits grouped by chapter', () => {
    const markdown = searchExportMarkdown({
      bookTitle: '长夜',
      query: '唐三',
      total: 5,
      truncated: true,
      groups: [
        { chapterTitle: '第一章', hits: [hit('第一章', 0, '唐三甲'), hit('第一章', 2, '唐三乙')] },
        { chapterTitle: '第二章', hits: [hit('第二章', 0, '小舞')] },
      ],
      labels,
    })
    expect(markdown).toBe([
      '# 长夜 · 正文搜索命中',
      '',
      '- 搜索词: 唐三',
      '- 命中总数: 5 处',
      '- 已导出: 3 处',
      '- 还有更多匹配，可继续加载',
      '',
      '## 第一章',
      '- 唐三甲',
      '- 唐三乙',
      '',
      '## 第二章',
      '- 小舞',
      '',
    ].join('\n'))
  })

  it('collapses whitespace inside snippets and the book title', () => {
    const markdown = searchExportMarkdown({
      bookTitle: '长夜\n外传',
      query: '唐三',
      total: 1,
      truncated: false,
      groups: [{ chapterTitle: '第一章', hits: [hit('第一章', 0, '唐三\n\n走进  河堤')] }],
      labels,
    })
    expect(markdown).toContain('# 长夜 外传 · 正文搜索命中')
    expect(markdown).toContain('- 唐三 走进 河堤')
    expect(markdown).not.toContain('还有更多匹配')
  })

  it('exports an empty loaded set without chapter sections', () => {
    const markdown = searchExportMarkdown({
      bookTitle: '长夜',
      query: '无人',
      total: 0,
      truncated: false,
      groups: [],
      labels,
    })
    expect(markdown).toContain('- 命中总数: 0 处')
    expect(markdown).toContain('- 已导出: 0 处')
    expect(markdown).not.toContain('## ')
    expect(markdown.endsWith('\n')).toBe(true)
  })
})
