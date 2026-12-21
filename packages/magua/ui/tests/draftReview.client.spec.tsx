// @vitest-environment jsdom
/** The actual tool card revalidates history and can only request a review. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import type { Book, Chapter, Draft } from '@magua/novel-core/types'
import { NovelDraftRow, type NovelDraftRowProps } from '../src/client/NovelDraftRow.tsx'
import { zh } from '../src/client/locales.ts'

const target = { bookId: 'book', chapterId: 'chapter', id: 'draft' }
const draft: Draft = { ...target, content: '雪'.repeat(610) + '唯一尾标', baseRevision: 1, status: 'proposed', createdAt: '' }
const chapter: Chapter = {
  bookId: 'book', id: 'chapter', title: '序章', content: '', revision: 1, wordCount: 0, order: 1, createdAt: '', updatedAt: '',
}

function card(record: Draft = draft) {
  const openReview = vi.fn(async () => true)
  const props = {
    phase: 'started',
    block: { kind: 'result', content: [{ type: 'text', text: JSON.stringify({ draft: { ...draft, content: '历史消息' } }) }] },
    t: (key: keyof typeof zh) => zh[key],
    listBooks: async () => [{ id: 'book', title: '长夜' } as Book],
    listDrafts: async () => [record],
    readChapter: async () => chapter,
    openReview,
  } as NovelDraftRowProps
  return { props, openReview }
}

afterEach(cleanup)

it('never writes during load, shows the complete live candidate and opens precisely that record', async () => {
  const gate = Promise.withResolvers<Chapter>()
  const { props, openReview } = card()
  render(<NovelDraftRow {...props} readChapter={() => gate.promise} />)
  expect(screen.queryByRole('button')).toBeNull()
  await act(async () => { gate.resolve(chapter) })
  expect(screen.getByText('长夜 · 序章')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: zh.fullText }))
  expect(screen.getByText(/唯一尾标/u, { selector: 'pre' }).textContent).toBe(draft.content)
  expect(screen.queryByText('历史消息')).toBeNull()
  expect(screen.queryByRole('button', { name: zh.apply })).toBeNull()
  expect(screen.queryByRole('button', { name: zh.discard })).toBeNull()
  await act(async () => { fireEvent.click(screen.getByRole('button', { name: zh.draftReview })) })
  expect(openReview).toHaveBeenCalledExactlyOnceWith(target)
})

it.each(['applied', 'discarded'] as const)('replays %s without reviving the historical proposal', async status => {
  const { props } = card({ ...draft, status })
  render(<NovelDraftRow {...props} />)
  expect(await screen.findByText('长夜 · 序章')).toBeTruthy()
  expect(screen.queryByText(zh.draftReview)).toBeNull()
})

it('stops on missing originals and on a different target, and allows a clean reread', async () => {
  const { props, openReview } = card()
  const read = vi.fn().mockRejectedValueOnce(new Error('private path')).mockResolvedValueOnce({ ...chapter, id: 'other' })
    .mockResolvedValue({ ...chapter, revision: 2 })
  render(<NovelDraftRow {...props} readChapter={read} />)
  for (let attempt = 0; attempt < 2; attempt += 1) {
    expect(await screen.findByText(zh.draftReadFailed)).toBeTruthy()
    expect(screen.queryByRole('button', { name: zh.draftReview })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: zh.retry }))
  }
  expect(await screen.findByText(zh.draftStale)).toBeTruthy()
  expect(openReview).not.toHaveBeenCalled()
})
