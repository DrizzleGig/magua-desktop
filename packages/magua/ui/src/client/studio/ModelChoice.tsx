/** Model and native effort selectors for non-session workbench actions. */
import { useState } from 'react'
import type { TeamScope, TeamEdit, TeamRequest, TeamBook, SceneAnchor, ScenePreview, SceneReport, SceneRequest, Material } from '@magua/novel-core/types'
import type { ModelSelection, StudioRequest } from '@magua/api-novel/types'
import type { zh } from '../locales.ts'
import { selectTierSettingsWorkspace, type TierPlanSettings, type TierSettingsCatalog, type TierSettingsSectionProps } from '../settings/sections/TierSettingsSection.tsx'
import { resolveTierPlan, TIER_IDS, type ResolvedTierPlan } from '../models/tier-resolver.ts'
import { MaguaIcon } from '../design/MaguaIcon.tsx'
import css from './Studio.module.css'

/** Workbench actions injected by the product composition. */
export interface StudioActions {
  readonly tiers: TierPlanSettings
  openTiers(): void
  consult(input: StudioRequest): Promise<string>
  readonly team?: {
    read(scope: TeamScope): Promise<TeamBook>
    edit(input: TeamEdit): Promise<TeamBook>
    run(request: TeamRequest): Promise<TeamBook>
    cancel(id: string): Promise<boolean>
  }
  readonly scenes?: {
    preview(anchor: SceneAnchor): Promise<ScenePreview>
    develop(request: SceneRequest): Promise<SceneReport>
    cancel(runId: string): Promise<boolean>
    archive(id: string, archived: boolean): Promise<Material>
  }
}

/** Optional model picker used on workbench panels. */
export interface ModelChoiceProps {
  readonly t: (id: keyof typeof zh) => string
  readonly actions: StudioActions
  readonly useWorkspaces: TierSettingsSectionProps['useWorkspaces']
  readonly value: ModelSelection | undefined
  readonly inherited: ModelSelection | undefined
  onChange(selection: ModelSelection | undefined): void
}

interface Directory {
  readonly catalog: TierSettingsCatalog
  readonly mapping?: ResolvedTierPlan
}

function identify(m: ModelSelection): string {
  return JSON.stringify([m.provider, m.model])
}

/**
 * List only the active provider/model pair's advertised effort ids.
 * @param props - scoped actions and selection for this panel.
 * @returns Workbench model chooser with explicit fallback to the current session.
 */
export function ModelChoice(props: ModelChoiceProps) {
  const { useWorkspaces } = props
  return useWorkspaces
    ? <WorkspaceChoice {...props} useWorkspaces={useWorkspaces} />
    : <Picker {...props} />
}

function WorkspaceChoice(props: ModelChoiceProps & { useWorkspaces: NonNullable<ModelChoiceProps['useWorkspaces']> }) {
  const id = props.useWorkspaces(state => selectTierSettingsWorkspace(state.items)?.workspaceId)
  return <Picker {...props} workspaceId={id} />
}

function Picker(props: ModelChoiceProps & { workspaceId?: string | undefined }) {
  const { t, actions, workspaceId, value, inherited, onChange } = props
  const [source, setSource] = useState<Directory>()
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const active = value ?? inherited
  const read = async () => {
    setBusy(true)
    setError('')
    try {
      const catalog = await actions.tiers.loadCatalog?.() ?? { groups: [], failures: [] }
      const plan = workspaceId ? actions.tiers.readPlan(workspaceId)?.plan : undefined
      setSource({
        catalog,
        ...(plan ? { mapping: resolveTierPlan({ plan, directory: { status: 'ready', groups: catalog.groups } }) } : {}),
      })
    } catch (e) {
      setSource(undefined)
      setError(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(false)
    }
  }
  const choices = source?.catalog.groups.flatMap(group => group.models.map(model => ({
    selection: { provider: group.id, model: model.id },
    label: (group.name ?? group.id) + ' / ' + (model.name ?? model.id),
    efforts: model.reasoning?.efforts ?? [],
  }))) ?? []
  const match = value && choices.find(o => identify(o.selection) === identify(value))
  return (
    <details className={css.models} onToggle={e => { if (e.currentTarget.open && !busy) void read() }}>
      <summary>
        <MaguaIcon name="sliders" size={15} />
        {active ? [active.model, active.reasoningEffort].filter(Boolean).join(' · ') : t('studio.follow')}
      </summary>
      <div className={css.modelBody}>
        {busy && <span role="status">…</span>}
        {error && <p role="alert">{error}</p>}
        {source && !busy && (
          <>
            {source.mapping && <div className={css.buttons}>{TIER_IDS.map(id => {
              const entry = source.mapping!.tiers[id]
              return <button type="button" key={id} disabled={!entry.ok}
                title={entry.ok ? [entry.selection.model, entry.selection.reasoningEffort].filter(Boolean).join(' · ') : t('settings.destination.tiers')}
                onClick={() => { if (entry.ok) onChange(entry.selection) }}>{t(`tier.label.${id}`)}</button>
            })}</div>}
            <select aria-label={t('settings.destination.connections')} value={value ? identify(value) : ''}
              onChange={e => onChange(choices.find(o => identify(o.selection) === e.target.value)?.selection)}>
              <option value="">{t('studio.follow')}</option>
              {value && !match && <option disabled value={identify(value)}>{value.model}</option>}
              {choices.map(o => <option key={identify(o.selection)} value={identify(o.selection)}>{o.label}</option>)}
            </select>
            {match && match.efforts.length > 0 && (
              <label>{t('studio.effort')} · {match.efforts.length}
                <select value={value?.reasoningEffort ?? ''} onChange={e => onChange(e.target.value
                  ? { ...match.selection, reasoningEffort: e.target.value } : match.selection)}>
                  <option value="">{t('studio.auto')}</option>
                  {match.efforts.map(o => <option key={o.id} value={o.id}>{o.id}</option>)}
                </select>
              </label>
            )}
            {source.catalog.failures?.map(row => <small key={row.id}>{row.name ?? row.id} · {row.message}</small>)}
          </>
        )}
        <button type="button" onClick={actions.openTiers}>{t('settings.destination.tiers')}</button>
      </div>
    </details>
  )
}
