/** Magua marks around the conversation: hero brand and a persistent context strip. */
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import type { InputActions, TokenSpan } from '@deepseek-ai/dsh-client-ui-conversation/client'
import type {} from '@deepseek-ai/dsh-token-meter/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Material, MaterialKind } from '@magua/novel-core/types'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import tokens from './design/magua-tokens.module.css'
import { isNovelMode, modeOfPreset } from './modes.ts'
import { MODE_CHANGED_EVENT, readOnboardingState } from './onboarding/state.ts'
import css from './MaguaChat.module.css'

const NOVEL_BLANK_INTENTS = [
  { label: 'chat.continue', prompt: 'chat.continuePrompt' },
  { label: 'chat.simulate', prompt: 'chat.simulatePrompt' },
  { label: 'chat.foreshadow', prompt: 'chat.foreshadowPrompt' },
  { label: 'chat.persona', prompt: 'chat.personaPrompt' },
] as const

/** Book context the chat strip shows. */
export interface ChatContext {
  /** Selected book title. */
  readonly book: string
  /** Selected chapter title, when one is open. */
  readonly chapter?: string
}

/** Actions the chat context strip offers. */
export interface MaguaChatFace {
  /** @returns the book and chapter currently selected in the workbench. */
  loadContext(): Promise<ChatContext | null>
  /** Open the workbench at the selected book. */
  openWorkbench(): void
  /** Open the Magua library/workbench. */
  openLibrary(): void
  /** Open the Magua materials page. */
  openMaterials(): void
  /** @returns material notes newest first. */
  listMaterials(): Promise<Material[]>
  /** @returns the number of proposed drafts for the selected chapter. */
  pendingDrafts(): Promise<number>
  /** @param input - material title, body, and category. */
  createMaterial(input: { title: string; body?: string; kind?: MaterialKind }): Promise<Material>
  /** @param id - material id. */
  deleteMaterial(id: string): Promise<boolean>
}

/** Blank-home brand mark. */
export type HeroMarkProps = PropsRuntime<'conversation.hero.brand.mark'>

/** Persistent strip above the composer. */
export type SessionDockProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'magua.home'>
  & InjectFace<MaguaChatFace>

/** Dock presentation accepts only a prompt writer, never the composer's destructive setDraft action. */
export type ChatDockProps = Omit<SessionDockProps, 'inputActions'> & {
  inputActions: {
    insertText?: never
    capture(): void
    setDraft(prompt: string): void
    readonly blocked: boolean
  }
  insertionFailed?: boolean
}

function currentWorkspaceMode() {
  return typeof localStorage === 'undefined' ? null : readOnboardingState(localStorage).activeMode
}

function followWorkspaceMode(changed: () => void): () => void {
  window.addEventListener(MODE_CHANGED_EVENT, changed)
  return () => { window.removeEventListener(MODE_CHANGED_EVENT, changed) }
}

/**
 * Bind each intent gesture to one editor and one draft revision.
 * @param props - active conversation and workspace actions.
 * @returns the dock with revision-checked prompt insertion.
 */
export function MaguaSessionDock(props: SessionDockProps) {
  const { inputActions: actions } = props
  const phase = props.useInput(state => state.phase)
  const [failed, setFailed] = useState(false)
  const workspaceMode = useSyncExternalStore(followWorkspaceMode, currentWorkspaceMode, () => null)
  const gesture = useRef<{ owner: InputActions; span: TokenSpan; mode: typeof workspaceMode } | null>(null)
  // A newly created session can still project the default writing preset in another workspace.
  if (workspaceMode === 'roleplay' || workspaceMode === 'creative') return null
  const writer: ChatDockProps['inputActions'] = {
    blocked: phase !== 'plain',
    capture() {
      gesture.current = { owner: actions, span: actions.captureInsertion(), mode: workspaceMode }
    },
    setDraft(prompt) {
      const captured = gesture.current
      gesture.current = null
      if (phase !== 'plain' || currentWorkspaceMode() !== workspaceMode
        || (captured && (captured.owner !== actions || captured.mode !== workspaceMode))) {
        setFailed(true)
        return
      }
      const span = captured?.span ?? actions.captureInsertion()
      const end = Math.max(span.start, span.end)
      const text = end === 0 ? prompt : `\n\n${prompt}`
      setFailed(!actions.insertText(text, { ...span, start: end, end }))
    },
  }
  return <MaguaChatDock {...props} inputActions={writer} insertionFailed={failed} />
}

/**
 * Show the active mode's story artwork above the blank conversation headline.
 * @param _props - slot props; the existing size hint is superseded by the hero layout.
 * @returns the decorative mode artwork.
 */
export function MaguaHeroMark(_props: HeroMarkProps) {
  const mode = typeof localStorage === 'undefined' ? null : readOnboardingState(localStorage).activeMode
  return (
    <span className={css.heroMarkStage} aria-hidden="true">
      <span className={css.heroMark} data-mode={mode ?? 'novel'} data-magua-hero-art />
    </span>
  )
}

/**
 * Keep Magua navigation next to the conversation composer.
 * @param props - conversation input props, locale, and panel actions.
 * @returns the context strip.
 */
export function MaguaChatDock(props: ChatDockProps) {
  const { t, loadContext, openWorkbench, openLibrary, openMaterials, pendingDrafts } = props
  const preset = props.useProjection('agentPreset')
  const mode = modeOfPreset(preset)
  const novelMode = isNovelMode(mode)
  const blankSession = props.session?.blank ?? true
  const [context, setContext] = useState<ChatContext | null>(null)
  const [pendingDraftsCount, setPendingDraftsCount] = useState(0)
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [materials, setMaterials] = useState<Material[]>([])
  const [materialKind, setMaterialKind] = useState<MaterialKind>('note')
  const [materialTitle, setMaterialTitle] = useState('')
  const [materialBody, setMaterialBody] = useState('')
  const [materialError, setMaterialError] = useState<string | null>(null)
  const [materialBusy, setMaterialBusy] = useState(false)

  useEffect(() => {
    let live = true
    void loadContext().then(
      (value) => { if (live) setContext(value) },
      () => { if (live) setContext(null) },
    )
    return () => { live = false }
  }, [loadContext])



  useEffect(() => {
    let live = true
    const tick = (): void => {
      void pendingDrafts().then(
        (count) => { if (live) setPendingDraftsCount(count) },
        (_unavailable) => { if (live) setPendingDraftsCount(0) },
      )
    }
    tick()
    const timer = setInterval(tick, 5000)
    return () => { live = false; clearInterval(timer) }
  }, [pendingDrafts])


  useEffect(() => {
    if (!drawerOpen) return
    let live = true
    void props.listMaterials().then(
      (value) => { if (live) setMaterials(value) },
      (caught: unknown) => { if (live) setMaterialError(caught instanceof Error ? caught.message : String(caught)) },
    )
    return () => { live = false }
  }, [drawerOpen, props.listMaterials])

  const addMaterial = async (): Promise<void> => {
    if (materialTitle.trim() === '') return
    setMaterialBusy(true)
    setMaterialError(null)
    try {
      await props.createMaterial({ title: materialTitle.trim(), body: materialBody, kind: materialKind })
      setMaterials(await props.listMaterials())
      setMaterialTitle('')
      setMaterialBody('')
    } catch (caught: unknown) {
      setMaterialError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setMaterialBusy(false)
    }
  }

  const removeMaterial = async (id: string): Promise<void> => {
    setMaterialError(null)
    try {
      await props.deleteMaterial(id)
      setMaterials(await props.listMaterials())
    } catch (caught: unknown) {
      setMaterialError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  if (!novelMode) return null

  return (
    <div className={`${css.dock} ${tokens.scope}`} data-magua-chat-dock>
      {novelMode && blankSession && (
        <button type="button" className={css.context} onClick={context === null ? openLibrary : openWorkbench}>
          {context === null
            ? t('chat.noBook')
            : `《${context.book}》${context.chapter === undefined ? '' : ` · ${context.chapter}`}`}
        </button>
      )}
      {props.insertionFailed && <span role="status">{t('intentRejected')}</span>}
      <span className={css.actions}>
        {novelMode && props.inputActions !== undefined && (
          <>
            {blankSession && (
              NOVEL_BLANK_INTENTS.map(intent => (
                <button
                  key={intent.label}
                  type="button"
                  className={css.action}
                  disabled={props.inputActions.blocked}
                  onPointerDown={props.inputActions.capture}
                  onMouseDown={event => { event.preventDefault() }}
                  onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') props.inputActions.capture()
                  }}
                  onClick={() => {
                    const prompt = props.t(intent.prompt)
                    const citation = context === null
                      ? null
                      : `《${context.book}》${context.chapter === undefined ? '' : ` · ${context.chapter}`}`
                    props.inputActions?.setDraft(citation === null
                      ? prompt
                      : `${prompt}\n\n${props.t('chat.intentContext')}${citation}`)
                  }}
                >
                  {props.t(intent.label)}
                </button>
              ))
            )}
            <button type="button" className={css.action} onClick={() => { setDrawerOpen(open => !open) }}>{props.t('chat.materials')}</button>
            {pendingDraftsCount > 0 && (
              <button type="button" className={css.action} onClick={openWorkbench}>
                {props.t('chat.pendingDrafts')} {pendingDraftsCount}
              </button>
            )}
          </>
        )}
      </span>
      {novelMode && drawerOpen && (
        <aside className={css.drawer} data-magua-materials-drawer>
          <header className={css.drawerHead}>
            <span className={css.drawerTitle}>{props.t('chat.materialDrawer')}</span>
            <button
              type="button"
              className={css.drawerClose}
              aria-label={props.t('chat.materialClose')}
              title={props.t('chat.materialClose')}
              onClick={() => { setDrawerOpen(false) }}
            >
              <MaguaIcon name="x" size={16} />
            </button>
          </header>
          <nav className={css.drawerTabs}>
            {(['note', 'voice', 'memory', 'canon'] as const).map(kind => (
              <button
                key={kind}
                type="button"
                className={kind === materialKind ? css.drawerTabActive : css.drawerTab}
                onClick={() => { setMaterialKind(kind) }}
              >
                {props.t(`chat.material.${kind}`)}
              </button>
            ))}
          </nav>
          {materialError !== null && <p className={css.drawerError}>{materialError}</p>}
          <ul className={css.drawerList}>
            {materials.filter(material => (material.kind ?? 'note') === materialKind).map(material => (
              <li key={material.id} className={css.drawerItem}>
                <div className={css.drawerItemHead}>
                  <strong>{material.title}</strong>
                  <button
                    type="button"
                    className={css.drawerDelete}
                    aria-label={props.t('chat.materialDelete')}
                    title={props.t('chat.materialDelete')}
                    onClick={() => { void removeMaterial(material.id) }}
                  >
                    <MaguaIcon name="x" size={14} />
                  </button>
                </div>
                {material.body !== '' && <p className={css.drawerBody}>{material.body}</p>}
              </li>
            ))}
          </ul>
          <div className={css.drawerForm}>
            <input
              className={css.drawerInput}
              value={materialTitle}
              placeholder={props.t('chat.materialTitle')}
              onChange={(event) => { setMaterialTitle(event.target.value) }}
            />
            <textarea
              className={css.drawerTextarea}
              value={materialBody}
              placeholder={props.t('chat.materialBody')}
              onChange={(event) => { setMaterialBody(event.target.value) }}
            />
            <button type="button" className={css.drawerSave} disabled={materialBusy} onClick={() => { void addMaterial() }}>
              {materialBusy ? props.t('chat.materialSaving') : props.t('chat.materialSave')}
            </button>
          </div>
          <button type="button" className={css.drawerMore} onClick={openMaterials}>{props.t('chat.materialAll')}</button>
        </aside>
      )}
    </div>
  )
}
