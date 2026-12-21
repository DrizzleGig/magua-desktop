// @vitest-environment jsdom
/** Four-tier control bound to the shared session model directory contract. */
import { useSyncExternalStore } from 'react'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import {
  TIER_PROJECTION_TIMEOUT_MS,
  TierPicker,
  type TierDirectorySource,
  type TierPickerProps,
} from '../src/client/models/TierPicker.tsx'
import {
  createTierPlanStore,
  tierPlanStorageKey,
  type TierPlanStorage,
  type TierPlanStore,
} from '../src/client/models/tier-plan.ts'
import {
  type TierModelSelection,
} from '../src/client/models/tier-resolver.ts'
import { zh } from '../src/client/locales.ts'

class MemoryStorage implements TierPlanStorage {
  readonly values = new Map<string, string>()
  getItem(key: string): string | null {
    return this.values.get(key) ?? null
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value)
  }
}

const QUICK: TierModelSelection = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'off' }
const BALANCED: TierModelSelection = { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'low' }
const DEEP: TierModelSelection = { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'high' }
const REVIEW: TierModelSelection = { provider: 'deepseek-official', model: 'deepseek-v4-pro', reasoningEffort: 'max' }
const CUSTOM: TierModelSelection = { provider: 'external', model: 'other-model', reasoningEffort: 'max' }

const GROUPS: ModelDirectoryState['groups'] = [{
  id: 'deepseek-official',
  name: 'DeepSeek',
  models: [
    {
      id: 'deepseek-flash',
      name: 'DeepSeek Flash',
      reasoning: {
        efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }],
        defaultEffort: 'off',
      },
    },
    {
      id: 'deepseek-v4-pro',
      name: 'DeepSeek V4 Pro',
      reasoning: {
        efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }],
        defaultEffort: 'high',
      },
    },
  ],
}, {
  id: 'external',
  name: 'External',
  models: [{
    id: 'other-model',
    name: 'Other',
    reasoning: { efforts: [{ id: 'max', name: 'Max' }], defaultEffort: 'max' },
  }],
}]

function state(overrides: Partial<ModelDirectoryState> = {}): ModelDirectoryState {
  return {
    current: QUICK,
    routable: true,
    groups: GROUPS,
    failures: [],
    status: 'ready',
    pending: null,
    error: null,
    ...overrides,
  }
}

interface FakeDirectory extends TierDirectorySource {
  set(next: ModelDirectoryState): void
}

function createDirectory(initial: ModelDirectoryState = state()): FakeDirectory {
  let snapshot = initial
  const listeners = new Set<() => void>()
  return {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
    set: (next) => {
      snapshot = next
      for (const listener of [...listeners]) listener()
    },
  }
}

function translate(key: keyof typeof zh, params?: Record<string, unknown>): string {
  let value: string = zh[key]
  if (params !== undefined) {
    for (const [name, replacement] of Object.entries(params)) {
      value = value.replaceAll(`{${name}}`, String(replacement))
    }
  }
  return value
}

const t = translate as TierPickerProps['t']

function autoSelect(directory: FakeDirectory) {
  return vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
    directory.set({ ...directory.getSnapshot(), status: 'selecting', pending: selection, error: null })
    directory.set({
      ...directory.getSnapshot(),
      current: selection,
      routable: true,
      status: 'ready',
      pending: null,
      error: null,
    })
    return Promise.resolve({ ok: true, value: undefined })
  })
}

interface HarnessOptions {
  readonly directory?: FakeDirectory
  readonly planStore?: TierPlanStore
  readonly sessionId?: string
  readonly select?: (selection: TierModelSelection) => Promise<RemoteResult<void>>
  readonly load?: () => void
  readonly access?: boolean
  readonly openTierSettings?: () => void
}

function harness(options: HarnessOptions = {}) {
  const directory = options.directory ?? createDirectory()
  const storage = new MemoryStorage()
  const planStore = options.planStore ?? createTierPlanStore(storage)
  const sessionId = options.sessionId ?? 'session-1'
  const select = options.select ?? autoSelect(directory)
  const load = options.load ?? vi.fn()
  const props = (): TierPickerProps => {
    const workspaceSnapshot = { items: [{ workspaceId: 'ws-1', sessionIds: [sessionId] }] }
    return {
      t,
      sessionId: sessionId as TierPickerProps['sessionId'],
      session: { subagent: null, removed: false, openState: 'open' } as never,
      input: { phase: 'plain' } as never,
      available: true,
      load,
      select,
      ensurePlan: (workspaceId: string) => { planStore.ensure(workspaceId) },
      openTierSettings: options.openTierSettings,
      useDirectory: <S,>(selector: (value: ModelDirectoryState) => S): S =>
        useSyncExternalStore(directory.subscribe, () => selector(directory.getSnapshot())),
      useTierPlan: <S,>(selector: (value: ReturnType<typeof planStore.source.getSnapshot>) => S): S =>
        useSyncExternalStore(planStore.source.subscribe, () => selector(planStore.source.getSnapshot())),
      useWorkspaces: (selector: (value: never) => unknown) => selector(workspaceSnapshot as never),
      useAccess: () => options.access ?? true,
    } as TierPickerProps
  }
  return { props, directory, planStore, storage, select, load, sessionId }
}

function slider(): HTMLElement {
  return screen.getByRole('slider', { name: zh['tier.group'] })
}

function tierButton(label: keyof typeof zh): HTMLElement {
  return screen.getByRole('button', { name: zh[label] })
}

function pointer(target: Element, type: string, clientX: number): void {
  fireEvent(target, new MouseEvent(type, { bubbles: true, cancelable: true, clientX }))
}

function geometry(target: HTMLElement): void {
  vi.spyOn(target, 'getBoundingClientRect').mockReturnValue({
    x: 0, y: 0, top: 0, left: 0, right: 300, bottom: 24, width: 300, height: 24,
    toJSON: () => ({}),
  } as DOMRect)
}

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('TierPicker over the live session directory', () => {
  it('renders four tiers over the live catalog and confirms the projected selection', () => {
    const load = vi.fn()
    const h = harness({ load })
    render(<TierPicker {...h.props()} />)

    expect(screen.getByRole('group', { name: zh['tier.group'] })).toBeTruthy()
    for (const label of ['tier.label.quick', 'tier.label.balanced', 'tier.label.deep', 'tier.label.review'] as const) {
      expect(tierButton(label)).toBeTruthy()
    }
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
    expect(tierButton('tier.label.balanced').getAttribute('aria-pressed')).toBe('false')
    expect(slider().getAttribute('aria-valuenow')).toBe('0')
    expect(slider().getAttribute('aria-valuetext')).toBe('速答 · deepseek-official / deepseek-flash · off')
    expect(slider().getAttribute('aria-valuemin')).toBe('0')
    expect(slider().getAttribute('aria-valuemax')).toBe('3')
    expect(screen.getByText(zh['tier.scopeNote'])).toBeTruthy()
    expect(h.storage.values.has(tierPlanStorageKey('ws-1'))).toBe(true)
    expect(h.storage.values.get(tierPlanStorageKey('ws-1'))).toContain('"version":1')
    expect(load).toHaveBeenCalled()
  })

  it('keeps only a compact trigger in collapsed mode and opens or closes the tier popover', async () => {
    const h = harness()
    const { container } = render(<TierPicker {...h.props()} initiallyCollapsed />)
    expect(screen.queryByRole('slider', { name: zh['tier.group'] })).toBeNull()
    const trigger = screen.getByRole('button', { name: /模型档位/u })
    expect(trigger.getAttribute('aria-expanded')).toBe('false')
    expect(container.querySelector('[data-magua-tier-picker] > button')).toBe(trigger)
    fireEvent.click(trigger)
    expect(trigger.getAttribute('aria-expanded')).toBe('true')
    expect(await screen.findByRole('slider', { name: zh['tier.group'] })).toBeTruthy()

    fireEvent.pointerDown(screen.getByRole('slider', { name: zh['tier.group'] }))
    expect(screen.getByRole('slider', { name: zh['tier.group'] })).toBeTruthy()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('slider', { name: zh['tier.group'] })).toBeNull()
    expect(trigger.getAttribute('aria-expanded')).toBe('false')

    fireEvent.click(trigger)
    expect(screen.getByRole('slider', { name: zh['tier.group'] })).toBeTruthy()
    fireEvent.keyDown(window, { key: 'Escape' })
    expect(screen.queryByRole('slider', { name: zh['tier.group'] })).toBeNull()
  })

  it('clears a non-empty manual search on Escape before closing the compact picker', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} initiallyCollapsed />)
    fireEvent.click(screen.getByRole('button', { name: /模型档位/u }))
    const search = await screen.findByRole('searchbox', { name: zh['tier.searchModel'] }) as HTMLInputElement
    fireEvent.change(search, { target: { value: 'flash' } })
    expect(search.value).toBe('flash')
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(search.value).toBe('')
    expect(screen.getByRole('slider', { name: zh['tier.group'] })).toBeTruthy()
    fireEvent.keyDown(search, { key: 'Escape' })
    expect(screen.queryByRole('slider', { name: zh['tier.group'] })).toBeNull()
  })

  it('clears the manual search when the compact picker closes by outside click or its trigger', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} initiallyCollapsed />)
    const trigger = screen.getByRole('button', { name: /模型档位/u })
    fireEvent.click(trigger)
    const search = await screen.findByRole('searchbox', { name: zh['tier.searchModel'] }) as HTMLInputElement
    fireEvent.change(search, { target: { value: 'flash' } })
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('searchbox', { name: zh['tier.searchModel'] })).toBeNull()
    fireEvent.click(trigger)
    const reopened = await screen.findByRole('searchbox', { name: zh['tier.searchModel'] }) as HTMLInputElement
    expect(reopened.value).toBe('')
    expect((screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement).options).toHaveLength(6)
    fireEvent.change(reopened, { target: { value: 'flash' } })
    fireEvent.click(trigger)
    expect(screen.queryByRole('searchbox', { name: zh['tier.searchModel'] })).toBeNull()
    fireEvent.click(trigger)
    expect((await screen.findByRole('searchbox', { name: zh['tier.searchModel'] }) as HTMLInputElement).value).toBe('')
    expect((screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement).options).toHaveLength(6)
  })

  it('clears a manual model search when a tier is chosen directly', () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    const search = screen.getByRole('searchbox', { name: zh['tier.searchModel'] }) as HTMLInputElement
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    fireEvent.change(search, { target: { value: 'flash' } })
    expect(search.value).toBe('flash')
    expect(manual.options).toHaveLength(3)
    fireEvent.click(tierButton('tier.label.balanced'))
    expect(search.value).toBe('')
    expect(manual.options).toHaveLength(6)
  })

  it('offers a retry that requests the model directory again after a load error', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    expect(h.load).toHaveBeenCalledTimes(1)
    act(() => { h.directory.set({ ...h.directory.getSnapshot(), status: 'error', error: 'offline' }) })
    const retry = await screen.findByRole('button', { name: zh['tier.retryLoad'] })
    fireEvent.click(retry)
    expect(h.load).toHaveBeenCalledTimes(2)
  })

  it('opens below a trigger with no room above and keeps opening above with room', async () => {
    const h = harness()
    const { container } = render(<TierPicker {...h.props()} initiallyCollapsed />)
    const root = container.querySelector('[data-magua-tier-picker]') as HTMLElement
    const trigger = screen.getByRole('button', { name: /模型档位/u })
    const bounds = (top: number): DOMRect => ({
      x: 0, y: top, top, left: 0, right: 200, bottom: top + 30, width: 200, height: 30,
      toJSON: () => ({}),
    })
    const rect = vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(bounds(12))
fireEvent.click(trigger)
expect(root.getAttribute('data-placement')).toBe('below')
expect(screen.getByRole('slider', { name: zh['tier.group'] })).toBeTruthy()
expect((screen.getByRole('slider', { name: zh['tier.group'] }).closest('[id]') as HTMLElement).style.maxHeight)
  .toBe(`min(70vh, 520px, ${window.innerHeight - 58}px)`)
rect.mockReturnValue(bounds(500))
fireEvent(window, new Event('resize'))
expect(root.getAttribute('data-placement')).toBe('above')
expect((screen.getByRole('slider', { name: zh['tier.group'] }).closest('[id]') as HTMLElement).style.maxHeight)
  .toBe('min(70vh, 520px, 484px)')
fireEvent.keyDown(window, { key: 'Escape' })

    rect.mockReturnValue(bounds(500))
fireEvent.click(trigger)
expect(root.getAttribute('data-placement')).toBe('above')
expect(screen.getByRole('slider', { name: zh['tier.group'] })).toBeTruthy()
    expect((screen.getByRole('slider', { name: zh['tier.group'] }).closest('[id]') as HTMLElement).style.maxHeight)
      .toBe('min(70vh, 520px, 484px)')
  })

  it('uses the clipping scrollport when choosing which side of the trigger fits', () => {
    const h = harness()
    render(
      <div data-testid="picker-scrollport" style={{ overflowY: 'auto' }}>
        <TierPicker {...h.props()} initiallyCollapsed />
      </div>,
    )
    const root = document.querySelector('[data-magua-tier-picker]') as HTMLElement
    const trigger = screen.getByRole('button', { name: /模型档位/u })
    const bounds = (top: number, bottom: number): DOMRect => ({
      x: 0, y: top, top, left: 0, right: 900, bottom, width: 900, height: bottom - top,
      toJSON: () => ({}),
    })
    vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(bounds(300, 330))
    vi.spyOn(screen.getByTestId('picker-scrollport'), 'getBoundingClientRect')
      .mockReturnValue(bounds(80, window.innerHeight))

    fireEvent.click(trigger)

    expect(root.getAttribute('data-placement')).toBe('below')
    expect((screen.getByRole('slider', { name: zh['tier.group'] }).closest('[id]') as HTMLElement).style.maxHeight)
      .toBe(`min(70vh, 520px, ${window.innerHeight - 346}px)`)
  })

  it('repositions when the document resize observer reports a viewport change', () => {
    const callbacks: Array<() => void> = []
    class StubResizeObserver implements ResizeObserver {
      constructor(callback: ResizeObserverCallback) {
        callbacks.push(() => { callback([], this) })
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }
    vi.stubGlobal('ResizeObserver', StubResizeObserver)
    const h = harness()
    const { container } = render(<TierPicker {...h.props()} initiallyCollapsed />)
    const root = container.querySelector('[data-magua-tier-picker]') as HTMLElement
    const trigger = screen.getByRole('button', { name: /模型档位/u })
    const bounds = (top: number): DOMRect => ({
      x: 0, y: top, top, left: 0, right: 200, bottom: top + 30, width: 200, height: 30,
      toJSON: () => ({}),
    })
    const rect = vi.spyOn(root, 'getBoundingClientRect').mockReturnValue(bounds(12))
    fireEvent.click(trigger)
    expect(root.getAttribute('data-placement')).toBe('below')
    rect.mockReturnValue(bounds(500))
    act(() => { callbacks[0]?.() })
    expect(root.getAttribute('data-placement')).toBe('above')
    expect((screen.getByRole('slider', { name: zh['tier.group'] }).closest('[id]') as HTMLElement).style.maxHeight)
      .toBe('min(70vh, 520px, 484px)')
  })

  it('shows the resolved model detail and opens the workspace tier settings', async () => {
    const openTierSettings = vi.fn()
    const h = harness({ openTierSettings })
    const { container } = render(<TierPicker {...h.props()} />)
    await waitFor(() => {
      const detail = container.querySelector('[data-magua-tier-detail]')
      expect(detail?.textContent).toContain('DeepSeek Flash')
      expect(detail?.textContent).toContain('off')
      expect(detail?.textContent).toContain('DeepSeek')
      expect(detail?.textContent).toContain('速答')
    })
    fireEvent.click(screen.getByRole('button', { name: zh['tier.manage'] }))
    expect(openTierSettings).toHaveBeenCalledTimes(1)
  })

  it('submits an explicit model and returns to the default tier from follow-tier', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    expect(manual.value).toBe('')
    const option = Array.from(manual.options).find(item => item.textContent?.includes('External') && item.textContent?.includes('Other'))
    expect(option).toBeDefined()
    await act(async () => { fireEvent.change(manual, { target: { value: option!.value } }) })
    expect(h.select).toHaveBeenLastCalledWith(CUSTOM)
    await waitFor(() => {
      expect(screen.getByText('自定义 · external / other-model · max')).toBeTruthy()
      expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('false')
      expect(manual.value).toBe(option!.value)
    })

    await act(async () => { fireEvent.change(manual, { target: { value: '' } }) })
    expect(h.select).toHaveBeenLastCalledWith(BALANCED)
    await waitFor(() => {
      expect(tierButton('tier.label.balanced').getAttribute('aria-pressed')).toBe('true')
      expect(manual.value).toBe('')
    })
  })

  it('groups manual models by provider and filters them by label or provider', () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['DeepSeek', 'External'])
    const search = screen.getByRole('searchbox', { name: zh['tier.searchModel'] })
    fireEvent.change(search, { target: { value: 'flash' } })
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['DeepSeek'])
    expect([...manual.options].some(option => option.textContent?.includes('Other'))).toBe(false)
    fireEvent.change(search, { target: { value: 'external' } })
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['External'])
    fireEvent.change(search, { target: { value: 'deepseek-official' } })
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['DeepSeek'])
    expect(manual.options).toHaveLength(5)
    fireEvent.change(search, { target: { value: 'no-such-model' } })
    expect(manual.querySelectorAll('optgroup')).toHaveLength(0)
    expect(screen.getByText(zh['tier.noMatchingModel'])).toBeTruthy()
    fireEvent.change(search, { target: { value: '' } })
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['DeepSeek', 'External'])
  })

  it('keeps a confirmed custom choice visible when the filter excludes its label', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    const option = Array.from(manual.options).find(item => item.textContent?.includes('Other'))
    expect(option).toBeDefined()
    await act(async () => { fireEvent.change(manual, { target: { value: option!.value } }) })
    await waitFor(() => { expect(manual.value).toBe(option!.value) })
    const search = screen.getByRole('searchbox', { name: zh['tier.searchModel'] })
    fireEvent.change(search, { target: { value: 'flash' } })
    expect(manual.value).toBe(option!.value)
    expect(Array.from(manual.options).find(item => item.value === option!.value)?.textContent).toContain('Other')
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['DeepSeek', 'External'])
  })

  it('matches accented provider and model names without requiring diacritics', () => {
    const directory = createDirectory(state({
      groups: [{
        id: 'cafe-provider', name: 'Café API',
        models: [{ id: 'resume-pro', name: 'Résumé Pro' }],
      }],
    }))
    const h = harness({ directory })
    render(<TierPicker {...h.props()} />)
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    const search = screen.getByRole('searchbox', { name: zh['tier.searchModel'] })
    fireEvent.change(search, { target: { value: 'resume' } })
    expect(manual.options).toHaveLength(2)
    expect([...manual.querySelectorAll('optgroup')].map(group => group.getAttribute('label'))).toEqual(['Café API'])
    fireEvent.change(search, { target: { value: 'cafe-provider' } })
    expect(manual.options).toHaveLength(2)
    fireEvent.change(search, { target: { value: 'missing' } })
    expect(manual.options).toHaveLength(1)
  })

  it('caps manual model entries and explains how to narrow the list', () => {
    const models: ModelDirectoryState['groups'][number]['models'] = Array.from({ length: 205 }, (_, index) => ({
      id: `model-${String(index).padStart(3, '0')}`,
      name: `Model ${String(index).padStart(3, '0')}`,
    }))
    const directory = createDirectory(state({
      groups: [{ id: 'deepseek-official', name: 'DeepSeek', models }],
    }))
    const h = harness({ directory })
    render(<TierPicker {...h.props()} />)
    const manual = screen.getByRole('combobox', { name: zh['tier.specifyModel'] }) as HTMLSelectElement
    expect(manual.querySelectorAll('optgroup option')).toHaveLength(200)
    const notice = zh['tier.manualLimitNotice'].replace('{limit}', '200')
    expect(screen.getByText(notice)).toBeTruthy()
    const search = screen.getByRole('searchbox', { name: zh['tier.searchModel'] })
    fireEvent.change(search, { target: { value: 'Model 020' } })
    expect(manual.querySelectorAll('optgroup option').length).toBeLessThan(200)
    expect(screen.queryByText(notice)).toBeNull()
  })

  it('drags through local previews and sends exactly one selection on release', async () => {
    let resolveSelect!: (result: RemoteResult<void>) => void
    const select = vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'selecting', pending: selection, error: null })
      return new Promise<RemoteResult<void>>((resolve) => { resolveSelect = resolve })
    })
    const h = harness({ select })
    render(<TierPicker {...h.props()} />)
    const track = slider()
    geometry(track)

    pointer(track, 'pointerdown', 0)
    expect(select).not.toHaveBeenCalled()
    pointer(track, 'pointermove', 100)
    pointer(track, 'pointermove', 200)
    expect(select).not.toHaveBeenCalled()
    expect(track.getAttribute('aria-valuetext')).toBe('深思 · deepseek-official / deepseek-v4-pro · high')
    pointer(track, 'pointerup', 200)
    expect(select).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledWith(DEEP)

    await act(async () => {
      resolveSelect({ ok: true, value: undefined })
      h.directory.set({ ...h.directory.getSnapshot(), current: DEEP, pending: null, status: 'ready' })
    })
    await waitFor(() => {
      expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(track.getAttribute('aria-valuetext')).toBe('深思 · deepseek-official / deepseek-v4-pro · high')
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('false')
  })

  it('discards a drag on pointercancel and Escape without sending', () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)
    const track = slider()
    geometry(track)

    pointer(track, 'pointerdown', 0)
    pointer(track, 'pointermove', 200)
    expect(track.getAttribute('aria-valuetext')).toContain('deepseek-v4-pro')
    pointer(track, 'pointercancel', 200)
    expect(track.getAttribute('aria-valuetext')).toBe('速答 · deepseek-official / deepseek-flash · off')
    expect(h.select).not.toHaveBeenCalled()

    pointer(track, 'pointerdown', 0)
    pointer(track, 'pointermove', 300)
    fireEvent.keyDown(track, { key: 'Escape' })
    expect(track.getAttribute('aria-valuetext')).toBe('速答 · deepseek-official / deepseek-flash · off')
    expect(h.select).not.toHaveBeenCalled()
  })

  it('commits one selection for label clicks, arrow steps, and Home/End', async () => {
    const h = harness()
    render(<TierPicker {...h.props()} />)

    fireEvent.click(tierButton('tier.label.balanced'))
    await waitFor(() => {
      expect(tierButton('tier.label.balanced').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(h.select).toHaveBeenLastCalledWith(BALANCED)

    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    await waitFor(() => {
      expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(h.select).toHaveBeenLastCalledWith(DEEP)

    fireEvent.keyDown(slider(), { key: 'End' })
    await waitFor(() => {
      expect(tierButton('tier.label.review').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(h.select).toHaveBeenLastCalledWith(REVIEW)

    fireEvent.keyDown(slider(), { key: 'Home' })
    await waitFor(() => {
      expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(h.select).toHaveBeenLastCalledWith(QUICK)
    expect(h.select).toHaveBeenCalledTimes(4)
  })

  it('blocks further sends while pending and confirms only after the projection matches', async () => {
    let resolveSelect!: (result: RemoteResult<void>) => void
    const select = vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'selecting', pending: selection, error: null })
      return new Promise<RemoteResult<void>>((resolve) => { resolveSelect = resolve })
    })
    const h = harness({ select })
    render(<TierPicker {...h.props()} />)

    fireEvent.click(tierButton('tier.label.deep'))
    expect(select).toHaveBeenCalledTimes(1)
    expect(select).toHaveBeenCalledWith(DEEP)
    expect(tierButton('tier.label.deep').hasAttribute('disabled')).toBe(true)
    expect(slider().getAttribute('aria-disabled')).toBe('true')
    expect(screen.getByText('深思：正在提交…')).toBeTruthy()

    fireEvent.click(tierButton('tier.label.review'))
    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    expect(select).toHaveBeenCalledTimes(1)

    await act(async () => { resolveSelect({ ok: true, value: undefined }) })
    expect(screen.getByText('深思：等待会话回读…')).toBeTruthy()
    expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('false')
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')

    act(() => {
      h.directory.set({ ...h.directory.getSnapshot(), current: DEEP, pending: null, status: 'ready' })
    })
    await waitFor(() => { expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true') })
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('false')
    expect(slider().getAttribute('aria-disabled')).toBe('false')
  })

  it('restores the previous confirmed tier, shows a localized error, and allows retry', async () => {
    let resolveSelect!: (result: RemoteResult<void>) => void
    const select = vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'selecting', pending: selection, error: null })
      return new Promise<RemoteResult<void>>((resolve) => { resolveSelect = resolve })
    })
    const h = harness({ select })
    render(<TierPicker {...h.props()} />)

    fireEvent.click(tierButton('tier.label.deep'))
    act(() => { resolveSelect({ ok: false, error: { code: 'session/writer-held', message: 'busy' } } as never) })
    await waitFor(() => { expect(screen.getByRole('alert').textContent).toBe(zh['tier.error.sessionInUse']) })
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
    expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText('深思：正在提交…')).toBeNull()

    select.mockImplementation(autoSelect(h.directory))
    act(() => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'ready', pending: null, error: null })
    })
    fireEvent.click(tierButton('tier.label.deep'))
    await waitFor(() => { expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true') })
    expect(select).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('ignores a late response from the previous session context', async () => {
    let resolveSelect!: (result: RemoteResult<void>) => void
    const firstDirectory = createDirectory()
    const select = vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
      firstDirectory.set({ ...firstDirectory.getSnapshot(), status: 'selecting', pending: selection, error: null })
      return new Promise<RemoteResult<void>>((resolve) => { resolveSelect = resolve })
    })
    const h = harness({ directory: firstDirectory, select, sessionId: 'session-1' })
    const view = render(<TierPicker {...h.props()} />)
    fireEvent.click(tierButton('tier.label.deep'))
    expect(select).toHaveBeenCalledTimes(1)

    const secondDirectory = createDirectory()
    const second = harness({ directory: secondDirectory, sessionId: 'session-2' })
    view.rerender(<TierPicker {...second.props()} />)
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')

    act(() => {
      firstDirectory.set({ ...firstDirectory.getSnapshot(), current: DEEP, pending: null, status: 'ready' })
      resolveSelect({ ok: true, value: undefined })
    })
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
    expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('false')
    expect(screen.queryByText(/等待会话回读/)).toBeNull()
    expect(secondDirectory.getSnapshot().current).toEqual(QUICK)
  })

  it('shows a projected custom model as custom and only switches on an explicit tier action', async () => {
    const h = harness({ directory: createDirectory(state({ current: CUSTOM })) })
    render(<TierPicker {...h.props()} />)

    expect(screen.getByText('自定义 · external / other-model · max')).toBeTruthy()
    expect(slider().getAttribute('aria-disabled')).toBe('true')
    expect(slider().getAttribute('aria-valuetext')).toBe('自定义选择：external / other-model · max')
    expect(slider().getAttribute('data-tier-active')).toBe('custom')
    for (const label of ['tier.label.quick', 'tier.label.balanced', 'tier.label.deep', 'tier.label.review'] as const) {
      expect(tierButton(label).getAttribute('aria-pressed')).toBe('false')
    }

    fireEvent.click(tierButton('tier.label.deep'))
    await waitFor(() => { expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true') })
    expect(h.select).toHaveBeenCalledTimes(1)
    expect(h.select).toHaveBeenCalledWith(DEEP)
  })

  it('keeps the explicitly chosen tier name when directory capability collapses tiers', async () => {
    const collapsedGroups: ModelDirectoryState['groups'] = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [
        { id: 'deepseek-flash', name: 'Flash', reasoning: { efforts: [{ id: 'off', name: 'Off' }], defaultEffort: 'off' } },
        {
          id: 'deepseek-v4-pro',
          name: 'Pro',
          reasoning: { efforts: [{ id: 'high', name: 'High' }, { id: 'max', name: 'Max' }], defaultEffort: 'high' },
        },
      ],
    }]
    const h = harness({ directory: createDirectory(state({ groups: collapsedGroups, current: DEEP })) })
    render(<TierPicker {...h.props()} />)
    expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('true')

    fireEvent.click(tierButton('tier.label.balanced'))
    await waitFor(() => {
      expect(tierButton('tier.label.balanced').getAttribute('aria-pressed')).toBe('true')
      expect(slider().getAttribute('aria-disabled')).toBe('false')
    })
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('false')
    expect(h.select).toHaveBeenCalledWith(QUICK)
    expect(screen.getByRole('status').textContent).toContain('low')
    expect(screen.getByRole('status').textContent).toContain('off')
  })

  it('disables unavailable tiers and explains a slider release that lands on one', () => {
    const missingPro: ModelDirectoryState['groups'] = [{
      id: 'deepseek-official',
      name: 'DeepSeek',
      models: [{
        id: 'deepseek-flash',
        name: 'Flash',
        reasoning: { efforts: [{ id: 'off', name: 'Off' }, { id: 'low', name: 'Low' }], defaultEffort: 'off' },
      }],
    }]
    const h = harness({ directory: createDirectory(state({ groups: missingPro })) })
    render(<TierPicker {...h.props()} />)
    const deep = tierButton('tier.label.deep')
    expect(deep.hasAttribute('disabled')).toBe(true)
    expect(deep.getAttribute('title')).toContain(zh['tier.reason.modelNotFound'])
    expect(tierButton('tier.label.review').hasAttribute('disabled')).toBe(true)

    const track = slider()
    geometry(track)
    pointer(track, 'pointerdown', 0)
    pointer(track, 'pointermove', 200)
    pointer(track, 'pointerup', 200)
    expect(h.select).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('深思')
    expect(screen.getByRole('alert').textContent).toContain(zh['tier.reason.modelNotFound'])
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
  })

  it('shows a plan persistence error while keeping the in-memory default plan usable', () => {
    const storage: TierPlanStorage = {
      getItem: () => null,
      setItem: () => { throw new Error('quota') },
    }
    const planStore = createTierPlanStore(storage)
    const h = harness({ planStore })
    render(<TierPicker {...h.props()} />)

    expect(screen.getByRole('alert').textContent).toBe(zh['tier.plan.error.write'])
    expect(planStore.source.getSnapshot().entries['ws-1']).toMatchObject({
      error: 'write-failed',
      persisted: false,
    })
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
    expect(slider().getAttribute('aria-valuetext')).toBe('速答 · deepseek-official / deepseek-flash · off')
  })

  it('reverts and reports when a successful reply never produces a matching projection', async () => {
    vi.useFakeTimers()
    let resolveSelect!: (result: RemoteResult<void>) => void
    const select = vi.fn((selection: TierModelSelection): Promise<RemoteResult<void>> => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'selecting', pending: selection, error: null })
      return new Promise<RemoteResult<void>>((resolve) => { resolveSelect = resolve })
    })
    const h = harness({ select })
    render(<TierPicker {...h.props()} />)
    fireEvent.click(tierButton('tier.label.deep'))
    await act(async () => { resolveSelect({ ok: true, value: undefined }) })
    expect(screen.getByText('深思：等待会话回读…')).toBeTruthy()

    act(() => {
      h.directory.set({ ...h.directory.getSnapshot(), status: 'ready', pending: null })
      vi.advanceTimersByTime(TIER_PROJECTION_TIMEOUT_MS)
    })
    expect(screen.getByRole('alert').textContent).toBe(zh['tier.error.projectionTimeout'])
    expect(tierButton('tier.label.quick').getAttribute('aria-pressed')).toBe('true')
    expect(tierButton('tier.label.deep').getAttribute('aria-pressed')).toBe('false')
  })
})
