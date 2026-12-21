/** Creative project editor: manifest fields, SKILL.md/prompt files, sample, and validation report. */
import { useEffect, useState } from 'react'
import type {
  CreativeProjectInput, CreativeProjectPermission, CreativeProjectReport, CreativeProjectSummary,
} from '@magua/api-novel/types'
import type { zh } from './locales.ts'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import { StudioConversation } from './studio/StudioConversation.tsx'
import { SampleCheck } from './studio/SampleCheck.tsx'
import type { ModelChoiceProps, StudioActions } from './studio/ModelChoice.tsx'
import type { ModelSelection } from '@magua/api-novel/types'
import { addLeaveGuard } from './workspace/leave-guard.ts'
import { buildCreativeFileTree, type CreativeFileTreeEntry } from './creativeFileTree.ts'
import css from './CreativePage.module.css'

/** Props for the creative project panel. */
export interface CreativeProjectPanelProps {
  readonly studio?: StudioActions | undefined
  readonly inherited?: ModelSelection | undefined
  readonly useWorkspaces?: ModelChoiceProps['useWorkspaces']
  readonly t: (key: keyof typeof zh, params?: Record<string, string>) => string
  readonly noteTitle: string
  readonly noteBody: string
  listProjects(): Promise<CreativeProjectSummary[]>
  readProject(name: string): Promise<CreativeProjectInput>
  saveProject(input: CreativeProjectInput): Promise<CreativeProjectReport>
  deleteProject(name: string): Promise<boolean>
}

const MODE_KEY = {
  'validation-only': 'creative.projects.modeValidation',
  blocked: 'creative.projects.modeBlocked',
  runnable: 'creative.projects.modeRunnable',
} as const

function errorText(failure: unknown): string {
  return failure instanceof Error ? failure.message : String(failure)
}

interface CreativeProjectForm {
  readonly name: string
  readonly kind: 'skill' | 'restricted-template'
  readonly version: string
  readonly description: string
  readonly execution: CreativeProjectPermission
  readonly network: CreativeProjectPermission
  readonly skill: string
  readonly prompt: string
  readonly sample: string
  readonly extraFiles: Record<string, string>
  readonly extraSamples: Record<string, string>
}

const EMPTY_PROJECT_FORM: CreativeProjectForm = {
  name: '', kind: 'skill', version: '0.1.0', description: '', execution: 'disabled', network: 'disabled',
  skill: '', prompt: '', sample: '', extraFiles: {}, extraSamples: {},
}

function sortedEntries(record: Record<string, string>): Array<[string, string]> {
  return Object.keys(record).sort().map(key => [key, record[key] ?? ''] as [string, string])
}

function projectFormSignature(form: CreativeProjectForm): string {
  return JSON.stringify([
    form.name, form.kind, form.version, form.description, form.execution, form.network,
    form.skill, form.prompt, form.sample,
    sortedEntries(form.extraFiles), sortedEntries(form.extraSamples),
  ])
}

interface CreativeFileTreeListProps {
  readonly entries: readonly CreativeFileTreeEntry[]
  readonly selectedPath: string
  readonly onSelect: (path: string) => void
}

function CreativeFileTreeList(props: CreativeFileTreeListProps) {
  return (
    <ul className={css.fileTree}>
      {props.entries.map(entry => (
        <li key={entry.path}>
          {entry.children.length === 0
            ? (
              <button
                type="button"
                className={css.fileTreeFile}
                aria-label={entry.path}
                aria-pressed={props.selectedPath === entry.path}
                onClick={() => { props.onSelect(entry.path) }}
              >
                {entry.name}
              </button>
            )
            : <span className={css.muted}>{entry.name + '/'}</span>}
          {entry.children.length > 0 && (
            <CreativeFileTreeList entries={entry.children} selectedPath={props.selectedPath} onSelect={props.onSelect} />
          )}
        </li>
      ))}
    </ul>
  )
}

/**
 * Render the creative project workbench for declarations and sample editing.
 * @param props - translation, current note text, and creative-project Remote callbacks.
 * @returns the project panel.
 */
export function CreativeProjectPanel(props: CreativeProjectPanelProps) {
  const { t, noteTitle, noteBody, listProjects, readProject, saveProject, deleteProject } = props
  const [projects, setProjects] = useState<CreativeProjectSummary[]>([])
  const [manualModel, setManualModel] = useState<ModelSelection>()
  const [projectEpoch, setProjectEpoch] = useState(0)
  const [edition, setEdition] = useState(0)
  const [name, setName] = useState('')
  const [kind, setKind] = useState<'skill' | 'restricted-template'>('skill')
  const [version, setVersion] = useState('0.1.0')
  const [description, setDescription] = useState('')
  const [execution, setExecution] = useState<CreativeProjectPermission>('disabled')
  const [network, setNetwork] = useState<CreativeProjectPermission>('disabled')
  const [skill, setSkill] = useState('')
  const [prompt, setPrompt] = useState('')
  const [sample, setSample] = useState('')
  const [extraFiles, setExtraFiles] = useState<Record<string, string>>({})
  const [extraSamples, setExtraSamples] = useState<Record<string, string>>({})
  const [newFilePath, setNewFilePath] = useState('')
  const [newSamplePath, setNewSamplePath] = useState('')
  const [view, setView] = useState<'chat' | 'files' | 'config'>('chat')
  const [tests, setTests] = useState(true)
  const [selectedFile, setSelectedFile] = useState('SKILL.md')
  const [report, setReport] = useState<CreativeProjectReport | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const projectSignature = projectFormSignature({
    name, kind, version, description, execution, network, skill, prompt, sample, extraFiles, extraSamples,
  })
  const filePaths = ['SKILL.md', 'prompt.md', ...Object.keys(extraFiles), 'samples/input.md', ...Object.keys(extraSamples)]
  const fileTree = buildCreativeFileTree(filePaths)
  const activeValue = selectedFile === 'SKILL.md'
    ? skill
    : selectedFile === 'prompt.md'
      ? prompt
      : selectedFile === 'samples/input.md'
        ? sample
        : Object.prototype.hasOwnProperty.call(extraFiles, selectedFile)
          ? extraFiles[selectedFile] ?? ''
          : extraSamples[selectedFile] ?? ''
  const activeLabel = selectedFile === 'SKILL.md'
    ? t('creative.projects.skillFile')
    : selectedFile === 'prompt.md'
      ? t('creative.projects.promptFile')
      : selectedFile === 'samples/input.md'
        ? t('creative.projects.sample')
        : `${t(Object.prototype.hasOwnProperty.call(extraFiles, selectedFile) ? 'creative.projects.extraFiles' : 'creative.projects.extraSamples')} · ${selectedFile}`
  const selectFile = (path: string): void => {
    if (filePaths.includes(path)) setSelectedFile(path)
  }
  const updateActiveFile = (value: string): void => {
    if (selectedFile === 'SKILL.md') setSkill(value)
    else if (selectedFile === 'prompt.md') setPrompt(value)
    else if (selectedFile === 'samples/input.md') setSample(value)
    else if (Object.prototype.hasOwnProperty.call(extraFiles, selectedFile)) {
      setExtraFiles(current => ({ ...current, [selectedFile]: value }))
    } else if (Object.prototype.hasOwnProperty.call(extraSamples, selectedFile)) {
      setExtraSamples(current => ({ ...current, [selectedFile]: value }))
    }
    invalidateReport()
  }
  const [projectBaseline, setProjectBaseline] = useState(() => projectFormSignature(EMPTY_PROJECT_FORM))
  const projectDirty = projectSignature !== projectBaseline

  useEffect(() => addLeaveGuard(async () => {
    const scope = 'panel' as const
    if (busy) return { ok: false, revision: 0, coverage: scope }
    if (!projectDirty) return { ok: true, revision: 0, coverage: scope }
    setError(t('creative.projects.saveBeforeSwitch'))
    return { ok: false, revision: 0, coverage: scope }
  }), [busy, projectDirty, t])

  const invalidateReport = (): void => {
    setEdition(i => i + 1)
    setReport(null)
    setNotice(null)
  }

  const refresh = async (): Promise<void> => {
    setProjects(await listProjects())
  }

  useEffect(() => {
    let live = true
    void listProjects().then(
      (items) => { if (live) setProjects(items) },
      (failure: unknown) => { if (live) setError(errorText(failure)) },
    )
    return () => { live = false }
  }, [listProjects])

  const newProject = (): void => {
    if (projectDirty && props.studio && !window.confirm(t('studio.discardFile'))) return
    setView('config')
    setProjectEpoch(i => i + 1)
    setManualModel(undefined)
    setName('')
    setSelectedFile('SKILL.md')
    setKind('skill')
    setVersion('0.1.0')
    setDescription('')
    setExecution('disabled')
    setNetwork('disabled')
    setSkill('')
    setPrompt('')
    setSample('')
    setExtraFiles({})
    setExtraSamples({})
    setNewFilePath('')
    setNewSamplePath('')
    setReport(null)
    setError(null)
    setNotice(null)
    setProjectBaseline(projectFormSignature(EMPTY_PROJECT_FORM))
  }

  const fillFromNote = (): void => {
    setEdition(i => i + 1)
    setDescription(current => current.trim() === '' ? noteTitle : current)
    setSkill(current => current.trim() === '' ? `# ${noteTitle}\n\n${noteBody}\n` : current)
    setPrompt(current => current.trim() === '' ? `按笔记完成创造：${noteTitle}\n` : current)
    setSample(current => current.trim() === '' ? noteBody : current)
    setReport(null)
    setNotice(null)
  }

  const openProject = async (projectName: string): Promise<void> => {
    if (projectDirty && props.studio && !window.confirm(t('studio.discardFile'))) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const loaded = await readProject(projectName)
      setProjectEpoch(i => i + 1)
      setManualModel(undefined)
      setName(loaded.manifest.name)
      setKind(loaded.manifest.kind)
      setVersion(loaded.manifest.version)
      setDescription(loaded.manifest.description)
      setExecution(loaded.manifest.permissions.execution)
      setNetwork(loaded.manifest.permissions.network)
      setSkill(loaded.files['SKILL.md'] ?? '')
      setPrompt(loaded.files['prompt.md'] ?? '')
      setSample(loaded.samples['samples/input.md'] ?? '')
      const files: Record<string, string> = { ...loaded.files }
      delete files['SKILL.md']
      delete files['prompt.md']
      setExtraFiles(files)
      const samples: Record<string, string> = { ...loaded.samples }
      delete samples['samples/input.md']
      setExtraSamples(samples)
      setSelectedFile('SKILL.md')
      setNewFilePath('')
      setNewSamplePath('')
      setReport(null)
      setProjectBaseline(projectFormSignature({
        name: loaded.manifest.name,
        kind: loaded.manifest.kind,
        version: loaded.manifest.version,
        description: loaded.manifest.description,
        execution: loaded.manifest.permissions.execution,
        network: loaded.manifest.permissions.network,
        skill: loaded.files['SKILL.md'] ?? '',
        prompt: loaded.files['prompt.md'] ?? '',
        sample: loaded.samples['samples/input.md'] ?? '',
        extraFiles: files,
        extraSamples: samples,
      }))
    } catch (failure: unknown) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  const removeProject = async (projectName: string): Promise<void> => {
    if (!window.confirm(t('creative.projects.confirmDelete', { name: projectName }))) return
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      await deleteProject(projectName)
      await refresh()
    } catch (failure: unknown) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  const submit = async (): Promise<void> => {
    const submittedSignature = projectSignature
    const input: CreativeProjectInput = {
      manifest: {
        schemaVersion: 1,
        kind,
        name: name.trim(),
        description: description.trim(),
        version: version.trim(),
        files: ['SKILL.md', 'prompt.md', ...Object.keys(extraFiles)],
        samples: ['samples/input.md', ...Object.keys(extraSamples)],
        permissions: { execution, network },
      },
      files: { 'SKILL.md': skill, 'prompt.md': prompt, ...extraFiles },
      samples: { 'samples/input.md': sample, ...extraSamples },
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const next = await saveProject(input)
      setReport(next)
      if (props.studio) setView('config')
      if (next.ok) {
        setNotice(t('creative.projects.saved'))
        setProjectBaseline(submittedSignature)
        await refresh()
      }
    } catch (failure: unknown) {
      setError(errorText(failure))
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className={css.projectPanel} data-view={props.studio && view} data-tests={tests} aria-label={t('creative.projects.title')}>
      <header className={css.paneHeader}>
        {props.studio && <span className={css.projectIcon}><MaguaIcon name="layers" size={22} /></span>}
        <h2 className={css.cardTitle}>{props.studio && name.trim() ? name : t('creative.projects.title')}</h2>
        {props.studio && <small>{kind === 'skill' ? 'Skill' : t('creative.projects.kindTemplate')}　v{version} {projectDirty && ' · ' + t('desk.unsaved')}</small>}
        <button type="button" className={css.secondary} disabled={busy} onClick={newProject}>
          {t('creative.projects.new')}
        </button>
        <button type="button" className={css.secondary} disabled={busy} onClick={fillFromNote}>
          {t('creative.projects.fromNote')}
        </button>
        {props.studio && <>
          <button type="button" className={css.secondary} disabled={busy} onClick={() => { void submit() }}>
            {busy ? t('creative.projects.validating') : t('creative.projects.validate')}
          </button>
          <button type="button" className={css.primary} aria-pressed={tests} onClick={() => setTests(!tests)}>
            <MaguaIcon name="test" size={16} />{t(tests ? 'desk.hideTest' : 'desk.test')}
          </button>
        </>}
      </header>
      {props.studio && <div className={css.projectTabs}>
        {(['chat', 'files', 'config'] as const).map(id => (
          <button type="button" key={id} aria-pressed={view === id} onClick={() => setView(id)}>
            <MaguaIcon name={id === 'chat' ? 'chat' : id === 'files' ? 'code' : 'settings'} size={16} />
            {t(`desk.${id}`)}
          </button>
        ))}
        <select aria-label={t('studio.file')} value={selectedFile} disabled={busy}
          onChange={event => selectFile(event.target.value)}>
          {filePaths.map(path => <option key={path} value={path}>{path}</option>)}
        </select>
      </div>}
      {props.studio && <div className={css.engineering}>
        <StudioConversation key={JSON.stringify([projectEpoch, selectedFile])}
          t={t} actions={props.studio} useWorkspaces={props.useWorkspaces}
          mode="creative" layout="project" label={selectedFile} text={activeValue} edition={edition} busy={busy}
          value={manualModel} inherited={props.inherited} onChange={setManualModel}
          applyFile={value => { updateActiveFile(value); setView('files') }} />
      </div>}
      {props.studio && <aside className={css.testPane}>
        <SampleCheck key={projectEpoch} sample={sample} t={t} />
      </aside>}
      <div className={css.config}>
      <p className={css.muted}>{t('creative.projects.noRunner')}</p>
      {projects.length === 0
        ? <p className={css.muted}>{t('creative.projects.empty')}</p>
        : (
          <ul className={css.projectList}>
            {projects.map(project => (
              <li key={project.name}>
                <button type="button" className={css.secondary} disabled={busy} onClick={() => { void openProject(project.name) }}>
                  {project.name}
                </button>
                <span className={css.muted}>
                  {t('creative.projects.summary')
                    .replace('{version}', project.version)
                    .replace('{status}', project.ok ? t('creative.projects.reportOk') : t('creative.projects.issues', { count: String(project.issueCount) }))}
                </span>
                <button type="button" className={css.miniButton} disabled={busy} onClick={() => { void removeProject(project.name) }}>
                  {t('creative.delete')}
                </button>
              </li>
            ))}
          </ul>
        )}
      <div className={css.projectFields}>
        <label className={css.field}>
          <span className={css.muted}>{t('creative.projects.name')}</span>
          <input
            className={css.projectInput}
            aria-label={t('creative.projects.name')}
            value={name}
            onChange={(event) => { setName(event.target.value); invalidateReport() }}
          />
        </label>
        <label className={css.field}>
          <span className={css.muted}>{t('creative.projects.version')}</span>
          <input
            className={css.projectInput}
            aria-label={t('creative.projects.version')}
            value={version}
            onChange={(event) => { setVersion(event.target.value); invalidateReport() }}
          />
        </label>
        <label className={css.field}>
          <span className={css.muted}>{t('creative.projects.kind')}</span>
          <select
            className={css.projectInput}
            aria-label={t('creative.projects.kind')}
            value={kind}
            onChange={(event) => { setKind(event.target.value as 'skill' | 'restricted-template'); invalidateReport() }}
          >
            <option value="skill">{t('creative.projects.kindSkill')}</option>
            <option value="restricted-template">{t('creative.projects.kindTemplate')}</option>
          </select>
        </label>
      </div>
      <label className={css.field}>
        <span className={css.muted}>{t('creative.projects.description')}</span>
        <input
          className={css.projectInput}
          aria-label={t('creative.projects.description')}
          value={description}
          onChange={(event) => { setDescription(event.target.value); invalidateReport() }}
        />
      </label>
      <fieldset className={css.field}>
        <legend className={css.muted}>{t('creative.projects.permissions')}</legend>
        <label>
          <input
            type="checkbox"
            checked={execution === 'enabled'}
            onChange={(event) => {
              setExecution(event.target.checked ? 'enabled' : 'disabled')
              invalidateReport()
            }}
          />
          {t('creative.projects.permissionExecution')}
        </label>
        <label>
          <input
            type="checkbox"
            checked={network === 'enabled'}
            onChange={(event) => {
              setNetwork(event.target.checked ? 'enabled' : 'disabled')
              invalidateReport()
            }}
          />
          {t('creative.projects.permissionNetwork')}
        </label>
        <p className={css.muted}>{t('creative.projects.permissionsNote')}</p>
      </fieldset>
      </div>
      <div className={css.files}>
      <details className={css.field} open={!props.studio}>
        <summary>{t('creative.projects.fileTree')}</summary>
        <CreativeFileTreeList entries={fileTree} selectedPath={selectedFile} onSelect={selectFile} />
      </details>
      <label className={css.field}>
        <span className={css.muted}>{activeLabel}</span>
        <textarea
          className={css.projectTextarea}
          aria-label={activeLabel}
          value={activeValue}
          onChange={(event) => { updateActiveFile(event.target.value) }}
        />
      </label>
      <details>
        <summary>{t('creative.projects.extraFiles')}</summary>
        {Object.keys(extraFiles).map(path => (
          <div key={path} className={css.field}>
            <div className={css.row}>
              <span className={css.muted}>{path}</span>
              <button
                type="button"
                className={css.miniButton}
                onClick={() => {
                  if (selectedFile === path) setSelectedFile('SKILL.md')
                  setExtraFiles(current => {
                    const next = { ...current }
                    delete next[path]
                    return next
                  })
                  invalidateReport()
                }}
              >
                {t('creative.delete')}
              </button>
            </div>
          </div>
        ))}
        <div className={css.row}>
          <input
            className={css.projectInput}
            aria-label={t('creative.projects.filePath')}
            placeholder={t('creative.projects.filePath')}
            value={newFilePath}
            onChange={(event) => { setNewFilePath(event.target.value) }}
          />
          <button
            type="button"
            className={css.secondary}
            disabled={newFilePath.trim() === '' || Object.prototype.hasOwnProperty.call(extraFiles, newFilePath.trim())}
            onClick={() => {
              const path = newFilePath.trim()
              if (path === '') return
              setExtraFiles(current => ({ ...current, [path]: '' }))
              setSelectedFile(path)
              setNewFilePath('')
              invalidateReport()
            }}
          >
            {t('creative.projects.addFile')}
          </button>
        </div>
      </details>
      <details>
        <summary>{t('creative.projects.extraSamples')}</summary>
        {Object.keys(extraSamples).map(path => (
          <div key={path} className={css.field}>
            <div className={css.row}>
              <span className={css.muted}>{path}</span>
              <button
                type="button"
                className={css.miniButton}
                onClick={() => {
                  if (selectedFile === path) setSelectedFile('SKILL.md')
                  setExtraSamples(current => {
                    const next = { ...current }
                    delete next[path]
                    return next
                  })
                  invalidateReport()
                }}
              >
                {t('creative.delete')}
              </button>
            </div>
          </div>
        ))}
        <div className={css.row}>
          <input
            className={css.projectInput}
            aria-label={t('creative.projects.samplePath')}
            placeholder={t('creative.projects.samplePath')}
            value={newSamplePath}
            onChange={(event) => { setNewSamplePath(event.target.value) }}
          />
          <button
            type="button"
            className={css.secondary}
            disabled={newSamplePath.trim() === '' || Object.prototype.hasOwnProperty.call(extraSamples, newSamplePath.trim())}
            onClick={() => {
              const path = newSamplePath.trim()
              if (path === '') return
              setExtraSamples(current => ({ ...current, [path]: '' }))
              setSelectedFile(path)
              setNewSamplePath('')
              invalidateReport()
            }}
          >
            {t('creative.projects.addSample')}
          </button>
        </div>
      </details>
      </div>
      {!props.studio && <div className={css.row}>
        <button type="button" className={css.primary} disabled={busy} onClick={() => { void submit() }}>
          {busy ? t('creative.projects.validating') : t('creative.projects.validate')}
        </button>
      </div>}
      {report !== null && (!props.studio || view === 'config') && (
        <section className={css.report} aria-label={t('creative.projects.report')}>
          <header className={css.reportHeader}>
            <h3 className={css.cardTitle}>{t('creative.projects.report')}</h3>
            <span className={report.ok ? css.reportStateOk : css.reportStateError}>
              {report.ok ? t('creative.projects.reportOk') : t('creative.projects.reportFailed')}
            </span>
            <span className={css.muted}>{t(MODE_KEY[report.mode])}</span>
          </header>
          <p className={css.muted}>{`${t('creative.projects.digest')} · ${report.digest}`}</p>
          {report.issues.length > 0 && (
            <ul className={css.reportIssues}>
              {report.issues.map((issue, index) => {
                const target = issue.path !== undefined && filePaths.includes(issue.path) ? issue.path : null
                const text = `${issue.code}${issue.path === undefined ? '' : ` · ${issue.path}`}：${issue.message}`
                return (
                  <li key={`${issue.code}:${issue.path ?? ''}:${String(index)}`}>
                    {target === null
                      ? text
                      : <button type="button" className={css.issueLink} onClick={() => { selectFile(target); setView('files') }}>{text}</button>}
                  </li>
                )
              })}
            </ul>
          )}
        </section>
      )}
      {error !== null && <p className={css.error} role="alert">{error}</p>}
      {notice !== null && <p className={css.notice}>{notice}</p>}
    </section>
  )
}
