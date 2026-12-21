// @vitest-environment jsdom
/** Group creation must not appear in the UI when local persistence fails. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GroupsPage, type GroupsPageProps } from '../src/client/GroupsPage.tsx'
import { ROLEPLAY_GROUPS_KEY, newCharacter, saveCharacters } from '../src/client/characters.ts'
import { zh } from '../src/client/locales.ts'

function props(input: {
  replyAsCharacter?: GroupsPageProps['replyAsCharacter']
  useSessions?: GroupsPageProps['useSessions']
} = {}): GroupsPageProps {
  return {
    t: ((key: keyof typeof zh, params: Record<string, string | number> = {}): string =>
      Object.entries(params).reduce<string>((text, [name, value]) => text.replaceAll(`{${name}}`, String(value)), zh[key])) as GroupsPageProps['t'],
    replyAsCharacter: input.replyAsCharacter ?? (async () => '回复'),
    useSessions: input.useSessions ?? (() => undefined),
  } as GroupsPageProps
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('group persistence', () => {
  it('keeps a group out of the list when storage rejects the write', async () => {
    saveCharacters(localStorage, [newCharacter({ name: '甲', remark: '', color: '#8c6b4f', background: '#f6f3ec', persona: '' })])
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((key: string) => {
      if (key === ROLEPLAY_GROUPS_KEY) throw new Error('存储已满')
    })
    render(<GroupsPage {...props()} />)

    fireEvent.change(screen.getByPlaceholderText(zh['groups.name']), { target: { value: '雨夜茶馆' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: zh['groups.createAction'] }))

    expect(await screen.findByText(/存储已满/)).toBeTruthy()
    expect(screen.queryByText('雨夜茶馆')).toBeNull()
    setItem.mockRestore()
  })

  it('passes the current session model selection to characterReply', async () => {
    saveCharacters(localStorage, [newCharacter({ name: '甲', remark: '', color: '#8c6b4f', background: '#f6f3ec', persona: '' })])
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const replyAsCharacter = vi.fn(async () => '回复')
    const useSessions = (() => selection) as GroupsPageProps['useSessions']
    render(<GroupsPage {...props({ replyAsCharacter, useSessions })} />)
    fireEvent.change(screen.getByPlaceholderText(zh['groups.name']), { target: { value: '雨夜茶馆' } })
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(screen.getByRole('button', { name: zh['groups.createAction'] }))
    fireEvent.change(await screen.findByPlaceholderText(zh['groups.placeholder']), { target: { value: '你好' } })
    fireEvent.click(screen.getByRole('button', { name: zh['characters.send'] }))

    await waitFor(() => {
      expect(replyAsCharacter).toHaveBeenCalledWith(
        expect.objectContaining({ name: '甲', message: expect.stringContaining('你好') }),
        selection,
      )
    })
  })
})
