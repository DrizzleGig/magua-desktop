// @vitest-environment jsdom
/** Magua's sidebar renders registry icons and gives every icon-only control a localized name. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MaguaSidebar, type MaguaSidebarProps } from '../src/client/MaguaSidebar.tsx'
import { zh } from '../src/client/locales.ts'
import { ONBOARDING_STORAGE_KEY } from '../src/client/onboarding/state.ts'

type SidebarSeat = Pick<
  MaguaSidebarProps,
  't' | 'collapsed' | 'width' | 'renderSlot' | 'usePanelInfo' | 'toggleSidebar' | 'openPanel' | 'openSettings' | 'switchMode'
  | 'startSession' | 'useSessions' | 'openSession'
>

function sidebarProps(overrides: Partial<SidebarSeat> = {}): MaguaSidebarProps {
  const seat: SidebarSeat = {
    t: ((key: keyof typeof zh): string => zh[key]) as MaguaSidebarProps['t'],
    collapsed: false,
    width: 246,
    renderSlot: () => null,
    usePanelInfo: selector => selector({ activePanelId: null }),
    useSessions: (selector => selector({ ids: [], byId: {}, phase: 'ready', projectionsBySession: {} } as never)) as MaguaSidebarProps['useSessions'],
    toggleSidebar: () => {},
    openPanel: () => {},
    openSettings: () => {},
    switchMode: () => {},
    startSession: () => {},
    openSession: () => {},
    ...overrides,
  }
  return seat as never
}

function setMode(mode: 'novel' | 'roleplay'): void {
  localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify({
    version: 1,
    hasApiKey: true,
    hasCompletedOnboarding: true,
    activeMode: mode,
  }))
}

beforeEach(() => {
  localStorage.clear()
  setMode('novel')
})
afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.restoreAllMocks()
  delete (window as { dshDesktopWorkspace?: unknown }).dshDesktopWorkspace
})

describe('MaguaSidebar icons', () => {
  it('shows a visible isolation warning when Desktop reports the legacy shared path', async () => {
    const enableIsolation = vi.fn(async () => true)
    Object.defineProperty(window, 'dshDesktopWorkspace', {
      configurable: true,
      value: { switchMode: async () => true, isolationStatus: async () => ({ isolated: false }), enableIsolation },
    })
    vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<MaguaSidebar {...sidebarProps()} />)
    const note = await screen.findByRole('note')
    expect(note.textContent).toContain(zh['isolation.disabled'])
    expect(note.textContent).toContain(zh['isolation.setupHint'])
    fireEvent.click(screen.getByRole('button', { name: zh['isolation.enable'] }))
    await waitFor(() => { expect(enableIsolation).toHaveBeenCalledTimes(1) })
    expect(await screen.findByText(zh['isolation.setupDone'])).toBeTruthy()
  })

  it('labels the fold button in both states and draws it with the side icon', () => {
    const toggleSidebar = vi.fn()
    const { rerender } = render(<MaguaSidebar {...sidebarProps({ toggleSidebar })} />)
    const collapse = screen.getByRole('button', { name: '收起侧栏' })
    expect(collapse.getAttribute('aria-expanded')).toBe('true')
    expect(collapse.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('side')
    expect(collapse.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
    expect(collapse.textContent).toBe('')
    fireEvent.click(collapse)
    expect(toggleSidebar).toHaveBeenCalledTimes(1)

    rerender(<MaguaSidebar {...sidebarProps({ collapsed: true })} />)
    const expand = screen.getByRole('button', { name: '展开侧栏' })
    expect(expand.getAttribute('aria-expanded')).toBe('false')
    expect(expand.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('side')
  })

  it('renders named SVG icons for new, mode, global, switch, and submit entries', () => {
    render(<MaguaSidebar {...sidebarProps()} />)
    const nav = screen.getByRole('navigation', { name: 'Magua 作品' })
    const expected: ReadonlyArray<readonly [string, string]> = [
      ['新建创作', 'plus'],
      ['创作对话', 'chat'],
      ['书库', 'lib'],
      ['写作台', 'edit'],
      ['资料', 'files'],
      ['角色', 'person'],
      ['任务中心', 'task'],
      ['设置', 'settings'],
      ['插件市场', 'tile'],
    ]
    for (const [label, icon] of expected) {
      const button = within(nav).getByRole('button', { name: label })
      expect(button.querySelector('svg')?.getAttribute('data-magua-icon'), label).toBe(icon)
      expect(button.querySelector('svg')?.getAttribute('aria-hidden'), label).toBe('true')
    }
    const switchMode = screen.getByRole('button', { name: /切换模式/u })
    expect(switchMode.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('mode')
    const submit = screen.getByRole('link', { name: '提交插件' })
    expect(submit.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('arrow')
    expect(submit.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })

  it('uses the people icon for the role-play group chat instead of a character glyph', () => {
    setMode('roleplay')
    render(<MaguaSidebar {...sidebarProps()} />)
    const groups = screen.getByRole('button', { name: '群聊' })
    expect(groups.querySelector('svg')?.getAttribute('data-magua-icon')).toBe('people')
    expect(groups.textContent).toBe('群聊')
  })

  it('lists recent non-blank sessions from live state and opens the chosen one', () => {
    const openSession = vi.fn()
    const useSessions = ((selector: (value: never) => unknown) => selector({
      ids: ['blank', 'older', 'newer', 'child'],
      byId: {
        blank: { id: 'blank', displayTitle: '空白', blank: true, updatedAt: 99 },
        older: { id: 'older', displayTitle: '旧对话', blank: false, updatedAt: 1 },
        newer: { id: 'newer', displayTitle: '新对话', blank: false, updatedAt: 3 },
        child: { id: 'child', displayTitle: '子对话', blank: false, updatedAt: 4, parentId: 'older' },
      },
      phase: 'ready',
      projectionsBySession: {},
    } as never)) as MaguaSidebarProps['useSessions']
    render(<MaguaSidebar {...sidebarProps({ openSession, useSessions })} />)

    const recent = screen.getByRole('region', { name: '最近对话' })
    const buttons = within(recent).getAllByRole('button')
    expect(buttons.map(button => button.getAttribute('title'))).toEqual(['新对话', '旧对话'])
    fireEvent.click(buttons[0]!)
    expect(openSession).toHaveBeenCalledWith('newer')
  })

  it('opens settings through openSettings instead of replacing the main panel', () => {
    const openSettings = vi.fn()
    const openPanel = vi.fn()
    render(<MaguaSidebar {...sidebarProps({ openSettings, openPanel })} />)
    const settings = screen.getByRole('button', { name: '设置' })
    expect(settings.getAttribute('aria-haspopup')).toBe('dialog')
    fireEvent.click(settings)
    expect(openSettings).toHaveBeenCalledTimes(1)
    expect(openPanel).not.toHaveBeenCalled()
  })
})
