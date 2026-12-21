// @vitest-environment jsdom
/** Character chat persistence: failed writes stay visible and late replies cannot resurrect deleted history. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CharactersPage, type CharactersPageProps } from '../src/client/CharactersPage.tsx'
import {
  CHARACTERS_KEY, ROLEPLAY_MESSAGES_KEY, newAuthorMessage, newCharacter, saveCharacters, saveMessages,
  type CharacterProfile,
} from '../src/client/characters.ts'
import { zh } from '../src/client/locales.ts'

function character(id: string, name: string): CharacterProfile {
  return { ...newCharacter({ name, remark: '', color: '#8c6b4f', background: '#f6f3ec', persona: '' }), id }
}

function props(reply: CharactersPageProps['replyAsCharacter']): CharactersPageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as CharactersPageProps['t'],
    replyAsCharacter: reply,
    renameFocus: async () => undefined,
    focusTermUsage: async () => ({ books: 0, chapters: 0 }),
    useSessions: () => undefined,
  } as CharactersPageProps
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('character chat persistence', () => {
  it('does not show a message that failed to persist', async () => {
    const first = character('a', '甲')
    saveCharacters(localStorage, [first])
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
      if (key === ROLEPLAY_MESSAGES_KEY) throw new Error('存储已满')
    })
    render(<CharactersPage {...props(async () => '回复')} />)
    fireEvent.change(screen.getByPlaceholderText(zh['characters.messagePlaceholder']), { target: { value: '你好' } })
    fireEvent.click(screen.getByText(zh['characters.send']))

    expect(await screen.findByText(/存储已满/)).toBeTruthy()
    expect(screen.queryByText('你好')).toBeNull()
    setItem.mockRestore()
  })

  it('renames and removes chapter focus with the character', async () => {
    saveCharacters(localStorage, [character('a', '甲')])
    const renameFocus = vi.fn(async () => undefined)
    render(<CharactersPage {...props(async () => '回复')} renameFocus={renameFocus} />)

    fireEvent.change(screen.getByDisplayValue('甲'), { target: { value: '甲二' } })
    fireEvent.click(screen.getByRole('button', { name: zh['characters.renameSave'] }))
    await waitFor(() => { expect(renameFocus).toHaveBeenCalledWith('甲', '甲二') })
    await waitFor(() => { expect(localStorage.getItem(CHARACTERS_KEY) ?? '').toContain('甲二') })

    fireEvent.click(screen.getByRole('button', { name: zh['characters.delete'] }))
    await waitFor(() => { expect(renameFocus).toHaveBeenCalledWith('甲二', null) })
  })

  it('asks before renaming a character used in chapter focus', async () => {
    saveCharacters(localStorage, [character('a', '甲')])
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    const renameFocus = vi.fn(async () => undefined)
    const focusTermUsage = vi.fn(async () => ({ books: 1, chapters: 2 }))
    render(<CharactersPage
      {...props(async () => '回复')}
      renameFocus={renameFocus}
      focusTermUsage={focusTermUsage}
    />)

    fireEvent.change(screen.getByDisplayValue('甲'), { target: { value: '甲二' } })
    fireEvent.click(screen.getByRole('button', { name: zh['characters.renameSave'] }))

    await waitFor(() => { expect(confirm).toHaveBeenCalledWith('将影响 2 章焦点，继续？') })
    expect(focusTermUsage).toHaveBeenCalledWith('甲')
    expect(renameFocus).not.toHaveBeenCalled()
  })

  it('does not restore history deleted while a reply was pending', async () => {
    const first = character('a', '甲')
    const second = character('b', '乙')
    saveCharacters(localStorage, [first, second])
    saveMessages(localStorage, [
      { ...newAuthorMessage('b', '乙的旧消息'), id: 'old-b' },
    ])
    const reply = deferred<string>()
    render(<CharactersPage {...props(() => reply.promise)} />)

    const firstButton = screen.getAllByRole('button').find(button => button.textContent?.includes('甲'))
    if (firstButton === undefined) throw new Error('first character button missing')
    fireEvent.click(firstButton)
    fireEvent.change(screen.getByPlaceholderText(zh['characters.messagePlaceholder']), { target: { value: '你好' } })
    fireEvent.click(screen.getByText(zh['characters.send']))
    expect(await screen.findByText('你好')).toBeTruthy()

    const secondButton = screen.getAllByRole('button').find(button => button.textContent?.includes('乙'))
    if (secondButton === undefined) throw new Error('second character button missing')
    fireEvent.click(secondButton)
    fireEvent.click(screen.getByText(zh['characters.delete']))
    retry: for (let attempt = 0; attempt < 3; attempt += 1) {
      const saved = localStorage.getItem(CHARACTERS_KEY)
      if (saved !== null && !saved.includes('"乙"')) break retry
    }

    reply.resolve('回复')
    expect(await screen.findByText('回复')).toBeTruthy()
    expect(screen.queryByText('乙的旧消息')).toBeNull()
    const savedCharacters = localStorage.getItem(CHARACTERS_KEY) ?? ''
    expect(savedCharacters).not.toContain('"乙"')
  })

  it('passes the current session model selection to characterReply', async () => {
    saveCharacters(localStorage, [character('a', '甲')])
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const reply = vi.fn(async () => '回复')
    const useSessions = (() => selection) as CharactersPageProps['useSessions']
    render(<CharactersPage {...props(reply)} useSessions={useSessions} />)
    fireEvent.change(screen.getByPlaceholderText(zh['characters.messagePlaceholder']), { target: { value: '你好' } })
    fireEvent.click(screen.getByText(zh['characters.send']))

    await waitFor(() => {
      expect(reply).toHaveBeenCalledWith(expect.objectContaining({ name: '甲', message: '你好' }), selection)
    })
  })
})
