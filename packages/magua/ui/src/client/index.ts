/** Browser half: register the Magua home panel, languages and sidebar entry. */
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { ScheduleId } from '@deepseek-ai/dsh-schedule/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-theme/client'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { CredentialInfo } from '@deepseek-ai/dsh-api-remotes/client'
import type {} from '@deepseek-ai/dsh-api-remotes/client'
import type { NovelStatus } from '@magua/api-novel'
import type { GlobalPreferenceSnapshot } from '@magua/workspace-core/preferences'
import type { StudioActions } from './studio/ModelChoice.tsx'
import { AuthorDesk, type DeskFace } from './desk/AuthorDesk.tsx'
import { HomePage, type HomeFace } from './HomePage.tsx'
import { checkedChapter, chapterDelta, confirmProposal } from './writing/chapterReceipt.ts'
import { RevisionOperations } from './writing/useWritingPersistence.ts'
import { MaguaSessionDock, MaguaHeroMark, type ChatContext, type MaguaChatFace } from './MaguaChat.tsx'
import { MaguaSessionBadge, type MaguaSessionBadgeFace } from './MaguaSessionBadge.tsx'
import { MaguaContextNode } from './MaguaContextNode.tsx'
import { LibraryPage, type LibraryFace } from './LibraryPage.tsx'
import { MaguaSidebar, type MaguaSidebarFace } from './MaguaSidebar.tsx'
import { MaterialsPage, type MaterialsFace } from './MaterialsPage.tsx'
import { CharactersPage, type CharacterFace } from './CharactersPage.tsx'
import { RoleplayStage } from './RoleplayStage.tsx'
import { CreativePage, type CreativeFace } from './CreativePage.tsx'
import { GroupsPage } from './GroupsPage.tsx'
import { HostDraftReviews } from './writing/HostDraftReviews.ts'
import { NovelDraftRow, type NovelDraftFace, type DraftTarget } from './NovelDraftRow.tsx'
import { NovelToolRow } from './NovelToolRow.tsx'
import { SettingsPage, type SettingsFace } from './SettingsPage.tsx'
import { SettingsDialog, type SettingsDialogInjected } from './settings/SettingsDialog.tsx'
import { createSettingsDialogStore } from './settings/settings-dialog-store.ts'
import { settingsDeepLinkDestination, settingsDeepLinkHash } from './settings/settings-link.ts'
import { createGlobalPreferenceClient, desktopGlobalPreferencePort } from './settings/preference-port.ts'
import { TierPicker, type TierPickerInjected } from './models/TierPicker.tsx'
import { createTierPlanStore } from './models/tier-plan.ts'
import type { TierPlanSettings, TierSettingsCatalog } from './settings/sections/TierSettingsSection.tsx'
import { TasksPage, type TasksFace } from './TasksPage.tsx'
import { desktopWorkspaceEntry } from './desktop-workspace.ts'
import { OnboardingFlow, type OnboardingFlowFace } from './onboarding/OnboardingFlow.tsx'
import {
  MODE_CHANGED_EVENT, notifyModeChanged, selectMode, onboardingStep, presetOfMode, readOnboardingState, readStartWithModePicker, withApiKey, writeOnboardingState,
  type MaguaWorkspaceMode,
} from './onboarding/state.ts'
import { ACCENT_CHANGED_EVENT, ACCENT_PREFERENCE_KEY, applyAccentColor, readAccentPreference } from './appearance-accent.ts'
import {
  applySceneBackground, readSceneBackground, SCENE_BACKGROUND_CHANGED_EVENT, SCENE_BACKGROUND_KEY,
} from './appearance-background.ts'
import {
  applyInterfaceDensity, INTERFACE_DENSITY_CHANGED_EVENT, INTERFACE_DENSITY_KEY, readInterfaceDensity,
} from './appearance-density.ts'
import { createWorkspaceRouter } from './workspace/workspace-router.ts'
import { PANEL, workbenchPanelForMode } from './workspace/mode-registry.ts'
import { DEFAULT_LOCALE, en, ja, ko, LOCALE_STORAGE_KEY, zh, zhTW } from './locales.ts'
import { ADVANCED_TOOLS_KEY, advancedToolsEnabled, reflectAdvancedTools } from './preferences.ts'
import { SHORTCUTS_CHANGED_EVENT } from './shortcuts.ts'
import { registerPluginPaletteCommand } from './paletteRegistry.ts'
import {
  clearLibraryRoot, libraryToRestore, readLibraryRoot, saveLibraryRoot, type LibraryRootStorage,
} from './library-root.ts'
import {
  buildCustomProviderProfile, parseCustomProviders, providerExists, providerKeyRef,
  type CustomProviderInput, type CustomProviderSummary,
} from './byok.ts'
import { callWithTimeout } from './remote-call.ts'

const NS = 'magua.home'
const REMOTE_TIMEOUT_MS = 30_000
const DEEPSEEK_KEY_REF = 'DEEPSEEK_API_KEY'
const THEME_PREFERENCE_KEY = 'magua.themePreference'
const ADOPTED_TYPOGRAPHY_KEYS = ['magua.editorFontSize', 'magua.editorLineHeight', 'magua.editorFontFamily'] as const
const ADOPTED_GLOBAL_PREFERENCE_KEYS = [
  'magua.locale', ...ADOPTED_TYPOGRAPHY_KEYS,
  'magua.paletteShortcut', 'magua.commandShortcuts', ADVANCED_TOOLS_KEY,
  ACCENT_PREFERENCE_KEY, SCENE_BACKGROUND_KEY, INTERFACE_DENSITY_KEY,
  THEME_PREFERENCE_KEY,
] as const

/** Browser storage, or undefined when the module is evaluated outside a browser. */
function browserStorage(): LibraryRootStorage | undefined {
  return typeof localStorage === 'undefined' ? undefined : localStorage
}

async function call<T>(answer: Promise<RemoteResult<T>>): Promise<T> {
  return callWithTimeout(answer, REMOTE_TIMEOUT_MS)
}

/** Required services for the Magua product client slice. */
export const inject = ['slots', 'locale', 'remote', 'remote.novel', 'remote.schedule', 'remote.session', 'remote.credentials', 'remote.settings', 'remote.llm', 'layout', 'theme']

/**
 * Register the Magua home page, its languages, and its sidebar entry.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: Context): void {
  reflectAdvancedTools()
  if (!advancedToolsEnabled()) ctx.layout.closeRightbar()
  const registered = new Set(ctx.locale.getLocale().locales.map(locale => locale.id.toLowerCase()))
  const ensureLanguage = (id: string, label: string, fallback: string): (() => void) => {
    if (registered.has(id.toLowerCase())) return () => {}
    const dispose = ctx.locale.addLanguage({ id, label, fallback })
    registered.add(id.toLowerCase())
    return dispose
  }
  const languageDisposers = [
    ensureLanguage('zh-CN', '简体中文', 'zh'),
    ensureLanguage('zh-TW', '繁體中文', 'zh'),
    ensureLanguage('ja', '日本語', 'en'),
    ensureLanguage('ko', '한국어', 'en'),
  ]
  ctx.effect(() => () => { for (const dispose of languageDisposers) dispose() }, 'magua.ui: languages')

  const dictionaryDisposers = [
    ctx.locale.register(NS, 'zh', zh),
    ctx.locale.register(NS, 'en', en),
    ctx.locale.register(NS, 'zh-CN', zh),
    ctx.locale.register(NS, 'zh-TW', zhTW),
    ctx.locale.register(NS, 'ja', ja),
    ctx.locale.register(NS, 'ko', ko),
  ]
  ctx.effect(() => () => { for (const dispose of dictionaryDisposers) dispose() }, 'magua.ui: dictionaries')

  const stored = typeof localStorage === 'undefined' ? null : localStorage.getItem(LOCALE_STORAGE_KEY)
  const active = ctx.locale.getLocale().active
  const initial = stored ?? (['zh-CN', 'zh-TW', 'ja', 'ko'].includes(active) ? active : DEFAULT_LOCALE)
  try {
    ctx.locale.setLocale(initial)
  } catch {
    ctx.locale.setLocale(DEFAULT_LOCALE)
  }
  if (stored === null && typeof localStorage !== 'undefined') localStorage.setItem(LOCALE_STORAGE_KEY, initial)
  const globalPreferences = createGlobalPreferenceClient({
    port: desktopGlobalPreferencePort(),
    storage: typeof localStorage === 'undefined' ? undefined : localStorage,
    keys: ADOPTED_GLOBAL_PREFERENCE_KEYS,
  })

  const paletteLabel = (key: 'paletteOpenLibrary' | 'paletteOpenTasks' | 'paletteOpenSettings'): string => {
    const active = currentLocale().toLowerCase()
    if (active === 'en') return en[key]
    if (active === 'tw' || active === 'zh-tw') return zhTW[key]
    if (active === 'ja') return ja[key]
    if (active === 'ko') return ko[key]
    return zh[key]
  }

  let desktopMode: MaguaWorkspaceMode | undefined
  let startupBlocked = false
  let startInside = false
  let startTool = false
  let selectCopy = false
  const routeDesk = (detail: string) => window.dispatchEvent(new CustomEvent('magua:author-route', { detail }))
  const webDialog = createSettingsDialogStore()
  const settingsDialog: typeof webDialog = {
    ...webDialog,
    open(destination, community) {
      if (!desktopMode) return webDialog.open(destination, community)
      routeDesk(community ? 'forum' : destination === 'market' ? 'dsh-market' : destination ?? 'appearance')
    },
  }
  // The first hash is consumed only after the desktop partition is known.
  let ready = false
  const openDeepLink = (): void => {
    if (!ready || desktopMode || startupBlocked || typeof window === 'undefined') return
    const destination = settingsDeepLinkDestination(window.location.hash)
    if (destination) webDialog.open(destination)
  }
  ctx.effect(() => {
    if (typeof window === 'undefined') return () => {}
    window.addEventListener('hashchange', openDeepLink)
    return () => { window.removeEventListener('hashchange', openDeepLink) }
  }, 'magua.ui: web settings links')
  /** Workspace tier plans persisted in this browser partition; never a global default. */
  const tierPlans = createTierPlanStore(browserStorage())
  /** Stable store facade shared by the settings destination across renders. */
  const tierPlanSettings: TierPlanSettings = {
    // Share the same workspace choices with the chapter, character and project editors.
    readPlan: (workspaceId) => {
      tierPlans.ensure(workspaceId)
      return tierPlans.source.getSnapshot().entries[workspaceId]
    },
    savePlan: plan => tierPlans.save(plan),
    loadCatalog: async (): Promise<TierSettingsCatalog> => call(ctx.remote.models.catalog()),
  }
  const studio: StudioActions = {
    tiers: tierPlanSettings,
    openTiers: () => settingsDialog.open('tiers'),
    consult: input => callWithTimeout(ctx.remote.novel.consult(input), 120_000),
    team: {
      read: scope => call(ctx.remote.novel.readTeam(scope)),
      edit: input => call(ctx.remote.novel.editTeam(input)),
      run: input => callWithTimeout(ctx.remote.novel.runTeam(input), 230_000),
      cancel: id => call(ctx.remote.novel.cancelTeam(id)),
    },
    scenes: {
      preview: anchor => callWithTimeout(ctx.remote.novel.previewScene(anchor), 40_000),
      develop: input => callWithTimeout(ctx.remote.novel.developScene(input), 230_000),
      cancel: id => call(ctx.remote.novel.cancelScene(id)),
      archive: (id, archived) => call(ctx.remote.novel.updateMaterial(id, { archived })),
    },
  }

  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof localStorage === 'undefined') return () => {}
    const syncAccent = (): void => {
      applyAccentColor(
        document.documentElement,
        readAccentPreference(localStorage),
        readOnboardingState(localStorage).activeMode,
        ctx.theme.getTheme().active.colorScheme,
      )
    }
    syncAccent()
    const offTheme = ctx.on('theme/change', syncAccent)
    window.addEventListener(ACCENT_CHANGED_EVENT, syncAccent)
    window.addEventListener(MODE_CHANGED_EVENT, syncAccent)
    return () => {
      offTheme()
      window.removeEventListener(ACCENT_CHANGED_EVENT, syncAccent)
      window.removeEventListener(MODE_CHANGED_EVENT, syncAccent)
    }
  }, 'magua.ui: accent')

  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof localStorage === 'undefined') return () => {}
    const syncBackground = (): void => {
      applySceneBackground(document.documentElement, readSceneBackground(localStorage))
    }
    syncBackground()
    window.addEventListener(SCENE_BACKGROUND_CHANGED_EVENT, syncBackground)
    return () => {
      window.removeEventListener(SCENE_BACKGROUND_CHANGED_EVENT, syncBackground)
    }
  }, 'magua.ui: scene background')

  ctx.effect(() => {
    if (typeof document === 'undefined' || typeof window === 'undefined' || typeof localStorage === 'undefined') return () => {}
    const syncDensity = (): void => {
      applyInterfaceDensity(document.documentElement, readInterfaceDensity(localStorage))
    }
    syncDensity()
    window.addEventListener(INTERFACE_DENSITY_CHANGED_EVENT, syncDensity)
    return () => {
      window.removeEventListener(INTERFACE_DENSITY_CHANGED_EVENT, syncDensity)
    }
  }, 'magua.ui: interface density')

  ctx.effect(() => {
    const disposers = [
      registerPluginPaletteCommand({
        id: 'open-library',
        label: () => paletteLabel('paletteOpenLibrary'),
        keywords: ['library', 'shuku', 'sk'],
        run: () => { if (desktopMode) routeDesk(PANEL.library); else void workspace.openPanel(PANEL.library, 'command') },
      }),
      registerPluginPaletteCommand({
        id: 'open-tasks',
        label: () => paletteLabel('paletteOpenTasks'),
        keywords: ['tasks', 'renwuzhongxin', 'rwzx'],
        run: () => { if (desktopMode) routeDesk(PANEL.tasks); else void workspace.openPanel(PANEL.tasks, 'command') },
      }),
      registerPluginPaletteCommand({
        id: 'open-settings',
        label: () => paletteLabel('paletteOpenSettings'),
        keywords: ['settings', 'shezhi', 'sz', 'preferences'],
        run: () => { settingsDialog.open() },
      }),
    ]
    return () => { for (const dispose of disposers) dispose() }
  }, 'magua.ui: palette commands')

  const currentLocale = (): string => ctx.locale.getLocale().active
  ctx.effect(() => {
    const applySharedTheme = (sharedTheme: string | undefined): void => {
      if (sharedTheme === undefined || ctx.theme.getTheme().preference === sharedTheme) return
      try {
        ctx.theme.setTheme(sharedTheme)
      } catch (error) {
        console.warn('magua.ui: shared theme is not available', error)
      }
    }
    const enforceSharedTheme = (): void => {
      applySharedTheme(globalPreferences.snapshot().values[THEME_PREFERENCE_KEY])
    }
    const applySharedLocale = (snapshot: GlobalPreferenceSnapshot): void => {
      const next = snapshot.values[LOCALE_STORAGE_KEY]
      if (next !== undefined && next !== currentLocale()) {
        try {
          ctx.locale.setLocale(next)
        } catch (error) {
          console.warn('magua.ui: shared locale is not registered', error)
        }
      }
      if (typeof window !== 'undefined' && ADOPTED_TYPOGRAPHY_KEYS.some(key => snapshot.values[key] !== undefined)) {
        window.dispatchEvent(new CustomEvent('magua:editor-style'))
      }
      if (typeof window !== 'undefined'
        && (snapshot.values['magua.paletteShortcut'] !== undefined || snapshot.values['magua.commandShortcuts'] !== undefined)) {
        window.dispatchEvent(new CustomEvent(SHORTCUTS_CHANGED_EVENT))
      }
      if (snapshot.values[ADVANCED_TOOLS_KEY] !== undefined) {
        reflectAdvancedTools()
        if (snapshot.values[ADVANCED_TOOLS_KEY] === '0') ctx.layout.closeRightbar()
      }
      applySharedTheme(snapshot.values[THEME_PREFERENCE_KEY])
      if (typeof window !== 'undefined') {
        if (snapshot.values[ACCENT_PREFERENCE_KEY] !== undefined) {
          window.dispatchEvent(new CustomEvent(ACCENT_CHANGED_EVENT))
        }
        if (snapshot.values[SCENE_BACKGROUND_KEY] !== undefined) {
          window.dispatchEvent(new CustomEvent(SCENE_BACKGROUND_CHANGED_EVENT))
        }
        if (snapshot.values[INTERFACE_DENSITY_KEY] !== undefined) {
          window.dispatchEvent(new CustomEvent(INTERFACE_DENSITY_CHANGED_EVENT))
        }
      }
    }
    const stop = globalPreferences.subscribe(applySharedLocale)
    const stopThemeAdoption = ctx.on('theme/change', enforceSharedTheme)
    void globalPreferences.hydrate().then((snapshot) => {
      if (snapshot.values[THEME_PREFERENCE_KEY] !== undefined) return
      void globalPreferences.update(THEME_PREFERENCE_KEY, ctx.theme.getTheme().preference).catch((error: unknown) => {
        console.warn('magua.ui: theme preference could not be shared', error)
      })
    }).catch((error: unknown) => {
      console.warn('magua.ui: global preferences could not be loaded', error)
    })
    return () => {
      stopThemeAdoption()
      stop()
      globalPreferences.dispose()
    }
  }, 'magua.ui: global preferences')
  const switchLocale = async (id: string): Promise<boolean> => {
    try {
      const result = await globalPreferences.update(LOCALE_STORAGE_KEY, id)
      if (!result.ok) return false
      ctx.locale.setLocale(id)
      return true
    } catch (error) {
      console.warn('magua.ui: shared locale update failed', error)
      return false
    }
  }

  const draftReviews = new HostDraftReviews(ctx.remote, (bookId, chapterId) => call(ctx.remote.novel.readDraftReviews(bookId, chapterId)))
  const stopReviews = () => draftReviews.dispose()
  if (typeof window !== 'undefined') window.addEventListener('magua:closing', stopReviews)
  // Only an advertising host can accept the additional strict RPC field.
  let compactReply = false
  let pages = false
  let pageWriter = false
  let proposalPages = false
  const openLibrary = async (root: string): Promise<NovelStatus> => {
    const status = await call(ctx.remote.novel.openLibrary(root))
    draftReviews.reset()
    saveLibraryRoot(browserStorage(), root)
    return status
  }

  /** Reopen the remembered library after a restart, unless the host already has one. */
  const loadStatus = async (): Promise<NovelStatus> => {
    const status = await call(ctx.remote.novel.status())
    pageWriter = 'pageWriter' in status && status.pageWriter === 'v1'
    proposalPages = 'proposalPages' in status && status.proposalPages === 'v1'
    pages = 'chapterPages' in status && status.chapterPages === 'v1'
    compactReply = 'chapterReceipt' in status && status.chapterReceipt === 'utf16le-v1'
    const restore = libraryToRestore(status.ready, readLibraryRoot(browserStorage()))
    if (restore === null) return status
    try {
      await openLibrary(restore)
      return await call(ctx.remote.novel.status())
    } catch (_unavailable) {
      clearLibraryRoot(browserStorage())
      return status
    }
  }

  const loadChatContext = async (): Promise<ChatContext | null> => {
    if (typeof localStorage === 'undefined') return null
    const bookId = localStorage.getItem('magua.selectedBook')
    if (bookId === null) return null
    const books = await call(ctx.remote.novel.listBooks())
    const book = books.find(item => item.id === bookId)
    if (book === undefined) return null
    const chapterId = localStorage.getItem('magua.selectedChapter')
    const chapters = await call(ctx.remote.novel.listChapters(book.id))
    const chapter = chapterId === null ? undefined : chapters.find(item => item.id === chapterId)
    return chapter === undefined ? { book: book.title } : { book: book.title, chapter: chapter.title }
  }

  const openChatWorkbench = (): void => {
    const mode = readOnboardingState(browserStorage()).activeMode
    if (mode === null) {
      void workspace.openDefault('page')
      return
    }
    void workspace.openPanel(workbenchPanelForMode(mode), 'page')
  }

  const deepseekCredential = async (): Promise<CredentialInfo> => {
    const response = await ctx.remote.credentials.describe([DEEPSEEK_KEY_REF])
    if (!response.ok) throw new Error(response.error.message)
    return response.value[DEEPSEEK_KEY_REF] ?? { configured: false, writable: true }
  }
  const saveDeepseekKey = async (value: string): Promise<void> => {
    const response = await ctx.remote.credentials.set(DEEPSEEK_KEY_REF, value)
    if (!response.ok) throw new Error(response.error.message)
  }
  const clearDeepseekKey = async (): Promise<void> => {
    const response = await ctx.remote.credentials.unset(DEEPSEEK_KEY_REF)
    if (!response.ok) throw new Error(response.error.message)
  }
  const saveProvider = async (input: CustomProviderInput, replace = false): Promise<void> => {
    const described = await ctx.remote.settings.describe()
    if (!described.ok) throw new Error(described.error.message)
    const namespace = described.value.namespaces.find(candidate => candidate.ns === 'llm-pi-ai')
    if (namespace === undefined) throw new Error('llm-pi-ai settings are unavailable')
    if (!replace && providerExists(namespace.value, input.route)) {
      throw new Error(`Provider route already exists: ${input.route}`)
    }
    const profile = buildCustomProviderProfile(input, !replace)
    const written = await ctx.remote.settings.mutate(
      'llm-pi-ai',
      [{ op: 'set', path: ['providers', input.route], value: profile }],
      namespace.revision,
    )
    if (!written.ok) throw new Error(written.error.message)
    if (input.apiKey.trim() !== '') {
      const stored = await ctx.remote.credentials.set(providerKeyRef(input.route), input.apiKey)
      if (!stored.ok) throw new Error(stored.error.message)
    }
  }
  const discoverModels = async (input: CustomProviderInput): Promise<string[]> => {
    const response = await ctx.remote.llm.discoverModels('llm-pi-ai', {
      baseURL: input.baseURL.trim(),
      api: 'openai-completions',
      ...input.apiKey.trim() === '' ? {} : { apiKey: input.apiKey },
    })
    if (!response.ok) throw new Error(response.error.message)
    return response.value.map(model => model.id)
  }
  const listProviders = async (): Promise<CustomProviderSummary[]> => {
    const described = await ctx.remote.settings.describe()
    if (!described.ok) throw new Error(described.error.message)
    const namespace = described.value.namespaces.find(candidate => candidate.ns === 'llm-pi-ai')
    return namespace === undefined ? [] : parseCustomProviders(namespace.value)
  }
  const removeProvider = async (route: string): Promise<void> => {
    const described = await ctx.remote.settings.describe()
    if (!described.ok) throw new Error(described.error.message)
    const namespace = described.value.namespaces.find(candidate => candidate.ns === 'llm-pi-ai')
    if (namespace === undefined) throw new Error('llm-pi-ai settings are unavailable')
    const written = await ctx.remote.settings.mutate(
      'llm-pi-ai',
      [{ op: 'unset', path: ['providers', route] }],
      namespace.revision,
    )
    if (!written.ok) throw new Error(written.error.message)
    const cleared = await ctx.remote.credentials.unset(providerKeyRef(route))
    if (!cleared.ok) throw new Error(cleared.error.message)
  }

  /**
   * Send a first launch through the key step and the tour. The mode hub joins
   * this decision in the next onboarding round; a completed flow lands on the
   * workbench until then.
   */
  /**
   * Read the stored key with a short retry: the Host may still be starting
   * when the client boots, and a transient failure must not look like "no key".
   * @returns the credential state, or undefined while the Host is unreachable.
   */
  const credentialConfigured = async (): Promise<boolean | undefined> => {
    for (let attempt = 0; attempt < 5; attempt += 1) {
      try {
        return (await deepseekCredential()).configured
      } catch {
        await new Promise(resolve => setTimeout(resolve, 400))
      }
    }
    return undefined
  }

  /** One router owns every mode and panel entry point. */
  const workspace = createWorkspaceRouter({
    selectPanel: (panelId) => {
      if (desktopMode === undefined) ctx.layout.selectPanel(panelId)
      else routeDesk(panelId)
    },
    storage: browserStorage(),
  })

  let review: { activation: number; target: DraftTarget } | undefined
  const openReview = async (target: DraftTarget): Promise<boolean> => {
    const mode = workspace.currentMode()
    if (mode !== 'novel' && mode !== 'fanfic') return false
    const opening = workspace.openPanel(PANEL.home, 'page')
    const request = { activation: workspace.activationId(), target }
    review = request
    const result = await opening
    if (result.status === 'opened') return true
    if (review === request) review = undefined
    return false
  }

  const enterMode = (mode: MaguaWorkspaceMode): void => { void workspace.enterMode(mode, workbenchPanelForMode(mode)) }

  const activateRoom = (): void => {
    if (!desktopMode) return
    const storage = browserStorage()
    writeOnboardingState(storage, selectMode(readOnboardingState(storage), desktopMode))
    notifyModeChanged()
  }
  let disposed = false
  let releasePanels: (() => void) | undefined
  const routeFirstRun = async (): Promise<void> => {
    const desktop = await desktopWorkspaceEntry()
    if (disposed) return
    ready = true
    const storage = browserStorage()
    if (desktop) {
      startupBlocked = desktop === 'unavailable'
      if (desktop !== 'unavailable') {
        desktopMode = desktop.mode
        startTool = desktop.tool === true
        selectCopy = desktop.selectCopy === true
        document.documentElement.setAttribute('data-lazy-skill-catalog', '')
        startInside = desktop.switched || !readStartWithModePicker(storage, true)
        if (startInside) activateRoom()
      }
      webDialog.close()
      ctx.layout.setFullWindow(true)
      ctx.layout.selectPanel(PANEL.author)
      // Direct layout callers (including the plugin manager) bypass the workspace router.
      releasePanels = ctx.layout.panelInfo.subscribe(() => {
        const { activePanelId } = ctx.layout.panelInfo.getSnapshot()
        if (activePanelId === PANEL.author) return
        ctx.layout.selectPanel(PANEL.author)
        routeDesk(activePanelId ?? 'conversation')
      })
      return
    }
    openDeepLink()
    const configured = await credentialConfigured()
    const state = readOnboardingState(storage)
    const known = configured ?? state.hasApiKey
    const synced = withApiKey(state, known)
    if (configured !== undefined) writeOnboardingState(storage, synced)
    const step = onboardingStep(synced, known)
    if (step === 'workspace' && !readStartWithModePicker(storage)) {
      await workspace.restore()
      return
    }
    ctx.layout.selectPanel(PANEL.onboarding)
  }

  /** Settings reads and actions shared by the legacy main route and the overlay. */
  const settingsFace = (): SettingsFace => ({
    currentLocale,
    switchLocale,
    saveGlobalPreference: async (key, value) => {
      try {
        return (await globalPreferences.update(key, value)).ok
      } catch (error) {
        console.warn('magua.ui: shared preference update failed', error)
        return false
      }
    },
    loadStatus,
    listBooks: () => call(ctx.remote.novel.listBooks()),
    listMaterials: () => call(ctx.remote.novel.listMaterials()),
    listBackups: () => call(ctx.remote.novel.listBackups()),
    createBackup: options => callWithTimeout(ctx.remote.novel.createBackup(options ?? {}), 120_000),
    openLibraryPage: () => { void workspace.openPanel(PANEL.library, 'page') },
    listTasks: () => call(ctx.remote.schedule.catalog()),
    openTasksPage: () => { void workspace.openPanel(PANEL.tasks, 'page') },
    openMarketPage: () => {
      void workspace.openPanel(PANEL.market, 'page').then(result => {
        if (result.status === 'opened') settingsDialog.close()
      })
    },
    closeRightbar: () => { ctx.layout.closeRightbar() },
    loadCredential: deepseekCredential,
    saveCredential: saveDeepseekKey,
    clearCredential: clearDeepseekKey,
    saveCustomProvider: saveProvider,
    discoverProviderModels: discoverModels,
    listCustomProviders: listProviders,
    removeCustomProvider: removeProvider,
    listLocalSkills: () => call(ctx.remote.novel.listLocalSkills()),
    installLocalSkill: source => call(ctx.remote.novel.installLocalSkill(source)),
    setLocalSkillEnabled: (name, enabled) => call(ctx.remote.novel.setLocalSkillEnabled(name, enabled)),
    removeLocalSkill: name => call(ctx.remote.novel.removeLocalSkill(name)),
        listLocalSkillTrash: () => call(ctx.remote.novel.listLocalSkillTrash()),
        listLocalSkillBackups: () => call(ctx.remote.novel.listLocalSkillBackups()),
        inspectLocalSkill: source => call(ctx.remote.novel.inspectLocalSkill(source)),
    restoreLocalSkill: id => call(ctx.remote.novel.restoreLocalSkill(id)),
    rollbackLocalSkill: id => call(ctx.remote.novel.rollbackLocalSkill(id)),
    loadSkillCatalog: url => call(ctx.remote.novel.loadSkillCatalog(url)),
    reconcileSkillCatalog: entries => call(ctx.remote.novel.reconcileSkillCatalog(entries)),
    reportSkillIssue: (name, version, reason, sourceHost) =>
      call(ctx.remote.novel.reportSkillIssue(name, version, reason, sourceHost)),
    listSkillReports: (status, limit) => call(ctx.remote.novel.listSkillReports(status, limit)),
    resolveSkillReport: id => call(ctx.remote.novel.resolveSkillReport(id)),
    getWritingBudget: () => call(ctx.remote.novel.getWritingBudget()),
    setWritingBudget: limit => call(ctx.remote.novel.setWritingBudget(limit)),
    writingBudgetStatus: () => call(ctx.remote.novel.writingBudgetStatus()),
    listDemandPosts: filter => call(ctx.remote.novel.listDemandPosts(filter)),
    createDemandPost: input => call(ctx.remote.novel.createDemandPost(input)),
    setDemandPostStatus: (id, status) => call(ctx.remote.novel.setDemandPostStatus(id, status)),
    voteDemandPost: id => call(ctx.remote.novel.voteDemandPost(id)),
    unvoteDemandPost: id => call(ctx.remote.novel.unvoteDemandPost(id)),
    claimDemandPost: id => call(ctx.remote.novel.claimDemandPost(id)),
    releaseDemandClaim: id => call(ctx.remote.novel.releaseDemandClaim(id)),
    currentThemePreference: () => ctx.theme.getTheme().preference,
    setThemePreference: (preference) => { ctx.theme.setTheme(preference) },
    tierSettings: tierPlanSettings,
  })

  /** Overlay face: the retained settings reads plus dialog state actions and the observable hook. */
  const settingsDialogFace = (): SettingsDialogInjected => ({
    ...settingsFace(),
    closeSettings: () => {
      settingsDialog.close()
      if (typeof window === 'undefined' || settingsDeepLinkDestination(window.location.hash) === undefined) return
      window.history.replaceState(window.history.state, '', `${window.location.pathname}${window.location.search}`)
    },
    selectSettingsDestination: (destination) => {
      settingsDialog.select(destination)
      if (typeof window === 'undefined' || settingsDeepLinkDestination(window.location.hash) === undefined) return
      window.history.replaceState(window.history.state, '', settingsDeepLinkHash(destination))
    },
    hooks: { settingsDialog: settingsDialog.source },
  })

  ctx.effect(() => {
    const disposeSidebar = ctx.slots.inject('sidebar', () => ctx.slots.register({
      name: 'sidebar',
      locale: NS,
      children: {
        'sidebar.panellist': { kind: 'list', scope: 'root' },
      },
      inject: (): MaguaSidebarFace => ({
        openPanel: (id) => { void workspace.openPanel(id, 'sidebar') },
        openSettings: () => { settingsDialog.open() },
        openCommunity: () => { settingsDialog.open('extensions', true) },
        openExtensions: () => { settingsDialog.open('market') },
        openSession: (sessionId) => {
          const uiWorkspace = ctx.get('uiWorkspace') as {
            openSession?: (target: string) => void
          } | undefined
          if (uiWorkspace?.openSession === undefined) return
          void workspace.openPanel(PANEL.conversation, 'sidebar').then((opened) => {
            if (opened.status === 'opened') uiWorkspace.openSession?.(sessionId)
          }).catch((error: unknown) => {
            console.error('magua: recent session open failed', error)
          })
        },
        switchMode: () => { void workspace.requestModeSwitch() },
        toggleSidebar: () => { ctx.layout.toggleSidebar() },
        startSession: () => {
          const uiWorkspace = ctx.get('uiWorkspace') as {
            startSession: (workspaceId?: unknown, options?: { agentPreset?: string }) => void
          } | undefined
          const mode = workspace.currentMode()
          if (mode === null) return
          void workspace.openPanel(PANEL.conversation, 'sidebar').then(result => {
            if (result.status === 'opened' && workspace.currentMode() === mode) {
              uiWorkspace?.startSession(undefined, { agentPreset: presetOfMode(mode) })
            }
          })
        },
      }),
    }, MaguaSidebar))
    // A local timeout leaves the original RPC alive. A second RPC can overtake it.
    const revisionOperations = new RevisionOperations()
    const outstanding = new Map<Promise<unknown>, { bookId: string; chapterId: string; failure: unknown }>()
    const observe = <T>(
      bookId: string, chapterId: string, answer: Promise<RemoteResult<T>>, reconcile = false,
    ): Promise<RemoteResult<T>> => {
      // A timeout does not end the underlying RPC. Observe its actual settlement.
      void answer.then(
        result => draftReviews.settled(bookId, chapterId, result.ok && !reconcile),
        () => { draftReviews.settled(bookId, chapterId, false) },
      )
      return answer
    }
    const mutate = async <T>(bookId: string, chapterId: string, answer: Promise<RemoteResult<T>>): Promise<T> => {
      try {
        return await call(observe(bookId, chapterId, answer))
      } catch (failure) {
        outstanding.set(answer, { bookId, chapterId, failure })
        const clear = (): void => { outstanding.delete(answer) }
        void answer.then(clear, clear)
        throw failure
      }
    }
    const writeFull: HomeFace['writeChapter'] = async (bookId, chapterId, content, baseRevision) => {
      const input = {
        content, baseRevision, source: 'author' as const,
        ...(compactReply && content.length >= 1_000_000 && globalThis.crypto?.subtle ? { receipt: 'utf16le-v1' as const } : {}),
      }
      const reply = mutate(bookId, chapterId, ctx.remote.novel.writeChapter(bookId, chapterId, input))
      return checkedChapter(reply, bookId, chapterId, baseRevision, content, !!input.receipt)
    }
    const bookServices = (): HomeFace => ({
        studio,
        studioWindow: {
          setWide: enabled => { ctx.layout.setFullWindow(enabled) },
          home: () => { void workspace.requestModeSwitch() },
          settings: () => { settingsDialog.open() },
        },
        openLibraryPage: () => { void workspace.openPanel(PANEL.library, 'page') },
        revisionOperations,
        draftReviews,
        takeReview: () => {
          const request = review
          review = undefined
          return request?.activation === workspace.activationId() ? request.target : null
        },
        backToChat: () => { void workspace.openPanel(PANEL.conversation, 'page') },
        loadStatus,
        openLibrary,
        listBooks: () => call(ctx.remote.novel.listBooks()),
        createBook: title => call(ctx.remote.novel.createBook({ title })),
        listChapters: bookId => call(ctx.remote.novel.listChapters(bookId)),
        searchBook: (bookId, query, limit, offset) => call(ctx.remote.novel.searchBook(bookId, query, limit, offset)),
        searchBookAll: (bookId, query) => call(ctx.remote.novel.searchBookAll(bookId, query)),
        createChapter: (bookId, title, syncReceipt) =>
          call(ctx.remote.novel.createChapter(bookId, syncReceipt === undefined ? { title } : { title, syncReceipt })),
        renameChapter: (bookId, chapterId, title) =>
          mutate(bookId, chapterId, ctx.remote.novel.renameChapter(bookId, chapterId, title)),
        moveChapter: (bookId, chapterId, offset) =>
          mutate(bookId, chapterId, ctx.remote.novel.moveChapter(bookId, chapterId, offset)),
        deleteChapter: (bookId, chapterId, options) =>
          mutate(bookId, chapterId, ctx.remote.novel.deleteChapter(bookId, chapterId, options ?? {})),
        listChapterTrash: bookId => call(ctx.remote.novel.listChapterTrash(bookId)),
        readChapterTrash: (bookId, chapterId) => call(ctx.remote.novel.readChapterTrash(bookId, chapterId)),
        restoreChapter: (bookId, chapterId) =>
          mutate(bookId, chapterId, ctx.remote.novel.restoreChapter(bookId, chapterId)),
        purgeChapter: (bookId, chapterId) => call(ctx.remote.novel.purgeChapter(bookId, chapterId)),
        restoreChapterTrash: bookId => call(ctx.remote.novel.restoreChapterTrash(bookId)),
        purgeChapterTrash: bookId => call(ctx.remote.novel.purgeChapterTrash(bookId)),
        readChapter: async (bookId, chapterId, mode) => {
          if (mode !== 'settle') return call(ctx.remote.novel.readChapter(bookId, chapterId))
          for (const entry of outstanding.values()) {
            if (entry.bookId === bookId && entry.chapterId === chapterId) throw entry.failure
          }
          return call(observe(bookId, chapterId, ctx.remote.novel.settleChapter(bookId, chapterId), true))
        },
        writeChapter: writeFull,
        chapterPages: () => pages,
        pageWriter: () => pageWriter,
        proposalPages: () => proposalPages,
        proposalIndex: (bookId, id, revision) => call(ctx.remote.novel.proposalIndex(bookId, id, revision)),
        readProposalPage: (row, page) => call(ctx.remote.novel.readProposalPage(
          row.bookId, row.chapterId, row.id, row.revision, page, row.tag)),
        hasChapterDrafts: async (bookId, id) => pageWriter ? call(ctx.remote.novel.hasChapterDrafts(bookId, id))
          : (await call(ctx.remote.novel.listDrafts(bookId, id))).length > 0,
        readChapterPage: (bookId, id, revision, page, history = 0) => {
          if (pageWriter) return call(ctx.remote.novel.inspectPage(bookId, id, revision, page, history))
          if (history) throw Error('History pages unavailable')
          return call(ctx.remote.novel.readChapterPage(bookId, id, revision, page))
        },
        writeChapterPage: (bookId, id, input) => mutate(bookId, id, ctx.remote.novel.writeChapterPage(bookId, id, input)),
        writeFromChapter: async (base, text) => {
          const { bookId, id, revision } = base
          const edit = pages && compactReply ? await chapterDelta(base, text) : undefined
          if (!edit) return writeFull(bookId, id, text, revision)
          const reply = mutate(bookId, id, ctx.remote.novel.writeChapterEdit(bookId, id, edit))
          return checkedChapter(reply, bookId, id, revision, text, true)
        },
        listDrafts: (bookId, chapterId) => call(ctx.remote.novel.listDrafts(bookId, chapterId)),
        listRevisions: (bookId, chapterId) => call(ctx.remote.novel.listRevisions(bookId, chapterId)),
        undoInfo: (bookId, chapterId) => call(ctx.remote.novel.undoInfo(bookId, chapterId)),
        undoAgentChange: (bookId, chapterId, baseRevision) => mutate(bookId, chapterId,
          ctx.remote.novel.undoAgentChange(bookId, chapterId, baseRevision),
        ),
        undoAuthorChange: (bookId, chapterId, baseRevision) => mutate(bookId, chapterId,
          ctx.remote.novel.undoAuthorChange(bookId, chapterId, baseRevision),
        ),
        undoAgentChanges: (bookId, chapterId, baseRevision, count) => mutate(bookId, chapterId,
          ctx.remote.novel.undoAgentChanges(bookId, chapterId, baseRevision, count),
        ),
        redoInfo: (bookId, chapterId) => call(ctx.remote.novel.redoInfo(bookId, chapterId)),
        redoAgentChanges: (bookId, chapterId, baseRevision) => mutate(bookId, chapterId,
          ctx.remote.novel.redoAgentChanges(bookId, chapterId, baseRevision),
        ),
        restoreRevision: (bookId, chapterId, revision, baseRevision) => mutate(bookId, chapterId,
          ctx.remote.novel.restoreRevision(bookId, chapterId, revision, baseRevision),
        ),
        applyDraft: async (bookId, draftId, id, revision, content) => {
          if (!pageWriter || content.length < 1_000_000 || !globalThis.crypto?.subtle) {
            return mutate(bookId, id, ctx.remote.novel.applyDraft(bookId, draftId, id, revision, content))
          }
          const reply = await confirmProposal(bookId, draftId, id, revision, content, 'apply', proof =>
            mutate(bookId, id, ctx.remote.novel.decideDraftProof(bookId, draftId, id, revision, 'apply', proof)))
          if (!reply.chapter) throw Error('Missing chapter')
          return { chapter: reply.chapter, draft: reply.draft }
        },
        discardDraft: async (bookId, draftId, id, revision, content) => {
          if (!pageWriter || content.length < 1_000_000 || !globalThis.crypto?.subtle) {
            return mutate(bookId, id, ctx.remote.novel.discardDraft(bookId, draftId, id, revision, content))
          }
          const reply = await confirmProposal(bookId, draftId, id, revision, content, 'discard', proof =>
            mutate(bookId, id, ctx.remote.novel.decideDraftProof(bookId, draftId, id, revision, 'discard', proof)))
          return reply.draft
        },
        generateDraft: (bookId, chapterId, stage, instruction, modelSelection) => {
          const mode = (desktopMode ?? workspace.currentMode()) === 'fanfic' ? 'fanfic' : 'long-form'
          const answer = ctx.remote.novel.generateDraft(bookId, chapterId, stage, instruction, modelSelection, mode)
          return callWithTimeout(observe(bookId, chapterId, answer), 200_000)
        },
        listWritingTasks: (bookId, chapterId, limit) =>
          call(ctx.remote.novel.listWritingTasks(bookId, chapterId, limit)),
        exportChapter: (bookId, chapterId) => call(ctx.remote.novel.exportChapter(bookId, chapterId)),
        summarizeChapter: (bookId, chapterId, modelSelection) =>
          callWithTimeout(ctx.remote.novel.summarizeChapter(bookId, chapterId, modelSelection), 120_000),
        saveMemory: (title, body, bookId) => call(ctx.remote.novel.createMaterial({ title, body, kind: 'memory', bookId })),
        listMaterials: () => call(ctx.remote.novel.listMaterials()),
        recordDecision: (bookId, chapterId, decision, note, options, chosenIndex) => call(ctx.remote.novel.recordDecision(
          bookId,
          chapterId,
          {
            decision,
            note,
            ...(options === undefined ? {} : { options }),
            ...(chosenIndex === undefined ? {} : { chosenIndex }),
          },
        )),
        listDecisions: (bookId, chapterId) => call(ctx.remote.novel.listDecisions(bookId, chapterId)),
        rateChapter: (bookId, chapterId, payoff, prose, hook, note) =>
          call(ctx.remote.novel.rateChapter(bookId, chapterId, { payoff, prose, hook, note })),
        listReviews: (bookId, chapterId) => call(ctx.remote.novel.listReviews(bookId, chapterId)),
        addComment: (bookId, chapterId, body, quote, quoteOffset) => call(ctx.remote.novel.addComment(
          bookId,
          chapterId,
          {
            body,
            ...(quote === undefined ? {} : { quote }),
            ...(quoteOffset === undefined ? {} : { quoteOffset }),
          },
        )),
        listComments: (bookId, chapterId) => call(ctx.remote.novel.listComments(bookId, chapterId)),
        deleteComment: (bookId, commentId) => call(ctx.remote.novel.deleteComment(bookId, commentId)),
        getContextOverrides: (bookId, chapterId) => call(ctx.remote.novel.getContextOverrides(bookId, chapterId)),
        setContextOverrides: (bookId, chapterId, input) => call(ctx.remote.novel.setContextOverrides(bookId, chapterId, input)),
        setContextFocusRange: (bookId, chapterId, input) => call(ctx.remote.novel.setContextFocusRange(bookId, chapterId, input)),
        setContextFocusEntries: (bookId, input) => call(ctx.remote.novel.setContextFocusEntries(bookId, input)),
        getPersona: bookId => call(ctx.remote.novel.getPersona(bookId)),
        getOriginSnapshot: bookId => call(ctx.remote.novel.getOriginSnapshot(bookId)),
        savePersona: (bookId, input) => call(ctx.remote.novel.savePersona(bookId, input)),
        addCanon: (bookId, kind, name, detail, aliases, constraints) => call(ctx.remote.novel.addCanon(
          bookId,
          { kind, name, detail, aliases, constraints },
        )),
        listCanon: bookId => call(ctx.remote.novel.listCanon(bookId)),
        checkCanon: (bookId, chapterId) => call(ctx.remote.novel.checkCanon(bookId, chapterId)),
        checkFanficBranchCanon: (bookId, branchId, chapterId) => call(
          ctx.remote.novel.checkFanficBranchCanon(bookId, branchId, chapterId),
        ),
        listCanonExceptions: bookId => call(ctx.remote.novel.listCanonExceptions(bookId)),
        recordCanonException: (bookId, input) => call(ctx.remote.novel.recordCanonException(bookId, input)),
        revokeCanonException: (bookId, id) => call(ctx.remote.novel.revokeCanonException(bookId, id)),
        listFanficBranches: bookId => call(ctx.remote.novel.listFanficBranches(bookId)),
        readFanficBranch: (bookId, branchId) => call(ctx.remote.novel.readFanficBranch(bookId, branchId)),
  createFanficBranch: (bookId, name, options) => call(ctx.remote.novel.createFanficBranch(bookId, { name, ...options })),
        renameFanficBranch: (bookId, branchId, name) => call(
          ctx.remote.novel.renameFanficBranch(bookId, branchId, name),
        ),
        deleteFanficBranch: (bookId, branchId) => call(ctx.remote.novel.deleteFanficBranch(bookId, branchId)),
        writeFanficBranchChapter: (bookId, branchId, chapterId, content, baseRevision) => call(
          ctx.remote.novel.writeFanficBranchChapter(bookId, branchId, chapterId, { content, baseRevision }),
        ),
        listFanficBranchRevisions: (bookId, branchId, chapterId) => call(
          ctx.remote.novel.listFanficBranchRevisions(bookId, branchId, chapterId),
        ),
        restoreFanficBranchRevision: (bookId, branchId, chapterId, revision, baseRevision) => call(
          ctx.remote.novel.restoreFanficBranchRevision(bookId, branchId, { chapterId, revision, baseRevision }),
        ),
        deleteCanon: (bookId, entryId) => call(ctx.remote.novel.deleteCanon(bookId, entryId)),
        updateCanon: (bookId, entryId, kind, name, detail, aliases, constraints) =>
          call(ctx.remote.novel.updateCanon(bookId, entryId, { kind, name, detail, aliases, constraints })),
        currentLocale,
        switchLocale,
      })
    const characterServices = (): CharacterFace => ({
        studio,
        replyAsCharacter: (input, modelSelection) => callWithTimeout(ctx.remote.novel.characterReply(
          { ...input, ...(modelSelection === undefined ? {} : { modelSelection }) },
        ), 120_000),
        renameFocus: (from, to) => call(ctx.remote.novel.renameFocusTerm(from, to)).then(() => undefined),
        focusTermUsage: term => call(ctx.remote.novel.focusTermUsage(term)),
      })
    const projectServices = (): CreativeFace => ({
        studio,
        openAgent: () => { void workspace.openPanel(PANEL.conversation, 'page') },
        listMaterials: () => call(ctx.remote.novel.listMaterials()),
        createMaterial: input => call(ctx.remote.novel.createMaterial(input)),
        updateMaterial: (id, input) => call(ctx.remote.novel.updateMaterial(id, input)),
        deleteMaterial: id => call(ctx.remote.novel.deleteMaterial(id)),
          createSkillDraft: noteId => call(ctx.remote.novel.createCreativeSkillDraft(noteId)),
          createRestrictedTemplate: noteId => call(ctx.remote.novel.createCreativeRestrictedTemplate(noteId)),
          listCreativeProjects: () => call(ctx.remote.novel.listCreativeProjects()),
          readCreativeProject: name => call(ctx.remote.novel.readCreativeProject(name)),
          saveCreativeProject: input => call(ctx.remote.novel.saveCreativeProject(input)),
          deleteCreativeProject: name => call(ctx.remote.novel.deleteCreativeProject(name)),
        })
    // The isolated desktop owns a single main surface. Legacy web panels
    // can still consume the same RPC contracts without owning desktop routes.
    const disposeAuthor = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-author',
      locale: NS,
      inject: (): DeskFace => ({
        mode: desktopMode ?? 'novel', startupBlocked, startInside, startTool, selectCopy, activateRoom, studio,
        files: {
          listBackupContents: name => call(ctx.remote.novel.listBackupContents(name)),
          listBackupChapters: (name, bookIndex) => call(ctx.remote.novel.listBackupChapters(name, bookIndex)),
          restoreBackupChapter: (name, input) => call(ctx.remote.novel.restoreBackupChapter(name, input)),
          previewTextBook: path => callWithTimeout(ctx.remote.novel.previewTextBook(path), 60_000),
          importTextBook: input => callWithTimeout(ctx.remote.novel.importTextBook(input), 120_000),
          renameBook: (bookId, title) => call(ctx.remote.novel.renameBook(bookId, title)),
        },
        books: bookServices(), character: characterServices(), project: projectServices(),
        settings: settingsFace(), preferences: section => settingsDialog.open(section ?? 'appearance'),
        fullWindow: () => ctx.layout.setFullWindow(true),
      }),
    }, AuthorDesk))
    const disposeMain = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-home',
      locale: NS,
      inject: bookServices,
    }, HomePage))
    const disposeSettings = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-settings',
      locale: NS,
      inject: settingsFace,
    }, SettingsPage))
    const disposeSettingsDialog = ctx.slots.inject('shell.overlay', () => ctx.slots.register({
      name: 'shell.overlay',
      id: 'magua-settings-dialog',
      locale: NS,
      inject: settingsDialogFace,
    }, SettingsDialog))
    const disposeOnboarding = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-onboarding',
      locale: NS,
      inject: (): OnboardingFlowFace => ({
        saveCredential: saveDeepseekKey,
        saveCustomProvider: input => saveProvider(input, true),
        discoverProviderModels: discoverModels,
        keyConfigured: async () => (await deepseekCredential()).configured,
        ...(desktopMode && { desktopMode, openConnections: () => { settingsDialog.open('connections') } }),
        enterMode,
        openSettings: () => { settingsDialog.open() },
        openCommunity: () => { settingsDialog.open('extensions', true) },
        openExtensions: () => { settingsDialog.open('market') },
        cancelModeSwitch: async () => (await workspace.cancelModeSwitch()).status === 'opened',
        setFullWindow: (enabled) => { ctx.layout.setFullWindow(enabled) },
      }),
    }, OnboardingFlow))
    const disposeLibrary = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-library',
      locale: NS,
      inject: (): LibraryFace => ({
        loadStatus,
        listBooks: () => call(ctx.remote.novel.listBooks()),
        listChapters: bookId => call(ctx.remote.novel.listChapters(bookId)),
        openLibrary,
        createBook: title => call(ctx.remote.novel.createBook({ title })),
        openWorkbench: (bookId) => {
          if (typeof localStorage !== 'undefined') localStorage.setItem('magua.selectedBook', bookId)
          void workspace.openPanel(PANEL.home, 'page')
        },
        importLegacy: () => call(ctx.remote.novel.importLegacy()),
        previewTextBook: path => callWithTimeout(ctx.remote.novel.previewTextBook(path), 60_000),
        importTextBook: input => callWithTimeout(ctx.remote.novel.importTextBook(input), 120_000),
        deleteBook: bookId => call(ctx.remote.novel.deleteBook(bookId)),
        renameBook: (bookId, title) => call(ctx.remote.novel.renameBook(bookId, title)),
        setBookArchived: (bookId, archived) => call(ctx.remote.novel.setBookArchived(bookId, archived)),
        exportBook: bookId => call(ctx.remote.novel.exportBook(bookId)),
        exportBookText: bookId => call(ctx.remote.novel.exportBookText(bookId)),
        createBackup: options => callWithTimeout(ctx.remote.novel.createBackup(options ?? {}), 120_000),
        listBackups: () => call(ctx.remote.novel.listBackups()),
        deleteBackup: name => call(ctx.remote.novel.deleteBackup(name)),
        listBackupContents: name => call(ctx.remote.novel.listBackupContents(name)),
        listBackupChapters: (name, bookIndex) => call(ctx.remote.novel.listBackupChapters(name, bookIndex)),
        restoreBackupChapter: (name, input) => call(ctx.remote.novel.restoreBackupChapter(name, input)),
        restoreBackup: (name, targetRoot, options) => callWithTimeout(
          ctx.remote.novel.restoreBackup(name, targetRoot, options),
          120_000,
        ),
      }),
    }, LibraryPage))
    const disposeMaterials = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-materials',
      locale: NS,
      inject: (): MaterialsFace => ({
        loadStatus,
        listBooks: () => call(ctx.remote.novel.listBooks()),
        listChapters: bookId => call(ctx.remote.novel.listChapters(bookId)),
        listMaterials: () => call(ctx.remote.novel.listMaterials()),
        createMaterial: input => call(ctx.remote.novel.createMaterial(input)),
        updateMaterial: (id, input) => call(ctx.remote.novel.updateMaterial(id, input)),
        deleteMaterial: id => call(ctx.remote.novel.deleteMaterial(id)),
        analyzeMaterial: (input, modelSelection) => callWithTimeout(ctx.remote.novel.analyzeMaterial(
          { ...input, ...(modelSelection === undefined ? {} : { modelSelection }) },
        ), 120_000),
      }),
    }, MaterialsPage))
    const disposeCharacters = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-characters',
      locale: NS,
      inject: (): CharacterFace => ({
        replyAsCharacter: (input, modelSelection) => callWithTimeout(ctx.remote.novel.characterReply(
          { ...input, ...(modelSelection === undefined ? {} : { modelSelection }) },
        ), 120_000),
        renameFocus: (from, to) => call(ctx.remote.novel.renameFocusTerm(from, to)).then(() => undefined),
        focusTermUsage: term => call(ctx.remote.novel.focusTermUsage(term)),
      }),
    }, CharactersPage))
    const disposeGroups = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-groups',
      locale: NS,
      inject: (): CharacterFace => ({
        replyAsCharacter: (input, modelSelection) => callWithTimeout(ctx.remote.novel.characterReply(
          { ...input, ...(modelSelection === undefined ? {} : { modelSelection }) },
        ), 120_000),
        renameFocus: (from, to) => call(ctx.remote.novel.renameFocusTerm(from, to)).then(() => undefined),
        focusTermUsage: term => call(ctx.remote.novel.focusTermUsage(term)),
      }),
    }, GroupsPage))
    const disposeRoleplay = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-roleplay',
      locale: NS,
      inject: characterServices,
    }, RoleplayStage))
    const disposeCreative = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-creative',
      locale: NS,
      inject: projectServices,
    }, CreativePage))
    const disposeHero = ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
      name: 'conversation.hero.brand.mark',
    }, MaguaHeroMark))
    const disposeChatDock = ctx.slots.inject('conversation.input.dock', () => ctx.slots.register({
      name: 'conversation.input.dock',
      id: 'magua-context',
      order: 0,
      locale: NS,
      inject: (): MaguaChatFace => ({
        loadContext: loadChatContext,
        openWorkbench: openChatWorkbench,
        openLibrary: () => { void workspace.openPanel(PANEL.library, 'page') },
        openMaterials: () => { void workspace.openPanel(PANEL.materials, 'page') },
        listMaterials: () => call(ctx.remote.novel.listMaterials()),
        pendingDrafts: async () => {
          const bookId = typeof localStorage === 'undefined' ? null : localStorage.getItem('magua.selectedBook')
          const chapterId = typeof localStorage === 'undefined' ? null : localStorage.getItem('magua.selectedChapter')
          if (bookId === null || chapterId === null) return 0
          const drafts = await call(ctx.remote.novel.listDrafts(bookId, chapterId))
          return drafts.filter(draft => draft.status === 'proposed').length
        },
        createMaterial: input => call(ctx.remote.novel.createMaterial(input)),
        deleteMaterial: id => call(ctx.remote.novel.deleteMaterial(id)),
      }),
    }, MaguaSessionDock))
    const disposeSessionBadge = ctx.slots.inject('conversation.session.header.utilities', () => ctx.slots.register({
      name: 'conversation.session.header.utilities',
      id: 'magua-session-context',
      order: 0,
      locale: NS,
      inject: (): MaguaSessionBadgeFace => ({
        loadContext: loadChatContext,
        openWorkbench: openChatWorkbench,
      }),
    }, MaguaSessionBadge))
    const disposeContextNode = ctx.slots.inject('conversation.chat.node', () => ctx.slots.register({
      name: 'conversation.chat.node',
      key: 'context',
      priority: -1,
      locale: 'chat',
    }, MaguaContextNode))
    const disposeTasks = ctx.slots.inject('main', () => ctx.slots.register({
      name: 'main',
      key: 'magua-tasks',
      locale: NS,
      inject: (): TasksFace => ({
        list: () => call(ctx.remote.schedule.catalog()),
        run: id => call(ctx.remote.schedule.run({ id: id as ScheduleId })),
        edit: (id, action) => {
          const scheduleId = id as ScheduleId
          if (action === 'delete') return call(ctx.remote.schedule.edit({ id: scheduleId, action: 'delete' }))
          return call(ctx.remote.schedule.edit({
            id: scheduleId,
            action: 'update',
            patch: { active: action === 'resume' },
          }))
        },
        create: (title, prompt, time) => call(ctx.remote.schedule.create({
          title,
          prompt,
          timing: {
            kind: 'daily',
            daily: {
              time: `${time}:00`,
              time_zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            },
          },
          target: { kind: 'new' },
        })),
      }),
    }, TasksPage))
    const disposeDraft = ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key: 'novel_draft_propose',
      locale: NS,
      inject: (): NovelDraftFace => ({
        draftReviews,
        listBooks: () => call(ctx.remote.novel.listBooks()),
        readChapter: (bookId, chapterId) => call(ctx.remote.novel.readChapter(bookId, chapterId)),
        listDrafts: (bookId, chapterId) => call(ctx.remote.novel.listDrafts(bookId, chapterId)),
        openReview,
      }),
    }, NovelDraftRow))
    const novelToolViewNames = [
      'novel_book_list',
      'novel_chapter_list',
      'novel_chapter_read',
      'novel_revision_list',
      'novel_import_legacy',
    ] as const
    const disposeNovelToolViews = novelToolViewNames.map(key => ctx.slots.inject('tool.call.toolview', () => ctx.slots.register({
      name: 'tool.call.toolview',
      key,
      locale: NS,
    }, NovelToolRow)))
    const routeTimer = setTimeout(() => { void routeFirstRun() }, 0)
    return () => {
      disposed = true
      releasePanels?.()
      clearTimeout(routeTimer)
      if (desktopMode !== undefined) document.documentElement.removeAttribute('data-lazy-skill-catalog')
      if (typeof window !== 'undefined') window.removeEventListener('magua:closing', stopReviews)
      draftReviews.dispose()
      disposeSidebar()
      disposeAuthor()
      disposeMain()
      disposeOnboarding()
      disposeSettings()
      disposeSettingsDialog()
      disposeLibrary()
      disposeMaterials()
      disposeCharacters()
      disposeGroups()
      disposeRoleplay()
      disposeCreative()
      disposeTasks()
      disposeHero()
      disposeChatDock()
      disposeSessionBadge()
      disposeContextNode()
      disposeDraft()
      for (const dispose of disposeNovelToolViews) dispose()
    }
  }, 'magua.ui: shell')

  // Optional so Magua keeps working when the generic model-selection plugin is absent.
  // The dock entry shares the exact per-session directory owned by that plugin.
  ctx.inject(['modelDirectories'], (scope: Context) => {
    scope.slots.inject('conversation.input.dock', () => scope.slots.register({
      name: 'conversation.input.dock',
      id: 'magua-tier',
      order: -10,
      locale: NS,
      inject: (sessionId): TierPickerInjected => {
        const models = scope.modelDirectories
        const sessions = scope.get('sessions')
        const directory = models.directoryFor(sessionId)
        const address = sessions?.subagentAddress(sessionId)
        const available = address === undefined || address.mode === 'continuable'
        return {
          available,
          initiallyCollapsed: true,
          hooks: { directory: directory.store, tierPlan: tierPlans.source },
          load: () => {
            if (available) directory.load().catch(() => { /* surfaced on the directory store */ })
          },
          select: selection => directory.select(selection),
          ensurePlan: (workspaceId) => { tierPlans.ensure(workspaceId) },
          openTierSettings: () => { settingsDialog.open('tiers') },
        }
      },
    }, TierPicker))
  })
}
