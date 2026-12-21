/** Character roster for the character-chat mode; chat itself comes next. */
import { useEffect, useRef, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CharacterReplyInput, ModelSelection } from '@magua/api-novel/types'
import {
  DEFAULT_CHARACTER_COLOR, DEFAULT_CHAT_BACKGROUND,
  loadCharacters, loadGroupMessages, loadGroups, loadMessages, newAuthorMessage, newCharacter, newCharacterMessage,
  removeCharacterFromGroups, removeCharacterMessages, removeGroupMessages,
  saveCharacters, saveGroupMessages, saveGroups, saveMessages, updateCharacter,
  type CharacterDraft, type CharacterMessage, type CharacterProfile,
} from './characters.ts'
import { mainSessionModelSelection } from './sessionModel.ts'
import css from './CharactersPage.module.css'

/** Actions the character page receives from the apply closure. */
export interface CharacterFace {
  readonly studio?: import('./studio/ModelChoice.tsx').StudioActions
  /** @param input - character profile and local thread. @param modelSelection - explicit model route for this request. @returns the reply text. */
  replyAsCharacter(input: CharacterReplyInput, modelSelection?: ModelSelection): Promise<string>
  /** @param from - current character name. @param to - new name, or null when deleting. */
  renameFocus(from: string, to: string | null): Promise<void>
  /** @param term - character name. @returns books and chapters whose focus uses the term. */
  focusTermUsage(term: string): Promise<{ books: number; chapters: number }>
}

/** Full props for the character roster page. */
export type CharactersPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<CharacterFace>

const EMPTY_DRAFT: CharacterDraft = {
  name: '',
  remark: '',
  color: DEFAULT_CHARACTER_COLOR,
  background: DEFAULT_CHAT_BACKGROUND,
  persona: '',
}

/**
 * Render the local character roster.
 * @param props - runtime and locale.
 * @returns the character page.
 */
export function CharactersPage(props: CharactersPageProps) {
  const { t, replyAsCharacter, renameFocus, focusTermUsage } = props
  const modelSelection = props.useSessions(mainSessionModelSelection)
  const [characters, setCharacters] = useState<CharacterProfile[]>([])
  const [messages, setMessages] = useState<CharacterMessage[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [draft, setDraft] = useState<CharacterDraft>(EMPTY_DRAFT)
  const [characterName, setCharacterName] = useState('')
  const [messageDraft, setMessageDraft] = useState('')
  const [replying, setReplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const charactersRef = useRef<CharacterProfile[]>([])
  const messagesRef = useRef<CharacterMessage[]>([])

  useEffect(() => {
    if (typeof localStorage === 'undefined') return
    const stored = loadCharacters(localStorage)
    const storedMessages = loadMessages(localStorage)
    charactersRef.current = stored
    messagesRef.current = storedMessages
    setCharacters(stored)
    setMessages(storedMessages)
    setSelectedId(stored[0]?.id ?? null)
  }, [])

  const persist = (next: CharacterProfile[]): boolean => {
    try {
      if (typeof localStorage !== 'undefined') saveCharacters(localStorage, next)
      charactersRef.current = next
      setCharacters(next)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return false
    }
  }

  const persistMessages = (next: CharacterMessage[]): boolean => {
    try {
      if (typeof localStorage !== 'undefined') saveMessages(localStorage, next)
      messagesRef.current = next
      setMessages(next)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return false
    }
  }

  const selected = characters.find(character => character.id === selectedId) ?? null
  const thread = selected === null ? [] : messages.filter(message => message.characterId === selected.id)

  useEffect(() => {
    setCharacterName(selected?.name ?? '')
  }, [selectedId, selected?.name])

  const addCharacter = (): void => {
    if (draft.name.trim() === '') {
      setError(t('characters.nameRequired'))
      return
    }
    const next = [...characters, newCharacter(draft)]
    if (!persist(next)) return
    setSelectedId(next[next.length - 1]?.id ?? null)
    setDraft(EMPTY_DRAFT)
    setError(null)
  }

  const patchSelected = (patch: Partial<CharacterDraft> & { blocked?: boolean }): void => {
    if (selected === null) return
    persist(updateCharacter(characters, selected.id, patch))
  }

  const confirmFocusImpact = async (name: string): Promise<boolean> => {
    const usage = await focusTermUsage(name)
    if (usage.chapters === 0) return true
    return window.confirm(
      `${t('characters.focusImpactBefore')}${String(usage.chapters)}${t('characters.focusImpactAfter')}`,
    )
  }

  const renameSelected = async (): Promise<void> => {
    if (selected === null) return
    const name = characterName.trim()
    if (name === '') {
      setError(t('characters.nameRequired'))
      return
    }
    if (name === selected.name) return
    try {
      if (!await confirmFocusImpact(selected.name)) return
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return
    }
    try {
      await renameFocus(selected.name, name)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return
    }
    if (persist(updateCharacter(charactersRef.current, selected.id, { name }))) setError(null)
  }

  const removeSelected = async (): Promise<void> => {
    if (selected === null) return
    try {
      if (!await confirmFocusImpact(selected.name)) return
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return
    }
    try {
      await renameFocus(selected.name, null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return
    }
    const next = characters.filter(character => character.id !== selected.id)
    const nextMessages = removeCharacterMessages(messagesRef.current, selected.id)
    if (!persist(next)) return
    if (!persistMessages(nextMessages)) return
    if (typeof localStorage !== 'undefined') {
      try {
        const groups = loadGroups(localStorage)
        const nextGroups = removeCharacterFromGroups(groups, selected.id)
        const removedGroupIds = new Set(groups.filter(group => !nextGroups.some(item => item.id === group.id)).map(group => group.id))
        if (removedGroupIds.size > 0) {
          let groupMessages = loadGroupMessages(localStorage)
          for (const groupId of removedGroupIds) groupMessages = removeGroupMessages(groupMessages, groupId)
          saveGroupMessages(localStorage, groupMessages)
        }
        saveGroups(localStorage, nextGroups)
      } catch (caught) {
        setError(caught instanceof Error ? caught.message : String(caught))
      }
    }
    setSelectedId(next[0]?.id ?? null)
  }

  const sendMessage = async (): Promise<void> => {
    if (selected === null || selected.blocked || messageDraft.trim() === '' || replying) return
    const text = messageDraft.trim()
    const history = thread.map(message => ({ role: message.role, text: message.text }))
    const next = [...messagesRef.current, newAuthorMessage(selected.id, text)]
    if (!persistMessages(next)) return
    setMessageDraft('')
    setReplying(true)
    setError(null)
    try {
      const reply = await replyAsCharacter({
        name: selected.name,
        remark: selected.remark,
        persona: selected.persona,
        history,
        message: text,
      }, modelSelection)
      if (!charactersRef.current.some(character => character.id === selected.id)) return
      persistMessages([...messagesRef.current, newCharacterMessage(selected.id, reply)])
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setReplying(false)
    }
  }

  return (
    <div className={css.page}>
      <h1 className={css.title}>{t('characters.title')}</h1>
      <p className={css.subtitle}>{t('characters.subtitle')}</p>
      {error !== null && <p className={css.error}>{error}</p>}
      <div className={css.layout}>
        <section className={css.listPane}>
          <h2 className={css.sectionTitle}>{t('characters.list')}</h2>
          <ul className={css.list}>
            {characters.map(character => (
              <li key={character.id}>
                <button
                  type="button"
                  className={character.id === selectedId ? css.itemActive : css.item}
                  onClick={() => { setSelectedId(character.id) }}
                >
                  <span className={css.avatar} style={{ background: character.color }}>
                    {[...character.name][0] ?? '?'}
                  </span>
                  <span className={css.itemCopy}>
                    <span className={css.itemName}>{character.remark === '' ? character.name : character.remark}</span>
                    <span className={css.meta}>{character.name}{character.blocked ? ` · ${t('characters.blocked')}` : ''}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className={css.addForm}>
            <h3 className={css.sectionTitle}>{t('characters.add')}</h3>
            <input
              className={css.input}
              value={draft.name}
              placeholder={t('characters.name')}
              onChange={(event) => { setDraft({ ...draft, name: event.target.value }) }}
            />
            <input
              className={css.input}
              value={draft.remark}
              placeholder={t('characters.remark')}
              onChange={(event) => { setDraft({ ...draft, remark: event.target.value }) }}
            />
            <textarea
              className={css.textarea}
              value={draft.persona}
              placeholder={t('characters.persona')}
              onChange={(event) => { setDraft({ ...draft, persona: event.target.value }) }}
            />
            <button type="button" className={css.save} onClick={addCharacter}>{t('characters.create')}</button>
          </div>
        </section>

        <section className={css.detailPane}>
          {selected === null
            ? <p className={css.note}>{t('characters.empty')}</p>
            : (
              <>
                <header className={css.detailHead}>
                  <span className={css.avatarLarge} style={{ background: selected.color }}>
                    {[...selected.name][0] ?? '?'}
                  </span>
                  <div>
                    <h2 className={css.sectionTitle}>{selected.remark === '' ? selected.name : selected.remark}</h2>
                    <span className={css.meta}>{selected.name}</span>
                  </div>
                </header>
                <label className={css.field}>
                  <span className={css.label}>{t('characters.name')}</span>
                  <div className={css.messageRow}>
                    <input
                      className={css.input}
                      value={characterName}
                      placeholder={t('characters.name')}
                      onChange={(event) => { setCharacterName(event.target.value) }}
                    />
                    <button
                      type="button"
                      className={css.save}
                      disabled={characterName.trim() === '' || characterName.trim() === selected.name}
                      onClick={() => { void renameSelected() }}
                    >
                      {t('characters.renameSave')}
                    </button>
                  </div>
                </label>
                <label className={css.field}>
                  <span className={css.label}>{t('characters.remark')}</span>
                  <input
                    className={css.input}
                    value={selected.remark}
                    onChange={(event) => { patchSelected({ remark: event.target.value }) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.label}>{t('characters.persona')}</span>
                  <textarea
                    className={css.textarea}
                    value={selected.persona}
                    onChange={(event) => { patchSelected({ persona: event.target.value }) }}
                  />
                </label>
                <div className={css.colorRow}>
                  <label className={css.colorField}>
                    <span className={css.label}>{t('characters.color')}</span>
                    <input
                      type="color"
                      className={css.color}
                      value={selected.color}
                      onChange={(event) => { patchSelected({ color: event.target.value }) }}
                    />
                  </label>
                  <label className={css.colorField}>
                    <span className={css.label}>{t('characters.background')}</span>
                    <input
                      type="color"
                      className={css.color}
                      value={selected.background}
                      onChange={(event) => { patchSelected({ background: event.target.value }) }}
                    />
                  </label>
                </div>
                <div className={css.actions}>
                  <button
                    type="button"
                    className={css.secondary}
                    onClick={() => { patchSelected({ blocked: !selected.blocked }) }}
                  >
                    {selected.blocked ? t('characters.unblock') : t('characters.block')}
                  </button>
                  <button type="button" className={css.danger} onClick={() => { void removeSelected() }}>{t('characters.delete')}</button>
                </div>
                <div className={css.chat} style={{ background: selected.background }}>
                  {thread.length === 0
                    ? <p className={css.chatSoon}>{t('characters.chatSoon')}</p>
                    : (
                      <ul className={css.messages}>
                        {thread.map(message => (
                          <li key={message.id} className={message.role === 'author' ? css.bubbleAuthor : css.bubbleCharacter}>
                            <span>{message.text}</span>
                            <time className={css.meta}>{new Date(message.createdAt).toLocaleTimeString()}</time>
                          </li>
                        ))}
                      </ul>
                    )}
                  {selected.blocked
                    ? <p className={css.chatNote}>{t('characters.blockedChat')}</p>
                    : (
                      <div className={css.messageRow}>
                        <input
                          className={css.input}
                          value={messageDraft}
                          disabled={replying}
                          placeholder={t('characters.messagePlaceholder')}
                          onChange={(event) => { setMessageDraft(event.target.value) }}
                          onKeyDown={(event) => {
                            if (event.key === 'Enter' && !event.shiftKey) {
                              event.preventDefault()
                              void sendMessage()
                            }
                          }}
                        />
                        <button type="button" className={css.save} disabled={replying} onClick={() => { void sendMessage() }}>
                          {replying ? t('characters.replying') : t('characters.send')}
                        </button>
                      </div>
                    )}
                  <p className={css.chatNote}>{t('characters.localOnly')}</p>
                </div>
              </>
            )}
        </section>
      </div>
    </div>
  )
}
