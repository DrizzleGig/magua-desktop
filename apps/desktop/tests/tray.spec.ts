import type { MenuItemConstructorOptions } from 'electron'
import { afterEach, expect, it, vi } from 'vitest'
import { resolveDesktopLocale } from '../src/locale.ts'
import { DesktopTray } from '../src/tray.ts'

const native = await vi.hoisted(async () => {
  const { EventEmitter } = await import('node:events')
  const trays: FakeTray[] = []
  class FakeTray extends EventEmitter {
    readonly setToolTip = vi.fn()
    readonly setContextMenu = vi.fn()
    readonly destroy = vi.fn()
    constructor(readonly image: unknown) { super(); trays.push(this) }
  }
  const menus: MenuItemConstructorOptions[][] = []
  return {
    trays, FakeTray, menus,
    createFromPath: vi.fn((path: string) => ({ path })),
    buildFromTemplate: vi.fn((template: MenuItemConstructorOptions[]) => { menus.push(template); return { template } }),
  }
})
vi.mock('electron', () => ({
  Tray: native.FakeTray,
  nativeImage: { createFromPath: native.createFromPath },
  Menu: { buildFromTemplate: native.buildFromTemplate },
}))

afterEach(() => { native.trays.length = 0; native.menus.length = 0; vi.clearAllMocks() })

function setup(locale = 'en') {
  let current = resolveDesktopLocale(locale)
  const open = vi.fn()
  const quit = vi.fn()
  const tray = new DesktopTray({ iconPath: 'C:/app/resources/tray.ico', locale: () => current, open, quit })
  return { tray, open, quit, native: native.trays[0]!, setLocale: (next: string) => { current = resolveDesktopLocale(next) } }
}

function labels(menu: MenuItemConstructorOptions[]): (string | undefined)[] {
  return menu.map(item => item.type === 'separator' ? 'separator' : item.label)
}

it('shows the application icon with its name as the tooltip and an Open / Quit menu', () => {
  const f = setup()
  expect(native.createFromPath).toHaveBeenCalledWith('C:/app/resources/tray.ico')
  expect(f.native.image).toEqual({ path: 'C:/app/resources/tray.ico' })
  expect(f.native.setToolTip).toHaveBeenCalledWith('Magua')
  expect(labels(native.menus[0]!)).toEqual(['Open Magua', 'separator', 'Quit Magua'])
  expect(f.native.setContextMenu).toHaveBeenCalledWith({ template: native.menus[0] })
})

it('opens the window on a single click and routes menu entries to the open and quit actions', () => {
  const f = setup()
  f.native.emit('click')
  expect(f.open).toHaveBeenCalledOnce()
  const menu = native.menus[0]!
  ;(menu[0] as { click: () => void }).click()
  ;(menu[2] as { click: () => void }).click()
  expect(f.open).toHaveBeenCalledTimes(2)
  expect(f.quit).toHaveBeenCalledOnce()
})

it('relabels the menu in the current locale and ignores relabel after disposal', () => {
  const f = setup()
  f.setLocale('zh')
  f.tray.relabel()
  expect(labels(native.menus[1]!)).toEqual(['打开 Magua', 'separator', '退出 Magua'])
  f.tray.dispose()
  f.tray.dispose()
  expect(f.native.destroy).toHaveBeenCalledOnce()
  f.tray.relabel()
  expect(native.menus).toHaveLength(2)
})

it('offers explicit read-only access to the other workspaces', () => {
  const read = vi.fn()
  new DesktopTray({
    iconPath: 'C:/app/resources/tray.ico',
    locale: () => resolveDesktopLocale('en'),
    open: vi.fn(),
    quit: vi.fn(),
    workspaces: () => [
      { id: 'ws-novel', label: 'novel', active: true },
      { id: 'ws-fanfic', label: 'fanfic', active: false },
    ],
    readWorkspaceFile: read,
  })
  const menu = native.menus[0]!
  const item = menu.find(entry => entry.label === 'Read another workspace') as {
    submenu: { label?: string; click?: () => void }[]
  }
  expect(item.submenu.map(entry => entry.label)).toEqual(['fanfic'])
  item.submenu[0]?.click?.()
  expect(read).toHaveBeenCalledWith('ws-fanfic')
})

it('routes the migration preview and ledger entries', () => {
  const preview = vi.fn()
  const ledger = vi.fn()
  new DesktopTray({
    iconPath: 'C:/app/resources/tray.ico',
    locale: () => resolveDesktopLocale('zh'),
    open: vi.fn(),
    quit: vi.fn(),
    previewMigration: preview,
    showMigrationLedger: ledger,
  })
  const menu = native.menus[0]!
  const previewItem = menu.find(entry => entry.label === '迁移预演…') as { click: () => void }
  const ledgerItem = menu.find(entry => entry.label === '迁移账本…') as { click: () => void }
  previewItem.click()
  ledgerItem.click()
  expect(preview).toHaveBeenCalledOnce()
  expect(ledger).toHaveBeenCalledOnce()
})

it('routes the fixed references entry', () => {
  const show = vi.fn()
  new DesktopTray({
    iconPath: 'C:/app/resources/tray.ico',
    locale: () => resolveDesktopLocale('zh'),
    open: vi.fn(),
    quit: vi.fn(),
    showFixedReferences: show,
  })
  const menu = native.menus[0]!
  const item = menu.find(entry => entry.label === '固定引用') as { click: () => void }
  item.click()
  expect(show).toHaveBeenCalledOnce()
})
