/** Local character roster for the character-chat mode. */

/** One author-created character in the local roster. */
export interface CharacterProfile {
  id: string
  name: string
  /** Author-facing remark shown in the list and chat header. */
  remark: string
  /** Avatar background color. */
  color: string
  /** Chat background color. */
  background: string
  /** Persona and knowledge boundary notes for the future chat surface. */
  persona: string
  /** Whether the author blocked this character. */
  blocked: boolean
  createdAt: string
}

/** One character draft before it receives an id and timestamp. */
export type CharacterDraft = Pick<CharacterProfile, 'name' | 'remark' | 'color' | 'background' | 'persona'>

/** Browser storage key for the local roster. */
export const CHARACTERS_KEY = 'magua.characters'

/** Legacy browser storage key for local character-chat messages (read for migration). */
export const CHARACTER_MESSAGES_KEY = 'magua.characterMessages'

/** Legacy browser storage key for local character groups (read for migration). */
export const CHARACTER_GROUPS_KEY = 'magua.characterGroups'

/** Legacy browser storage key for local group messages (read for migration). */
export const GROUP_MESSAGES_KEY = 'magua.characterGroupMessages'

/** Mode-private namespace for role-play chat data. */
export const ROLEPLAY_SCOPE = 'magua.roleplay'

/** Role-play-private character message key. */
export const ROLEPLAY_MESSAGES_KEY = `${ROLEPLAY_SCOPE}.characterMessages`

/** Role-play-private character branch registry key for branches with no messages yet. */
export const ROLEPLAY_BRANCHES_KEY = `${ROLEPLAY_SCOPE}.characterBranches`

/** Role-play-private character group key. */
export const ROLEPLAY_GROUPS_KEY = `${ROLEPLAY_SCOPE}.characterGroups`

/** Role-play-private group message key. */
export const ROLEPLAY_GROUP_MESSAGES_KEY = `${ROLEPLAY_SCOPE}.characterGroupMessages`

/** Role-play-private unsent composer draft key. */
export const ROLEPLAY_INPUT_DRAFT_KEY = `${ROLEPLAY_SCOPE}.inputDraft`

/**
 * Read the unsent role-play composer text. Unreadable storage reads as empty.
 * @param storage - browser storage.
 * @returns the saved draft text, or an empty string.
 */
export function loadRoleplayInputDraft(storage: CharacterStorage): string {
  try {
    return storage.getItem(ROLEPLAY_INPUT_DRAFT_KEY) ?? ''
  } catch {
    // Unreadable storage must not break the composer; start empty.
    return ''
  }
}

/**
 * Save the unsent role-play composer text. Best effort: a failed draft write
 * leaves the live composer text in place.
 * @param storage - browser storage, or undefined when unavailable.
 * @param text - composer text; an empty string clears the saved draft.
 */
export function saveRoleplayInputDraft(storage: CharacterStorage | undefined, text: string): void {
  if (storage === undefined) return
  try {
    storage.setItem(ROLEPLAY_INPUT_DRAFT_KEY, text)
  } catch {
    // The draft is best effort; the live composer still holds the text.
  }
}

/**
 * Read raw JSON from the scoped key, falling back to the pre-namespace key.
 * @param storage - browser storage.
 * @param scoped - current namespace key.
 * @param legacy - pre-namespace key.
 * @returns the stored JSON, or null when both keys are empty.
 */
function readRaw(storage: CharacterStorage, scoped: string, legacy: string): string | null {
  const current = storage.getItem(scoped)
  return current ?? storage.getItem(legacy)
}

/** One local group of characters. */
export interface CharacterGroup {
  id: string
  name: string
  memberIds: string[]
  background: string
  createdAt: string
}

/** One local message in a group thread. */
export interface GroupMessage {
  id: string
  groupId: string
  role: 'author' | 'character'
  /** Character that wrote a character message; absent for the author. */
  characterId?: string
  /** Display name captured when the message was written. */
  characterName?: string
  text: string
  createdAt: string
}

/** One local message in a character thread. */
export interface CharacterMessage {
  id: string
  characterId: string
  role: 'author' | 'character'
  text: string
  createdAt: string
  /** Earlier texts of this message, newest first, after edits or regenerations. */
  history?: string[]
  /** Session branch; absent means the main line. */
  branchId?: string
  /** Scene within the session branch; absent means the main scene. */
  sceneId?: string
  /** Whether the author pinned this message into the memory panel. */
  pinned?: boolean
}

/** Minimal storage surface so tests can avoid the browser. */
export interface CharacterStorage {
  getItem(key: string): string | null
  setItem(key: string, value: string): void
}

/** Default colors used by a new character. */
export const DEFAULT_CHARACTER_COLOR = '#8c6b4f'
export const DEFAULT_CHAT_BACKGROUND = '#f6f3ec'

/** Build one character from a draft. */
export function newCharacter(draft: CharacterDraft): CharacterProfile {
  return {
    id: `character-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: draft.name.trim(),
    remark: draft.remark.trim(),
    color: draft.color,
    background: draft.background,
    persona: draft.persona.trim(),
    blocked: false,
    createdAt: new Date().toISOString(),
  }
}

/** Read the roster; malformed or absent storage reads as empty. */
export function loadCharacters(storage: CharacterStorage): CharacterProfile[] {
  const raw = storage.getItem(CHARACTERS_KEY)
  if (raw === null) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.name !== 'string') return []
      return [{
        id: record.id,
        name: record.name,
        remark: typeof record.remark === 'string' ? record.remark : '',
        color: typeof record.color === 'string' ? record.color : DEFAULT_CHARACTER_COLOR,
        background: typeof record.background === 'string' ? record.background : DEFAULT_CHAT_BACKGROUND,
        persona: typeof record.persona === 'string' ? record.persona : '',
        blocked: record.blocked === true,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
      }]
    })
  } catch {
    return []
  }
}

/** Persist the roster. */
export function saveCharacters(storage: CharacterStorage, characters: readonly CharacterProfile[]): void {
  storage.setItem(CHARACTERS_KEY, JSON.stringify(characters))
}

/** Read all local character messages; malformed storage reads as empty. */
export function loadMessages(storage: CharacterStorage): CharacterMessage[] {
  const raw = readRaw(storage, ROLEPLAY_MESSAGES_KEY, CHARACTER_MESSAGES_KEY)
  if (raw === null) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.characterId !== 'string' || typeof record.text !== 'string') return []
      return [{
        id: record.id,
        characterId: record.characterId,
        role: record.role === 'character' ? 'character' : 'author',
        text: record.text,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
        ...Array.isArray(record.history)
          ? { history: record.history.filter((entry): entry is string => typeof entry === 'string') }
          : {},
        ...typeof record.branchId === 'string' ? { branchId: record.branchId } : {},
        ...(typeof record.sceneId === 'string' && record.sceneId.trim() !== '' ? { sceneId: record.sceneId } : {}),
        ...record.pinned === true ? { pinned: true } : {},
      }]
    })
  } catch {
    return []
  }
}

/** Persist all character messages. */
export function saveMessages(storage: CharacterStorage, messages: readonly CharacterMessage[]): void {
  storage.setItem(ROLEPLAY_MESSAGES_KEY, JSON.stringify(messages))
}

/** Read branches registered for each character; malformed storage reads as empty. */
export function loadBranchRegistry(storage: CharacterStorage): Record<string, string[]> {
  const raw = storage.getItem(ROLEPLAY_BRANCHES_KEY)
  if (raw === null) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    const branches: Record<string, string[]> = {}
    for (const [characterId, ids] of Object.entries(value)) {
      if (!Array.isArray(ids)) continue
      const valid = [...new Set(ids.filter(
        (id): id is string => typeof id === 'string' && id.trim() !== '' && id !== 'main',
      ))]
      if (valid.length > 0) branches[characterId] = valid
    }
    return branches
  } catch {
    return {}
  }
}

/** Persist branches registered for each character. */
export function saveBranchRegistry(
  storage: CharacterStorage,
  branches: Readonly<Record<string, readonly string[]>>,
): void {
  storage.setItem(ROLEPLAY_BRANCHES_KEY, JSON.stringify(branches))
}

/** Role-play-private relationship notes keyed by character and branch. */
export const ROLEPLAY_RELATIONSHIP_NOTES_KEY = `${ROLEPLAY_SCOPE}.relationshipNotes`

/** One author-written relationship note for a character on one branch. */
export interface RelationshipNote {
  /** Trimmed note text; never empty in stored notes. */
  text: string
  /** ISO timestamp of the latest successful save. */
  updatedAt: string
}

/** Relationship notes by character id and branch id. */
export type RelationshipNoteMap = Record<string, Record<string, RelationshipNote>>

/** Read relationship notes; malformed storage reads as empty. */
export function loadRelationshipNotes(storage: CharacterStorage): RelationshipNoteMap {
  const raw = storage.getItem(ROLEPLAY_RELATIONSHIP_NOTES_KEY)
  if (raw === null) return {}
  try {
    const value: unknown = JSON.parse(raw)
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return {}
    const notes: RelationshipNoteMap = {}
    for (const [characterId, branches] of Object.entries(value)) {
      if (branches === null || typeof branches !== 'object' || Array.isArray(branches)) continue
      const byBranch: Record<string, RelationshipNote> = {}
      for (const [branchId, note] of Object.entries(branches)) {
        if (note === null || typeof note !== 'object' || Array.isArray(note)) continue
        const record = note as Record<string, unknown>
        if (typeof record.text !== 'string' || record.text.trim() === '') continue
        if (typeof record.updatedAt !== 'string' || !Number.isFinite(Date.parse(record.updatedAt))) continue
        byBranch[branchId] = { text: record.text.slice(0, 2000), updatedAt: record.updatedAt }
      }
      if (Object.keys(byBranch).length > 0) notes[characterId] = byBranch
    }
    return notes
  } catch {
    return {}
  }
}

/** Persist relationship notes by character and branch. */
export function saveRelationshipNotes(
  storage: CharacterStorage,
  notes: Readonly<RelationshipNoteMap>,
): void {
  storage.setItem(ROLEPLAY_RELATIONSHIP_NOTES_KEY, JSON.stringify(notes))
}

/**
 * Build one author message for a character thread.
 * @param characterId - thread owner.
 * @param text - author text.
 * @param sceneId - scene for the message; the main scene is stored by omission.
 * @returns the author message.
 */
export function newAuthorMessage(characterId: string, text: string, sceneId = 'main'): CharacterMessage {
  return {
    id: `message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    characterId,
    role: 'author',
    text: text.trim(),
    createdAt: new Date().toISOString(),
    ...(sceneId.trim() !== '' && sceneId !== 'main' ? { sceneId } : {}),
  }
}

/**
 * Build one character message for a thread.
 * @param characterId - thread owner.
 * @param text - character reply.
 * @param sceneId - scene for the message; the main scene is stored by omission.
 * @returns the character message.
 */
export function newCharacterMessage(characterId: string, text: string, sceneId = 'main'): CharacterMessage {
  return {
    ...newAuthorMessage(characterId, text, sceneId),
    role: 'character',
  }
}

/** Remove every message belonging to one character. */
export function removeCharacterMessages(
  messages: readonly CharacterMessage[],
  characterId: string,
): CharacterMessage[] {
  return messages.filter(message => message.characterId !== characterId)
}

/** @param message - thread message. @returns the branch id, using the main line for legacy messages. */
export function branchOfMessage(message: CharacterMessage): string {
  return message.branchId ?? 'main'
}

/**
 * Resolve the scene of one message, treating absent or blank legacy values as the main scene.
 * @param message - thread message.
 * @returns the scene id, or `main` for legacy messages.
 */
export function sceneOfMessage(message: CharacterMessage): string {
  return message.sceneId !== undefined && message.sceneId.trim() !== '' ? message.sceneId : 'main'
}

/**
 * One character thread, oldest first.
 * @param messages - all local character messages.
 * @param characterId - thread owner.
 * @param branchId - session branch; omitted reads as the main line.
 * @returns the matching messages.
 */
export function threadMessages(
  messages: readonly CharacterMessage[],
  characterId: string,
  branchId = 'main',
): CharacterMessage[] {
  return messages.filter(message => message.characterId === characterId && branchOfMessage(message) === branchId)
}

/** @param messages - all local character messages. @param characterId - thread owner. @returns branch ids in first-seen order. */
export function branchesOfThread(messages: readonly CharacterMessage[], characterId: string): string[] {
  const seen = new Set<string>()
  for (const message of messages) {
    if (message.characterId === characterId) seen.add(branchOfMessage(message))
  }
  return [...seen]
}

/**
 * Replace one message's text, keeping the previous text at the top of its history.
 * @param messages - all local character messages.
 * @param id - message to edit.
 * @param text - replacement text; whitespace-only input is ignored by the caller.
 * @returns updated messages.
 */
export function editMessageText(
  messages: readonly CharacterMessage[],
  id: string,
  text: string,
): CharacterMessage[] {
  return messages.map(message => message.id === id
    ? { ...message, text: text.trim(), history: [message.text, ...(message.history ?? [])] }
    : message)
}

/**
 * Pin or unpin one message for the memory panel.
 * @param messages - all local character messages.
 * @param id - message to toggle.
 * @param pinned - new state.
 * @returns updated messages.
 */
export function setMessagePinned(
  messages: readonly CharacterMessage[],
  id: string,
  pinned: boolean,
): CharacterMessage[] {
  return messages.map(message => message.id === id ? { ...message, pinned } : message)
}

/**
 * Copy one thread branch into a new branch so the author can explore an alternative.
 * @param messages - all local character messages.
 * @param characterId - thread owner.
 * @param branchId - new branch id.
 * @param sourceBranch - branch to copy; defaults to the main line.
 * @returns all messages, with the copied branch appended.
 */
export function branchMessages(
  messages: readonly CharacterMessage[],
  characterId: string,
  branchId: string,
  sourceBranch = 'main',
): CharacterMessage[] {
  const source = threadMessages(messages, characterId, sourceBranch)
  const copies = source.map((message, index) => ({
    ...message,
    id: `message-${Date.now().toString(36)}-${index}-${Math.random().toString(36).slice(2, 8)}`,
    branchId,
  }))
  return [...messages, ...copies]
}

/** Build one local group. */
export function newGroup(name: string, memberIds: readonly string[], background = DEFAULT_CHAT_BACKGROUND): CharacterGroup {
  return {
    id: `group-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    name: name.trim(),
    memberIds: [...new Set(memberIds)],
    background,
    createdAt: new Date().toISOString(),
  }
}

/** Read local groups; malformed storage reads as empty. */
export function loadGroups(storage: CharacterStorage): CharacterGroup[] {
  const raw = readRaw(storage, ROLEPLAY_GROUPS_KEY, CHARACTER_GROUPS_KEY)
  if (raw === null) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.name !== 'string' || !Array.isArray(record.memberIds)) return []
      return [{
        id: record.id,
        name: record.name,
        memberIds: record.memberIds.filter((id): id is string => typeof id === 'string'),
        background: typeof record.background === 'string' ? record.background : DEFAULT_CHAT_BACKGROUND,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
      }]
    })
  } catch {
    return []
  }
}

/** Persist local groups. */
export function saveGroups(storage: CharacterStorage, groups: readonly CharacterGroup[]): void {
  storage.setItem(ROLEPLAY_GROUPS_KEY, JSON.stringify(groups))
}

/** Read local group messages; malformed storage reads as empty. */
export function loadGroupMessages(storage: CharacterStorage): GroupMessage[] {
  const raw = readRaw(storage, ROLEPLAY_GROUP_MESSAGES_KEY, GROUP_MESSAGES_KEY)
  if (raw === null) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return value.flatMap((item) => {
      if (item === null || typeof item !== 'object') return []
      const record = item as Record<string, unknown>
      if (typeof record.id !== 'string' || typeof record.groupId !== 'string' || typeof record.text !== 'string') return []
      return [{
        id: record.id,
        groupId: record.groupId,
        role: record.role === 'character' ? 'character' : 'author',
        ...typeof record.characterId === 'string' ? { characterId: record.characterId } : {},
        ...typeof record.characterName === 'string' ? { characterName: record.characterName } : {},
        text: record.text,
        createdAt: typeof record.createdAt === 'string' ? record.createdAt : new Date(0).toISOString(),
      }]
    })
  } catch {
    return []
  }
}

/** Persist local group messages. */
export function saveGroupMessages(storage: CharacterStorage, messages: readonly GroupMessage[]): void {
  storage.setItem(ROLEPLAY_GROUP_MESSAGES_KEY, JSON.stringify(messages))
}

/** Build one author message in a group. */
export function newGroupAuthorMessage(groupId: string, text: string): GroupMessage {
  return {
    id: `group-message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    groupId,
    role: 'author',
    text: text.trim(),
    createdAt: new Date().toISOString(),
  }
}

/** Build one character message in a group. */
export function newGroupCharacterMessage(
  groupId: string,
  characterId: string,
  characterName: string,
  text: string,
): GroupMessage {
  return {
    id: `group-message-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    groupId,
    role: 'character',
    characterId,
    characterName,
    text: text.trim(),
    createdAt: new Date().toISOString(),
  }
}

/** Remove every message belonging to one group. */
export function removeGroupMessages(
  messages: readonly GroupMessage[],
  groupId: string,
): GroupMessage[] {
  return messages.filter(message => message.groupId !== groupId)
}

/** Remove one character from every group and drop groups left empty. */
export function removeCharacterFromGroups(
  groups: readonly CharacterGroup[],
  characterId: string,
): CharacterGroup[] {
  return groups
    .map(group => ({ ...group, memberIds: group.memberIds.filter(id => id !== characterId) }))
    .filter(group => group.memberIds.length > 0)
}

/** Replace one character by id. */
export function updateCharacter(
  characters: readonly CharacterProfile[],
  id: string,
  patch: Partial<CharacterDraft> & { blocked?: boolean },
): CharacterProfile[] {
  return characters.map(character => character.id === id
    ? {
      ...character,
      ...patch.name === undefined ? {} : { name: patch.name.trim() },
      ...patch.remark === undefined ? {} : { remark: patch.remark.trim() },
      ...patch.color === undefined ? {} : { color: patch.color },
      ...patch.background === undefined ? {} : { background: patch.background },
      ...patch.persona === undefined ? {} : { persona: patch.persona.trim() },
      ...patch.blocked === undefined ? {} : { blocked: patch.blocked },
    }
    : character)
}
