import { describe, expect, it } from 'vitest'
import {
  RECOMMENDED_DEFAULT_TIER,
  RECOMMENDED_TIER_TARGETS,
  TIER_IDS,
  createDefaultTierPlan,
  resolveTier,
  resolveTierPlan,
  restoreRecommendedTierPlan,
  type TierCatalogModel,
  type TierDirectoryState,
  type TierModelSelection,
  type TierPlan,
  type TierProviderGroup,
  type TierReasoning,
  type TierResolution,
  type TierResolutionFailure,
  type TierResolutionInput,
  type TierResolutionSuccess,
  type TierTargetResolution,
  type TierTargetSuccess,
  type TierUnavailableReason,
} from '../src/client/models/tier-resolver.ts'

const ALL_EFFORTS = ['off', 'low', 'high', 'max'] as const
const OFFICIAL = 'deepseek-official'
const ACCOUNT = 'deepseek-account'

interface ModelOptions {
  readonly efforts?: readonly string[] | null
  readonly defaultEffort?: string | null
}

function reasoningOf(efforts: readonly string[], defaultEffort: string | null | undefined): TierReasoning {
  return {
    efforts: efforts.map(id => ({ id })),
    ...(defaultEffort === undefined || defaultEffort === null ? {} : { defaultEffort }),
  }
}

function model(id: string, options: ModelOptions = {}): TierCatalogModel {
  if (options.efforts === null) return { id }
  const efforts = options.efforts ?? ALL_EFFORTS
  const defaultEffort = options.defaultEffort === undefined ? 'high' : options.defaultEffort
  return { id, reasoning: reasoningOf(efforts, defaultEffort) }
}

function provider(
  id: string = OFFICIAL,
  models: readonly TierCatalogModel[] = [model('deepseek-flash'), model('deepseek-v4-pro')],
): TierProviderGroup {
  return { id, models }
}

function ready(groups: readonly TierProviderGroup[] = [provider()]): TierDirectoryState {
  return { status: 'ready', groups }
}

function sel(providerId: string, modelId: string, effort?: string): TierModelSelection {
  return {
    provider: providerId,
    model: modelId,
    ...(effort === undefined ? {} : { reasoningEffort: effort }),
  }
}

function expectOk(resolution: TierResolution): asserts resolution is TierResolutionSuccess {
  expect(resolution.ok).toBe(true)
  if (!resolution.ok) throw new Error(`expected a usable resolution, got ${resolution.reason}`)
}

function expectFailure(resolution: TierResolution): asserts resolution is TierResolutionFailure {
  expect(resolution.ok).toBe(false)
  if (resolution.ok) throw new Error('expected an unavailable resolution')
}

function expectTargetOk(resolution: TierTargetResolution): asserts resolution is TierTargetSuccess {
  expect(resolution.ok).toBe(true)
  if (!resolution.ok) throw new Error(`expected usable tier, got ${resolution.reason}`)
}

describe('tier plan defaults and restore', () => {
  it('exposes the four recommended serializable tiers with fresh nested targets', () => {
    const plan = createDefaultTierPlan('ws-novel')
    expect(plan).toEqual({
      version: 1,
      workspaceId: 'ws-novel',
      defaultTier: 'balanced',
      selections: {
        quick: { model: 'deepseek-flash', reasoningEffort: 'off' },
        balanced: { model: 'deepseek-flash', reasoningEffort: 'low' },
        deep: { model: 'deepseek-v4-pro', reasoningEffort: 'high' },
        review: { model: 'deepseek-v4-pro', reasoningEffort: 'max' },
      },
    })
    expect(RECOMMENDED_DEFAULT_TIER).toBe('balanced')
    expect(Object.keys(plan.selections)).toEqual([...TIER_IDS])
    expect(JSON.parse(JSON.stringify(plan))).toEqual(plan)
    expect(plan.selections).not.toBe(RECOMMENDED_TIER_TARGETS)
    expect(plan.selections.quick).not.toBe(RECOMMENDED_TIER_TARGETS.quick)
    const second = createDefaultTierPlan('ws-novel')
    expect(second).toEqual(plan)
    expect(second.selections).not.toBe(plan.selections)
    expect(second.selections.quick).not.toBe(plan.selections.quick)
  })

  it('accepts an explicit default tier for a new workspace plan', () => {
    expect(createDefaultTierPlan('ws-fanfic', 'review').defaultTier).toBe('review')
    expect(createDefaultTierPlan('ws-fanfic', 'review').selections).toEqual(createDefaultTierPlan('ws-novel').selections)
  })

  it('restores recommended mappings for the same workspace without mutating the given plan', () => {
    const modified: TierPlan = {
      version: 1,
      workspaceId: 'ws-fanfic',
      defaultTier: 'review',
      selections: {
        quick: { provider: OFFICIAL, model: 'deepseek-v4-pro', reasoningEffort: 'max' },
        deep: { model: 'removed-model' },
      },
    }
    const snapshot = JSON.stringify(modified)
    const restored = restoreRecommendedTierPlan(modified)
    expect(JSON.stringify(modified)).toBe(snapshot)
    expect(restored).toEqual(createDefaultTierPlan('ws-fanfic'))
    expect(restored.workspaceId).toBe('ws-fanfic')
    expect(restored.defaultTier).toBe('balanced')
    expect(restored.selections).not.toBe(modified.selections)
    expect(restored.selections.quick).not.toBe(modified.selections.quick)
    expect(restored.selections.quick).toEqual({ model: 'deepseek-flash', reasoningEffort: 'off' })
    expect(restored.selections.deep).toEqual({ model: 'deepseek-v4-pro', reasoningEffort: 'high' })
    expect(restored.selections.deep).not.toBe(RECOMMENDED_TIER_TARGETS.deep)
    const second = restoreRecommendedTierPlan(modified)
    expect(second).toEqual(restored)
    expect(second).not.toBe(restored)
    expect(second.selections.quick).not.toBe(restored.selections.quick)
  })
})

describe('four-tier resolution against the live directory', () => {
  it('resolves recommended models and requested efforts from advertised directory facts', () => {
    const directory = ready()
    const plan = createDefaultTierPlan('ws-novel')
    const resolved = resolveTierPlan({ directory, plan })
    expect(resolved.tiers.quick).toMatchObject({
      ok: true,
      tier: 'quick',
      target: { model: 'deepseek-flash', reasoningEffort: 'off' },
      selection: sel(OFFICIAL, 'deepseek-flash', 'off'),
      effort: { requested: 'off', applied: 'off', status: 'applied' },
      equivalentTiers: ['quick'],
      distinguishable: true,
    })
    expect(resolved.tiers.balanced).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash', 'low'),
      effort: { requested: 'low', applied: 'low', status: 'applied' },
      equivalentTiers: ['balanced'],
      distinguishable: true,
    })
    expect(resolved.tiers.deep).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro', 'high'),
      effort: { requested: 'high', applied: 'high', status: 'applied' },
      equivalentTiers: ['deep'],
      distinguishable: true,
    })
    expect(resolved.tiers.review).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro', 'max'),
      effort: { requested: 'max', applied: 'max', status: 'applied' },
      equivalentTiers: ['review'],
      distinguishable: true,
    })
    expect(resolved.outcomes.map(outcome => outcome.tiers)).toEqual([['quick'], ['balanced'], ['deep'], ['review']])
    expect(resolved.distinctSelectionCount).toBe(4)
    expect(resolved.capabilityCollapsed).toBe(false)

    const byDefault = resolveTier({ directory, plan })
    expectOk(byDefault)
    expect(byDefault.source).toBe('tier')
    expect(byDefault.tier).toBe('balanced')
    expect(byDefault.selection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'low'))
    expect(byDefault.effort).toEqual({ requested: 'low', applied: 'low', status: 'applied' })
    expect(byDefault.plan).toEqual(resolved)

    const confirmedQuick = resolveTier({ directory, plan, confirmed: { kind: 'tier', tier: 'quick' } })
    expectOk(confirmedQuick)
    expect(confirmedQuick.tier).toBe('quick')
    expect(confirmedQuick.selection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'off'))

    const configuredDeepDefault = resolveTier({
      directory,
      plan: createDefaultTierPlan('ws-novel', 'deep'),
      confirmed: { kind: 'tier', tier: 'balanced' },
    })
    expectOk(configuredDeepDefault)
    expect(configuredDeepDefault.tier).toBe('balanced')
    expect(configuredDeepDefault.selection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'low'))
  })

  it('uses the live provider ids and fails rather than matching renamed models', () => {
    const directory = ready([provider('acme-routes', [
      model('deepseek-flash', { efforts: ['off', 'low'], defaultEffort: 'low' }),
      model('deepseek-v4-pro', { efforts: ['high', 'max'], defaultEffort: 'high' }),
    ])])
    const resolved = resolveTierPlan({ directory, plan: createDefaultTierPlan('ws-novel') })
    for (const tier of TIER_IDS) {
      const binding = resolved.tiers[tier]
      expectTargetOk(binding)
      expect(binding.selection.provider).toBe('acme-routes')
    }
    expect(resolved.tiers.quick).toMatchObject({ ok: true, selection: sel('acme-routes', 'deepseek-flash', 'off') })
    expect(resolved.tiers.review).toMatchObject({ ok: true, selection: sel('acme-routes', 'deepseek-v4-pro', 'max') })

    const renamed = ready([provider('acme-routes', [
      model('acme-fast', { efforts: ['off'], defaultEffort: 'off' }),
      model('acme-pro', { efforts: ['high'], defaultEffort: 'high' }),
    ])])
    const missing = resolveTierPlan({ directory: renamed, plan: createDefaultTierPlan('ws-novel') })
    for (const tier of TIER_IDS) {
      expect(missing.tiers[tier]).toMatchObject({ ok: false, tier, reason: 'model-not-found' })
    }
    expect(missing.outcomes).toEqual([])
    expect(missing.distinctSelectionCount).toBe(0)
    expect(missing.capabilityCollapsed).toBe(false)
  })
})

describe('directory reasoning capabilities', () => {
  it('applies only advertised efforts and reports collapsed tiers instead of claiming four capabilities', () => {
    const directory = ready([provider(OFFICIAL, [
      model('deepseek-flash', { efforts: ['off'], defaultEffort: 'off' }),
      model('deepseek-v4-pro', { efforts: ['off'], defaultEffort: 'off' }),
    ])])
    const resolved = resolveTierPlan({ directory, plan: createDefaultTierPlan('ws-novel') })
    expect(resolved.tiers.quick).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash', 'off'),
      effort: { requested: 'off', applied: 'off', status: 'applied' },
      equivalentTiers: ['quick', 'balanced'],
      distinguishable: false,
    })
    expect(resolved.tiers.balanced).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash', 'off'),
      effort: { requested: 'low', applied: 'off', status: 'defaulted' },
      equivalentTiers: ['quick', 'balanced'],
      distinguishable: false,
    })
    expect(resolved.tiers.deep).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro', 'off'),
      effort: { requested: 'high', applied: 'off', status: 'defaulted' },
      equivalentTiers: ['deep', 'review'],
      distinguishable: false,
    })
    expect(resolved.tiers.review).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro', 'off'),
      effort: { requested: 'max', applied: 'off', status: 'defaulted' },
      equivalentTiers: ['deep', 'review'],
      distinguishable: false,
    })
    expect(resolved.outcomes).toEqual([
      { selection: sel(OFFICIAL, 'deepseek-flash', 'off'), tiers: ['quick', 'balanced'] },
      { selection: sel(OFFICIAL, 'deepseek-v4-pro', 'off'), tiers: ['deep', 'review'] },
    ])
    expect(resolved.distinctSelectionCount).toBe(2)
    expect(resolved.capabilityCollapsed).toBe(true)
  })

  it('omits reasoning effort when models advertise no reasoning metadata and rejects explicit effort on them', () => {
    const directory = ready([provider(OFFICIAL, [
      model('deepseek-flash', { efforts: null }),
      model('deepseek-v4-pro', { efforts: null }),
    ])])
    const plan = createDefaultTierPlan('ws-novel')
    const resolved = resolveTierPlan({ directory, plan })
    expect(resolved.tiers.quick).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash'),
      effort: { requested: 'off', status: 'omitted' },
      equivalentTiers: ['quick', 'balanced'],
      distinguishable: false,
    })
    const quick = resolved.tiers.quick
    expectTargetOk(quick)
    expect('reasoningEffort' in quick.selection).toBe(false)
    expect(resolved.tiers.balanced).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash'),
      effort: { requested: 'low', status: 'omitted' },
    })
    expect(resolved.tiers.deep).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro'),
      effort: { requested: 'high', status: 'omitted' },
      equivalentTiers: ['deep', 'review'],
    })
    expect(resolved.tiers.review).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro'),
      effort: { requested: 'max', status: 'omitted' },
    })
    expect(resolved.distinctSelectionCount).toBe(2)
    expect(resolved.capabilityCollapsed).toBe(true)

    const pinned = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'custom' },
      pinned: sel(OFFICIAL, 'deepseek-flash', 'low'),
    })
    expectFailure(pinned)
    expect(pinned.reason).toBe('effort-unsupported')
    expect(pinned.source).toBe('pinned')
    expect(pinned.retainedSelection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'low'))
  })

  it('omits an unavailable requested effort when no advertised default exists', () => {
    const directory = ready([provider(OFFICIAL, [
      model('deepseek-flash', { efforts: ['low'], defaultEffort: null }),
      model('deepseek-v4-pro', { efforts: ['high'], defaultEffort: null }),
    ])])
    const resolved = resolveTierPlan({ directory, plan: createDefaultTierPlan('ws-novel') })
    expect(resolved.tiers.quick).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash'),
      effort: { requested: 'off', status: 'omitted' },
    })
    expect(resolved.tiers.balanced).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-flash', 'low'),
      effort: { requested: 'low', applied: 'low', status: 'applied' },
    })
    expect(resolved.tiers.deep).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro', 'high'),
      effort: { requested: 'high', applied: 'high', status: 'applied' },
    })
    expect(resolved.tiers.review).toMatchObject({
      ok: true,
      selection: sel(OFFICIAL, 'deepseek-v4-pro'),
      effort: { requested: 'max', status: 'omitted' },
    })
    expect(resolved.outcomes.map(outcome => outcome.tiers)).toEqual([['quick'], ['balanced'], ['deep'], ['review']])
    expect(resolved.distinctSelectionCount).toBe(4)
    expect(resolved.capabilityCollapsed).toBe(false)
  })
})

describe('provider binding and mapping compatibility', () => {
  it('reports provider ambiguity instead of silently choosing one, unless the caller names a provider tie-breaker', () => {
    const directory = ready([provider(ACCOUNT), provider(OFFICIAL)])
    const plan = createDefaultTierPlan('ws-novel')
    const unresolved = resolveTierPlan({ directory, plan })
    for (const tier of TIER_IDS) {
      expect(unresolved.tiers[tier]).toMatchObject({
        ok: false,
        tier,
        reason: 'provider-ambiguous',
        detail: { providers: [ACCOUNT, OFFICIAL] },
      })
    }
    expect(unresolved.outcomes).toEqual([])
    expect(unresolved.distinctSelectionCount).toBe(0)
    expect(unresolved.capabilityCollapsed).toBe(false)

    const top = resolveTier({ directory, plan })
    expectFailure(top)
    expect(top.reason).toBe('provider-ambiguous')
    expect(top.source).toBe('tier')
    expect(top.tier).toBe('balanced')
    expect(top.detail).toMatchObject({ providers: [ACCOUNT, OFFICIAL], model: 'deepseek-flash' })

    const preferred = resolveTierPlan({ directory, plan, preferredProvider: ACCOUNT })
    expect(preferred.tiers.quick).toMatchObject({ ok: true, selection: sel(ACCOUNT, 'deepseek-flash', 'off') })
    expect(preferred.tiers.review).toMatchObject({ ok: true, selection: sel(ACCOUNT, 'deepseek-v4-pro', 'max') })
    expect(preferred.distinctSelectionCount).toBe(4)

    const unknownPreference = resolveTierPlan({ directory, plan, preferredProvider: 'missing-provider' })
    for (const tier of TIER_IDS) {
      expect(unknownPreference.tiers[tier]).toMatchObject({ ok: false, reason: 'provider-ambiguous' })
    }
  })

  it('never replaces an explicitly mapped provider or a missing mapped model', () => {
    const plan = createDefaultTierPlan('ws-novel')
    const noOfficial = ready([provider(ACCOUNT)])
    const explicitOfficial: TierPlan = {
      ...plan,
      selections: {
        ...plan.selections,
        quick: { provider: OFFICIAL, model: 'deepseek-flash', reasoningEffort: 'off' },
      },
    }
    expect(resolveTierPlan({ directory: noOfficial, plan: explicitOfficial }).tiers.quick).toMatchObject({
      ok: false,
      tier: 'quick',
      reason: 'provider-not-found',
      detail: { provider: OFFICIAL, model: 'deepseek-flash' },
    })
    const result = resolveTier({ directory: noOfficial, plan: explicitOfficial, confirmed: { kind: 'tier', tier: 'quick' } })
    expectFailure(result)
    expect(result.reason).toBe('provider-not-found')
    expect(result.source).toBe('tier')

    const splitDirectory = ready([
      provider(ACCOUNT, [model('deepseek-flash')]),
      provider(OFFICIAL, [model('deepseek-v4-pro')]),
    ])
    const wrongProviderModel: TierPlan = {
      ...plan,
      selections: {
        ...plan.selections,
        quick: { provider: ACCOUNT, model: 'deepseek-v4-pro', reasoningEffort: 'high' },
      },
    }
    expect(resolveTierPlan({ directory: splitDirectory, plan: wrongProviderModel }).tiers.quick).toMatchObject({
      ok: false,
      tier: 'quick',
      reason: 'model-not-found',
      detail: { provider: ACCOUNT, model: 'deepseek-v4-pro' },
    })
  })

  it('reports a missing tier mapping and invalid targets without falling back to another tier', () => {
    const base = createDefaultTierPlan('ws-novel')
    const partial: TierPlan = {
      ...base,
      selections: {
        quick: base.selections.quick!,
        balanced: base.selections.balanced!,
        review: base.selections.review!,
      },
    }
    const directory = ready()
    const resolved = resolveTierPlan({ directory, plan: partial })
    expect(resolved.tiers.deep).toEqual({ ok: false, tier: 'deep', reason: 'tier-mapping-missing' })
    expect(resolved.tiers.review).toMatchObject({ ok: true, selection: sel(OFFICIAL, 'deepseek-v4-pro', 'max') })
    expect(resolved.distinctSelectionCount).toBe(3)
    const missing = resolveTier({ directory, plan: partial, confirmed: { kind: 'tier', tier: 'deep' } })
    expectFailure(missing)
    expect(missing).toMatchObject({ reason: 'tier-mapping-missing', source: 'tier', tier: 'deep', selection: null })

    const invalidEmptyModel: TierPlan = {
      ...base,
      selections: { ...base.selections, quick: { model: '   ', reasoningEffort: 'off' } },
    }
    expect(resolveTierPlan({ directory, plan: invalidEmptyModel }).tiers.quick).toMatchObject({
      ok: false,
      tier: 'quick',
      reason: 'tier-mapping-invalid',
    })
    const invalidEmptyProvider: TierPlan = {
      ...base,
      selections: { ...base.selections, balanced: { provider: ' ', model: 'deepseek-flash', reasoningEffort: 'low' } },
    }
    expect(resolveTierPlan({ directory, plan: invalidEmptyProvider }).tiers.balanced).toMatchObject({
      ok: false,
      tier: 'balanced',
      reason: 'tier-mapping-invalid',
    })
    const invalidEmptyEffort: TierPlan = {
      ...base,
      selections: { ...base.selections, review: { model: 'deepseek-v4-pro', reasoningEffort: '' } },
    }
    expect(resolveTierPlan({ directory, plan: invalidEmptyEffort }).tiers.review).toMatchObject({
      ok: false,
      tier: 'review',
      reason: 'tier-mapping-invalid',
    })
  })
})

describe('directory availability and deleted models', () => {
  it('reports deleted mapped models while keeping unaffected tiers usable', () => {
    const plan = createDefaultTierPlan('ws-novel')
    const directory = ready([provider(OFFICIAL, [model('deepseek-flash')])])
    const resolved = resolveTierPlan({ directory, plan })
    expect(resolved.tiers.quick).toMatchObject({ ok: true, selection: sel(OFFICIAL, 'deepseek-flash', 'off') })
    expect(resolved.tiers.balanced).toMatchObject({ ok: true, selection: sel(OFFICIAL, 'deepseek-flash', 'low') })
    expect(resolved.tiers.deep).toMatchObject({
      ok: false,
      tier: 'deep',
      target: { model: 'deepseek-v4-pro', reasoningEffort: 'high' },
      reason: 'model-not-found',
    })
    expect(resolved.tiers.review).toMatchObject({ ok: false, tier: 'review', reason: 'model-not-found' })
    expect(resolved.outcomes.map(outcome => outcome.tiers)).toEqual([['quick'], ['balanced']])
    expect(resolved.distinctSelectionCount).toBe(2)
    expect(resolved.capabilityCollapsed).toBe(false)

    const deep = resolveTier({ directory, plan, confirmed: { kind: 'tier', tier: 'deep' } })
    expectFailure(deep)
    expect(deep).toMatchObject({ reason: 'model-not-found', source: 'tier', tier: 'deep', selection: null, retainedSelection: null })
    expect(deep.detail).toMatchObject({ model: 'deepseek-v4-pro', effort: 'high' })

    const projection = sel(OFFICIAL, 'deepseek-v4-pro', 'high')
    const actual = resolveTier({ directory, plan, confirmed: { kind: 'tier', tier: 'deep' }, projection })
    expectFailure(actual)
    expect(actual).toMatchObject({ reason: 'model-not-found', source: null, tier: null, selection: null })
    expect(actual.retainedSelection).toEqual(projection)
  })

  it('reports no tier capability for an empty directory or a directory with only unrelated models', () => {
    const plan = createDefaultTierPlan('ws-novel')
    for (const groups of [[], [provider(OFFICIAL, [])]] as const) {
      const directory = ready(groups)
      const resolved = resolveTierPlan({ directory, plan })
      for (const tier of TIER_IDS) {
        expect(resolved.tiers[tier]).toMatchObject({ ok: false, tier, reason: 'directory-empty' })
      }
      expect(resolved.outcomes).toEqual([])
      expect(resolved.distinctSelectionCount).toBe(0)
      expect(resolved.capabilityCollapsed).toBe(false)
      const top = resolveTier({ directory, plan, projection: sel(OFFICIAL, 'deepseek-flash', 'low') })
      expectFailure(top)
      expect(top).toMatchObject({ reason: 'directory-empty', source: null, tier: null, selection: null })
      expect(top.retainedSelection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'low'))
    }

    const unrelated = ready([provider('acme', [model('acme-chat', { efforts: ['off'], defaultEffort: 'off' })])])
    const none = resolveTierPlan({ directory: unrelated, plan })
    for (const tier of TIER_IDS) {
      expect(none.tiers[tier]).toMatchObject({ ok: false, reason: 'model-not-found' })
    }
    expect(none.outcomes).toEqual([])
    const top = resolveTier({ directory: unrelated, plan })
    expectFailure(top)
    expect(top).toMatchObject({ reason: 'model-not-found', source: 'tier', tier: 'balanced', selection: null })
  })

  it('keeps the known projection and plan intact when the directory is not connected, loading, or failed', () => {
    const plan = createDefaultTierPlan('ws-novel')
    const projection = sel(OFFICIAL, 'deepseek-flash', 'low')
    const cases: readonly (readonly [TierDirectoryState, TierUnavailableReason])[] = [
      [{ status: 'disconnected' }, 'directory-disconnected'],
      [{ status: 'loading' }, 'directory-loading'],
      [{ status: 'error' }, 'directory-error'],
    ]
    for (const [directory, reason] of cases) {
      const resolved = resolveTierPlan({ directory, plan })
      for (const tier of TIER_IDS) {
        expect(resolved.tiers[tier]).toMatchObject({ ok: false, tier, reason, target: plan.selections[tier] })
      }
      expect(resolved.outcomes).toEqual([])
      expect(resolved.distinctSelectionCount).toBe(0)
      const top = resolveTier({ directory, plan, confirmed: { kind: 'tier', tier: 'quick' }, projection })
      expectFailure(top)
      expect(top).toMatchObject({ reason, source: null, tier: 'quick', selection: null })
      expect(top.retainedSelection).toEqual(projection)
      expect(top.plan.plan).toEqual(plan)
    }
  })
})

describe('session pinned override', () => {
  const directory = ready()
  const plan = createDefaultTierPlan('ws-novel')

  it('keeps the pinned provider/model and changes only reasoning effort as the tier position changes', () => {
    const pinned = sel(OFFICIAL, 'deepseek-v4-pro')
    const expectations = [
      ['quick', 'off'],
      ['balanced', 'low'],
      ['deep', 'high'],
      ['review', 'max'],
    ] as const
    for (const [tier, effort] of expectations) {
      const result = resolveTier({
        directory,
        plan,
        confirmed: { kind: 'tier', tier },
        pinned,
      })
      expectOk(result)
      expect(result.source).toBe('pinned')
      expect(result.tier).toBe(tier)
      expect(result.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', effort))
      expect(result.effort).toMatchObject({ requested: effort, applied: effort, status: 'applied' })
    }
  })

  it('honours an explicit pinned effort without changing provider/model', () => {
    const low = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro', 'low'),
    })
    expectOk(low)
    expect(low.source).toBe('pinned')
    expect(low.tier).toBeNull()
    expect(low.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'low'))

    const max = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro', 'max'),
    })
    expectOk(max)
    expect(max.source).toBe('pinned')
    expect(max.tier).toBeNull()
    expect(max.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'max'))
    expect(max.selection.provider).toBe(low.selection.provider)
    expect(max.selection.model).toBe(low.selection.model)
  })

  it('rejects an unsupported pinned effort instead of silently substituting another effort', () => {
    const limited = ready([provider(OFFICIAL, [
      model('deepseek-flash', { efforts: ['off', 'low'], defaultEffort: 'low' }),
      model('deepseek-v4-pro', { efforts: ['high', 'max'], defaultEffort: 'high' }),
    ])])
    const pinned = sel(OFFICIAL, 'deepseek-flash')
    const tierDerived = resolveTier({
      directory: limited,
      plan,
      confirmed: { kind: 'tier', tier: 'deep' },
      pinned,
    })
    expectFailure(tierDerived)
    expect(tierDerived).toMatchObject({
      reason: 'effort-unsupported',
      source: 'pinned',
      tier: 'deep',
      selection: null,
      detail: { provider: OFFICIAL, model: 'deepseek-flash', effort: 'high' },
    })
    expect(tierDerived.retainedSelection).toEqual(pinned)

    const explicit = sel(OFFICIAL, 'deepseek-flash', 'max')
    const explicitResult = resolveTier({
      directory: limited,
      plan,
      confirmed: { kind: 'custom' },
      pinned: explicit,
    })
    expectFailure(explicitResult)
    expect(explicitResult).toMatchObject({
      reason: 'effort-unsupported',
      source: 'pinned',
      tier: null,
      selection: null,
      detail: { provider: OFFICIAL, model: 'deepseek-flash', effort: 'max' },
    })
    expect(explicitResult.retainedSelection).toEqual(explicit)
  })

  it('reports a pinned provider/model missing from the directory and keeps it as the retained selection', () => {
    const afterRefresh = ready([provider(OFFICIAL, [model('deepseek-flash')])])
    const pinned = sel(OFFICIAL, 'deepseek-v4-pro', 'high')
    const removedModel = resolveTier({
      directory: afterRefresh,
      plan,
      confirmed: { kind: 'custom' },
      pinned,
    })
    expectFailure(removedModel)
    expect(removedModel).toMatchObject({ reason: 'model-not-found', source: 'pinned', tier: null, selection: null })
    expect(removedModel.retainedSelection).toEqual(pinned)

    const removedProvider = resolveTier({
      directory: afterRefresh,
      plan,
      confirmed: { kind: 'custom' },
      pinned: sel('removed-provider', 'deepseek-flash'),
    })
    expectFailure(removedProvider)
    expect(removedProvider).toMatchObject({ reason: 'provider-not-found', source: 'pinned', selection: null })
    expect(removedProvider.retainedSelection).toEqual(sel('removed-provider', 'deepseek-flash'))
  })

  it('uses an advertised default for a passive pinned custom state and previews a candidate tier at the pinned model', () => {
    const passive = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'custom' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro'),
    })
    expectOk(passive)
    expect(passive.source).toBe('pinned')
    expect(passive.tier).toBeNull()
    expect(passive.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'high'))
    expect(passive.effort).toEqual({ applied: 'high', status: 'not-requested' })

    const preview = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro'),
      projection: sel(OFFICIAL, 'deepseek-flash', 'off'),
      candidateTier: 'review',
    })
    expectOk(preview)
    expect(preview.source).toBe('pinned')
    expect(preview.tier).toBe('review')
    expect(preview.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'max'))
  })
})

describe('projection reconciliation and candidate resolution', () => {
  const directory = ready()
  const plan = createDefaultTierPlan('ws-novel')

  it('reverse-looks up an external /model change from the real projection', () => {
    const changed = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'balanced' },
      projection: sel(OFFICIAL, 'deepseek-flash', 'off'),
    })
    expectOk(changed)
    expect(changed.source).toBe('tier')
    expect(changed.tier).toBe('quick')
    expect(changed.selection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'off'))
    expect(changed.effort).toEqual({ requested: 'off', applied: 'off', status: 'applied' })

    const defaultEffort = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      projection: sel(OFFICIAL, 'deepseek-v4-pro'),
    })
    expectOk(defaultEffort)
    expect(defaultEffort.source).toBe('tier')
    expect(defaultEffort.tier).toBe('deep')
    expect(defaultEffort.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'high'))
  })

  it('shows custom when the actual projection matches no tier mapping', () => {
    const custom = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'deep' },
      projection: sel(OFFICIAL, 'deepseek-v4-pro', 'low'),
    })
    expectOk(custom)
    expect(custom.source).toBe('custom')
    expect(custom.tier).toBeNull()
    expect(custom.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'low'))
    expect(custom.effort).toEqual({ requested: 'low', applied: 'low', status: 'applied' })
  })

  it('lets an external /model projection win when it changes the pinned provider or model', () => {
    const external = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'balanced' },
      pinned: sel(OFFICIAL, 'deepseek-flash'),
      projection: sel(OFFICIAL, 'deepseek-v4-pro', 'max'),
    })
    expectOk(external)
    expect(external.source).toBe('tier')
    expect(external.tier).toBe('review')
    expect(external.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'max'))

    const stillPinned = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'balanced' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro'),
      projection: sel(OFFICIAL, 'deepseek-v4-pro', 'low'),
    })
    expectOk(stillPinned)
    expect(stillPinned.source).toBe('pinned')
    expect(stillPinned.tier).toBeNull()
    expect(stillPinned.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'low'))
  })

  it('lets an external /model effort change win over a stale explicit pinned effort', () => {
    const changedEffort = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'deep' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro', 'high'),
      projection: sel(OFFICIAL, 'deepseek-v4-pro', 'low'),
    })
    expectOk(changedEffort)
    expect(changedEffort.source).toBe('pinned')
    expect(changedEffort.tier).toBeNull()
    expect(changedEffort.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'low'))
    expect(changedEffort.effort).toEqual({ requested: 'low', applied: 'low', status: 'applied' })

    const changedModel = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'review' },
      pinned: sel(OFFICIAL, 'deepseek-v4-pro', 'max'),
      projection: sel(OFFICIAL, 'deepseek-flash', 'off'),
    })
    expectOk(changedModel)
    expect(changedModel.source).toBe('tier')
    expect(changedModel.tier).toBe('quick')
    expect(changedModel.selection).toEqual(sel(OFFICIAL, 'deepseek-flash', 'off'))
  })

  it('rejects invalid projections with explicit reasons and keeps the raw projection', () => {
    const badEffort = sel(OFFICIAL, 'deepseek-v4-pro', 'extreme')
    const effortResult = resolveTier({ directory, plan, projection: badEffort })
    expectFailure(effortResult)
    expect(effortResult).toMatchObject({
      reason: 'effort-unsupported',
      source: null,
      tier: null,
      selection: null,
      detail: { provider: OFFICIAL, model: 'deepseek-v4-pro', effort: 'extreme' },
    })
    expect(effortResult.retainedSelection).toEqual(badEffort)

    const badProvider = sel('gone', 'deepseek-flash', 'off')
    const providerResult = resolveTier({ directory, plan, projection: badProvider })
    expectFailure(providerResult)
    expect(providerResult).toMatchObject({ reason: 'provider-not-found', source: null, tier: null, selection: null })
    expect(providerResult.retainedSelection).toEqual(badProvider)
  })

  it('requires a real projection or pin for an already confirmed custom state', () => {
    const result = resolveTier({ directory, plan, confirmed: { kind: 'custom' } })
    expectFailure(result)
    expect(result).toMatchObject({ reason: 'custom-selection-missing', source: 'custom', tier: null, selection: null })
    expect(result.retainedSelection).toBeNull()
  })

  it('resolves an explicit candidate tier for preview or commit without a stale projection overriding it', () => {
    const preview = resolveTier({
      directory,
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      projection: sel(OFFICIAL, 'deepseek-flash', 'off'),
      candidateTier: 'review',
    })
    expectOk(preview)
    expect(preview.source).toBe('tier')
    expect(preview.tier).toBe('review')
    expect(preview.selection).toEqual(sel(OFFICIAL, 'deepseek-v4-pro', 'max'))
    expect(preview.effort).toEqual({ requested: 'max', applied: 'max', status: 'applied' })

    const staleProjection = sel(OFFICIAL, 'deepseek-flash', 'off')
    const missing = resolveTier({
      directory: ready([provider(OFFICIAL, [model('deepseek-flash')])]),
      plan,
      confirmed: { kind: 'tier', tier: 'quick' },
      projection: staleProjection,
      candidateTier: 'deep',
    })
    expectFailure(missing)
    expect(missing).toMatchObject({ reason: 'model-not-found', source: 'tier', tier: 'deep', selection: null })
    expect(missing.retainedSelection).toEqual(staleProjection)
  })
})

describe('indistinguishable tiers', () => {
  const directory = ready()
  const same = { provider: OFFICIAL, model: 'deepseek-flash', reasoningEffort: 'off' }
  const collapsed: TierPlan = {
    ...createDefaultTierPlan('ws-novel'),
    selections: { quick: same, balanced: same, deep: same, review: same },
  }

  it('groups identical effective selections and marks every tier non-distinguishable', () => {
    const resolved = resolveTierPlan({ directory, plan: collapsed })
    expect(resolved.distinctSelectionCount).toBe(1)
    expect(resolved.capabilityCollapsed).toBe(true)
    expect(resolved.outcomes).toEqual([
      { selection: sel(OFFICIAL, 'deepseek-flash', 'off'), tiers: ['quick', 'balanced', 'deep', 'review'] },
    ])
    for (const tier of TIER_IDS) {
      const target = resolved.tiers[tier]
      expectTargetOk(target)
      expect(target.distinguishable).toBe(false)
      expect(target.equivalentTiers).toEqual([...TIER_IDS])
    }
    const confirmed = resolveTier({ directory, plan: collapsed, confirmed: { kind: 'tier', tier: 'deep' } })
    expectOk(confirmed)
    expect(confirmed.source).toBe('tier')
    expect(confirmed.tier).toBe('deep')
    expect(confirmed.plan.capabilityCollapsed).toBe(true)
    expect(confirmed.plan.distinctSelectionCount).toBe(1)
  })

  it('keeps the last confirmed tier name for an ambiguous projection and otherwise reports custom', () => {
    const projection = sel(OFFICIAL, 'deepseek-flash', 'off')
    const retained = resolveTier({
      directory,
      plan: collapsed,
      confirmed: { kind: 'tier', tier: 'deep' },
      projection,
    })
    expectOk(retained)
    expect(retained.source).toBe('tier')
    expect(retained.tier).toBe('deep')
    expect(retained.selection).toEqual(projection)
    expect(retained.plan).toMatchObject({ capabilityCollapsed: true, distinctSelectionCount: 1 })

    const unknown = resolveTier({ directory, plan: collapsed, projection })
    expectOk(unknown)
    expect(unknown.source).toBe('custom')
    expect(unknown.tier).toBeNull()
    expect(unknown.selection).toEqual(projection)
    expect(unknown.plan.capabilityCollapsed).toBe(true)

    const customConfirmed = resolveTier({
      directory,
      plan: collapsed,
      confirmed: { kind: 'custom' },
      projection,
    })
    expectOk(customConfirmed)
    expect(customConfirmed.source).toBe('custom')
    expect(customConfirmed.tier).toBeNull()
  })
})

describe('purity', () => {
  it('does not mutate inputs and produces deterministic serializable results', () => {
    const input: TierResolutionInput = {
      directory: ready(),
      plan: createDefaultTierPlan('ws-novel'),
      confirmed: { kind: 'tier', tier: 'balanced' },
      projection: sel(OFFICIAL, 'deepseek-v4-pro', 'high'),
    }
    const snapshot = JSON.stringify(input)
    const first = resolveTier(input)
    const second = resolveTier(input)
    expect(JSON.stringify(input)).toBe(snapshot)
    expect(second).toEqual(first)
    expect(JSON.parse(JSON.stringify(first))).toEqual(first)

    const planOnly = resolveTierPlan({ directory: input.directory, plan: input.plan })
    expect(JSON.parse(JSON.stringify(planOnly))).toEqual(planOnly)
    expect(JSON.stringify(input)).toBe(snapshot)
  })
})
