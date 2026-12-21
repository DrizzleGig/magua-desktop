/** Settings › capability entries, plugin market, and local skill management. */
import type {
  DemandCategory, DemandPost, DemandStatus, LocalSkillBackupEntry, LocalSkillFileInfo, LocalSkillManifest,
  LocalSkillSummary, LocalSkillTrashEntry,
  SkillCatalogReconciliation,
  SkillCatalogSnapshot, SkillReport, SkillReconciliationStatus, WritingBudgetStatus,
} from '@magua/api-novel'
import { useState } from 'react'
import { MaguaIcon } from '../../design/MaguaIcon.tsx'
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

function skillStatusLabel(status: SkillReconciliationStatus, t: (key: keyof typeof zh) => string): string {
  switch (status) {
    case 'current': return t('settings.skillStatusCurrent')
    case 'outdated': return t('settings.skillStatusOutdated')
    case 'local-ahead': return t('settings.skillStatusLocalAhead')
    case 'not-installed': return t('settings.skillStatusNotInstalled')
    case 'local-only': return t('settings.skillStatusLocalOnly')
    case 'unknown': return t('settings.skillStatusUnknown')
  }
}

/** A replacement install whose previous Skill version is available to restore. */
export interface PendingSkillRollback {
  readonly id: string
  readonly name: string
}

/** Props for the extensions section. */
export interface ExtensionsSectionProps {
  readonly community?: boolean
  readonly market?: boolean
  readonly advancedTools: boolean
  /** Whether the global advanced-tools update is awaiting its persisted receipt. */
  readonly advancedToolsSaving?: boolean
  /** Localized failure shown below the switch after a rejected update. */
  readonly advancedToolsError?: string | null
  readonly skills: readonly LocalSkillSummary[]
  readonly skillTrash: readonly LocalSkillTrashEntry[]
  readonly skillBackups?: readonly LocalSkillBackupEntry[]
  readonly skillPreview?: LocalSkillManifest | null
  readonly skillPreviewCurrent?: readonly LocalSkillFileInfo[] | null
  readonly skillPath: string
  readonly skillBusy: boolean
  readonly skillError: string | null
  readonly skillNotice: string | null
  readonly pendingSkillRollback?: PendingSkillRollback | null
  readonly skillRollbackBusy?: boolean
  readonly catalogUrl: string
  readonly catalog: SkillCatalogSnapshot | null
  readonly skillReconciliation: readonly SkillCatalogReconciliation[]
  readonly skillReports: readonly SkillReport[]
  readonly reportReason: string
  readonly reportBusy: boolean
  readonly budgetStatus: WritingBudgetStatus | null
  readonly budgetDraft: string
  readonly budgetBusy: boolean
  readonly catalogBusy: boolean
  readonly catalogError: string | null
  readonly demands: readonly DemandPost[]
  readonly demandFilter: DemandStatus | 'all'
  readonly demandBusy: boolean
  readonly demandError: string | null
  readonly demandTitleDraft: string
  readonly demandBodyDraft: string
  readonly demandCategoryDraft: DemandCategory
  readonly t: (key: keyof typeof zh) => string
  onAdvancedToolsChange(enabled: boolean): void
  onOpenMarket(): void
  onSkillPathChange(value: string): void
  onInstallSkill(): void
  readonly onPreviewSkill?: (() => void) | undefined
  onToggleSkill(name: string, enabled: boolean): void
  onRemoveSkill(name: string): void
  onRestoreSkill(id: string): void
  onRollbackSkill?(id: string): void
  onCatalogUrlChange(value: string): void
  onLoadCatalog(): void
  onReportReasonChange(value: string): void
  onReportSkill(name: string, version: string): void
  onResolveReport(id: string): void
  onBudgetDraftChange(value: string): void
  onSaveBudget(): void
  onDemandFilterChange(value: DemandStatus | 'all'): void
  onVoteDemand(id: string, voted: boolean): void
  onClaimDemand(id: string, claimed: boolean): void
  onDemandTitleChange(value: string): void
  onDemandBodyChange(value: string): void
  onDemandCategoryChange(value: DemandCategory): void
  onCreateDemand(): void | Promise<boolean>
  onSetDemandStatus(id: string, status: DemandStatus): void
}

/**
 * Render the advanced tool switch, plugin market, and installed local skills.
 * @param props - current switches, skill state, locale, and actions.
 * @returns the extension controls.
 */
export function ExtensionsSection(props: ExtensionsSectionProps) {
  const {
    advancedTools, advancedToolsSaving = false, advancedToolsError = null,
    skills, skillTrash, skillBackups = [], skillPreview = null, skillPreviewCurrent = null,
    skillPath, skillBusy, skillError, skillNotice, t,
    pendingSkillRollback, skillRollbackBusy = false,
    catalogUrl, catalog, catalogBusy, catalogError, skillReconciliation,
    skillReports, reportReason, reportBusy,
    budgetStatus, budgetDraft, budgetBusy,
    demands, demandFilter, demandBusy, demandError,
    demandTitleDraft, demandBodyDraft, demandCategoryDraft,
    onAdvancedToolsChange, onOpenMarket, onSkillPathChange, onInstallSkill, onPreviewSkill,
    onToggleSkill, onRemoveSkill, onRestoreSkill, onRollbackSkill, onCatalogUrlChange, onLoadCatalog,
    onReportReasonChange, onReportSkill, onResolveReport,
    onBudgetDraftChange, onSaveBudget,
    onDemandFilterChange, onVoteDemand, onClaimDemand,
    onDemandTitleChange, onDemandBodyChange, onDemandCategoryChange, onCreateDemand, onSetDemandStatus,
  } = props
  const [tab, setTab] = useState<'discover' | 'local' | 'catalog'>('discover')
  const [sort, setSort] = useState<'popular' | 'recent' | 'joined'>('popular')
  const [composing, setComposing] = useState(false)
  const visiblePosts = !props.community ? demands : demands
    .filter(post => sort !== 'joined' || post.voted || post.claimed)
    .sort((a, b) => (sort === 'popular' && b.votes - a.votes) || b.createdAt.localeCompare(a.createdAt))
  const publish = async () => {
    if (await onCreateDemand() && props.community) {
      setComposing(false)
      setSort('recent')
      onDemandFilterChange('all')
    }
  }
  const currentPreviewSkill = skillPreview === null
    ? undefined
    : skills.find(item => item.name === skillPreview.name)
  const previewFileDiff = ((): {
    added: number
    removed: number
    changed: number
    addedPaths: readonly string[]
    removedPaths: readonly string[]
    changedPaths: readonly string[]
  } | null => {
    if (skillPreview?.files === undefined || skillPreviewCurrent === null) return null
    const candidate = new Map(skillPreview.files.map(file => [file.path, file]))
    const current = new Map(skillPreviewCurrent.map(file => [file.path, file]))
    let added = 0
    let removed = 0
    let changed = 0
    const addedPaths: string[] = []
    const removedPaths: string[] = []
    const changedPaths: string[] = []
    for (const [path, file] of candidate) {
      const old = current.get(path)
      if (old === undefined) {
        added += 1
        addedPaths.push(path)
      } else if ((file.sha256 ?? String(file.bytes)) !== (old.sha256 ?? String(old.bytes))) {
        changed += 1
        changedPaths.push(path)
      }
    }
    for (const path of current.keys()) {
      if (!candidate.has(path)) {
        removed += 1
        removedPaths.push(path)
      }
    }
    addedPaths.sort()
    removedPaths.sort()
    changedPaths.sort()
    return { added, removed, changed, addedPaths, removedPaths, changedPaths }
  })()
  return (
    <>
      {props.market && (
        <>
          <nav className={css.browseTabs} aria-label={t('studio.tools')}>
            <button type="button" aria-pressed={tab === 'discover'} onClick={() => { setTab('discover') }}>{t('explore.discover')}</button>
            <button type="button" aria-pressed={tab === 'local'} onClick={() => { setTab('local') }}>{t('settings.localSkills')}　{skills.length}</button>
            <button type="button" aria-pressed={tab === 'catalog'} onClick={() => { setTab('catalog') }}>{t('settings.skillCatalog')}</button>
          </nav>
          {tab === 'discover' && (
            <div className={css.toolGrid}>
              <button type="button" onClick={onOpenMarket}>
                <MaguaIcon name="box" size={21} /><strong>{t('nav.market')}</strong>
                <span>{t('explore.plugins')}</span><MaguaIcon name="arrow" />
              </button>
              <button type="button" onClick={() => { setTab('catalog') }}>
                <MaguaIcon name="globe" size={21} /><strong>{t('settings.skillCatalog')}</strong>
                <span>{t('explore.catalog')}</span><MaguaIcon name="arrow" />
              </button>
              <button type="button" onClick={() => { setTab('local') }}>
                <MaguaIcon name="folder" size={21} /><strong>{t('explore.install')}</strong>
                <span>{t('explore.folder')}</span><MaguaIcon name="arrow" />
              </button>
              {skills.map(skill => (
                <button type="button" key={skill.name} onClick={() => { setTab('local') }}>
                  <MaguaIcon name="leaf" size={21} /><strong>{skill.name}</strong>
                  <span>{skill.error ?? skill.description}</span><MaguaIcon name="arrow" />
                </button>
              ))}
            </div>
          )}
        </>
      )}
      {!props.community && <>
      {!props.market && <div className={css.modelCard}>
        <label className={css.checkboxRow}>
          <input
            type="checkbox"
            checked={advancedTools}
            disabled={advancedToolsSaving}
            onChange={(event) => { onAdvancedToolsChange(event.target.checked) }}
          />
          <span className={css.checkboxCopy}>
            <span className={css.fieldLabel}>{t('settings.advancedTools')}</span>
            <span className={css.note}>{t('settings.advancedToolsNote')}</span>
          </span>
        </label>
        {advancedToolsError !== null && <p className={css.errorText} role="alert">{advancedToolsError}</p>}
        <div className={css.storageActions}>
          <button type="button" className={css.button} onClick={onOpenMarket}>
            {t('nav.market')}
          </button>
        </div>
        <p className={css.note}>{t('settings.extensions.note')}</p>
      </div>}

      {(!props.market || tab === 'local') && <div className={css.modelCard}>
        <div className={css.statusRow}>
          <span className={css.fieldLabel}>{t('settings.localSkills')}</span>
          <span className={skills.length > 0 ? css.badgeOk : css.badgeMuted}>{skills.length}</span>
        </div>
        <p className={css.note}>{t('settings.localSkillsNote')}</p>
        <div className={css.keyRow}>
          <input
            className={css.input}
            value={skillPath}
            placeholder={t('settings.skillInstallPlaceholder')}
            aria-label={t('settings.skillInstallPlaceholder')}
            onChange={(event) => { onSkillPathChange(event.target.value) }}
          />
          <button
            type="button"
            className={css.button}
            disabled={skillBusy || skillPath.trim() === ''}
            onClick={onInstallSkill}
          >
            {t('settings.skillInstall')}
          </button>
          {onPreviewSkill !== undefined && (
            <button
              type="button"
              className={css.secondary}
              disabled={skillBusy || skillPath.trim() === ''}
              onClick={onPreviewSkill}
            >
              {t('settings.skillPreview')}
            </button>
          )}
        </div>
        {skillError !== null && <p className={css.errorText}>{skillError}</p>}
        {skillNotice !== null && <p className={css.note}>{skillNotice}</p>}
        {skillPreview !== null && (
          <div className={css.note}>
            <p>
              {`${t('settings.skillPreviewTitle')}：${skillPreview.name}${skillPreview.version === undefined ? '' : ` · v${skillPreview.version}`}`}
            </p>
            {skillPreview.description !== '' && <p className={css.muted}>{skillPreview.description}</p>}
            {currentPreviewSkill !== undefined && (
              <p>
                {`${t('settings.skillPreviewVersion')}：${currentPreviewSkill.version ?? '—'} → ${skillPreview.version ?? '—'}`}
              </p>
            )}
            {skillPreview.files !== undefined && (
              <p className={css.muted}>
                {t('settings.skillPreviewFiles')
                  .replace('{count}', String(skillPreview.files.length))
                  .replace('{bytes}', String(skillPreview.totalBytes ?? 0))}
              </p>
            )}
            {previewFileDiff !== null && (
              <>
                <p>
                  {t('settings.skillPreviewFileDiff')
                    .replace('{added}', String(previewFileDiff.added))
                    .replace('{removed}', String(previewFileDiff.removed))
                    .replace('{changed}', String(previewFileDiff.changed))}
                </p>
                {previewFileDiff.addedPaths.length + previewFileDiff.removedPaths.length
                  + previewFileDiff.changedPaths.length > 0 && (
                  <ul className={css.skillList}>
                    {previewFileDiff.addedPaths.map(path => (
                      <li key={`added:${path}`}>{`+ ${path}`}</li>
                    ))}
                    {previewFileDiff.removedPaths.map(path => (
                      <li key={`removed:${path}`}>{`- ${path}`}</li>
                    ))}
                    {previewFileDiff.changedPaths.map(path => (
                      <li key={`changed:${path}`}>{`~ ${path}`}</li>
                    ))}
                  </ul>
                )}
              </>
            )}
            <p>{t(skills.some(item => item.name === skillPreview.name) ? 'settings.skillPreviewReplaces' : 'settings.skillPreviewNew')}</p>
            <p>{t('settings.skillPreviewDeclarative')}</p>
          </div>
        )}
        {pendingSkillRollback !== undefined && pendingSkillRollback !== null && (
          <div className={css.keyRow}>
            <span className={css.fieldLabel}>
              {t('settings.skillRollbackAvailable')}：{pendingSkillRollback.name}
            </span>
            {onRollbackSkill !== undefined && (
              <button
                type="button"
                className={css.secondary}
                disabled={skillBusy || skillRollbackBusy}
                onClick={() => { onRollbackSkill(pendingSkillRollback.id) }}
              >
                {skillRollbackBusy ? t('settings.skillRollingBack') : t('settings.skillRollback')}
              </button>
            )}
          </div>
        )}
        {skillBackups.length > 0 && (
          <div>
            <span className={css.fieldLabel}>{t('settings.skillBackups')}</span>
            <ul className={css.skillList}>
              {skillBackups.map(entry => (
                <li key={entry.id} className={css.statusRow}>
                  <span>
                    {entry.name}
                    {' · '}
                    {entry.previousEnabled ? t('settings.skillEnable') : t('settings.skillDisable')}
                  </span>
                  {onRollbackSkill !== undefined && (
                    <button
                      type="button"
                      className={css.secondary}
                      disabled={skillBusy || skillRollbackBusy}
                      onClick={() => { onRollbackSkill(entry.id) }}
                    >
                      {skillRollbackBusy ? t('settings.skillRollingBack') : t('settings.skillRollback')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
        {skills.length === 0
          ? <p className={css.note}>{t('settings.skillEmpty')}</p>
          : (
            <ul className={css.skillList}>
              {skills.map(skill => (
                <li key={skill.name} className={css.skillRow}>
                  <div>
                    <span className={css.fieldLabel}>{skill.name}{skill.version === undefined ? '' : t('settings.skillVersionTag').replace('{version}', skill.version)}</span>
                    {skill.error !== undefined
                      ? <span className={css.errorText}>{skill.error}</span>
                      : <span className={css.note}>{skill.description}</span>}
                  </div>
                  <div className={css.storageActions}>
                    <button
                      type="button"
                      className={css.secondary}
                      disabled={skillBusy}
                      onClick={() => { onToggleSkill(skill.name, !skill.enabled) }}
                    >
                      {skill.enabled ? t('settings.skillDisable') : t('settings.skillEnable')}
                    </button>
                    <button
                      type="button"
                      className={css.secondary}
                      disabled={skillBusy}
                      onClick={() => { onRemoveSkill(skill.name) }}
                    >
                      {t('settings.skillRemove')}
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        {skillTrash.length > 0 && (
          <details className={css.skillTrash}>
            <summary>{t('settings.skillTrash')} ({skillTrash.length})</summary>
            <ul className={css.skillList}>
              {skillTrash.map(entry => (
                <li key={entry.id} className={css.skillRow}>
                  <span>{entry.name}</span>
                  <button
                    type="button"
                    className={css.secondary}
                    disabled={skillBusy}
                    onClick={() => { onRestoreSkill(entry.id) }}
                  >
                    {t('settings.skillRestore')}
                  </button>
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>}

      {!props.market && <div className={css.modelCard}>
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
      </div>}

      {(!props.market || tab === 'catalog') && <div className={css.modelCard}>
        <span className={css.fieldLabel}>{t('settings.skillCatalog')}</span>
        <p className={css.note}>{t('settings.skillCatalogNote')}</p>
        <div className={css.keyRow}>
          <input
            className={css.input}
            value={catalogUrl}
            placeholder={t('settings.skillCatalogPlaceholder')}
            aria-label={t('settings.skillCatalogPlaceholder')}
            onChange={(event) => { onCatalogUrlChange(event.target.value) }}
          />
          <button
            type="button"
            className={css.button}
            disabled={catalogBusy || catalogUrl.trim() === ''}
            onClick={onLoadCatalog}
          >
            {t('settings.skillCatalogCheck')}
          </button>
        </div>
        {catalogError !== null && <p className={css.errorText}>{catalogError}</p>}
        <div className={css.keyRow}>
          <input
            className={css.input}
            value={reportReason}
            placeholder={t('settings.skillReportPlaceholder')}
            aria-label={t('settings.skillReportPlaceholder')}
            onChange={(event) => { onReportReasonChange(event.target.value) }}
          />
        </div>
        {catalog !== null && (
          <>
            <p className={css.note}>{t('settings.skillCatalogSource')}：{catalog.host}</p>
            {catalog.catalog.entries.length === 0
              ? <p className={css.note}>{t('settings.skillCatalogEmpty')}</p>
              : (
                <ul className={css.skillList}>
                  {catalog.catalog.entries.map(entry => (
                    <li key={entry.id} className={css.skillRow}>
                      <div>
                        <span className={css.fieldLabel}>{entry.name} · {entry.version}</span>
                        <span className={css.note}>{entry.description}</span>
                        {(() => {
                          const reconciliation = skillReconciliation.find(row => row.name === entry.name)
                          if (reconciliation === undefined) return null
                          return (
                            <span className={css.note}>
                              {skillStatusLabel(reconciliation.status, t)}
                              {reconciliation.installedVersion === undefined
                                ? ''
                                : t('settings.skillVersionChange')
                                  .replace('{from}', reconciliation.installedVersion)
                                  .replace('{to}', reconciliation.catalogVersion ?? '')}
                            </span>
                          )
                        })()}
                      </div>
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={reportBusy || reportReason.trim() === ''}
                        onClick={() => { onReportSkill(entry.name, entry.version) }}
                      >
                        {t('settings.skillReport')}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
          </>
        )}
        {skillReports.length > 0 && (
          <details className={css.skillTrash}>
            <summary>{t('settings.skillReports')} ({skillReports.length})</summary>
            <ul className={css.skillList}>
              {skillReports.map(report => (
                <li key={report.id} className={css.skillRow}>
                  <div>
                    <span className={css.fieldLabel}>{report.name}{report.version === undefined ? '' : t('settings.skillVersionTag').replace('{version}', report.version)}</span>
                    <span className={css.note}>{report.reason}</span>
                    <span className={css.note}>{report.status}{report.sourceHost === undefined ? '' : ` · ${report.sourceHost}`}</span>
                  </div>
                  {report.status === 'open' && (
                    <button
                      type="button"
                      className={css.secondary}
                      disabled={reportBusy}
                      onClick={() => { onResolveReport(report.id) }}
                    >
                      {t('settings.skillReportResolve')}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>}

      </>}
      {!props.market && <div className={props.community ? css.board : css.modelCard}>
        <div className={props.community ? css.browseTabs : css.statusRow}>
          {props.community ? <>
            <button type="button" aria-pressed={sort === 'popular'} onClick={() => { setSort('popular') }}>{t('explore.popular')}</button>
            <button type="button" aria-pressed={sort === 'recent'} onClick={() => { setSort('recent') }}>{t('explore.recent')}</button>
            <button type="button" aria-pressed={sort === 'joined'} onClick={() => { setSort('joined') }}>{t('explore.joined')}</button>
          </> : <span className={css.fieldLabel}>{t('settings.demandBoard')}</span>}
          <select
            className={css.select}
            value={demandFilter}
            aria-label={t('settings.demandBoard')}
            onChange={(event) => { onDemandFilterChange(event.target.value as DemandStatus | 'all') }}
          >
            <option value="all">{t('settings.demandAll')}</option>
            <option value="open">{t('settings.demandOpen')}</option>
            <option value="planned">{t('settings.demandPlanned')}</option>
            <option value="done">{t('settings.demandDone')}</option>
          </select>
          {props.community &&
            <button type="button" className={css.publish} aria-expanded={composing} disabled={demandBusy}
              onClick={() => { setComposing(!composing) }}>
              <MaguaIcon name={composing ? 'x' : 'plus'} size={16} />{t(composing ? 'close' : 'explore.new')}
            </button>}
        </div>
        {!props.community && <p className={css.note}>{t('settings.demandBoardNote')}</p>}
        {(!props.community || composing) && <fieldset className={css.postForm} disabled={demandBusy}>
        <div className={css.keyRow}>
          <input
            className={css.input}
            value={demandTitleDraft}
            aria-label={t('settings.demandTitlePlaceholder')}
            placeholder={t('settings.demandTitlePlaceholder')}
            onChange={(event) => { onDemandTitleChange(event.target.value) }}
          />
          <select
            className={css.select}
            value={demandCategoryDraft}
            aria-label={t('settings.demandCategory')}
            onChange={(event) => { onDemandCategoryChange(event.target.value as DemandCategory) }}
          >
            <option value="feature">{t('settings.demandCategoryFeature')}</option>
            <option value="skill">{t('settings.demandCategorySkill')}</option>
            <option value="bug">{t('settings.demandCategoryBug')}</option>
          </select>
        </div>
        <textarea
          className={css.input}
          rows={2}
          value={demandBodyDraft}
          aria-label={t('settings.demandBodyPlaceholder')}
          placeholder={t('settings.demandBodyPlaceholder')}
          onChange={(event) => { onDemandBodyChange(event.target.value) }}
        />
        <button
          type="button"
          className={css.button}
          disabled={demandBusy || demandTitleDraft.trim() === '' || demandBodyDraft.trim() === ''}
          onClick={() => { void publish() }}
        >
          {t('settings.demandCreate')}
        </button>
        </fieldset>}
        {demandError !== null && <p className={css.errorText}>{demandError}</p>}
        {visiblePosts.length === 0
          ? <p className={css.note}>{t('settings.demandEmpty')}</p>
          : (
            <ul className={css.skillList}>
              {visiblePosts.map(post => (
                <li key={post.id} className={css.skillRow}>
                  {props.community &&
                    <button type="button" className={css.vote} disabled={demandBusy} aria-pressed={post.voted}
                      aria-label={t(post.voted ? 'settings.demandVoted' : 'settings.demandVote') + ' · ' + post.title}
                      onClick={() => { onVoteDemand(post.id, post.voted) }}>
                      <MaguaIcon name="send" size={15} />{post.votes}
                    </button>}
                  <div>
                    <span className={css.fieldLabel}>{post.title}</span>
                    <span className={css.note}>{post.body}</span>
                    <span className={css.note}>{t(post.category === 'bug' ? 'settings.demandCategoryBug' : post.category === 'skill' ? 'settings.demandCategorySkill' : 'settings.demandCategoryFeature')} · {t(post.status === 'open' ? 'settings.demandOpen' : post.status === 'done' ? 'settings.demandDone' : 'settings.demandPlanned')}{!props.community && ` · ${t('settings.demandLocalVotes')} ${post.votes}`}</span>
                    {post.claimed && <span className={css.note}>{t('settings.demandClaimed')}</span>}
                  </div>
                  <div className={css.storageActions}>
                    {post.status === 'open' && (
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={demandBusy}
                        onClick={() => { onSetDemandStatus(post.id, 'planned') }}
                      >
                        {t('settings.demandMarkPlanned')}
                      </button>
                    )}
                    {(post.status === 'open' || post.status === 'planned') && (
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={demandBusy}
                        onClick={() => { onSetDemandStatus(post.id, 'done') }}
                      >
                        {t('settings.demandMarkDone')}
                      </button>
                    )}
                    {(post.status === 'done' || post.status === 'declined') && (
                      <button
                        type="button"
                        className={css.secondary}
                        disabled={demandBusy}
                        onClick={() => { onSetDemandStatus(post.id, 'open') }}
                      >
                        {t('settings.demandReopen')}
                      </button>
                    )}
                    <button
                      type="button"
                      className={css.secondary}
                      disabled={demandBusy}
                      onClick={() => { onClaimDemand(post.id, post.claimed) }}
                    >
                      {post.claimed ? t('settings.demandRelease') : t('settings.demandClaim')}
                    </button>
                    {!props.community && <button
                      type="button"
                      className={post.voted ? css.button : css.secondary}
                      disabled={demandBusy}
                      onClick={() => { onVoteDemand(post.id, post.voted) }}
                    >
                      {post.voted ? t('settings.demandVoted') : t('settings.demandVote')}
                    </button>}
                  </div>
                </li>
              ))}
            </ul>
          )}
      </div>}
    </>
  )
}
