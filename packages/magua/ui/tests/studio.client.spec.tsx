// @vitest-environment jsdom
/** Interactions shared by the desktop workbench surfaces. */
import { useState } from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ModelSelection } from '@magua/api-novel/types'
import { zh } from '../src/client/locales.ts'
import { OnboardingLaunch, type OnboardingLaunchProps } from '../src/client/onboarding/OnboardingLaunch.tsx'
import { createSettingsDialogStore } from '../src/client/settings/settings-dialog-store.ts'
import { ModelChoice, type StudioActions } from '../src/client/studio/ModelChoice.tsx'
import { StudioConversation } from '../src/client/studio/StudioConversation.tsx'
import { SampleCheck } from '../src/client/studio/SampleCheck.tsx'
import { checkLines } from '../src/client/studio/sample-rule.ts'
import { PANEL, workbenchPanelForMode } from '../src/client/workspace/mode-registry.ts'

const t = ((key: keyof typeof zh): string => zh[key]) as OnboardingLaunchProps['t']
const selection = { provider: 'first', model: 'model', reasoningEffort: 'six' }

function mockActions(): StudioActions {
  return {
    consult: vi.fn(async () => '她把船票还给了他。'),
    openTiers: vi.fn(),
    tiers: {
      loadCatalog: async () => ({
        groups: ['first', 'second', 'third'].map((id, index) => ({
          id,
          models: [{ id: 'model', reasoning: { efforts: [6, 3, 0][index] === 0 ? []
            : Array.from({ length: index ? 3 : 6 }, (_, i) => ({ id: String(i + 1) })) } }],
        })),
      }),
      readPlan: () => undefined,
      savePlan: () => null,
    },
  }
}

afterEach(cleanup)

describe('Magua desktop hub', () => {
  it('routes four modes and the three global actions separately', () => {
    const onSelect = vi.fn()
    const openSettings = vi.fn()
    const openExtensions = vi.fn()
    const openCommunity = vi.fn()
    render(<OnboardingLaunch t={t} onSelect={onSelect}
      openSettings={openSettings} openCommunity={openCommunity} openExtensions={openExtensions} />)
    for (const id of ['novel', 'fanfic', 'roleplay', 'creative'] as const) {
      fireEvent.click(screen.getByText(t(`onboarding.launch.mode.${id}`)))
      expect(onSelect).toHaveBeenLastCalledWith(id)
    }
    expect(['novel', 'fanfic', 'roleplay', 'creative'].map(id => workbenchPanelForMode(
      id as Parameters<typeof workbenchPanelForMode>[0],
    ))).toEqual([PANEL.home, PANEL.home, PANEL.roleplay, PANEL.creative])
    fireEvent.click(screen.getByText(t('nav.settings')))
    fireEvent.click(screen.getByText(t('studio.community')))
    fireEvent.click(screen.getByText(t('studio.tools')))
    for (const open of [openSettings, openCommunity, openExtensions]) expect(open).toHaveBeenCalledOnce()
  })

  it('does not carry community-only mode into extension management', () => {
    const store = createSettingsDialogStore()
    store.open('extensions', true)
    expect(store.source.getSnapshot().community).toBe(true)
    store.close()
    store.open('extensions')
    expect(store.source.getSnapshot().community).toBeFalsy()
  })
})

describe('workbench choices', () => {
  it('changes native reasoning options with the exact provider despite identical model ids', async () => {
    const actions = mockActions()
    function Harness() {
      const [value, setValue] = useState<ModelSelection>()
      return <ModelChoice t={t} actions={actions} inherited={undefined} value={value}
        useWorkspaces={undefined} onChange={setValue} />
    }
    const { container } = render(<Harness />)
    fireEvent.click(screen.getByText(t('studio.follow')))
    const model = await screen.findByLabelText(t('settings.destination.connections'))
    const choose = (id: string) => fireEvent.change(model, { target: { value: JSON.stringify([id, 'model']) } })
    choose('first')
    const getEffort = () => container.querySelectorAll('select')[1]
    expect(getEffort()?.options).toHaveLength(7)
    fireEvent.change(getEffort()!, { target: { value: '6' } })
    choose('second')
    expect(getEffort()?.options).toHaveLength(4)
    expect(getEffort()?.value).toBe('')
    choose('third')
    expect(getEffort()).toBeUndefined()
  })

  for (const mode of ['novel', 'fanfic'] as const) {
    it('separates discussion from draft and revision in ' + mode, async () => {
      const actions = mockActions()
      const generate = vi.fn()
      render(<StudioConversation t={t} label="归航" text="他攥着票。" actions={actions} busy={false}
        mode={mode} inherited={selection} useWorkspaces={undefined} value={undefined}
        onChange={vi.fn()} generate={generate} />)
      const input = screen.getByRole('textbox')
      const send = () => fireEvent.click(screen.getByRole('button', { name: t('studio.send') }))
      fireEvent.change(input, { target: { value: '她知道吗' } })
      send()
      await screen.findByText('她把船票还给了他。')
      expect(generate).not.toHaveBeenCalled()
      expect(actions.consult).toHaveBeenCalledWith({
        kind: mode, label: '归航', text: '他攥着票。', previous: '', question: '她知道吗', modelSelection: selection,
      })
      for (const stage of ['draft', 'revise'] as const) {
        fireEvent.click(screen.getByText(t(`studio.${stage}`)))
        fireEvent.change(input, { target: { value: '保持沉默' } })
        send()
        expect(generate).toHaveBeenLastCalledWith(stage, '保持沉默', selection)
      }
      expect(actions.consult).toHaveBeenCalledOnce()
    })
  }

  it('sends a deliberate selection and invalidates it after manuscript edits', async () => {
    const actions = mockActions()
    const page = (text: string) => <StudioConversation t={t} label="归航" text={text} actions={actions}
      busy={false} mode="novel" inherited={selection} useWorkspaces={undefined} value={undefined}
      onChange={vi.fn()} excerpt={() => '他攥着票。'} />
    const { rerender } = render(page('他攥着票。其余的句子。'))
    fireEvent.click(screen.getByText(t('studio.selection')))
    fireEvent.click(screen.getByText(t('studio.person')))
    const send = screen.getByRole('button', { name: t('studio.send') })
    fireEvent.click(send)
    await screen.findByText('她把船票还给了他。')
    expect(actions.consult).toHaveBeenCalledWith(expect.objectContaining({
      text: '他攥着票。', previous: '', question: t('studio.personPrompt'),
    }))
    rerender(page('新的一句。'))
    fireEvent.click(screen.getByText(t('studio.plot')))
    fireEvent.click(send)
    expect(actions.consult).toHaveBeenCalledOnce()
    expect(screen.getByText(t('studio.stale'))).toBeTruthy()
  })

  it('requires adoption and refuses a stale file even when its text was undone', async () => {
    const actions = mockActions()
    const applyFile = vi.fn()
    const project = (edition: number) => <StudioConversation t={t} label="SKILL.md" text="旧文件"
      actions={actions} busy={false} mode="creative" inherited={undefined} value={undefined}
      useWorkspaces={undefined} onChange={vi.fn()} edition={edition} applyFile={applyFile} />
    const { rerender } = render(project(1))
    fireEvent.click(screen.getByText(t('studio.change')))
    const propose = () => {
      fireEvent.change(screen.getByRole('textbox'), { target: { value: '补一行' } })
      fireEvent.click(screen.getByRole('button', { name: t('studio.send') }))
    }
    propose()
    const adopt = await screen.findByText(t('studio.adopt'))
    expect(applyFile).not.toHaveBeenCalled()
    rerender(project(3))
    fireEvent.click(adopt)
    expect(applyFile).not.toHaveBeenCalled()
    expect(screen.getByText(t('studio.stale'))).toBeTruthy()
    propose()
    await waitFor(() => expect(screen.queryByText(t('studio.stale'))).toBeNull())
    fireEvent.click(screen.getByText(t('studio.adopt')))
    expect(applyFile).toHaveBeenCalledWith('她把船票还给了他。')
    expect(screen.queryByText(t('studio.adopt'))).toBeNull()
  })
})

describe('local literal rule', () => {
  it('checks literal lines, dialogue and excerpt limits', () => {
    const text = ['“书。”', '书。书。', '「书。」', '她说：“书。”', '.*'].join('\r\n')
    expect(checkLines(text, '书', true)).toEqual({ hits: 2, examples: ['2 · 书。书。', '4 · 她说：“书。”'] })
    expect(checkLines(text, '书', false).hits).toBe(4)
    expect(checkLines(text, '.*', false).hits).toBe(1)
    expect(checkLines('x\n'.repeat(100), 'x', false).examples).toHaveLength(6)
  })

  it('clears a result for a changed project sample', async () => {
    const { rerender } = render(<SampleCheck sample="书。" t={t} />)
    fireEvent.change(screen.getByLabelText(t('studio.term')), { target: { value: '书' } })
    fireEvent.click(screen.getByRole('button', { name: t('studio.test') }))
    expect((await screen.findByRole('status')).textContent).toContain('1 · 书。')
    rerender(<SampleCheck sample="票。" t={t} />)
    expect(screen.queryByRole('status')).toBeNull()
  })
})
