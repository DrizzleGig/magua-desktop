// @vitest-environment jsdom
import { useSyncExternalStore } from 'react'
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SettingsPage, type SettingsFace, type SettingsPageProps } from '../src/client/SettingsPage.tsx'
import { SettingsDialog, type SettingsDialogProps } from '../src/client/settings/SettingsDialog.tsx'
import { createSettingsDialogStore, type SettingsDialogState, type SettingsDialogStore } from '../src/client/settings/settings-dialog-store.ts'
import type { SettingsDestinationId } from '../src/client/settings/destinations.ts'
import { zh, en } from '../src/client/locales.ts'
import { runVersionedLeaveGuard } from '../src/client/workspace/leave-guard.ts'

function unused(): never {
  throw new Error('unused settings face stub')
}

function makeFace(): SettingsFace {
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
    currentThemePreference: () => 'system',
    setThemePreference: () => {},
  }
}

function DialogHarness(props: {
  readonly store: SettingsDialogStore
  readonly face: SettingsFace
  readonly dictionary?: Record<keyof typeof zh, string> | undefined
}) {
  const { store, face, dictionary = zh } = props
  const state = useSyncExternalStore(store.source.subscribe, store.source.getSnapshot)
  const dialogProps = {
    ...face,
    t: (key: keyof typeof zh): string => dictionary[key],
    useSettingsDialog: <Selected,>(selector: (snapshot: SettingsDialogState) => Selected): Selected => selector(state),
    closeSettings: () => { store.close() },
    selectSettingsDestination: (destination: SettingsDestinationId) => { store.select(destination) },
  } as never as SettingsDialogProps
  return <SettingsDialog {...dialogProps} />
}

function TestSurface(props: {
  readonly store: SettingsDialogStore
  readonly face: SettingsFace
  readonly dictionary?: Record<keyof typeof zh, string> | undefined
}) {
  const { store, face, dictionary } = props
  return (
    <>
      <button type="button" onClick={() => { store.open() }}>设置触发器</button>
      <div data-testid="main-draft">尚未提交的草稿正文</div>
      <DialogHarness store={store} face={face} dictionary={dictionary} />
    </>
  )
}

function openFromTrigger(
  store: SettingsDialogStore,
  face: SettingsFace,
  dictionary?: Record<keyof typeof zh, string>,
) {
  const view = render(<TestSurface store={store} face={face} dictionary={dictionary} />)
  const trigger = screen.getByRole('button', { name: '设置触发器' })
  trigger.focus()
  expect(document.activeElement).toBe(trigger)
  fireEvent.click(trigger)
  const dialog = screen.getByRole('dialog')
  return { view, trigger, dialog }
}

let store: SettingsDialogStore
let face: SettingsFace

beforeEach(() => {
  localStorage.clear()
  store = createSettingsDialogStore()
  face = makeFace()
})

afterEach(() => {
  cleanup()
  localStorage.clear()
})

describe('settings overlay container', () => {
  it('opens over the mounted main content, marks scope, focuses search, closes on Escape and restores trigger focus', () => {
    const { trigger, dialog } = openFromTrigger(store, face)
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    const labelledBy = dialog.getAttribute('aria-labelledby')
    expect(labelledBy).toBeTruthy()
    expect(document.getElementById(labelledBy ?? '')?.textContent).toBe('设置')
    const title = screen.getByRole('heading', { level: 1, name: '设置' })
    expect(within(title.parentElement as HTMLElement).getByText('本区')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '创作偏好' })).toBeTruthy()
    const search = screen.getByRole('searchbox', { name: '搜索设置' })
    expect(document.activeElement).toBe(search)
    // The main panel stays mounted while settings is open.
    expect(screen.getByTestId('main-draft').textContent).toBe('尚未提交的草稿正文')
    expect(store.source.getSnapshot()).toEqual({ open: true, destination: 'preferences' })

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(store.source.getSnapshot().open).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
    expect(screen.getByTestId('main-draft').textContent).toBe('尚未提交的草稿正文')
  })

  it('closes from an accessible backdrop and returns focus to the trigger', () => {
    const { trigger, dialog } = openFromTrigger(store, face)
    const backdrop = dialog.parentElement?.querySelector('[data-settings-backdrop]')
    expect(backdrop).toBeTruthy()
    expect(backdrop?.getAttribute('aria-hidden')).toBe('true')
    fireEvent.click(backdrop as Element)
    expect(store.source.getSnapshot().open).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('has a localizable close button that closes the overlay', () => {
    const { trigger } = openFromTrigger(store, face)
    fireEvent.click(screen.getByRole('button', { name: '关闭设置' }))
    expect(store.source.getSnapshot().open).toBe(false)
    expect(document.activeElement).toBe(trigger)
  })

  it('traps Tab inside the dialog, including a wrapped Shift+Tab', () => {
    const { dialog } = openFromTrigger(store, face)
    const focusables = [...dialog.querySelectorAll<HTMLElement>(
      'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
    )].filter(item => item.closest('[inert], [hidden]') === null)
    const first = focusables[0]
    const last = focusables[focusables.length - 1]
    expect(first).toBeTruthy()
    expect(last).toBeTruthy()
    expect(first?.getAttribute('aria-label')).toBe('关闭设置')
    last?.focus()
    fireEvent.keyDown(last as HTMLElement, { key: 'Tab' })
    expect(document.activeElement).toBe(first)
    first?.focus()
    fireEvent.keyDown(first as HTMLElement, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)
  })

  it('keeps the dialog open while internal navigation changes destination and scope', () => {
    const { dialog } = openFromTrigger(store, face)
    const nav = screen.getByRole('navigation', { name: '设置' })
    expect(within(nav).getAllByRole('button')).toHaveLength(10)

    fireEvent.click(within(nav).getByRole('button', { name: /服务连接/ }))
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(store.source.getSnapshot()).toEqual({ open: true, destination: 'connections' })
    expect(screen.getByRole('heading', { level: 2, name: '服务连接' })).toBeTruthy()
    const globalTitle = screen.getByRole('heading', { level: 1, name: '设置' })
    expect(within(globalTitle.parentElement as HTMLElement).getByText('全局')).toBeTruthy()
    // Reused legacy section keeps its credential controls.
    expect(screen.getByPlaceholderText('sk-...')).toBeTruthy()

    fireEvent.click(within(nav).getByRole('button', { name: /数据与备份/ }))
    expect(screen.getByRole('dialog')).toBe(dialog)
    expect(store.source.getSnapshot()).toEqual({ open: true, destination: 'data' })
    expect(screen.getByRole('heading', { level: 2, name: '数据与备份' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: '文件与存储' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: '保留与清理' })).toBeTruthy()
    expect(screen.getByRole('button', { name: '立即备份' })).toBeTruthy()
    const localTitle = screen.getByRole('heading', { level: 1, name: '设置' })
    expect(within(localTitle.parentElement as HTMLElement).getByText('本区')).toBeTruthy()
  })

  it('filters destinations by title, alias, and keyword, and keeps the current content while filtering', () => {
    openFromTrigger(store, face)
    const nav = screen.getByRole('navigation', { name: '设置' })
    const search = screen.getByRole('searchbox', { name: '搜索设置' }) as HTMLInputElement

    fireEvent.change(search, { target: { value: '强调色' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('外观')).toBeTruthy()
    expect(within(nav).queryByText('服务连接')).toBeNull()
    // Filtering the list must not switch the active destination.
    expect(screen.getByRole('heading', { level: 2, name: '创作偏好' })).toBeTruthy()
    expect(document.activeElement).toBe(search)

    fireEvent.change(search, { target: { value: '键盘' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('通知与快捷键')).toBeTruthy()

    fireEvent.change(search, { target: { value: '服务连接' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('服务连接')).toBeTruthy()
  })

  it('finds destinations by their visible control labels without changing the current page', () => {
    openFromTrigger(store, face)
    const nav = screen.getByRole('navigation', { name: '设置' })
    const search = screen.getByRole('searchbox', { name: '搜索设置' }) as HTMLInputElement
    fireEvent.change(search, { target: { value: '正文字体' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('外观')).toBeTruthy()
    expect(within(nav).getByText('正文字体')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '创作偏好' })).toBeTruthy()
    expect(store.source.getSnapshot().destination).toBe('preferences')
    fireEvent.change(search, { target: { value: '界面语言' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('通用')).toBeTruthy()
    expect(within(nav).getByText('界面语言')).toBeTruthy()
    expect(store.source.getSnapshot().destination).toBe('preferences')
    fireEvent.change(search, { target: { value: '' } })
    expect(within(nav).queryByText('正文字体')).toBeNull()
  })

  it('clears a non-empty search on the first Escape and closes on the next Escape without losing focus', () => {
    const { trigger } = openFromTrigger(store, face)
    const nav = screen.getByRole('navigation', { name: '设置' })
    const search = screen.getByRole('searchbox', { name: '搜索设置' }) as HTMLInputElement
    fireEvent.change(search, { target: { value: '主题' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(store.source.getSnapshot().open).toBe(true)
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(search.value).toBe('')
    expect(within(nav).getAllByRole('button')).toHaveLength(10)
    expect(document.activeElement).toBe(search)

    fireEvent.keyDown(search, { key: 'Escape' })
    expect(store.source.getSnapshot().open).toBe(false)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(trigger)
  })

  it('shows an explicit empty state and clears the search without losing focus', () => {
    openFromTrigger(store, face)
    const nav = screen.getByRole('navigation', { name: '设置' })
    const search = screen.getByRole('searchbox', { name: '搜索设置' }) as HTMLInputElement
    fireEvent.change(search, { target: { value: 'zzz-no-such-setting' } })
    expect(within(nav).queryByText('外观')).toBeNull()
    expect(within(nav).getByText('没有匹配的设置')).toBeTruthy()
    const clear = within(nav).getByRole('button', { name: '清除搜索' })
    fireEvent.click(clear)
    expect(search.value).toBe('')
    expect(within(nav).getAllByRole('button')).toHaveLength(10)
    expect(document.activeElement).toBe(search)
    expect(store.source.getSnapshot().open).toBe(true)
  })

  it('searches with the active English locale and its localized scope marker', () => {
    openFromTrigger(store, face, en)
    const title = screen.getByRole('heading', { level: 1, name: 'Settings' })
    expect(within(title.parentElement as HTMLElement).getByText('This workspace')).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: 'Settings' })
    const search = screen.getByRole('searchbox', { name: 'Search settings' })
    fireEvent.change(search, { target: { value: 'Theme' } })
    expect(within(nav).getAllByRole('button')).toHaveLength(1)
    expect(within(nav).getByText('Appearance')).toBeTruthy()
    fireEvent.change(search, { target: { value: '外观' } })
    expect(within(nav).getByText('No matching settings')).toBeTruthy()
  })
})

describe('settings dialog store ownership', () => {
  it('publishes stable snapshots and isolates separate plugin instances', () => {
    const other = createSettingsDialogStore('appearance')
    const first = store.source.getSnapshot()
    expect(first).toEqual({ open: false, destination: 'preferences' })
    expect(store.source.getSnapshot()).toBe(first)
    let calls = 0
    const unsubscribe = store.source.subscribe(() => { calls += 1 })
    store.open()
    expect(calls).toBe(1)
    expect(store.source.getSnapshot()).toEqual({ open: true, destination: 'preferences' })
    const reopened = store.source.getSnapshot()
    store.open()
    expect(store.source.getSnapshot()).toBe(reopened)
    expect(calls).toBe(1)
    store.select('tiers')
    expect(store.source.getSnapshot()).toEqual({ open: true, destination: 'tiers' })
    store.close()
    expect(store.source.getSnapshot()).toEqual({ open: false, destination: 'tiers' })
    expect(other.source.getSnapshot()).toEqual({ open: false, destination: 'appearance' })
    unsubscribe()
    store.open('memory')
    expect(calls).toBe(3)
  })
})

describe('legacy main settings route', () => {
  it('still renders the settings content and every old section without a dialog', () => {
    const pageProps = {
      ...face,
      t: (key: keyof typeof zh): string => zh[key],
    } as never as SettingsPageProps
    render(<SettingsPage {...pageProps} />)
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByRole('heading', { level: 1, name: '设置' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '创作偏好' })).toBeTruthy()
    expect(screen.getByRole('checkbox')).toBeTruthy()
    const nav = screen.getByRole('navigation', { name: '设置' })

    fireEvent.click(within(nav).getByRole('button', { name: /服务连接/ }))
    expect(screen.getByRole('heading', { level: 2, name: '服务连接' })).toBeTruthy()
    expect(screen.getByPlaceholderText('sk-...')).toBeTruthy()

    fireEvent.click(within(nav).getByRole('button', { name: /外观/ }))
    expect(screen.getByRole('heading', { level: 2, name: '外观' })).toBeTruthy()
    expect(screen.getByText(zh['settings.fontFamily'])).toBeTruthy()
    expect(screen.queryByText(zh['settings.language'])).toBeNull()
    expect(screen.queryByText(/作品数/u)).toBeNull()
    expect(screen.queryByText(/自动保存/u)).toBeNull()

    fireEvent.click(within(nav).getByRole('button', { name: new RegExp(zh['settings.destination.general']) }))
    expect(screen.getByRole('heading', { level: 2, name: zh['settings.destination.general'] })).toBeTruthy()
    expect(screen.getByText(zh['settings.language'])).toBeTruthy()

    fireEvent.click(within(nav).getByRole('button', { name: /通知与快捷键/ }))
    expect(screen.getByRole('heading', { level: 2, name: '通知与快捷键' })).toBeTruthy()
    expect(screen.getByText('命令快捷键')).toBeTruthy()
    expect(screen.getByText('定时任务')).toBeTruthy()

    fireEvent.click(within(nav).getByRole('button', { name: /扩展与能力/ }))
    expect(screen.getByRole('heading', { level: 2, name: '扩展与能力' })).toBeTruthy()
    expect(screen.getAllByText('本地 Skill').length).toBeGreaterThan(0)
  })

  it('blocks switching while the connections form holds an unsubmitted credential draft', async () => {
    const pageProps = {
      ...face,
      t: (key: keyof typeof zh): string => zh[key],
    } as never as SettingsPageProps
    render(<SettingsPage {...pageProps} />)
    const nav = screen.getByRole('navigation', { name: '设置' })
    fireEvent.click(within(nav).getByRole('button', { name: /服务连接/ }))
    const keyInput = screen.getByPlaceholderText('sk-...')
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    fireEvent.change(keyInput, { target: { value: 'sk-synthetic-draft-not-a-real-key' } })
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    expect(await screen.findByText(zh['settings.switchDraftBlocked'])).toBeTruthy()
  })
})
