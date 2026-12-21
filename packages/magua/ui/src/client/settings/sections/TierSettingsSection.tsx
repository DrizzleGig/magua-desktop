/** Settings › workspace tier plan: default tier, mapping summary, and recommended restore. */
import { useEffect, useId, useState } from 'react'
import type { WritingBudgetStatus } from '@magua/api-novel/types'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'
import { TIER_IDS, restoreRecommendedTierPlan, type TierId, type TierPlan } from '../../models/tier-resolver.ts'
import type { TierPlanEntry, TierPlanErrorCode } from '../../models/tier-plan.ts'

/** One catalog model offered as a tier setting candidate. */
export interface TierSettingsCatalogModel {
  /** Provider-local model ID. */
  readonly id: string
  /** Human-readable name, when supplied by the adapter. */
  readonly name?: string
  /** Reasoning efforts advertised for this exact model. */
  readonly reasoning?: { readonly efforts: readonly { readonly id: string }[] }
}

/** One provider group in the live session model catalog. */
export interface TierSettingsCatalogGroup {
  /** Provider route ID. */
  readonly id: string
  /** Human-readable provider name. */
  readonly name?: string
  /** Successfully loaded catalog models. */
  readonly models: readonly TierSettingsCatalogModel[]
}

/** Catalog projection used by the tier settings destination. */
export interface TierSettingsCatalog {
  /** Successfully loaded provider groups. */
  readonly groups: readonly TierSettingsCatalogGroup[]
  /** Providers whose catalog lookup failed. */
  readonly failures?: readonly { readonly id: string; readonly name?: string; readonly message?: string }[]
}

/** Store operations injected by the client composition for the tier settings destination. */
export interface TierPlanSettings {
  /**
   * Initialize and read one workspace plan from the plugin-owned store.
   * @param workspaceId - owning workspace identity.
   * @returns the current plan entry, or undefined when no entry can be initialized.
   */
  readPlan(workspaceId: string): TierPlanEntry | undefined
  /**
   * Persist one complete plan through the existing verified store.
   * @param plan - next plan to save.
   * @returns null on verified success, otherwise the failing step.
   */
  savePlan(plan: TierPlan): TierPlanErrorCode | null
  /** @returns the current session model catalog, when this composition can read it. */
  loadCatalog?(): Promise<TierSettingsCatalog>
}

/** Minimal workspace row used to choose the tier plan destination. */
export interface TierPlanWorkspace {
  /** DSH workspace identity. */
  readonly workspaceId: string
  /** Canonical workspace directory path. */
  readonly path: string
}

/** Composed props of the settings tiers destination. */
export interface TierSettingsSectionProps {
  readonly t: (key: keyof typeof zh) => string
  readonly settings?: TierPlanSettings | undefined
  readonly useWorkspaces?: (<S>(selector: (snapshot: { readonly items: readonly TierPlanWorkspace[] }) => S) => S) | undefined
  /** Existing settings-page writing budget state. */
  readonly budgetStatus?: WritingBudgetStatus | null | undefined
  /** Current text in the existing writing budget field. */
  readonly budgetDraft?: string | undefined
  /** Whether the existing writing budget save is in flight. */
  readonly budgetBusy?: boolean | undefined
  /** Existing writing budget draft callback; absent compositions hide the control. */
  onBudgetDraftChange?(value: string): void
  /** Existing writing budget save callback. */
  onSaveBudget?(): void
  /** Navigate to the existing connections destination. */
  onOpenConnections?(): void
}

const TIER_LABEL: Readonly<Record<TierId, keyof typeof zh>> = {
  quick: 'tier.label.quick',
  balanced: 'tier.label.balanced',
  deep: 'tier.label.deep',
  review: 'tier.label.review',
}

/**
 * Select the Magua managed workspace's default DSH workspace among projected rows.
 * The managed Host owns exactly one default workspace at `<workspace>/deepseek-harness/default-workspace`.
 * @param items - projected DSH workspaces.
 * @returns the managed default workspace when there is an unambiguous match.
 */
export function selectTierSettingsWorkspace(
  items: readonly TierPlanWorkspace[],
): TierPlanWorkspace | undefined {
  const defaults = items.filter(item => /[\\/]deepseek-harness[\\/]default-workspace$/u.test(item.path))
  return defaults.length === 1 ? defaults[0] : undefined
}

/**
 * Render the workspace-scoped tier settings destination.
 * @param props - locale, optional store operations, and the standard workspace selector hook.
 * @returns the tier settings panel, or an honest unavailable state.
 */
export function TierSettingsSection(props: TierSettingsSectionProps) {
  if (props.settings === undefined || props.useWorkspaces === undefined) {
    return <p className={css.note} role="status">{props.t('settings.tiers.unavailable')}</p>
  }
  return (
    <TierSettingsWithWorkspaces
      {...props}
      settings={props.settings}
      useWorkspaces={props.useWorkspaces}
    />
  )
}

interface TierSettingsWithWorkspacesProps
  extends Omit<TierSettingsSectionProps, 'settings' | 'useWorkspaces'> {
  readonly settings: TierPlanSettings
  readonly useWorkspaces: NonNullable<TierSettingsSectionProps['useWorkspaces']>
}

type TierSettingsNotice = 'idle' | 'saved' | 'save-failed' | 'restored' | 'invalid' | 'mismatch'
type TierSettingsCatalogState = 'idle' | 'loading' | 'ready' | 'failed'

function TierSettingsWithWorkspaces(props: TierSettingsWithWorkspacesProps) {
  const {
    t, settings, useWorkspaces, budgetStatus = null, budgetDraft = '', budgetBusy = false,
    onBudgetDraftChange, onSaveBudget, onOpenConnections,
  } = props
  const items = useWorkspaces(snapshot => snapshot.items)
  const workspace = selectTierSettingsWorkspace(items)
  const workspaceId = workspace?.workspaceId
  const [entry, setEntry] = useState<TierPlanEntry | null>(null)
  const [draft, setDraft] = useState<TierPlan | null>(null)
  const [notice, setNotice] = useState<TierSettingsNotice>('idle')
  const [catalog, setCatalog] = useState<TierSettingsCatalog | null>(null)
  const [catalogState, setCatalogState] = useState<TierSettingsCatalogState>('idle')
  const listId = useId()

  useEffect(() => {
    setNotice('idle')
    if (workspaceId === undefined) {
      setEntry(null)
      setDraft(null)
      return
    }
    const next = settings.readPlan(workspaceId)
    setEntry(next ?? null)
    setDraft(next === undefined ? null : next.plan)
  }, [workspaceId, settings])

  useEffect(() => {
    let live = true
    if (workspaceId === undefined || settings.loadCatalog === undefined) {
      setCatalog(null)
      setCatalogState('idle')
      return
    }
    setCatalogState('loading')
    void settings.loadCatalog().then((next) => {
      if (!live) return
      setCatalog(next)
      setCatalogState('ready')
    }, () => {
      if (!live) return
      setCatalog(null)
      setCatalogState('failed')
    })
    return () => { live = false }
  }, [workspaceId, settings])

  if (workspaceId === undefined) {
    return <p className={css.note} role="status">{t('settings.tiers.unavailable')}</p>
  }
  if (entry === null || draft === null) {
    return <p className={css.note} role="status">{t('settings.tiers.loading')}</p>
  }

  const changed = JSON.stringify(draft) !== JSON.stringify(entry.plan)
  const restore = (): void => {
    setDraft(restoreRecommendedTierPlan({ workspaceId }))
    setNotice('restored')
  }
  const updateMapping = (tier: TierId, field: 'provider' | 'model' | 'reasoningEffort', raw: string): void => {
    const previous = draft.selections[tier] ?? { model: '' }
    const target: { provider?: string; model: string; reasoningEffort?: string } = { ...previous }
    const value = raw.trim()
    if (field === 'provider') {
      if (value === '') delete target.provider
      else target.provider = value
    } else if (field === 'reasoningEffort') {
      if (value === '') delete target.reasoningEffort
      else target.reasoningEffort = value
    } else {
      target.model = value
    }
    setDraft({ ...draft, selections: { ...draft.selections, [tier]: target } })
    setNotice('idle')
  }
  const providers = catalog?.groups ?? []
  const catalogIncomplete = catalogState === 'ready' && (catalog?.failures?.length ?? 0) > 0
  const modelCandidates = (tier: TierId): TierSettingsCatalogModel[] => {
    const target = draft.selections[tier]
    const seen = new Set<string>()
    return providers
      .filter(group => target?.provider === undefined || group.id === target.provider)
      .flatMap(group => group.models)
      .filter((model) => {
        if (seen.has(model.id)) return false
        seen.add(model.id)
        return true
      })
  }
  const effortCandidates = (tier: TierId): string[] => {
    const target = draft.selections[tier]
    const efforts = new Set<string>()
    for (const group of providers) {
      if (target?.provider !== undefined && group.id !== target.provider) continue
      for (const model of group.models) {
        if (model.id !== target?.model) continue
        for (const effort of model.reasoning?.efforts ?? []) efforts.add(effort.id)
      }
    }
    return [...efforts]
  }
  const catalogMismatch = (plan: TierPlan): boolean => {
    if (catalog === null || catalogState !== 'ready' || catalogIncomplete) return false
    for (const tier of TIER_IDS) {
      const target = plan.selections[tier]
      if (target === undefined) continue
      const matches = providers
        .filter(group => target.provider === undefined || group.id === target.provider)
        .flatMap(group => group.models)
        .filter(model => model.id === target.model)
      if (matches.length === 0) return true
      if (target.reasoningEffort !== undefined
        && !matches.some(model => model.reasoning?.efforts.some(effort => effort.id === target.reasoningEffort))) {
        return true
      }
    }
    return false
  }
  const save = (): void => {
    if (TIER_IDS.some(tier => (draft.selections[tier]?.model.trim() ?? '') === '')) {
      setNotice('invalid')
      return
    }
    if (catalogMismatch(draft)) {
      setNotice('mismatch')
      return
    }
    const error = settings.savePlan(draft)
    const refreshed = settings.readPlan(workspaceId)
    setEntry(refreshed ?? null)
    setDraft(refreshed === undefined ? null : refreshed.plan)
    setNotice(error === null ? 'saved' : error === 'invalid' ? 'invalid' : 'save-failed')
  }
  return (
    <div className={css.field}>
      <p className={css.note}>{t('settings.tiers.scope')}</p>
      {entry.error !== null && <p className={css.errorText} role="alert">{t('tier.plan.error.read')}</p>}
      <label className={css.field}>
        <span className={css.fieldLabel}>{t('settings.tiers.defaultTier')}</span>
        <select
          className={css.select}
          value={draft.defaultTier}
          onChange={(event) => {
            setDraft({ ...draft, defaultTier: event.target.value as TierId })
            setNotice('idle')
          }}
        >
          {TIER_IDS.map(tier => (
            <option key={tier} value={tier}>{t(TIER_LABEL[tier])}</option>
          ))}
        </select>
      </label>
      <p className={css.fieldLabel}>{t('settings.tiers.mapping')}</p>
      <p className={css.note}>{t('settings.tiers.mappingHint')}</p>
      {catalogState === 'loading' && <p className={css.note} role="status">{t('settings.tiers.catalogLoading')}</p>}
      {(catalogState === 'failed' || catalogIncomplete) && (
        <p className={css.errorText} role="alert">{t('settings.tiers.catalogUnavailable')}</p>
      )}
      <datalist id={`${listId}-providers`}>
        {providers.map(group => <option key={group.id} value={group.id} />)}
      </datalist>
      <ul className={css.tierMapping} aria-label={t('settings.tiers.mapping')}>
        {TIER_IDS.map((tier) => {
          const target = draft.selections[tier]
          return (
            <li key={tier} className={css.tierMappingRow}>
              <strong className={css.fieldLabel}>{t(TIER_LABEL[tier])}</strong>
              <div className={css.tierMappingFields}>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('settings.tiers.provider')}</span>
                  <input
                    className={css.tierMappingInput}
                    value={target?.provider ?? ''}
                    list={catalog === null ? undefined : `${listId}-providers`}
                    onChange={(event) => { updateMapping(tier, 'provider', event.target.value) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('settings.tiers.model')}</span>
                  <input
                    className={css.tierMappingInput}
                    value={target?.model ?? ''}
                    list={catalog === null ? undefined : `${listId}-models-${tier}`}
                    onChange={(event) => { updateMapping(tier, 'model', event.target.value) }}
                  />
                </label>
                <label className={css.field}>
                  <span className={css.fieldLabel}>{t('settings.tiers.effort')}</span>
                  <input
                    className={css.tierMappingInput}
                    value={target?.reasoningEffort ?? ''}
                    list={catalog === null ? undefined : `${listId}-efforts-${tier}`}
                    onChange={(event) => { updateMapping(tier, 'reasoningEffort', event.target.value) }}
                  />
                </label>
              </div>
              <datalist id={`${listId}-models-${tier}`}>
                {modelCandidates(tier).map(model => <option key={model.id} value={model.id} />)}
              </datalist>
              <datalist id={`${listId}-efforts-${tier}`}>
                {effortCandidates(tier).map(effort => <option key={effort} value={effort} />)}
              </datalist>
            </li>
          )
        })}
      </ul>
      <div className={css.statusRow}>
        <button
          type="button"
          className={css.button}
          disabled={!changed}
          onClick={save}
        >
          {t('settings.tiers.save')}
        </button>
        <button type="button" className={css.secondary} onClick={restore}>
          {t('settings.tiers.restoreRecommended')}
        </button>
        {onOpenConnections !== undefined && (
          <button type="button" className={css.secondary} onClick={onOpenConnections}>
            {t('settings.tiers.manageConnections')}
          </button>
        )}
      </div>
      {onBudgetDraftChange !== undefined && onSaveBudget !== undefined && (
        <div className={css.modelCard}>
          <span className={css.fieldLabel}>{t('settings.writingBudget')}</span>
          <p className={css.note}>
            {budgetStatus === null
              ? t('settings.writingBudgetLoading')
              : t('settings.writingBudgetUsed')
                .replace('{used}', String(budgetStatus.used))
                .replace('{limit}', budgetStatus.limit === 0 ? t('settings.writingBudgetUnlimited') : String(budgetStatus.limit))}
          </p>
          <div className={css.keyRow}>
            <input
              className={css.input}
              type="number"
              min={0}
              step={1000}
              value={budgetDraft}
              aria-label={t('settings.writingBudgetPlaceholder')}
              placeholder={t('settings.writingBudgetPlaceholder')}
              onChange={(event) => { onBudgetDraftChange(event.target.value) }}
            />
            <button
              type="button"
              className={css.button}
              disabled={budgetBusy || budgetDraft.trim() === ''}
              onClick={onSaveBudget}
            >
              {t('settings.writingBudgetSave')}
            </button>
          </div>
        </div>
      )}
      {notice === 'invalid' && <p className={css.errorText} role="alert">{t('settings.tiers.invalid')}</p>}
      {notice === 'mismatch' && <p className={css.errorText} role="alert">{t('settings.tiers.catalogMismatch')}</p>}
      {notice === 'saved' && <p className={css.note} role="status">{t('settings.tiers.saved')}</p>}
      {notice === 'save-failed' && <p className={css.errorText} role="alert">{t('tier.plan.error.write')}</p>}
      {notice === 'restored' && <p className={css.note} role="status">{t('settings.tiers.restoredDraft')}</p>}
    </div>
  )
}
