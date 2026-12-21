// @vitest-environment jsdom
/** The mode hub offers the four workspaces and reports the chosen one. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OnboardingLaunch, type OnboardingLaunchProps } from '../src/client/onboarding/OnboardingLaunch.tsx'
import { zh } from '../src/client/locales.ts'

const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingLaunchProps['t']

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (window as { dshDesktopWorkspace?: unknown }).dshDesktopWorkspace
})

describe('OnboardingLaunch', () => {
  it('renders the four workspaces with their positioning', () => {
    render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    expect(screen.getByText('长篇小说')).toBeTruthy()
    expect(screen.getByText('同人小说')).toBeTruthy()
    expect(screen.getByText('角色对话')).toBeTruthy()
    expect(screen.getByText('创造模式')).toBeTruthy()
  expect(screen.getByText('沿着前文续写，追踪人物和伏笔。')).toBeTruthy()
  expect(screen.getByText('对照原作推演分支，把握角色边界。')).toBeTruthy()
  expect(screen.getByText('与角色相遇，延续彼此的故事。')).toBeTruthy()
  expect(screen.getByText('制作插件与 Skill，在沙箱中验证。')).toBeTruthy()
  expect(screen.queryByText(/大纲 · 连载 · 长线记忆/u)).toBeNull()
    expect(screen.queryByText(/第 3 步|共 3 步/u)).toBeNull()
  })

  it('keeps one data-mode cover per mode in the design grid order', () => {
    const { container } = render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    expect([...container.querySelectorAll('button[data-mode]')].map(card => card.getAttribute('data-mode')))
      .toEqual(['novel', 'fanfic', 'roleplay', 'creative'])
    for (const card of container.querySelectorAll('button[data-mode]')) {
      expect(card.firstElementChild?.getAttribute('aria-hidden')).toBe('true')
    }
  })

  it('marks only the truthful last-used mode and exposes a controlled startup checkbox', () => {
    const onShowOnStartupChange = vi.fn()
    render(<OnboardingLaunch
      t={t}
      onSelect={() => {}}
      lastUsed="fanfic"
      showOnStartup
      onShowOnStartupChange={onShowOnStartupChange}
    />)
    const badges = screen.getAllByText(zh['onboarding.launch.lastUsed'])
    expect(badges).toHaveLength(1)
    expect(badges[0]?.closest('button')?.getAttribute('data-mode')).toBe('fanfic')
    const checkbox = screen.getByRole('checkbox', { name: zh['onboarding.launch.showOnStartup'] }) as HTMLInputElement
    expect(checkbox.checked).toBe(true)
    fireEvent.click(checkbox)
    expect(onShowOnStartupChange).toHaveBeenCalledWith(false)
  })

  it('shows no last-used badge without history and no checkbox without a startup handler', () => {
    render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    expect(screen.queryByText(zh['onboarding.launch.lastUsed'])).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('describes creative by its design copy, not a free sandbox', () => {
    render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    expect(screen.getByText('制作插件与 Skill，在沙箱中验证。')).toBeTruthy()
    expect(screen.queryByText(/自由|画布|沙盒|头脑风暴/u)).toBeNull()
  })

  it('reports the chosen mode', () => {
    const onSelect = vi.fn()
    render(<OnboardingLaunch t={t} onSelect={onSelect} />)
    fireEvent.click(screen.getByText('同人小说'))
    expect(onSelect).toHaveBeenCalledWith('fanfic')
    fireEvent.click(screen.getByText('角色对话'))
    expect(onSelect).toHaveBeenCalledWith('roleplay')
  })

  it('keeps all four cards plus the pending status and failure alert in the card', () => {
    const { rerender } = render(<OnboardingLaunch t={t} onSelect={() => {}} pending />)
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(screen.getAllByRole('button').every(button => (button as HTMLButtonElement).disabled)).toBe(true)
    expect(screen.getByRole('status').textContent).toBe('正在切换模式…')

    rerender(<OnboardingLaunch t={t} onSelect={() => {}} error="切换失败" />)
    expect(screen.getAllByRole('button')).toHaveLength(4)
    expect(screen.getByRole('alert').textContent).toBe('切换失败')
  })

  it('truthfully reports a legacy launch that has no four-workspace isolation', () => {
    render(<OnboardingLaunch t={t} onSelect={() => {}} isolationActive={false} />)
    const note = screen.getByRole('note')
    expect(note.textContent).toContain(zh['isolation.disabled'])
    expect(note.textContent).toContain(zh['isolation.setupHint'])
    expect(screen.getAllByRole('button')).toHaveLength(5)
    expect(screen.getByRole('button', { name: zh['isolation.enable'] })).toBeTruthy()
  })

  it('creates the isolated workspaces only after confirmation and reports that a restart is needed', async () => {
    const enableIsolation = vi.fn(async () => true)
    Object.defineProperty(window, 'dshDesktopWorkspace', {
      configurable: true,
      value: { switchMode: async () => true, enableIsolation },
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true)
    render(<OnboardingLaunch t={t} onSelect={() => {}} isolationActive={false} />)
    const button = screen.getByRole('button', { name: zh['isolation.enable'] })
    fireEvent.click(button)
    expect(enableIsolation).not.toHaveBeenCalled()
    fireEvent.click(button)
    await waitFor(() => { expect(enableIsolation).toHaveBeenCalledTimes(1) })
    expect(confirm).toHaveBeenCalledWith(zh['isolation.enableConfirm'])
    expect(await screen.findByText(zh['isolation.setupDone'])).toBeTruthy()
    expect(screen.queryByRole('button', { name: zh['isolation.enable'] })).toBeNull()
  })

  it('uses the isolation-specific body only when the Desktop reports isolation', () => {
    const { rerender } = render(<OnboardingLaunch t={t} onSelect={() => {}} />)
    expect(screen.getByText(zh['onboarding.launch.body'])).toBeTruthy()
    rerender(<OnboardingLaunch t={t} onSelect={() => {}} isolationActive />)
    expect(screen.getByText(zh['onboarding.launch.bodyIsolated'])).toBeTruthy()
    expect(screen.queryByText(zh['onboarding.launch.body'])).toBeNull()
  })
})
