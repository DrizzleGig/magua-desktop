import { describe, expect, it } from 'vitest'
import {
  CHARACTER_GROUPS_KEY, CHARACTER_MESSAGES_KEY, DEFAULT_CHARACTER_COLOR, GROUP_MESSAGES_KEY,
  loadCharacters, loadGroupMessages, loadGroups, loadMessages, newAuthorMessage,
  newCharacter, newCharacterMessage, newGroup, newGroupAuthorMessage, removeCharacterFromGroups,
  removeCharacterMessages, removeGroupMessages, ROLEPLAY_GROUP_MESSAGES_KEY, ROLEPLAY_GROUPS_KEY,
  ROLEPLAY_MESSAGES_KEY, saveCharacters, saveGroupMessages, saveGroups, saveMessages, sceneOfMessage,
  updateCharacter,
  type CharacterStorage,
} from '../src/client/characters.ts'

function memoryStorage(): CharacterStorage & { value: string | null } {
  return {
    value: null,
    getItem() { return this.value },
    setItem(_key, value) { this.value = value },
  }
}

const draft = {
  name: '林晚',
  remark: '阿晚',
  color: '#8c6b4f',
  background: '#f6f3ec',
  persona: '冷静，短句。',
}

describe('character roster', () => {
  it('creates a character with defaults', () => {
    const character = newCharacter(draft)
    expect(character.name).toBe('林晚')
    expect(character.remark).toBe('阿晚')
    expect(character.blocked).toBe(false)
    expect(character.color).toBe('#8c6b4f')
  })

  it('round-trips a roster through storage', () => {
    const storage = memoryStorage()
    const character = newCharacter(draft)
    saveCharacters(storage, [character])
    expect(loadCharacters(storage)).toEqual([character])
  })

  it('reads malformed storage as empty', () => {
    const storage = memoryStorage()
    storage.value = '{not json'
    expect(loadCharacters(storage)).toEqual([])
    storage.value = '[]'
    expect(loadCharacters(storage)).toEqual([])
  })

  it('updates remark and block state by id', () => {
    const character = newCharacter({ ...draft, color: DEFAULT_CHARACTER_COLOR })
    const updated = updateCharacter([character], character.id, { remark: '晚晚', blocked: true })
    expect(updated[0]?.remark).toBe('晚晚')
    expect(updated[0]?.blocked).toBe(true)
  })

  it('round-trips messages and removes one thread', () => {
    const storage = memoryStorage()
    const character = newCharacter(draft)
    const message = newAuthorMessage(character.id, '你好')
    saveMessages(storage, [message, { ...message, id: 'other', characterId: 'other' }])
    expect(loadMessages(storage)).toHaveLength(2)
    expect(removeCharacterMessages(loadMessages(storage), character.id).map(item => item.id)).toEqual(['other'])
  })

  it('builds character messages with the character role', () => {
    expect(newCharacterMessage('character-1', '  你好  ')).toMatchObject({
      characterId: 'character-1',
      role: 'character',
      text: '你好',
    })
  })

  it('reads only valid non-empty scene ids and round-trips them through storage', () => {
    const storage = memoryStorage()
    const raw = [
      { id: 'legacy', characterId: 'c1', role: 'author', text: '旧消息', createdAt: '2026-12-16T00:00:00.000Z' },
      { id: 'scoped', characterId: 'c1', role: 'character', text: '新场景', createdAt: '2026-12-16T00:00:00.000Z', sceneId: 'scene-a' },
      { id: 'empty', characterId: 'c1', role: 'author', text: '空字符串', createdAt: '2026-12-16T00:00:00.000Z', sceneId: '' },
      { id: 'blank', characterId: 'c1', role: 'author', text: '空白', createdAt: '2026-12-16T00:00:00.000Z', sceneId: '   ' },
      { id: 'number', characterId: 'c1', role: 'author', text: '非字符串', createdAt: '2026-12-16T00:00:00.000Z', sceneId: 42 },
    ]
    storage.value = JSON.stringify(raw)
    const loaded = loadMessages(storage)
    expect(loaded.map(message => [message.id, message.sceneId])).toEqual([
      ['legacy', undefined],
      ['scoped', 'scene-a'],
      ['empty', undefined],
      ['blank', undefined],
      ['number', undefined],
    ])
    expect(sceneOfMessage(loaded[0]!)).toBe('main')
    expect(sceneOfMessage(loaded[1]!)).toBe('scene-a')

    saveMessages(storage, loaded)
    expect(loadMessages(storage)).toEqual(loaded)
    const saved: Array<{ id: string; sceneId?: string }> = JSON.parse(storage.value ?? '[]')
    expect(saved.find(message => message.id === 'scoped')?.sceneId).toBe('scene-a')
    expect(saved.find(message => message.id === 'empty')).not.toHaveProperty('sceneId')
    expect(saved.find(message => message.id === 'blank')).not.toHaveProperty('sceneId')
    expect(saved.find(message => message.id === 'number')).not.toHaveProperty('sceneId')
  })

  it('builds main-scene messages without a scene id and new-scene replies with one', () => {
    const main = newAuthorMessage('c1', '主场景')
    const scopedAuthor = newAuthorMessage('c1', '新场景作者', 'scene-a')
    const scopedReply = newCharacterMessage('c1', '新场景回复', 'scene-a')
    expect(main.sceneId).toBeUndefined()
    expect(scopedAuthor.sceneId).toBe('scene-a')
    expect(scopedReply.sceneId).toBe('scene-a')
    expect(newAuthorMessage('c1', '显式主线', 'main').sceneId).toBeUndefined()
  })

  it('round-trips groups and drops a removed member', () => {
    const storage = memoryStorage()
    const group = newGroup('主角团', ['a', 'b'])
    saveGroups(storage, [group])
    expect(loadGroups(storage)).toEqual([group])
    const remaining = removeCharacterFromGroups(loadGroups(storage), 'a')
    expect(remaining[0]?.memberIds).toEqual(['b'])
  })

  it('round-trips group messages and removes one group thread', () => {
    const storage = memoryStorage()
    const message = newGroupAuthorMessage('group-1', '大家好')
    saveGroupMessages(storage, [message, { ...message, id: 'other', groupId: 'group-2' }])
    expect(loadGroupMessages(storage)).toHaveLength(2)
    expect(removeGroupMessages(loadGroupMessages(storage), 'group-1').map(item => item.id)).toEqual(['other'])
  })
})

function keyedStorage(initial: Record<string, string> = {}): CharacterStorage & { entries: Map<string, string> } {
  const entries = new Map(Object.entries(initial))
  return {
    entries,
    getItem(key: string) { return entries.get(key) ?? null },
    setItem(key: string, value: string) { entries.set(key, value) },
  }
}

describe('role-play data namespace', () => {
  it('writes new chat data under the roleplay namespace', () => {
    const storage = keyedStorage()
    saveMessages(storage, [newAuthorMessage('character-1', '你好')])
    expect(storage.entries.has(ROLEPLAY_MESSAGES_KEY)).toBe(true)
    expect(storage.entries.has(CHARACTER_MESSAGES_KEY)).toBe(false)
  })

  it('reads legacy chat data until the namespace is written', () => {
    const storage = keyedStorage({
      [CHARACTER_MESSAGES_KEY]: JSON.stringify([{ id: 'm1', characterId: 'c1', role: 'author', text: '旧消息', createdAt: '2026-12-10T00:00:00.000Z' }]),
    })
    expect(loadMessages(storage).map(message => message.text)).toEqual(['旧消息'])
  })

  it('prefers the namespace once it exists', () => {
    const storage = keyedStorage({
      [CHARACTER_MESSAGES_KEY]: JSON.stringify([{ id: 'legacy', characterId: 'c1', role: 'author', text: '旧', createdAt: '2026-12-10T00:00:00.000Z' }]),
      [ROLEPLAY_MESSAGES_KEY]: JSON.stringify([{ id: 'new', characterId: 'c1', role: 'author', text: '新', createdAt: '2026-12-10T00:00:00.000Z' }]),
    })
    expect(loadMessages(storage).map(message => message.text)).toEqual(['新'])
  })

  it('migrates groups and group messages on read, then writes the namespace', () => {
    const storage = keyedStorage({
      [CHARACTER_GROUPS_KEY]: JSON.stringify([{ id: 'g1', name: '主角团', memberIds: ['a'], background: '#f6f3ec', createdAt: '2026-12-10T00:00:00.000Z' }]),
      [GROUP_MESSAGES_KEY]: JSON.stringify([{ id: 'gm1', groupId: 'g1', role: 'author', text: '旧群消息', createdAt: '2026-12-10T00:00:00.000Z' }]),
    })
    expect(loadGroups(storage).map(group => group.name)).toEqual(['主角团'])
    expect(loadGroupMessages(storage).map(message => message.text)).toEqual(['旧群消息'])
    saveGroups(storage, loadGroups(storage))
    saveGroupMessages(storage, loadGroupMessages(storage))
    expect(storage.entries.has(ROLEPLAY_GROUPS_KEY)).toBe(true)
    expect(storage.entries.has(ROLEPLAY_GROUP_MESSAGES_KEY)).toBe(true)
  })
})
