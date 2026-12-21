/** Windows system tray: the always-present way back to a hidden window and the explicit quit entry. */

import { Menu, nativeImage, Tray } from 'electron'
import type { MenuItemConstructorOptions } from 'electron'
import type { DesktopLocale } from './locale.ts'
import type { WorkspaceMenuItem } from './workspace-runtime.ts'

/** Main-process actions the tray triggers; both run the same paths as the window and application menu. */
export interface DesktopTrayOptions {
  /** Multi-size ICO rendered by `scripts/render-tray-icon.ts`; Windows picks the bitmap for the display scale. */
  readonly iconPath: string
  readonly locale: () => DesktopLocale
  /** Show and focus the primary window. */
  readonly open: () => void
  /** Request quit through the same confirmation as every other quit entry. */
  readonly quit: () => void
  /** Workspaces available to switch to; empty or absent hides the submenu. */
  readonly workspaces?: () => readonly WorkspaceMenuItem[]
  /** Persist the target workspace and restart into it. */
  readonly activateWorkspace?: (workspaceId: string) => void
  /** Explicitly open one read-only file from another workspace. */
  readonly readWorkspaceFile?: (workspaceId: string) => void
  /** Preview importing one user-selected directory into the active workspace. */
  readonly previewMigration?: () => void
  /** Show the recorded migration-preview ledger. */
  readonly showMigrationLedger?: () => void
  /** Show and revoke fixed cross-workspace references of the active workspace. */
  readonly showFixedReferences?: () => void
}

/** Tray icon present for the whole run, not only while the window is hidden. */
export class DesktopTray {
  private tray: Tray | undefined

  /** @param options - Icon path, locale reader, and the open and quit actions. */
  constructor(private readonly options: DesktopTrayOptions) {
    const tray = new Tray(nativeImage.createFromPath(options.iconPath))
    this.tray = tray
    tray.on('click', () => { options.open() })
    this.relabel()
  }

  /** Rebuild the tooltip and context menu in the current locale. */
  relabel(): void {
    const tray = this.tray
    if (tray === undefined) return
    const { messages } = this.options.locale()
    tray.setToolTip(messages.aboutProduct)
    const workspaces = this.options.workspaces?.() ?? []
    const items: MenuItemConstructorOptions[] = [
      { label: messages.openApplication, click: () => { this.options.open() } },
    ]
    if (workspaces.length > 0) {
      items.push({ type: 'separator' }, {
        label: messages.workspaceMenu,
        submenu: workspaces.map(workspace => ({
          label: workspace.label,
          type: 'checkbox' as const,
          checked: workspace.active,
          click: () => { this.options.activateWorkspace?.(workspace.id) },
        })),
      })
      const others = workspaces.filter(workspace => !workspace.active)
      if (others.length > 0 && this.options.readWorkspaceFile !== undefined) {
        items.push({
          label: messages.readOtherWorkspace,
          submenu: others.map(workspace => ({
            label: workspace.label,
            click: () => { this.options.readWorkspaceFile?.(workspace.id) },
          })),
        })
      }
    }
    if (this.options.previewMigration !== undefined) {
      items.push({ type: 'separator' }, { label: messages.migrationPreview, click: () => { this.options.previewMigration?.() } })
      if (this.options.showMigrationLedger !== undefined) {
        items.push({ label: messages.migrationLedger, click: () => { this.options.showMigrationLedger?.() } })
      }
    }
    if (this.options.showFixedReferences !== undefined) {
      items.push({ type: 'separator' }, {
        label: messages.fixedReferences,
        click: () => { this.options.showFixedReferences?.() },
      })
    }
    items.push({ type: 'separator' }, { label: messages.quitApplication, click: () => { this.options.quit() } })
    tray.setContextMenu(Menu.buildFromTemplate(items))
  }

  /** Remove the icon; called once the quit is confirmed so no dead icon outlives the process. */
  dispose(): void {
    const tray = this.tray
    this.tray = undefined
    tray?.destroy()
  }
}
