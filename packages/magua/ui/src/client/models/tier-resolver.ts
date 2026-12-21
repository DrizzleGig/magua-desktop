/**
 * Pure tier mapping and session resolution over the live model directory.
 *
 * This module owns no persistence, transport, or UI state. A workspace plan
 * names recommended model ids and requested reasoning efforts; the directory
 * remains the only authority for providers, available models, and supported
 * reasoning efforts. Resolved selections use the same provider/model/effort
 * fields as the existing session model selection.
 */

/** Ordered tier identifiers, from the lightest to the most reasoning-heavy. */
export const TIER_IDS = ['quick', 'balanced', 'deep', 'review'] as const

/** One product tier identifier. */
export type TierId = (typeof TIER_IDS)[number]

/** Structural copy of a session model selection; compatible with the Host type. */
export interface TierModelSelection {
  readonly provider: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** One advertised reasoning effort. Extra directory fields such as its label are ignored. */
export interface TierReasoningEffort {
  readonly id: string
}

/** Reasoning capability advertised by the directory for one model. */
export interface TierReasoning {
  readonly efforts: readonly TierReasoningEffort[]
  readonly defaultEffort?: string
}

/** One model advertised by the directory. */
export interface TierCatalogModel {
  readonly id: string
  readonly reasoning?: TierReasoning
}

/** One provider and its models advertised by the directory. */
export interface TierProviderGroup {
  readonly id: string
  readonly models: readonly TierCatalogModel[]
}

/** Readiness of the current directory snapshot. */
export type TierDirectoryState =
  | { readonly status: 'disconnected' }
  | { readonly status: 'loading' }
  | { readonly status: 'error' }
  | { readonly status: 'ready'; readonly groups: readonly TierProviderGroup[] }

/**
 * One workspace tier target. `provider` is optional so the default
 * recommendations can be materialized against whichever providers the live
 * directory advertises; an explicit provider is never replaced by another one.
 */
export interface TierTarget {
  readonly provider?: string
  readonly model: string
  readonly reasoningEffort?: string
}

/** Serializable, workspace-scoped tier mapping. */
export interface TierPlan {
  readonly version: 1
  readonly workspaceId: string
  readonly defaultTier: TierId
  readonly selections: Readonly<Partial<Record<TierId, TierTarget>>>
}

/** Recommended new-plan default tier. */
export const RECOMMENDED_DEFAULT_TIER: TierId = 'balanced'

/**
 * Recommended initial mappings. These are editable preference values, not
 * directory declarations: only model id and requested effort live here, and
 * every effort is applied only when the live model advertises it.
 */
export const RECOMMENDED_TIER_TARGETS: Readonly<Record<TierId, TierTarget>> = {
  quick: { model: 'deepseek-flash', reasoningEffort: 'off' },
  balanced: { model: 'deepseek-flash', reasoningEffort: 'low' },
  deep: { model: 'deepseek-v4-pro', reasoningEffort: 'high' },
  review: { model: 'deepseek-v4-pro', reasoningEffort: 'max' },
}

function cloneRecommendedSelections(): Partial<Record<TierId, TierTarget>> {
  const selections: Partial<Record<TierId, TierTarget>> = {}
  for (const tier of TIER_IDS) selections[tier] = { ...RECOMMENDED_TIER_TARGETS[tier] }
  return selections
}

/**
 * Build a fresh workspace plan seeded from the recommended mappings.
 * @param workspaceId - owning workspace identity; the plan never applies to another workspace.
 * @param defaultTier - tier used by a new session before any explicit choice; defaults to balanced.
 * @returns a serializable plan whose nested targets are new objects.
 */
export function createDefaultTierPlan(
  workspaceId: string,
  defaultTier: TierId = RECOMMENDED_DEFAULT_TIER,
): TierPlan {
  return {
    version: 1,
    workspaceId,
    defaultTier,
    selections: cloneRecommendedSelections(),
  }
}

/**
 * Restore the recommended mappings for the same workspace without mutating or persisting anything.
 * @param plan - existing workspace plan whose workspaceId is retained.
 * @returns a fresh recommended plan with the balanced default tier.
 */
export function restoreRecommendedTierPlan(plan: Pick<TierPlan, 'workspaceId'>): TierPlan {
  return createDefaultTierPlan(plan.workspaceId)
}

/** Effort facts for one resolved selection. */
export interface TierEffortOutcome {
  /** Effort requested by the tier mapping, when one was named. */
  readonly requested?: string
  /** Effort present on the resolved selection; absent means the selection sends none. */
  readonly applied?: string
  /**
   * `applied`: requested effort is advertised and applied.
   * `defaulted`: requested effort is unavailable; the catalog's advertised default applies.
   * `omitted`: requested effort is unavailable and no advertised default exists; no effort is sent.
   * `not-requested`: no effort was requested; an advertised default applies when present.
   */
  readonly status: 'applied' | 'defaulted' | 'omitted' | 'not-requested'
}

/** Stable reasons a tier or session choice cannot produce a valid selection. */
export type TierUnavailableReason =
  | 'directory-disconnected'
  | 'directory-loading'
  | 'directory-error'
  | 'directory-empty'
  | 'tier-mapping-missing'
  | 'tier-mapping-invalid'
  | 'provider-not-found'
  | 'model-not-found'
  | 'provider-ambiguous'
  | 'effort-unsupported'
  | 'custom-selection-missing'

/** Structured, non-localized facts accompanying an unavailable reason. */
export interface TierFailureDetail {
  readonly provider?: string
  readonly model?: string
  readonly effort?: string
  /** Providers that advertise the model when a provider-less target is ambiguous. */
  readonly providers?: readonly string[]
}

/** One usable tier after intersecting its target with the live directory. */
export interface TierTargetSuccess {
  readonly ok: true
  readonly tier: TierId
  readonly target: TierTarget
  readonly selection: TierModelSelection
  readonly effort: TierEffortOutcome
  /** Usable tiers with this exact effective selection, including this tier. */
  readonly equivalentTiers: readonly TierId[]
  /** True only when no other usable tier has the same effective selection. */
  readonly distinguishable: boolean
}

/** One tier whose target cannot be honored by the live directory. */
export interface TierTargetFailure {
  readonly ok: false
  readonly tier: TierId
  readonly target?: TierTarget
  readonly reason: TierUnavailableReason
  readonly detail?: TierFailureDetail
}

/** Resolved state of one tier mapping. */
export type TierTargetResolution = TierTargetSuccess | TierTargetFailure

/** All usable tiers that share one effective selection. */
export interface TierOutcome {
  readonly selection: TierModelSelection
  readonly tiers: readonly TierId[]
}

/** Effective workspace plan intersected with one directory snapshot. */
export interface ResolvedTierPlan {
  readonly plan: TierPlan
  readonly tiers: Readonly<Record<TierId, TierTargetResolution>>
  /** Distinct usable effective selections, in tier order of first appearance. */
  readonly outcomes: readonly TierOutcome[]
  readonly distinctSelectionCount: number
  /** True when at least two usable tiers produce the exact same effective selection. */
  readonly capabilityCollapsed: boolean
}

/** Directory and plan inputs shared by plan-level and session-level resolution. */
export interface TierPlanInput {
  readonly directory: TierDirectoryState
  readonly plan: TierPlan
  /**
   * Explicit provider choice used only to break a tie when a target omits its
   * provider and multiple providers advertise the model. It never replaces an
   * explicit provider or a missing model.
   */
  readonly preferredProvider?: string
}

/** Last confirmed session-level choice. Omission means nothing is confirmed yet. */
export type TierConfirmedState =
  | { readonly kind: 'tier'; readonly tier: TierId }
  | { readonly kind: 'custom' }

/** Input for resolving the effective selection of one session. */
export interface TierResolutionInput extends TierPlanInput {
  /** Last confirmed tier or custom state; used for tie-breaking and defaults. */
  readonly confirmed?: TierConfirmedState
  /**
   * Session-pinned provider/model override. A supplied reasoningEffort is an
   * explicit effort choice validated strictly when no projection is present.
   * Without it, a tier position only contributes its requested effort to the
   * pinned model. A real projection always wins over this stale session state.
   */
  readonly pinned?: TierModelSelection | null
  /** Real selection projection observed from the Host/Session, including external /model changes. */
  readonly projection?: TierModelSelection | null
  /** Tier to preview or commit; resolved from the mapping and ignores the current projection. */
  readonly candidateTier?: TierId
}

/** How the effective selection was obtained. */
export type TierResolutionSource = 'tier' | 'pinned' | 'custom'

/** Usable effective selection for the requested state. */
export interface TierResolutionSuccess {
  readonly ok: true
  readonly source: TierResolutionSource
  /** Tier position that supplied the selection or effort intent; null for manual/custom choices. */
  readonly tier: TierId | null
  readonly selection: TierModelSelection
  readonly effort: TierEffortOutcome
  readonly plan: ResolvedTierPlan
}

/** Explicit no-result for a state that cannot produce a valid selection. */
export interface TierResolutionFailure {
  readonly ok: false
  readonly reason: TierUnavailableReason
  readonly source: TierResolutionSource | null
  readonly tier: TierId | null
  readonly selection: null
  /** Last known input selection to keep displaying; never a substitute call. */
  readonly retainedSelection: TierModelSelection | null
  readonly detail?: TierFailureDetail
  readonly plan: ResolvedTierPlan
}

/** Effective session selection or an explicit reason none is available. */
export type TierResolution = TierResolutionSuccess | TierResolutionFailure

interface SelectionValidationSuccess {
  readonly ok: true
  readonly selection: TierModelSelection
  readonly effort: TierEffortOutcome
}

interface SelectionValidationFailure {
  readonly ok: false
  readonly reason: TierUnavailableReason
  readonly detail?: TierFailureDetail
}

type SelectionValidation = SelectionValidationSuccess | SelectionValidationFailure

type PendingTierTarget =
  | {
    readonly ok: true
    readonly tier: TierId
    readonly target: TierTarget
    readonly selection: TierModelSelection
    readonly effort: TierEffortOutcome
  }
  | TierTargetFailure

type PinnedAttempt =
  | {
    readonly ok: true
    readonly tier: TierId | null
    readonly selection: TierModelSelection
    readonly effort: TierEffortOutcome
  }
  | {
    readonly ok: false
    readonly tier: TierId | null
    readonly reason: TierUnavailableReason
    readonly detail?: TierFailureDetail
  }

function copySelection(selection: TierModelSelection): TierModelSelection {
  return {
    provider: selection.provider,
    model: selection.model,
    ...(selection.reasoningEffort === undefined ? {} : { reasoningEffort: selection.reasoningEffort }),
  }
}

function selectionOf(provider: string, model: string, applied: string | undefined): TierModelSelection {
  return {
    provider,
    model,
    ...(applied === undefined ? {} : { reasoningEffort: applied }),
  }
}

function selectionKey(selection: TierModelSelection): string {
  return JSON.stringify([selection.provider, selection.model, selection.reasoningEffort ?? null])
}

function detailOf(value: {
  readonly provider?: string
  readonly model?: string
  readonly reasoningEffort?: string
}): TierFailureDetail {
  return {
    ...(value.provider === undefined ? {} : { provider: value.provider }),
    ...(value.model === undefined ? {} : { model: value.model }),
    ...(value.reasoningEffort === undefined ? {} : { effort: value.reasoningEffort }),
  }
}

function directoryFailureReason(directory: TierDirectoryState): TierUnavailableReason | undefined {
  if (directory.status === 'disconnected') return 'directory-disconnected'
  if (directory.status === 'loading') return 'directory-loading'
  if (directory.status === 'error') return 'directory-error'
  return directory.groups.some(group => group.models.length > 0) ? undefined : 'directory-empty'
}

function invalidTargetDetail(target: TierTarget): TierFailureDetail | undefined {
  if (target.model.trim().length === 0) return detailOf(target)
  if (target.provider !== undefined && target.provider.trim().length === 0) return detailOf(target)
  if (target.reasoningEffort !== undefined && target.reasoningEffort.trim().length === 0) return detailOf(target)
  return undefined
}

type CatalogMatch =
  | { readonly ok: true; readonly provider: string; readonly model: TierCatalogModel }
  | { readonly ok: false; readonly reason: TierUnavailableReason; readonly detail: TierFailureDetail }

function findTargetModel(
  groups: readonly TierProviderGroup[],
  target: TierTarget,
  preferredProvider: string | undefined,
): CatalogMatch {
  if (target.provider !== undefined) {
    const group = groups.find(candidate => candidate.id === target.provider)
    if (group === undefined) {
      return { ok: false, reason: 'provider-not-found', detail: detailOf(target) }
    }
    const model = group.models.find(candidate => candidate.id === target.model)
    if (model === undefined) {
      return { ok: false, reason: 'model-not-found', detail: detailOf(target) }
    }
    return { ok: true, provider: group.id, model }
  }
  const matches: { readonly provider: string; readonly model: TierCatalogModel }[] = []
  for (const group of groups) {
    const model = group.models.find(candidate => candidate.id === target.model)
    if (model !== undefined) matches.push({ provider: group.id, model })
  }
  const only = matches[0]
  if (only === undefined) {
    return { ok: false, reason: 'model-not-found', detail: detailOf(target) }
  }
  if (matches.length === 1) return { ok: true, provider: only.provider, model: only.model }
  if (preferredProvider !== undefined) {
    const preferred = matches.find(match => match.provider === preferredProvider)
    if (preferred !== undefined) return { ok: true, provider: preferred.provider, model: preferred.model }
  }
  return {
    ok: false,
    reason: 'provider-ambiguous',
    detail: { ...detailOf(target), providers: matches.map(match => match.provider) },
  }
}

function advertisedEffortIds(model: TierCatalogModel): readonly string[] {
  return model.reasoning?.efforts.map(effort => effort.id) ?? []
}

function advertisedDefaultEffort(model: TierCatalogModel, effortIds: readonly string[]): string | undefined {
  const defaultEffort = model.reasoning?.defaultEffort
  return defaultEffort !== undefined && effortIds.includes(defaultEffort) ? defaultEffort : undefined
}

function effortForMapping(model: TierCatalogModel, requested: string | undefined): TierEffortOutcome {
  const effortIds = advertisedEffortIds(model)
  const defaultEffort = advertisedDefaultEffort(model, effortIds)
  if (requested !== undefined) {
    if (effortIds.includes(requested)) return { requested, applied: requested, status: 'applied' }
    if (defaultEffort !== undefined) return { requested, applied: defaultEffort, status: 'defaulted' }
    return { requested, status: 'omitted' }
  }
  return defaultEffort === undefined
    ? { status: 'not-requested' }
    : { applied: defaultEffort, status: 'not-requested' }
}

function resolvePendingTier(
  groups: readonly TierProviderGroup[],
  plan: TierPlan,
  tier: TierId,
  preferredProvider: string | undefined,
  directoryReason: TierUnavailableReason | undefined,
): PendingTierTarget {
  const target = plan.selections[tier]
  if (target === undefined) {
    return {
      ok: false,
      tier,
      reason: directoryReason ?? 'tier-mapping-missing',
      ...(directoryReason === undefined ? {} : { detail: {} }),
    }
  }
  if (directoryReason !== undefined) {
    return { ok: false, tier, target, reason: directoryReason, detail: detailOf(target) }
  }
  const invalid = invalidTargetDetail(target)
  if (invalid !== undefined) {
    return { ok: false, tier, target, reason: 'tier-mapping-invalid', detail: invalid }
  }
  const match = findTargetModel(groups, target, preferredProvider)
  if (!match.ok) {
    return { ok: false, tier, target, reason: match.reason, detail: match.detail }
  }
  const effort = effortForMapping(match.model, target.reasoningEffort)
  return {
    ok: true,
    tier,
    target,
    selection: selectionOf(match.provider, match.model.id, effort.applied),
    effort,
  }
}

/**
 * Intersect every configured tier with the live directory.
 * @param input - directory snapshot, workspace plan, and optional provider tie-breaker.
 * @returns per-tier results plus the distinct effective outcomes used to detect collapsed capability.
 */
export function resolveTierPlan(input: TierPlanInput): ResolvedTierPlan {
  const directoryReason = directoryFailureReason(input.directory)
  const groups = input.directory.status === 'ready' ? input.directory.groups : []
  const pending = {} as Record<TierId, PendingTierTarget>
  for (const tier of TIER_IDS) {
    pending[tier] = resolvePendingTier(groups, input.plan, tier, input.preferredProvider, directoryReason)
  }
  const outcomes: { selection: TierModelSelection; tiers: TierId[] }[] = []
  for (const tier of TIER_IDS) {
    const result = pending[tier]
    if (!result.ok) continue
    const key = selectionKey(result.selection)
    const existing = outcomes.find(outcome => selectionKey(outcome.selection) === key)
    if (existing === undefined) {
      outcomes.push({ selection: result.selection, tiers: [tier] })
    } else {
      existing.tiers.push(tier)
    }
  }
  const equivalent = new Map<string, readonly TierId[]>()
  for (const outcome of outcomes) {
    equivalent.set(selectionKey(outcome.selection), outcome.tiers.slice())
  }
  const tiers = {} as Record<TierId, TierTargetResolution>
  for (const tier of TIER_IDS) {
    const result = pending[tier]
    if (!result.ok) {
      tiers[tier] = result
      continue
    }
    const equivalentTiers = equivalent.get(selectionKey(result.selection)) ?? [tier]
    tiers[tier] = {
      ...result,
      equivalentTiers,
      distinguishable: equivalentTiers.length === 1,
    }
  }
  const resolvedOutcomes: readonly TierOutcome[] = outcomes.map(outcome => ({
    selection: outcome.selection,
    tiers: outcome.tiers.slice(),
  }))
  return {
    plan: input.plan,
    tiers,
    outcomes: resolvedOutcomes,
    distinctSelectionCount: resolvedOutcomes.length,
    capabilityCollapsed: resolvedOutcomes.some(outcome => outcome.tiers.length > 1),
  }
}

function resolveAdvertisedSelection(
  groups: readonly TierProviderGroup[],
  selection: TierModelSelection,
): SelectionValidation {
  const group = groups.find(candidate => candidate.id === selection.provider)
  if (group === undefined) {
    return { ok: false, reason: 'provider-not-found', detail: detailOf(selection) }
  }
  const model = group.models.find(candidate => candidate.id === selection.model)
  if (model === undefined) {
    return { ok: false, reason: 'model-not-found', detail: detailOf(selection) }
  }
  const effortIds = advertisedEffortIds(model)
  const requested = selection.reasoningEffort
  if (requested !== undefined) {
    if (!effortIds.includes(requested)) {
      return { ok: false, reason: 'effort-unsupported', detail: detailOf(selection) }
    }
    return {
      ok: true,
      selection: selectionOf(selection.provider, model.id, requested),
      effort: { requested, applied: requested, status: 'applied' },
    }
  }
  const applied = advertisedDefaultEffort(model, effortIds)
  return {
    ok: true,
    selection: selectionOf(selection.provider, model.id, applied),
    effort: applied === undefined
      ? { status: 'not-requested' }
      : { applied, status: 'not-requested' },
  }
}

function attemptPinned(
  groups: readonly TierProviderGroup[],
  plan: TierPlan,
  pinned: TierModelSelection,
  tierIntent: TierId | undefined,
): PinnedAttempt {
  const group = groups.find(candidate => candidate.id === pinned.provider)
  if (group === undefined) {
    return { ok: false, tier: tierIntent ?? null, reason: 'provider-not-found', detail: detailOf(pinned) }
  }
  const model = group.models.find(candidate => candidate.id === pinned.model)
  if (model === undefined) {
    return { ok: false, tier: tierIntent ?? null, reason: 'model-not-found', detail: detailOf(pinned) }
  }
  const effortIds = advertisedEffortIds(model)
  const explicit = pinned.reasoningEffort
  if (explicit !== undefined) {
    if (!effortIds.includes(explicit)) {
      return { ok: false, tier: null, reason: 'effort-unsupported', detail: detailOf(pinned) }
    }
    return {
      ok: true,
      tier: null,
      selection: selectionOf(group.id, model.id, explicit),
      effort: { requested: explicit, applied: explicit, status: 'applied' },
    }
  }
  const desired = tierIntent === undefined ? undefined : plan.selections[tierIntent]?.reasoningEffort
  if (desired !== undefined) {
    if (!effortIds.includes(desired)) {
      return {
        ok: false,
        tier: tierIntent ?? null,
        reason: 'effort-unsupported',
        detail: { provider: group.id, model: model.id, effort: desired },
      }
    }
    return {
      ok: true,
      tier: tierIntent ?? null,
      selection: selectionOf(group.id, model.id, desired),
      effort: { requested: desired, applied: desired, status: 'applied' },
    }
  }
  const applied = advertisedDefaultEffort(model, effortIds)
  return {
    ok: true,
    tier: tierIntent ?? null,
    selection: selectionOf(group.id, model.id, applied),
    effort: applied === undefined
      ? { status: 'not-requested' }
      : { applied, status: 'not-requested' },
  }
}

function failure(
  plan: ResolvedTierPlan,
  reason: TierUnavailableReason,
  source: TierResolutionSource | null,
  tier: TierId | null,
  retainedSelection: TierModelSelection | null,
  detail?: TierFailureDetail,
): TierResolutionFailure {
  return {
    ok: false,
    reason,
    source,
    tier,
    selection: null,
    retainedSelection,
    plan,
    ...(detail === undefined ? {} : { detail }),
  }
}

function success(
  plan: ResolvedTierPlan,
  source: TierResolutionSource,
  tier: TierId | null,
  selection: TierModelSelection,
  effort: TierEffortOutcome,
): TierResolutionSuccess {
  return { ok: true, source, tier, selection, effort, plan }
}

/**
 * Resolve the effective selection for one session state.
 *
 * Priority is: an explicit candidate tier, then the real Host projection, then
 * a pinned provider/model and its effort choice, then the tier mapping, then
 * only the reasoning efforts the live model advertises. A projection wins over
 * stale UI state, including a stale pinned effort, and is reverse-looked-up
 * across tiers; ambiguity keeps the confirmed tier only when it is one of the
 * matching tiers, otherwise the state is custom. Unsupported mapping efforts
 * fall back to the advertised default or are omitted and reported; explicit
 * pinned/custom efforts are never silently substituted.
 * @param input - directory, plan, confirmed state, pinned override, projection, or candidate tier.
 * @returns a valid effective selection with effort provenance, or an explicit unavailable reason.
 */
export function resolveTier(input: TierResolutionInput): TierResolution {
  const plan = resolveTierPlan(input)
  const directory = input.directory
  const confirmed = input.confirmed
  const pinned = input.pinned ?? null
  const projection = input.projection ?? null
  const candidateTier = input.candidateTier
  const retained = projection !== null
    ? copySelection(projection)
    : pinned !== null ? copySelection(pinned) : null

  if (directory.status !== 'ready') {
    const reason: TierUnavailableReason = directory.status === 'disconnected'
      ? 'directory-disconnected'
      : directory.status === 'loading' ? 'directory-loading' : 'directory-error'
    const tier = candidateTier ?? (confirmed?.kind === 'tier' ? confirmed.tier : null)
    return failure(plan, reason, null, tier, retained)
  }
  if (!directory.groups.some(group => group.models.length > 0)) {
    const tier = candidateTier ?? (confirmed?.kind === 'tier' ? confirmed.tier : null)
    return failure(plan, 'directory-empty', null, tier, retained)
  }

  if (candidateTier !== undefined) {
    if (pinned !== null) {
      const attempt = attemptPinned(directory.groups, input.plan, pinned, candidateTier)
      if (!attempt.ok) {
        return failure(plan, attempt.reason, 'pinned', attempt.tier, retained, attempt.detail)
      }
      return success(plan, 'pinned', attempt.tier, attempt.selection, attempt.effort)
    }
    const binding = plan.tiers[candidateTier]
    if (!binding.ok) {
      return failure(plan, binding.reason, 'tier', candidateTier, retained, binding.detail)
    }
    return success(plan, 'tier', candidateTier, binding.selection, binding.effort)
  }

  if (projection !== null) {
    const validated = resolveAdvertisedSelection(directory.groups, projection)
    if (!validated.ok) {
      return failure(plan, validated.reason, null, null, copySelection(projection), validated.detail)
    }
    if (pinned !== null && projection.provider === pinned.provider && projection.model === pinned.model) {
      return success(plan, 'pinned', null, validated.selection, validated.effort)
    }
    const matches: TierId[] = []
    for (const tier of TIER_IDS) {
      const binding = plan.tiers[tier]
      if (binding.ok && selectionKey(binding.selection) === selectionKey(validated.selection)) {
        matches.push(tier)
      }
    }
    if (matches.length > 0) {
      let chosen: TierId | null = null
      if (confirmed?.kind === 'tier' && matches.includes(confirmed.tier)) chosen = confirmed.tier
      else if (matches.length === 1) chosen = matches[0] ?? null
      if (chosen !== null) {
        const binding = plan.tiers[chosen]
        if (binding.ok) return success(plan, 'tier', chosen, validated.selection, binding.effort)
      }
    }
    return success(plan, 'custom', null, validated.selection, validated.effort)
  }

  if (pinned !== null && pinned.reasoningEffort !== undefined) {
    const attempt = attemptPinned(directory.groups, input.plan, pinned, undefined)
    if (!attempt.ok) {
      return failure(plan, attempt.reason, 'pinned', attempt.tier, retained, attempt.detail)
    }
    return success(plan, 'pinned', attempt.tier, attempt.selection, attempt.effort)
  }

  if (pinned !== null) {
    const tierIntent = confirmed?.kind === 'tier'
      ? confirmed.tier
      : confirmed === undefined ? input.plan.defaultTier : undefined
    const attempt = attemptPinned(directory.groups, input.plan, pinned, tierIntent)
    if (!attempt.ok) {
      return failure(plan, attempt.reason, 'pinned', attempt.tier, copySelection(pinned), attempt.detail)
    }
    return success(plan, 'pinned', attempt.tier, attempt.selection, attempt.effort)
  }

  if (confirmed?.kind === 'custom') {
    return failure(plan, 'custom-selection-missing', 'custom', null, null)
  }
  const tier = confirmed?.kind === 'tier' ? confirmed.tier : input.plan.defaultTier
  const binding = plan.tiers[tier]
  if (!binding.ok) {
    return failure(plan, binding.reason, 'tier', tier, null, binding.detail)
  }
  return success(plan, 'tier', tier, binding.selection, binding.effort)
}
