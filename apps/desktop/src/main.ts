/** Electron shell: desktop project ownership, custom protocol, windows, and lifecycle. */

import { MacAccountTransition, openMacProfile, switchFromMacChat, type MacOpenIssue } from './mac-account-lifecycle.ts'
import { macAccountId } from './mac-workspace-command.ts'
import { trialCopy, type TrialCopy } from './workspace-trial.ts'
import { installFileActions } from './file-actions.ts'
import { configurationFailure, channelSaveFailure, configurationMessage } from './update-configuration.ts'
import type { DesktopChannelState, DesktopChannelChangeResult } from '@deepseek-ai/dsh-client-ui-settings-general/types'
import { DesktopUpdateSettings, type DesktopUpdateConfigVersion } from './update-settings.ts'
import { isDesktopUpdateChannel } from './settings-file.ts'
import type { ProductEventMap, ProductEvent } from '@deepseek-ai/dsh-client-product-analytics/types'
import { WINDOWS_TITLEBAR_HEIGHT } from './windows-layout.ts'
import { access, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, unlinkSync } from 'node:fs'
import { basename, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  app,
  BrowserWindow,
  clipboard,
  dialog,
  ipcMain,
  Menu,
  powerMonitor,
  safeStorage,
  nativeImage,
  nativeTheme,
  protocol,
  session,
  shell,
  type IpcMainEvent,
  type IpcMainInvokeEvent,
  type MenuItemConstructorOptions,
  type Session,
} from 'electron'
import { resolveDesktopPaths } from './paths.ts'
import { DesktopProjectManager } from './project-manager.ts'
import {
  createDesktopSharedTextures,
  type DesktopSharedTextureHostBinding,
} from './shared-texture/main.ts'
import { DesktopHostFatalError, DesktopHostProcess, DesktopHostUncleanExitError } from './host-process.ts'
import type { DesktopHostProcessOptions, DesktopHostReady } from './host-process.ts'
import { copySeed, exportSnapshot, importSnapshot, macSnapshotSource, manageCopy, restoreSnapshot, snapshots, takeSnapshot, verifySnapshot } from './workspace-snapshots.ts'
import { bootstrapWorkspaces } from './workspace-bootstrap.ts'
import { assertCreativeWorkspacePluginsDisabled } from './workspace-plugin-guard.ts'
import {
  applyWorkspaceReadFences, fenceRendererStorage, loadWorkspaceFenceModule, reverifyWorkspaceReadFences,
} from './workspace-read-fence.ts'
import { assertWorkspaceDataRootCoverage } from './workspace-data-roots.ts'
import { resolveHostLauncherEntry, workspaceHostIsolation } from './workspace-host-isolation.ts'
import { resolveWorkspaceElectronPaths, stableWindowsWorkspaceEnvironment } from './workspace-electron-paths.ts'
import { appendCrossModeReadAudit, loadCrossModeReadAudit } from './workspace-read-audit.ts'
import { copyConfirmedCrossModeFile } from './workspace-cross-mode-copy.ts'
import {
  createConfirmedCrossModeReference, listCrossModeReferences, readCrossModeReferencePreview,
  revokeCrossModeReference,
} from './workspace-cross-mode-reference.ts'
import { pathInsideRoot } from './workspace-read-path.ts'
import { workspaceSessionPartition } from './workspace-session.ts'
import { parseWorkspaceDrainResult, sameDrainRevision, type WorkspaceDrainResult } from './workspace-drain.ts'
import { commitWorkspaceSwitch } from './workspace-switch-commit.ts'
import {
  createDesktopWorkspaceRuntimeFactory,
  ensureWorkspaceDocumentsDirectory,
  ensureWorkspaceHostIdentity,
  ensureWorkspaceNovelLibrary,
  ensureWorkspaceReadFence,
  ensureWorkspaceSandboxFence,
  prepareWorkspaceHostTemp,
  resolveDesktopWorkspacePaths,
  workspaceMenuEntries,
} from './workspace-runtime.ts'
import type { DesktopWorkspacePaths } from './workspace-runtime.ts'
import { DesktopWorkspaceBackend } from './workspace-backend.ts'
import { loadMigrationLedger, migrationPreviewDetails, previewDirectoryMigration } from './workspace-migration.ts'
import { createHash } from 'node:crypto'
import { workshopMessage, type Delivery } from '@magua/workspace-core/tool-transfer'
import { authorizeCrossMode, presetForMode, WorkspaceRuntimeManager } from '@magua/workspace-core'
import type { WorkspaceManifest } from '@magua/workspace-core'
import { DesktopPlatformView, PLATFORM_IPC, platformBounds } from './platform-view.ts'
import type { PlatformSession } from '@deepseek-ai/dsh-deepseek-account'
import { installDesktopFileDrag } from './file-drag.ts'
// Electron opens its cache before app.whenReady; a late setPath cannot move it.
// Electron reads productName from the packaged manifest before creating any session.
const packagedWindows = app.isPackaged && process.platform === 'win32'
const packagedMac = app.isPackaged && process.platform === 'darwin'

// Emit only fixed phase names and clock readings on disposable Mac CI runs.
const traceMacStart = packagedMac && process.env.GITHUB_ACTIONS === 'true' && process.env.MAGUA_MAC_STARTUP_TRACE === '1'
function markMacStart(phase: string): void {
  if (traceMacStart) console.log('MAGUA_START', phase, Date.now())
}
markMacStart('module')
const dataName = packagedMac ? 'Magua Mac 2 Preview' : packagedWindows ? (app.getName?.() === 'Magua Desktop' ? 'Magua Desktop' : 'Magua Preview') : 'Magua'
const maguaProtocol = packagedMac ? 'magua-mac-preview' : process.platform !== 'win32' ? 'magua' : dataName === 'Magua Desktop' ? 'magua-desktop' : 'magua-preview'
const defaultUserData = join(app.getPath('appData'), dataName, 'desktop')
const stableWindows = dataName === 'Magua Desktop'
const previewAccount = packagedMac || (packagedWindows && !stableWindows)
const accountDirectory = join(app.getPath('appData'), dataName + ' Accounts')
function selectedAccount(): string | undefined {
  if (!previewAccount) return
  const file = join(accountDirectory, 'active.json')
  if (packagedMac) return macAccountId(file)
  if (!existsSync(file)) return
  const record: unknown = JSON.parse(readFileSync(file, 'utf8'))
  if (typeof record !== 'object' || record === null || !('uid' in record)) return
  if (typeof record.uid !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(record.uid)) throw new Error('Invalid desktop profile')
  return record.uid
}
// Chromium's storage partition must be fixed before ready. A damaged account
// selector never authorizes starting a workspace or its Host.
function launchProfile(): { id?: string, unreadable?: true } {
  try {
    const id = selectedAccount()
    return id ? { id } : {}
  } catch (error) {
    if (!previewAccount) throw error
    return { unreadable: true }
  }
}
const initialProfile = launchProfile()
const accountId = initialProfile.id
type AccountCall = (action: string, payload?: unknown) => Promise<unknown>
type FriendQuitGuard = (freeze: boolean) => Promise<boolean>
type FriendView = (owner: BrowserWindow, directory: string, session: AccountCall, active: () => boolean,
  onQuitGuard?: (guard: FriendQuitGuard) => void) => Promise<string>
const launchWorkspaceEnv: import('./workspace-electron-paths.ts').WorkspaceElectronEnvironment = accountId
  ? { MAGUA_WORKSPACE_ROOT: join(accountDirectory,accountId,'registry') }
  : stableWindows ? stableWindowsWorkspaceEnvironment(app.getPath('appData'))
    : packagedMac ? { MAGUA_WORKSPACE_ROOT: join(app.getPath('appData'), dataName, 'registry') }
      : packagedWindows ? { MAGUA_WORKSPACE_ROOT: existsSync(join(app.getPath('appData'), dataName, 'workspace-registry.json'))
        ? join(app.getPath('appData'), dataName)
        : join(app.getPath('appData'), dataName, 'registry') } : process.env
const workspaceElectronPaths = resolveWorkspaceElectronPaths({
  appDataPath: app.getPath('appData'),
  env: launchWorkspaceEnv,
})
const workspaceStartup = workspaceElectronPaths.startup
if (workspaceElectronPaths.userData !== undefined) mkdirSync(workspaceElectronPaths.userData, { recursive: true })
app.setPath('userData', workspaceElectronPaths.userData ?? defaultUserData)
// Renderer partitions are process-wide state: keep them in one stable root
// beside the registry instead of the startup workspace's userData. The legacy
// partitions are moved there after the ACL fence is applied (see main()).
if (workspaceElectronPaths.rendererStorage !== undefined) {
  mkdirSync(workspaceElectronPaths.rendererStorage, { recursive: true })
  app.setPath('sessionData', workspaceElectronPaths.rendererStorage)
}

import { installDesktopDirectoryPicker } from './directory-picker.ts'
import { installMicrophonePermissions } from './microphone-permissions.ts'
import { DesktopBackendController } from './backend-controller.ts'
import type { DesktopBackendHost } from './backend-controller.ts'
import { DESKTOP_IPC, SCHEME, assertDesktopSender, type DesktopUpdateState } from './ipc.ts'
import { readDeviceInfo } from './device-info.ts'
import { desktopUpdateReadyConfirmation, formatDesktopMessage, resolveDesktopLocale, resolveDesktopStartupLocale } from './locale.ts'
import type { DesktopMessages } from './locale.ts'
import { claimDesktopSingleInstance } from './single-instance.ts'
import { DesktopUpdateCoordinator } from './update-coordinator.ts'
import { prepareDesktopUpdateWindow } from './update-window.ts'
import { DesktopCommandManager } from './command-management.ts'
import { serveWebDocument, forwardWebRequest, removeLegacyHostCookies } from './web-document.ts'
import { DesktopFatalRecovery } from './fatal-recovery.ts'
import { handleWorkspaceHostFailure } from './workspace-host-failure.ts'
import { resolveRecoveryProfileTarget } from './recovery-profile.ts'
import {
  mergeQuitInspections,
  mergeTaskActivity,
  WorkspaceOperationGate,
} from './workspace-lifecycle.ts'
import { pruneCrashReports, RendererConsoleTail, writeCrashReport, type CrashReportSource } from './crash-report.ts'
import { OperationJournal } from './operation-journal.ts'
import { runOperationReportJob, type OperationReportJobResult } from './operation-report-job.ts'
import { openWelcomeWindow } from './welcome-window.ts'
import { WELCOME_IPC, needsWelcome, type WelcomeNotice } from './welcome-api.ts'
import { connectDesktopWelcome, type DesktopWelcomeBackend } from './welcome-backend.ts'
import { DesktopUpdateJournal } from './update-journal.ts'
import { DesktopUpdatePreparationError } from './update-error.ts'
import { DesktopUpdateSchedule, resolveDesktopUpdateScheduleConfig } from './update-schedule.ts'
import { desktopUpdateErrorSummary, presentDesktopUpdate } from './update-presentation.ts'
import { desktopErrorState } from './startup-error.ts'
import { readDesktopLoginShellEnvironment, resolveDesktopLoginShellConfig } from './login-shell-environment.ts'
import { DesktopMandatoryUpdatePolicy, resolveDesktopPolicyConfig, type DesktopPolicyState } from './mandatory-update-policy.ts'
import { desktopClientMetadata, desktopClientVersion } from './client-metadata.ts'
import { DesktopMandatoryUpdateWindow } from './mandatory-update-window.ts'
import { DesktopPolicyTestAuth } from './policy-test-auth.ts'
import { readDesktopSettings } from './settings.ts'
import { readDesktopLocaleCache, writeDesktopLocaleCache } from './locale-cache.ts'
import { DesktopUpdateDialog, type UpdateDialogOptions } from './update-dialog.ts'
import { maguaIdentity, assertMaguaRuntime, MAGUA_STABLE_PRODUCT, MAGUA_MAC_PREVIEW } from './release.ts'
import { readDesktopRuntime } from './runtime-tree.ts'
import { DesktopBrowserGuests } from './browser-guests.ts'
import { installDesktopShortcuts } from './keyboard.ts'
import { DesktopUpdateOverlays } from './update-overlay.ts'
import { DesktopQuitConfirmation } from './quit-confirmation.ts'
import { DesktopTray } from './tray.ts'
import { DesktopBackgroundNotice } from './background-notice.ts'
import { showFixedReferencesDialog } from './fixed-reference-dialog.ts'
import { GlobalPreferenceStore, globalPreferencesPath } from './global-preferences.ts'

let focusPrimaryWindow = (): void => {}
let stopForRecovery = async (): Promise<void> => { await stopOperationReports() }
let shuttingDown = false
/** Active workspace profile for fatal-recovery plugin disabling. */
let recoveryWorkspace: { readonly workspaceId: string; readonly profile: string } | undefined
/**
 * Set by quit entries that must not ask: crash recovery exit and restart, and the
 * development restart command. The installer handoff has its own before-quit branch.
 */
let skipQuitConfirmation = false
let windowsLanguage: string | undefined = readDesktopLocaleCache(app.getPath('userData'))
/**
 * Whether the backend has reached ready: false until the first ready, back to
 * false when a restart returns it to starting, frozen during shutdown so a
 * failure while tearing down a ready backend still reads as `running`.
 */
let backendReady = false
/** Error-level console output of the primary window, attached to crash reports. */
const rendererConsole = new RendererConsoleTail()

// Platform-conventional logs directory (macOS ~/Library/Logs/<name>, otherwise under userData);
// set before ready so the first fatal report already resolves under it.
app.setAppLogsPath()

function currentDesktopLocale(): ReturnType<typeof resolveDesktopLocale> {
  return resolveDesktopLocale(windowsLanguage ?? app.getLocale())
}
/** Quit without the task confirmation; the caller has already decided the application must stop. */
function quitWithoutConfirmation(): void {
  skipQuitConfirmation = true
  app.quit()
}
const recovery = new DesktopFatalRecovery({
  messages: () => currentDesktopLocale().messages,
  show: options => dialog.showMessageBox(options),
  stop: () => { shuttingDown = true; return stopForRecovery() },
  disablePlugins: async () => {
    const target = resolveRecoveryProfileTarget(recoveryWorkspace, resolveDesktopPaths())
    const manager = new DesktopProjectManager({ profile: target.profile, lock: target.lock }, runtimeResources())
    const backupPath = await manager.disableAllPlugins()
    console.info('Desktop profile recovery completed:', {
      profilePatchBackup: backupPath ?? null,
      homePatch: 'unchanged',
      ...(target.workspaceId === undefined ? {} : { workspaceId: target.workspaceId, profile: target.profile }),
    })
  },
  exit: () => { quitWithoutConfirmation() },
  restart: () => { app.relaunch(); quitWithoutConfirmation() },
  writeReport: (error, source) => persistCrashReport(error, source),
  revealReport: async (path) => { await access(path); shell.showItemInFolder(path) },
})

let operationJournal: OperationJournal | undefined
let operationReportJob: Promise<OperationReportJobResult> | undefined
let operationReportAbort: AbortController | undefined
let operationReportsStopping = false
let operationReportStop: Promise<void> | undefined

/** Bound application shutdown waiting without claiming that an unresponsive Worker has exited. */
function stopOperationReports(): Promise<void> {
  operationReportStop ??= waitForOperationReports()
  return operationReportStop
}

async function waitForOperationReports(): Promise<void> {
  operationReportsStopping = true
  operationReportAbort?.abort()
  const job = operationReportJob
  if (job === undefined) return
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const exited = await Promise.race([job.then(() => true), new Promise<false>((resolve) => {
      timer = setTimeout(() => { resolve(false) }, 500)
    })])
    if (!exited) console.error('dsh desktop: operation report Worker has not exited; continuing shutdown')
  } finally { clearTimeout(timer) }
}

function persistCrashReport(error: unknown, source: CrashReportSource): Promise<string | undefined> {
  const directory = app.getPath('logs')
  const report = writeCrashReport(directory, {
    operationHistoryPlanned: !shuttingDown && !operationReportsStopping,
    source,
    phase: backendReady ? 'running' : 'startup',
    error,
    ...(error instanceof DesktopHostFatalError && error.diagnostic !== undefined ? { hostDiagnostic: error.diagnostic } : {}),
    rendererConsole: rendererConsole.snapshot(),
    app: {
      name: app.name, version: app.getVersion(), platform: process.platform, arch: process.arch,
      electron: process.versions.electron, node: process.versions.node, locale: currentDesktopLocale().id,
    },
    time: new Date(),
  })
  void report.then((path) => {
    if (path !== undefined && operationReportJob === undefined && !shuttingDown && !operationReportsStopping) {
      operationReportAbort = new AbortController()
      operationReportJob = runOperationReportJob({ reportPath: path, directory: join(app.getPath('userData'), 'plugin-operations'),
        limits: { bytes: 64 * 1024, recordBytes: 4096, records: 100, outputBytes: 64 * 1024 },
        journal: operationJournal?.status() ?? null,
      }, { timeoutMs: 500, cancellationGraceMs: 100 }, operationReportAbort.signal)
      void operationReportJob.finally(() => { operationReportJob = undefined; operationReportAbort = undefined })
    }
  }).catch((_error: unknown) => { /* Basic persistence failure is owned by fatal recovery. */ })
  return report
}

function reportFatal(error: unknown, source: CrashReportSource): void {
  console.error(error)
  if (shuttingDown) {
    // No dialog during shutdown, but the report still records what failed on the way out.
    void persistCrashReport(error, source)
    return
  }
  void recovery.report(error, source).catch(async (failure: unknown) => {
    console.error(failure)
    shuttingDown = true
    await stopOperationReports()
    app.exit(1)
  })
}

protocol.registerSchemesAsPrivileged([{
  scheme: SCHEME,
  privileges: {
    standard: true,
    secure: true,
    supportFetchAPI: true,
    corsEnabled: true,
    stream: true,
    codeCache: true,
  },
}])

interface RuntimeResources {
  readonly frameReceiverPath: string
  readonly nodeBin: string
  readonly node: string
  readonly pnpm: string
  readonly dsh: string
}

function runtimeResources(): RuntimeResources {
  const development = !app.isPackaged
  const node = process.execPath
  const nodeBin = development ? join(app.getAppPath(), 'scripts', 'node-bin') : join(process.resourcesPath, 'runtime', 'bin')
  const pnpm = (development ? process.env.DSH_DESKTOP_PNPM_ENTRY : undefined)
    ?? (development ? join(app.getAppPath(), 'node_modules', 'pnpm', 'bin', 'pnpm.mjs')
      : join(process.resourcesPath, 'runtime', 'primary-runtime', 'dependencies', 'pnpm', 'bin', 'pnpm.mjs'))
  const dsh = (development ? process.env.DSH_DESKTOP_DSH_DIR : undefined)
    ?? (development ? join(app.getAppPath(), '.desktop-build', 'development', 'project') : join(app.getAppPath(), 'dsh'))
  const nativeRoot = development ? app.getAppPath() : join(process.resourcesPath, 'app.asar.unpacked')
  const frameReceiverPath = join(nativeRoot, 'lib', 'native', `${process.platform}-${process.arch}`, 'frame-forwarding.node')
  return { node, nodeBin, pnpm, dsh, frameReceiverPath }
}

function developmentPrimaryRuntime(): string {
  const directory = process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR
  if (directory === undefined || directory === '') {
    throw new Error('dsh desktop: DSH_DESKTOP_PRIMARY_RUNTIME_DIR is required for an unpackaged launch')
  }
  return directory
}

function developmentHostInspectPort(enabled: boolean): number | undefined {
  const configured = process.env.DSH_DESKTOP_HOST_INSPECT_PORT
  if (!enabled || configured === undefined || configured === '') return undefined
  const port = Number(configured)
  if (!Number.isSafeInteger(port) || port < 1 || port > 65_535) {
    throw new Error('dsh desktop: DSH_DESKTOP_HOST_INSPECT_PORT must be an integer from 1 through 65535')
  }
  return port
}

/**
 * Opaque chrome fallback matching the built-in sidebar palette (the resolved
 * `--dsw-static-neutral-bluish-900` / `-50` tokens). An approximation for
 * custom themes: Windows captions use the renderer's measured palette over
 * windowsAppearance IPC. The Windows workspace base stays opaque and follows
 * the effective light/dark theme; macOS uses it only while minimized or hidden.
 * @returns the sidebar fill hex for the effective application color scheme.
 */
function chromeFallbackFill(): string {
  return nativeTheme.shouldUseDarkColors ? '#1b1b1c' : '#f9fafb'
}

/**
 * Add the effective Desktop palette to a Platform authorization URL so the
 * login page opens in the application's theme. `system` resolves through
 * `nativeTheme.shouldUseDarkColors`, which follows the theme source the
 * application preload publishes.
 * @param authorizeUrl - validated Platform authorization URL.
 * @returns the authorization URL carrying `theme=light` or `theme=dark`.
 */
function platformLoginUrl(authorizeUrl: string): string {
  const url = new URL(authorizeUrl)
  url.searchParams.set('theme', nativeTheme.shouldUseDarkColors ? 'dark' : 'light')
  return url.href
}

function createWindow(
  preload: string, show = false, primary = false, partition?: string,
  updates = false, identity?: { version: string; runtime: string },
): BrowserWindow {
  const window = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 520,
    minHeight: 600,
    show,
    ...(process.platform === 'win32' && primary ? {
      backgroundColor: chromeFallbackFill(),
      titleBarStyle: 'hidden' as const,
      titleBarOverlay: { height: WINDOWS_TITLEBAR_HEIGHT, color: chromeFallbackFill(),
        symbolColor: nativeTheme.shouldUseDarkColors ? '#f9fafb' : '#0f1115' },
    } : {}),
    // hiddenInset places traffic lights inside the sidebar; sidebar vibrancy
    // needs a transparent window background to show through the page.
    ...(process.platform === 'darwin' ? {
      titleBarStyle: 'hiddenInset' as const,
      trafficLightPosition: { x: 16, y: 18 },
      vibrancy: 'sidebar' as const,
      // 'active' keeps the vibrancy material stable when the window blurs;
      // 'followWindow' washes the sidebar out behind an unfocused window.
      visualEffectState: 'active' as const,
      backgroundColor: '#00000000',
      // A click on an inactive window also reaches the page, so one click
      // both activates the window and performs the clicked action.
      acceptFirstMouse: true,
    } : {}),
    webPreferences: {
      preload,
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      webviewTag: primary,
      additionalArguments: [
        ...(updates ? ['--magua-mandatory-overlay'] : []),
        ...(identity ? ['--magua-version=' + identity.version, '--magua-runtime=' + identity.runtime] : []),
      ],
      devTools: true,
      ...(partition === undefined ? {} : { partition }),
    },
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (['http:', 'https:'].includes(new URL(url).protocol)) void shell.openExternal(url)
    return { action: 'deny' }
  })
  if (process.platform === 'darwin' || process.platform === 'win32') {
    // Fullscreen hides native window controls; overlays drop their caption clearance.
    const sendFullscreen = (): void => {
      if (!window.isDestroyed()) window.webContents.send(DESKTOP_IPC.windowFullscreen, window.isFullScreen())
    }
    window.on('enter-full-screen', sendFullscreen)
    window.on('leave-full-screen', sendFullscreen)
    // Reloads and navigations re-register the preload listener; resend the
    // current state so a fullscreen reload does not fall back to windowed CSS.
    window.webContents.on('did-finish-load', sendFullscreen)
  }
  if (process.platform === 'win32' && primary) {
    const updateBackground = (): void => {
      if (!window.isDestroyed()) window.setBackgroundColor(chromeFallbackFill())
    }
    nativeTheme.on('updated', updateBackground)
    window.once('closed', () => { nativeTheme.removeListener('updated', updateBackground) })
  }
  if (process.platform === 'darwin') {
    // Deminiaturize reattaches the NSVisualEffectView material late
    // (electron/electron#25368), so a transparent window shows the desktop
    // through the sidebar until then. Paint an opaque base while minimized or
    // hidden so the deminiaturize animation and the reattachment gap show a
    // solid fill; restoring flips back, and the null -> 'sidebar' transition
    // forces the material to reattach.
    const applyBackdrop = (): void => {
      if (window.isDestroyed()) return
      if (window.isMinimized() || !window.isVisible()) {
        window.setVibrancy(null)
        window.setBackgroundColor(chromeFallbackFill())
      } else {
        window.setVibrancy('sidebar')
        window.setBackgroundColor('#00000000')
      }
    }
    window.on('minimize', applyBackdrop)
    window.on('hide', applyBackdrop)
    window.on('restore', applyBackdrop)
    window.on('show', applyBackdrop)
  }
  window.webContents.on('context-menu', (_event, { isEditable, selectionText, editFlags }) => {
    const items: MenuItemConstructorOptions[] = []
    if (isEditable) {
      items.push(
        { role: 'undo', enabled: editFlags.canUndo },
        { role: 'redo', enabled: editFlags.canRedo },
        { type: 'separator' },
        { role: 'cut', enabled: editFlags.canCut },
        { role: 'copy', enabled: editFlags.canCopy },
        { role: 'paste', enabled: editFlags.canPaste },
        { type: 'separator' },
        { role: 'selectAll', enabled: editFlags.canSelectAll },
      )
    } else if (selectionText.length > 0) {
      items.push({ role: 'copy', enabled: editFlags.canCopy })
    }
    // Empty accelerators suppress Electron's default shortcut labels for native roles.
    if (items.length > 0) {
      const messages = currentDesktopLocale().messages
      Menu.buildFromTemplate(items.map(item => ({
        ...item,
        ...(process.platform === 'win32' && item.role !== undefined && item.role in messages
          ? { label: messages[item.role as keyof typeof messages] } : {}),
        accelerator: '',
      }))).popup({ window })
    }
  })
  window.webContents.on('will-navigate', (event, url) => {
    const destination = new URL(url)
    const current = new URL(window.webContents.getURL())
    if (destination.protocol !== `${SCHEME}:`
      && !(destination.protocol === 'http:' && destination.origin === current.origin)) {
      event.preventDefault()
      if (['http:', 'https:'].includes(destination.protocol)) void shell.openExternal(url)
    }
  })
  return window
}

async function main(): Promise<void> {
  markMacStart('ready')
  let account: AccountCall | undefined
  let friendsView: FriendView | undefined
  if (previewAccount) {
    const base = join(process.resourcesPath, 'companion')
    const sessionModule = await import(pathToFileURL(join(base,'account','session.mjs')).href) as {
      desktopSession: (root:string, id:string|undefined, safe:typeof safeStorage, url?:string, platform?:NodeJS.Platform,
        report?: (issue: MacOpenIssue) => void) => Promise<AccountCall|null>
    }
    let opened: AccountCall | null
    if (packagedMac) {
      const profile = await openMacProfile({
        file: join(accountDirectory, 'active.json'), uid: accountId, unreadable: !!initialProfile.unreadable,
        open: report => sessionModule.desktopSession(accountDirectory, accountId, safeStorage, undefined, 'darwin', report),
        show: options => dialog.showMessageBox(options),
      })
      if (profile.kind !== 'opened') {
        if (profile.kind === 'relaunch') app.relaunch()
        app.quit()
        return
      }
      opened = profile.session
    } else {
      opened = initialProfile.unreadable ? null : await sessionModule.desktopSession(accountDirectory,accountId,safeStorage)
    }
    if (!opened) {
      if (packagedWindows) {
        const { response } = await dialog.showMessageBox({
          type: 'warning', buttons: ['重新打开', '退出麻瓜', '移除登录凭据并回到游客'],
          defaultId: 0, cancelId: 1, noLink: true,
          message: '暂时无法打开账号资料',
          detail: '请检查 Windows 安全存储是否可用。' +
            '若登录已过期，可移除登录凭据并回到游客，再登录原账号。书稿和聊天保留在本机。重试和退出都会保留凭据。',
        })
        if (response === 1) { app.quit(); return }
        if (response === 2) {
          try {
            unlinkSync(join(accountDirectory, 'active.json'))
          } catch (error) {
            dialog.showErrorBox('无法移除本机登录凭据', '请检查资料目录的访问权限后重新打开麻瓜。')
            app.quit()
            return
          }
        }
      }
      app.relaunch()
      app.quit()
      return
    }
    account = opened
    const loadFriends = async (): Promise<FriendView> =>
      (await import(pathToFileURL(join(base, 'host.mjs')).href) as { open: FriendView }).open
    // The Mac home screen does not open the isolated chat view.
    friendsView = packagedMac ? async (...args) => (await loadFriends())(...args) : await loadFriends()
  }
  markMacStart('profile')
  const desktopSettings = await readDesktopSettings(app.getPath('userData'))
  void pruneCrashReports(app.getPath('logs'))
  const journalDirectory = process.env.DSH_DESKTOP_UPDATE_JOURNAL_DIR
  const updateJournal = journalDirectory === undefined ? undefined : new DesktopUpdateJournal(journalDirectory, app.getVersion())
  const resources = runtimeResources()
  // Magua owns a private Harness home so a shortcut never opens the user's
  // separately installed DeepSeek Harness profile. A fresh root creates the
  // four workspaces; existing data without a registry stays on the legacy
  // shared path until the author explicitly enables isolated workspaces.
  const maguaDataRoot = join(app.getPath('appData'), dataName)
  const workspaceRoot = workspaceElectronPaths.root
  const workspaceBoot = await bootstrapWorkspaces({
    root: workspaceRoot,
    profileId: 'profile_local',
    syntax: process.platform === 'win32' ? 'win32' : 'posix',
    create: workspaceStartup.create,
    ...(launchWorkspaceEnv.MAGUA_WORKSPACE_ACTIVE === undefined ? {} : { activeId: launchWorkspaceEnv.MAGUA_WORKSPACE_ACTIVE }),
    requireIsolation: packagedWindows || packagedMac,
  })
  assertWorkspaceDataRootCoverage(workspaceBoot.manifests, workspaceRoot)
  // The next full boot validates isolation for newly restored copies before they enter the menu.
  // Archive affects selection only. All copies remain in the ACL and active-task checks.
  markMacStart('registry')
  const bootMenus = new Map(workspaceBoot.manifests.map(m=>[m.workspaceId,m] as const))
  const selectable = () => [...bootMenus.values()].filter(m=>m.status !== 'disabled')
  let activeWorkspace = workspaceBoot.active
  let workspacePaths = activeWorkspace === undefined ? undefined : resolveDesktopWorkspacePaths(workspaceRoot, activeWorkspace)
  recoveryWorkspace = activeWorkspace === undefined || workspacePaths === undefined
    ? undefined
    : { workspaceId: activeWorkspace.workspaceId, profile: workspacePaths.profile }
  let forbiddenReadRoots = activeWorkspace === undefined ? [] : workspaceBoot.manifests
    .filter(manifest => manifest.workspaceId !== activeWorkspace?.workspaceId)
    .map(manifest => join(workspaceRoot, 'workspaces', manifest.workspaceId))
  // Fail-closed before the first Host starts: every workspace root denies the
  // other workspaces' fence SIDs, so a shell child carrying only its own fence
  // SID cannot read or write a sibling. Non-Windows hosts skip this entirely.
  const workspaceFenceModule = process.platform !== 'win32' || activeWorkspace === undefined
    ? undefined
    : await loadWorkspaceFenceModule(resources.dsh)
  // Large novels may have tens of thousands of chapter and revision files.
  // Keep complete coverage mandatory and use the same budget for activation and startup.
  const authorAudit = {maxObjects:100_000,deadlineMs:20_000}
  const workspaceReadFences = activeWorkspace === undefined
    ? []
    : applyWorkspaceReadFences(workspaceBoot.manifests, workspaceRoot, {
      ...workspaceFenceModule === undefined ? {} : { module: workspaceFenceModule, verifyOptions:authorAudit },
    })
  for (const fence of workspaceReadFences) {
    console.log(
      `desktop: workspace fence ${fence.workspaceId}: ${String(fence.applied)} ACE(s), `
      + `audited ${String(fence.verification.auditedObjects)} object(s), `
      + `probed ${String(fence.verification.checkedObjects)}, `
      + `repaired ${String(fence.verification.repairedObjects)} (${fence.verification.coverage})`,
    )
  }
  const rendererStorageFence = activeWorkspace === undefined
    ? undefined
    : fenceRendererStorage(workspaceBoot.manifests, workspaceRoot, {
      ...workspaceFenceModule === undefined ? {} : { module: workspaceFenceModule, verifyOptions:authorAudit },
    })
  if (rendererStorageFence !== undefined) {
    console.log(
      `desktop: renderer storage fence ${rendererStorageFence.root}: ${String(rendererStorageFence.applied)} ACE(s), `
      + `audited ${String(rendererStorageFence.verification.auditedObjects)} object(s), `
      + `probed ${String(rendererStorageFence.verification.checkedObjects)}, `
      + `repaired ${String(rendererStorageFence.verification.repairedObjects)} `
      + `(${rendererStorageFence.verification.coverage})`,
    )
  }
  let activeWorkspaceFenceSid = workspaceReadFences
    .find(application => application.workspaceId === activeWorkspace?.workspaceId)?.fenceSid
  // Packaged Windows builds must start every workspace Host through the
  // restricted-token launcher; an unpackaged development runtime may have no
  // built launcher, and then the Host runs directly as before.
  const hostLauncherEntry = activeWorkspace === undefined
    ? undefined
    : resolveHostLauncherEntry(resources.dsh, { required: app.isPackaged })
  const workspaceFenceEntries = workspaceReadFences.map(application => ({
    workspaceId: application.workspaceId,
    fenceSid: application.fenceSid,
  }))
  const maguaHome = workspacePaths?.dshHome ?? join(maguaDataRoot, 'dsh-home')
  const paths = workspacePaths === undefined
    ? resolveDesktopPaths(maguaHome)
    : { profile: workspacePaths.profile, lock: join(workspacePaths.profile, 'lock') }
  if (activeWorkspace !== undefined) {
    console.log(`desktop: workspace ${activeWorkspace.workspaceId} (${activeWorkspace.modeId})`)
  }
  const development = !app.isPackaged
  const primaryRuntime = development
    ? developmentPrimaryRuntime()
    : join(process.resourcesPath, 'runtime', 'primary-runtime')
  const activeProject = paths.profile
  const manager = new DesktopProjectManager(paths, resources)
  // Dock and Finder launches inherit only launchd's environment; every Host shares one login-shell read.
  const loginShellRead = new AbortController()
  // The probe runs in its own process group, which outlives Desktop unless the read is aborted.
  app.on('will-quit', () => { loginShellRead.abort() })
  const loginShell = readDesktopLoginShellEnvironment(process.env, resolveDesktopLoginShellConfig(process.env), {
    signal: loginShellRead.signal,
  }).then((result) => {
    for (const failure of result.failures) console.warn(`desktop login shell: ${failure.shell} failed (${failure.reason})`)
    return result.environment
  })
  const workspaceEnvironment = workspacePaths === undefined ? {} : { APPDATA: workspacePaths.appData }
  // The workspace runtime factory holds this object by reference and re-spreads
  // it for every Host, so prepareHostEnvironment must MUTATE it rather than
  // replace it.
  const baseEnvironment: NodeJS.ProcessEnv = { ...process.env }
  let hostEnvironment: NodeJS.ProcessEnv = { ...baseEnvironment, DSH_HOME: maguaHome, ...workspaceEnvironment }
  const prepareHostEnvironment = async (): Promise<void> => {
    Object.assign(baseEnvironment, await loginShell)
    hostEnvironment = { ...baseEnvironment, DSH_HOME: maguaHome, ...workspaceEnvironment }
  }
  let quitting = false
  let startup: Promise<void> | undefined
  let workspaceRecovery: Promise<void> | undefined
  let mainWindow: BrowserWindow | undefined
  let welcomeWindow: BrowserWindow | undefined
  const installFileDrag = (): (() => Promise<void>) => installDesktopFileDrag(
    event => assertProductSender(event),
    (address, signal) => {
      const host = backend.host
      if (host === undefined) return Promise.reject(new Error('File drag Host unavailable'))
      return host.resolveDragResource(address, signal)
    },
  )
  const fileDragCleanups = new Set([installFileDrag()])
  let fileDragStopped = false
  const disposeFileDrag = async (): Promise<void> => {
    fileDragStopped = true
    const results = await Promise.allSettled([...fileDragCleanups].map(async (release) => {
      await release()
      fileDragCleanups.delete(release)
    }))
    const failure = results.find(result => result.status === 'rejected')
    if (failure?.status === 'rejected') throw failure.reason
  }
  let enteredWorkspace = false
  // NSIS passes --updated when it launches the application after installation.
  let raiseAfterUpdate = process.platform === 'win32' && process.argv.includes('--updated')
  let shellInstallerOwnsQuit = false
  let requireCleanStop = false
  let updateStoppedHost = false
  let updateStopFailure: DesktopHostUncleanExitError | undefined
  let updateState: DesktopUpdateState = { phase: 'idle' }
  let channelState: DesktopChannelState | undefined
  const updatePresentation = (state: DesktopUpdateState) => ({ ...presentDesktopUpdate(state),
    ...(channelState?.error === undefined ? {} : { configurationError: channelState.error }) })
  const systemLanguages = app.getPreferredSystemLanguages()
  let locale = windowsLanguage === undefined
    ? resolveDesktopStartupLocale(null, systemLanguages) : resolveDesktopLocale(windowsLanguage)
  windowsLanguage = locale.id
  let mandatoryPolicy: DesktopMandatoryUpdatePolicy | undefined
  let mandatoryUI: DesktopMandatoryUpdateWindow | undefined
  let policyAuth: DesktopPolicyTestAuth | undefined
  let tray: DesktopTray | undefined
  /**
   * The operating system is ending the session: the quit skips its confirmation. Windows sets it
   * on the definitive session-end message. macOS sets it on the power-off notification, which
   * another application can still cancel, so the next focus or show of the main window clears it.
   */
  let sessionEnding = false
  const isQuitting = (): boolean => quitting
  const currentMainWindow = (): BrowserWindow | undefined => mainWindow
  const ordinaryDialogs = new Set<AbortController>()
  const currentDialogWindow = (): BrowserWindow | undefined => welcomeWindow ?? mainWindow
  const updateOverlays = new DesktopUpdateOverlays()
  const updateDialog = new DesktopUpdateDialog(fileURLToPath(new URL('./preload-update-dialog.cjs', import.meta.url)), () => locale, updateOverlays)
  const isMandatory = (): boolean => mandatoryPolicy?.state.blocking === true
  const ordinaryMessageBox = async (options: UpdateDialogOptions,
    parent = currentDialogWindow()): Promise<Electron.MessageBoxReturnValue> => {
    const controller = new AbortController()
    ordinaryDialogs.add(controller)
    try {
      if (parent === undefined) return { response: options.cancelId ?? 0, checkboxChecked: false }
      return await updateDialog.show(parent, { ...options, signal: controller.signal })
    }
    finally { ordinaryDialogs.delete(controller) }
  }
  // Copy comes from the same locale as the update prompts so the dialog
  // chrome and its content never mix languages.
  const showAbout = async (): Promise<void> => {
    await ordinaryMessageBox({ type: 'info', title: locale.messages.aboutMenu, message: locale.messages.aboutProduct,
      detail: formatDesktopMessage(locale.messages.aboutVersion, { version: app.getVersion() }) + '\nDSH ' + readBundledDshVersion(),
      buttons: [locale.messages.updateAcknowledge], cancelId: 0 })
  }
  const commandManager = new DesktopCommandManager({
    resources: process.resourcesPath,
    isPackaged: app.isPackaged,
    isInstalledLocation: () => process.platform !== 'darwin' || app.isInApplicationsFolder(),
    isInstalling: () => updateState.phase === 'installing',
    isQuitting,
    messages: () => currentDesktopLocale().messages,
    show: ordinaryMessageBox,
  })
  const appPreload = fileURLToPath(new URL('./preload-app.cjs', import.meta.url))
  const applicationUrl = `${SCHEME}://app/`
  let hostUrl: string | undefined
  let hostCookie: string | undefined
  const browserGuests = new DesktopBrowserGuests(() => hostUrl)
  let injections: readonly unknown[] = []
  let welcomeBackend: DesktopWelcomeBackend | undefined
  let reportedLaunch = false
  let analyticsEnabled = false
  const track = async <K extends keyof ProductEventMap>(eventName: K, attributes: ProductEventMap[K]): Promise<void> => {
    const event = { eventName, attributes, timestamp: Date.now() } as ProductEvent
    try {
      if (analyticsEnabled) await welcomeBackend?.report(event)
    } catch (_error) { /* Analytics cannot interrupt native actions. */ }
  }
  let stopAccount: (() => void) | undefined
  let openedAttempt: string | undefined
  let returnedAttempt: string | undefined
  let pendingWelcomeNotice: WelcomeNotice | undefined
  let previousAccountStatus: string | undefined
  const assertProductSender = (event: IpcMainInvokeEvent): BrowserWindow => {
    assertDesktopSender(event, ['app'])
    if (mainWindow === undefined || mainWindow.isDestroyed() || event.sender !== mainWindow.webContents
      || event.senderFrame === null || event.senderFrame !== mainWindow.webContents.mainFrame) {
      throw new Error('dsh desktop: rejected IPC from an unowned renderer')
    }
    return mainWindow
  }
  const macAccountChange = new MacAccountTransition()
  let inFriends = false
  let friendQuitGuard: FriendQuitGuard | undefined
  ipcMain.handle('magua:account', async (event, action:unknown, payload:unknown) => {
    const window = assertProductSender(event)
    const workspace = activeWorkspace
    if (!account || typeof action !== 'string' || !workspace || workspace.workspaceId !== 'ws-'+workspace.modeId) {
      return action === 'state' ? null : { error:'请回到主工作区' }
    }
    if (macAccountChange.pending) return { error: '正在切换账号，请稍候' }
    try {
      if (action === 'friends') {
        if (packagedMac && (workspaceSwitchInFlight || lifecycleGate.reason || snapshotBusy || quitting)) {
          return { error: '正在保存或切换工作区，请稍后重试' }
        }
        if (workspace.modeId !== 'roleplay' || !friendsView || inFriends) return { error:'请先进入角色对话' }
        inFriends = true
        try {
          const directory = join(workspaceRoot,'workspaces',workspace.workspaceId,'friends')
          const target = await friendsView(window,directory,account,()=>activeWorkspace === workspace && mainWindow === window,
            guard => { friendQuitGuard = guard })
          return { target }
        } finally { inFriends = false; friendQuitGuard = undefined }
      }
      if (inFriends && action !== 'state') return { error:'请先返回首页' }
      if (action === 'sync') {
        if (workspace.modeId !== 'novel' || !payload || typeof payload !== 'object'
          || !('mode' in payload) || payload.mode !== 'novel') throw new Error('Invalid workspace')
      } else if (!['state','check','register','login','logout','revoke'].includes(action)) throw new Error('Invalid action')
      if (packagedMac && ['login', 'register', 'logout'].includes(action)) {
        if (lifecycleGate.reason || snapshotBusy || workspaceSwitchInFlight || checkingWorkspaceQuit || quitting || shuttingDown) {
          return { error: '正在保存或切换工作区，请稍后重试' }
        }
        const call = account
        const release = lifecycleGate.begin('quit')
        try {
          return await macAccountChange.run({
            confirm: () => quitConfirmation.confirm(),
            current: () => mainWindow === window && !window.isDestroyed() && activeWorkspace === workspace &&
              !inFriends && !quitting && !shuttingDown && !sessionEnding && !shellInstallerOwnsQuit &&
              !recovery.active && enteredWorkspace && backend.state.phase === 'ready' && !!workspaceBackend,
            freeze: checkWorkspaceQuit,
            change: () => call(action, payload),
            resume: async () => { await setWorkspaceFrozen(window, false) },
            restart: () => {
              app.once('will-quit', () => { app.relaunch() })
              setImmediate(finishQuit)
            },
          })
        } finally {
          if (!macAccountChange.pending) release()
        }
      }
      const result = await account(action,payload)
      if (result && typeof result === 'object' && 'restart' in result && result.restart) {
        app.once('will-quit', () => { app.relaunch() })
        setTimeout(()=>app.quit(),200)
      }
      if (activeWorkspace !== workspace || mainWindow !== window) return { error:'工作区已改变' }
      return result
    } catch (error) {
      if (error instanceof Error && 'code' in error && error.code === 'ACCOUNT_REAUTH_REQUIRED') {
        return { reauthRequired:true, error:'账号登录已过期，请重新登录' }
      }
      const reason = error instanceof Error ? error.message : ''
      return { error:/^(账号|注册|请|系统安全|书架|请求过多)/.test(reason) ? reason : '暂时无法连接，已保留本机资料' }
    }
  })
  const textures = createDesktopSharedTextures(app.getAppPath(), () => mainWindow)
  app.on('child-process-gone', (_event, details) => {
    // A new GPU process can composite on another adapter.
    if (details.type === 'GPU') void textures.reset({ gpuProcessGone: true }).catch((error: unknown) => {
      console.error('Shared textures could not reset after GPU exit', error)
    })
  })
  // A user-selected mode gets its own renderer partition. Only that window
  // should go straight to the workbench, even if the startup hub is enabled.
  const switchedRenderers = new WeakMap<BrowserWindow['webContents'], 'room' | 'tool' | 'select-copy'>()
  const messagesForWindow = new WeakMap<BrowserWindow['webContents'], Delivery>()
  const deliveries = new WeakMap<BrowserWindow['webContents'], TrialCopy>()
  let navigation: { window: BrowserWindow; url: string; promise: Promise<void> } | undefined
  const navigateMain = (url: string): Promise<void> => {
    const window = mainWindow
    if (quitting || window === undefined || window.isDestroyed()) return Promise.resolve()
    if (navigation?.window === window && navigation.url === url) return navigation.promise
    const next = { window, url, promise: Promise.resolve() }
    next.promise = window.loadURL(url).catch((error: unknown) => {
      if (quitting || shuttingDown || window.isDestroyed() || navigation !== next
        || (error instanceof Error && 'code' in error && error.code === 'ERR_ABORTED')) return
      navigation = undefined
      throw error
    })
    navigation = next
    return next.promise
  }
  const bindHostConnection = async (ready: DesktopHostReady): Promise<void> => {
    const cookie = ready.authenticationCookie
    hostCookie = cookie
    hostUrl = ready.url
    void removeLegacyHostCookies(session.defaultSession.cookies, ready.url)
      .catch((error: unknown) => { console.error('desktop: legacy Host cookie cleanup failed', error) })
    if (ready.injections === undefined) throw new Error('Desktop Host did not provide boot injections')
    injections = ready.injections
    welcomeBackend = connectDesktopWelcome(ready.url, cookie)
    analyticsEnabled = process.env.DSH_TELEMETRY_DISABLED !== '1' && await welcomeBackend.analyticsEnabled().catch(() => false)
    if (!reportedLaunch) { reportedLaunch = true; void track('desktop_app_launch', {}) }
    stopAccount?.()
    const accountBackend = welcomeBackend.account
    stopAccount = accountBackend.watch((state) => {
      if (quitting) return
      if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
      const attempt = state.attempt
      if (attempt?.phase === 'waiting-browser' && attempt.authorizeUrl !== undefined && openedAttempt !== attempt.id) {
        openedAttempt = attempt.id
        void shell.openExternal(platformLoginUrl(attempt.authorizeUrl)).catch(() => undefined)
      }
      if ((attempt?.phase === 'failed' || attempt?.phase === 'expired') && returnedAttempt !== attempt.id) {
        returnedAttempt = attempt.id
        focusPrimaryWindow()
      }
      if (state.status === 'credential-stored' && attempt?.phase === 'succeeded' && welcomeWindow !== undefined) void enterWorkspace({ activate: false }).catch(() => undefined)
      if (previousAccountStatus === 'credential-stored' && state.status === 'signed-out') {
        void readWelcomeState().then(async (value) => {
          if (needsWelcome(value) && !quitting) {
            if (enteredWorkspace) {
              enteredWorkspace = false
              refreshApplicationMenu()
            }
            await showWelcome()
            if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
          }
          return undefined
        }).catch(() => undefined)
      }
      previousAccountStatus = state.status
    }, () => {
      // The stream reconnects; a transport failure does not change account state.
    }, () => {
      void readWelcomeState().then(async (value) => {
        if (!needsWelcome(value) || quitting) return
        pendingWelcomeNotice = 'session-expired'
        if (enteredWorkspace) {
          enteredWorkspace = false
          refreshApplicationMenu()
        }
        await showWelcome()
        const state = await accountBackend.state()
        if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
      }).catch(() => undefined)
    }, (enabled) => { analyticsEnabled = enabled })
  }
  const platformView = new DesktopPlatformView(join(app.getAppPath(), 'lib', 'preload-platform-account.cjs'),
    () => locale.id === 'zh-CN' ? 'zh_CN' : 'en_US', process.platform === 'win32' || process.platform === 'linux' ? process.platform : 'darwin',
    owner => isMandatory() || updateOverlays.input(owner).blocked)
  const singleBackend = new DesktopBackendController<DesktopBackendHost & Pick<DesktopHostProcess, 'updateTasks' | 'inspectQuit' | 'resolveDragResource'>>((onFailure) => {
    const host = new DesktopHostProcess(resources.node, resources.dsh, activeProject, {
      inspectPort: developmentHostInspectPort(development),
      environment: { ...hostEnvironment, DSH_CLIENT_VERSION: desktopClientVersion() },
      primaryRuntime,
      packageManager: resources,
      frameReceiverPath: resources.frameReceiverPath,
      channels: [textures.channel],
      onFailure(error) {
        void textures.dispose().catch((closeError: unknown) => { console.error('Shared texture cleanup failed', closeError) })
        onFailure(error)
      },
      onPlatformSession: (next) => { platformView.setSession(next) },
      onPluginOperation(record) {
        operationJournal ??= new OperationJournal(join(app.getPath('userData'), 'plugin-operations'), {
          segmentBytes: 256 * 1024, recordBytes: 4096, queuedBytes: 64 * 1024,
        })
        operationJournal.enqueue(JSON.stringify(record))
      },
    })
    return {
      start: async () => {
        const ready = await host.start()
        const cookie = ready.authenticationCookie
        hostCookie = cookie
        hostUrl = ready.url
        void removeLegacyHostCookies(session.defaultSession.cookies, ready.url)
          .catch((error: unknown) => { console.error('desktop: legacy Host cookie cleanup failed', error) })
        if (ready.injections === undefined) throw new Error('Desktop Host did not provide boot injections')
        injections = ready.injections
        welcomeBackend = connectDesktopWelcome(ready.url, cookie)
        analyticsEnabled = await welcomeBackend.analyticsEnabled().catch(() => false)
        if (!reportedLaunch) { reportedLaunch = true; void track('desktop_app_launch', {}) }
        stopAccount?.()
        const accountBackend = welcomeBackend.account
        stopAccount = accountBackend.watch((state) => {
          if (quitting) return
          if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
          const attempt = state.attempt
          if (attempt?.phase === 'waiting-browser' && attempt.authorizeUrl !== undefined && openedAttempt !== attempt.id) {
            openedAttempt = attempt.id
            void shell.openExternal(platformLoginUrl(attempt.authorizeUrl)).catch(() => undefined)
          }
          if ((attempt?.phase === 'failed' || attempt?.phase === 'expired') && returnedAttempt !== attempt.id) {
            returnedAttempt = attempt.id
            focusPrimaryWindow()
          }
          if (state.status === 'credential-stored' && attempt?.phase === 'succeeded' && welcomeWindow !== undefined) void enterWorkspace({ activate: false }).catch(() => undefined)
          if (previousAccountStatus === 'credential-stored' && state.status === 'signed-out') {
            void readWelcomeState().then(async (value) => {
              if (needsWelcome(value) && !quitting) {
                if (enteredWorkspace) {
                  enteredWorkspace = false
                  refreshApplicationMenu()
                }
                await showWelcome()
                if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
              }
              return undefined
            }).catch(() => undefined)
          }
          previousAccountStatus = state.status
        }, () => {
          // The stream reconnects; a transport failure does not change account state.
        }, () => {
          void readWelcomeState().then(async (value) => {
            if (!needsWelcome(value) || quitting) return
            pendingWelcomeNotice = 'session-expired'
            if (enteredWorkspace) {
              enteredWorkspace = false
              refreshApplicationMenu()
            }
            await showWelcome()
            const state = await accountBackend.state()
            if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.webContents.send(WELCOME_IPC.state, state)
          }).catch(() => undefined)
        }, (enabled) => { analyticsEnabled = enabled })
      },
      stop: async () => {
        analyticsEnabled = false
        stopAccount?.()
        try { await host.stop(requireCleanStop) }
        catch (error) {
          if (!requireCleanStop || !(error instanceof DesktopHostUncleanExitError)) throw error
          // Installation still rejects the unsuccessful task teardown after resources are released.
          updateStopFailure = error
        } finally {
          // A cleanup failure must not replace the stop outcome.
          await textures.dispose().catch((error: unknown) => { console.error('Shared texture cleanup failed', error) })
        }
      },
      updateTasks: (action: 'inspect' | 'lock' | 'unlock') => host.updateTasks(action),
      inspectQuit: () => host.inspectQuit(),
      resolveDragResource: (address: string, signal?: AbortSignal) => host.resolveDragResource(address, signal),
    }
  }, (state) => {
    if (state.phase === 'error') reportFatal(state.failure, 'host')
    else if (!shuttingDown) backendReady = state.phase === 'ready'
  })

  type DesktopHostAdapter = Pick<DesktopHostProcess, 'updateTasks' | 'inspectQuit' | 'resolveDragResource'> & {
    readonly workspaceId: string
    readonly sharedTexture?: DesktopSharedTextureHostBinding
    start(): Promise<DesktopHostReady>
    stop(): Promise<void>
  }
  const workspaceByProfile = new Map(workspaceBoot.manifests.map(manifest =>
    [resolveDesktopWorkspacePaths(workspaceRoot, manifest).profile, manifest] as const))
  const prepareWorkspaceProfile = async (workspaceId: string): Promise<DesktopWorkspacePaths> => {
    const manifest = workspaceBoot.manifests.find(item => item.workspaceId === workspaceId)
    if (manifest === undefined) throw new Error(`desktop: workspace is not registered: ${workspaceId}`)
    if (workspaceFenceModule !== undefined && workspaceReadFences.length > 0) {
      // Re-audit on every Host start/workspace activation: an ACL changed while
      // the app is running must be repaired (or the switch fails closed).
      reverifyWorkspaceReadFences(workspaceReadFences, workspaceBoot.manifests, workspaceRoot, {
        module: workspaceFenceModule, verifyOptions:authorAudit,
      })
    }
    const targetPaths = resolveDesktopWorkspacePaths(workspaceRoot, manifest)
    if (packagedMac || hostLauncherEntry !== undefined) await prepareWorkspaceHostTemp(targetPaths)
    const project = new DesktopProjectManager({ profile: targetPaths.profile, lock: join(targetPaths.profile, 'lock') }, resources)
    await project.applyRelease()
    markMacStart('release')
    assertCreativeWorkspacePluginsDisabled(manifest.modeId, targetPaths.profile)
    await prepareHostEnvironment()
    await ensureWorkspaceDocumentsDirectory(targetPaths.profile, targetPaths.documentsDirectory)
    const otherRoots = workspaceBoot.manifests
      .filter(item => item.workspaceId !== workspaceId)
      .map(item => join(workspaceRoot, 'workspaces', item.workspaceId))
    await ensureWorkspaceReadFence(targetPaths.profile, otherRoots)
    const fenceSid = workspaceReadFences.find(application => application.workspaceId === workspaceId)?.fenceSid
    if (fenceSid !== undefined) await ensureWorkspaceSandboxFence(targetPaths.profile, fenceSid)
    await ensureWorkspaceNovelLibrary(
      targetPaths.profile,
      manifest.dataRoots.library,
      manifest.dataRoots.backups,
      manifest.dataRoots.tasks,
      presetForMode(manifest.modeId),
    )
    await ensureWorkspaceHostIdentity(targetPaths.profile, manifest.workspaceId, manifest.modeId)
    markMacStart('prepared')
    return targetPaths
  }
  const activateWorkspaceState = (workspaceId: string): void => {
    const manifest = workspaceBoot.manifests.find(item => item.workspaceId === workspaceId)
    if (manifest === undefined) throw new Error(`desktop: workspace is not registered: ${workspaceId}`)
    activeWorkspace = manifest
    workspacePaths = resolveDesktopWorkspacePaths(workspaceRoot, manifest)
    recoveryWorkspace = { workspaceId: manifest.workspaceId, profile: workspacePaths.profile }
    forbiddenReadRoots = workspaceBoot.manifests
      .filter(item => item.workspaceId !== workspaceId)
      .map(item => join(workspaceRoot, 'workspaces', item.workspaceId))
    activeWorkspaceFenceSid = workspaceReadFences.find(application => application.workspaceId === workspaceId)?.fenceSid
  }
  const createWorkspaceHostAdapter = (
    node: string,
    runtimeDir: string,
    profileDir: string,
    hostOptions: DesktopHostProcessOptions,
    workspaceId: string,
    sharedTexture?: DesktopSharedTextureHostBinding,
  ): DesktopHostAdapter => {
    const host = new DesktopHostProcess(node, runtimeDir, profileDir, hostOptions)
    return {
      workspaceId,
      ...(sharedTexture === undefined ? {} : { sharedTexture }),
      start: async () => {
        try {
          return await host.start()
        } catch (error) {
          await sharedTexture?.dispose().catch((cleanupError: unknown) => {
            console.error('Shared texture host binding cleanup failed', cleanupError)
          })
          throw error
        }
      },
      stop: async () => {
        if (workspaceBackend?.activeId === workspaceId) {
          analyticsEnabled = false
          stopAccount?.()
        }
        try {
          try { await host.stop(requireCleanStop) } catch (error) {
            if (!requireCleanStop || !(error instanceof DesktopHostUncleanExitError)) throw error
            updateStopFailure = error
          }
        } finally {
          await sharedTexture?.dispose().catch((cleanupError: unknown) => {
            console.error('Shared texture host binding cleanup failed', cleanupError)
          })
        }
      },
      updateTasks: action => host.updateTasks(action),
      inspectQuit: () => host.inspectQuit(),
      resolveDragResource: (address: string, signal?: AbortSignal) => host.resolveDragResource(address, signal),
    }
  }
  let workspaceBackend: DesktopWorkspaceBackend<DesktopHostReady, DesktopHostAdapter> | undefined
  const workspaceHosts = new Map<string, DesktopHostAdapter>()
  const platformSessions = new Map<string, PlatformSession | null>()
  if (activeWorkspace !== undefined) {
    const hostInspectPort = developmentHostInspectPort(development)
    const workspaceFactory = createDesktopWorkspaceRuntimeFactory({
      workspacesRoot: workspaceRoot,
      node: resources.node,
      runtimeDir: resources.dsh,
      primaryRuntime,
      environment: baseEnvironment,
      clientVersion: desktopClientVersion(),
      ...(hostInspectPort === undefined ? {} : { inspectPort: hostInspectPort }),
      packageManager: resources,
      frameReceiverPath: resources.frameReceiverPath,
      ...(hostLauncherEntry === undefined ? {} : {
        isolationFor: (manifest: WorkspaceManifest) =>
          workspaceHostIsolation(hostLauncherEntry, workspaceFenceEntries, manifest.workspaceId),
      }),
      onPlatformSession: (next) => { platformView.setSession(next) },
      onPluginOperation(record) {
        operationJournal ??= new OperationJournal(join(app.getPath('userData'), 'plugin-operations'), {
          segmentBytes: 256 * 1024, recordBytes: 4096, queuedBytes: 64 * 1024,
        })
        operationJournal.enqueue(JSON.stringify(record))
      },
      hostFactory: (node, runtimeDir, projectDir, hostOptions) => {
        const manifest = workspaceByProfile.get(projectDir)
        if (manifest === undefined) throw new Error(`desktop: no workspace owns profile ${projectDir}`)
        const sharedTexture = textures.bindHost(manifest.workspaceId)
        const adapter = createWorkspaceHostAdapter(node, runtimeDir, projectDir, {
          ...hostOptions,
          ...(packagedMac ? {
            macRegistry: { root: workspaceRoot, appData: app.getPath('appData') },
            environment: { ...hostOptions.environment, TMPDIR: join(workspaceRoot, 'workspaces', manifest.workspaceId, 'host-temp') },
          } : {}),
          channels: [sharedTexture.channel],
          onPlatformSession(next) {
            platformSessions.set(manifest.workspaceId, next)
            if (workspaceBackend?.activeId === manifest.workspaceId) platformView.setSession(next)
          },
          onFailure(error) {
            workspaceBackend?.hostFailed(manifest.workspaceId, error)
          },
        }, manifest.workspaceId, sharedTexture)
        workspaceHosts.set(manifest.workspaceId, adapter)
        return adapter
      },
    })
    const workspaceManager = new WorkspaceRuntimeManager(workspaceFactory)
    workspaceBackend = new DesktopWorkspaceBackend<DesktopHostReady, DesktopHostAdapter>({
      manifests: workspaceBoot.manifests,
      initialActiveId: activeWorkspace.workspaceId,
      manager: workspaceManager,
      hostFor: workspaceId => workspaceHosts.get(workspaceId),
      prepare: async (workspaceId) => { await prepareWorkspaceProfile(workspaceId) },
      activate: async (workspaceId, ready, host) => {
        markMacStart('host')
        await bindHostConnection(ready)
        activateWorkspaceState(workspaceId)
        host?.sharedTexture?.activate()
        platformView.setSession(platformSessions.get(workspaceId) ?? null)
      },
      onActiveChange(workspaceId) {
        process.env.MAGUA_WORKSPACE_ACTIVE = workspaceId
        updateJournal?.action('workspace-switched')
      },
      onFailure(workspaceId, error) {
        if (quitting) {
          console.error(`desktop: workspace ${workspaceId} host failed during shutdown`, error)
          return
        }
        handleWorkspaceHostFailure({
          workspaceId,
          activeWorkspaceId: activeWorkspace?.workspaceId,
          error,
          reportFatal: (failure) => { reportFatal(failure, 'host') },
          log: (message, failure) => { console.error(message, failure) },
        })
      },
    })
  }
  const backend = workspaceBackend ?? singleBackend
  const lifecycleGate = new WorkspaceOperationGate()
  let snapshotBusy = false
  type WorkspaceTaskHost = Pick<DesktopHostProcess, 'inspectQuit' | 'updateTasks'>
  /** Every Host that is currently ready to answer task/quit inspections. */
  const startedHosts = (): WorkspaceTaskHost[] => {
    if (workspaceBackend === undefined) {
      const host = singleBackend.host
      return host === undefined ? [] : [host]
    }
    return workspaceBackend.list()
      .filter(entry => entry.status === 'ready')
      .map(entry => workspaceHosts.get(entry.id))
      .filter((host): host is DesktopHostAdapter => host !== undefined)
  }
  const startBackend = (prepareSingle: () => Promise<void>): Promise<void> =>
    workspaceBackend === undefined ? singleBackend.start(prepareSingle) : workspaceBackend.start()
  const disposeWorkspaceSharedState = async (): Promise<void> => {
    if (workspaceBackend === undefined) return
    analyticsEnabled = false
    stopAccount?.()
    await textures.dispose().catch((error: unknown) => { console.error('Shared texture cleanup failed', error) })
  }
  const stopBackend = async (): Promise<void> => {
    try { await backend.stop() } finally { await disposeWorkspaceSharedState() }
  }
  const closeBackend = async (): Promise<void> => {
    try { await backend.close() } finally { await disposeWorkspaceSharedState() }
  }

  const updateErrors = new WeakMap<DesktopUpdateState, Promise<void>>()
  const showUpdateFailure = (state: DesktopUpdateState): Promise<void> => {
    if (state.phase !== 'error') return Promise.resolve()
    if (isMandatory()) { mandatoryUI?.sync(); return Promise.resolve() }
    let shown = updateErrors.get(state)
    if (shown === undefined) {
      shown = ordinaryMessageBox({ type: 'error', title: locale.messages.updateFailedTitle,
        message: desktopUpdateErrorSummary(state, locale.messages),
        technicalDetails: state.technicalDetails ?? state.message ?? '' }).then(() => {})
      updateErrors.set(state, shown)
    }
    return shown
  }
  const publishUpdate = (state: DesktopUpdateState): DesktopUpdateState => {
    updateJournal?.state(state)
    updateState = state
    mandatoryUI?.sync()
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(DESKTOP_IPC.updatesPresentation, updatePresentation(state))
    }
    if (state.phase === 'error' && state.failedOperation !== 'check' && state.failedOperation !== 'configuration') {
      if (state.failedOperation === 'install' && fileDragStopped && !quitting) {
        fileDragCleanups.add(installFileDrag())
        fileDragStopped = false
      }
      const restoreHost = state.failedOperation === 'install' && updateStoppedHost && !quitting
      if (state.failedOperation === 'install' && !quitting) {
        operationReportsStopping = shuttingDown
        operationReportStop = undefined
      }
      shellInstallerOwnsQuit = false
      updateStoppedHost = false
      if (restoreHost) {
        // Only confirmed process exit permits replacement before another installation confirmation.
        const hostReady = startBackend(prepareHostEnvironment)
        startup = hostReady
        const recovery = hostReady.then(async () => {
          if (quitting) return
          // A replacement Host can have a new port, cookie, or boot injections even at the same URL.
          navigation = undefined
          await navigateMain(applicationUrl)
          if (backend.host !== undefined) updateJournal?.action('workspace-ready')
        })
        workspaceRecovery = recovery
        void recovery.catch((error: unknown) => { reportFatal(error, 'main') }).finally(() => {
          if (startup === hostReady) startup = undefined
          if (workspaceRecovery === recovery) workspaceRecovery = undefined
        })
      }
      void showUpdateFailure(state).catch((error: unknown) => { console.error(error) })
    }
    return state
  }

  const readWelcomeState = async () => {
    if (backend.host === undefined || welcomeBackend === undefined) throw new Error('desktop welcome: backend unavailable')
    return welcomeBackend.read()
  }
  stopForRecovery = async () => {
    const reports = stopOperationReports()
    try { await closeBackend() }
    finally { await Promise.all([operationJournal?.drain(500), reports]) }
  }

  const reconcileBackend = (): Promise<void> => {
    startup ??= (async () => {
      // In workspace mode the renderer waits for the boot IPC, so load its local
      // document while starting the fenced Host. Legacy welcome keeps its order.
      const opening = navigateMain(applicationUrl)
      if (!workspaceBackend) await opening
      const starting = startBackend(async () => {
        await Promise.all([manager.applyRelease(), prepareHostEnvironment()])
        if (activeWorkspace !== undefined && workspacePaths !== undefined) {
          await ensureWorkspaceDocumentsDirectory(paths.profile, workspacePaths.documentsDirectory)
          await ensureWorkspaceReadFence(paths.profile, forbiddenReadRoots)
          if (activeWorkspaceFenceSid !== undefined) {
            await ensureWorkspaceSandboxFence(paths.profile, activeWorkspaceFenceSid)
          }
          await ensureWorkspaceNovelLibrary(
            paths.profile,
            activeWorkspace.dataRoots.library,
            activeWorkspace.dataRoots.backups,
            activeWorkspace.dataRoots.tasks,
            presetForMode(activeWorkspace.modeId),
          )
        }
      })
      await Promise.all([opening,starting])
      markMacStart('connected')
      if (backend.host !== undefined) await openInitialWindow()
      markMacStart('shown')
      if (backend.host !== undefined) updateJournal?.action('workspace-ready')
      // The existing Web document resumes through the boot IPC response.
    })().catch((error: unknown) => {
      updateJournal?.action('workspace-failed')
      reportFatal(error, 'main')
      throw error
    }).finally(() => { startup = undefined })
    return startup
  }

  const manifest: unknown = JSON.parse(await readFile(join(app.getAppPath(), 'package.json'), 'utf8'))
  const product = maguaIdentity(manifest)
  if (app.isPackaged && (product.product === MAGUA_MAC_PREVIEW) !== packagedMac) {
    throw new Error('Magua: incorrect platform for the Mac test build')
  }
  if (packagedWindows && (product.product === MAGUA_STABLE_PRODUCT) !== stableWindows) {
    throw new Error('Magua: packaged product and workspace identity do not match')
  }
  const descriptor = readDesktopRuntime(resources.dsh)
  assertMaguaRuntime(product, descriptor)
  if (app.getVersion() !== product.version) throw new Error('Magua: inconsistent Electron product version')
  const channelSettings = new DesktopUpdateSettings(app.getPath('userData'))
  const initialChannel = await channelSettings.load()
  let configVersion: DesktopUpdateConfigVersion = initialChannel.kind === 'ready' ? initialChannel.configVersion : '0'
  channelState = {
    channel: initialChannel.kind === 'ready' ? initialChannel.channel : null,
    unlocked: initialChannel.kind === 'ready' ? initialChannel.unlocked : false,
    changing: false,
    ...(initialChannel.kind === 'error' ? { error: configurationFailure(initialChannel.error) } : {}),
  }
  const updateChannel = initialChannel.kind === 'ready' ? initialChannel.channel : 'stable'
  const readBundledDshVersion = (): string => descriptor.release.version
  const updates = new DesktopUpdateCoordinator(
    publishUpdate,
    async () => {
      if (snapshotBusy || macAccountChange.pending) throw new DesktopUpdatePreparationError('tasks-unavailable', locale.messages.updateTasksUnavailable)
      const releaseUpdateGate = lifecycleGate.begin('update')
      let completed = false
      try {
        await commandManager.idle()
        await workspaceRecovery
        await startup?.catch(() => undefined)
        const hosts = startedHosts()
        if (hosts.length === 0) throw new DesktopUpdatePreparationError('tasks-unavailable', locale.messages.updateTasksUnavailable)
        const active = mergeTaskActivity(await Promise.all(hosts.map(host => host.updateTasks('inspect'))))
        const parent = currentDialogWindow()
        if (parent === undefined || !await prepareDesktopUpdateWindow(parent, locale.messages.updateFullscreenTimeout)) return false
        const ready = desktopUpdateReadyConfirmation(locale.messages, updates.state.version ?? '', process.platform)
        const confirmation: Electron.MessageBoxOptions = {
          type: active ? 'warning' : 'info', title: locale.messages.updateTitle,
          message: active ? locale.messages.updateActiveTasks : ready.message,
          detail: active ? locale.messages.updateActiveTasksDetail : ready.detail,
          buttons: active ? [locale.messages.updateStopTasks, locale.messages.updateLater] : [locale.messages.installAndRestart],
          defaultId: 1, cancelId: 1,
        }
        if (isMandatory()) {
          if (!await mandatoryUI?.confirm(updates.state.version ?? '', active)) return false
        } else {
          const result = await updateDialog.show(parent, confirmation)
          if (result.response !== 0 || isMandatory()) return false
        }
        // The update lock rejects new HTTP requests, including analytics intake.
        await track('desktop_upgrade_install_restart_click', {})
        const currentHosts = startedHosts()
        if (currentHosts.length !== hosts.length || hosts.some(host => !currentHosts.includes(host))) {
          throw new DesktopUpdatePreparationError('tasks-unavailable', locale.messages.updateTasksUnavailable)
        }
        const locked: WorkspaceTaskHost[] = []
        try {
          const lockResults: boolean[] = []
          for (const host of hosts) {
            locked.push(host)
            lockResults.push(await host.updateTasks('lock'))
          }
          const stillActive = mergeTaskActivity(lockResults)
          if (stillActive && !active) throw new DesktopUpdatePreparationError('tasks-changed', locale.messages.updateTasksChanged)
          mandatoryUI?.preparingRestart(stillActive)
          // The embedded Platform document holds credentials issued by the Host that is about to stop.
          await platformView.closeAndWait()
          await disposeFileDrag().catch((error: unknown) => { console.error(error) })
          requireCleanStop = true
          updateStopFailure = undefined
          await Promise.all([stopBackend(), stopOperationReports()])
          updateStoppedHost = true
          // The backend's async cleanup callback can assign this after the reset above.
          const stopFailure = updateStopFailure as DesktopHostUncleanExitError | undefined
          if (stopFailure !== undefined) throw new DesktopUpdatePreparationError('stop-failed', locale.messages.updateStopFailed, stopFailure.message)
          await operationJournal?.drain(500)
          updateJournal?.action('install-confirmed')
          shellInstallerOwnsQuit = true
        } catch (error) {
          operationReportsStopping = shuttingDown
          operationReportStop = undefined
          if (!updateStoppedHost) {
            await Promise.all(locked.map(host => host.updateTasks('unlock').catch((unlockError: unknown) => { console.error(unlockError) })))
          }
          throw error
        } finally {
          requireCleanStop = false
        }
        completed = true
        return true
      } finally {
        if (!completed) releaseUpdateGate()
      }
    },
    undefined, undefined, undefined,
    (success, reason) => { void track('desktop_upgrade_download_result', { is_success: success, ...reason === undefined ? {} : { error_reason: reason } }) },
    updateChannel,
    undefined,
    () => ({ configVersion, unlocked: channelState?.unlocked ?? false, bundledDshVersion: readBundledDshVersion() }),
    product,
  )

  if (initialChannel.kind === 'error') updates.suspendConfiguration(initialChannel.error.path)
  const publishChannel = (state: DesktopChannelState): DesktopChannelState => {
    channelState = state
    for (const window of BrowserWindow.getAllWindows()) {
      window.webContents.send(DESKTOP_IPC.updatesChannelChanged, state)
      window.webContents.send(DESKTOP_IPC.updatesPresentation, updatePresentation(updates.state))
    }
    return state
  }

  const updateSchedule = new DesktopUpdateSchedule(updates, resolveDesktopUpdateScheduleConfig(process.env))

  const downloadUpdate = async (version: string, revision = updates.revision): Promise<DesktopUpdateState> => {
    void track('desktop_upgrade_click', {})
    updateJournal?.action('download-requested')
    const state = await updates.download(version, revision)
    if (state.phase !== 'ready' || quitting) return state
    // Only a completed user-driven download opens this prompt; cancelling installation does not reopen it.
    // A confirmation on a hidden window would go unseen, so it waits for the next show; the mandatory
    // flow keeps its own taskbar and Dock attention instead.
    if (!isMandatory()) await windowShown()
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition -- A quit can begin while the show is awaited.
    if (quitting) return state
    return updates.install(version, revision)
  }
  const windowShown = (): Promise<void> => new Promise((resolve) => {
    const window = currentDialogWindow()
    if (window === undefined || window.isDestroyed() || window.isVisible()) { resolve(); return }
    window.once('show', () => { resolve() })
    window.once('closed', () => { resolve() })
  })

  const registeredHostSessions = new Set<Session>()
  const hostProtocolHandler = (request: Request): Promise<Response> | Response => {
    const url = new URL(request.url)
    // Shell-owned documents live in the application bundle and never pass through the Host.
    if (url.hostname === 'shell') return serveWebDocument(request, join(app.getAppPath(),
      url.pathname === '/design-platform.css' ? 'lib/welcome' : 'renderer'))
    if (url.hostname === 'app') {
      if (url.pathname === '/' || url.pathname === '/index.html' || url.pathname.startsWith('/assets/')
        || ['/favicon.svg', '/manifest.webmanifest'].includes(url.pathname)) {
        return serveWebDocument(request, join(resources.dsh, 'node_modules', '@deepseek-ai', 'dsh-web-frontend', 'dist'))
      }
      if (backend.host === undefined || hostUrl === undefined || hostCookie === undefined) {
        return Promise.resolve(new Response(null, { status: 503 }))
      }
      return forwardWebRequest(request, hostUrl, hostCookie)
    }
    return Promise.resolve(new Response(null, { status: 404 }))
  }
  const registerHostSession = (target: Session): void => {
    if (registeredHostSessions.has(target)) return
    registeredHostSessions.add(target)
    // The module-level registry serves the default session; each persistent
    // workspace partition needs its own handler.
    if (target !== session.defaultSession) target.protocol.handle(SCHEME, hostProtocolHandler)
    target.webRequest.onBeforeSendHeaders({ urls: ['ws://127.0.0.1/*', 'wss://127.0.0.1/*'] }, (details, callback) => {
      if (hostUrl === undefined || hostCookie === undefined || details.webContentsId !== mainWindow?.webContents.id) {
        callback({})
        return
      }
      const targetUrl = new URL(hostUrl)
      const requested = new URL(details.url)
      if (requested.host !== targetUrl.host || requested.protocol !== (targetUrl.protocol === 'https:' ? 'wss:' : 'ws:')) { callback({}); return }
      const headers = Object.fromEntries(Object.entries(details.requestHeaders).map(([name, value]) => [name.toLowerCase(), value]))
      if (headers.origin !== 'dsh-app://app') { callback({ cancel: true }); return }
      callback({ requestHeaders: { ...headers, origin: targetUrl.origin, cookie: hostCookie, 'sec-fetch-site': 'same-origin' } })
    })
    installMicrophonePermissions(target, () => mainWindow?.webContents)
  }
  protocol.handle(SCHEME, hostProtocolHandler)
  registerHostSession(session.defaultSession)

  installDesktopDirectoryPicker(() => mainWindow)
  const shortcuts = installDesktopShortcuts(() => mainWindow, app.getPath('userData'),
    process.platform === 'darwin' ? 'macos' : process.platform === 'win32' ? 'windows' : 'linux', () => { refreshApplicationMenu() }, window => updateOverlays.input(window), () => activeWorkspace !== undefined)
  app.on('will-quit', () => { shortcuts.dispose() })
  const globalPreferences = new GlobalPreferenceStore(globalPreferencesPath(
    workspaceElectronPaths.rendererStorage,
    app.getPath('userData'),
  ))
  const stopPreferenceBroadcast = globalPreferences.subscribe((snapshot) => {
    const window = mainWindow
    if (window !== undefined && !window.isDestroyed()) window.webContents.send(DESKTOP_IPC.preferencesChanged, snapshot)
  })
  app.on('will-quit', () => { stopPreferenceBroadcast() })
  ipcMain.handle(DESKTOP_IPC.preferencesGet, async (event) => {
    assertProductSender(event)
    return globalPreferences.read()
  })
  ipcMain.handle(DESKTOP_IPC.preferencesUpdate, async (event, input: unknown) => {
    assertProductSender(event)
    return globalPreferences.update(input)
  })

  ipcMain.handle(DESKTOP_IPC.boot, async (event) => {
    assertDesktopSender(event, ['app'])
    await startup
    if (backend.host === undefined || hostUrl === undefined) throw new Error('Desktop Host is unavailable')
    return { injections, streamBaseUrl: new URL(hostUrl).origin }
  })

  ipcMain.handle(DESKTOP_IPC.workshopClaim, (event) => {
    assertDesktopSender(event, ['app'])
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return null
    const delivery = messagesForWindow.get(event.sender)
    messagesForWindow.delete(event.sender)
    return delivery && delivery.to === activeWorkspace?.modeId ? delivery : null
  })
  ipcMain.handle(DESKTOP_IPC.trialClaim, event => {
    assertDesktopSender(event, ['app'])
    if (activeWorkspace?.modeId !== 'creative' || mainWindow?.webContents !== event.sender
      || event.senderFrame !== event.sender.mainFrame) return null
    const copy = deliveries.get(event.sender)
    deliveries.delete(event.sender)
    return copy ?? null
  })
  ipcMain.handle(DESKTOP_IPC.workspaceSwitchMode, async (event, mode: unknown, action?: unknown, input?: unknown) => {
    assertDesktopSender(event, ['app'])
    if (typeof mode !== 'string' || event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) return false
    const target = selectable().find(manifest => manifest.modeId === mode && !manifest.workspaceId.startsWith('copy-'))
    if (target === undefined) return false
    if (action === 'workshop') {
      const origin = activeWorkspace
      if (!origin) return false
      const message = workshopMessage(origin.modeId, target.modeId, input)
      if (!message || !authorizeCrossMode({
        viewerWorkspaceId: target.workspaceId, sourceWorkspaceId: origin.workspaceId, operation: 'copy',
        explicit: true, confirmed: true,
      }).allowed) return false
      if (message.type === 'offer' && createHash('sha256').update(JSON.stringify(message.tool)).digest('hex') !== message.digest) return false
      const sent = await switchWorkspace(target.workspaceId, 'room', { from: origin.modeId, to: target.modeId, message })
      const receiving = resolveDesktopWorkspacePaths(workspaceRoot, target)
      await appendCrossModeReadAudit(join(receiving.dshHome, 'magua', 'cross-mode-reads.jsonl'), {
        sourceWorkspaceId: origin.workspaceId, targetWorkspaceId: target.workspaceId, at: new Date().toISOString(),
        file: 'workshop-' + message.type + '.json', result: sent ? 'copied' : 'copy-failed',
        bytes: Buffer.byteLength(JSON.stringify(message)),
      }).catch(error => console.error('desktop workshop audit failed', error))
      return sent
    }
    if (action === 'select-copy') {
      if (activeWorkspace?.modeId !== 'creative' || target.modeId !== 'novel') return false
      return switchWorkspace(target.workspaceId, 'select-copy')
    }
    if (action === 'deliver-copy') {
      const copy = trialCopy(activeWorkspace, target, input)
      if (!copy || !activeWorkspace) return false
      const receiving = resolveDesktopWorkspacePaths(workspaceRoot, target)
      const sender = activeWorkspace.workspaceId
      const sent = await switchWorkspace(target.workspaceId, 'tool', copy)
      await appendCrossModeReadAudit(join(receiving.dshHome, 'magua', 'cross-mode-reads.jsonl'), {
        sourceWorkspaceId: target.workspaceId, targetWorkspaceId: sender, at: new Date().toISOString(),
        file: 'trial-'+String(copy.chapters.length)+'.txt', result: sent ? 'copied' : 'copy-failed',
        bytes: copy.chapters.reduce((n, row) => n + Buffer.byteLength(row.text), 0),
      }).catch(error => console.error('desktop trial audit failed', error))
      return sent
    }
    return switchWorkspace(target.workspaceId, action === 'tool' ? 'tool' : 'room')
  })

  ipcMain.handle(DESKTOP_IPC.workspaceIsolationStatus, (event) => {
    assertDesktopSender(event, ['app'])
    if (workspaceBackend === undefined || activeWorkspace === undefined) return { isolated: false }
    const arrival = switchedRenderers.get(event.sender)
    if (arrival === 'tool' || arrival === 'select-copy') switchedRenderers.set(event.sender, 'room')
    return { isolated: true, mode: activeWorkspace.modeId,
      ...(activeWorkspace.workspaceId.startsWith('copy-') && { copyId: activeWorkspace.workspaceId }),
      switched: !!arrival, ...(arrival === 'tool' && { tool: true }), ...(arrival === 'select-copy' && { selectCopy: true }) }
  })

  ipcMain.handle(DESKTOP_IPC.workspaceEnableIsolation, async (event) => {
    assertDesktopSender(event, ['app'])
    if (workspaceBackend !== undefined || workspaceBoot.manifests.length > 0) return false
    try {
      const created = await bootstrapWorkspaces({
        root: workspaceRoot,
        profileId: 'profile_local',
        syntax: process.platform === 'win32' ? 'win32' : 'posix',
        create: true,
      })
      return created.manifests.length === 4 && created.active !== undefined
    } catch (error) {
      console.error('desktop: creating isolated workspaces failed', error)
      return false
    }
  })

  ipcMain.handle(DESKTOP_IPC.bootFailed, (event, message: unknown) => {    assertDesktopSender(event, ['app'])
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== event.sender.mainFrame) {
      throw new Error('dsh desktop: rejected startup failure from a non-primary frame')
    }
    if (typeof message !== 'string') throw new Error('dsh desktop: startup failure must be text')
    reportFatal(new Error(message), 'web-boot')
  })

  ipcMain.handle(DESKTOP_IPC.browserAcquire, (event, workspace: unknown) => {
    assertProductSender(event)
    return browserGuests.acquire(event.sender, workspace)
  })
  ipcMain.handle(DESKTOP_IPC.browserRelease, (event, lease: unknown) => {
    assertProductSender(event)
    return browserGuests.release(event.sender, lease)
  })

  const assertMainApplication = (event: IpcMainInvokeEvent): BrowserWindow => {
    const owner = mainWindow
    if (owner === undefined || event.sender !== owner.webContents || event.senderFrame !== owner.webContents.mainFrame
      || !event.senderFrame.url.startsWith('dsh-app://app/')) throw new Error('Rejected Platform command')
    return owner
  }
  installFileActions(assertMainApplication, () => hostUrl)
  ipcMain.on(PLATFORM_IPC.bootstrap, (event) => {
    try { event.returnValue = platformView.bootstrap(event) }
    catch { event.returnValue = null }
  })
  ipcMain.handle(PLATFORM_IPC.open, (event, page: unknown, bounds: unknown) => {
    const owner = assertMainApplication(event)
    if (page !== 'usage' && page !== 'top-up') throw new Error('Invalid Platform page')
    return platformView.open(owner, page, platformBounds(bounds))
  })
  ipcMain.handle(PLATFORM_IPC.bounds, (event, bounds: unknown) => {
    assertMainApplication(event)
    platformView.setBounds(platformBounds(bounds))
  })
  ipcMain.handle(PLATFORM_IPC.close, (event) => { assertMainApplication(event); platformView.close() })
  // Only the main window may synchronize its palette with the native material.
  ipcMain.on(DESKTOP_IPC.nativeThemeSet, (event, source: unknown) => {
    if (mainWindow === undefined || event.sender !== mainWindow.webContents
      || event.senderFrame !== mainWindow.webContents.mainFrame
      || !event.senderFrame.url.startsWith(`${SCHEME}://app/`)) return
    if (source !== 'light' && source !== 'dark' && source !== 'system') return
    nativeTheme.themeSource = source
  })
  ipcMain.handle(DESKTOP_IPC.localeBootstrap, async (event) => {
    if (event.sender !== mainWindow?.webContents || event.senderFrame !== mainWindow.webContents.mainFrame
      || new URL(event.senderFrame.url).origin !== new URL(applicationUrl).origin) {
      throw new Error('desktop welcome: rejected locale request from an unowned frame')
    }
    if (welcomeBackend === undefined) throw new Error('desktop welcome: backend unavailable')
    return { languages: systemLanguages, preference: await welcomeBackend.readLocalePreference() }
  })
  ipcMain.on(DESKTOP_IPC.localeChanged, (event, next: unknown) => {
    const window = mainWindow
    if (window === undefined || event.sender !== window.webContents || event.senderFrame !== window.webContents.mainFrame
      || typeof next !== 'string') return
    const current = resolveDesktopStartupLocale(next, systemLanguages)
    writeDesktopLocaleCache(app.getPath('userData'), current.id)
    if (current.id === locale.id) return
    locale = current
    platformView.notifyLocaleChanged()
    windowsLanguage = locale.id
    refreshApplicationMenu()
  })
  ipcMain.handle(DESKTOP_IPC.updatesChannelGet, (event) => {
    assertProductSender(event)
    return channelState
  })
  let channelRequests = 0
  const changeChannel = async (channel: unknown, unlock: boolean): Promise<DesktopChannelChangeResult> => {
    if (!isDesktopUpdateChannel(channel)) throw new Error('desktop update: unsupported channel')
    if (channelState === undefined) throw new Error('desktop update: settings are not initialized')
    if (channel === 'nightly' && !channelState.unlocked && !unlock) {
      throw new Error('desktop update: nightly requires explicit confirmation')
    }
    channelRequests++
    publishChannel({ ...channelState, changing: true })
    try {
      const kind = await updates.switchChannel(channel, async () => {
        try {
          const unlocked = channelState?.unlocked === true || unlock
          await channelSettings.save(channel, unlocked)
          configVersion = '1'
          if (channelState !== undefined) channelState = { ...channelState, unlocked }
        } catch (error) {
          if (channelSaveFailure(error) === 'uncertain') {
            configVersion = '0'
            updates.suspendConfiguration('desktop update: settings save outcome is unknown')
            publishChannel({
              channel: updates.selectedChannel,
              unlocked: channelState?.unlocked ?? false,
              changing: true,
              error: 'read',
            })
          }
          throw error
        }
      })
      if (kind === 'applied') void mandatoryPolicy?.check('channel-change', true).catch((error: unknown) => { console.error(error) })
      return {
        kind,
        state: publishChannel({
          channel: updates.selectedChannel,
          unlocked: channelState.unlocked,
          changing: --channelRequests > 0,
        }),
      }
    } catch (error) {
      console.error('desktop update: channel change failed', error)
      const state = publishChannel({ ...channelState, changing: --channelRequests > 0,
        ...(updates.configurationFailure === 'cleanup' ? { error: 'cleanup' as const } : {}) })
      return { kind: 'failed', state, reason: channelSaveFailure(error) }
    }
  }
  ipcMain.handle(DESKTOP_IPC.updatesChannelSet, (event, channel: unknown) => {
    assertProductSender(event)
    return changeChannel(channel, false)
  })
  ipcMain.handle(DESKTOP_IPC.updatesChannelUnlock, (event) => {
    assertProductSender(event)
    return changeChannel('nightly', true)
  })
  ipcMain.handle(DESKTOP_IPC.updatesStatus, (event) => {
    assertProductSender(event)
    return updatePresentation(updates.state)
  })
  ipcMain.handle(DESKTOP_IPC.deviceInfo, (event) => {
    assertProductSender(event)
    return readDeviceInfo()
  })
  ipcMain.handle(DESKTOP_IPC.onboardingApiKey, async (event) => {
    assertProductSender(event)
    return (await readWelcomeState()).hasApiKey
  })
  const fromProductDocument = (event: IpcMainEvent): boolean => {
    const window = mainWindow
    return window !== undefined && !window.isDestroyed() && event.sender === window.webContents
      && event.senderFrame === window.webContents.mainFrame && event.senderFrame.url.startsWith(`${SCHEME}://app/`)
  }
  ipcMain.on(DESKTOP_IPC.onboardingActive, (event, active: unknown) => {
    const window = mainWindow
    if (window === undefined || !fromProductDocument(event) || typeof active !== 'boolean') return
    window.setMinimumSize(active ? 960 : 520, 600)
    if (active) {
      const { width, height } = window.getBounds()
      if (width < 960) window.setSize(960, height)
    }
  })
  ipcMain.on(DESKTOP_IPC.sharedTextureImported, (event, id: unknown, result: unknown) => {
    if (fromProductDocument(event) && typeof id === 'number') textures.rendererImported(id, result)
  })
  ipcMain.on(DESKTOP_IPC.sharedTextureReleased, (event, id: unknown) => {
    if (fromProductDocument(event) && typeof id === 'number') textures.rendererReleased(id)
  })
  ipcMain.handle(DESKTOP_IPC.updatesOpen, async (event) => {
    assertProductSender(event)
    await openUpdatePrompt()
  })

  let configurationPrompt: Promise<void> | undefined
  const showConfigurationError = (): Promise<void> => {
    configurationPrompt ??= Promise.resolve().then(async () => {
      while (channelState?.error !== undefined) {
        const result = await ordinaryMessageBox({ type: 'error', title: locale.messages.updateFailedTitle,
          message: configurationMessage(channelState.error, locale.messages),
          ...{ detail: channelSettings.path,
            buttons: [locale.messages.updateReloadSettings, locale.messages.updateShowSettingsFile, locale.messages.updateClose],
            defaultId: 0, cancelId: 2,
            keepOpenAction: { index: 1, run: () => { shell.showItemInFolder(channelSettings.path) } },
            action: { index: 0, run: async () => {
              if (channelRequests > 0 || channelState === undefined) return false
              channelRequests++
              publishChannel({ ...channelState, changing: true })
              try {
                const loaded = await channelSettings.load()
                if (loaded.kind === 'error') {
                  configVersion = '0'
                  publishChannel({ ...channelState, changing: true, error: configurationFailure(loaded.error) })
                  return false
                }
                configVersion = loaded.configVersion
                channelState = { ...channelState, unlocked: loaded.unlocked }
                await updates.switchChannel(loaded.channel, async () => {})
                publishChannel({
                  channel: updates.selectedChannel,
                  unlocked: loaded.unlocked,
                  changing: true,
                })
                return true
              } catch (error) {
                console.error('desktop update: settings reload failed', error)
                publishChannel({ ...channelState,
                  ...(updates.configurationFailure === 'cleanup' ? { error: 'cleanup' as const } : {}) })
                return false
              } finally {
                publishChannel({ ...channelState, changing: --channelRequests > 0 })
              }
            } } },
        }, mandatoryUI?.confirmationWindow ?? currentDialogWindow())
        if (result.response !== 0) return
      }
    }).finally(() => { configurationPrompt = undefined })
    return configurationPrompt
  }

  let promptOperation: Promise<void> | undefined
  let policyAuthenticationQueued = false
  /** Present check results only while their captured channel revision remains current. */
  const openUpdatePrompt = (manual = false): Promise<void> => {
    if (channelState?.error !== undefined) {
      return showConfigurationError()
    }
    if (authenticationOperation !== undefined) {
      policyAuth?.focus(); updateDialog.focus()
    }
    if (!isMandatory() && (updates.state.phase === 'downloading' || updates.state.phase === 'verifying')) {
      if (updateDialog.isOpen) {
        updateDialog.focus()
        return Promise.resolve()
      }
      const options = { type: 'info' as const, title: locale.messages.updateCheckTitle,
        message: updates.state.phase === 'downloading' ? locale.messages.updateDownloadInProgress : locale.messages.updateVerifying,
        detail: updates.state.phase === 'downloading' ? locale.messages.updateDownloadDetail : '', buttons: [locale.messages.updateClose], cancelId: 0,
      }
      return ordinaryMessageBox(options).then(() => {}).catch(async (error: unknown) => {
        console.error(error)
        try { await dialog.showMessageBox(options) }
        catch (nativeError) { console.error(nativeError) }
      })
    }
    let failedOperation: 'check' | 'download' | 'install' = 'check'
    promptOperation ??= Promise.resolve().then(async () => {
      if (manual) updateJournal?.action('check-requested')
      const joinedPolicyAuthentication = authenticationOperation !== undefined
      if (joinedPolicyAuthentication) await authenticatePolicy()
      if (isMandatory()) {
        mandatoryUI?.focus()
        if (manual) await Promise.all([checkPolicyManually(), updateSchedule.check(true)])
        return
      }
      let controller: AbortController | undefined
      let progress: Promise<unknown> | undefined
      try {
        let state = updates.state
        const revision = updates.revision
        if (manual || state.phase === 'idle' || (state.phase === 'error' && state.failedOperation === 'check')) {
          controller = new AbortController()
          ordinaryDialogs.add(controller)
          const parent = currentDialogWindow()
          progress = parent === undefined ? Promise.resolve() : updateDialog.show(parent, { type: 'info', title: locale.messages.updateCheckTitle,
            message: locale.messages.updateChecking, buttons: [locale.messages.later], cancelId: 0, signal: controller.signal })
          if (!joinedPolicyAuthentication) {
            void checkPolicyManually('deferred').catch((error: unknown) => { console.error(error) })
          }
          state = await updateSchedule.check(true)
        }
        if (revision !== updates.revision) return
        if (isMandatory()) { mandatoryUI?.focus(); return }
        if (state.phase === 'error' && state.failedOperation === 'check') { await showUpdateFailure(state); return }
        if (state.phase === 'idle') {
          await ordinaryMessageBox({ type: 'info', title: locale.messages.updateCheckTitle,
            message: locale.messages.updateCurrent,
            detail: formatDesktopMessage(locale.messages.updateCurrentDetail, { version: app.getVersion() }) })
          return
        }
        if (state.phase === 'ready' || (state.phase === 'error' && state.failedOperation === 'install')) {
          if (state.version !== undefined) {
            failedOperation = 'install'
            await showUpdateFailure(await updates.install(state.version, revision))
          }
          return
        }
        if (state.phase !== 'available' && !(state.phase === 'error' && state.failedOperation === 'download')) return
        if (manual) {
          const result = await ordinaryMessageBox({ title: locale.messages.updateCheckTitle,
            message: formatDesktopMessage(locale.messages.updateAvailable, { version: state.version ?? '' }),
            detail: locale.messages.updateDetail,
            buttons: [locale.messages.updateDownload], cancelId: 1 })
          if (result.response !== 0) return
        }
        if (!isMandatory() && state.version !== undefined) {
          controller?.abort()
          failedOperation = 'download'
          await showUpdateFailure(await downloadUpdate(state.version, revision))
        }
      } finally {
        controller?.abort()
        if (controller !== undefined) ordinaryDialogs.delete(controller)
        await progress
      }
    }).catch((error: unknown) => showUpdateFailure({ phase: 'error', failedOperation,
      message: desktopErrorState(error).message }))
      .finally(() => { promptOperation = undefined; flushQueuedPolicyAuthentication() })
    return promptOperation
  }

  let authenticationOperation: Promise<DesktopPolicyState | undefined> | undefined
  const authenticatePolicy = () => {
    if (authenticationOperation !== undefined) { policyAuth?.focus(); updateDialog.focus() }
    authenticationOperation ??= runPolicyAuthentication().finally(() => { authenticationOperation = undefined })
    return authenticationOperation
  }
  const flushQueuedPolicyAuthentication = (): void => {
    if (!policyAuthenticationQueued || promptOperation !== undefined || authenticationOperation !== undefined
      || isMandatory() || quitting) return
    policyAuthenticationQueued = false
    void authenticatePolicy().catch((error: unknown) => { console.error(error) })
  }
  const queuePolicyAuthentication = (): void => {
    if (!desktopSettings.updates.allowTestAuthPopupWindow) return
    if (authenticationOperation !== undefined) {
      policyAuth?.focus(); updateDialog.focus()
      return
    }
    policyAuthenticationQueued = true
    flushQueuedPolicyAuthentication()
  }
  const runPolicyAuthentication = async () => {
    if (!desktopSettings.updates.allowTestAuthPopupWindow
      || policyAuth === undefined || mandatoryPolicy === undefined || quitting) return undefined
    const parent = mandatoryUI?.confirmationWindow ?? currentDialogWindow()
    if (parent === undefined) return undefined
    const consent = await updateDialog.show(parent, { type: 'info', title: locale.messages.policyLoginTitle,
      message: locale.messages.policyLoginRequired, buttons: [locale.messages.policyLogin, locale.messages.later], cancelId: 1 })
    if (consent.response !== 0 || isQuitting()) return undefined
    const outcome = await policyAuth.login()
    if (isQuitting() || outcome === 'cancelled') return undefined
    if (outcome === 'failed') {
      await updateDialog.show(parent, { type: 'error', title: locale.messages.policyLoginTitle,
        message: locale.messages.policyLoginFailed, buttons: [locale.messages.updateAcknowledge], cancelId: 0 })
      return undefined
    }
    // Drain a pre-login request before asking the server to evaluate the new cookies.
    await mandatoryPolicy.check('login-return')
    if (isQuitting()) return undefined
    return mandatoryPolicy.check('login-return', true)
  }

  const checkPolicyManually = async (authentication: 'immediate' | 'deferred' = 'immediate') => {
    if (authenticationOperation !== undefined) return authenticatePolicy()
    const policy = await mandatoryPolicy?.check('manual', true)
    if (policy?.error !== 'authentication-required' || !desktopSettings.updates.allowTestAuthPopupWindow) return policy
    if (authentication === 'immediate') return authenticatePolicy()
    queuePolicyAuthentication()
    return policy
  }

  const automaticCheck = (): void => {
    if (!quitting) void mandatoryPolicy?.check('foreground-or-resume').catch((error: unknown) => { console.error(error) })
    if (!quitting) void updateSchedule.check().catch((error: unknown) => { console.error(error) })
  }
  powerMonitor.on('resume', automaticCheck)
  app.on('will-quit', () => {
    updateSchedule.dispose()
    powerMonitor.off('resume', automaticCheck)
    updates.dispose()
  })

  const applicationIconPath = development ? join(app.getAppPath(), 'resources', 'icon-windows.png')
    : join(process.resourcesPath, 'icon.png')
  app.setAboutPanelOptions({
    applicationName: 'Magua',
    applicationVersion: app.getVersion(),
    // The release has no separate build number; omit Electron's bundle version.
    version: '',
    copyright: '',
    iconPath: applicationIconPath,
  })
  // A custom application menu replaces Electron's default menu, so macOS needs
  // its standard menus and application hide commands declared explicitly.
  // Keep app.name stable: Electron derives its default userData directory from it.
  const darwin = process.platform === 'darwin'
  // A copy of Electron 44's macOS Edit menu that binds Paste and Match Style to Shift+Command+V
  // (#7782) and keeps Electron's Option+Shift+Command+V as a hidden alias.
  const macEditMenu = (messages: DesktopMessages): MenuItemConstructorOptions => ({ role: 'editMenu', submenu: [
    { role: 'undo' },
    { role: 'redo' },
    { type: 'separator' },
    { role: 'cut' },
    { role: 'copy' },
    { role: 'paste' },
    { role: 'pasteAndMatchStyle', accelerator: 'Shift+Command+V' },
    { role: 'pasteAndMatchStyle', accelerator: 'Option+Shift+Command+V', visible: false, acceleratorWorksWhenHidden: true },
    { role: 'delete' },
    { role: 'selectAll' },
    { type: 'separator' },
    { label: messages.substitutionsMenu, submenu: [
      { role: 'showSubstitutions' },
      { type: 'separator' },
      { role: 'toggleSmartQuotes' },
      { role: 'toggleSmartDashes' },
      { role: 'toggleTextReplacement' },
    ] },
    { label: messages.speechMenu, submenu: [{ role: 'startSpeaking' }, { role: 'stopSpeaking' }] },
  ] })
  const platformMenus = (): MenuItemConstructorOptions[] => darwin
    ? [shortcuts.fileMenu(currentDesktopLocale().messages, () => packagedMac && inFriends), macEditMenu(currentDesktopLocale().messages), { role: 'windowMenu' }]
    : [{ role: 'editMenu' }]
  const hideCommands: MenuItemConstructorOptions[] = darwin
    ? [{ role: 'hide', label: currentDesktopLocale().messages.hideApplication },
      { role: 'hideOthers', label: currentDesktopLocale().messages.hideOtherApplications },
      { role: 'unhide', label: currentDesktopLocale().messages.showAllApplications }, { type: 'separator' }]
    : []
  const applicationItems = (): MenuItemConstructorOptions[] => [
    // Windows has no system About panel; Electron's fallback is a plain
    // message box, so the shell shows its own dimmed dialog instead.
    process.platform === 'win32'
      ? { label: currentDesktopLocale().messages.aboutMenu,
        click: () => { void showAbout().catch((error: unknown) => { console.error(error) }) } }
      : { label: currentDesktopLocale().messages.aboutMenu, role: 'about' },
    { type: 'separator' },
    shortcuts.settingsMenuItem(currentDesktopLocale().messages.settingsMenu,
      enteredWorkspace && !isMandatory(), () => { focusPrimaryWindow() }),
    { type: 'separator' },
    { label: currentDesktopLocale().messages.checkUpdatesMenu, click: () => { void openUpdatePrompt(true) } },
    ...process.platform === 'darwin' || process.platform === 'win32'
      ? [{ label: currentDesktopLocale().messages.cliCommandMenu, click: () => { void commandManager.show() } }] : [],
    ...(activeWorkspace === undefined ? [] : [
      { type: 'separator' as const },
      { label: currentDesktopLocale().messages.migrationPreview,
        click: () => { void previewMigration().catch((error: unknown) => { console.error(error) }) } },
      { label: currentDesktopLocale().messages.migrationLedger,
        click: () => { void showMigrationLedger().catch((error: unknown) => { console.error(error) }) } },
      { label: currentDesktopLocale().messages.fixedReferences,
        click: () => { void showFixedReferences().catch((error: unknown) => { console.error(error) }) } },
      { label: currentDesktopLocale().messages.readAudit,
        click: () => { void showReadAudit().catch((error: unknown) => { console.error(error) }) } },
    ]),
    { type: 'separator' },
    ...development ? [
      { label: currentDesktopLocale().messages.reloadPageMenu, role: 'reload' as const },
      { label: currentDesktopLocale().messages.restartAppHostMenu, click: () => {
        if (quitting) return
        app.relaunch()
        quitWithoutConfirmation()
      } },
    ] : [],
    { role: 'toggleDevTools', label: currentDesktopLocale().messages.toggleDevToolsMenu },
    { type: 'separator' },
    ...hideCommands,
    { role: 'quit', ...(darwin ? { label: currentDesktopLocale().messages.quitApplication }
      : process.platform === 'win32' ? { label: currentDesktopLocale().messages.exitApplication } : {}) },
  ]
  const devToolsF12Shortcut: MenuItemConstructorOptions = { role: 'toggleDevTools', visible: false, accelerator: 'F12' }
  const windowsDevToolsShortcuts: MenuItemConstructorOptions[] = [
    { role: 'toggleDevTools', visible: false },
    devToolsF12Shortcut,
  ]
  const refreshApplicationMenu = (): void => {
    Menu.setApplicationMenu(Menu.buildFromTemplate(process.platform === 'win32'
      ? windowsDevToolsShortcuts : [{
        label: darwin ? app.name : currentDesktopLocale().messages.application,
        submenu: [...applicationItems(), devToolsF12Shortcut],
      }, ...platformMenus()]))
    tray?.relabel()
  }
  refreshApplicationMenu()
  const trayIconPath = development ? join(app.getAppPath(), 'resources', 'tray-windows.ico') : join(process.resourcesPath, 'tray.ico')
  const drainWorkspaceSwitch = async (): Promise<WorkspaceDrainResult | undefined> => {
    const window = mainWindow
    if (window === undefined || window.isDestroyed() || window.webContents.isDestroyed()) return undefined
    if (!window.isVisible()) {
      window.show()
      window.focus()
    }
    try {
      let timer: NodeJS.Timeout | undefined
      const timeout = new Promise<null>((resolve) => {
        timer = setTimeout(() => { resolve(null) }, 15_000)
      })
      try {
        const drained: unknown = await Promise.race<unknown>([
          window.webContents.executeJavaScript(
            'typeof window.__maguaWorkspaceDrain === "function" ? window.__maguaWorkspaceDrain() : null', true),
          timeout,
        ])
        // Missing hook, rejection, a rejected save, a malformed revision, or a
        // timeout all abort the switch: a workspace swap must never run without
        // a confirmed save at a known revision.
        return parseWorkspaceDrainResult(drained)
      } finally {
        if (timer !== undefined) clearTimeout(timer)
      }
    } catch (error) {
      console.error('desktop workspace drain failed', error)
      return undefined
    }
  }
  const setWorkspaceFrozen = async (window: BrowserWindow | undefined, frozen: boolean): Promise<boolean> => {
    if (window === undefined || window.isDestroyed() || window.webContents.isDestroyed()) return false
    try {
      const result: unknown = await window.webContents.executeJavaScript(`(() => {
        document.body.inert = ${JSON.stringify(frozen)}
        document.documentElement.style.pointerEvents = ${JSON.stringify(frozen ? 'none' : '')}
        return true
      })()`, true)
      return result === true
    } catch (error) {
      console.error('desktop workspace freeze failed', error)
      return false
    }
  }
  let workspaceSwitchInFlight: Promise<boolean> | undefined
  const performWorkspaceSwitch = async (workspaceId: string, arrival: 'room' | 'tool' | 'select-copy', copy?: TrialCopy | Delivery): Promise<boolean> => {
    if (workspaceBackend === undefined) return false
    if (quitting || shuttingDown) return false
    if (lifecycleGate.reason !== undefined) {
      console.warn(`desktop: workspace switch ignored while ${lifecycleGate.reason} is being prepared`)
      return false
    }
    if (activeWorkspace?.workspaceId === workspaceId && backend.state.phase === 'ready') return true
    const beforeFreeze = await drainWorkspaceSwitch()
    if (beforeFreeze === undefined || !beforeFreeze.ok) return false
    const previousWindow = mainWindow
    const previousBounds = previousWindow?.getBounds()
    if (previousWindow !== undefined && !await setWorkspaceFrozen(previousWindow, true)) return false
    // Freeze first, then drain again: the saved revision must be unchanged, so
    // input accepted between the first drain and the freeze either got saved
    // before the freeze or cancels the switch instead of being silently lost.
    const afterFreeze = await drainWorkspaceSwitch()
    if (!sameDrainRevision(beforeFreeze, afterFreeze)) {
      if (afterFreeze !== undefined && afterFreeze.ok) {
        console.error(
          'desktop workspace switch aborted: editor revision changed after freeze '
          + `(${String(beforeFreeze.revision)} -> ${String(afterFreeze.revision)})`,
        )
      }
      await setWorkspaceFrozen(previousWindow, false)
      return false
    }
    return await commitWorkspaceSwitch({
      previousWorkspaceId: activeWorkspace?.workspaceId,
      targetWorkspaceId: workspaceId,
      previousWindow,
      currentWorkspaceId: () => activeWorkspace?.workspaceId,
      backendActiveId: () => workspaceBackend.activeId,
      setActiveWorkspace: activateWorkspaceState,
      setRegistryActive: id => workspaceBoot.registry.setActive(id),
      switchBackend: id => workspaceBackend.switchWorkspace(id),
      isQuitting: () => quitting || shuttingDown,
      createWindow: () => {
        // A BrowserWindow's session is fixed at creation, so swapping the
        // window is what gives the target workspace its own persistent storage.
        navigation = undefined
        const targetWindow = createMainWindow(workspaceId, previousBounds)
        switchedRenderers.set(targetWindow.webContents, arrival)
        if (copy && targetWindow.webContents) {
          const recipient = targetWindow.webContents
          if ('message' in copy) messagesForWindow.set(recipient, copy)
          else deliveries.set(recipient, copy)
          const release = (): void => { deliveries.delete(recipient); messagesForWindow.delete(recipient) }
          const expiry = setTimeout(release, 90_000)
          expiry.unref()
          recipient.once('destroyed', () => { clearTimeout(expiry); release() })
        }
        return targetWindow
      },
      navigateWindow: async () => { await navigateMain(applicationUrl) },
      showWindow: window => { window.show() },
      destroyWindow: window => { window.destroy() },
      isWindowDestroyed: window => window.isDestroyed(),
      setMainWindow: window => { mainWindow = window },
      unfreeze: async () => { await setWorkspaceFrozen(previousWindow, false) },
      logRestoreFailure: (message, error) => { console.error(message, error) },
      reportRollbackFailure: (error) => {
        console.error('desktop workspace switch rollback failed', error)
        reportFatal(error, 'main')
      },
      reportFailure: async (error) => {
        console.error('desktop workspace switch failed', error)
        await ordinaryMessageBox({
          type: 'error',
          title: currentDesktopLocale().messages.workspaceMenu,
          message: error instanceof Error ? error.message : String(error),
          buttons: [currentDesktopLocale().messages.updateAcknowledge],
        }).catch(() => undefined)
      },
    })
  }
  const switchWorkspace = async (workspaceId: string, arrival: 'room' | 'tool' | 'select-copy' = 'room', copy?: TrialCopy | Delivery): Promise<boolean> => {
    if (bootMenus.get(workspaceId)?.status === 'disabled') return false
    if (workspaceSwitchInFlight !== undefined || snapshotBusy) {
      console.warn('desktop: workspace switch ignored while another switch is in progress')
      return false
    }
    const perform = (): Promise<boolean> => performWorkspaceSwitch(workspaceId, arrival, copy)
    const chat = friendQuitGuard
    const source = activeWorkspace
    const leaveChat = packagedMac && inFriends && workspaceId !== activeWorkspace?.workspaceId
    if (leaveChat && (quitting || shuttingDown || lifecycleGate.reason || checkingWorkspaceQuit)) return false
    const task = leaveChat
      ? switchFromMacChat({
        guard: chat, active: () => inFriends && activeWorkspace === source && friendQuitGuard === chat,
        switchWorkspace: perform,
      }).catch((error: unknown) => {
        console.warn('desktop: chat could not prepare a workspace change', error)
        return false
      })
      : perform()
    workspaceSwitchInFlight = task
    try {
      return await task
    } finally {
      if (workspaceSwitchInFlight === task) workspaceSwitchInFlight = undefined
    }
  }
  ipcMain.handle(DESKTOP_IPC.workspaceSnapshot, async (event, action: unknown, id: unknown, title?: unknown) => {
    assertDesktopSender(event, ['app'])
    const current = activeWorkspace
    const window = mainWindow
    if (!window || event.sender !== window.webContents || event.senderFrame !== event.sender.mainFrame ||
      !current || !workspaceBackend || (packagedMac ? !workspaceElectronPaths.rendererStorage :
        !workspaceFenceModule || !rendererStorageFence)) return { error:'unavailable' }
    if (snapshotBusy || quitting || shuttingDown || lifecycleGate.reason) return {error:'busy'}
    if (action === 'open') {
      const match = selectable().find(m=>m.modeId === current.modeId && m.workspaceId === id)
      return match && await switchWorkspace(match.workspaceId,'room') ? {} : {error:'busy'}
    }
    if (action !== 'seed' && workspaceSwitchInFlight) return {error:'busy'}
    let frozen = false
    snapshotBusy = true
    try {
      const src = packagedMac && workspaceElectronPaths.rendererStorage
        ? await macSnapshotSource(workspaceRoot,current,workspaceElectronPaths.rendererStorage,app.getPath('appData'))
        : workspaceFenceModule && rendererStorageFence
          ? {root:workspaceRoot,current,vault:rendererStorageFence.root,fence:workspaceFenceModule}
          : undefined
      if (!src) return {error:'unavailable'}
      if (action === 'seed') {
        if (current.workspaceId !== id) return {error:'unavailable'}
        return { seed: await copySeed(src) }
      }
      if (action === 'save') {
        const before = await drainWorkspaceSwitch()
        if (!before?.ok || mainWindow !== window || !(frozen = await setWorkspaceFrozen(window,true)) ||
          !sameDrainRevision(before,await drainWorkspaceSwitch())) return {error:'busy'}
        window.webContents.session.flushStorageData()
        await takeSnapshot(src,async () => {
          if (mainWindow !== window || window.isDestroyed() || activeWorkspace !== current) throw Error('Snapshot changed')
          return window.webContents.executeJavaScript(
            "Object.keys(localStorage).filter(k=>k.startsWith('magua.')).map(k=>[k,localStorage.getItem(k)])")
        })
      } else if (action === 'restore' && typeof id === 'string') {
        await restoreSnapshot({...src,registry:workspaceBoot.registry},id)
      } else if (action === 'export' && typeof id === 'string') {
        if (!(await snapshots(src)).some(row=>row.id === id)) return {error:'invalid'}
        const result = await dialog.showSaveDialog(window,{
          defaultPath:'Magua-'+current.modeId+'-'+id.slice(0,13)+'.mgs',
          filters:[{name:'Magua',extensions:['mgs']}], properties:['dontAddToRecent'],
        })
        if (result.canceled || !result.filePath) return {canceled:true}
        if (quitting || mainWindow !== window || window.isDestroyed() || current !== activeWorkspace) return {error:'busy'}
        await exportSnapshot(src,id,result.filePath)
      } else if (action === 'import') {
        const result = await dialog.showOpenDialog(window,{
          filters:[{name:'Magua',extensions:['mgs']}],properties:['openFile','dontAddToRecent'],
        })
        const file = result.filePaths[0]
        if (result.canceled || !file) return {canceled:true}
        if (quitting || mainWindow !== window || window.isDestroyed() || current !== activeWorkspace) return {error:'busy'}
        await importSnapshot({...src,registry:workspaceBoot.registry},file)
      } else if ((action === 'archive' || action === 'unarchive' || action === 'rename') && typeof id === 'string') {
        const saved = await manageCopy({...src,registry:workspaceBoot.registry},id,action,title)
        if (bootMenus.has(id)) bootMenus.set(id,saved)
        refreshApplicationMenu()
      } else if (action === 'verify' && typeof id === 'string') {
        await verifySnapshot(src,id)
      } else if (action !== 'list') return {error:'unavailable'}
      const spaces = (await workspaceBoot.registry.load()).filter(m=>m.modeId === current.modeId).map(m=>({
        id:m.workspaceId,createdAt:m.createdAt,title:m.displayName,archived:m.status === 'disabled',
        ready:bootMenus.has(m.workspaceId) && m.status !== 'disabled',
      }))
      return {active:current.workspaceId,spaces,rows:await snapshots(src)}
    } catch (error) {
      const message = error instanceof Error ? error.message : ''
      const code = (error as NodeJS.ErrnoException)?.code
      console.warn('desktop: workspace snapshot failed',action,code ?? 'validation')
      return {error:code === 'ENOSPC' ? 'space' : code === 'EEXIST' && action === 'export' ? 'exists' :
        message === 'Wrong snapshot mode' ? 'mode' : message === 'Snapshot limit' ? 'limit' :
        message === 'Snapshot changed' ? 'changed' : 'invalid'}
    } finally {
      if (frozen) await setWorkspaceFrozen(window,false)
      snapshotBusy = false
    }
  })
  const readWorkspaceFile = async (workspaceId: string): Promise<void> => {
    const manifest = selectable().find(item => item.workspaceId === workspaceId)
    if (manifest === undefined) return
    const messages = currentDesktopLocale().messages
    // The picker awaits while the active workspace could switch underneath it.
    // The audit belongs to the workspace that owned the request, and to its
    // DSH_HOME, not to whichever workspace is active when the read finishes.
    const auditSourceId = activeWorkspace?.workspaceId
    const auditPaths = workspacePaths
    const picked = await dialog.showOpenDialog({
      title: messages.readOtherWorkspace,
      defaultPath: manifest.dataRoots.library,
      properties: ['openFile', 'dontAddToRecent'],
    })
    const file = picked.filePaths[0]
    if (picked.canceled || file === undefined) return
    const audit = (
      result: 'shown' | 'copied' | 'referenced' | 'too-large' | 'not-text' | 'copy-failed' | 'reference-failed' | 'error',
      bytes?: number,
      error?: string,
      destination?: string,
    ): void => {
      if (auditPaths === undefined) return
      void appendCrossModeReadAudit(join(auditPaths.dshHome, 'magua', 'cross-mode-reads.jsonl'), {
        at: new Date().toISOString(),
        sourceWorkspaceId: auditSourceId,
        targetWorkspaceId: workspaceId,
        file: basename(file),
        ...(bytes === undefined ? {} : { bytes }),
        result,
        ...(error === undefined ? {} : { error }),
        ...(destination === undefined ? {} : { destination }),
      }).catch((auditError: unknown) => {
        console.error('desktop cross-workspace audit failed', auditError)
      })
    }
    try {
      const canonicalRoot = await realpath(manifest.dataRoots.library)
      const canonicalFile = await realpath(file)
      if (!pathInsideRoot(canonicalRoot, canonicalFile)) {
        audit('error', undefined, 'outside workspace library')
        await dialog.showMessageBox({
          type: 'warning',
          title: messages.readOtherWorkspace,
          message: `${workspaceId} · ${basename(file)}`,
          detail: '只能读取该工作区 library 内的文件。',
          buttons: ['OK'],
        })
        return
      }
      const info = await stat(canonicalFile)
      if (!info.isFile()) return
      if (info.size > 1_000_000) {
        audit('too-large', info.size)
        await dialog.showMessageBox({
          type: 'warning',
          title: messages.readOtherWorkspace,
          message: `${workspaceId} · ${basename(file)}`,
          detail: `文件超过 1 MB（${String(info.size)} bytes），只读预览已取消。`,
          buttons: ['OK'],
        })
        return
      }
      const content = await readFile(canonicalFile, 'utf8')
      if (content.includes('\u0000')) {
        audit('not-text', info.size)
        await dialog.showMessageBox({
          type: 'warning',
          title: messages.readOtherWorkspace,
          message: `${workspaceId} · ${basename(file)}`,
          detail: '这不是可预览的文本文件。',
          buttons: ['OK'],
        })
        return
      }
      audit('shown', info.size)
      const preview = await dialog.showMessageBox({
        type: 'info',
        title: messages.readOtherWorkspace,
        message: `${workspaceId} · ${basename(file)}`,
        detail: content.slice(0, 8_000),
        buttons: [messages.copyToWorkspace, messages.cancel],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      if (preview.response !== 0) return
      const viewerId = auditSourceId
      const viewerManifest = viewerId === undefined
        ? undefined
        : workspaceBoot.manifests.find(item => item.workspaceId === viewerId)
      if (viewerId === undefined || viewerManifest === undefined) {
        await dialog.showMessageBox({
          type: 'error',
          title: messages.copyToWorkspace,
          message: formatDesktopMessage(messages.copyToWorkspaceFailed, { error: 'workspace-unavailable' }),
          buttons: [messages.updateAcknowledge],
        })
        return
      }
      const confirmation = await dialog.showMessageBox({
        type: 'question',
        title: messages.copyToWorkspace,
        message: formatDesktopMessage(messages.copyToWorkspaceConfirm, {
          file: basename(file),
          workspace: workspaceId,
        }),
        buttons: [messages.copy, messages.cancel],
        defaultId: 1,
        cancelId: 1,
        noLink: true,
      })
      if (confirmation.response !== 0) return
      try {
        const copied = await copyConfirmedCrossModeFile({
          viewerWorkspaceId: viewerId,
          sourceWorkspaceId: workspaceId,
          viewerLibraryRoot: viewerManifest.dataRoots.library,
          sourceName: basename(file),
          content,
          explicit: true,
          confirmed: true,
        })
        audit('copied', info.size, undefined, copied.relativePath)
        const referenceChoice = await dialog.showMessageBox({
          type: 'info',
          title: messages.createFixedReference,
          message: basename(file),
          detail: `${formatDesktopMessage(messages.copyToWorkspaceDone, { target: copied.relativePath })}\n\n${messages.fixedReferenceOffer}`,
          buttons: [messages.createFixedReference, messages.updateAcknowledge],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
        })
        if (referenceChoice.response === 0) {
          try {
            const referenced = await createConfirmedCrossModeReference({
              viewerWorkspaceId: viewerId,
              sourceWorkspaceId: workspaceId,
              viewerLibraryRoot: viewerManifest.dataRoots.library,
              metadataPath: copied.metadataPath,
              explicit: true,
              confirmed: true,
            })
            audit('referenced', info.size, undefined, referenced.referencePath)
            await dialog.showMessageBox({
              type: 'info',
              title: messages.createFixedReference,
              message: formatDesktopMessage(messages.fixedReferenceCreated, { reference: referenced.referenceId }),
              detail: referenced.referencePath,
              buttons: [messages.updateAcknowledge],
              noLink: true,
            })
          } catch (referenceError) {
            const code = referenceError instanceof Error
              ? referenceError.message.match(/^[A-Z][A-Z0-9_]+/u)?.[0] ?? 'REFERENCE_FAILED'
              : 'REFERENCE_FAILED'
            audit('reference-failed', info.size, code)
            await dialog.showMessageBox({
              type: 'error',
              title: messages.createFixedReference,
              message: formatDesktopMessage(messages.fixedReferenceFailed, { error: code }),
              buttons: [messages.updateAcknowledge],
              noLink: true,
            })
          }
        }
      } catch (copyError) {
        const code = copyError instanceof Error
          ? copyError.message.match(/^[A-Z][A-Z0-9_]+/u)?.[0] ?? 'COPY_FAILED'
          : 'COPY_FAILED'
        audit('copy-failed', info.size, code)
        await dialog.showMessageBox({
          type: 'error',
          title: messages.copyToWorkspace,
          message: formatDesktopMessage(messages.copyToWorkspaceFailed, { error: code }),
          buttons: [messages.updateAcknowledge],
          noLink: true,
        })
      }
    } catch (error) {
      audit('error', undefined, 'read-failed')
      console.error('desktop cross-workspace read failed', error)
    }
  }
  const previewMigration = async (): Promise<void> => {
    const targetPaths = workspacePaths
    const workspace = activeWorkspace
    if (targetPaths === undefined || workspace === undefined) return
    const messages = currentDesktopLocale().messages
    const picked = await dialog.showOpenDialog({
      title: messages.migrationPreview,
      properties: ['openDirectory', 'dontAddToRecent'],
    })
    const sourceRoot = picked.filePaths[0]
    if (picked.canceled || sourceRoot === undefined) return
    try {
      const preview = await previewDirectoryMigration({
        sourceRoot,
        targetRoot: targetPaths.documentsDirectory,
        workspaceId: workspace.workspaceId,
        ledgerPath: join(targetPaths.dshHome, 'magua', 'migration-ledger.json'),
        ledgerOwnerRoot: join(workspaceRoot, 'workspaces', workspace.workspaceId),
      })
      const report = preview.result.report
      const details: string[] = []
      if (report.total === 0) details.push(messages.migrationPreviewEmpty)
      const itemDetails = migrationPreviewDetails(preview)
      if (itemDetails !== '') details.push(itemDetails)
      await ordinaryMessageBox({
        type: 'info',
        title: messages.migrationPreview,
        message: formatDesktopMessage(messages.migrationPreviewDetail, {
          files: String(report.total),
          planned: String(report.planned),
          failed: String(report.failed),
          skipped: String(preview.plan.skipped.length),
          target: targetPaths.documentsDirectory,
        }),
        detail: details.join('\n\n'),
        buttons: [messages.updateAcknowledge],
      })
    } catch (error) {
      console.error('desktop migration preview failed', error)
      await ordinaryMessageBox({
        type: 'error',
        title: messages.migrationPreview,
        message: formatDesktopMessage(messages.migrationPreviewFailed, {
          error: error instanceof Error ? error.message : String(error),
        }),
        buttons: [messages.updateAcknowledge],
      })
    }
  }
  const showMigrationLedger = async (): Promise<void> => {
    const targetPaths = workspacePaths
    if (targetPaths === undefined) return
    const messages = currentDesktopLocale().messages
    try {
      const entries = await loadMigrationLedger(
        join(targetPaths.dshHome, 'magua', 'migration-ledger.json'),
        30,
        activeWorkspace === undefined ? undefined : join(workspaceRoot, 'workspaces', activeWorkspace.workspaceId),
      )
      if (entries.length === 0) {
        await ordinaryMessageBox({
          type: 'info',
          title: messages.migrationLedger,
          message: messages.migrationLedgerEmpty,
          buttons: [messages.updateAcknowledge],
        })
        return
      }
      const detail = entries.map(entry =>
        `${entry.updatedAt}  ${entry.status}  ${entry.sourceId} → ${entry.targetWorkspaceId}`).join('\n')
      await ordinaryMessageBox({
        type: 'info',
        title: messages.migrationLedger,
        message: String(entries.length),
        detail,
        buttons: [messages.updateAcknowledge],
      })
    } catch (error) {
      console.error('desktop migration ledger read failed', error)
      await ordinaryMessageBox({
        type: 'error',
        title: messages.migrationLedger,
        message: formatDesktopMessage(messages.migrationPreviewFailed, {
          error: error instanceof Error ? error.message : String(error),
        }),
        buttons: [messages.updateAcknowledge],
      })
    }
  }
const showFixedReferences = async (): Promise<void> => {
    const target = activeWorkspace
    if (target === undefined) return
    const messages = currentDesktopLocale().messages
    const library = target.dataRoots.library
    try {
      await showFixedReferencesDialog({
        messages,
        list: () => listCrossModeReferences(library),
        read: referenceId => readCrossModeReferencePreview(library, referenceId),
        revoke: referenceId => revokeCrossModeReference(library, referenceId),
        show: options => ordinaryMessageBox(options),
      })
    } catch (error) {
      console.error('desktop fixed references failed', error)
      await ordinaryMessageBox({
        type: 'error',
        title: messages.fixedReferences,
        message: formatDesktopMessage(messages.fixedReferenceRevokeFailed, {
          error: error instanceof Error ? error.message : String(error),
        }),
        buttons: [messages.updateAcknowledge],
      })
    }
}
const showReadAudit = async (): Promise<void> => {
  const paths = workspacePaths
  if (paths === undefined) return
  const messages = currentDesktopLocale().messages
  try {
    const entries = await loadCrossModeReadAudit(join(paths.dshHome, 'magua', 'cross-mode-reads.jsonl'), 30)
    if (entries.length === 0) {
      await ordinaryMessageBox({
        type: 'info',
        title: messages.readAudit,
        message: messages.readAuditEmpty,
        buttons: [messages.updateAcknowledge],
      })
      return
    }
    const detail = entries.map(entry =>
      `${entry.at}  ${entry.sourceWorkspaceId ?? '-'} → ${entry.targetWorkspaceId}  ${entry.file}  ${entry.result}`).join('\n')
    await ordinaryMessageBox({
      type: 'info',
      title: messages.readAudit,
      message: String(entries.length),
      detail,
      buttons: [messages.updateAcknowledge],
    })
  } catch (error) {
    console.error('desktop read audit failed', error)
    await ordinaryMessageBox({
      type: 'error',
      title: messages.readAudit,
      message: error instanceof Error ? error.message : String(error),
      buttons: [messages.updateAcknowledge],
    })
  }
}
if (process.platform === 'win32') {
    // The tray is the way back to a hidden window; without it, relaunching the application still focuses it.
    try {
      tray = new DesktopTray({ iconPath: trayIconPath, locale: currentDesktopLocale,
        open: () => { focusPrimaryWindow() }, quit: () => { app.quit() },
        workspaces: () => activeWorkspace === undefined
          ? []
          : workspaceMenuEntries(selectable(), activeWorkspace.workspaceId),
        activateWorkspace: (workspaceId) => { void switchWorkspace(workspaceId) },
        readWorkspaceFile: (workspaceId) => { void readWorkspaceFile(workspaceId) },
        ...(activeWorkspace === undefined ? {} : {
          previewMigration: () => { void previewMigration() },
          showMigrationLedger: () => { void showMigrationLedger() },
          showFixedReferences: () => { void showFixedReferences() },
        }) })
    } catch (error) { console.warn('desktop tray: unavailable', error) }
  }
  const backgroundNotice = process.platform === 'win32'
    ? new DesktopBackgroundNotice({ markerPath: join(app.getPath('userData'), 'background-close-confirmed'),
      locale: () => locale, show: ordinaryMessageBox, focus: () => { updateDialog.focus() } })
    : undefined
  const quitConfirmation = new DesktopQuitConfirmation({
    locale: () => locale,
    // Every started workspace Host may have work; quitting stops all of them.
    inspect: () => {
      const hosts = startedHosts()
      if (hosts.length === 0) return undefined
      return Promise.all(hosts.map(host => host.inspectQuit().catch(() => 'unknown' as const)))
        .then(results => mergeQuitInspections(results) ?? 'unknown')
    },
    // No owner window: a hidden window stays hidden and the native box is its own top-level window.
    show: options => dialog.showMessageBox(options),
    // macOS raises the open alert with the application; Electron exposes no handle to the Windows task
    // dialog, so a repeated request there only joins the open decision.
    focus: () => { if (process.platform === 'darwin') app.focus({ steal: true }) },
    // The task dialog draws its main icon at the system icon size; the multi-size ICO yields that
    // size directly, where the 1024 px PNG would be scaled down by GDI.
    ...(process.platform === 'win32' ? { icon: nativeImage.createFromPath(trayIconPath) } : {}),
  })

  if (process.platform === 'win32') {
    ipcMain.handle(DESKTOP_IPC.windowsMenu, (event, name: unknown, x: unknown, y: unknown) => {
      assertDesktopSender(event, ['app'])
      if (mainWindow === undefined || event.sender !== mainWindow.webContents
        || event.senderFrame !== mainWindow.webContents.mainFrame) throw new Error('desktop menu: rejected sender')
      if ((name !== 'application' && name !== 'edit' && name !== 'workspace')
        || typeof x !== 'number' || typeof y !== 'number' || !Number.isFinite(x) || !Number.isFinite(y)
        || x < 0 || y < 0 || x > 100_000 || y > 100_000) throw new Error('desktop menu: invalid popup request')
      const window = mainWindow
      // Editor-owned history listens to key events rather than Chromium's native undo stack.
      const editItem = (label: string, keyCode: string, modifiers: Array<'control'>, accelerator?: string): MenuItemConstructorOptions => ({
        label,
        ...(accelerator === undefined ? {} : { accelerator }),
        click: () => {
          shortcuts.sendEditingKey(keyCode, modifiers)
        },
      })
      const items: MenuItemConstructorOptions[] = name === 'application' ? (activeWorkspace === undefined
        ? applicationItems()
        : [
            { label: currentDesktopLocale().messages.settingsMenu,
              click: () => { window.webContents.send(DESKTOP_IPC.windowsMenu, 'author-settings') } },
            { type: 'separator' },
            { role: 'quit', label: currentDesktopLocale().messages.exitApplication },
          ]) : name === 'workspace' ? (
        (workspaceBackend?.list() ?? []).length === 0
          ? [{ label: currentDesktopLocale().messages.workspaceMenu, enabled: false }]
          : (workspaceBackend?.list() ?? []).filter(entry=>bootMenus.get(entry.id)?.status !== 'disabled').map(entry => ({
            label: bootMenus.get(entry.id)?.displayName ?? entry.label,
            type: 'radio' as const,
            checked: entry.active,
            enabled: entry.status !== 'starting',
            click: () => { void switchWorkspace(entry.id) },
          }))
      ) : [
        editItem(currentDesktopLocale().messages.undo, 'Z', ['control'], 'Ctrl+Z'),
        editItem(currentDesktopLocale().messages.redo, 'Y', ['control'], 'Ctrl+Y'),
        { type: 'separator' },
        editItem(currentDesktopLocale().messages.cut, 'X', ['control'], 'Ctrl+X'),
        editItem(currentDesktopLocale().messages.copy, 'C', ['control'], 'Ctrl+C'),
        editItem(currentDesktopLocale().messages.paste, 'V', ['control'], 'Ctrl+V'),
        editItem(currentDesktopLocale().messages.delete, 'Delete', []),
        { type: 'separator' },
        editItem(currentDesktopLocale().messages.selectAll, 'A', ['control'], 'Ctrl+A'),
      ]
      const zoom = mainWindow.webContents.getZoomFactor()
      return new Promise<void>((resolve) => {
        Menu.buildFromTemplate(items).popup({ window, x: Math.round(x * zoom), y: Math.round(y * zoom), callback: resolve })
      })
    })
    ipcMain.on(DESKTOP_IPC.windowsAppearance, (event, _language: unknown, color: unknown, symbolColor: unknown) => {
      if (mainWindow === undefined || event.sender !== mainWindow.webContents
        || event.senderFrame !== mainWindow.webContents.mainFrame) return
      if (!event.senderFrame.url.startsWith(`${SCHEME}://app/`)) return
      // Document lang starts as English before Host locale bootstrap; only localeChanged owns shell language.
      // Empty colors precede client stylesheet installation; only CSS color values cross IPC.
      const validColor = (value: unknown): value is string => typeof value === 'string'
        && /^(?:#[\da-f]{3,8}|rgba?\([\d.,%\s]+\))$/iu.test(value)
      if (validColor(color) && validColor(symbolColor)) mainWindow.setTitleBarOverlay({ color, symbolColor })
    })
  }

  const hideMainWindow = (window: BrowserWindow): void => {
    if (process.platform === 'darwin' && window.isFullScreen()) {
      // Hiding a fullscreen window leaves an empty black space; leave fullscreen first.
      window.once('leave-full-screen', () => { if (!window.isDestroyed()) window.hide() })
      window.setFullScreen(false)
    } else {
      window.hide()
    }
  }
  // Decide before constructing the first renderer, including development policy overrides.
  if (typeof manifest !== 'object' || manifest === null) throw new Error('desktop policy: invalid application manifest')
  const developmentPolicy = app.isPackaged ? undefined : process.env.DSH_DESKTOP_MANDATORY_UPDATE_CONFIG
  const policyInput: unknown = app.isPackaged
    ? ('dshMandatoryUpdatePolicy' in manifest ? manifest.dshMandatoryUpdatePolicy : undefined)
    : developmentPolicy === undefined ? undefined : JSON.parse(developmentPolicy) as unknown
  const policyConfig = resolveDesktopPolicyConfig(policyInput, !app.isPackaged)

  const createMainWindow = (
    workspaceId?: string,
    bounds?: { x: number; y: number; width: number; height: number },
  ): BrowserWindow => {
    const window = createWindow(appPreload, false, true, workspaceSessionPartition(workspaceId), policyConfig !== undefined, product)
    if (bounds !== undefined) window.setBounds(bounds)
    registerHostSession(window.webContents.session)
    mainWindow = window
    browserGuests.bind(window, (guest, name) => shortcuts.attachGuest(window, guest, name))
    shortcuts.attach(window)
    window.on('focus', automaticCheck)
    // Closing hides: the page and the Host keep running, and the next show resumes the same document.
    window.on('close', (event) => {
      if (quitting || shellInstallerOwnsQuit || sessionEnding) return
      event.preventDefault()
      if (updateDialog.isOpen) { updateDialog.focus(); return }
      const hide = (): void => {
        if (!quitting && !shellInstallerOwnsQuit && !sessionEnding && !window.isDestroyed()) hideMainWindow(window)
      }
      if (backgroundNotice === undefined) hide()
      else backgroundNotice.close(hide)
    })
    // A renderer beforeunload guard (for example an editor with unsaved text)
    // must not leave a confirmed quit half-finished after every Host and
    // resource has already been closed.
    window.webContents.on('will-prevent-unload', (event) => {
      if (quitting || shellInstallerOwnsQuit || sessionEnding) event.preventDefault()
    })
    if (process.platform === 'win32') {
      // Shutdown, restart, and log-off must not wait on a confirmation. query-session-end is only a
      // question that another application can veto without any follow-up message, so it does not count.
      window.on('session-end', () => { sessionEnding = true })
    } else {
      // The macOS power-off notification arrives before the terminate request; a cancelled shutdown
      // leaves the process running, and user attention on the window shows the session continues.
      window.on('focus', () => { sessionEnding = false })
      window.on('show', () => { sessionEnding = false })
    }
    window.on('closed', () => {
      if (mainWindow !== window) return
      mainWindow = undefined
      void textures.reset().catch((error: unknown) => { console.error('Shared texture cleanup failed', error) })
    })
    window.webContents.on('console-message', (details) => {
      if (details.level !== 'error') return
      rendererConsole.push(`${details.sourceId}:${String(details.lineNumber)} ${details.message}`)
    })
    window.webContents.on('did-fail-load', (_event, code, description, url, isMainFrame) => {
      if (isMainFrame && code !== -3 && !quitting && !window.isDestroyed()) {
        reportFatal(new Error(`Desktop page failed to load: ${url} (${String(code)}: ${description})`), 'renderer')
      }
    })
    window.webContents.on('preload-error', (_event, _path, error) => {
      if (!quitting && !window.isDestroyed()) reportFatal(error, 'renderer')
    })
    // Only a committed cross-document navigation replaces the document; cancelled, intercepted, and same-document
    // navigations keep its textures.
    window.webContents.on('did-navigate', () => {
      void textures.reset().catch((error: unknown) => { console.error('Shared texture cleanup after navigation failed', error) })
    })
    window.webContents.on('render-process-gone', (_event, details) => {
      void textures.reset().catch((error: unknown) => { console.error('Shared texture cleanup failed', error) })
      navigation = undefined
      if (!quitting && !window.isDestroyed() && details.reason !== 'clean-exit') {
        reportFatal(new Error(`Desktop renderer exited: ${details.reason}`), 'renderer')
      }
    })
    return window
  }
  const enterWorkspace = async ({ activate = true }: { activate?: boolean } = {}): Promise<void> => {
    if (quitting) return
    const window = mainWindow ?? createMainWindow()
    await navigateMain(applicationUrl)
    if (isQuitting() || recovery.active || window.isDestroyed()) return
    if (process.platform === 'win32') window.setBackgroundColor(chromeFallbackFill())
    if (activate) window.show()
    else window.showInactive()
    const wasInWorkspace = enteredWorkspace
    enteredWorkspace = true
    if (!wasInWorkspace) refreshApplicationMenu()
    if (welcomeWindow !== undefined) {
      welcomeWindow.close()
      window.webContents.send(DESKTOP_IPC.enterWorkspace)
    }
    welcomeWindow = undefined
    if (raiseAfterUpdate) {
      raiseAfterUpdate = false
      window.moveTop()
      window.focus()
    }
    if (activate && development && process.env.DSH_DESKTOP_OPEN_DEVTOOLS !== '0') {
      window.webContents.openDevTools({ mode: 'detach' })
    }
  }
  let openingWelcome: Promise<void> | undefined
  const showWelcome = (): Promise<void> => {
    if (quitting) return Promise.resolve()
    if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) {
      if (!welcomeWindow.isVisible()) void track('auth_page_view', {})
      welcomeWindow.show()
      welcomeWindow.focus()
      return Promise.resolve()
    }
    openingWelcome ??= (async () => {
      welcomeWindow = await openWelcomeWindow(locale, {
        analytics: track,
        analyticsEnabled: () => Promise.resolve(analyticsEnabled),
        takeNotice: () => {
          const notice = pendingWelcomeNotice
          pendingWelcomeNotice = undefined
          return Promise.resolve(notice)
        },
        startSignIn: async () => {
          if (welcomeBackend === undefined) throw new Error('desktop welcome: backend unavailable')
          return welcomeBackend.account.start(desktopClientMetadata(locale.id))
        },
        cancelSignIn: async (id) => {
          if (welcomeBackend === undefined) throw new Error('desktop welcome: backend unavailable')
          return welcomeBackend.account.cancel(id)
        },
        copySignInLink: async (id) => {
          const state = await welcomeBackend?.account.state()
          if (state?.attempt?.id !== id || state.attempt.phase !== 'waiting-browser' || state.attempt.authorizeUrl === undefined) {
            throw new Error('desktop welcome: login link is unavailable')
          }
          await clipboard.writeText(platformLoginUrl(state.attempt.authorizeUrl))
        },
        saveApiKey: async (apiKey) => {
          if (backend.host === undefined || welcomeBackend === undefined) return { ok: false }
          const saved = await welcomeBackend.save(apiKey)
          if (!saved.ok) return saved
          await enterWorkspace()
          return { ok: true }
        },
        skip: enterWorkspace,
      })
      const window = welcomeWindow
      window.once('closed', () => {
        void welcomeBackend?.account.state().then((state) => {
          if (state.attempt !== null && !enteredWorkspace) return welcomeBackend?.account.cancel(state.attempt.id)
          return undefined
        }).catch(() => undefined)
      })
      window.once('closed', () => {
        if (welcomeWindow === window) welcomeWindow = undefined
        if (enteredWorkspace || recovery.active) return
        // Nothing runs before the workspace opens. macOS keeps the Dock convention and drops the
        // unused main window so the next activation rebuilds the welcome; elsewhere the close quits.
        if (process.platform === 'darwin') mainWindow?.destroy()
        else app.quit()
      })
      if (isQuitting() || recovery.active || enteredWorkspace) window.close()
      else mainWindow?.hide()
    })().finally(() => { openingWelcome = undefined })
    return openingWelcome
  }
  const openInitialWindow = async (): Promise<void> => {
    if (quitting || recovery.active) return
    const entry = activeWorkspace && welcomeBackend?.readAppearance
      ? { appearance: await welcomeBackend.readAppearance() } : { login: await readWelcomeState() }
    const appearance = entry.appearance ?? entry.login
    if (isQuitting() || backend.state.phase !== 'ready') return
    nativeTheme.themeSource = appearance.themePreference
    locale = resolveDesktopStartupLocale(appearance.localePreference, systemLanguages)
    writeDesktopLocaleCache(app.getPath('userData'), locale.id)
    windowsLanguage = locale.id
    refreshApplicationMenu()
    // The isolated Magua hub offers service connections without requiring a
    // provider for local work. Keep the existing welcome for legacy profiles.
    if (entry.login && activeWorkspace === undefined && !enteredWorkspace && needsWelcome(entry.login)) {
      // A later login must retain its own activation policy instead of replaying startup focus.
      raiseAfterUpdate = false
      await showWelcome()
    } else {
      await enterWorkspace()
    }
  }
  focusPrimaryWindow = () => {
    if (quitting) return
    if (isMandatory()) { mandatoryUI?.focus(); return }
    const window = welcomeWindow ?? mainWindow
    if (window === undefined || window.isDestroyed()) {
      try { createMainWindow() } catch (error) { reportFatal(error, 'main'); return }
      void (backend.state.phase === 'ready' ? openInitialWindow() : navigateMain(applicationUrl)).catch((error: unknown) => { reportFatal(error, 'main') })
      return
    }
    // Startup and sign-out select the visible window before activation may reveal the workspace.
    if (window === mainWindow && !enteredWorkspace) return
    if (window.isMinimized()) window.restore()
    window.show()
    window.focus()
  }

  if (app.isPackaged || process.env.DSH_DESKTOP_DEV_APP === '1') app.setAsDefaultProtocolClient(maguaProtocol)
  app.on('open-url', (event, url) => {
    event.preventDefault()
    if (url === maguaProtocol + '://open' || url === maguaProtocol + '://open/' || url === 'magua://open' || url === 'magua://open/'
      || url === 'dsh://open' || url === 'dsh://open/') focusPrimaryWindow()
  })

  app.on('activate', (_event, hasVisibleWindows) => {
    if (!hasVisibleWindows) focusPrimaryWindow()
  })
  app.on('window-all-closed', () => {
    if (!quitting && process.platform !== 'darwin') app.quit()
  })
  if (process.platform !== 'win32') powerMonitor.on('shutdown', () => { sessionEnding = true })
  let checkingWorkspaceQuit = false
  const checkWorkspaceQuit = async (): Promise<boolean> => {
    if (!workspaceBackend || !enteredWorkspace || recovery.active || backend.state.phase !== 'ready') return true
    if (workspaceSwitchInFlight || checkingWorkspaceQuit) return false
    const current = mainWindow
    if (!current || current.isDestroyed() || current.webContents.isDestroyed()) return true
    checkingWorkspaceQuit = true
    let approved = false
    const chat = packagedMac && inFriends ? friendQuitGuard : undefined
    try {
      if (packagedMac && inFriends && (!chat || !await chat(true))) return false
      const before = await drainWorkspaceSwitch()
      if (!before?.ok || current !== mainWindow || !await setWorkspaceFrozen(current, true)) return false
      const frozen = await drainWorkspaceSwitch()
      if (current !== mainWindow || !sameDrainRevision(before, frozen)) return false
      approved = true
      return true
    } finally {
      if (!approved && !current.isDestroyed()) {
        if (chat) await chat(false).catch((error: unknown) => console.warn('desktop: chat could not resume', error))
        await setWorkspaceFrozen(current, false)
        current.show()
        current.focus()
        void current.webContents.executeJavaScript("window.dispatchEvent(new Event('magua:quit-blocked'))")
          .catch((error: unknown) => console.warn('desktop: unable to report quit cancellation', error))
      }
      checkingWorkspaceQuit = false
    }
  }
  const endWorkspaceRenderer = async (): Promise<void> => {
    if (!workspaceBackend || !mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isDestroyed()) return
    let timer: NodeJS.Timeout | undefined
    try {
      await Promise.race([
        mainWindow.webContents.executeJavaScript("window.dispatchEvent(new Event('magua:closing'))"),
        new Promise<void>(resolve => { timer = setTimeout(resolve, 600) }),
      ])
    } catch (error) {
      console.warn('desktop: review shutdown unavailable', error)
    } finally {
      if (timer) clearTimeout(timer)
    }
    // The confirmed window owns reconnecting SDK streams, too. Stop its
    // requests while the Host can still process the last acknowledgements.
    const window = mainWindow
    if (!window || window.isDestroyed() || window.webContents.isDestroyed()) return
    try {
      window.webContents.session.flushStorageData()
      await new Promise<void>(resolve => {
        timer = setTimeout(resolve, 1500)
        window.once('closed', () => resolve())
        window.close()
      })
    } catch (error) {
      console.warn('desktop: workspace window cleanup failed', error)
    } finally {
      if (timer) clearTimeout(timer)
    }
  }
  const finishQuit = (): void => {
    quitting = true
    shuttingDown = true
    updateJournal?.action('quit-requested')
    quitConfirmation.dispose()
    backgroundNotice?.dispose()
    tray?.dispose()
    stopAccount?.()
    if (welcomeWindow !== undefined && !welcomeWindow.isDestroyed()) welcomeWindow.hide()
    if (mainWindow !== undefined && !mainWindow.isDestroyed()) mainWindow.hide()
    updateSchedule.dispose()
    updateDialog.dispose()
    mandatoryUI?.dispose()
    void Promise.all([stopOperationReports(), Promise.resolve(mandatoryPolicy?.dispose()).then(() => policyAuth?.dispose()),
      endWorkspaceRenderer().then(() => closeBackend()).then(async () => { await operationJournal?.drain(500) }, async (error: unknown) => {
        await operationJournal?.drain(500)
        throw error
      }),
      platformView.dispose(),
      disposeFileDrag(),
    ].map(cleanup => cleanup.catch((error: unknown) => { console.error(error) })))
      .then(() => { app.quit() })
  }
  app.on('before-quit', (event) => {
    if (shellInstallerOwnsQuit) {
      shuttingDown = true
      quitConfirmation.dispose()
      backgroundNotice?.dispose()
      updateJournal?.action('quit-requested')
      tray?.dispose()
      updateDialog.dispose()
      mandatoryUI?.dispose()
      // Installation preparation already awaited Platform storage cleanup.
      void platformView.dispose().catch((error: unknown) => { console.error(error) })
      return
    }
    if (quitting) return
    event.preventDefault()
    if (skipQuitConfirmation || sessionEnding) { finishQuit(); return }
    if (checkingWorkspaceQuit || snapshotBusy || macAccountChange.pending) return
    const releaseQuitGate = lifecycleGate.begin('quit')
    void quitConfirmation.confirm().then(async (approved) => {
      if (quitting || shellInstallerOwnsQuit) return
      if (approved && await checkWorkspaceQuit()) { finishQuit(); return }
      releaseQuitGate()
      // A quit that started from closing the welcome window destroyed it; a cancelled quit needs it back.
      if (!enteredWorkspace && !recovery.active) void showWelcome().catch((error: unknown) => { reportFatal(error, 'main') })
    }).catch((error: unknown) => {
      releaseQuitGate()
      console.error(error)
      if (!workspaceBackend && !quitting && !shellInstallerOwnsQuit) finishQuit()
    })
  })

  mainWindow = createMainWindow(activeWorkspace?.workspaceId)
  markMacStart('window')
  // Destroying the sole window before the app installs its lifecycle handlers
  // can make Electron quit on a successful CI panel check.
  if (previewAccount && process.env.GITHUB_ACTIONS === 'true' && process.env.MAGUA_PANEL_SMOKE === '1' && account && friendsView) {
    const testWindow = new BrowserWindow({ show:false,width:1080,height:800 })
    try {
      await friendsView(testWindow,mkdtempSync(join(app.getPath('temp'),'magua-check-')),account,()=>true)
    } finally { testWindow.destroy() }
  }
  if (policyConfig !== undefined) {
    if (policyConfig.authentication === 'feishu-test') {
      policyAuth = new DesktopPolicyTestAuth(policyConfig.origin, policyConfig.allowedAuthOrigins, locale,
        () => mandatoryUI?.confirmationWindow ?? currentDialogWindow(),
        (event) => { console.info(`desktop policy authentication: ${event}`); updateJournal?.action(`policy-login-${event}`) })
    }
    if ((process.platform !== 'win32' && process.platform !== 'darwin' && process.platform !== 'linux') || (process.arch !== 'x64' && process.arch !== 'arm64')) throw new Error('desktop policy: unsupported platform')
    let wasBlocking = false
    mandatoryPolicy = new DesktopMandatoryUpdatePolicy(policyConfig, {
      platform: process.platform, arch: process.arch,
      get channel() { return updates.selectedChannel },
      bundledDshVersion: readBundledDshVersion(),
    }, (state) => {
      if (state.error !== 'authentication-required') policyAuthenticationQueued = false
      if (state.blocking) {
        for (const controller of ordinaryDialogs) controller.abort()
        if (!wasBlocking) updateDialog.cancel()
      }
      mandatoryUI?.sync()
      if (state.blocking && !wasBlocking) void updateSchedule.check(false, true).catch((error: unknown) => { console.error(error) })
      if (state.blocking !== wasBlocking) {
        wasBlocking = state.blocking
        refreshApplicationMenu()
      }
    }, policyAuth?.request, () => desktopClientMetadata(locale.id))
    const policy = mandatoryPolicy
    mandatoryUI = new DesktopMandatoryUpdateWindow({
      overlays: updateOverlays,
      preload: fileURLToPath(new URL('./preload-mandatory.cjs', import.meta.url)), locale,
      allowedPageOrigins: policyConfig.allowedPageOrigins, parent: () => mainWindow,
      policy: () => policy.state, update: () => updates.state,
      refresh: async () => {
        if (channelState?.error !== undefined) await showConfigurationError()
        if (channelState?.error === undefined) await Promise.all([checkPolicyManually(), updateSchedule.check(true)])
      },
      download: downloadUpdate, install: version => updates.install(version),
    })
    void mandatoryPolicy.check('launch').then((state) => {
      if (app.isPackaged && state.error === 'authentication-required' && !isQuitting()) queuePolicyAuthentication()
    }).catch((error: unknown) => { console.error(error) })
  }
  automaticCheck()
  await reconcileBackend().catch(() => undefined)
  // Window lifecycle callbacks run while backend startup is pending.
  if (isQuitting()) return
  const window = currentMainWindow()
  if (window !== undefined && development && process.env.DSH_DESKTOP_OPEN_DEVTOOLS !== '0') {
    window.webContents.openDevTools({ mode: 'detach' })
  }
  publishUpdate(updateState)
}

const ownsDesktopInstance = claimDesktopSingleInstance(app, () => { focusPrimaryWindow() })

if (ownsDesktopInstance) void app.whenReady().then(main).catch(async (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  console.error(error)
  const diagnosticFile = process.env.DSH_DESKTOP_DIAGNOSTIC_FILE
  if (diagnosticFile !== undefined) {
    await writeFile(diagnosticFile, `${error instanceof Error ? error.stack ?? message : message}\n`).catch(() => undefined)
  }
  reportFatal(error, 'main')
}).catch(async (error: unknown) => {
  console.error(error)
  shuttingDown = true
  await stopOperationReports()
  app.exit(1)
})
