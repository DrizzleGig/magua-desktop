/** Magua settings: ten direct destinations over the retained legacy sections. */
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react'
import type { BackupInfo, Book, CreateBackupOptions, Material } from '@magua/novel-core/types'
import type {
  DemandCategory, DemandPost, DemandStatus, LocalSkillBackupEntry, LocalSkillChange, LocalSkillFileInfo,
  LocalSkillManifest, LocalSkillSummary, LocalSkillTrashEntry, NovelStatus,
  SkillCatalogEntry, SkillCatalogReconciliation, SkillCatalogSnapshot, SkillReport, WritingBudgetStatus,
} from '@magua/api-novel/types'
import type { CredentialInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type { GlobalStandardProps, InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ThemePreference } from '@deepseek-ai/dsh-client-ui-theme/client'
import type { GlobalPreferenceKey } from '@magua/workspace-core/preferences'
import { advancedToolsEnabled, autosaveEnabled, backupKeep, setAdvancedTools, setAutosave, setBackupKeep, setTrashKeep, setTrashMaxAge, trashKeep, trashMaxAge } from './preferences.ts'
import { EDITOR_FONT_FAMILY_KEY, readEditorFontFamily, type EditorFontFamilyId } from './editor-typography.ts'
import { readOnboardingState } from './onboarding/state.ts'
import {
  ACCENT_CHANGED_EVENT,
  applyAccentColor,
  readAccentPreference,
  writeAccentPreference,
  type AccentColorScheme,
  type AccentPreference,
} from './appearance-accent.ts'
import {
  applySceneBackground,
  readSceneBackground,
  SCENE_BACKGROUND_CHANGED_EVENT,
  writeSceneBackground,
  type SceneBackgroundPreference,
} from './appearance-background.ts'
import {
  applyInterfaceDensity,
  INTERFACE_DENSITY_CHANGED_EVENT,
  readInterfaceDensity,
  writeInterfaceDensity,
  type InterfaceDensity,
} from './appearance-density.ts'
import {
  DEFAULT_PALETTE_SHORTCUT,
  SHORTCUTS_CHANGED_EVENT,
  commandShortcutConflict,
  formatShortcut,
  loadCommandShortcuts,
  loadPaletteShortcut,
  saveCommandShortcuts,
  savePaletteShortcut,
  type CommandShortcuts,
} from './shortcuts.ts'
import type { CustomProviderInput, CustomProviderSummary } from './byok.ts'
import { customProviderProblem } from './byok.ts'
import type { TaskEntry } from './TasksPage.tsx'
import {
  SETTINGS_SECTIONS as TABS,
  type SettingsSectionId as TabId,
} from './settings/settings-groups.ts'
import { SettingsGroupHeader } from './settings/SettingsGroupHeader.tsx'
import { GeneralSection } from './settings/sections/GeneralSection.tsx'
import { TierSettingsSection, type TierPlanSettings } from './settings/sections/TierSettingsSection.tsx'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import tokens from './design/magua-tokens.module.css'
import {
  DEFAULT_SETTINGS_DESTINATION,
  searchSettingsDestinations,
  settingsDestinationById,
  settingsDestinationMatchingControls,
  type SettingsDestinationId,
  type SettingsDestinationText,
} from './settings/destinations.ts'
import { WritingSection } from './settings/sections/WritingSection.tsx'
import { RetentionSection } from './settings/sections/RetentionSection.tsx'
import { AppearanceSection } from './settings/sections/AppearanceSection.tsx'
import { addLeaveGuard } from './workspace/leave-guard.ts'
import { ExtensionsSection, type PendingSkillRollback } from './settings/sections/ExtensionsSection.tsx'
import { StorageSection } from './settings/sections/StorageSection.tsx'
import { PrivacySection } from './settings/sections/PrivacySection.tsx'
import { MemorySection } from './settings/sections/MemorySection.tsx'
import { NotificationsSection } from './settings/sections/NotificationsSection.tsx'
import { AdvancedSection } from './settings/sections/AdvancedSection.tsx'
import { ShortcutsSection } from './settings/sections/ShortcutsSection.tsx'
import { ModelsSection } from './settings/sections/ModelsSection.tsx'
import css from './SettingsPage.module.css'

export { settingsGroupForTab } from './settings/settings-groups.ts'

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/** Local actions the settings page receives from its apply closure. */
export interface SettingsFace {
  /** @returns the active locale id. */
  currentLocale(): string
  /**
   * Switch the interface language after persisting it through the preference port.
   * @param id - registered locale id.
  * @returns false when the change was not persisted; older test doubles may return undefined.
  */
  switchLocale(id: string): void | Promise<boolean>
  /**
   * Persist one typography preference through the global preference port.
   * Omitted by legacy callers, which keep the browser-storage fallback.
   * @param key - adopted typography preference key.
   * @param value - validated preference value.
   * @returns whether the value was committed.
   */
  saveGlobalPreference?(key: GlobalPreferenceKey, value: string): Promise<boolean>
  /** @returns whether a library is open. */
  loadStatus(): Promise<NovelStatus>
  /** @returns every book. */
  listBooks(): Promise<Book[]>
  /** @returns real materials in the active workspace, for the read-only memory state. */
  listMaterials?(): Promise<Material[]>
  /** @returns backup files newest first. */
  listBackups(): Promise<BackupInfo[]>
  /** @param options - backup options. @returns metadata of the new backup. */
  createBackup(options?: CreateBackupOptions): Promise<BackupInfo>
  /** Open the library page. */
  openLibraryPage(): void
  /** @returns every retained scheduled task. */
  listTasks(): Promise<TaskEntry[]>
  /** Open the task center. */
  openTasksPage(): void
  /** Open the plugin market. */
  openMarketPage(): void
  /** Hide the DSH right tool panel when advanced entries are switched off. */
  closeRightbar(): void
  /** @returns stored state of the DeepSeek API key. */
  loadCredential(): Promise<CredentialInfo>
  /** @param value - API key literal. */
  saveCredential(value: string): Promise<void>
  /** Remove the stored DeepSeek API key. */
  clearCredential(): Promise<void>
  /** Write one custom OpenAI-compatible provider and its key. */
  saveCustomProvider(input: CustomProviderInput, replace?: boolean): Promise<void>
  /** Discover model ids from one draft endpoint. */
  discoverProviderModels(input: CustomProviderInput): Promise<string[]>
  /** @returns provider rows declared in the llm-pi-ai settings. */
  listCustomProviders(): Promise<CustomProviderSummary[]>
  /** Remove one custom provider and its credential. */
  removeCustomProvider(route: string): Promise<void>
  /** @returns installed local user skills. */
  listLocalSkills(): Promise<LocalSkillSummary[]>
  /** Install one skill directory from an author-supplied path. */
  installLocalSkill(source: string): Promise<LocalSkillChange>
  /** Enable or disable one installed local skill. */
  setLocalSkillEnabled(name: string, enabled: boolean): Promise<LocalSkillSummary>
  /** Move one local skill into reversible trash. */
  removeLocalSkill(name: string): Promise<LocalSkillTrashEntry>
  /** @returns reversible local skill removals. */
  listLocalSkillTrash(): Promise<LocalSkillTrashEntry[]>
  /** @returns previous local-skill versions available for rollback. */
  listLocalSkillBackups?(): Promise<LocalSkillBackupEntry[]>
  /** Parse a candidate local Skill directory without installing it. */
  inspectLocalSkill?(source: string): Promise<LocalSkillManifest>
  /** Restore one trashed local skill. */
  restoreLocalSkill(id: string): Promise<LocalSkillSummary>
  /** Restore the previous version of a replaced local skill. */
  rollbackLocalSkill(id: string): Promise<LocalSkillSummary>
  /** Fetch and validate one internal skill catalog. */
  loadSkillCatalog(url: string): Promise<SkillCatalogSnapshot>
  /** Reconcile installed versions with catalog entries. */
  reconcileSkillCatalog(entries: SkillCatalogEntry[]): Promise<SkillCatalogReconciliation[]>
  /** Record one local catalog issue report. */
  reportSkillIssue(name: string, version: string, reason: string, sourceHost: string): Promise<SkillReport>
  /** @returns local catalog issue reports. */
  listSkillReports(status: 'all' | 'open' | 'resolved', limit: number): Promise<SkillReport[]>
  /** Mark one local report resolved. */
  resolveSkillReport(id: string): Promise<SkillReport>
  /** @returns daily writing-generation budget; zero means unlimited. */
  getWritingBudget(): Promise<number>
  /** Persist the daily writing-generation budget. */
  setWritingBudget(limit: number): Promise<number>
  /** @returns budget, current usage, and remaining characters. */
  writingBudgetStatus(): Promise<WritingBudgetStatus>
  /** @returns local demand posts filtered by status. */
  listDemandPosts(filter: { status?: DemandStatus }): Promise<DemandPost[]>
  /** Create one local demand post. */
  createDemandPost(input: { title: string; body: string; category: DemandCategory }): Promise<DemandPost>
  /** Change one local demand lifecycle status. */
  setDemandPostStatus(id: string, status: DemandStatus): Promise<DemandPost>
  /** Add one local vote. */
  voteDemandPost(id: string): Promise<DemandPost>
  /** Remove one local vote. */
  unvoteDemandPost(id: string): Promise<DemandPost>
  /** Claim one local demand. */
  claimDemandPost(id: string): Promise<DemandPost>
  /** Release one local demand claim. */
  releaseDemandClaim(id: string): Promise<DemandPost>
  /** @returns the persisted preference from the ui-theme service snapshot. */
  currentThemePreference(): ThemePreference
  /** Switch the preference through the ui-theme service. */
  setThemePreference(preference: ThemePreference): void
  /** Workspace-scoped tier plan operations; absent in browser/test compositions without the store. */
  readonly tierSettings?: TierPlanSettings
}

/** Totals the notifications section shows. */
export interface TaskSummary {
  readonly total: number
  readonly active: number
  readonly next?: string
}

/**
 * Count scheduled tasks and find the next active run.
 * @param tasks - retained tasks from the Host schedule store.
 * @returns totals plus the earliest active scheduledAt.
 */
export function summarizeTasks(tasks: readonly TaskEntry[]): TaskSummary {
  const active = tasks.filter(task => task.status === 'active')
  const next = active.map(task => task.scheduledAt).sort()[0]
  return next === undefined
    ? { total: tasks.length, active: active.length }
    : { total: tasks.length, active: active.length, next }
}

/** Props for the shared settings content rendered by the overlay and the legacy main page. */
export type SettingsContentProps =
  PropsLocale<'magua.home'>
  & InjectFace<SettingsFace>
  & {
    /** Initial destination for the uncontrolled legacy main page. */
    readonly initialDestination?: SettingsDestinationId
    readonly community?: boolean
    readonly market?: boolean
    /** Controlled destination for the overlay; the content keeps its own state when absent. */
    readonly destination?: SettingsDestinationId
    /** Receives destination changes requested by navigation. */
    readonly onDestinationChange?: (destination: SettingsDestinationId) => void
    /** Enables the close affordance and reports close requests; absent on the legacy main page. */
    readonly onRequestClose?: () => void
    /** Id assigned to the settings heading so an overlay can label its dialog. */
    readonly titleId?: string
    /**
     * Theme snapshot hook published by ui-theme. The renderer supplies it to
     * every slot component; hand-built fixtures may omit it and read the
     * injected service snapshot instead.
     */
    readonly useTheme?: GlobalStandardProps['useTheme']
    /** Standard workspace projection hook supplied by the slot runtime. */
    readonly useWorkspaces?: GlobalStandardProps['useWorkspaces']
  }

/** Full composed props for the legacy main-page settings route. */
export type SettingsPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<SettingsFace>

/**
 * Render the legacy main-page settings route with the shared ten-destination content.
 * @param props - runtime, locale, and library reads.
 * @returns the settings page.
 */
export function SettingsPage(props: SettingsPageProps) {
  return <SettingsContent {...props} />
}

/**
 * Render the shared settings surface: ten-destination navigation, localized search,
 * scope markers, and every retained legacy section.
 * @param props - locale, settings face, and optional overlay controls.
 * @returns the settings surface; `.page` on the legacy route and `.dialogSurface` inside the overlay.
 */
export function SettingsContent(props: SettingsContentProps) {
  const dialog = props.onRequestClose !== undefined
  const {
    t, currentLocale, switchLocale, saveGlobalPreference, loadStatus, closeRightbar,
    loadCredential, saveCredential, clearCredential, saveCustomProvider,
    listCustomProviders, removeCustomProvider, discoverProviderModels,
    listBooks, listMaterials, listBackups, createBackup, openLibraryPage,
    listLocalSkills, installLocalSkill, setLocalSkillEnabled, removeLocalSkill,
    listLocalSkillTrash, listLocalSkillBackups, inspectLocalSkill, restoreLocalSkill, rollbackLocalSkill, loadSkillCatalog,
    reconcileSkillCatalog,
    reportSkillIssue, listSkillReports, resolveSkillReport,
    getWritingBudget, setWritingBudget, writingBudgetStatus,
    listDemandPosts, createDemandPost, setDemandPostStatus, voteDemandPost, unvoteDemandPost, claimDemandPost, releaseDemandClaim,
    listTasks, openTasksPage, openMarketPage,
    initialDestination, destination, onDestinationChange, onRequestClose, titleId,
    currentThemePreference, setThemePreference, useTheme, useWorkspaces, tierSettings,
  } = props
  const [localDestination, setLocalDestination] = useState<SettingsDestinationId>(initialDestination ?? DEFAULT_SETTINGS_DESTINATION)
  const [query, setQuery] = useState('')
  const searchInput = useRef<HTMLInputElement>(null)
  const [status, setStatus] = useState<NovelStatus | null>(null)
  const [statusError, setStatusError] = useState<string | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [memoryMaterials, setMemoryMaterials] = useState<Material[]>([])
  const [memoryLoading, setMemoryLoading] = useState(false)
  const [memoryError, setMemoryError] = useState<string | null>(null)
  const [backups, setBackups] = useState<BackupInfo[]>([])
  const [backupBusy, setBackupBusy] = useState(false)
  const [backupNotice, setBackupNotice] = useState<string | null>(null)
  const [storageError, setStorageError] = useState<string | null>(null)
  const [tasks, setTasks] = useState<TaskEntry[]>([])
  const [taskError, setTaskError] = useState<string | null>(null)
  const [fontSize, setFontSize] = useState(() => (typeof localStorage === 'undefined' ? '16' : localStorage.getItem('magua.editorFontSize') ?? '16'))
  const [lineHeight, setLineHeight] = useState(() => (typeof localStorage === 'undefined' ? '1.8' : localStorage.getItem('magua.editorLineHeight') ?? '1.8'))
  const [fontFamily, setFontFamily] = useState<EditorFontFamilyId>(() => readEditorFontFamily(typeof localStorage === 'undefined' ? undefined : localStorage))
  const [accentPreference, setAccentPreference] = useState<AccentPreference>(() => readAccentPreference(typeof localStorage === 'undefined' ? undefined : localStorage))
  const [backgroundPreference, setBackgroundPreference] = useState<SceneBackgroundPreference>(() => readSceneBackground(typeof localStorage === 'undefined' ? undefined : localStorage))
  const [interfaceDensity, setInterfaceDensity] = useState<InterfaceDensity>(() => readInterfaceDensity(typeof localStorage === 'undefined' ? undefined : localStorage))
  const [accentError, setAccentError] = useState(false)
  const [backgroundError, setBackgroundError] = useState(false)
  const [densityError, setDensityError] = useState(false)
  const [themeError, setThemeError] = useState(false)
  const [typographyError, setTypographyError] = useState(false)
  const [fallbackThemePreference, setFallbackThemePreference] = useState<ThemePreference>(() => currentThemePreference())
  const snapshotThemePreference = useTheme?.(snapshot => snapshot.preference)
  const themePreference = snapshotThemePreference ?? fallbackThemePreference
  const themeColorScheme: AccentColorScheme = useTheme?.(snapshot => snapshot.active.colorScheme) ?? 'light'
  const currentWorkspaceMode = typeof localStorage === 'undefined' ? null : readOnboardingState(localStorage).activeMode
  const [paletteShortcut, setPaletteShortcut] = useState(() => (typeof localStorage === 'undefined'
    ? DEFAULT_PALETTE_SHORTCUT
    : loadPaletteShortcut(localStorage)))
  const [recordingShortcut, setRecordingShortcut] = useState(false)
  const [shortcutError, setShortcutError] = useState<string | null>(null)
  const [commandShortcuts, setCommandShortcuts] = useState<CommandShortcuts>(() => (typeof localStorage === 'undefined'
    ? {}
    : loadCommandShortcuts(localStorage)))
  const [recordingCommand, setRecordingCommand] = useState<string | null>(null)
  const [showAdvancedTools, setShowAdvancedTools] = useState(advancedToolsEnabled)
  const [advancedToolsSaving, setAdvancedToolsSaving] = useState(false)
  const [advancedToolsFailed, setAdvancedToolsFailed] = useState(false)
  const [autosave, setAutosaveState] = useState(autosaveEnabled)
  const [trashKeepValue, setTrashKeepValue] = useState(trashKeep)
  const [trashMaxAgeValue, setTrashMaxAgeValue] = useState(trashMaxAge)
  const [backupKeepValue, setBackupKeepValue] = useState(backupKeep)
  const [localSkills, setLocalSkills] = useState<LocalSkillSummary[]>([])
  const [localSkillTrash, setLocalSkillTrash] = useState<LocalSkillTrashEntry[]>([])
  const [localSkillBackups, setLocalSkillBackups] = useState<LocalSkillBackupEntry[]>([])
  const [skillPreview, setSkillPreview] = useState<LocalSkillManifest | null>(null)
  const [skillPreviewCurrentFiles, setSkillPreviewCurrentFiles] = useState<readonly LocalSkillFileInfo[] | null>(null)
  const [skillPath, setSkillPath] = useState('')
  const skillPathRef = useRef(skillPath)
  const skillPreviewEpoch = useRef(0)
  const skillPreviewInFlight = useRef(false)
  const [skillBusy, setSkillBusy] = useState(false)
  const [skillRollbackBusy, setSkillRollbackBusy] = useState(false)
  const [pendingSkillRollback, setPendingSkillRollback] = useState<PendingSkillRollback | null>(null)
  const skillRollbackInFlight = useRef(false)
  const [skillError, setSkillError] = useState<string | null>(null)
  const [skillNotice, setSkillNotice] = useState<string | null>(null)
  const [catalogUrl, setCatalogUrl] = useState('')
  const [catalog, setCatalog] = useState<SkillCatalogSnapshot | null>(null)
  const [skillReconciliation, setSkillReconciliation] = useState<SkillCatalogReconciliation[]>([])
  const [skillReports, setSkillReports] = useState<SkillReport[]>([])
  const [reportReason, setReportReason] = useState('')
  const [reportBusy, setReportBusy] = useState(false)
  const [budgetStatus, setBudgetStatus] = useState<WritingBudgetStatus | null>(null)
  const [budgetDraft, setBudgetDraft] = useState('')
  const [budgetBusy, setBudgetBusy] = useState(false)
  const [catalogBusy, setCatalogBusy] = useState(false)
  const [catalogError, setCatalogError] = useState<string | null>(null)
  const [demands, setDemands] = useState<DemandPost[]>([])
  const [demandFilter, setDemandFilter] = useState<DemandStatus | 'all'>('all')
  const [demandBusy, setDemandBusy] = useState(false)
  const [demandError, setDemandError] = useState<string | null>(null)
  const [demandTitleDraft, setDemandTitleDraft] = useState('')
  const [demandBodyDraft, setDemandBodyDraft] = useState('')
  const [demandCategoryDraft, setDemandCategoryDraft] = useState<DemandCategory>('feature')
  const [credential, setCredential] = useState<CredentialInfo | null>(null)
  const [keyDraft, setKeyDraft] = useState('')
  const [credentialBusy, setCredentialBusy] = useState<string | null>(null)
  const [credentialError, setCredentialError] = useState<string | null>(null)
  const [providerOpen, setProviderOpen] = useState(false)
  const [provider, setProvider] = useState<CustomProviderInput>({ route: '', displayName: '', baseURL: '', model: '', apiKey: '' })
  const [providerBusy, setProviderBusy] = useState(false)
  const [providerError, setProviderError] = useState<string | null>(null)
  const [providerSaved, setProviderSaved] = useState(false)
  const [providers, setProviders] = useState<CustomProviderSummary[]>([])
  const [providerListError, setProviderListError] = useState<string | null>(null)
  const [providerDeleting, setProviderDeleting] = useState<string | null>(null)
  const [providerEditing, setProviderEditing] = useState<string | null>(null)
  const [providerTesting, setProviderTesting] = useState(false)
  const [providerDiscovery, setProviderDiscovery] = useState<string[] | null>(null)
  const [switchDraftBlocked, setSwitchDraftBlocked] = useState(false)
  const unsavedSettingsDraft = (budgetDraft !== '' && (budgetStatus === null || budgetDraft !== String(budgetStatus.limit)))
    || keyDraft.trim() !== ''
    || providerOpen
    || reportReason.trim() !== ''
    || demandTitleDraft.trim() !== ''
    || demandBodyDraft.trim() !== ''
    || recordingShortcut
    || recordingCommand !== null
  useEffect(() => addLeaveGuard(async () => {
    setSwitchDraftBlocked(unsavedSettingsDraft)
    return unsavedSettingsDraft
      ? { ok: false, revision: 0, coverage: 'panel' }
      : { ok: true, revision: 0, coverage: 'panel' }
  }), [unsavedSettingsDraft])
  useEffect(() => {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
    const read = (): void => {
      setFontSize(localStorage.getItem('magua.editorFontSize') ?? '16')
      setLineHeight(localStorage.getItem('magua.editorLineHeight') ?? '1.8')
      setFontFamily(readEditorFontFamily(localStorage))
    }
    read()
    window.addEventListener('magua:editor-style', read)
    return () => { window.removeEventListener('magua:editor-style', read) }
  }, [])
  useEffect(() => {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
    const readAccent = (): void => {
      setAccentPreference(readAccentPreference(localStorage))
      setAccentError(false)
    }
    const readBackground = (): void => {
      setBackgroundPreference(readSceneBackground(localStorage))
      setBackgroundError(false)
    }
    const readDensity = (): void => {
      setInterfaceDensity(readInterfaceDensity(localStorage))
      setDensityError(false)
    }
    readAccent()
    readBackground()
    readDensity()
    window.addEventListener(ACCENT_CHANGED_EVENT, readAccent)
    window.addEventListener(SCENE_BACKGROUND_CHANGED_EVENT, readBackground)
    window.addEventListener(INTERFACE_DENSITY_CHANGED_EVENT, readDensity)
    return () => {
      window.removeEventListener(ACCENT_CHANGED_EVENT, readAccent)
      window.removeEventListener(SCENE_BACKGROUND_CHANGED_EVENT, readBackground)
      window.removeEventListener(INTERFACE_DENSITY_CHANGED_EVENT, readDensity)
    }
  }, [])
  const announceEditorStyle = (): void => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('magua:editor-style'))
  }
  /**
   * Store one typography preference through the port when present, otherwise through legacy browser storage.
   * @returns whether storage committed the value, or a promise of that outcome for the Desktop port.
   */
  const applyEditorStyle = (key: GlobalPreferenceKey, value: string): boolean | Promise<boolean> => {
    if (saveGlobalPreference !== undefined) {
      return saveGlobalPreference(key, value).then((saved) => {
        if (!saved) return false
        announceEditorStyle()
        return true
      }, () => false)
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(key, value)
        if (localStorage.getItem(key) !== value) return false
      } catch {
        // A rejected storage write keeps the last confirmed value visible.
        return false
      }
    }
    announceEditorStyle()
    return true
  }
  const changeTypography = (outcome: boolean | Promise<boolean>, onSaved: () => void): void => {
    const settle = (saved: boolean): void => {
      if (!saved) {
        setTypographyError(true)
        return
      }
      onSaved()
      setTypographyError(false)
    }
    if (typeof outcome === 'boolean') {
      settle(outcome)
      return
    }
    void outcome.then(settle)
  }
  const applyThemePreference = (preference: ThemePreference): boolean | Promise<boolean> => {
    const apply = (): boolean => {
      try {
        setThemePreference(preference)
        if (useTheme === undefined) setFallbackThemePreference(preference)
        return true
      } catch {
        return false
      }
    }
    if (saveGlobalPreference !== undefined) {
      return saveGlobalPreference('magua.themePreference', preference).then(saved => (saved ? apply() : false), () => false)
    }
    return apply()
  }
  const changeThemePreference = (preference: ThemePreference): void => {
    const outcome = applyThemePreference(preference)
    const settle = (saved: boolean): void => { setThemeError(!saved) }
    if (typeof outcome === 'boolean') settle(outcome)
    else void outcome.then(settle)
  }
  const changeFontSize = (value: string): void => {
    changeTypography(applyEditorStyle('magua.editorFontSize', value), () => { setFontSize(value) })
  }
  const changeLineHeight = (value: string): void => {
    changeTypography(applyEditorStyle('magua.editorLineHeight', value), () => { setLineHeight(value) })
  }
  const changeFontFamily = (value: EditorFontFamilyId): void => {
    changeTypography(applyEditorStyle(EDITOR_FONT_FAMILY_KEY, value), () => { setFontFamily(value) })
  }
  const applyVisualPreference = (
    key: GlobalPreferenceKey,
    value: string,
    eventName: string,
    writeLocal: () => boolean,
  ): boolean | Promise<boolean> => {
    const announce = (): void => {
      if (typeof window !== 'undefined') window.dispatchEvent(new Event(eventName))
    }
    if (saveGlobalPreference !== undefined) {
      return saveGlobalPreference(key, value).then((saved) => {
        if (!saved) return false
        announce()
        return true
      }, () => false)
    }
    if (!writeLocal()) return false
    announce()
    return true
  }
  const commitVisualPreference = (
    outcome: boolean | Promise<boolean>,
    onSaved: () => void,
    setFailed: (failed: boolean) => void,
  ): void => {
    const settle = (saved: boolean): void => {
      if (!saved) {
        setFailed(true)
        return
      }
      onSaved()
      setFailed(false)
    }
    if (typeof outcome === 'boolean') settle(outcome)
    else void outcome.then(settle)
  }
  const changeAccentPreference = (value: AccentPreference): void => {
    commitVisualPreference(applyVisualPreference(
      'magua.accentColor',
      value,
      ACCENT_CHANGED_EVENT,
      () => (typeof localStorage === 'undefined' ? false : writeAccentPreference(localStorage, value)),
    ), () => { setAccentPreference(value) }, setAccentError)
  }
  const changeBackgroundPreference = (value: SceneBackgroundPreference): void => {
    commitVisualPreference(applyVisualPreference(
      'magua.sceneBackground',
      value,
      SCENE_BACKGROUND_CHANGED_EVENT,
      () => (typeof localStorage === 'undefined' ? false : writeSceneBackground(localStorage, value)),
    ), () => { setBackgroundPreference(value) }, setBackgroundError)
  }
  const changeInterfaceDensity = (value: InterfaceDensity): void => {
    commitVisualPreference(applyVisualPreference(
      'magua.interfaceDensity',
      value,
      INTERFACE_DENSITY_CHANGED_EVENT,
      () => (typeof localStorage === 'undefined' ? false : writeInterfaceDensity(localStorage, value)),
    ), () => { setInterfaceDensity(value) }, setDensityError)
  }

  useEffect(() => {
    if (typeof document === 'undefined') return
    applyAccentColor(document.documentElement, accentPreference, currentWorkspaceMode, themeColorScheme)
  }, [accentPreference, currentWorkspaceMode, themeColorScheme])
  useEffect(() => {
    if (typeof document === 'undefined') return
    applySceneBackground(document.documentElement, backgroundPreference)
  }, [backgroundPreference])
  useEffect(() => {
    if (typeof document === 'undefined') return
    applyInterfaceDensity(document.documentElement, interfaceDensity)
  }, [interfaceDensity])
  const notifyShortcutsChanged = (): void => {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(SHORTCUTS_CHANGED_EVENT))
  }
  useEffect(() => {
    if (typeof window === 'undefined' || typeof localStorage === 'undefined') return
    const refresh = (): void => {
      setPaletteShortcut(loadPaletteShortcut(localStorage))
      setCommandShortcuts(loadCommandShortcuts(localStorage))
    }
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, refresh)
    return () => { window.removeEventListener(SHORTCUTS_CHANGED_EVENT, refresh) }
  }, [])
  const applyShortcutPreference = (
    key: 'magua.paletteShortcut' | 'magua.commandShortcuts',
    value: string,
    saveLocal: () => void,
  ): boolean | Promise<boolean> => {
    if (saveGlobalPreference !== undefined) {
      return saveGlobalPreference(key, value).then((saved) => {
        if (!saved) return false
        notifyShortcutsChanged()
        return true
      }, () => false)
    }
    try {
      saveLocal()
    } catch {
      return false
    }
    notifyShortcutsChanged()
    return true
  }
  const commitShortcut = (outcome: boolean | Promise<boolean>, onSaved: () => void): void => {
    const settle = (saved: boolean): void => {
      if (!saved) {
        setShortcutError(t('settings.shortcutSaveFailed'))
        return
      }
      onSaved()
      setShortcutError(null)
    }
    if (typeof outcome === 'boolean') settle(outcome)
    else void outcome.then(settle)
  }
  const resetPaletteShortcut = (): void => {
    commitShortcut(applyShortcutPreference(
      'magua.paletteShortcut',
      DEFAULT_PALETTE_SHORTCUT,
      () => { if (typeof localStorage !== 'undefined') savePaletteShortcut(localStorage, DEFAULT_PALETTE_SHORTCUT) },
    ), () => {
      setPaletteShortcut(DEFAULT_PALETTE_SHORTCUT)
      setRecordingShortcut(false)
    })
  }
  const clearCommandShortcut = (id: string): void => {
    const updated = Object.fromEntries(Object.entries(commandShortcuts).filter(([key]) => key !== id))
    commitShortcut(applyShortcutPreference(
      'magua.commandShortcuts',
      JSON.stringify(updated),
      () => { if (typeof localStorage !== 'undefined') saveCommandShortcuts(localStorage, updated) },
    ), () => { setCommandShortcuts(updated) })
  }
  useEffect(() => {
    if (!recordingShortcut && recordingCommand === null) return
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault()
      event.stopPropagation()
      if (event.key === 'Escape') {
        setRecordingShortcut(false)
        setRecordingCommand(null)
        setShortcutError(null)
        return
      }
      const next = formatShortcut(event)
      if (next === null) {
        setShortcutError(t('settings.shortcutInvalid'))
        return
      }
      if (recordingShortcut) {
        if (Object.values(commandShortcuts).includes(next)) {
          setShortcutError(t('settings.shortcutConflict'))
          return
        }
        commitShortcut(applyShortcutPreference(
          'magua.paletteShortcut',
          next,
          () => { if (typeof localStorage !== 'undefined') savePaletteShortcut(localStorage, next) },
        ), () => {
          setPaletteShortcut(next)
          setRecordingShortcut(false)
          setRecordingCommand(null)
        })
      } else if (recordingCommand !== null) {
        const conflict = commandShortcutConflict(commandShortcuts, recordingCommand, next, paletteShortcut)
        if (conflict !== null) {
          setShortcutError(t('settings.shortcutConflict'))
          return
        }
        const updated = { ...commandShortcuts, [recordingCommand]: next }
        commitShortcut(applyShortcutPreference(
          'magua.commandShortcuts',
          JSON.stringify(updated),
          () => { if (typeof localStorage !== 'undefined') saveCommandShortcuts(localStorage, updated) },
        ), () => {
          setCommandShortcuts(updated)
          setRecordingShortcut(false)
          setRecordingCommand(null)
        })
      }
    }
    window.addEventListener('keydown', onKeyDown, true)
    return () => { window.removeEventListener('keydown', onKeyDown, true) }
  }, [recordingShortcut, recordingCommand, paletteShortcut, commandShortcuts, t])
  const changeAdvancedTools = (enabled: boolean): void => {
    setAdvancedToolsFailed(false)
    if (saveGlobalPreference === undefined) {
      try {
        setShowAdvancedTools(enabled)
        setAdvancedTools(enabled)
        if (!enabled) closeRightbar()
      } catch {
        setAdvancedToolsFailed(true)
      }
      return
    }
    setAdvancedToolsSaving(true)
    void saveGlobalPreference('magua.advancedTools', enabled ? '1' : '0').then((saved) => {
      if (!saved) {
        setAdvancedToolsFailed(true)
        return
      }
      setShowAdvancedTools(enabled)
      setAdvancedTools(enabled)
      if (!enabled) closeRightbar()
    }, () => { setAdvancedToolsFailed(true) }).finally(() => { setAdvancedToolsSaving(false) })
  }
  const current = currentLocale()
  const activeLocale = current === 'zh' ? 'zh-CN' : current
  const activeDestinationId = destination ?? localDestination
  const selectedDestination = settingsDestinationById(activeDestinationId)
  const matchingDestinations = searchSettingsDestinations(query, t)
  const scopeLabelKey: SettingsDestinationText = selectedDestination.scope === 'global'
    ? 'settings.scope.global'
    : 'settings.scope.workspace'
  const selectDestination = (next: SettingsDestinationId): void => {
    setQuery('')
    if (destination === undefined) setLocalDestination(next)
    onDestinationChange?.(next)
  }
  const clearSearch = (): void => {
    setQuery('')
    searchInput.current?.focus()
  }
  const handleSearchEscape = (event: ReactKeyboardEvent<HTMLDivElement>): void => {
    if (event.key !== 'Escape' || query === '' || event.nativeEvent.isComposing) return
    event.preventDefault()
    event.stopPropagation()
    clearSearch()
  }

  useEffect(() => {
    let live = true
    void loadStatus().then(
      (value) => { if (live) { setStatus(value); setStatusError(null) } },
      (caught: unknown) => { if (live) { setStatus(null); setStatusError(messageOf(caught)) } },
    )
    return () => { live = false }
  }, [loadStatus])

  useEffect(() => {
    if (listMaterials === undefined) return
    let live = true
    setMemoryLoading(true)
    void listMaterials().then(
      (items) => {
        if (!live) return
        setMemoryMaterials(items)
        setMemoryError(null)
      },
      (caught: unknown) => {
        if (!live) return
        setMemoryMaterials([])
        setMemoryError(messageOf(caught))
      },
    ).finally(() => { if (live) setMemoryLoading(false) })
    return () => { live = false }
  }, [listMaterials])

  useEffect(() => {
    if (status?.ready !== true) {
      setBooks([])
      setBackups([])
      return
    }
    let live = true
    void Promise.all([listBooks(), listBackups()]).then(
      ([nextBooks, nextBackups]) => {
        if (!live) return
        setBooks(nextBooks)
        setBackups(nextBackups)
      },
      (caught: unknown) => { if (live) setStorageError(messageOf(caught)) },
    )
    return () => { live = false }
  }, [status?.ready, listBooks, listBackups])

  useEffect(() => {
    let live = true
    void listTasks().then(
      (value) => { if (live) { setTasks(value); setTaskError(null) } },
      (caught: unknown) => { if (live) { setTasks([]); setTaskError(messageOf(caught)) } },
    )
    return () => { live = false }
  }, [listTasks])

  const taskSummary = summarizeTasks(tasks)

  const createSettingsBackup = async (): Promise<void> => {
    setBackupBusy(true)
    setStorageError(null)
    setBackupNotice(null)
    try {
      const keepLatest = backupKeepValue
      const info = await createBackup(keepLatest > 0 ? { keepLatest } : {})
      setBackups(await listBackups())
      setBackupNotice(`${t('settings.backupCreated')} ${info.name}`)
    } catch (caught) {
      setStorageError(messageOf(caught))
    } finally {
      setBackupBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    void loadCredential().then(
      (value) => { if (live) setCredential(value) },
      (caught: unknown) => { if (live) setCredentialError(messageOf(caught)) },
    )
    return () => { live = false }
  }, [loadCredential])

  useEffect(() => {
    let live = true
    void listCustomProviders().then(
      (value) => { if (live) { setProviders(value); setProviderListError(null) } },
      (caught: unknown) => { if (live) setProviderListError(messageOf(caught)) },
    )
    return () => { live = false }
  }, [listCustomProviders])

  const refreshLocalSkills = async (): Promise<void> => {
    const backupsPromise = listLocalSkillBackups === undefined
      ? Promise.resolve([] as LocalSkillBackupEntry[])
      : listLocalSkillBackups()
    const [skills, trash, backups] = await Promise.all([listLocalSkills(), listLocalSkillTrash(), backupsPromise])
    setLocalSkills(skills)
    setLocalSkillTrash(trash)
    setLocalSkillBackups(backups)
    setSkillError(null)
  }

  useEffect(() => {
    let live = true
    const backupsPromise = listLocalSkillBackups === undefined
      ? Promise.resolve([] as LocalSkillBackupEntry[])
      : listLocalSkillBackups()
    void Promise.all([listLocalSkills(), listLocalSkillTrash(), backupsPromise]).then(
      ([skills, trash, backups]) => {
        if (!live) return
        setLocalSkills(skills)
        setLocalSkillTrash(trash)
        setLocalSkillBackups(backups)
      },
      (caught: unknown) => { if (live) setSkillError(messageOf(caught)) },
    )
    return () => { live = false }
  }, [listLocalSkills, listLocalSkillTrash, listLocalSkillBackups])

  const invalidateSkillPreview = (): void => {
    skillPreviewEpoch.current += 1
    if (skillPreviewInFlight.current) {
      skillPreviewInFlight.current = false
      setSkillBusy(false)
    }
    setSkillPreview(null)
    setSkillPreviewCurrentFiles(null)
  }

  const previewSkill = async (): Promise<void> => {
    const source = skillPath.trim()
    if (source === '' || inspectLocalSkill === undefined || skillPreviewInFlight.current) return
    const epoch = ++skillPreviewEpoch.current
    const current = (): boolean => epoch === skillPreviewEpoch.current && skillPathRef.current.trim() === source
    skillPreviewInFlight.current = true
    setSkillBusy(true)
    setSkillError(null)
    setSkillNotice(null)
    setSkillPreviewCurrentFiles(null)
    try {
      const preview = await inspectLocalSkill(source)
      if (!current()) return
      setSkillPreview(preview)
      const installed = (await listLocalSkills()).find(item => item.name === preview.name && item.path !== '')
      if (!current()) return
      if (installed !== undefined) {
        try {
          const currentFiles = (await inspectLocalSkill(installed.path)).files ?? null
          if (current()) setSkillPreviewCurrentFiles(currentFiles)
        } catch {
          if (current()) setSkillPreviewCurrentFiles(null)
        }
      }
    } catch (caught: unknown) {
      if (epoch === skillPreviewEpoch.current) {
        setSkillPreview(null)
        setSkillError(messageOf(caught))
      }
    } finally {
      if (epoch === skillPreviewEpoch.current) {
        skillPreviewInFlight.current = false
        setSkillBusy(false)
      }
    }
  }

  const installSkill = async (): Promise<void> => {
    const source = skillPath.trim()
    if (source === '') return
    setSkillBusy(true)
    setSkillError(null)
    setSkillNotice(null)
    try {
      const change = await installLocalSkill(source)
      invalidateSkillPreview()
      const backupId = change.backupId
      setPendingSkillRollback(backupId === undefined || backupId === ''
        ? null
        : { id: backupId, name: change.skill.name })
      skillPathRef.current = ''
      setSkillPath('')
      setSkillNotice(`${t('settings.skillInstalled')}：${change.skill.name}`)
      await refreshLocalSkills()
    } catch (caught: unknown) {
      setSkillError(messageOf(caught))
    } finally {
      setSkillBusy(false)
    }
  }

  const toggleSkill = async (name: string, enabled: boolean): Promise<void> => {
    setSkillBusy(true)
    setSkillError(null)
    try {
      await setLocalSkillEnabled(name, enabled)
      setPendingSkillRollback(null)
      await refreshLocalSkills()
    } catch (caught: unknown) {
      setSkillError(messageOf(caught))
    } finally {
      setSkillBusy(false)
    }
  }

  const removeSkill = async (name: string): Promise<void> => {
    setSkillBusy(true)
    setSkillError(null)
    setSkillNotice(null)
    try {
      const entry = await removeLocalSkill(name)
      setPendingSkillRollback(null)
      setSkillNotice(`${t('settings.skillRemoved')}：${entry.name}`)
      await refreshLocalSkills()
    } catch (caught: unknown) {
      setSkillError(messageOf(caught))
    } finally {
      setSkillBusy(false)
    }
  }

  const restoreSkill = async (id: string): Promise<void> => {
    setSkillBusy(true)
    setSkillError(null)
    try {
      const restored = await restoreLocalSkill(id)
      setPendingSkillRollback(null)
      setSkillNotice(`${t('settings.skillInstalled')}：${restored.name}`)
      await refreshLocalSkills()
    } catch (caught: unknown) {
      setSkillError(messageOf(caught))
    } finally {
      setSkillBusy(false)
    }
  }

  const rollbackSkill = async (id: string): Promise<void> => {
    const allowed = (pendingSkillRollback !== null && pendingSkillRollback.id === id)
      || localSkillBackups.some(entry => entry.id === id)
    if (!allowed || skillRollbackInFlight.current) return
    skillRollbackInFlight.current = true
    setSkillBusy(true)
    setSkillRollbackBusy(true)
    setSkillError(null)
    setSkillNotice(null)
    try {
      const rolledBack = await rollbackLocalSkill(id)
      setPendingSkillRollback(null)
      setSkillNotice(`${t('settings.skillRolledBack')}：${rolledBack.name}`)
      await refreshLocalSkills()
    } catch (caught: unknown) {
      setSkillError(messageOf(caught))
    } finally {
      skillRollbackInFlight.current = false
      setSkillRollbackBusy(false)
      setSkillBusy(false)
    }
  }

  const checkCatalog = async (): Promise<void> => {
    const url = catalogUrl.trim()
    if (url === '') return
    setCatalogBusy(true)
    setCatalogError(null)
    try {
      const snapshot = await loadSkillCatalog(url)
      setCatalog(snapshot)
      setSkillReconciliation(await reconcileSkillCatalog([...snapshot.catalog.entries]))
    } catch (caught: unknown) {
      setCatalog(null)
      setSkillReconciliation([])
      setCatalogError(messageOf(caught))
    } finally {
      setCatalogBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    void listSkillReports('all', 20).then(
      (value) => { if (live) setSkillReports(value) },
      () => undefined,
    )
    return () => { live = false }
  }, [listSkillReports])

  const reportSkill = async (name: string, version: string): Promise<void> => {
    const reason = reportReason.trim()
    if (reason === '') return
    setReportBusy(true)
    try {
      await reportSkillIssue(name, version, reason, catalog?.host ?? '')
      setReportReason('')
      setSkillReports(await listSkillReports('all', 20))
    } catch (caught: unknown) {
      setCatalogError(messageOf(caught))
    } finally {
      setReportBusy(false)
    }
  }

  const resolveReport = async (id: string): Promise<void> => {
    setReportBusy(true)
    try {
      await resolveSkillReport(id)
      setSkillReports(await listSkillReports('all', 20))
    } catch (caught: unknown) {
      setCatalogError(messageOf(caught))
    } finally {
      setReportBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    void Promise.all([getWritingBudget(), writingBudgetStatus()]).then(
      ([limit, status]) => {
        if (!live) return
        setBudgetDraft(String(limit))
        setBudgetStatus(status)
      },
      () => undefined,
    )
    return () => { live = false }
  }, [getWritingBudget, writingBudgetStatus])

  const saveBudget = async (): Promise<void> => {
    const limit = Number(budgetDraft)
    if (!Number.isInteger(limit) || limit < 0) return
    setBudgetBusy(true)
    try {
      await setWritingBudget(limit)
      setBudgetStatus(await writingBudgetStatus())
    } catch {
      // The current status remains visible when a malformed value was rejected.
    } finally {
      setBudgetBusy(false)
    }
  }

  useEffect(() => {
    let live = true
    const filter = demandFilter === 'all' ? {} : { status: demandFilter }
    void listDemandPosts(filter).then(
      (value) => { if (live) { setDemands(value); setDemandError(null) } },
      (caught: unknown) => { if (live) setDemandError(messageOf(caught)) },
    )
    return () => { live = false }
  }, [demandFilter, listDemandPosts])

  const toggleDemandVote = async (id: string, voted: boolean): Promise<void> => {
    setDemandBusy(true)
    setDemandError(null)
    try {
      const updated = voted ? await unvoteDemandPost(id) : await voteDemandPost(id)
      setDemands(current => current
        .map(post => post.id === updated.id ? updated : post)
        .sort((left, right) => right.votes - left.votes || right.createdAt.localeCompare(left.createdAt)))
    } catch (caught: unknown) {
      setDemandError(messageOf(caught))
    } finally {
      setDemandBusy(false)
    }
  }

  const createDemand = async (): Promise<boolean> => {
    setDemandBusy(true)
    setDemandError(null)
    try {
      const created = await createDemandPost({
        title: demandTitleDraft,
        body: demandBodyDraft,
        category: demandCategoryDraft,
      })
      if (demandFilter === 'all' || demandFilter === 'open') {
        setDemands(current => [created, ...current])
      }
      setDemandTitleDraft('')
      setDemandBodyDraft('')
      return true
    } catch (caught: unknown) {
      setDemandError(messageOf(caught))
      return false
    } finally {
      setDemandBusy(false)
    }
  }

  const setDemandStatus = async (id: string, status: DemandStatus): Promise<void> => {
    setDemandBusy(true)
    setDemandError(null)
    try {
      const updated = await setDemandPostStatus(id, status)
      setDemands(current => current
        .map(post => post.id === updated.id ? updated : post)
        .filter(post => demandFilter === 'all' || post.status === demandFilter))
    } catch (caught: unknown) {
      setDemandError(messageOf(caught))
    } finally {
      setDemandBusy(false)
    }
  }

  const toggleDemandClaim = async (id: string, claimed: boolean): Promise<void> => {    setDemandBusy(true)
    setDemandError(null)
    try {
      const updated = claimed ? await releaseDemandClaim(id) : await claimDemandPost(id)
      setDemands(current => current.map(post => post.id === updated.id ? updated : post))
    } catch (caught: unknown) {
      setDemandError(messageOf(caught))
    } finally {
      setDemandBusy(false)
    }
  }

  const saveKey = async (): Promise<void> => {
    const value = keyDraft.trim()
    if (value === '') return
    setCredentialBusy('save')
    setCredentialError(null)
    try {
      await saveCredential(value)
      setKeyDraft('')
      setCredential(await loadCredential())
    } catch (caught: unknown) {
      setCredentialError(messageOf(caught))
    } finally {
      setCredentialBusy(null)
    }
  }

  const clearKey = async (): Promise<void> => {
    setCredentialBusy('clear')
    setCredentialError(null)
    try {
      await clearCredential()
      setCredential(await loadCredential())
    } catch (caught: unknown) {
      setCredentialError(messageOf(caught))
    } finally {
      setCredentialBusy(null)
    }
  }

  const saveProvider = async (): Promise<void> => {
    if (customProviderProblem(provider, providerEditing === null) !== undefined) {
      setProviderError(t('settings.providerInvalid'))
      return
    }
    setProviderBusy(true)
    setProviderError(null)
    try {
      await saveCustomProvider({
        route: provider.route.trim(),
        displayName: provider.displayName.trim(),
        baseURL: provider.baseURL.trim(),
        model: provider.model.trim(),
        apiKey: provider.apiKey,
      }, providerEditing !== null)
      setProvider({ route: '', displayName: '', baseURL: '', model: '', apiKey: '' })
      setProviderOpen(false)
      setProviderEditing(null)
      setProviderDiscovery(null)
      setProviderSaved(true)
      setProviders(await listCustomProviders())
    } catch (caught: unknown) {
      setProviderError(messageOf(caught))
    } finally {
      setProviderBusy(false)
    }
  }

  const testProvider = async (): Promise<void> => {
    setProviderTesting(true)
    setProviderError(null)
    setProviderDiscovery(null)
    try {
      const models = await discoverProviderModels(provider)
      setProviderDiscovery(models)
      if (models[0] !== undefined) setProvider(current => ({ ...current, model: models[0] ?? current.model }))
    } catch (caught: unknown) {
      setProviderError(messageOf(caught))
    } finally {
      setProviderTesting(false)
    }
  }

  const startEditProvider = (row: CustomProviderSummary): void => {
    setProvider({
      route: row.route,
      displayName: row.displayName ?? '',
      baseURL: row.baseURL ?? '',
      model: row.models[0] ?? '',
      apiKey: '',
    })
    setProviderEditing(row.route)
    setProviderDiscovery(null)
    setProviderError(null)
    setProviderSaved(false)
    setProviderOpen(true)
  }

  const deleteProvider = async (route: string): Promise<void> => {
    setProviderDeleting(route)
    setProviderListError(null)
    try {
      await removeCustomProvider(route)
      setProviders(await listCustomProviders())
    } catch (caught: unknown) {
      setProviderListError(messageOf(caught))
    } finally {
      setProviderDeleting(null)
    }
  }

  const renderLegacySection = (section: TabId): ReactNode => {
    switch (section) {
      case 'models':
        return (
          <ModelsSection
            t={t}
            credential={{ info: credential, draft: keyDraft, busy: credentialBusy, error: credentialError }}
            providers={providers}
            providerListError={providerListError}
            form={{
              open: providerOpen,
              input: provider,
              editing: providerEditing,
              busy: providerBusy,
              error: providerError,
              saved: providerSaved,
              testing: providerTesting,
              discovery: providerDiscovery,
              deleting: providerDeleting,
            }}
            onKeyDraftChange={setKeyDraft}
            onSaveKey={() => { void saveKey() }}
            onClearKey={() => { void clearKey() }}
            onAddProvider={() => {
              setProviderOpen(true)
              setProviderSaved(false)
              setProviderError(null)
              setProviderEditing(null)
              setProviderDiscovery(null)
            }}
            onEditProvider={startEditProvider}
            onDeleteProvider={(route) => { void deleteProvider(route) }}
            onProviderInputChange={setProvider}
            onTestProvider={() => { void testProvider() }}
            onSaveProvider={() => { void saveProvider() }}
            onCancelProvider={() => {
              setProviderOpen(false)
              setProviderEditing(null)
              setProviderDiscovery(null)
              setProviderError(null)
            }}
          />
        )
      case 'writing':
        return (
          <WritingSection
            autosave={autosave}
            t={t}
            onAutosaveChange={(enabled) => {
              setAutosaveState(enabled)
              setAutosave(enabled)
            }}
          />
        )
      case 'retention':
        return (
          <RetentionSection
            trashKeep={trashKeepValue}
            trashMaxAge={trashMaxAgeValue}
            backupKeep={backupKeepValue}
            t={t}
            onTrashKeepChange={(next) => { setTrashKeepValue(next); setTrashKeep(next) }}
            onTrashMaxAgeChange={(next) => { setTrashMaxAgeValue(next); setTrashMaxAge(next) }}
            onBackupKeepChange={(next) => { setBackupKeepValue(next); setBackupKeep(next) }}
          />
        )
      case 'appearance':
        return (
          <AppearanceSection
            accentPreference={accentPreference}
            accentColorScheme={themeColorScheme}
            accentFailed={accentError}
            backgroundPreference={backgroundPreference}
            backgroundFailed={backgroundError}
            interfaceDensity={interfaceDensity}
            densityFailed={densityError}
            fontFamily={fontFamily}
            fontSize={fontSize}
            lineHeight={lineHeight}
            t={t}
            themePreference={themePreference}
            themeFailed={themeError}
            typographyFailed={typographyError}
            onThemePreferenceChange={changeThemePreference}
            onAccentChange={changeAccentPreference}
            onBackgroundChange={changeBackgroundPreference}
            onInterfaceDensityChange={changeInterfaceDensity}
            onFontFamilyChange={changeFontFamily}
            onFontSizeChange={changeFontSize}
            onLineHeightChange={changeLineHeight}
          />
        )
      case 'storage':
        return (
          <StorageSection
            status={status}
            statusError={statusError}
            storageError={storageError}
            backupNotice={backupNotice}
            backupBusy={backupBusy}
            books={books}
            backups={backups}
            t={t}
            onCreateBackup={() => { void createSettingsBackup() }}
            onOpenLibrary={openLibraryPage}
          />
        )
      case 'privacy':
        return <PrivacySection status={status} t={t} />
      case 'extensions':
        return (
          <ExtensionsSection
            community={props.community === true}
            market={props.market === true}
            advancedTools={showAdvancedTools}
            advancedToolsSaving={advancedToolsSaving}
            advancedToolsError={advancedToolsFailed ? t('settings.advancedToolsSaveFailed') : null}
            skills={localSkills}
            skillTrash={localSkillTrash}
            skillBackups={localSkillBackups}
            skillPath={skillPath}
            skillPreview={skillPreview}
            skillPreviewCurrent={skillPreviewCurrentFiles}
            skillBusy={skillBusy}
            skillError={skillError}
            skillNotice={skillNotice}
            pendingSkillRollback={pendingSkillRollback}
            skillRollbackBusy={skillRollbackBusy}
            catalogUrl={catalogUrl}
            catalog={catalog}
            skillReconciliation={skillReconciliation}
            skillReports={skillReports}
            reportReason={reportReason}
            reportBusy={reportBusy}
            budgetStatus={budgetStatus}
            budgetDraft={budgetDraft}
            budgetBusy={budgetBusy}
            catalogBusy={catalogBusy}
            catalogError={catalogError}
            demands={demands}
            demandFilter={demandFilter}
            demandBusy={demandBusy}
            demandError={demandError}
            demandTitleDraft={demandTitleDraft}
            demandBodyDraft={demandBodyDraft}
            demandCategoryDraft={demandCategoryDraft}
            t={t}
            onAdvancedToolsChange={changeAdvancedTools}
            onOpenMarket={openMarketPage}
            onSkillPathChange={(value) => {
              skillPathRef.current = value
              setSkillPath(value)
              invalidateSkillPreview()
            }}
            onPreviewSkill={inspectLocalSkill === undefined ? undefined : () => { void previewSkill() }}
            onInstallSkill={() => { void installSkill() }}
            onToggleSkill={(name, enabled) => { void toggleSkill(name, enabled) }}
            onRemoveSkill={(name) => { void removeSkill(name) }}
            onRestoreSkill={(id) => { void restoreSkill(id) }}
            onRollbackSkill={(id) => { void rollbackSkill(id) }}
            onCatalogUrlChange={setCatalogUrl}
            onLoadCatalog={() => { void checkCatalog() }}
            onReportReasonChange={setReportReason}
            onReportSkill={(name, version) => { void reportSkill(name, version) }}
            onResolveReport={(id) => { void resolveReport(id) }}
            onBudgetDraftChange={setBudgetDraft}
            onSaveBudget={() => { void saveBudget() }}
            onDemandFilterChange={setDemandFilter}
            onVoteDemand={(id, voted) => { void toggleDemandVote(id, voted) }}
            onClaimDemand={(id, claimed) => { void toggleDemandClaim(id, claimed) }}
            onDemandTitleChange={setDemandTitleDraft}
            onDemandBodyChange={setDemandBodyDraft}
            onDemandCategoryChange={setDemandCategoryDraft}
            onCreateDemand={createDemand}
            onSetDemandStatus={(id, status) => { void setDemandStatus(id, status) }}
          />
        )
      case 'shortcuts':
        return (
          <ShortcutsSection
            paletteShortcut={paletteShortcut}
            commandShortcuts={commandShortcuts}
            recordingShortcut={recordingShortcut}
            recordingCommand={recordingCommand}
            shortcutError={shortcutError}
            t={t}
            onRecordPalette={() => { setRecordingShortcut(true); setShortcutError(null) }}
            onRecordCommand={(id) => { setRecordingCommand(id); setRecordingShortcut(false); setShortcutError(null) }}
            onClearCommand={clearCommandShortcut}
            onResetPalette={resetPaletteShortcut}
          />
        )
      case 'notifications':
        return (
          <NotificationsSection
            total={taskSummary.total}
            active={taskSummary.active}
            next={taskSummary.next}
            taskError={taskError}
            t={t}
            onOpenTasks={openTasksPage}
          />
        )
      case 'advanced':
        return <AdvancedSection t={t} />
    }
  }

  if (props.market || props.community) {
    return (
      <div className={`${tokens.scope} ${css.explore}`} data-magua-explore="">
        <header>
          <span><MaguaIcon name={props.market ? 'box' : 'chat'} />{t(props.market ? 'studio.tools' : 'studio.community')}</span>
          <button type="button" className={css.close} aria-label={t('close')} onClick={onRequestClose}>
            <MaguaIcon name="x" size={19} />
          </button>
        </header>
        <h1 id={titleId}>{t(props.market ? 'explore.tools' : 'explore.ask')}</h1>
        <p>{t(props.market ? 'explore.toolsHint' : 'explore.local')}</p>
        {renderLegacySection('extensions')}
      </div>
    )
  }

  return (
    <div
      className={`${dialog ? css.dialogSurface : css.page} ${tokens.scope}`}
      onKeyDownCapture={handleSearchEscape}
      data-settings-destination={selectedDestination.id}
      data-settings-scope={selectedDestination.scope}
    >
    <header className={css.header}>
        <div className={css.titleRow}>
          <h1 id={titleId} className={css.title}>{t('settings.title')}</h1>
          <span className={css.scopeBadge}>{t(scopeLabelKey)}</span>
        </div>
        {onRequestClose !== undefined && (
          <button
            type="button"
            className={css.close}
            aria-label={t('settings.close')}
            onClick={onRequestClose}
          >
            <MaguaIcon name="x" size={18} />
          </button>
      )}
    </header>
    {switchDraftBlocked && <p className={css.error} role="alert">{t('settings.switchDraftBlocked')}</p>}
    <div className={dialog ? `${css.layout} ${css.dialogLayout}` : css.layout}>
        <div className={css.side}>
          <div className={css.searchBox}>
            <span className={css.searchIcon} aria-hidden="true"><MaguaIcon name="search" size={16} /></span>
            <input
              ref={searchInput}
              className={css.search}
              type="search"
              value={query}
              placeholder={t('settings.search.placeholder')}
              aria-label={t('settings.search.label')}
              data-settings-autofocus={dialog ? '' : undefined}
              onChange={(event) => { setQuery(event.target.value) }}
            />
            {query !== '' && (
              <button
                type="button"
                className={css.searchClear}
                aria-label={t('settings.search.clear')}
                onClick={clearSearch}
              >
                <MaguaIcon name="x" size={14} />
              </button>
            )}
          </div>
          <nav className={css.destinations} aria-label={t('settings.title')}>
            {matchingDestinations.length === 0
              ? (
                <div className={css.searchEmpty} role="status">
                  <p className={css.searchEmptyText}>{t('settings.search.empty')}</p>
                  <button type="button" className={css.secondary} onClick={clearSearch}>
                    {t('settings.search.clear')}
                  </button>
                </div>
              )
              : matchingDestinations.map((item) => {
                const matchedControls = settingsDestinationMatchingControls(item, query, t)
                return (
                <button
                  key={item.id}
                  type="button"
                  className={selectedDestination.id === item.id ? css.destinationActive : css.destination}
                  aria-current={selectedDestination.id === item.id ? 'page' : undefined}
                  onClick={() => { selectDestination(item.id) }}
                >
                  <span className={css.destinationIcon} aria-hidden="true"><MaguaIcon name={item.icon} size={18} /></span>
                  <span className={css.destinationCopy}>
                    <span className={css.destinationLabel}>{t(item.label)}</span>
                    {matchedControls.length > 0 && (
                      <span className={css.destinationMatch}>{matchedControls.slice(0, 2).join(' · ')}</span>
                    )}
                  </span>
                  <span className={css.destinationScope}>{t(item.scope === 'global' ? 'settings.scope.global' : 'settings.scope.workspace')}</span>
                </button>
                )
              })}
          </nav>
        </div>
        <section className={css.panel}>
          <SettingsGroupHeader
            label={selectedDestination.label}
            note={selectedDestination.note}
      health={[]}
            t={t}
          />
          {selectedDestination.id === 'general' && (
            <GeneralSection activeLocale={activeLocale} t={t} onLocaleChange={switchLocale} />
          )}
          {selectedDestination.id === 'memory' && (
            <MemorySection
              t={t}
              mode={currentWorkspaceMode}
              materials={memoryMaterials}
              loading={memoryLoading}
              error={memoryError}
            />
          )}
          {selectedDestination.id === 'tiers' && (
            <TierSettingsSection
              t={t}
              settings={tierSettings}
              useWorkspaces={useWorkspaces}
              budgetStatus={budgetStatus}
              budgetDraft={budgetDraft}
              budgetBusy={budgetBusy}
              onBudgetDraftChange={setBudgetDraft}
              onSaveBudget={() => { void saveBudget() }}
              onOpenConnections={() => { selectDestination('connections') }}
            />
          )}
          {selectedDestination.id !== 'tiers' && selectedDestination.id !== 'general'
            && selectedDestination.legacySections.length === 0 && (
            <p className={css.note}>{t('settings.destination.pending')}</p>
          )}
          {selectedDestination.legacySections.map((section) => {
            const tab = TABS.find(candidate => candidate.id === section)
            return (
              <section
                key={section}
                className={css.legacySection}
                aria-label={tab === undefined ? undefined : t(tab.label)}
              >
                {selectedDestination.legacySections.length > 1 && tab !== undefined && (
                  <>
                    <h3 className={css.sectionTitle}>{t(tab.label)}</h3>
                    <p className={css.note}>{t(tab.note)}</p>
                  </>
                )}
                {renderLegacySection(section)}
              </section>
            )
          })}
        </section>
      </div>
    </div>
  )
}
