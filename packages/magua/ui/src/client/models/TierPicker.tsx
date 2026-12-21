/**
 * Four-tier composer control over the session's live ModelDirectory.
 *
 * The picker owns only presentation state: a dragged preview, the last
 * explicitly confirmed tier, and the in-flight submission. Provider/model and
 * reasoning support always come from the directory snapshot; a tier is shown
 * as confirmed only after the Host projection matches the submitted selection.
 * The existing ModelSelect, /model, and model-menu extension slots are untouched.
 */
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import type { RemoteResult } from '@deepseek-ai/dsh-api-remotes/client'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { ModelDirectoryState } from '@deepseek-ai/dsh-client-ui-model-selection/client'
import {
  TIER_IDS,
  resolveTier,
  resolveTierPlan,
  type ResolvedTierPlan,
  type TierDirectoryState,
  type TierEffortOutcome,
  type TierId,
  type TierModelSelection,
  type TierUnavailableReason,
} from './tier-resolver.ts'
import type {
  TierPlanErrorCode,
  TierPlanSource,
} from './tier-plan.ts'
import type { zh } from '../locales.ts'
import tokens from '../design/magua-tokens.module.css'
import { MaguaIcon } from '../design/MaguaIcon.tsx'
import css from './TierPicker.module.css'

/** Milliseconds to wait for the Host projection after a successful selectModel reply. */
export const TIER_PROJECTION_TIMEOUT_MS = 4000

/** Minimal observable directory face read by the renderer-bound hook. */
export interface TierDirectorySource {
  getSnapshot(): ModelDirectoryState
  subscribe(listener: () => void): () => void
}

/** Registration-side face of the Magua tier control. */
export interface TierPickerInjected {
  /** False for an addressed subagent whose model selection the Host refuses. */
  readonly available: boolean
  readonly hooks: {
    /** The same per-session ModelDirectory store used by ModelSelect and /model. */
    readonly directory: TierDirectorySource
    /** Plugin-owned workspace TierPlan snapshots. */
    readonly tierPlan: TierPlanSource
  }
  /** Load the shared advisory catalog; errors are published on the directory store. */
  readonly load: () => void
  /** Submit one complete selection through the session's ModelDirectory. */
  readonly select: (selection: TierModelSelection) => Promise<RemoteResult<void>>
  /** Initialize the workspace plan from storage (or recommended defaults) once. */
  readonly ensurePlan: (workspaceId: string) => void
  /** Open the workspace tier settings destination; absent for hand-built fixtures. */
  readonly openTierSettings?: () => void
  /** Start with only the compact tier button; the full picker opens on demand. */
  readonly initiallyCollapsed?: boolean
}

/** Composed props of the `conversation.input.dock` tier entry. */
export type TierPickerProps =
  PropsRuntime<'conversation.input.dock'>
  & PropsLocale<'magua.home'>
  & InjectFace<TierPickerInjected>

type TierKey = keyof typeof zh

type TierPickerError =
  | { readonly kind: 'result'; readonly code: string; readonly message: string }
  | { readonly kind: 'projection-timeout' }
  | { readonly kind: 'tier-unavailable'; readonly tier: TierId; readonly reason: TierUnavailableReason }

interface PendingCommit {
  readonly seq: number
  readonly tier: TierId | null
  readonly selection: TierModelSelection
  readonly phase: 'submitting' | 'awaiting-projection'
}

interface ManualSelectionOption {
  readonly key: string
  readonly selection: TierModelSelection
  readonly label: string
  readonly groupName: string
}

interface DragState {
  readonly pointerId: number | undefined
}

const TIER_INDEX: Readonly<Record<TierId, number>> = {
  quick: 0,
  balanced: 1,
  deep: 2,
  review: 3,
}

const MANUAL_OPTIONS_LIMIT = 200

function tierNameKey(tier: TierId): TierKey {
  switch (tier) {
    case 'quick': return 'tier.label.quick'
    case 'balanced': return 'tier.label.balanced'
    case 'deep': return 'tier.label.deep'
    case 'review': return 'tier.label.review'
  }
}

function reasonKey(reason: TierUnavailableReason): TierKey {
  switch (reason) {
    case 'directory-disconnected': return 'tier.reason.disconnected'
    case 'directory-loading': return 'tier.reason.loading'
    case 'directory-error': return 'tier.reason.error'
    case 'directory-empty': return 'tier.reason.empty'
    case 'tier-mapping-missing': return 'tier.reason.missing'
    case 'tier-mapping-invalid': return 'tier.reason.invalid'
    case 'provider-not-found': return 'tier.reason.providerNotFound'
    case 'model-not-found': return 'tier.reason.modelNotFound'
    case 'provider-ambiguous': return 'tier.reason.providerAmbiguous'
    case 'effort-unsupported': return 'tier.reason.effortUnsupported'
    case 'custom-selection-missing': return 'tier.reason.customMissing'
  }
}

function planErrorKey(code: TierPlanErrorCode): TierKey {
  return code === 'invalid' || code === 'read-failed' || code === 'unavailable'
    ? 'tier.plan.error.read'
    : 'tier.plan.error.write'
}

/** Project the shared directory state onto the resolver's capability input. */
export function tierDirectoryState(state: ModelDirectoryState): TierDirectoryState {
  if (state.status === 'error') return { status: 'error' }
  if (state.status === 'idle' || state.status === 'loading') return { status: 'loading' }
  return {
    status: 'ready',
    groups: state.groups.map(group => ({
      id: group.id,
      models: group.models.map(model => ({
        id: model.id,
        ...model.reasoning === undefined
          ? {}
          : {
            reasoning: {
              efforts: model.reasoning.efforts.map(effort => ({ id: effort.id })),
              ...model.reasoning.defaultEffort === undefined
                ? {}
                : { defaultEffort: model.reasoning.defaultEffort },
            },
          },
      })),
    })),
  }
}

function sameSelection(left: TierModelSelection | null, right: TierModelSelection | null): boolean {
  return left !== null && right !== null
    && left.provider === right.provider
    && left.model === right.model
    && left.reasoningEffort === right.reasoningEffort
}

function tierAtClientX(track: HTMLElement, clientX: number): TierId | null {
  const rect = track.getBoundingClientRect()
  if (rect.width <= 0 || !Number.isFinite(clientX)) return null
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width))
  const index = Math.round(ratio * (TIER_IDS.length - 1))
  return TIER_IDS[index] ?? null
}

function effortOf(selection: TierModelSelection, t: TierPickerProps['t']): string {
  return selection.reasoningEffort ?? t('tier.effort.none')
}

function normalizeManualSearch(value: string): string {
  return value.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
}

function matchesManualQuery(option: ManualSelectionOption, query: string): boolean {
  const terms = normalizeManualSearch(query.trim()).split(/\s+/u).filter(term => term !== '')
  if (terms.length === 0) return true
  const text = [
    option.label,
    option.groupName,
    option.selection.provider,
    option.selection.model,
    option.selection.reasoningEffort ?? '',
  ].join('\n')
  const normalized = normalizeManualSearch(text)
  return terms.every(term => normalized.includes(term))
}

function effortNotice(
  outcome: TierEffortOutcome,
  t: TierPickerProps['t'],
): string | null {
  if (outcome.status === 'defaulted' && outcome.requested !== undefined && outcome.applied !== undefined) {
    return t('tier.effort.defaulted', { requested: outcome.requested, applied: outcome.applied })
  }
  if (outcome.status === 'omitted' && outcome.requested !== undefined) {
    return t('tier.effort.omitted', { requested: outcome.requested })
  }
  return null
}

function visiblePickerBounds(anchor: HTMLElement | null): { top: number; bottom: number } {
  let top = 0
  let bottom = window.innerHeight
  for (let ancestor = anchor?.parentElement ?? null; ancestor !== null; ancestor = ancestor.parentElement) {
    const { overflowY } = getComputedStyle(ancestor)
    if (overflowY !== 'auto' && overflowY !== 'scroll' && overflowY !== 'hidden' && overflowY !== 'clip') continue
    const rect = ancestor.getBoundingClientRect()
    if (rect.height <= 0) continue
    top = Math.max(top, rect.top)
    bottom = Math.min(bottom, rect.bottom)
  }
  return { top, bottom }
}

/**
 * Render the four-tier composer slider and its text shortcuts.
 * @param props - session/slot runtime props, locale, and the shared directory face.
 * @returns the tier control, or null for unavailable sessions and before a workspace is known.
 */
export function TierPicker(props: TierPickerProps) {
  const {
    t, sessionId, session, input, available, load, select, ensurePlan, initiallyCollapsed = false,
    useDirectory, useTierPlan, useWorkspaces, useAccess,
  } = props
  const state = useDirectory(snapshot => snapshot)
  const planSnapshot = useTierPlan(snapshot => snapshot)
  const workspaces = useWorkspaces(snapshot => snapshot.items)
  const access = useAccess('session/selectModel')
  const workspace = workspaces.find(candidate => candidate.sessionIds.includes(sessionId))
  const workspaceId = workspace?.workspaceId
  const planEntry = workspaceId === undefined ? undefined : planSnapshot.entries[workspaceId]
  const plan = planEntry?.plan
  const titleId = useId()
  const panelId = useId()
  const trackRef = useRef<HTMLDivElement | null>(null)
  const dockRef = useRef<HTMLDivElement | null>(null)

  const [previewTier, setPreviewTier] = useState<TierId | null>(null)
  const [confirmedTier, setConfirmedTier] = useState<TierId | null>(null)
  const [commit, setCommit] = useState<PendingCommit | null>(null)
  const [error, setError] = useState<TierPickerError | null>(null)
  const [expanded, setExpanded] = useState(!initiallyCollapsed)
  const [manualQuery, setManualQuery] = useState('')
  const [placement, setPlacement] = useState<'above' | 'below'>('above')
  const [panelMaxHeight, setPanelMaxHeight] = useState<number | null>(null)
  const requestSeq = useRef(0)
  const drag = useRef<DragState | null>(null)
  const contextKey = `${String(sessionId)}\u0000${workspaceId ?? ''}`
  const contextRef = useRef(contextKey)
  contextRef.current = contextKey
  const applyPickerPlacement = (rect: DOMRect | undefined): void => {
    if (rect === undefined) return
    const bounds = visiblePickerBounds(dockRef.current)
    const above = Math.max(0, rect.top - bounds.top)
    const below = Math.max(0, bounds.bottom - rect.bottom)
    const nextPlacement = above < 280 && below > above ? 'below' : 'above'
    setPlacement(nextPlacement)
    // Reserve the 8px gap plus an 8px safety margin inside the viewport edge.
    setPanelMaxHeight(Math.max(0, Math.floor((nextPlacement === 'below' ? below : above) - 16)))
  }

  const subagent = session.subagent
  const continuable = subagent === null || subagent.address.mode === 'continuable'
  const visible = available && continuable && workspaceId !== undefined

  useEffect(() => {
    if (!visible) return
    load()
    ensurePlan(workspaceId)
  }, [visible, workspaceId, load, ensurePlan])

  useEffect(() => {
    requestSeq.current += 1
    drag.current = null
    setPreviewTier(null)
    setCommit(null)
    setError(null)
    setConfirmedTier(null)
    setManualQuery('')
    setExpanded(!initiallyCollapsed)
    setPlacement('above')
    setPanelMaxHeight(null)
    return () => { requestSeq.current += 1 }
  }, [contextKey, initiallyCollapsed])

  useEffect(() => {
    if (!initiallyCollapsed || !expanded) return
    const closeOutside = (event: globalThis.PointerEvent): void => {
      if (!dockRef.current?.contains(event.target as Node)) {
        setManualQuery('')
        setExpanded(false)
      }
    }
    const closeOnEscape = (event: globalThis.KeyboardEvent): void => {
      if (event.key === 'Escape' && drag.current === null && previewTier === null) {
        setManualQuery('')
        setExpanded(false)
      }
    }
    document.addEventListener('pointerdown', closeOutside)
    window.addEventListener('keydown', closeOnEscape)
    return () => {
      document.removeEventListener('pointerdown', closeOutside)
      window.removeEventListener('keydown', closeOnEscape)
    }
  }, [initiallyCollapsed, expanded, previewTier])

  useEffect(() => {
    if (!initiallyCollapsed || !expanded) return
    const onResize = (): void => {
      applyPickerPlacement(dockRef.current?.getBoundingClientRect())
    }
    window.addEventListener('resize', onResize)
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(onResize)
    observer?.observe(document.documentElement)
    return () => {
      window.removeEventListener('resize', onResize)
      observer?.disconnect()
    }
  }, [initiallyCollapsed, expanded])

  const tierDirectory = useMemo(() => tierDirectoryState(state), [state])
  const preferredProvider = state.current?.provider
  const resolvedPlan: ResolvedTierPlan | null = plan === undefined
    ? null
    : resolveTierPlan({
      directory: tierDirectory,
      plan,
      ...preferredProvider === undefined ? {} : { preferredProvider },
    })
  const currentResolution = plan === undefined
    ? null
    : resolveTier({
      directory: tierDirectory,
      plan,
      projection: state.current,
      ...confirmedTier === null ? {} : { confirmed: { kind: 'tier', tier: confirmedTier } },
      ...preferredProvider === undefined ? {} : { preferredProvider },
    })
  const previewResolution = previewTier === null || plan === undefined
    ? null
    : resolveTier({
      directory: tierDirectory,
      plan,
      projection: state.current,
      candidateTier: previewTier,
      ...preferredProvider === undefined ? {} : { preferredProvider },
    })
  const projectedTier = currentResolution?.ok === true && currentResolution.source === 'tier'
    ? currentResolution.tier
    : null
  const activeTier = previewTier ?? projectedTier
  const displayedResolution = previewTier !== null ? previewResolution : currentResolution
  const manualOptions = useMemo<ManualSelectionOption[]>(() => {
    if (state.status === 'idle' || state.status === 'loading' || state.status === 'error') return []
    return state.groups.flatMap(group => group.models.flatMap((model): ManualSelectionOption[] => {
      const efforts = model.reasoning?.efforts ?? []
      if (efforts.length === 0) {
        return [{
          key: JSON.stringify([group.id, model.id, null]),
          selection: { provider: group.id, model: model.id },
          label: `${group.name} / ${model.name}`,
          groupName: group.name,
        }]
      }
      return efforts.map((effort): ManualSelectionOption => ({
        key: JSON.stringify([group.id, model.id, effort.id]),
        selection: { provider: group.id, model: model.id, reasoningEffort: effort.id },
        label: `${group.name} / ${model.name} · ${effort.name}`,
        groupName: group.name,
      }))
    }))
  }, [state.groups, state.status])
  const manualValue = currentResolution?.ok === true
    && currentResolution.source === 'custom'
    && state.current !== null
    ? manualOptions.find(option => sameSelection(state.current, option.selection))?.key ?? ''
    : ''
  const matchingManualOptions = manualQuery.trim() === ''
    ? manualOptions
    : manualOptions.filter(option => matchesManualQuery(option, manualQuery))
  const manualTruncated = matchingManualOptions.length > MANUAL_OPTIONS_LIMIT
  const visibleManualKeys = new Set(matchingManualOptions.slice(0, MANUAL_OPTIONS_LIMIT).map(option => option.key))
  if (manualValue !== '') visibleManualKeys.add(manualValue)
  const visibleManualOptions = manualOptions.filter(option => visibleManualKeys.has(option.key))
  const manualGroups: Array<{ name: string; options: ManualSelectionOption[] }> = []
  for (const option of visibleManualOptions) {
    const last = manualGroups.at(-1)
    if (last?.name === option.groupName) last.options.push(option)
    else manualGroups.push({ name: option.groupName, options: [option] })
  }

  const directoryBusy = state.pending !== null || state.status === 'selecting'
  const busy = commit !== null || directoryBusy
  const locked = session.removed
    || (session.openState !== 'open' && session.openState !== 'cold')
    || input.phase === 'submitting'
    || input.phase === 'adjudicating'
    || input.phase === 'sending'
  const accessDenied = access === false
  const baseDisabled = locked || busy || accessDenied || plan === undefined || resolvedPlan?.outcomes.length === 0
  const sliderDisabled = baseDisabled || activeTier === null || (projectedTier === null && previewTier === null)

  const submitSelection = (selection: TierModelSelection, tier: TierId | null): void => {
    if (!visible || baseDisabled || workspaceId === undefined) return
    if (sameSelection(state.current, selection)) {
      setPreviewTier(null)
      setConfirmedTier(tier)
      setError(null)
      return
    }
    const seq = ++requestSeq.current
    const capturedContext = contextKey
    setError(null)
    setPreviewTier(tier)
    setCommit({ seq, tier, selection, phase: 'submitting' })
    let pending: Promise<RemoteResult<void>>
    try {
      pending = select(selection)
    } catch (caught) {
      setPreviewTier(null)
      setCommit(null)
      setError({
        kind: 'result',
        code: 'select/rejected',
        message: caught instanceof Error ? caught.message : String(caught),
      })
      return
    }
    void pending.then((result) => {
      if (capturedContext !== contextRef.current || seq !== requestSeq.current) return
      if (!result.ok) {
        setPreviewTier(null)
        setCommit(null)
        setError({ kind: 'result', code: result.error.code, message: result.error.message })
        return
      }
      setCommit(current => current !== null && current.seq === seq
        ? { ...current, phase: 'awaiting-projection' }
        : current)
    }, (caught: unknown) => {
      if (capturedContext !== contextRef.current || seq !== requestSeq.current) return
      setPreviewTier(null)
      setCommit(null)
      setError({
        kind: 'result',
        code: 'select/rejected',
        message: caught instanceof Error ? caught.message : String(caught),
      })
    })
  }

  const submit = (tier: TierId): void => {
    if (!visible || baseDisabled || plan === undefined || workspaceId === undefined) return
    const candidate = resolveTier({
      directory: tierDirectory,
      plan,
      projection: state.current,
      candidateTier: tier,
      ...preferredProvider === undefined ? {} : { preferredProvider },
    })
    if (!candidate.ok) {
      setPreviewTier(null)
      setError({ kind: 'tier-unavailable', tier, reason: candidate.reason })
      return
    }
    submitSelection(candidate.selection, tier)
  }

  const awaiting = commit !== null && commit.phase === 'awaiting-projection' ? commit : null
  useEffect(() => {
    if (awaiting === null) return
    if (sameSelection(state.current, awaiting.selection)) {
      setConfirmedTier(awaiting.tier)
      setPreviewTier(null)
      setError(null)
      setCommit(current => current !== null && current.seq === awaiting.seq ? null : current)
      return
    }
    if (state.status === 'error') {
      setPreviewTier(null)
      setCommit(current => current !== null && current.seq === awaiting.seq ? null : current)
      setError({ kind: 'result', code: 'directory/error', message: state.error ?? '' })
      return
    }
    const timer = setTimeout(() => {
      setPreviewTier(null)
      setCommit(current => current !== null && current.seq === awaiting.seq ? null : current)
      setError({ kind: 'projection-timeout' })
    }, TIER_PROJECTION_TIMEOUT_MS)
    return () => { clearTimeout(timer) }
  }, [awaiting, state.current, state.status, state.error])

  if (!visible) return null

  const choose = (tier: TierId): void => {
    if (baseDisabled) return
    setManualQuery('')
    setPreviewTier(tier)
    submit(tier)
  }

  const chooseManual = (key: string): void => {
    if (baseDisabled) return
    if (key === '') {
      if (plan !== undefined) {
        setManualQuery('')
        choose(plan.defaultTier)
      }
      return
    }
    const option = manualOptions.find(candidate => candidate.key === key)
    if (option !== undefined) {
      setManualQuery('')
      submitSelection(option.selection, null)
    }
  }

  const onPointerDown = (event: PointerEvent<HTMLDivElement>): void => {
    if (sliderDisabled) return
    const tier = tierAtClientX(event.currentTarget, event.clientX)
    if (tier === null) return
    event.preventDefault()
    drag.current = { pointerId: event.pointerId }
    try {
      event.currentTarget.setPointerCapture?.(event.pointerId)
    } catch (_captureUnavailable) {
      /* Synthetic and older pointer surfaces select without capture. */
    }
    setPreviewTier(tier)
  }

  const onPointerMove = (event: PointerEvent<HTMLDivElement>): void => {
    if (drag.current === null || drag.current.pointerId !== event.pointerId) return
    const tier = tierAtClientX(event.currentTarget, event.clientX)
    if (tier !== null && tier !== previewTier) setPreviewTier(tier)
  }

  const finishPointer = (event: PointerEvent<HTMLDivElement>, commitPreview: boolean): void => {
    if (drag.current === null || drag.current.pointerId !== event.pointerId) return
    drag.current = null
    try {
      event.currentTarget.releasePointerCapture?.(event.pointerId)
    } catch (_captureUnavailable) {
      /* No capture to release on synthetic pointer surfaces. */
    }
    if (!commitPreview) {
      setPreviewTier(null)
      return
    }
    const tier = tierAtClientX(event.currentTarget, event.clientX) ?? previewTier
    if (tier === null || baseDisabled) {
      setPreviewTier(null)
      return
    }
    submit(tier)
  }

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>): void => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Escape' && previewTier !== null && commit === null) {
      event.preventDefault()
      drag.current = null
      setPreviewTier(null)
      return
    }
    if (sliderDisabled) return
    const anchor = activeTier ?? plan?.defaultTier ?? 'quick'
    const index = TIER_INDEX[anchor]
    let next: TierId
    if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      next = TIER_IDS[Math.max(0, index - 1)] ?? anchor
    } else if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      next = TIER_IDS[Math.min(TIER_IDS.length - 1, index + 1)] ?? anchor
    } else if (event.key === 'Home') {
      next = TIER_IDS[0] ?? anchor
    } else if (event.key === 'End') {
      next = TIER_IDS[TIER_IDS.length - 1] ?? anchor
    } else {
      return
    }
    event.preventDefault()
    setPreviewTier(next)
    submit(next)
  }

  const tierLabel = (tier: TierId): string => t(tierNameKey(tier))
  const selectionDetail = (resolution: Awaited<ReturnType<typeof resolveTier>> | null, tier: TierId): string => {
    if (resolution === null || !resolution.ok) return tierLabel(tier)
    const selection = resolution.selection
    return t('tier.detail', {
      tier: tierLabel(tier),
      provider: selection.provider,
      model: selection.model,
      effort: effortOf(selection, t),
    })
  }

  const sliderTier = activeTier ?? plan?.defaultTier ?? 'quick'
  const sliderIndex = TIER_INDEX[sliderTier]
  let sliderValueText: string
  if (activeTier === null) {
    if (currentResolution?.ok === true && currentResolution.source === 'custom') {
      sliderValueText = t('tier.aria.custom', {
        provider: currentResolution.selection.provider,
        model: currentResolution.selection.model,
        effort: effortOf(currentResolution.selection, t),
      })
    } else if (currentResolution !== null && !currentResolution.ok) {
      sliderValueText = t(reasonKey(currentResolution.reason))
    } else {
      sliderValueText = t('tier.status.loading')
    }
  } else if (commit !== null) {
    const commitName = commit.tier === null ? commit.selection.model : tierLabel(commit.tier)
    sliderValueText = t(commit.phase === 'submitting' ? 'tier.status.submitting' : 'tier.status.awaiting', {
      tier: commitName,
    })
  } else if (displayedResolution !== null && !displayedResolution.ok) {
    sliderValueText = t('tier.error.tierUnavailable', {
      tier: tierLabel(activeTier),
      reason: t(reasonKey(displayedResolution.reason)),
    })
  } else {
    sliderValueText = selectionDetail(displayedResolution, activeTier)
  }

  let summary: string
  if (commit !== null) {
    const commitName = commit.tier === null ? commit.selection.model : tierLabel(commit.tier)
    summary = t(commit.phase === 'submitting' ? 'tier.status.submitting' : 'tier.status.awaiting', {
      tier: commitName,
    })
  } else if (previewTier !== null && previewResolution !== null && !previewResolution.ok) {
    summary = t('tier.error.tierUnavailable', {
      tier: tierLabel(previewTier),
      reason: t(reasonKey(previewResolution.reason)),
    })
  } else if (currentResolution?.ok === true && currentResolution.source === 'tier' && currentResolution.tier !== null) {
    summary = state.current !== null && sameSelection(state.current, currentResolution.selection)
      ? selectionDetail(currentResolution, currentResolution.tier)
      : t('tier.detailDefault', {
        tier: tierLabel(currentResolution.tier),
        provider: currentResolution.selection.provider,
        model: currentResolution.selection.model,
        effort: effortOf(currentResolution.selection, t),
      })
  } else if (currentResolution?.ok === true && currentResolution.source === 'custom') {
    summary = t('tier.status.custom', {
      provider: currentResolution.selection.provider,
      model: currentResolution.selection.model,
      effort: effortOf(currentResolution.selection, t),
    })
  } else if (currentResolution !== null && !currentResolution.ok) {
    summary = t('tier.status.unavailable', { reason: t(reasonKey(currentResolution.reason)) })
  } else {
    summary = t('tier.status.loading')
  }

  let notice: string | null = null
  if (commit === null && displayedResolution !== null && displayedResolution.ok) {
    notice = effortNotice(displayedResolution.effort, t)
  }

  let errorText: string | null = null
  if (error !== null) {
    if (error.kind === 'projection-timeout') {
      errorText = t('tier.error.projectionTimeout')
    } else if (error.kind === 'tier-unavailable') {
      errorText = t('tier.error.tierUnavailable', {
        tier: tierLabel(error.tier),
        reason: t(reasonKey(error.reason)),
      })
    } else if (error.code === 'session/writer-held') {
      errorText = t('tier.error.sessionInUse')
    } else {
      errorText = t('tier.error.action', { message: `${error.code}: ${error.message}` })
    }
  }

  const displayedModel = displayedResolution !== null && displayedResolution.ok
    ? (() => {
      const selection = displayedResolution.selection
      const provider = state.groups.find(group => group.id === selection.provider)
      const model = provider?.models.find(item => item.id === selection.model)
      return {
        modelName: model?.name ?? selection.model,
        providerName: provider?.name ?? selection.provider,
        effort: effortOf(selection, t),
        tier: activeTier === null ? null : tierLabel(activeTier),
      }
    })()
    : null

  const toggleExpanded = (): void => {
    if (expanded) {
      setManualQuery('')
      setExpanded(false)
      return
    }
    applyPickerPlacement(dockRef.current?.getBoundingClientRect())
    setExpanded(true)
  }

  return (
    <div
      ref={dockRef}
      className={`${tokens.scope}${initiallyCollapsed ? ` ${css.dock}` : ''}`}
      data-magua-tier-picker
      data-placement={placement}
    >
      {initiallyCollapsed && (
        <button
          type="button"
          className={css.trigger}
          aria-label={`${t('tier.group')} · ${summary}`}
          aria-expanded={expanded}
          aria-controls={panelId}
          title={summary}
          onClick={toggleExpanded}
        >
          <MaguaIcon name="dots" size={18} />
          <span className={css.triggerLabel}>{activeTier !== null ? tierLabel(activeTier) : summary}</span>
        </button>
      )}
      {(!initiallyCollapsed || expanded) && (
        <div
          id={panelId}
          className={initiallyCollapsed
            ? `${css.picker} ${css.overlayPicker}${placement === 'below' ? ` ${css.overlayPickerBelow}` : ''}`
            : css.picker}
          style={initiallyCollapsed && panelMaxHeight !== null
            ? { maxHeight: `min(70vh, 520px, ${String(panelMaxHeight)}px)` }
            : undefined}
        >
      <div className={css.head}>
        <span className={css.title} id={titleId}>{t('tier.group')}</span>
        <span className={css.summary} aria-live="polite" aria-atomic="true">{summary}</span>
        {props.openTierSettings !== undefined && (
          <button type="button" className={css.manage} onClick={props.openTierSettings}>
            {t('tier.manage')}
          </button>
        )}
      </div>
      <div
        ref={trackRef}
        className={css.track}
        role="slider"
        tabIndex={sliderDisabled ? -1 : 0}
        aria-labelledby={titleId}
        aria-valuemin={0}
        aria-valuemax={TIER_IDS.length - 1}
        aria-valuenow={sliderIndex}
        aria-valuetext={sliderValueText}
        aria-disabled={sliderDisabled}
        data-tier-active={activeTier ?? 'custom'}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={(event) => { finishPointer(event, true) }}
        onPointerCancel={(event) => { finishPointer(event, false) }}
        onKeyDown={onKeyDown}
      >
        <span className={css.rail} aria-hidden="true" />
        <span
          className={css.fill}
          aria-hidden="true"
          style={{ width: `${(sliderIndex / (TIER_IDS.length - 1)) * 100}%` }}
        />
        {TIER_IDS.map((tier, index) => (
          <span
            key={tier}
            className={`${css.dot} ${index <= sliderIndex ? css.dotReached : ''}`}
            style={{ left: `${(index / (TIER_IDS.length - 1)) * 100}%` }}
            aria-hidden="true"
          />
        ))}
      </div>
      <div className={css.labels} role="group" aria-labelledby={titleId}>
        {TIER_IDS.map((tier) => {
          const binding = resolvedPlan?.tiers[tier]
          const tierAvailable = binding?.ok === true
          // Only the real projection marks a tier confirmed; drag previews and
          // an in-flight candidate stay on the slider until the readback arrives.
          const pressed = projectedTier === tier
          const label = tierLabel(tier)
          const title = tierAvailable && binding !== undefined
            ? t('tier.detail', {
              tier: label,
              provider: binding.selection.provider,
              model: binding.selection.model,
              effort: effortOf(binding.selection, t),
            })
            : t('tier.error.tierUnavailable', {
              tier: label,
              reason: t(reasonKey(binding?.reason ?? 'directory-loading')),
            })
          return (
            <button
              key={tier}
              type="button"
              className={pressed ? css.tierActive : css.tier}
              aria-pressed={pressed}
              disabled={baseDisabled || !tierAvailable}
              title={title}
              onClick={() => { choose(tier) }}
            >
              <span className={css.tierName}>{label}</span>
            </button>
          )
        })}
      </div>
      <div className={css.manualArea} data-magua-tier-manual-options>
        <label className={css.manualRow} data-magua-tier-manual>
          <span className={css.manualLabel}>{t('tier.specifyModel')}</span>
          <select
            className={css.manualSelect}
            aria-label={t('tier.specifyModel')}
            value={manualValue}
            disabled={baseDisabled || manualOptions.length === 0}
            onChange={(event) => { chooseManual(event.target.value) }}
          >
            <option value="">{t('tier.followTier')}</option>
            {manualGroups.map((group, index) => (
              <optgroup key={`${group.name}-${index}`} label={group.name}>
                {group.options.map(option => (
                  <option key={option.key} value={option.key}>{option.label}</option>
                ))}
              </optgroup>
            ))}
          </select>
        </label>
        {manualOptions.length > 0 && (
          <label className={css.manualSearchRow}>
            <span className={css.manualLabel}>{t('tier.searchModel')}</span>
            <input
              type="search"
              className={css.manualSearch}
              aria-label={t('tier.searchModel')}
              placeholder={t('tier.searchModelPlaceholder')}
              value={manualQuery}
              disabled={baseDisabled}
              onChange={(event) => { setManualQuery(event.target.value) }}
              onKeyDown={(event) => {
                if (event.key !== 'Escape' || event.nativeEvent.isComposing || manualQuery === '') return
                event.preventDefault()
                event.stopPropagation()
                setManualQuery('')
              }}
            />
          </label>
        )}
        {manualOptions.length > 0 && manualQuery.trim() !== '' && matchingManualOptions.length === 0 && (
          <p className={css.manualEmpty} role="status">{t('tier.noMatchingModel')}</p>
        )}
        {manualOptions.length > 0 && manualTruncated && (
          <p className={css.manualEmpty} role="status">{t('tier.manualLimitNotice', { limit: MANUAL_OPTIONS_LIMIT })}</p>
        )}
      </div>
      <p className={css.scopeNote}>{t('tier.scopeNote')}</p>
      {displayedModel !== null && (
        <div className={css.modelDetail} data-magua-tier-detail>
          <div className={css.modelDetailHead}>
            <span className={css.modelDetailName}>{displayedModel.modelName}</span>
            <span className={css.modelDetailTag}>{displayedModel.effort}</span>
          </div>
          <span className={css.modelDetailMeta}>
            {displayedModel.tier === null
              ? displayedModel.providerName
              : `${displayedModel.tier} · ${displayedModel.providerName}`}
          </span>
        </div>
      )}
      {notice !== null && <p className={css.notice} role="status">{notice}</p>}
      {errorText !== null && <p className={css.error} role="alert">{errorText}</p>}
      {state.status === 'error' && (
        <button
          type="button"
          className={css.retry}
          onClick={() => { setError(null); load() }}
        >
          {t('tier.retryLoad')}
        </button>
      )}
      {planEntry?.error != null && (
        <p className={css.error} role="alert">{t(planErrorKey(planEntry.error))}</p>
      )}
        </div>
      )}
    </div>
  )
}
