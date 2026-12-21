// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { WritingWorkspace } from '../src/client/writing/WritingWorkspace.tsx'
import { NovelWorkspace } from '../src/client/modes/novel/NovelWorkspace.tsx'
import { FanficWorkspace } from '../src/client/modes/fanfic/FanficWorkspace.tsx'

afterEach(() => { cleanup() })

describe('writing workspace frame', () => {
  it('marks the left pane with the fan-fiction mode', () => {
    const { container } = render(
      <WritingWorkspace mode="fanfic" left={<span>左栏</span>}>
        <section>中栏</section>
      </WritingWorkspace>,
    )
    expect(container.querySelector('aside')?.getAttribute('data-mode')).toBe('fanfic')
    expect(screen.getByText('左栏')).toBeTruthy()
    expect(screen.getByText('中栏')).toBeTruthy()
  })

  it('selects the mode through the workspace wrappers', () => {
    const { container: novel } = render(
      <NovelWorkspace left={<span>N</span>}><section>E</section></NovelWorkspace>,
    )
    expect(novel.querySelector('aside')?.getAttribute('data-mode')).toBe('novel')
    cleanup()
    const { container: fanfic } = render(
      <FanficWorkspace left={<span>F</span>}><section>E</section></FanficWorkspace>,
    )
    expect(fanfic.querySelector('aside')?.getAttribute('data-mode')).toBe('fanfic')
  })
})
