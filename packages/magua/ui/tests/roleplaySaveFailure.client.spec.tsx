// @vitest-environment jsdom
/** Role-play stage persistence: failed local saves leave the committed UI untouched and recoveries still update it. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CharacterReplyInput } from '@magua/api-novel/types'
import { RoleplayStage, ROLEPLAY_SCENE_HIDDEN_KEY, type RoleplayStageProps } from '../src/client/RoleplayStage.tsx'
import {
  loadBranchRegistry, loadMessages, loadRelationshipNotes, newAuthorMessage, newCharacter, newCharacterMessage,
  saveCharacters, saveMessages, saveRelationshipNotes,
  ROLEPLAY_BRANCHES_KEY, ROLEPLAY_INPUT_DRAFT_KEY, ROLEPLAY_MESSAGES_KEY, ROLEPLAY_RELATIONSHIP_NOTES_KEY,
  type CharacterMessage, type CharacterProfile,
} from '../src/client/characters.ts'
import { zh } from '../src/client/locales.ts'

function character(id: string, name: string): CharacterProfile {
  return { ...newCharacter({ name, remark: '', color: '#8c6b4f', background: '#f6f3ec', persona: '' }), id }
}

function props(reply: RoleplayStageProps['replyAsCharacter']): RoleplayStageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as RoleplayStageProps['t'],
    replyAsCharacter: reply,
    renameFocus: async () => undefined,
    focusTermUsage: async () => ({ books: 0, chapters: 0 }),
    useSessions: () => undefined,
  } as RoleplayStageProps
}

function authorMessage(characterId: string, id: string, text: string, extra: Partial<CharacterMessage> = {}): CharacterMessage {
  return { ...newAuthorMessage(characterId, text), id, createdAt: '2026-12-16T00:00:00.000Z', ...extra }
}

function characterMessage(characterId: string, id: string, text: string, extra: Partial<CharacterMessage> = {}): CharacterMessage {
  return { ...newCharacterMessage(characterId, text), id, createdAt: '2026-12-16T00:00:00.000Z', ...extra }
}

function seed(characters: CharacterProfile[], messages: CharacterMessage[]): void {
  saveCharacters(localStorage, characters)
  saveMessages(localStorage, messages)
}

function composer(): HTMLTextAreaElement {
  return screen.getByPlaceholderText(zh['roleplay.inputPlaceholder']) as HTMLTextAreaElement
}

function transcript(): string[] {
  return Array.from(document.querySelectorAll('article')).map(article => article.querySelector('p')?.textContent ?? '')
}

function sceneHeadings(): Array<{ scene: string | null; label: string }> {
  return Array.from(document.querySelectorAll('h2[data-scene-id]')).map(heading => ({
    scene: heading.getAttribute('data-scene-id'),
    label: heading.textContent ?? '',
  }))
}

function articleScenes(): Array<{ text: string; scene: string | null }> {
  return Array.from(document.querySelectorAll('article')).map(article => ({
    text: article.querySelector('p')?.textContent ?? '',
    scene: article.getAttribute('data-scene-id'),
  }))
}

function clickCast(name: string): void {
  const button = screen.getAllByRole('button').find(item => item.textContent?.includes(name))
  if (button === undefined) throw new Error(`cast button missing: ${name}`)
  fireEvent.click(button)
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function failMessageWrites(error: string) {
  return vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
    if (key === ROLEPLAY_MESSAGES_KEY) throw new Error(error)
  })
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('role-play stage save failures', () => {
  it('shows the scene backdrop by default and lets the author hide and restore it', () => {
    seed([character('a', '甲')], [])
    render(<RoleplayStage {...props(async () => '回复')} />)

    const backdrop = (): string | null => document.querySelector('[data-scene-background]')?.getAttribute('data-scene-background') ?? null
    expect(backdrop()).toBe('visible')
    const hide = screen.getByRole('button', { name: zh['roleplay.hideScene'] })
    expect(hide.getAttribute('aria-pressed')).toBe('false')
    expect(localStorage.getItem(ROLEPLAY_SCENE_HIDDEN_KEY)).toBeNull()
    fireEvent.click(hide)
    expect(backdrop()).toBe('hidden')
    expect(localStorage.getItem(ROLEPLAY_SCENE_HIDDEN_KEY)).toBe('1')
    const show = screen.getByRole('button', { name: zh['roleplay.showScene'] })
    expect(show.getAttribute('aria-pressed')).toBe('true')
    fireEvent.click(show)
    expect(backdrop()).toBe('visible')
    expect(localStorage.getItem(ROLEPLAY_SCENE_HIDDEN_KEY)).toBe('0')
    expect(screen.getByRole('button', { name: zh['roleplay.hideScene'] }).getAttribute('aria-pressed')).toBe('false')

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.hideScene'] }))
    cleanup()
    render(<RoleplayStage {...props(async () => '回复')} />)
    expect(backdrop()).toBe('hidden')
    expect(screen.getByRole('button', { name: zh['roleplay.showScene'] }).getAttribute('aria-pressed')).toBe('true')
  })

  it('toggles immersive mode without clearing the unsent draft or hiding the scene state', () => {
    seed([character('a', '甲')], [])
    render(<RoleplayStage {...props(async () => '回复')} />)
    fireEvent.change(composer(), { target: { value: '沉浸中的草稿' } })
    const layout = (): string | null => document.querySelector('[data-roleplay-layout]')?.getAttribute('data-immersive') ?? null
    expect(layout()).toBe('false')
    const enter = screen.getByRole('button', { name: zh['roleplay.enterImmersive'] })
    expect(enter.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(enter)
    expect(layout()).toBe('true')
    expect(screen.getByRole('button', { name: zh['roleplay.exitImmersive'] }).getAttribute('aria-pressed')).toBe('true')
    expect(composer().value).toBe('沉浸中的草稿')
    expect(screen.getByText(zh['roleplay.cast']).closest('aside')).not.toBeNull()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(layout()).toBe('false')
    expect(composer().value).toBe('沉浸中的草稿')
    expect(screen.getByRole('button', { name: zh['roleplay.enterImmersive'] }).getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.enterImmersive'] }))
    expect(layout()).toBe('true')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.exitImmersive'] }))
    expect(layout()).toBe('false')
    expect(composer().value).toBe('沉浸中的草稿')
    expect(screen.getByRole('button', { name: zh['roleplay.enterImmersive'] }).getAttribute('aria-pressed')).toBe('false')
  })

  it('keeps the composer and skips the reply when the author message cannot be saved', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a-old', '旧消息'),
      characterMessage('a', 'c-old', '旧回复'),
    ])
    const replyAsCharacter = vi.fn(async () => '新回复')
    const setItem = failMessageWrites('存储已满')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    fireEvent.change(composer(), { target: { value: '新消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))

    expect(await screen.findByText(`${zh['roleplay.saveFailed']}存储已满`)).toBeTruthy()
    expect(composer().value).toBe('新消息')
    expect(transcript()).toEqual(['旧消息', '旧回复'])
    expect(replyAsCharacter).not.toHaveBeenCalled()
    expect(screen.queryByText(zh['roleplay.sending'])).toBeNull()
    expect((screen.getByRole('button', { name: zh['roleplay.send'] }) as HTMLButtonElement).disabled).toBe(false)
    expect(loadMessages(localStorage).map(message => message.text)).toEqual(['旧消息', '旧回复'])
    setItem.mockRestore()
  })

  it('keeps the edit draft and message on save failure, then commits after a retry', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '旧台词'),
    ])
    render(<RoleplayStage {...props(async () => '回复')} />)

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.edit'] }))
    const editor = screen.getByLabelText(zh['roleplay.edit']) as HTMLTextAreaElement
    fireEvent.change(editor, { target: { value: '新台词' } })
    const setItem = failMessageWrites('写入被拒')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.save'] }))

    expect(await screen.findByText(`${zh['roleplay.saveFailed']}写入被拒`)).toBeTruthy()
    expect((screen.getByLabelText(zh['roleplay.edit']) as HTMLTextAreaElement).value).toBe('新台词')
    expect(loadMessages(localStorage).find(message => message.id === 'c1')?.text).toBe('旧台词')

    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.save'] }))
    await waitFor(() => { expect(screen.queryByLabelText(zh['roleplay.edit'])).toBeNull() })
    expect(transcript()).toEqual(['开场', '新台词'])
    expect(screen.queryByText(/保存失败/)).toBeNull()
    const saved = loadMessages(localStorage).find(message => message.id === 'c1')
    expect(saved?.text).toBe('新台词')
    expect(saved?.history).toEqual(['旧台词'])
  })

  it('does not show a pin state that failed to save', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '记住这句'),
    ])
    render(<RoleplayStage {...props(async () => '回复')} />)

    const setItem = failMessageWrites('磁盘不可写')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.pin'] }))
    expect(await screen.findByText(`${zh['roleplay.saveFailed']}磁盘不可写`)).toBeTruthy()
    expect(screen.queryByRole('button', { name: zh['roleplay.unpin'] })).toBeNull()
    expect(screen.getByRole('button', { name: zh['roleplay.pin'] })).toBeTruthy()
    expect(loadMessages(localStorage).find(message => message.id === 'c1')?.pinned).not.toBe(true)

    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.pin'] }))
    await waitFor(() => { expect(screen.getAllByRole('button', { name: zh['roleplay.unpin'] }).length).toBeGreaterThan(0) })
    expect(loadMessages(localStorage).find(message => message.id === 'c1')?.pinned).toBe(true)
    expect(screen.queryByText(/保存失败/)).toBeNull()
  })

  it('does not switch branches when the copied branch fails to save', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '回应'),
    ])
    render(<RoleplayStage {...props(async () => '回复')} />)
    const select = screen.getByRole('combobox') as HTMLSelectElement

    const setItem = failMessageWrites('空间不足')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))
    expect(await screen.findByText(`${zh['roleplay.saveFailed']}空间不足`)).toBeTruthy()
    expect(select.value).toBe('main')
    expect(select.options).toHaveLength(1)
    expect(loadMessages(localStorage)).toHaveLength(2)

    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))
    await waitFor(() => { expect(select.value).not.toBe('main') })
    expect(select.value).toMatch(/^branch-/)
    expect(select.options).toHaveLength(2)
    expect(loadMessages(localStorage)).toHaveLength(4)
    expect(screen.queryByText(/保存失败/)).toBeNull()
  })

  it('keeps the original reply when regenerated text fails to save', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '旧回复'),
    ])
    const replyAsCharacter = vi.fn()
      .mockResolvedValueOnce('新回复')
      .mockResolvedValueOnce('再生成的回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    const setItem = failMessageWrites('写入失败')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.regenerate'] }))
    expect(await screen.findByText(`${zh['roleplay.saveFailed']}写入失败`)).toBeTruthy()
    expect(transcript()).toEqual(['开场', '旧回复'])
    expect(loadMessages(localStorage).find(message => message.id === 'c1')?.text).toBe('旧回复')
    expect(replyAsCharacter).toHaveBeenCalledTimes(1)

    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.regenerate'] }))
    await waitFor(() => { expect(transcript()).toEqual(['开场', '再生成的回复']) })
    expect(loadMessages(localStorage).find(message => message.id === 'c1')?.text).toBe('再生成的回复')
    expect(screen.queryByText(/保存失败/)).toBeNull()
  })

  it('keeps the saved author message but shows no fake reply when the reply cannot be saved', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    const replyAsCharacter = vi.fn(async () => '无法保存的回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    fireEvent.change(composer(), { target: { value: '你好' } })
    const originalSetItem = Storage.prototype.setItem
    let writes = 0
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage, key: string, value: string) {
      if (key === ROLEPLAY_MESSAGES_KEY) {
        writes += 1
        if (writes === 2) throw new Error('配额已满')
      }
      return originalSetItem.call(this, key, value)
    })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))

    expect(await screen.findByText(`${zh['roleplay.saveFailed']}配额已满`)).toBeTruthy()
    expect(transcript()).toEqual(['你好'])
    expect(Array.from(document.querySelectorAll('article')).some(article => article.textContent?.includes('无法保存的回复'))).toBe(false)
    expect(composer().value).toBe('无法保存的回复')
    expect(loadMessages(localStorage).map(message => message.text)).toEqual(['你好'])
    expect(replyAsCharacter).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(zh['roleplay.sending'])).toBeNull()
    setItem.mockRestore()
  })

  it('keeps a late reply in its original character thread after the author switches away', async () => {
    const first = character('a', '甲')
    const second = character('b', '乙')
    seed([first, second], [
      authorMessage('a', 'a-old', '甲旧消息'),
      characterMessage('a', 'c-old', '甲旧回复'),
    ])
    const pending = deferred<string>()
    render(<RoleplayStage {...props(() => pending.promise)} />)

    fireEvent.change(composer(), { target: { value: '甲新消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['甲旧消息', '甲旧回复', '甲新消息']) })
    clickCast('乙')
    await waitFor(() => { expect(transcript()).toEqual([]) })

    pending.resolve('甲迟到回复')
    await waitFor(() => {
      const saved = loadMessages(localStorage).find(message => message.text === '甲迟到回复')
      expect(saved?.characterId).toBe('a')
    })
    expect(transcript()).toEqual([])
    expect(screen.queryByText('甲迟到回复')).toBeNull()

    clickCast('甲')
    await waitFor(() => { expect(transcript()).toEqual(['甲旧消息', '甲旧回复', '甲新消息', '甲迟到回复']) })
  })

  it('keeps a late reply on the branch that sent it', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a-main', '主线开场'),
      authorMessage('a', 'a-branch', '支线开场', { branchId: 'branch-b' }),
    ])
    const pending = deferred<string>()
    render(<RoleplayStage {...props(() => pending.promise)} />)
    const select = screen.getByRole('combobox') as HTMLSelectElement

    fireEvent.change(composer(), { target: { value: '主线的请求' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '主线的请求']) })
    fireEvent.change(select, { target: { value: 'branch-b' } })
    await waitFor(() => { expect(transcript()).toEqual(['支线开场']) })

    pending.resolve('主线的迟到回复')
    await waitFor(() => {
      const saved = loadMessages(localStorage).find(message => message.text === '主线的迟到回复')
      expect(saved?.characterId).toBe('a')
      expect(saved?.branchId).toBeUndefined()
    })
    expect(transcript()).toEqual(['支线开场'])
    expect(screen.queryByText('主线的迟到回复')).toBeNull()

    fireEvent.change(select, { target: { value: 'main' } })
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '主线的请求', '主线的迟到回复']) })
  })

  it('continues in memory when localStorage is unavailable', async () => {
    const hero = character('a', '甲')
    seed([hero], [authorMessage('a', 'a1', '旧消息')])
    const replyAsCharacter = vi.fn(async () => '内存回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    vi.stubGlobal('localStorage', undefined)
    fireEvent.change(composer(), { target: { value: '内存消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['旧消息', '内存消息', '内存回复']) })
    expect(screen.queryByText(/保存失败/)).toBeNull()

    vi.unstubAllGlobals()
    expect(loadMessages(localStorage).map(message => message.text)).toEqual(['旧消息'])
  })

  it('keeps an unrelated reply error visible after a later message save succeeds', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '旧回复'),
    ])
    const replyAsCharacter = vi.fn(async () => { throw new Error('离线') })
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    fireEvent.change(composer(), { target: { value: '你好' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    expect(await screen.findByText(`${zh['roleplay.replyFailed']}离线`)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.pin'] }))
    await waitFor(() => { expect(screen.getAllByRole('button', { name: zh['roleplay.unpin'] }).length).toBeGreaterThan(0) })
    expect(screen.getByText(`${zh['roleplay.replyFailed']}离线`)).toBeTruthy()
  })

  it('lists a newly created empty branch after it is saved', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    render(<RoleplayStage {...props(async () => '回复')} />)
    const select = screen.getByRole('combobox') as HTMLSelectElement

    expect(select.options).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))

    await waitFor(() => { expect(select.value).toMatch(/^branch-/) })
    expect(select.options).toHaveLength(2)
    expect(Array.from(select.options).some(option => option.value === select.value)).toBe(true)
  })

  it('keeps a registered empty branch after remount and character switching', async () => {
    const hero = character('a', '甲')
    const other = character('b', '乙')
    seed([hero, other], [])
    const first = render(<RoleplayStage {...props(async () => '回复')} />)
    const select = screen.getByRole('combobox') as HTMLSelectElement

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))
    await waitFor(() => { expect(select.options).toHaveLength(2) })
    const branch = select.value
    expect(loadBranchRegistry(localStorage).a).toEqual([branch])

    first.unmount()
    render(<RoleplayStage {...props(async () => '回复')} />)
    await waitFor(() => {
      expect(Array.from((screen.getByRole('combobox') as HTMLSelectElement).options).map(item => item.value))
        .toEqual(['main', branch])
    })

    clickCast('乙')
    await waitFor(() => { expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('main') })
    clickCast('甲')
    await waitFor(() => {
      expect(Array.from((screen.getByRole('combobox') as HTMLSelectElement).options).map(item => item.value))
        .toEqual(['main', branch])
    })
  })

  it('does not switch to an empty branch when its registry write fails', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    const replyAsCharacter = vi.fn(async (_input: CharacterReplyInput) => '回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)
    const select = screen.getByRole('combobox') as HTMLSelectElement
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
      if (key === ROLEPLAY_BRANCHES_KEY) throw new Error('登记失败')
    })

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))

    expect(await screen.findByText(`${zh['roleplay.saveFailed']}登记失败`)).toBeTruthy()
    expect(select.value).toBe('main')
    expect(select.options).toHaveLength(1)
    expect(loadBranchRegistry(localStorage)).toEqual({})
    setItem.mockRestore()
  })

  it('separates confirmed memory from unconfirmed suggestions and moves a suggestion on confirmation', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a1', '开场'),
      characterMessage('a', 'c1', '这是一句建议记忆里的长台词'),
    ])
    render(<RoleplayStage {...props(async () => '回复')} />)

    expect(screen.getByText(zh['roleplay.confirmedMemory'])).toBeTruthy()
    expect(screen.getByText(zh['roleplay.suggestedMemory'])).toBeTruthy()
    expect(screen.queryAllByRole('button', { name: zh['roleplay.unpin'] })).toHaveLength(0)
    const remember = screen.getByRole('button', {
      name: `${zh['roleplay.pin']}：这是一句建议记忆里的长台词`,
    })
    fireEvent.click(remember)

    await waitFor(() => {
      expect(loadMessages(localStorage).find(message => message.id === 'c1')?.pinned).toBe(true)
    })
    expect(screen.queryByText(zh['roleplay.suggestedMemory'])).toBeNull()
    expect(screen.getAllByRole('button', { name: zh['roleplay.unpin'] }).length).toBeGreaterThan(0)
    fireEvent.click(screen.getAllByRole('button', { name: zh['roleplay.unpin'] })[0]!)

    await waitFor(() => {
      expect(loadMessages(localStorage).find(message => message.id === 'c1')?.pinned).not.toBe(true)
    })
    expect(screen.getByText(zh['roleplay.suggestedMemory'])).toBeTruthy()
  })

  it('persists a relationship note per character and branch across reload', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    const first = render(<RoleplayStage {...props(async () => '回复')} />)
    const area = await screen.findByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement
    fireEvent.change(area, { target: { value: '  她信任我  ' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.relationshipMemorySave'] }))
    await waitFor(() => {
      expect(loadRelationshipNotes(localStorage).a?.main?.text).toBe('她信任我')
    })

    const select = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))
    await waitFor(() => { expect(select.value).toMatch(/^branch-/) })
    const branch = select.value
    await waitFor(() => {
      expect((screen.getByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement).value).toBe('')
    })
    fireEvent.change(screen.getByLabelText(zh['roleplay.relationshipMemory']), { target: { value: '这条分支只认她' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.relationshipMemorySave'] }))
    await waitFor(() => {
      expect(loadRelationshipNotes(localStorage).a?.[branch]?.text).toBe('这条分支只认她')
    })

    fireEvent.change(select, { target: { value: 'main' } })
    await waitFor(() => {
      expect((screen.getByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement).value).toBe('她信任我')
    })
    first.unmount()
    render(<RoleplayStage {...props(async () => '回复')} />)
    await waitFor(() => {
      expect((screen.getByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement).value).toBe('她信任我')
    })
  })

  it('keeps the saved relationship note when writing a new one fails, then commits on retry', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    saveRelationshipNotes(localStorage, {
      a: { main: { text: '旧关系', updatedAt: '2026-01-01T00:00:00.000Z' } },
    })
    render(<RoleplayStage {...props(async () => '回复')} />)
    const area = await screen.findByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement
    expect(area.value).toBe('旧关系')
    fireEvent.change(area, { target: { value: '新关系' } })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
      if (key === ROLEPLAY_RELATIONSHIP_NOTES_KEY) throw new Error('写入被拒')
    })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.relationshipMemorySave'] }))
    expect(await screen.findByText(`${zh['roleplay.saveFailed']}写入被拒`)).toBeTruthy()
    expect((screen.getByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement).value).toBe('新关系')
    expect(loadRelationshipNotes(localStorage).a?.main?.text).toBe('旧关系')

    setItem.mockRestore()
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.relationshipMemorySave'] }))
    await waitFor(() => {
      expect(loadRelationshipNotes(localStorage).a?.main?.text).toBe('新关系')
    })
  })

  it('passes the current character and branch relationship memory into the reply request', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    saveRelationshipNotes(localStorage, {
      a: { main: { text: '她信任我', updatedAt: '2026-01-01T00:00:00.000Z' } },
    })
    const replyAsCharacter = vi.fn(async (_input: CharacterReplyInput) => '回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)
    await screen.findByLabelText(zh['roleplay.relationshipMemory'])
    fireEvent.change(composer(), { target: { value: '你好' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))

    await waitFor(() => {
      expect(replyAsCharacter.mock.calls[0]?.[0]).toMatchObject({ relationshipMemory: '她信任我' })
    })
  })

  it('labels legacy messages without a scene id as the main scene', () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a-old', '旧消息'),
      characterMessage('a', 'c-old', '旧回复'),
    ])
    render(<RoleplayStage {...props(async () => '回复')} />)

    expect(sceneHeadings()).toEqual([{ scene: 'main', label: zh['roleplay.mainScene'] }])
    expect(articleScenes()).toEqual([
      { text: '旧消息', scene: 'main' },
      { text: '旧回复', scene: 'main' },
    ])
  })

  it('persists a new scene for the author and reply and restores the grouped transcript after remount', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a-main', '主线开场'),
      characterMessage('a', 'c-main', '主线记忆', { pinned: true }),
    ])
    saveRelationshipNotes(localStorage, {
      a: { main: { text: '她信任我', updatedAt: '2026-01-01T00:00:00.000Z' } },
    })
    const replyAsCharacter = vi.fn(async (_input: CharacterReplyInput) => '新场景回复')
    const first = render(<RoleplayStage {...props(replyAsCharacter)} />)

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    fireEvent.change(composer(), { target: { value: '新场景开场' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    const expectedTranscript = ['主线开场', '主线记忆', '新场景开场', '新场景回复']
    await waitFor(() => { expect(transcript()).toEqual(expectedTranscript) })

    const stored = loadMessages(localStorage)
    const savedAuthor = stored.find(message => message.text === '新场景开场')
    const savedReply = stored.find(message => message.text === '新场景回复')
    const newSceneId = savedAuthor?.sceneId
    expect(newSceneId).toMatch(/^scene-/)
    if (newSceneId === undefined) throw new Error('new scene id missing')
    expect(savedReply?.sceneId).toBe(newSceneId)
    expect(stored).toHaveLength(4)
    expect(stored.find(message => message.id === 'a-main')?.sceneId).toBeUndefined()
    expect(stored.find(message => message.id === 'c-main')).toMatchObject({ text: '主线记忆', pinned: true })
    expect(savedAuthor).toMatchObject({ characterId: 'a', role: 'author' })
    expect(savedAuthor?.branchId).toBeUndefined()
    expect(savedReply).toMatchObject({ characterId: 'a', role: 'character' })
    expect(savedReply?.branchId).toBeUndefined()
    const request = replyAsCharacter.mock.calls[0]?.[0]
    expect(request?.history).toEqual([
      { role: 'author', text: '主线开场' },
      { role: 'character', text: '主线记忆' },
    ])
    expect(request?.message).toBe('新场景开场')
    expect(request?.relationshipMemory).toBe('她信任我')
    const expectedHeadings = [
      { scene: 'main', label: zh['roleplay.mainScene'] },
      { scene: newSceneId, label: `${zh['roleplay.scene']} ${newSceneId}` },
    ]
    const expectedArticles = [
      { text: '主线开场', scene: 'main' },
      { text: '主线记忆', scene: 'main' },
      { text: '新场景开场', scene: newSceneId },
      { text: '新场景回复', scene: newSceneId },
    ]
    expect(sceneHeadings()).toEqual(expectedHeadings)
    expect(articleScenes()).toEqual(expectedArticles)

    first.unmount()
    render(<RoleplayStage {...props(async () => '回复')} />)
    expect(sceneHeadings()).toEqual(expectedHeadings)
    expect(articleScenes()).toEqual(expectedArticles)
    expect((screen.getByRole('combobox') as HTMLSelectElement).value).toBe('main')
    expect((screen.getByLabelText(zh['roleplay.relationshipMemory']) as HTMLTextAreaElement).value).toBe('她信任我')
    expect(screen.getAllByRole('button', { name: zh['roleplay.unpin'] })).toHaveLength(2)
  })

  it('keeps a late reply in its originating scene after the author selects another new scene', async () => {
    const hero = character('a', '甲')
    seed([hero], [authorMessage('a', 'a-old', '主线开场')])
    const pending = deferred<string>()
    const replyAsCharacter = vi.fn()
      .mockReturnValueOnce(pending.promise)
      .mockResolvedValueOnce('场景二回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    fireEvent.change(composer(), { target: { value: '场景一消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '场景一消息']) })
    const originSceneId = loadMessages(localStorage).find(message => message.text === '场景一消息')?.sceneId
    expect(originSceneId).toMatch(/^scene-/)
    if (originSceneId === undefined) throw new Error('origin scene id missing')

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    pending.resolve('场景一迟到回复')
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '场景一消息', '场景一迟到回复']) })
    const stored = loadMessages(localStorage)
    const lateReply = stored.find(message => message.text === '场景一迟到回复')
    expect(lateReply?.sceneId).toBe(originSceneId)
    expect(lateReply?.branchId).toBeUndefined()
    expect(sceneHeadings().map(heading => heading.scene)).toEqual(['main', originSceneId])

    await waitFor(() => { expect(composer().disabled).toBe(false) })
    fireEvent.change(composer(), { target: { value: '场景二消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '场景一消息', '场景一迟到回复', '场景二消息', '场景二回复']) })
    const finalStored = loadMessages(localStorage)
    const secondAuthor = finalStored.find(message => message.text === '场景二消息')
    const secondReply = finalStored.find(message => message.text === '场景二回复')
    expect(secondAuthor?.sceneId).toMatch(/^scene-/)
    expect(secondAuthor?.sceneId).not.toBe(originSceneId)
    expect(secondReply?.sceneId).toBe(secondAuthor?.sceneId)
    expect(finalStored.find(message => message.text === '场景一迟到回复')?.sceneId).toBe(originSceneId)
    expect(sceneHeadings().map(heading => heading.scene)).toEqual(['main', originSceneId, secondAuthor?.sceneId])
  })

  it('saves the same new scene id on the author and reply inside a non-main branch', async () => {
    const hero = character('a', '甲')
    seed([hero], [authorMessage('a', 'a-branch', '支线开场', { branchId: 'branch-b' })])
    const replyAsCharacter = vi.fn(async () => '支线新场景回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)
    const branchSelect = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.change(branchSelect, { target: { value: 'branch-b' } })
    await waitFor(() => { expect(transcript()).toEqual(['支线开场']) })

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    fireEvent.change(composer(), { target: { value: '支线新场景消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['支线开场', '支线新场景消息', '支线新场景回复']) })
    const stored = loadMessages(localStorage)
    const savedAuthor = stored.find(message => message.text === '支线新场景消息')
    const savedReply = stored.find(message => message.text === '支线新场景回复')
    const newSceneId = savedAuthor?.sceneId
    expect(savedAuthor?.branchId).toBe('branch-b')
    expect(savedReply?.branchId).toBe('branch-b')
    expect(newSceneId).toMatch(/^scene-/)
    if (newSceneId === undefined) throw new Error('branch scene id missing')
    expect(savedReply?.sceneId).toBe(newSceneId)
    expect(stored.find(message => message.id === 'a-branch')?.sceneId).toBeUndefined()
    expect(sceneHeadings()).toEqual([
      { scene: 'main', label: zh['roleplay.mainScene'] },
      { scene: newSceneId, label: `${zh['roleplay.scene']} ${newSceneId}` },
    ])
  })

  it('resets the active scene to main when switching branches and characters', async () => {
    const first = character('a', '甲')
    const second = character('b', '乙')
    seed([first, second], [
      authorMessage('a', 'a-main', '甲主线开场'),
      authorMessage('a', 'a-branch', '甲支线开场', { branchId: 'branch-b' }),
      authorMessage('b', 'b-main', '乙主线开场'),
    ])
    const replyAsCharacter = vi.fn()
      .mockResolvedValueOnce('支线新回复')
      .mockResolvedValueOnce('乙的新回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)
    const branchSelect = screen.getByRole('combobox') as HTMLSelectElement

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    fireEvent.change(branchSelect, { target: { value: 'branch-b' } })
    await waitFor(() => { expect(transcript()).toEqual(['甲支线开场']) })
    fireEvent.change(composer(), { target: { value: '切分支后的消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['甲支线开场', '切分支后的消息', '支线新回复']) })
    const afterBranch = loadMessages(localStorage)
    const branchAuthor = afterBranch.find(message => message.text === '切分支后的消息')
    const branchReply = afterBranch.find(message => message.text === '支线新回复')
    expect(branchAuthor).toMatchObject({ characterId: 'a', branchId: 'branch-b' })
    expect(branchAuthor?.sceneId).toBeUndefined()
    expect(branchReply).toMatchObject({ characterId: 'a', branchId: 'branch-b' })
    expect(branchReply?.sceneId).toBeUndefined()

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    clickCast('乙')
    await waitFor(() => { expect(transcript()).toEqual(['乙主线开场']) })
    expect(branchSelect.value).toBe('main')
    fireEvent.change(composer(), { target: { value: '切角色后的消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['乙主线开场', '切角色后的消息', '乙的新回复']) })
    const afterCharacter = loadMessages(localStorage)
    const characterAuthor = afterCharacter.find(message => message.text === '切角色后的消息')
    const characterReply = afterCharacter.find(message => message.text === '乙的新回复')
    expect(characterAuthor).toMatchObject({ characterId: 'b' })
    expect(characterAuthor?.branchId).toBeUndefined()
    expect(characterAuthor?.sceneId).toBeUndefined()
    expect(characterReply).toMatchObject({ characterId: 'b' })
    expect(characterReply?.branchId).toBeUndefined()
    expect(characterReply?.sceneId).toBeUndefined()
    expect(afterCharacter.find(message => message.text === '切分支后的消息')?.sceneId).toBeUndefined()
  })

  it('copies existing scene ids into a new branch and starts the copied branch on main', async () => {
    const hero = character('a', '甲')
    seed([hero], [
      authorMessage('a', 'a-main', '主线开场'),
      authorMessage('a', 'a-alt', '场景A开场', { sceneId: 'scene-a' }),
      characterMessage('a', 'c-alt', '场景A回复', { sceneId: 'scene-a' }),
    ])
    const replyAsCharacter = vi.fn(async () => '新分支主线回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)

    expect(sceneHeadings()).toEqual([
      { scene: 'main', label: zh['roleplay.mainScene'] },
      { scene: 'scene-a', label: `${zh['roleplay.scene']} scene-a` },
    ])
    const branchSelect = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newBranch'] }))
    await waitFor(() => { expect(branchSelect.value).toMatch(/^branch-/) })
    const copiedBranchId = branchSelect.value
    const stored = loadMessages(localStorage)
    expect(stored.filter(message => message.branchId === copiedBranchId).map(message => ({
      text: message.text,
      sceneId: message.sceneId,
      branchId: message.branchId,
    }))).toEqual([
      { text: '主线开场', sceneId: undefined, branchId: copiedBranchId },
      { text: '场景A开场', sceneId: 'scene-a', branchId: copiedBranchId },
      { text: '场景A回复', sceneId: 'scene-a', branchId: copiedBranchId },
    ])
    expect(stored.filter(message => message.branchId === undefined).map(message => [message.text, message.sceneId])).toEqual([
      ['主线开场', undefined],
      ['场景A开场', 'scene-a'],
      ['场景A回复', 'scene-a'],
    ])
    expect(transcript()).toEqual(['主线开场', '场景A开场', '场景A回复'])
    expect(sceneHeadings().map(heading => heading.scene)).toEqual(['main', 'scene-a'])

    fireEvent.change(composer(), { target: { value: '新分支主线消息' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(transcript()).toEqual(['主线开场', '场景A开场', '场景A回复', '新分支主线消息', '新分支主线回复']) })
    const afterSend = loadMessages(localStorage)
    const newAuthor = afterSend.find(message => message.text === '新分支主线消息')
    const newReply = afterSend.find(message => message.text === '新分支主线回复')
    expect(newAuthor).toMatchObject({ characterId: 'a', branchId: copiedBranchId })
    expect(newAuthor?.sceneId).toBeUndefined()
    expect(newReply).toMatchObject({ characterId: 'a', branchId: copiedBranchId })
    expect(newReply?.sceneId).toBeUndefined()
    expect(sceneHeadings()).toEqual([
      { scene: 'main', label: zh['roleplay.mainScene'] },
      { scene: 'scene-a', label: `${zh['roleplay.scene']} scene-a` },
      { scene: 'main', label: zh['roleplay.mainScene'] },
    ])
  })

  it('keeps the original scene and other reply fields when regenerating', async () => {
    const hero = character('a', '甲')
    const opener = authorMessage('a', 'a1', '支线开场', { branchId: 'branch-a', sceneId: 'scene-a' })
    const originalReply = characterMessage('a', 'c1', '场景A旧回复', {
      branchId: 'branch-a',
      sceneId: 'scene-a',
      pinned: true,
      history: ['更早的回复'],
    })
    seed([hero], [opener, originalReply])
    const replyAsCharacter = vi.fn(async () => '重生成的场景A回复')
    render(<RoleplayStage {...props(replyAsCharacter)} />)
    const branchSelect = screen.getByRole('combobox') as HTMLSelectElement
    fireEvent.change(branchSelect, { target: { value: 'branch-a' } })
    await waitFor(() => { expect(transcript()).toEqual(['支线开场', '场景A旧回复']) })
    expect(sceneHeadings()).toEqual([{ scene: 'scene-a', label: `${zh['roleplay.scene']} scene-a` }])

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.regenerate'] }))
    await waitFor(() => { expect(transcript()).toEqual(['支线开场', '重生成的场景A回复']) })
    const saved = loadMessages(localStorage).find(message => message.id === 'c1')
    expect(saved).toMatchObject({
      id: 'c1',
      characterId: 'a',
      role: 'character',
      text: '重生成的场景A回复',
      branchId: 'branch-a',
      sceneId: 'scene-a',
      pinned: true,
      history: ['场景A旧回复', '更早的回复'],
    })
    expect(saved?.createdAt).toBe(originalReply.createdAt)
    expect(loadMessages(localStorage).find(message => message.id === 'a1')).toEqual(opener)
    expect(sceneHeadings()).toEqual([{ scene: 'scene-a', label: `${zh['roleplay.scene']} scene-a` }])
    expect(replyAsCharacter).toHaveBeenCalledTimes(1)
  })

  it('does not persist an empty scene or filter the transcript when a new scene has no messages', () => {
    const hero = character('a', '甲')
    seed([hero], [authorMessage('a', 'a1', '旧消息')])
    const rawBefore = localStorage.getItem(ROLEPLAY_MESSAGES_KEY)
    const keysBefore = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).sort()
    const view = render(<RoleplayStage {...props(async () => '回复')} />)

    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.newScene'] }))
    expect(localStorage.getItem(ROLEPLAY_MESSAGES_KEY)).toBe(rawBefore)
    expect(Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index)).sort()).toEqual(keysBefore)
    expect(sceneHeadings()).toEqual([{ scene: 'main', label: zh['roleplay.mainScene'] }])
    expect(transcript()).toEqual(['旧消息'])

    view.unmount()
    render(<RoleplayStage {...props(async () => '回复')} />)
    expect(sceneHeadings()).toEqual([{ scene: 'main', label: zh['roleplay.mainScene'] }])
    expect(transcript()).toEqual(['旧消息'])
  })

  it('restores an unsent composer draft after remount and clears it after a successful send', async () => {
    const hero = character('a', '甲')
    seed([hero], [])
    const reply = vi.fn(async () => '角色回复')
    const view = render(<RoleplayStage {...props(reply)} />)
    fireEvent.change(composer(), { target: { value: '写到一半的话' } })
    expect(localStorage.getItem(ROLEPLAY_INPUT_DRAFT_KEY)).toBe('写到一半的话')
    view.unmount()
    render(<RoleplayStage {...props(reply)} />)
    expect(composer().value).toBe('写到一半的话')
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await waitFor(() => { expect(reply).toHaveBeenCalledTimes(1) })
    await waitFor(() => { expect(composer().value).toBe('') })
    expect(localStorage.getItem(ROLEPLAY_INPUT_DRAFT_KEY)).toBe('')
    cleanup()
    render(<RoleplayStage {...props(reply)} />)
    expect(composer().value).toBe('')
  })
})
