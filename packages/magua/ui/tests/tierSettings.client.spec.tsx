// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { zh } from '../src/client/locales.ts'
import { createTierPlanStore, tierPlanStorageKey } from '../src/client/models/tier-plan.ts'
import { createDefaultTierPlan } from '../src/client/models/tier-resolver.ts'
import { TierSettingsSection, selectTierSettingsWorkspace, type TierPlanSettings } from '../src/client/settings/sections/TierSettingsSection.tsx'

afterEach(cleanup)

const currentWorkspace = {
  workspaceId: 'current-dsh',
  path: 'C:\\Novel-gate\\tmp\\ws-novel\\deepseek-harness\\default-workspace',
}
const otherWorkspace = { workspaceId: 'other-dsh', path: 'D:\\elsewhere\\project' }

function memoryStorage() {
  const values = new Map<string, string>()
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => { values.set(key, value) },
  }
}

function setup() {
  const storage = memoryStorage()
  const store = createTierPlanStore(storage)
  const settings: TierPlanSettings = {
    readPlan: (workspaceId) => {
      store.ensure(workspaceId)
      return store.source.getSnapshot().entries[workspaceId]
    },
    savePlan: plan => store.save(plan),
  }
  const useWorkspaces = <S,>(selector: (snapshot: { readonly items: readonly typeof currentWorkspace[] }) => S): S =>
    selector({ items: [otherWorkspace, currentWorkspace] })
  return { storage, store, settings, useWorkspaces }
}

describe('tier settings destination', () => {
  it('shows the current workspace plan and saves only that workspace’s default tier', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh', 'review'))
    render(<TierSettingsSection t={key => zh[key]} settings={settings} useWorkspaces={useWorkspaces} />)

    const select = await screen.findByLabelText(zh['settings.tiers.defaultTier'])
    expect((select as HTMLSelectElement).value).toBe('review')
    const mapping = screen.getByRole('list', { name: zh['settings.tiers.mapping'] })
    const rows = within(mapping).getAllByRole('listitem')
    expect(rows[0]?.textContent).toContain(zh['tier.label.quick'])
    expect((within(rows[0] as HTMLElement).getByLabelText(zh['settings.tiers.model']) as HTMLInputElement).value)
      .toBe('deepseek-flash')
    expect((within(rows[0] as HTMLElement).getByLabelText(zh['settings.tiers.effort']) as HTMLInputElement).value)
      .toBe('off')
    expect((within(rows[3] as HTMLElement).getByLabelText(zh['settings.tiers.effort']) as HTMLInputElement).value)
      .toBe('max')
    expect((screen.getByRole('button', { name: zh['settings.tiers.save'] }) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(select, { target: { value: 'deep' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.defaultTier).toBe('deep')
    expect(store.source.getSnapshot().entries['other-dsh']).toBeUndefined()
    expect(screen.getByText(zh['settings.tiers.saved'])).toBeTruthy()
  })

  it('edits one tier target and refuses to save when any tier has no model ID', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh'))
    render(<TierSettingsSection t={key => zh[key]} settings={settings} useWorkspaces={useWorkspaces} />)

    await screen.findByLabelText(zh['settings.tiers.defaultTier'])
    const mapping = screen.getByRole('list', { name: zh['settings.tiers.mapping'] })
    const quick = within(mapping).getAllByRole('listitem')[0] as HTMLElement
    fireEvent.change(within(quick).getByLabelText(zh['settings.tiers.provider']), { target: { value: 'custom' } })
    fireEvent.change(within(quick).getByLabelText(zh['settings.tiers.model']), { target: { value: 'custom-model' } })
    fireEvent.change(within(quick).getByLabelText(zh['settings.tiers.effort']), { target: { value: 'max' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.selections.quick).toEqual({
      provider: 'custom', model: 'custom-model', reasoningEffort: 'max',
    })
    expect(screen.getByText(zh['settings.tiers.saved'])).toBeTruthy()

    const refreshed = within(mapping).getAllByRole('listitem')[0] as HTMLElement
    fireEvent.change(within(refreshed).getByLabelText(zh['settings.tiers.model']), { target: { value: '' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(screen.getByText(zh['settings.tiers.invalid'])).toBeTruthy()
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.selections.quick).toMatchObject({
      model: 'custom-model',
    })
  })

  it('fills recommended values into a draft and persists them only after Save tiers', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh', 'review'))
    render(<TierSettingsSection t={key => zh[key]} settings={settings} useWorkspaces={useWorkspaces} />)

    await screen.findByLabelText(zh['settings.tiers.defaultTier'])
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.restoreRecommended'] }))
    expect(screen.getByText(zh['settings.tiers.restoredDraft'])).toBeTruthy()
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.defaultTier).toBe('review')
    expect((screen.getByLabelText(zh['settings.tiers.defaultTier']) as HTMLSelectElement).value).toBe('balanced')

    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    const saved = store.source.getSnapshot().entries['current-dsh']?.plan
    expect(saved?.defaultTier).toBe('balanced')
    expect(saved?.selections).toEqual(createDefaultTierPlan('current-dsh').selections)
    expect(screen.getByText(zh['settings.tiers.saved'])).toBeTruthy()
  })

  it('shows an honest unavailable state without workspace projection or store operations', () => {
    const { rerender } = render(<TierSettingsSection t={key => zh[key]} />)
    expect(screen.getByText(zh['settings.tiers.unavailable'])).toBeTruthy()
    rerender(<TierSettingsSection t={key => zh[key]} settings={setup().settings} />)
    expect(screen.getByText(zh['settings.tiers.unavailable'])).toBeTruthy()
  })

  it('reports an invalid stored plan rather than pretending it loaded cleanly', async () => {
    const { storage, ...rest } = setup()
    storage.setItem(tierPlanStorageKey('current-dsh'), '{not valid json')
    render(<TierSettingsSection t={key => zh[key]} settings={rest.settings} useWorkspaces={rest.useWorkspaces} />)
    expect((await screen.findByRole('alert')).textContent).toBe(zh['tier.plan.error.read'])
    expect((screen.getByLabelText(zh['settings.tiers.defaultTier']) as HTMLSelectElement).value).toBe('balanced')
  })

  it('selects only the unambiguous managed default-workspace directory', () => {
    expect(selectTierSettingsWorkspace([otherWorkspace, currentWorkspace])?.workspaceId).toBe('current-dsh')
    expect(selectTierSettingsWorkspace([otherWorkspace])).toBeUndefined()
    expect(selectTierSettingsWorkspace([
      { workspaceId: 'a', path: '/roots/deepseek-harness/default-workspace' },
      { workspaceId: 'b', path: '/other/deepseek-harness/default-workspace' },
    ])).toBeUndefined()
  })

  it('offers live catalog candidates and refuses a mapping absent from the loaded catalog', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh'))
    const loadCatalog = vi.fn(async () => ({
      groups: [{
        id: 'deepseek-official',
        name: 'DeepSeek',
        models: [
          { id: 'deepseek-flash', name: 'Flash', reasoning: { efforts: [{ id: 'off' }, { id: 'low' }, { id: 'high' }] } },
          { id: 'deepseek-v4-pro', name: 'Pro', reasoning: { efforts: [{ id: 'high' }, { id: 'max' }] } },
        ],
      }],
      failures: [],
    }))
    render(<TierSettingsSection t={key => zh[key]} settings={{ ...settings, loadCatalog }} useWorkspaces={useWorkspaces} />)
    await waitFor(() => { expect(loadCatalog).toHaveBeenCalledTimes(1) })
    const mapping = screen.getByRole('list', { name: zh['settings.tiers.mapping'] })
    const quick = within(mapping).getAllByRole('listitem')[0] as HTMLElement
    const model = within(quick).getByLabelText(zh['settings.tiers.model']) as HTMLInputElement
    const effort = within(quick).getByLabelText(zh['settings.tiers.effort']) as HTMLInputElement
    await waitFor(() => { expect(model.getAttribute('list')).toBeTruthy() })
    expect([...document.getElementById(model.getAttribute('list') as string)!.querySelectorAll('option')].map(option => option.value))
      .toEqual(['deepseek-flash', 'deepseek-v4-pro'])
    expect([...document.getElementById(effort.getAttribute('list') as string)!.querySelectorAll('option')].map(option => option.value))
      .toEqual(['off', 'low', 'high'])

    fireEvent.change(model, { target: { value: 'missing-model' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(screen.getByText(zh['settings.tiers.catalogMismatch'])).toBeTruthy()
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.selections.quick?.model).toBe('deepseek-flash')

    const corrected = within(screen.getByRole('list', { name: zh['settings.tiers.mapping'] }))
      .getAllByRole('listitem')[0] as HTMLElement
    fireEvent.change(within(corrected).getByLabelText(zh['settings.tiers.model']), { target: { value: 'deepseek-v4-pro' } })
    const afterModel = within(screen.getByRole('list', { name: zh['settings.tiers.mapping'] }))
      .getAllByRole('listitem')[0] as HTMLElement
    expect((within(afterModel).getByLabelText(zh['settings.tiers.model']) as HTMLInputElement).value).toBe('deepseek-v4-pro')
    fireEvent.change(within(afterModel).getByLabelText(zh['settings.tiers.effort']), { target: { value: 'max' } })
    const afterEffort = within(screen.getByRole('list', { name: zh['settings.tiers.mapping'] }))
      .getAllByRole('listitem')[0] as HTMLElement
    expect((within(afterEffort).getByLabelText(zh['settings.tiers.effort']) as HTMLInputElement).value).toBe('max')
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.selections.quick).toEqual({
      model: 'deepseek-v4-pro', reasoningEffort: 'max',
    })
    expect(screen.getByText(zh['settings.tiers.saved'])).toBeTruthy()
  })

  it('shows a catalog outage honestly and still permits an explicit manual save', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh'))
    const loadCatalog = vi.fn(async () => { throw new Error('catalog offline') })
    render(<TierSettingsSection t={key => zh[key]} settings={{ ...settings, loadCatalog }} useWorkspaces={useWorkspaces} />)
    expect((await screen.findByRole('alert')).textContent).toBe(zh['settings.tiers.catalogUnavailable'])
    const quick = within(screen.getByRole('list', { name: zh['settings.tiers.mapping'] })).getAllByRole('listitem')[0] as HTMLElement
    fireEvent.change(within(quick).getByLabelText(zh['settings.tiers.model']), { target: { value: 'manual-only-model' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.save'] }))
    expect(store.source.getSnapshot().entries['current-dsh']?.plan.selections.quick?.model).toBe('manual-only-model')
    expect(screen.getByText(zh['settings.tiers.saved'])).toBeTruthy()
  })

  it('reuses the writing budget controls and opens the connections destination', async () => {
    const { store, settings, useWorkspaces } = setup()
    store.save(createDefaultTierPlan('current-dsh'))
    const onBudgetDraftChange = vi.fn()
    const onSaveBudget = vi.fn()
    const onOpenConnections = vi.fn()
    render(<TierSettingsSection
      t={key => zh[key]}
      settings={settings}
      useWorkspaces={useWorkspaces}
      budgetStatus={{ limit: 2000, used: 50, remaining: 1950 }}
      budgetDraft="2000"
      budgetBusy={false}
      onBudgetDraftChange={onBudgetDraftChange}
      onSaveBudget={onSaveBudget}
      onOpenConnections={onOpenConnections}
    />)
    await screen.findByLabelText(zh['settings.tiers.defaultTier'])
    const text = zh['settings.writingBudgetUsed'].replace('{used}', '50').replace('{limit}', '2000')
    expect(screen.getByText(text)).toBeTruthy()
    const draft = screen.getByLabelText(zh['settings.writingBudgetPlaceholder']) as HTMLInputElement
    expect(draft.value).toBe('2000')
    fireEvent.change(draft, { target: { value: '3000' } })
    expect(onBudgetDraftChange).toHaveBeenCalledWith('3000')
    fireEvent.click(screen.getByRole('button', { name: zh['settings.writingBudgetSave'] }))
    expect(onSaveBudget).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('button', { name: zh['settings.tiers.manageConnections'] }))
    expect(onOpenConnections).toHaveBeenCalledTimes(1)
  })
})
