// @vitest-environment jsdom
/** Novel tool cards summarize payloads instead of exposing raw tool JSON. */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { NovelToolCard } from '../src/client/NovelToolRow.tsx'
import { zh } from '../src/client/locales.ts'

const t = (key: keyof typeof zh) => zh[key]

function blocks(value: unknown) {
  return [{ type: 'text', text: JSON.stringify(value) }]
}

afterEach(cleanup)

describe('NovelToolCard', () => {
  it('renders a book list as titles and counts', () => {
    const { container } = render(<NovelToolCard
      toolName="novel_book_list"
      phase="result"
      content={blocks({ books: [{ id: 'b1', title: '长夜', chapterCount: 2, wordCount: 1200 }] })}
      t={t}
    />)
    expect(screen.getByText('作品列表')).toBeTruthy()
    expect(screen.getByText('长夜')).toBeTruthy()
    expect(container.textContent).toContain('2 章')
    expect(container.textContent).not.toContain('"books"')
  })

  it('renders a read chapter with a short preview', () => {
    render(<NovelToolCard
      toolName="novel_chapter_read"
      phase="result"
      content={blocks({
        chapter: {
          id: 'c1', title: '第一章', revision: 4, wordCount: 196,
          content: '林晚坐在城南旧茶馆里，等一封信。',
        },
      })}
      t={t}
    />)
    expect(screen.getByText('已阅读本章')).toBeTruthy()
    expect(screen.getByText('r4')).toBeTruthy()
    expect(screen.getByText('林晚坐在城南旧茶馆里，等一封信。')).toBeTruthy()
  })

  it('falls back to a neutral note for errors, unknown payloads, and preparing calls', () => {
    const { rerender } = render(<NovelToolCard
      toolName="novel_book_list"
      phase="result"
      isError
      content={blocks({ books: [] })}
      t={t}
    />)
    expect(screen.getByText('这一步没有可显示的内容。')).toBeTruthy()
    rerender(<NovelToolCard toolName="novel_book_list" phase="result" content={blocks({ nope: 1 })} t={t} />)
    expect(screen.getByText('这一步没有可显示的内容。')).toBeTruthy()
    rerender(<NovelToolCard toolName="novel_revision_list" phase="start" t={t} />)
    expect(screen.getByText('修改历史')).toBeTruthy()
  })
})
