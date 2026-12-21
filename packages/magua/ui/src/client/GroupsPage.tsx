/** Character group chat over the local roster. */
import { useEffect, useRef, useState } from 'react'
import type { PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { CharacterReplyInput } from '@magua/api-novel/types'
import {
  DEFAULT_CHAT_BACKGROUND, loadCharacters, loadGroupMessages, loadGroups, newGroup, newGroupAuthorMessage,
  newGroupCharacterMessage, removeGroupMessages, saveGroupMessages, saveGroups,
  type CharacterGroup, type CharacterProfile, type GroupMessage,
} from './characters.ts'
import type { CharacterFace } from './CharactersPage.tsx'
import { mainSessionModelSelection } from './sessionModel.ts'
import css from './CharactersPage.module.css'

/** Full props for the group chat page. */
export type GroupsPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & { replyAsCharacter: CharacterFace['replyAsCharacter'] }

/**
 * Render local group chats.
 * @param props - runtime, locale, and the character reply call.
 * @returns the group page.
 */
export function GroupsPage(props: GroupsPageProps) {
  const { t, replyAsCharacter } = props
  const modelSelection = props.useSessions(mainSessionModelSelection)
  const [characters, setCharacters] = useState<CharacterProfile[]>([])
  const [groups, setGroups] = useState<CharacterGroup[]>([])
  const [messages, setMessages] = useState<GroupMessage[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [memberIds, setMemberIds] = useState<string[]>([])
  const [draft, setDraft] = useState('')
  const [replying, setReplying] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const groupsRef = useRef<CharacterGroup[]>([])
  const messagesRef = useRef<GroupMessage[]>([])

  useEffect(() => {
    if (typeof localStorage === 'undefined') return
    const roster = loadCharacters(localStorage)
    const stored = loadGroups(localStorage)
    const storedMessages = loadGroupMessages(localStorage)
    groupsRef.current = stored
    messagesRef.current = storedMessages
    setCharacters(roster)
    setGroups(stored)
    setMessages(storedMessages)
    setSelectedId(stored[0]?.id ?? null)
  }, [])

  const selected = groups.find(group => group.id === selectedId) ?? null
  const thread = selected === null ? [] : messages.filter(message => message.groupId === selected.id)
  const members = selected === null
    ? []
    : selected.memberIds.flatMap(id => characters.find(character => character.id === id) ?? [])

  const persistGroups = (next: CharacterGroup[]): boolean => {
    try {
      if (typeof localStorage !== 'undefined') saveGroups(localStorage, next)
      groupsRef.current = next
      setGroups(next)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return false
    }
  }

  const persistMessages = (next: GroupMessage[]): boolean => {
    try {
      if (typeof localStorage !== 'undefined') saveGroupMessages(localStorage, next)
      messagesRef.current = next
      setMessages(next)
      return true
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
      return false
    }
  }

  const createGroup = (): void => {
    if (name.trim() === '' || memberIds.length === 0) {
      setError(t('groups.invalid'))
      return
    }
    const next = [...groups, newGroup(name, memberIds, DEFAULT_CHAT_BACKGROUND)]
    if (!persistGroups(next)) return
    setSelectedId(next[next.length - 1]?.id ?? null)
    setName('')
    setMemberIds([])
    setError(null)
  }

  const removeGroup = (): void => {
    if (selected === null || replying) return
    const next = groups.filter(group => group.id !== selected.id)
    if (!persistGroups(next)) return
    if (!persistMessages(removeGroupMessages(messagesRef.current, selected.id))) return
    setSelectedId(next[0]?.id ?? null)
  }

  const sendMessage = async (): Promise<void> => {
    if (selected === null || draft.trim() === '' || replying || members.length === 0) return
    const text = draft.trim()
    const history = thread.map(message => ({
      role: message.role,
      text: message.role === 'character' ? `${message.characterName ?? ''}：${message.text}` : message.text,
    }))
    if (!persistMessages([...messagesRef.current, newGroupAuthorMessage(selected.id, text)])) return
    setDraft('')
    setReplying(true)
    setError(null)
    try {
      for (const member of members) {
        if (member.blocked) continue
        const reply = await replyAsCharacter({
          name: member.name,
          remark: member.remark,
          persona: member.persona,
          history,
          message: t('groups.replyPrompt', {
            name: selected.name,
            members: members.map(item => item.name).join('、'),
            message: text,
          }),
        } satisfies CharacterReplyInput, modelSelection)
        if (!groupsRef.current.some(group => group.id === selected.id)) return
        if (!persistMessages([...messagesRef.current, newGroupCharacterMessage(selected.id, member.id, member.name, reply)])) return
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setReplying(false)
    }
  }

  return (
    <div className={css.page}>
      <h1 className={css.title}>{t('groups.title')}</h1>
      <p className={css.subtitle}>{t('groups.subtitle')}</p>
      {error !== null && <p className={css.error}>{error}</p>}
      <div className={css.layout}>
        <section className={css.listPane}>
          <h2 className={css.sectionTitle}>{t('groups.list')}</h2>
          <ul className={css.list}>
            {groups.map(group => (
              <li key={group.id}>
                <button
                  type="button"
                  className={group.id === selectedId ? css.itemActive : css.item}
                  onClick={() => { setSelectedId(group.id) }}
                >
                  <span className={css.avatar} style={{ background: group.background }}>{t('groups.avatar')}</span>
                  <span className={css.itemCopy}>
                    <span className={css.itemName}>{group.name}</span>
                    <span className={css.meta}>{group.memberIds.length} {t('groups.members')}</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className={css.addForm}>
            <h3 className={css.sectionTitle}>{t('groups.create')}</h3>
            <input
              className={css.input}
              value={name}
              placeholder={t('groups.name')}
              onChange={(event) => { setName(event.target.value) }}
            />
            <div className={css.memberPicker}>
              {characters.map(character => (
                <label key={character.id} className={css.memberOption}>
                  <input
                    type="checkbox"
                    checked={memberIds.includes(character.id)}
                    onChange={(event) => {
                      setMemberIds(current => event.target.checked
                        ? [...current, character.id]
                        : current.filter(id => id !== character.id))
                    }}
                  />
                  <span>{character.remark === '' ? character.name : character.remark}</span>
                </label>
              ))}
            </div>
            <button type="button" className={css.save} onClick={createGroup}>{t('groups.createAction')}</button>
          </div>
        </section>

        <section className={css.detailPane}>
          {selected === null
            ? <p className={css.note}>{t('groups.empty')}</p>
            : (
              <>
                <header className={css.detailHead}>
                  <span className={css.avatarLarge} style={{ background: selected.background }}>{t('groups.avatar')}</span>
                  <div>
                    <h2 className={css.sectionTitle}>{selected.name}</h2>
                    <span className={css.meta}>{members.map(member => member.remark === '' ? member.name : member.remark).join('、')}</span>
                  </div>
                  <button type="button" className={css.danger} disabled={replying} onClick={removeGroup}>{t('groups.delete')}</button>
                </header>
                <div className={css.chat} style={{ background: selected.background }}>
                  {thread.length === 0
                    ? <p className={css.chatSoon}>{t('groups.chatSoon')}</p>
                    : (
                      <ul className={css.messages}>
                        {thread.map(message => (
                          <li key={message.id} className={message.role === 'author' ? css.bubbleAuthor : css.bubbleCharacter}>
                            {message.role === 'character' && <span className={css.speaker}>{message.characterName}</span>}
                            <span>{message.text}</span>
                            <time className={css.meta}>{new Date(message.createdAt).toLocaleTimeString()}</time>
                          </li>
                        ))}
                      </ul>
                    )}
                  <div className={css.messageRow}>
                    <input
                      className={css.input}
                      value={draft}
                      disabled={replying}
                      placeholder={t('groups.placeholder')}
                      onChange={(event) => { setDraft(event.target.value) }}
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
                  <p className={css.chatNote}>{t('groups.note')}</p>
                </div>
              </>
            )}
        </section>
      </div>
    </div>
  )
}
