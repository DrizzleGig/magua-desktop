/** Role-play stage: cast, transcript with edits/regenerations/branches, and derived panels. */
import { Fragment, useEffect, useMemo, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CharacterFace } from './CharactersPage.tsx'
import {
  DEFAULT_CHARACTER_COLOR, DEFAULT_CHAT_BACKGROUND, newCharacter, saveCharacters,
  branchMessages, branchesOfThread, editMessageText, loadBranchRegistry, loadCharacters, loadMessages,
  loadRelationshipNotes, loadRoleplayInputDraft, newAuthorMessage, newCharacterMessage, saveBranchRegistry,
  saveMessages, saveRelationshipNotes, saveRoleplayInputDraft, sceneOfMessage, setMessagePinned, threadMessages,
  type CharacterMessage, type CharacterProfile, type RelationshipNoteMap,
} from './characters.ts'
import { affinityScore, isActionLine, latestEmotion, memoryEntries, type Emotion } from './roleplay.ts'
import { ModelChoice } from './studio/ModelChoice.tsx'
import type { ModelSelection } from '@magua/api-novel/types'
import { mainSessionModelSelection } from './sessionModel.ts'
import { addLeaveGuard } from './workspace/leave-guard.ts'
import css from './RoleplayStage.module.css'

/** localStorage key storing whether the role-play scene backdrop is hidden. */
export const ROLEPLAY_SCENE_HIDDEN_KEY = 'magua.roleplay.sceneHidden.v1'

/** Props for the role-play stage panel. */
export type RoleplayStageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<CharacterFace>

const EMOTION_KEY: Record<Emotion, `roleplay.emotion.${Emotion}`> = {
  happy: 'roleplay.emotion.happy',
  sad: 'roleplay.emotion.sad',
  angry: 'roleplay.emotion.angry',
  calm: 'roleplay.emotion.calm',
}

/**
 * Render the character stage for the role-play mode.
 * @param props - runtime, locale, and character reply action.
 * @returns the stage panel.
 */
export function RoleplayStage(props: RoleplayStageProps) {
  const { t, replyAsCharacter } = props
  const inherited = props.useSessions(mainSessionModelSelection)
  const [firstName, setFirstName] = useState('')
  const [firstPersona, setFirstPersona] = useState('')
  const [manualModel, setManualModel] = useState<ModelSelection>()
  const modelSelection = manualModel ?? inherited
  const [characters, setCharacters] = useState<CharacterProfile[]>([])
  const [messages, setMessages] = useState<CharacterMessage[]>([])
  const [registeredBranches, setRegisteredBranches] = useState<Record<string, string[]>>({})
  const [relationshipNotes, setRelationshipNotes] = useState<RelationshipNoteMap>({})
  const [relationshipDraft, setRelationshipDraft] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [branchId, setBranchId] = useState('main')
  const [sceneId, setSceneId] = useState('main')
  const [sceneHidden, setSceneHidden] = useState(false)
  const [immersive, setImmersive] = useState(Boolean(props.studio))
  const transcript = useRef<HTMLDivElement>(null)
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editDraft, setEditDraft] = useState('')
  const messagesRef = useRef<CharacterMessage[]>([])
  const saveErrorRef = useRef<string | null>(null)

  useEffect(() => {
    if (typeof localStorage === 'undefined') return
    const storedCharacters = loadCharacters(localStorage)
    const storedMessages = loadMessages(localStorage)
    const storedBranches = loadBranchRegistry(localStorage)
    const storedNotes = loadRelationshipNotes(localStorage)
    messagesRef.current = storedMessages
    setCharacters(storedCharacters)
    setMessages(storedMessages)
    setRegisteredBranches(storedBranches)
    setRelationshipNotes(storedNotes)
    setSelectedId(storedCharacters[0]?.id ?? null)
    setInput(loadRoleplayInputDraft(localStorage))
    try {
      setSceneHidden(localStorage.getItem(ROLEPLAY_SCENE_HIDDEN_KEY) === '1')
    } catch {
      setSceneHidden(false)
    }
  }, [])

  useEffect(() => {
    if (!immersive || typeof window === 'undefined') return
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') setImmersive(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => { window.removeEventListener('keydown', onKeyDown) }
  }, [immersive])

  const changeInput = (value: string): void => {
    setInput(value)
    if (typeof localStorage !== 'undefined') saveRoleplayInputDraft(localStorage, value)
  }

  const toggleSceneHidden = (): void => {
    const next = !sceneHidden
    setSceneHidden(next)
    if (typeof localStorage === 'undefined') return
    try {
      localStorage.setItem(ROLEPLAY_SCENE_HIDDEN_KEY, next ? '1' : '0')
    } catch {
      /* Keep the current view when storage writing is unavailable. */
    }
  }

  const persistMessages = (next: CharacterMessage[]): boolean => {
    if (typeof localStorage !== 'undefined') {
      try {
        saveMessages(localStorage, next)
      } catch (caught) {
        const message = `${t('roleplay.saveFailed')}${caught instanceof Error ? caught.message : String(caught)}`
        saveErrorRef.current = message
        setError(message)
        return false
      }
    }
    messagesRef.current = next
    setMessages(next)
    const previousSaveError = saveErrorRef.current
    saveErrorRef.current = null
    setError(current => current !== null && current === previousSaveError ? null : current)
    return true
  }

  const selected = characters.find(character => character.id === selectedId) ?? null
  const thread = useMemo(
    () => selected === null ? [] : threadMessages(messages, selected.id, branchId),
    [messages, selected, branchId],
  )
  const branches = useMemo(
    () => {
      const listed = [
        'main',
        ...(selected === null
          ? []
          : branchesOfThread(messages, selected.id).filter(branch => branch !== 'main')),
        ...(selected === null ? [] : registeredBranches[selected.id] ?? []),
      ]
      const unique = [...new Set(listed)]
      return unique.includes(branchId) ? unique : [...unique, branchId]
    },
    [messages, selected, branchId, registeredBranches],
  )
  const affinity = useMemo(() => affinityScore(thread), [thread])
  const emotion = useMemo(() => latestEmotion(thread), [thread])
  const confirmedMemories = useMemo(
    () => thread.filter(message => message.pinned === true),
    [thread],
  )
  const suggestedMemories = useMemo(
    () => memoryEntries(thread.filter(message => message.pinned !== true)),
    [thread],
  )
  const lastCharacterId = useMemo(
    () => [...thread].reverse().find(message => message.role === 'character')?.id ?? null,
    [thread],
  )
  useEffect(() => {
    const stage = transcript.current
    if (props.studio && stage) stage.scrollTop = stage.scrollHeight
  }, [thread.length, selectedId, branchId, props.studio])

  const relationshipNote = selected === null ? undefined : relationshipNotes[selected.id]?.[branchId]

  useEffect(() => {
    setRelationshipDraft(relationshipNote?.text ?? '')
  }, [selectedId, branchId, relationshipNotes])

  const relationshipDirty = relationshipDraft !== (relationshipNote?.text ?? '')
  const editingMessage = editingId === null ? undefined : messages.find(message => message.id === editingId)
  const editDirty = editingId !== null && editDraft !== (editingMessage?.text ?? '')
  const inputDirty = input !== '' && (typeof localStorage === 'undefined'
    || loadRoleplayInputDraft(localStorage) !== input)

  useEffect(() => addLeaveGuard(async () => {
    const scope = 'panel' as const
    if (busy) return { ok: false, revision: 0, coverage: scope }
    if (!relationshipDirty && !editDirty && !inputDirty) {
      return { ok: true, revision: 0, coverage: scope }
    }
    let saved = true
    if (relationshipDirty) saved = selected !== null ? saveRelationshipNote() && saved : false
    if (editDirty) {
      if (editingId === null || editDraft.trim() === '') saved = false
      else saved = persistMessages(editMessageText(messagesRef.current, editingId, editDraft)) && saved
    }
    if (inputDirty) {
      if (typeof localStorage === 'undefined') saved = false
      else {
        saveRoleplayInputDraft(localStorage, input)
        if (loadRoleplayInputDraft(localStorage) !== input) saved = false
      }
    }
    if (!saved) setError(t('workspace.switchDraftNotSaved'))
    return saved
      ? { ok: true, revision: 0, coverage: scope }
      : { ok: false, revision: 0, coverage: scope }
  }), [busy, relationshipDirty, editDirty, inputDirty, relationshipDraft, editDraft, input, selected, editingId, t])

  const persistAndReply = async (authorText: string): Promise<void> => {
    if (selected === null || selected.blocked || busy) return
    const text = authorText.trim()
    if (text === '') return
    const characterId = selected.id
    const originBranchId = branchId
    const originSceneId = sceneId
    const author = newAuthorMessage(characterId, text, originSceneId)
    const withAuthor = [...messagesRef.current, originBranchId === 'main' ? author : { ...author, branchId: originBranchId }]
    if (!persistMessages(withAuthor)) return
    changeInput('')
    setBusy(true)
    setError(null)
    try {
      const reply = await replyAsCharacter({
        name: selected.name,
        remark: selected.remark,
        persona: selected.persona,
        history: thread.map(message => ({ role: message.role, text: message.text })),
        message: text,
        relationshipMemory: relationshipNote?.text ?? '',
      }, modelSelection)
      const replyMessage = newCharacterMessage(characterId, reply, originSceneId)
      // Target the captured thread even if the author switched character or branch while waiting.
      const persisted = persistMessages([
        ...messagesRef.current,
        originBranchId === 'main' ? replyMessage : { ...replyMessage, branchId: originBranchId },
      ])
      if (!persisted) changeInput(reply)
    } catch (caught) {
      setError(`${t('roleplay.replyFailed')}${caught instanceof Error ? caught.message : String(caught)}`)
    } finally {
      setBusy(false)
    }
  }

  const regenerate = async (): Promise<void> => {
    if (selected === null || busy) return
    const lastReply = [...thread].reverse().find(message => message.role === 'character')
    if (lastReply === undefined) return
    const lastReplyId = lastReply.id
    setBusy(true)
    setError(null)
    try {
      const historyBefore = thread.filter(message => message.id !== lastReplyId)
        .map(message => ({ role: message.role, text: message.text }))
      const reply = await replyAsCharacter({
        name: selected.name,
        remark: selected.remark,
        persona: selected.persona,
        history: historyBefore,
        message: '',
        relationshipMemory: relationshipNote?.text ?? '',
      }, modelSelection)
      persistMessages(editMessageText(messagesRef.current, lastReplyId, reply))
    } catch (caught) {
      setError(`${t('roleplay.replyFailed')}${caught instanceof Error ? caught.message : String(caught)}`)
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (message: CharacterMessage): void => {
    setEditingId(message.id)
    setEditDraft(message.text)
  }

  const saveEdit = (): void => {
    if (editingId === null || editDraft.trim() === '') return
    if (!persistMessages(editMessageText(messagesRef.current, editingId, editDraft))) return
    setEditingId(null)
    setEditDraft('')
  }

  const togglePin = (message: CharacterMessage): void => {
    persistMessages(setMessagePinned(messagesRef.current, message.id, message.pinned !== true))
  }

  const newBranch = (): void => {
    if (selected === null) return
    const id = `branch-${Date.now().toString(36)}`
    if (!persistMessages(branchMessages(messagesRef.current, selected.id, id, branchId))) return
    if (thread.length === 0 && typeof localStorage !== 'undefined') {
      const next = {
        ...registeredBranches,
        [selected.id]: [...new Set([...(registeredBranches[selected.id] ?? []), id])],
      }
      try {
        saveBranchRegistry(localStorage, next)
        setRegisteredBranches(next)
      } catch (caught) {
        const message = `${t('roleplay.saveFailed')}${caught instanceof Error ? caught.message : String(caught)}`
        saveErrorRef.current = message
        setError(message)
        return
      }
    }
    setBranchId(id)
    setSceneId('main')
  }

  const newScene = (): void => {
    setSceneId(`scene-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`)
  }

  const saveRelationshipNote = (): boolean => {
    if (selected === null) return false
    const text = relationshipDraft.trim().slice(0, 2000)
    const next: RelationshipNoteMap = { ...relationshipNotes }
    const byBranch = { ...(next[selected.id] ?? {}) }
    if (text === '') delete byBranch[branchId]
    else byBranch[branchId] = { text, updatedAt: new Date().toISOString() }
    if (Object.keys(byBranch).length === 0) delete next[selected.id]
    else next[selected.id] = byBranch
    if (typeof localStorage !== 'undefined') {
      try {
        saveRelationshipNotes(localStorage, next)
      } catch (caught) {
        const message = `${t('roleplay.saveFailed')}${caught instanceof Error ? caught.message : String(caught)}`
        saveErrorRef.current = message
        setError(message)
        return false
      }
    }
    setRelationshipNotes(next)
    setRelationshipDraft(text)
    const previousSaveError = saveErrorRef.current
    saveErrorRef.current = null
    setError(current => current !== null && current === previousSaveError ? null : current)
    return true
  }

  return (
    <div
      className={immersive ? `${css.layout} ${css.immersive}` : css.layout}
      data-studio={Boolean(props.studio)}
      data-roleplay-layout
      data-immersive={immersive ? 'true' : 'false'}
    >
      <aside className={css.castPane}>
        <h2 className={css.panelTitle}>{t('roleplay.cast')}</h2>
        {characters.length === 0
          ? <p className={css.muted}>{t(props.studio ? 'characters.empty' : 'roleplay.noCharacters')}</p>
          : (
            <ul className={css.castList}>
              {characters.map(character => (
                <li key={character.id}>
                  <button
                    type="button"
                    className={character.id === selectedId ? css.castActive : css.castButton}
                    onClick={() => {
                      setSelectedId(character.id)
                      setBranchId('main')
                      setSceneId('main')
                      setEditingId(null)
                    }}
                  >
                    <span className={css.avatar} style={{ background: character.color }} aria-hidden="true" />
                    <span>{character.name}</span>
                    {character.blocked && <span className={css.blocked}>{t('roleplay.blocked')}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
      </aside>

      <section
        className={sceneHidden ? `${css.stagePane} ${css.sceneHidden}` : css.stagePane}
        data-scene-background={sceneHidden ? 'hidden' : 'visible'}
      >
        <header className={css.stageHeader}>
          <h1 className={css.stageTitle}>{t('roleplay.title')}</h1>
          {selected !== null && (
            <>
              <span className={css.characterName}>{selected.name}</span>
              {props.studio && characters.length > 1 && <select
                className={css.branchSelect} value={selectedId ?? ''} aria-label={t('roleplay.cast')}
                disabled={busy} onChange={event => {
                  setSelectedId(event.target.value)
                  setBranchId('main')
                  setSceneId('main')
                  setEditingId(null)
                }}>
                {characters.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
              </select>}
              <label className={css.branchLabel}>
                {t('roleplay.branch')}
                <select
                  className={css.branchSelect}
                  value={branchId}
                  onChange={(event) => {
                    setBranchId(event.target.value)
                    setSceneId('main')
                  }}
                >
                  {branches.map(branch => (
                    <option key={branch} value={branch}>{branch === 'main' ? t('roleplay.mainLine') : branch}</option>
                  ))}
                </select>
              </label>
              <button type="button" className={css.secondary} onClick={newBranch}>{t('roleplay.newBranch')}</button>
              <button type="button" className={css.secondary} onClick={newScene}>{t('roleplay.newScene')}</button>
              <button
                type="button"
                className={css.secondary}
                aria-pressed={sceneHidden}
                onClick={toggleSceneHidden}
              >
                {t(sceneHidden ? 'roleplay.showScene' : 'roleplay.hideScene')}
              </button>
              <button
                type="button"
                className={css.secondary}
                aria-pressed={immersive}
                onClick={() => { setImmersive(value => !value) }}
              >
                {t(props.studio && immersive ? 'desk.cast' : immersive ? 'roleplay.exitImmersive' : 'roleplay.enterImmersive')}
              </button>
            </>
          )}
        </header>
        <div className={css.stageScroll} ref={transcript}>
          {selected === null
            ? props.studio && characters.length === 0
              ? <form className={css.firstCharacter} onSubmit={event => {
                  event.preventDefault()
                  if (!firstName.trim()) return
                  const person = newCharacter({
                    name: firstName, persona: firstPersona, remark: '',
                    color: DEFAULT_CHARACTER_COLOR, background: DEFAULT_CHAT_BACKGROUND,
                  })
                  try {
                    const next = [...loadCharacters(localStorage), person]
                    saveCharacters(localStorage, next)
                    setCharacters(next)
                    setSelectedId(person.id)
                    setFirstName('')
                    setFirstPersona('')
                    setError(null)
                  } catch (caught) {
                    setError(caught instanceof Error ? caught.message : String(caught))
                  }
                }}>
                  <h2>{t('roleplay.emptyStage')}</h2>
                  <label>{t('characters.name')}
                    <input autoComplete="off" value={firstName} maxLength={100}
                      onChange={e => setFirstName(e.target.value)} />
                  </label>
                  <label>{t('characters.persona')}
                    <textarea value={firstPersona} rows={4} maxLength={2000}
                      onChange={e => setFirstPersona(e.target.value)} />
                  </label>
                  <button className={css.primary} type="submit" disabled={!firstName.trim()}>{t('characters.create')}</button>
                </form>
              : <p className={css.stageEmpty}>{t('roleplay.emptyStage')}</p>
            : thread.length === 0
              ? <p className={css.stageEmpty}>{t(props.studio ? 'characters.chatSoon' : 'roleplay.emptyStage')}</p>
              : thread.map((message, index) => {
                const currentScene = sceneOfMessage(message)
                const previousMessage = thread[index - 1]
                const previousScene = previousMessage === undefined ? null : sceneOfMessage(previousMessage)
                return (
                  <Fragment key={message.id}>
                    {currentScene !== previousScene && (
                      <h2 className={css.sceneDivider} data-scene-id={currentScene}>
                        {currentScene === 'main'
                          ? t('roleplay.mainScene')
                          : `${t('roleplay.scene')} ${currentScene}`}
                      </h2>
                    )}
                    <article
                      key={message.id}
                      className={message.role === 'author' ? css.lineAuthor : css.lineCharacter}
                      data-action={isActionLine(message.text) ? 'true' : 'false'}
                      data-scene-id={currentScene}
                    >
                      <div className={css.lineHead}>
                        <span className={css.speaker}>
                          {message.role === 'author' ? t('roleplay.author') : selected.name}
                        </span>
                        {message.role === 'character' && (
                          <span className={css.lineActions}>
                            {message.id === lastCharacterId && (
                              <button type="button" className={css.lineButton} onClick={() => { setEditingId(null); void regenerate() }}>
                                {t('roleplay.regenerate')}
                              </button>
                            )}
                            <button type="button" className={css.lineButton} onClick={() => { startEdit(message) }}>{t('roleplay.edit')}</button>
                            <button type="button" className={css.lineButton} onClick={() => { togglePin(message) }}>
                              {message.pinned === true ? t('roleplay.unpin') : t('roleplay.pin')}
                            </button>
                          </span>
                        )}
                      </div>
                      {editingId === message.id
                        ? (
                          <div className={css.editBox}>
                            <textarea
                              className={css.editArea}
                              value={editDraft}
                              onChange={(event) => { setEditDraft(event.target.value) }}
                              aria-label={t('roleplay.edit')}
                            />
                            <div className={css.editActions}>
                              <button type="button" className={css.primary} onClick={saveEdit}>{t('roleplay.save')}</button>
                              <button type="button" className={css.secondary} onClick={() => { setEditingId(null) }}>{t('roleplay.cancel')}</button>
                            </div>
                          </div>
                        )
                        : <p className={css.lineText}>{message.text}</p>}
                      {message.history !== undefined && message.history.length > 0 && (
                        <details className={css.history}>
                          <summary>{t('roleplay.history')} ({message.history.length})</summary>
                          <ol>
                            {message.history.map((text, index) => <li key={`${message.id}-${String(index)}`}>{text}</li>)}
                          </ol>
                        </details>
                      )}
                    </article>
                  </Fragment>
                )
              })}
        </div>
        {selected !== null && (
          <form
            className={css.composer}
            onSubmit={(event) => {
              event.preventDefault()
              void persistAndReply(input)
            }}
          >
            <textarea
              className={css.input}
              value={input}
              placeholder={t('roleplay.inputPlaceholder')}
              disabled={selected.blocked || busy}
              onChange={(event) => { changeInput(event.target.value) }}
            />
            {props.studio && <ModelChoice t={t} actions={props.studio} useWorkspaces={props.useWorkspaces}
              value={manualModel} inherited={inherited} onChange={setManualModel} />}
            <button type="submit" className={css.primary} disabled={selected.blocked || busy || input.trim() === ''}>
              {busy ? t('roleplay.sending') : t('roleplay.send')}
            </button>
          </form>
        )}
        {error !== null && <p className={css.error}>{error}</p>}
      </section>

      <aside className={css.panels}>
        <div className={css.panelCard}>
          <span className={css.panelLabel}>{t('roleplay.affinity')}</span>
          <div className={css.affinityRow}>
            <span className={css.affinityValue}>{affinity}</span>
            <span className={css.affinityBar}><span className={css.affinityFill} style={{ width: `${String(affinity)}%` }} /></span>
          </div>
          <p className={css.estimate}>{t('roleplay.estimate')}</p>
        </div>
        <div className={css.panelCard}>
          <span className={css.panelLabel}>{t('roleplay.emotion')}</span>
          <span className={css.emotionTag} data-emotion={emotion}>{t(EMOTION_KEY[emotion])}</span>
        </div>
        <div className={css.panelCard}>
          <span className={css.panelLabel}>{t('roleplay.memory')}</span>
          <span className={css.panelLabel}>{t('roleplay.confirmedMemory')}</span>
          {confirmedMemories.length === 0
            ? <p className={css.muted}>{t('roleplay.emptyMemory')}</p>
            : (
              <ul className={css.memoryList}>
                {confirmedMemories.map(message => (
                  <li key={message.id} className={css.memoryItem}>
                    <span>{message.text}</span>
                    <button type="button" className={css.lineButton} onClick={() => { togglePin(message) }}>
                      {t('roleplay.unpin')}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          {suggestedMemories.length > 0 && (
            <>
              <span className={css.panelLabel}>{t('roleplay.suggestedMemory')}</span>
              <ul className={css.memoryList}>
                {suggestedMemories.map(message => (
                  <li key={message.id} className={css.memoryItem}>
                    <span>{message.text}</span>
                    <button
                      type="button"
                      className={css.lineButton}
                      aria-label={`${t('roleplay.pin')}：${message.text}`}
                      onClick={() => { togglePin(message) }}
                    >
                      {t('roleplay.pin')}
                    </button>
                  </li>
                ))}
              </ul>
            </>
          )}
          {selected !== null && (
            <>
              <span className={css.panelLabel}>{t('roleplay.relationshipMemory')}</span>
              <textarea
                className={css.editArea}
                value={relationshipDraft}
                maxLength={2000}
                aria-label={t('roleplay.relationshipMemory')}
                placeholder={t('roleplay.relationshipMemoryPlaceholder')}
                onChange={(event) => { setRelationshipDraft(event.target.value) }}
              />
              <div className={css.editActions}>
                <button
                  type="button"
                  className={css.primary}
                  aria-label={t('roleplay.relationshipMemorySave')}
                  onClick={saveRelationshipNote}
                >
                  {t('roleplay.save')}
                </button>
              </div>
            </>
          )}
        </div>
      </aside>
    </div>
  )
}
