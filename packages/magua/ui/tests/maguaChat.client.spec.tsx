// @vitest-environment jsdom
/** The Magua chat dock uses named registry icons for its drawer close and delete controls. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Material } from '@magua/novel-core/types'
import { MaguaChatDock, MaguaHeroMark, type ChatDockProps, type HeroMarkProps } from '../src/client/MaguaChat.tsx'
import { writeOnboardingState } from '../src/client/onboarding/state.ts'
import { zh } from '../src/client/locales.ts'

type ChatSeat = Pick<
  ChatDockProps,
  | 't' | 'useProjection' | 'inputActions' | 'loadContext' | 'openWorkbench' | 'openLibrary' | 'openMaterials'
  | 'listMaterials' | 'pendingDrafts' | 'createMaterial' | 'deleteMaterial' | 'session'
>

const material: Material = {
  id: 'm1',
  title: '灵感',
  body: '一段笔记',
  bookId: null,
  kind: 'note',
  createdAt: '2026-12-14T00:00:00.000Z',
  updatedAt: '2026-12-14T00:00:00.000Z',
}

function chatProps(overrides: Partial<ChatSeat> = {}): ChatDockProps {
  const seat: ChatSeat = {
    t: ((key: keyof typeof zh): string => zh[key]) as ChatDockProps['t'],
    useProjection: () => 'long-form',
    inputActions: { setDraft: () => {} } as never,
    loadContext: async () => null,
    openWorkbench: () => {},
    openLibrary: () => {},
    openMaterials: () => {},
    listMaterials: async () => [material],
    pendingDrafts: async () => 0,
    createMaterial: async () => material,
    deleteMaterial: async () => true,
    session: { blank: true } as never,
    ...overrides,
  }
  return seat as ChatDockProps
}

afterEach(() => { cleanup(); localStorage.clear() })

describe('MaguaChatDock icon controls', () => {
  it('opens the materials drawer with labeled close and delete icon buttons', async () => {
    const deleteMaterial = vi.fn(async () => true)
    render(<MaguaChatDock {...chatProps({ deleteMaterial })} />)
    fireEvent.click(screen.getByRole('button', { name: '资料' }))

    const close = screen.getByRole('button', { name: '关闭创作资料' })
    expect(close.getAttribute('title')).toBe('关闭创作资料')
    expect(close.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('x')
    expect(close.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(close.textContent).toBe('')

    const remove = await screen.findByRole('button', { name: '删除这条资料' })
    expect(remove.getAttribute('title')).toBe('删除这条资料')
    expect(remove.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('x')
    expect(remove.textContent).toBe('')
    fireEvent.click(remove)
    await waitFor(() => { expect(deleteMaterial).toHaveBeenCalledWith('m1') })

    fireEvent.click(close)
    expect(screen.queryByRole('button', { name: '关闭创作资料' })).toBeNull()
  })

  it('keeps the close button accessible while the drawer is open before materials load', () => {
    render(<MaguaChatDock {...chatProps({ listMaterials: () => new Promise<Material[]>(() => {}) })} />)
    fireEvent.click(screen.getByRole('button', { name: '资料' }))
    expect(screen.getByRole('button', { name: '关闭创作资料' })).toBeTruthy()
  })

  it('keeps the novel dock to context and workbench actions without a product badge or global navigation', async () => {
    render(<MaguaChatDock {...chatProps({ loadContext: async () => ({ book: '长夜', chapter: '第一章' }) })} />)
    expect(await screen.findByRole('button', { name: /《长夜》/ })).toBeTruthy()
    expect(screen.queryByText('Magua')).toBeNull()
    expect(screen.queryByText('长篇小说')).toBeNull()
    expect(screen.queryByRole('button', { name: '书库' })).toBeNull()
    expect(screen.queryByRole('button', { name: '设置' })).toBeNull()
  })

  it('routes the missing-context action to the library instead of the empty workbench', async () => {
    const openLibrary = vi.fn()
    render(<MaguaChatDock {...chatProps({ openLibrary, loadContext: async () => null })} />)
    fireEvent.click(await screen.findByRole('button', { name: zh['chat.noBook'] }))
    expect(openLibrary).toHaveBeenCalledTimes(1)
  })

  it('does not render the novel workbench dock in another mode', () => {
    const { container } = render(<MaguaChatDock {...chatProps({ useProjection: () => 'creative' })} />)
    expect(container.textContent).toBe('')
  })

  it('retires hero context and suggested actions after the first message while keeping materials and review', async () => {
    render(<MaguaChatDock {...chatProps({
      session: { blank: false } as never,
      pendingDrafts: async () => 2,
      loadContext: async () => ({ book: '长夜', chapter: '第一章' }),
    })} />)
    expect(screen.queryByRole('button', { name: /《长夜》/ })).toBeNull()
    for (const label of ['续写本章', '推演剧情', '查找伏笔', '检查人设']) {
      expect(screen.queryByRole('button', { name: label })).toBeNull()
    }
    expect(screen.getByRole('button', { name: '资料' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: /候选稿\s+2/ })).toBeTruthy()
  })

  it('offers the four novel starting intents and seeds the composer with their prompts', () => {
    const setDraft = vi.fn()
    render(<MaguaChatDock {...chatProps({ inputActions: { setDraft } as never })} />)
    for (const [label, prompt] of [
      ['续写本章', 'chat.continuePrompt'],
      ['推演剧情', 'chat.simulatePrompt'],
      ['查找伏笔', 'chat.foreshadowPrompt'],
      ['检查人设', 'chat.personaPrompt'],
    ] as const) {
      fireEvent.click(screen.getByRole('button', { name: label }))
      expect(setDraft).toHaveBeenLastCalledWith(zh[prompt])
    }
    expect(setDraft).toHaveBeenCalledTimes(4)
  })

  it('adds the current book and chapter reference to an intent draft when the dock has context', async () => {
    const setDraft = vi.fn()
    render(<MaguaChatDock {...chatProps({
      loadContext: async () => ({ book: '长夜', chapter: '第一章' }),
      inputActions: { setDraft } as never,
    })} />)
    await screen.findByRole('button', { name: /《长夜》/ })
    fireEvent.click(screen.getByRole('button', { name: '推演剧情' }))
    expect(setDraft).toHaveBeenLastCalledWith(
      `${zh['chat.simulatePrompt']}\n\n${zh['chat.intentContext']}《长夜》 · 第一章`,
    )
  })
})

describe('Magua hero artwork', () => {
  it('uses the active mode artwork and falls back to the novel illustration without history', () => {
    const mark = { size: 34 } as HeroMarkProps
    const first = render(<MaguaHeroMark {...mark} />)
    expect(first.container.querySelector('[data-magua-hero-art]')?.getAttribute('data-mode')).toBe('novel')
    cleanup()
    writeOnboardingState(localStorage, {
      version: 1, hasApiKey: true, hasCompletedOnboarding: true, activeMode: 'fanfic',
    })
    const second = render(<MaguaHeroMark {...mark} />)
    expect(second.container.querySelector('[data-magua-hero-art]')?.getAttribute('data-mode')).toBe('fanfic')
  })
})
