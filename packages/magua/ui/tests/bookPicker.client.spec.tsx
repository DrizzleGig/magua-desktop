// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Book, CanonEntry, OriginSnapshot } from '@magua/novel-core/types'
import { BookPicker } from '../src/client/writing/BookPicker.tsx'
import { FanficOriginPanel, ORIGIN_TEXT_RENDER_LIMIT } from '../src/client/writing/FanficOriginPanel.tsx'
import { zh } from '../src/client/locales.ts'

const books: Book[] = [
  { id: 'b1', title: '第一本', author: '', description: '', status: 'writing', wordCount: 10, chapterCount: 1, chapterIds: [], createdAt: '', updatedAt: '' },
  { id: 'b2', title: '第二本', author: '', description: '', status: 'writing', wordCount: 20, chapterCount: 2, chapterIds: [], createdAt: '', updatedAt: '' },
]

const canon: CanonEntry[] = [{
  id: 'e1',
  bookId: 'b1',
  kind: 'entity',
  name: '陈默',
  detail: '主角',
  aliases: [],
  createdAt: '',
}]

const snapshot: OriginSnapshot = {
  version: 1,
  sourceName: '斗罗大陆.txt',
  sourceHash: 'a'.repeat(64),
  capturedAt: '2026-12-16T10:00:00.000Z',
  chars: 7,
  textHash: 'b'.repeat(64),
  text: '原文第一句。\n第二句。',
}

const translate = (key: keyof typeof zh): string => zh[key]

afterEach(() => { cleanup() })

describe('writing left pane pieces', () => {
  it('selects a book from the library list', () => {
    const onSelectBook = vi.fn()
    render(
      <BookPicker
        books={books}
        selectedBookId="b1"
        bookTitle=""
        busy={null}
        t={key => key}
        onBookTitleChange={() => {}}
        onCreateBook={() => {}}
        onSelectBook={onSelectBook}
      />,
    )
    fireEvent.click(screen.getByText('第二本'))
    expect(onSelectBook).toHaveBeenCalledWith(books[1])
  })

  it('renders fan-fiction canon origins with localized kinds', () => {
    render(
      <FanficOriginPanel
        canonEntries={canon}
        t={key => key}
        canonKindLabel={kind => `kind:${kind}`}
      />,
    )
    expect(screen.getByText('kind:entity')).toBeTruthy()
    expect(screen.getByText('陈默')).toBeTruthy()
  })

  it('renders read-only snapshot metadata and the collapsed original text', () => {
    const { container } = render(
      <FanficOriginPanel
        canonEntries={canon}
        originSnapshot={snapshot}
        originSnapshotStatus="ready"
        t={translate}
        canonKindLabel={kind => `kind:${kind}`}
      />,
    )
    expect(screen.getByText(snapshot.sourceName)).toBeTruthy()
    expect(screen.getByText(snapshot.sourceHash)).toBeTruthy()
    expect(screen.getByText(snapshot.capturedAt)).toBeTruthy()
    expect(screen.getByText(String(snapshot.chars))).toBeTruthy()
    expect(screen.getByText(zh['fanfic.sourceReadonly'])).toBeTruthy()
    expect(screen.getByText(zh['fanfic.sourceStatusReady'])).toBeTruthy()
    expect(screen.getByText(zh['fanfic.sourceShowText'])).toBeTruthy()
    expect(screen.queryByText(zh['fanfic.sourceMissing'])).toBeNull()
    expect(screen.queryByText(zh['fanfic.sourceTruncated'])).toBeNull()
    const details = container.querySelector('details')
    expect(details).not.toBeNull()
    expect(details?.open).toBe(false)
    expect(container.querySelector('pre')?.textContent).toBe(snapshot.text)
    expect(container.querySelectorAll('input, textarea, [contenteditable="true"]')).toHaveLength(0)
    expect(screen.getByText('陈默')).toBeTruthy()
  })

  it('shows the uncaptured-source notice instead of inventing original text', () => {
    const { container } = render(
      <FanficOriginPanel
        canonEntries={canon}
        originSnapshot={null}
        originSnapshotStatus="ready"
        t={translate}
        canonKindLabel={kind => kind}
      />,
    )
    expect(screen.getByText(zh['fanfic.sourceMissing'])).toBeTruthy()
    expect(screen.getByText(zh['fanfic.sourceReadonly'])).toBeTruthy()
    expect(container.querySelector('pre')).toBeNull()
    expect(screen.getByText('陈默')).toBeTruthy()
  })

  it('shows loading and read-failure states without dropping the canon list', () => {
    const { container, rerender } = render(
      <FanficOriginPanel
        canonEntries={canon}
        originSnapshot={null}
        originSnapshotStatus="loading"
        t={translate}
        canonKindLabel={kind => kind}
      />,
    )
    expect(screen.getByText(zh['fanfic.sourceStatusLoading'])).toBeTruthy()
    rerender(
      <FanficOriginPanel
        canonEntries={canon}
        originSnapshot={null}
        originSnapshotStatus="error"
        t={translate}
        canonKindLabel={kind => kind}
      />,
    )
    expect(screen.getByText(zh['fanfic.sourceStatusError'])).toBeTruthy()
    expect(screen.getByText(zh['fanfic.sourceError'])).toBeTruthy()
    expect(container.querySelector('pre')).toBeNull()
    expect(screen.getByText('陈默')).toBeTruthy()
  })

  it('caps rendered source text at the documented code-point limit without splitting surrogate pairs', () => {
    const emoji = '😀'.repeat(ORIGIN_TEXT_RENDER_LIMIT + 5)
    const longSnapshot: OriginSnapshot = { ...snapshot, text: emoji, chars: ORIGIN_TEXT_RENDER_LIMIT + 5 }
    const { container } = render(
      <FanficOriginPanel
        canonEntries={canon}
        originSnapshot={longSnapshot}
        originSnapshotStatus="ready"
        t={translate}
        canonKindLabel={kind => kind}
      />,
    )
    const rendered = container.querySelector('pre')?.textContent ?? ''
    expect(rendered).toBe('😀'.repeat(ORIGIN_TEXT_RENDER_LIMIT))
    expect(Array.from(rendered)).toHaveLength(ORIGIN_TEXT_RENDER_LIMIT)
    expect(screen.getByText(zh['fanfic.sourceTruncated'])).toBeTruthy()
    expect(screen.getByText(String(ORIGIN_TEXT_RENDER_LIMIT + 5))).toBeTruthy()
  })
})
