// @vitest-environment jsdom
/** Theme thumbnails, typography preview, and the settings wiring to the real ui-theme service. */
import { useCallback, useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Context } from '@deepseek-ai/cordis'
import { ThemeRuntime, type ThemeSnapshot } from '@deepseek-ai/dsh-client-ui-theme/client'
import { AppearanceSection } from '../src/client/settings/sections/AppearanceSection.tsx'
import { SettingsContent, type SettingsContentProps, type SettingsFace } from '../src/client/SettingsPage.tsx'
import { zh } from '../src/client/locales.ts'
import {
  ACCENT_CSS_VARIABLE,
  ACCENT_PALETTES,
  ACCENT_PREFERENCE_KEY,
} from '../src/client/appearance-accent.ts'
import {
  SCENE_BACKGROUND_DISPLAY_VARIABLE,
  SCENE_BACKGROUND_KEY,
  SCENE_BACKGROUND_POSITION_VARIABLE,
} from '../src/client/appearance-background.ts'
import {
  INTERFACE_DENSITY_ATTRIBUTE,
  INTERFACE_DENSITY_KEY,
} from '../src/client/appearance-density.ts'

function unused(): never {
  throw new Error('unused settings face stub')
}

function makeFace(theme: ThemeRuntime): SettingsFace {
  return {
    currentLocale: () => 'zh-CN',
    switchLocale: () => {},
    loadStatus: async () => ({ ready: false }),
    listBooks: async () => [],
    listBackups: async () => [],
    createBackup: async () => unused(),
    openLibraryPage: () => {},
    listTasks: async () => [],
    openTasksPage: () => {},
    openMarketPage: () => {},
    closeRightbar: () => {},
    loadCredential: async () => ({ configured: false, writable: true }),
    saveCredential: async () => {},
    clearCredential: async () => {},
    saveCustomProvider: async () => {},
    discoverProviderModels: async () => [],
    listCustomProviders: async () => [],
    removeCustomProvider: async () => {},
    listLocalSkills: async () => [],
    installLocalSkill: async () => unused(),
    setLocalSkillEnabled: async () => unused(),
    removeLocalSkill: async () => unused(),
    listLocalSkillTrash: async () => [],
    restoreLocalSkill: async () => unused(),
    rollbackLocalSkill: async () => unused(),
    loadSkillCatalog: async () => unused(),
    reconcileSkillCatalog: async () => [],
    reportSkillIssue: async () => unused(),
    listSkillReports: async () => [],
    resolveSkillReport: async () => unused(),
    getWritingBudget: async () => 0,
    setWritingBudget: async () => 0,
    writingBudgetStatus: async () => ({ limit: 0, used: 0, remaining: 0 }),
    listDemandPosts: async () => [],
    createDemandPost: async () => unused(),
    setDemandPostStatus: async () => unused(),
    voteDemandPost: async () => unused(),
    unvoteDemandPost: async () => unused(),
    claimDemandPost: async () => unused(),
    releaseDemandClaim: async () => unused(),
    currentThemePreference: () => theme.getTheme().preference,
    setThemePreference: (preference) => { theme.setTheme(preference) },
  }
}

function makeTheme() {
  const ctx = new Context()
  const events: ThemeSnapshot[] = []
  ctx.on('theme/change', (snapshot) => { events.push(snapshot) })
  const listeners = new Set<() => void>()
  const snapshot = {
    status: 'loading', value: undefined, base: undefined, user: undefined, revision: undefined, writable: false,
  }
  const set = vi.fn(async () => true)
  const host = {
    getSnapshot: () => snapshot,
    subscribe: (listener: () => void) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set,
    mutate: vi.fn(async () => true),
    unset: vi.fn(async () => true),
  }
  const theme = new ThemeRuntime(ctx, host as never)
  return { ctx, theme, set, events }
}

function renderSettings(face: SettingsFace, extra: Partial<SettingsContentProps> = {}) {
  const props = {
    ...face,
    t: (key: keyof typeof zh) => zh[key],
    destination: 'appearance' as const,
    ...extra,
  } as never as SettingsContentProps
  return render(<SettingsContent {...props} />)
}

/** Subscribe to the live ThemeRuntime snapshot and hand it to the settings surface as `useTheme`. */
function ThemedSettings(props: { theme: ThemeRuntime; ctx: Context; face: SettingsFace }) {
  const { theme, ctx, face } = props
  const subscribe = useCallback((listener: () => void) => {
    const dispose = ctx.on('theme/change', () => { listener() })
    return () => { dispose() }
  }, [ctx])
  const snapshot = useSyncExternalStore(subscribe, () => theme.getTheme())
  const useTheme: NonNullable<SettingsContentProps['useTheme']> = selector => selector(snapshot)
  const contentProps = {
    ...face,
    t: (key: keyof typeof zh) => zh[key],
    destination: 'appearance' as const,
    useTheme,
  } as never as SettingsContentProps
  return <SettingsContent {...contentProps} />
}

function renderAppearance(overrides: Partial<Parameters<typeof AppearanceSection>[0]> = {}) {
  const props: Parameters<typeof AppearanceSection>[0] = {
    fontSize: '16',
    lineHeight: '1.8',
    t: key => zh[key],
    themePreference: 'system',
    onThemePreferenceChange: () => {},
    onFontSizeChange: () => {},
    onLineHeightChange: () => {},
    ...overrides,
  }
  return render(<AppearanceSection {...props} />)
}

beforeEach(() => { localStorage.clear() })

afterEach(() => {
  cleanup()
  localStorage.clear()
  document.documentElement.style.removeProperty(ACCENT_CSS_VARIABLE)
  document.documentElement.style.removeProperty(SCENE_BACKGROUND_DISPLAY_VARIABLE)
  document.documentElement.style.removeProperty(SCENE_BACKGROUND_POSITION_VARIABLE)
  document.documentElement.removeAttribute(INTERFACE_DENSITY_ATTRIBUTE)
  vi.restoreAllMocks()
})

describe('AppearanceSection theme thumbnails', () => {
  const themeButtons = [
    ['light', zh['settings.themeLight']],
    ['dark', zh['settings.themeDark']],
    ['system', zh['settings.themeSystem']],
  ] as const

  it.each(themeButtons)('marks %s as the accessible pressed thumbnail and exposes the other two', (preference, label) => {
    renderAppearance({ themePreference: preference })
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    for (const [id, name] of themeButtons) {
      const button = within(group).getByRole('button', { name })
      expect(button.getAttribute('aria-pressed')).toBe(id === preference ? 'true' : 'false')
    }
    expect(within(group).getByRole('button', { name: label }).getAttribute('aria-pressed')).toBe('true')
  })

  it('emits the clicked theme id for every thumbnail', () => {
    const onThemePreferenceChange = vi.fn()
    renderAppearance({ themePreference: 'system', onThemePreferenceChange })
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeLight'] }))
    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeDark'] }))
    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeSystem'] }))
    expect(onThemePreferenceChange.mock.calls).toEqual([['light'], ['dark'], ['system']])
  })

  it('shows a theme failure only when the service rejected the switch', () => {
    renderAppearance({ themeFailed: true })
    expect(screen.getByRole('alert').textContent).toBe(zh['settings.themeApplyFailed'])
  })

  it('waits for the global preference port before applying the theme', async () => {
    const { ctx, theme } = makeTheme()
    const before = theme.getTheme().preference
    let finish!: (saved: boolean) => void
    const saveGlobalPreference = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    render(<ThemedSettings theme={theme} ctx={ctx} face={{ ...makeFace(theme), saveGlobalPreference }} />)
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    const dark = within(group).getByRole('button', { name: zh['settings.themeDark'] })
    fireEvent.click(dark)
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.themePreference', 'dark')
    expect(theme.getTheme().preference).toBe(before)
    expect(dark.getAttribute('aria-pressed')).toBe('false')
    await act(async () => { finish(true) })
    expect(theme.getTheme().preference).toBe('dark')
    expect(dark.getAttribute('aria-pressed')).toBe('true')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('keeps the previous theme and reports a failure when the global port rejects it', async () => {
    const { ctx, theme } = makeTheme()
    const before = theme.getTheme().preference
    const saveGlobalPreference = vi.fn(async () => false)
    render(<ThemedSettings theme={theme} ctx={ctx} face={{ ...makeFace(theme), saveGlobalPreference }} />)
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeDark'] }))
    await waitFor(() => { expect(screen.getByText(zh['settings.themeApplyFailed'])).toBeTruthy() })
    expect(theme.getTheme().preference).toBe(before)
    expect(localStorage.getItem('magua.themePreference')).toBeNull()
  })
})

describe('general language setting', () => {
  it('renders the language control only in the general destination and switches through the locale face', () => {
    const { theme } = makeTheme()
    const switchLocale = vi.fn()
    const face = { ...makeFace(theme), switchLocale }
    renderSettings(face, { destination: 'general' })
    const language = screen.getByRole('combobox', { name: zh['settings.language'] }) as HTMLSelectElement
    expect(language.value).toBe('zh-CN')
    expect(screen.queryByText(zh['settings.destination.pending'])).toBeNull()
    fireEvent.change(language, { target: { value: 'en' } })
    expect(switchLocale).toHaveBeenCalledWith('en')
    cleanup()
    renderSettings(face, { destination: 'appearance' })
    expect(screen.queryByRole('combobox', { name: zh['settings.language'] })).toBeNull()
    expect(screen.getByRole('combobox', { name: zh['settings.fontFamily'] })).toBeTruthy()
  })
})

describe('AppearanceSection typography preview', () => {
  it('renders the Chinese sample with the current font size and line height and updates from props', () => {
    const view = renderAppearance({ fontSize: '19', lineHeight: '2.1' })
    const preview = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
    const sample = preview.querySelector('[data-magua-typography-preview]') as HTMLElement
    expect(sample.textContent).toBe(zh['settings.typographyPreviewText'])
    expect(sample.style.fontSize).toBe('19px')
    expect(sample.style.lineHeight).toBe('2.1')

    view.rerender(
      <AppearanceSection
        fontSize="14"
        lineHeight="1.6"
        t={key => zh[key]}
        themePreference="light"
        onThemePreferenceChange={() => {}}
        onFontSizeChange={() => {}}
        onLineHeightChange={() => {}}
      />,
    )
    const updated = preview.querySelector('[data-magua-typography-preview]') as HTMLElement
    expect(updated.style.fontSize).toBe('14px')
    expect(updated.style.lineHeight).toBe('1.6')
  })

  it('keeps the existing select callbacks and preserves a stored non-preset legal value as its own option', () => {
    const onFontSizeChange = vi.fn()
    const onLineHeightChange = vi.fn()
    renderAppearance({
      fontSize: '20', lineHeight: '1.75', onFontSizeChange, onLineHeightChange,
    })
    const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
    const line = screen.getByRole('combobox', { name: zh['settings.lineHeight'] }) as HTMLSelectElement
    expect(size.value).toBe('20')
    expect([...size.options].map(option => option.value)).toEqual(['14', '16', '19', '20'])
    expect(line.value).toBe('1.75')
    expect([...line.options].map(option => option.value)).toEqual(['1.6', '1.8', '2.1', '1.75'])

    fireEvent.change(size, { target: { value: '19' } })
    fireEvent.change(line, { target: { value: '2.1' } })
    expect(onFontSizeChange).toHaveBeenCalledWith('19')
    expect(onLineHeightChange).toHaveBeenCalledWith('2.1')
  })

  it('shows a typography save failure as an alert', () => {
    renderAppearance({ typographyFailed: true })
    expect(screen.getByRole('alert').textContent).toBe(zh['settings.typographySaveFailed'])
  })
})

describe('settings appearance wiring', () => {
  it('selection drives the real ThemeRuntime, writes through its host scope, and re-renders from the useTheme snapshot', () => {
    const { ctx, theme, set, events } = makeTheme()
    render(<ThemedSettings theme={theme} ctx={ctx} face={makeFace(theme)} />)

    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    const light = within(group).getByRole('button', { name: zh['settings.themeLight'] })
    const dark = within(group).getByRole('button', { name: zh['settings.themeDark'] })
    const system = within(group).getByRole('button', { name: zh['settings.themeSystem'] })
    expect(theme.getTheme().preference).toBe('system')
    expect(system.getAttribute('aria-pressed')).toBe('true')
    expect(dark.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(dark)
    expect(theme.getTheme().preference).toBe('dark')
    expect(theme.getTheme().active.id).toBe('dark')
    expect(set).toHaveBeenCalledWith('preference', 'dark')
    expect(events).toHaveLength(1)
    expect(dark.getAttribute('aria-pressed')).toBe('true')
    expect(system.getAttribute('aria-pressed')).toBe('false')
    expect(light.getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(light)
    expect(theme.getTheme().preference).toBe('light')
    expect(set).toHaveBeenLastCalledWith('preference', 'light')
    expect(light.getAttribute('aria-pressed')).toBe('true')
    expect(dark.getAttribute('aria-pressed')).toBe('false')

    // A change made outside this surface arrives through the same snapshot hook.
    act(() => { theme.setTheme('dark') })
    expect(dark.getAttribute('aria-pressed')).toBe('true')
    expect(light.getAttribute('aria-pressed')).toBe('false')
  })

  it('does not crash without useTheme and reports a theme service rejection without changing the selection', () => {
    const { theme } = makeTheme()
    const face = makeFace(theme)
    const failing: SettingsFace = {
      ...face,
      setThemePreference: () => { throw new Error('theme service unavailable') },
    }
    renderSettings(failing)
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    const system = within(group).getByRole('button', { name: zh['settings.themeSystem'] })
    expect(system.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeDark'] }))
    expect(system.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByRole('alert').textContent).toBe(zh['settings.themeApplyFailed'])
    expect(theme.getTheme().preference).toBe('system')
  })

  it('reads a persisted preference from the service snapshot for hand-built fixtures without useTheme', () => {
    const { theme, set } = makeTheme()
    theme.setTheme('dark')
    set.mockClear()
    renderSettings(makeFace(theme))
    const group = screen.getByRole('group', { name: zh['settings.theme'] })
    const dark = within(group).getByRole('button', { name: zh['settings.themeDark'] })
    expect(dark.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(group).getByRole('button', { name: zh['settings.themeLight'] }))
    expect(theme.getTheme().preference).toBe('light')
    expect(set).toHaveBeenCalledWith('preference', 'light')
    expect(within(group).getByRole('button', { name: zh['settings.themeLight'] }).getAttribute('aria-pressed')).toBe('true')
  })

  it('persists the accent choice and applies its resolved theme color; auto follows the workspace mode', () => {
    const { ctx, theme } = makeTheme()
    render(<ThemedSettings theme={theme} ctx={ctx} face={makeFace(theme)} />)
    const scheme = theme.getTheme().active.colorScheme
    const group = screen.getByRole('group', { name: zh['settings.accent'] })
    const auto = within(group).getByRole('button', { name: zh['settings.accentFollowMode'] })
    expect(auto.getAttribute('aria-pressed')).toBe('true')

    const novel = within(group).getByRole('button', { name: zh['settings.accentNovel'] })
    fireEvent.click(novel)
    expect(localStorage.getItem(ACCENT_PREFERENCE_KEY)).toBe('novel')
    expect(document.documentElement.style.getPropertyValue(ACCENT_CSS_VARIABLE))
      .toBe(ACCENT_PALETTES.novel[scheme])
    expect(novel.getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(group).getByRole('button', { name: zh['settings.accentAmber'] }))
    expect(localStorage.getItem(ACCENT_PREFERENCE_KEY)).toBe('amber')
    expect(document.documentElement.style.getPropertyValue(ACCENT_CSS_VARIABLE))
      .toBe(ACCENT_PALETTES.amber[scheme])

    localStorage.setItem('magua.onboarding.v1', JSON.stringify({
      version: 1, hasApiKey: true, hasCompletedOnboarding: true, activeMode: 'fanfic',
    }))
    fireEvent.click(auto)
    expect(localStorage.getItem(ACCENT_PREFERENCE_KEY)).toBe('auto')
    expect(document.documentElement.style.getPropertyValue(ACCENT_CSS_VARIABLE))
      .toBe(ACCENT_PALETTES.fanfic[scheme])
    expect(auto.getAttribute('aria-pressed')).toBe('true')
  })

  it('persists the scene background, applies the hero variables, and clears them for auto or no image', () => {
    const { ctx, theme } = makeTheme()
    render(<ThemedSettings theme={theme} ctx={ctx} face={makeFace(theme)} />)
    const group = screen.getByRole('group', { name: zh['settings.background'] })
    const auto = within(group).getByRole('button', { name: zh['settings.backgroundAuto'] })
    expect(auto.getAttribute('aria-pressed')).toBe('true')
    const root = document.documentElement

    fireEvent.click(within(group).getByRole('button', { name: zh['settings.backgroundNight'] }))
    expect(localStorage.getItem(SCENE_BACKGROUND_KEY)).toBe('night')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_POSITION_VARIABLE)).toBe('0 0')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('flex')
    expect(within(group).getByRole('button', { name: zh['settings.backgroundNight'] }).getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(within(group).getByRole('button', { name: zh['settings.backgroundNone'] }))
    expect(localStorage.getItem(SCENE_BACKGROUND_KEY)).toBe('none')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_POSITION_VARIABLE)).toBe('')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('none')

    fireEvent.click(auto)
    expect(localStorage.getItem(SCENE_BACKGROUND_KEY)).toBe('auto')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_POSITION_VARIABLE)).toBe('')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('')
    expect(auto.getAttribute('aria-pressed')).toBe('true')
  })

  it('persists interface density and applies the root attribute', () => {
    const { ctx, theme } = makeTheme()
    render(<ThemedSettings theme={theme} ctx={ctx} face={makeFace(theme)} />)
    const group = screen.getByRole('group', { name: zh['settings.density'] })
    const comfortable = within(group).getByRole('button', { name: zh['settings.densityComfortable'] })
    expect(comfortable.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(within(group).getByRole('button', { name: zh['settings.densityCompact'] }))
    expect(localStorage.getItem(INTERFACE_DENSITY_KEY)).toBe('compact')
    expect(document.documentElement.getAttribute(INTERFACE_DENSITY_ATTRIBUTE)).toBe('compact')
    expect(within(group).getByRole('button', { name: zh['settings.densityCompact'] }).getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(comfortable)
    expect(localStorage.getItem(INTERFACE_DENSITY_KEY)).toBe('comfortable')
    expect(document.documentElement.getAttribute(INTERFACE_DENSITY_ATTRIBUTE)).toBe('comfortable')
    expect(comfortable.getAttribute('aria-pressed')).toBe('true')
  })
})

describe('settings typography persistence', () => {
  it('keeps the existing localStorage keys, updates the preview, and announces the editor style change', () => {
    const { theme } = makeTheme()
    const changed = vi.fn()
    window.addEventListener('magua:editor-style', changed)
    try {
      renderSettings(makeFace(theme))
      const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
      const line = screen.getByRole('combobox', { name: zh['settings.lineHeight'] }) as HTMLSelectElement
      const preview = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
      expect((preview.querySelector('[data-magua-typography-preview]') as HTMLElement).style.fontSize).toBe('16px')

      fireEvent.change(size, { target: { value: '19' } })
      expect(localStorage.getItem('magua.editorFontSize')).toBe('19')
      expect(changed).toHaveBeenCalledTimes(1)
      expect((preview.querySelector('[data-magua-typography-preview]') as HTMLElement).style.fontSize).toBe('19px')

      fireEvent.change(line, { target: { value: '2.1' } })
      expect(localStorage.getItem('magua.editorLineHeight')).toBe('2.1')
      expect(changed).toHaveBeenCalledTimes(2)
      expect((preview.querySelector('[data-magua-typography-preview]') as HTMLElement).style.lineHeight).toBe('2.1')
    } finally {
      window.removeEventListener('magua:editor-style', changed)
    }
  })

  it('loads stored legacy values untouched, including values outside the named presets', () => {
    localStorage.setItem('magua.editorFontSize', '19')
    localStorage.setItem('magua.editorLineHeight', '2.1')
    const { theme } = makeTheme()
    renderSettings(makeFace(theme))
    const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
    const line = screen.getByRole('combobox', { name: zh['settings.lineHeight'] }) as HTMLSelectElement
    const preview = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
    const sample = preview.querySelector('[data-magua-typography-preview]') as HTMLElement
    expect(size.value).toBe('19')
    expect(line.value).toBe('2.1')
    expect(sample.style.fontSize).toBe('19px')
    expect(sample.style.lineHeight).toBe('2.1')

    cleanup()
    localStorage.setItem('magua.editorFontSize', '20')
    localStorage.setItem('magua.editorLineHeight', '1.75')
    renderSettings(makeFace(theme))
    const preservedSize = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
    const preservedLine = screen.getByRole('combobox', { name: zh['settings.lineHeight'] }) as HTMLSelectElement
    expect(preservedSize.value).toBe('20')
    expect(preservedLine.value).toBe('1.75')
    expect([...preservedSize.options].map(option => option.value)).toEqual(['14', '16', '19', '20'])
    expect([...preservedLine.options].map(option => option.value)).toEqual(['1.6', '1.8', '2.1', '1.75'])
    expect((screen.getByRole('region', { name: zh['settings.typographyPreview'] })
      .querySelector('[data-magua-typography-preview]') as HTMLElement).style.fontSize).toBe('20px')
    expect(localStorage.getItem('magua.editorFontSize')).toBe('20')
    expect(localStorage.getItem('magua.editorLineHeight')).toBe('1.75')
  })

  it('persists the editor font family and previews it immediately', () => {
    const { theme } = makeTheme()
    renderSettings(makeFace(theme))
    const family = screen.getByRole('combobox', { name: zh['settings.fontFamily'] }) as HTMLSelectElement
    const sample = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
      .querySelector('[data-magua-typography-preview]') as HTMLElement
    expect(family.value).toBe('sans')
    expect(sample.style.fontFamily).toContain('system-ui')
    fireEvent.change(family, { target: { value: 'serif' } })
    expect(localStorage.getItem('magua.editorFontFamily')).toBe('serif')
    expect(family.value).toBe('serif')
    expect(sample.style.fontFamily).toContain('Georgia')
    cleanup()
    renderSettings(makeFace(theme))
    expect((screen.getByRole('combobox', { name: zh['settings.fontFamily'] }) as HTMLSelectElement).value).toBe('serif')
  })

  it('does not fake success when storage rejects the write', () => {
    const { theme } = makeTheme()
    const changed = vi.fn()
    window.addEventListener('magua:editor-style', changed)
    const write = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota exceeded') })
    try {
      renderSettings(makeFace(theme))
      const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
      expect(size.value).toBe('16')
      fireEvent.change(size, { target: { value: '19' } })
      expect(size.value).toBe('16')
      const sample = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
        .querySelector('[data-magua-typography-preview]') as HTMLElement
      expect(sample.style.fontSize).toBe('16px')
      expect(screen.getByRole('alert').textContent).toBe(zh['settings.typographySaveFailed'])
      expect(changed).not.toHaveBeenCalled()
      write.mockRestore()
      expect(localStorage.getItem('magua.editorFontSize')).toBeNull()
    } finally {
      window.removeEventListener('magua:editor-style', changed)
    }
  })

  it('waits for the global preference port before updating the typography preview', async () => {
    const { theme } = makeTheme()
    let finish!: (saved: boolean) => void
    const saveGlobalPreference = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    renderSettings({ ...makeFace(theme), saveGlobalPreference })
    const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
    const preview = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
      .querySelector('[data-magua-typography-preview]') as HTMLElement
    fireEvent.change(size, { target: { value: '19' } })
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.editorFontSize', '19')
    expect(size.value).toBe('16')
    expect(preview.style.fontSize).toBe('16px')
    await act(async () => { finish(true) })
    expect(size.value).toBe('19')
    expect(preview.style.fontSize).toBe('19px')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('shows the typography failure and keeps the prior preview when the port rejects', async () => {
    const { theme } = makeTheme()
    const saveGlobalPreference = vi.fn(async () => false)
    renderSettings({ ...makeFace(theme), saveGlobalPreference })
    const size = screen.getByRole('combobox', { name: zh['settings.fontSize'] }) as HTMLSelectElement
    const preview = screen.getByRole('region', { name: zh['settings.typographyPreview'] })
      .querySelector('[data-magua-typography-preview]') as HTMLElement
    fireEvent.change(size, { target: { value: '19' } })
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(zh['settings.typographySaveFailed']) })
    expect(size.value).toBe('16')
    expect(preview.style.fontSize).toBe('16px')
  })

  it('keeps recording the palette shortcut until the global port commits it', async () => {
    const { theme } = makeTheme()
    let finish!: (saved: boolean) => void
    const saveGlobalPreference = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    renderSettings({ ...makeFace(theme), saveGlobalPreference }, { destination: 'notifications' })
    fireEvent.click(screen.getAllByRole('button', { name: zh['settings.shortcutRecord'] })[0]!)
    expect(screen.getByRole('button', { name: zh['settings.shortcutRecording'] })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'k', ctrlKey: true, altKey: true })
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.paletteShortcut', 'Ctrl+Alt+K')
    expect(screen.queryByText('Ctrl+Alt+K')).toBeNull()
    expect(screen.getByRole('button', { name: zh['settings.shortcutRecording'] })).toBeTruthy()
    await act(async () => { finish(true) })
    expect(screen.getByText('Ctrl+Alt+K')).toBeTruthy()
    expect(screen.queryByRole('button', { name: zh['settings.shortcutRecording'] })).toBeNull()
  })

  it('reports a rejected command shortcut and leaves its previous binding in place', async () => {
    const { theme } = makeTheme()
    const saveGlobalPreference = vi.fn(async () => false)
    renderSettings({ ...makeFace(theme), saveGlobalPreference }, { destination: 'notifications' })
    fireEvent.click(screen.getAllByRole('button', { name: zh['settings.shortcutRecord'] })[1]!)
    fireEvent.keyDown(window, { key: 's', ctrlKey: true, altKey: true })
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.commandShortcuts', JSON.stringify({ save: 'Ctrl+Alt+S' }))
    await waitFor(() => { expect(screen.getByText(zh['settings.shortcutSaveFailed'])).toBeTruthy() })
    expect(screen.queryByText('Ctrl+Alt+S')).toBeNull()
  })

  it('waits for the advanced-tools preference and shows a localized failure without flipping the checkbox', async () => {
    const { theme } = makeTheme()
    const saveGlobalPreference = vi.fn(async () => false)
    renderSettings({ ...makeFace(theme), saveGlobalPreference }, { destination: 'extensions' })
    const toggle = screen.getByRole('checkbox') as HTMLInputElement
    expect(toggle.checked).toBe(false)
    fireEvent.click(toggle)
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(zh['settings.advancedToolsSaveFailed']) })
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.advancedTools', '1')
    expect(toggle.checked).toBe(false)
    expect(localStorage.getItem('magua.advancedTools')).toBeNull()
  })

  it('commits accent, background, and density through the global port before applying them', async () => {
    const { ctx, theme } = makeTheme()
    const pending: Array<{ key: string; value: string; resolve: (saved: boolean) => void }> = []
    const saveGlobalPreference = vi.fn((key: string, value: string) => new Promise<boolean>((resolve) => {
      pending.push({ key, value, resolve })
    }))
    render(<ThemedSettings theme={theme} ctx={ctx} face={{ ...makeFace(theme), saveGlobalPreference }} />)
    const root = document.documentElement

    const accentGroup = screen.getByRole('group', { name: zh['settings.accent'] })
    const novel = within(accentGroup).getByRole('button', { name: zh['settings.accentNovel'] })
    fireEvent.click(novel)
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.accentColor', 'novel')
    expect(novel.getAttribute('aria-pressed')).toBe('false')
    expect(root.style.getPropertyValue(ACCENT_CSS_VARIABLE)).toBe('')
    await act(async () => { pending.shift()!.resolve(true) })
    expect(novel.getAttribute('aria-pressed')).toBe('true')
    expect(root.style.getPropertyValue(ACCENT_CSS_VARIABLE)).toBe(ACCENT_PALETTES.novel[theme.getTheme().active.colorScheme])

    const backgroundGroup = screen.getByRole('group', { name: zh['settings.background'] })
    const night = within(backgroundGroup).getByRole('button', { name: zh['settings.backgroundNight'] })
    fireEvent.click(night)
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.sceneBackground', 'night')
    expect(night.getAttribute('aria-pressed')).toBe('false')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('')
    await act(async () => { pending.shift()!.resolve(true) })
    expect(night.getAttribute('aria-pressed')).toBe('true')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('flex')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_POSITION_VARIABLE)).toBe('0 0')

    const densityGroup = screen.getByRole('group', { name: zh['settings.density'] })
    const compact = within(densityGroup).getByRole('button', { name: zh['settings.densityCompact'] })
    fireEvent.click(compact)
    expect(saveGlobalPreference).toHaveBeenCalledWith('magua.interfaceDensity', 'compact')
    expect(compact.getAttribute('aria-pressed')).toBe('false')
    expect(root.getAttribute(INTERFACE_DENSITY_ATTRIBUTE)).not.toBe('compact')
    await act(async () => { pending.shift()!.resolve(true) })
    expect(compact.getAttribute('aria-pressed')).toBe('true')
    expect(root.getAttribute(INTERFACE_DENSITY_ATTRIBUTE)).toBe('compact')
  })

  it('keeps the prior accent, background, and density when the global port rejects them', async () => {
    const { theme } = makeTheme()
    const saveGlobalPreference = vi.fn(async () => false)
    renderSettings({ ...makeFace(theme), saveGlobalPreference })
    const root = document.documentElement

    const accentGroup = screen.getByRole('group', { name: zh['settings.accent'] })
    const novel = within(accentGroup).getByRole('button', { name: zh['settings.accentNovel'] })
    fireEvent.click(novel)
    await waitFor(() => { expect(screen.getByText(zh['settings.accentSaveFailed'])).toBeTruthy() })
    expect(novel.getAttribute('aria-pressed')).toBe('false')
    expect(localStorage.getItem(ACCENT_PREFERENCE_KEY)).toBeNull()

    const backgroundGroup = screen.getByRole('group', { name: zh['settings.background'] })
    const night = within(backgroundGroup).getByRole('button', { name: zh['settings.backgroundNight'] })
    fireEvent.click(night)
    await waitFor(() => { expect(screen.getByText(zh['settings.backgroundSaveFailed'])).toBeTruthy() })
    expect(night.getAttribute('aria-pressed')).toBe('false')
    expect(root.style.getPropertyValue(SCENE_BACKGROUND_DISPLAY_VARIABLE)).toBe('')
    expect(localStorage.getItem(SCENE_BACKGROUND_KEY)).toBeNull()

    const densityGroup = screen.getByRole('group', { name: zh['settings.density'] })
    const compact = within(densityGroup).getByRole('button', { name: zh['settings.densityCompact'] })
    fireEvent.click(compact)
    await waitFor(() => { expect(screen.getByText(zh['settings.densitySaveFailed'])).toBeTruthy() })
    expect(compact.getAttribute('aria-pressed')).toBe('false')
    expect(root.getAttribute(INTERFACE_DENSITY_ATTRIBUTE)).not.toBe('compact')
    expect(localStorage.getItem(INTERFACE_DENSITY_KEY)).toBeNull()
    expect(saveGlobalPreference.mock.calls).toEqual([
      ['magua.accentColor', 'novel'], ['magua.sceneBackground', 'night'], ['magua.interfaceDensity', 'compact'],
    ])
  })
})
