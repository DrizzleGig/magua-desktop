// @vitest-environment jsdom
/** Exercise the production session adapter, including gestures spanning a session switch. */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { MaguaSessionDock, type SessionDockProps } from '../src/client/MaguaChat.tsx'
import { notifyModeChanged, writeOnboardingState } from '../src/client/onboarding/state.ts'
import { zh } from '../src/client/locales.ts'

function composer(accept = true) {
  const actions = {
    captureInsertion: vi.fn(() => ({ start: 7, end: 2, draftRev: 17 })),
    insertText: vi.fn(() => accept),
    setDraft: vi.fn(),
    submit: vi.fn(),
    insertQuote: vi.fn(() => false),
    persistDraft: vi.fn(),
    addAttachments: vi.fn(() => false),
    removeAttachment: vi.fn(),
    pruneAttachments: vi.fn(),
  }
  const face = (phase = 'plain') => {
    const seat: Partial<SessionDockProps> = {
      inputActions: actions,
      useProjection: () => 'long-form',
      t: ((key: keyof typeof zh) => zh[key]) as SessionDockProps['t'],
      useInput: vi.fn(() => phase) as SessionDockProps['useInput'],
      loadContext: async () => ({ book: '夜航', chapter: '灯' }),
      pendingDrafts: async () => 0,
    }
    return <MaguaSessionDock {...seat as SessionDockProps} />
  }
  return { actions, face }
}

afterEach(() => {
  cleanup()
  localStorage.removeItem('magua.onboarding.v1')
})

it.each(['creative', 'roleplay'] as const)('keeps a long-form preset from inserting novel prompts in %s', mode => {
  writeOnboardingState(localStorage, { activeMode: mode, hasApiKey: true, hasCompletedOnboarding: true, version: 1 })
  const { face, actions } = composer()
  render(face())
  expect(screen.queryByRole('button', { name: zh['chat.continue'] })).toBeNull()
  expect(actions.insertText).not.toHaveBeenCalled()
})

it('invalidates a gesture whose mode changed before activation', async () => {
  const { face, actions } = composer()
  render(face())
  const button = await screen.findByRole('button', { name: zh['chat.continue'] })
  fireEvent.pointerDown(button)
  writeOnboardingState(localStorage, { activeMode: 'creative', hasApiKey: true, hasCompletedOnboarding: true, version: 1 })
  fireEvent.click(button)
  expect(actions.insertText).not.toHaveBeenCalled()
  act(() => { notifyModeChanged() })
  expect(screen.queryByRole('button', { name: zh['chat.continue'] })).toBeNull()
})

it.each(['continue', 'simulate', 'foreshadow', 'persona'] as const)('inserts %s after a selection without replacing or sending it', async key => {
  const { face, actions } = composer()
  render(face())
  await screen.findByText('《夜航》 · 灯')
  const button = screen.getByRole('button', { name: zh[`chat.${key}`] })
  fireEvent.keyDown(button, { key: 'Enter' })
  fireEvent.click(button)
  expect(actions.captureInsertion).toHaveBeenCalledTimes(1)
  expect(actions.insertText).toHaveBeenCalledExactlyOnceWith(
    `\n\n${zh[`chat.${key}Prompt`]}\n\n${zh['chat.intentContext']}《夜航》 · 灯`,
    { start: 7, end: 7, draftRev: 17 },
  )
  expect(actions.setDraft).not.toHaveBeenCalled()
  expect(actions.submit).not.toHaveBeenCalled()
})

it('does not redirect a gesture to a new session or overwrite after refusal', async () => {
  const old = composer()
  const next = composer(false)
  const view = render(old.face())
  const button = await screen.findByRole('button', { name: zh['chat.continue'] })
  fireEvent.pointerDown(button)
  await act(async () => { view.rerender(next.face()) })
  fireEvent.click(button)
  expect(old.actions.insertText).not.toHaveBeenCalled()
  expect(next.actions.insertText).not.toHaveBeenCalled()
  fireEvent.click(button)
  expect(next.actions.insertText).toHaveBeenCalledTimes(1)
  expect(screen.getByRole('status').textContent).toBe(zh.intentRejected)
  expect(next.actions.setDraft).not.toHaveBeenCalled()
  expect(next.actions.submit).not.toHaveBeenCalled()
})

it.each(['adjudicating', 'claimed', 'submitting', 'sending'])('protects the %s phase', async phase => {
  const { face, actions } = composer()
  render(face(phase))
  const button = await screen.findByRole('button', { name: zh['chat.continue'] })
  expect(button.hasAttribute('disabled')).toBe(true)
  fireEvent.click(button)
  expect(actions.insertText).not.toHaveBeenCalled()
  expect(actions.setDraft).not.toHaveBeenCalled()
})
