// @vitest-environment jsdom
/** The session header badge shows the workbench book/chapter and opens it. */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { SessionBadge } from '../src/client/MaguaSessionBadge.tsx'

afterEach(cleanup)

describe('SessionBadge', () => {
  it('shows the book and chapter and opens the workbench', () => {
    const onOpen = vi.fn()
    render(<SessionBadge book="长夜" chapter="第一章" onOpen={onOpen} />)
    expect(screen.getByText('长夜')).toBeTruthy()
    expect(screen.getByText('· 第一章')).toBeTruthy()
    fireEvent.click(screen.getByRole('button'))
    expect(onOpen).toHaveBeenCalledTimes(1)
  })

  it('shows only the book before a chapter is selected', () => {
    render(<SessionBadge book="长夜" onOpen={() => {}} />)
    expect(screen.getByText('长夜')).toBeTruthy()
    expect(screen.queryByText(/·/)).toBeNull()
  })
})
