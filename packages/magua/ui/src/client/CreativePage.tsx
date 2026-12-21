/** Creative workspace: templates, random premises, pinned notes, and local structure extraction. */
import { useEffect, useMemo, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { Material, MaterialKind } from '@magua/novel-core/types'
import type { CreativeProjectInput, CreativeProjectReport, CreativeProjectSummary } from '@magua/api-novel/types'
import {
  CREATIVE_BODY_MAX_CHARS, CREATIVE_SPACE, creativeDraftReport, extractStructure, isCreativeNote,
  loadCreativeNoteDrafts, randomPremise, saveCreativeNoteDraft, structureToBody, TEMPLATE_IDS,
  type CreativeNoteDraft, type Premise, type StructureField, type TemplateId,
} from './creative.ts'
import { MaguaIcon } from './design/MaguaIcon.tsx'
import type { StudioActions } from './studio/ModelChoice.tsx'
import { mainSessionModelSelection } from './sessionModel.ts'
import { addLeaveGuard } from './workspace/leave-guard.ts'
import css from './CreativePage.module.css'
import { CreativeProjectPanel } from './CreativeProjectPanel.tsx'

/** Actions the creative page needs from the materials service. */
export interface CreativeFace {
  readonly studio?: StudioActions
  openAgent?(): void
  /** @returns every material note. */
  listMaterials(): Promise<Material[]>
  /** @param input - note title, body, and category. */
  createMaterial(input: { title: string; body?: string; kind?: MaterialKind; bookId?: string | null }): Promise<Material>
  /** @param id - material id. @param input - title, body, or pin changes. */
  updateMaterial(id: string, input: { title?: string; body?: string; pinned?: boolean }): Promise<Material>
  /** @param id - material id. */
  deleteMaterial(id: string): Promise<boolean>
  /** @param noteId - creative-space material id. */
  createSkillDraft(noteId: string): Promise<{
    name: string
    description: string
    directory: string
    bytes: number
  }>
  /** @param noteId - creative-space material id. */
  createRestrictedTemplate(noteId: string): Promise<{
    name: string
    directory: string
    bytes: number
  }>
  /** Optional creative project callbacks; omitted by legacy page fixtures. */
  listCreativeProjects?(): Promise<CreativeProjectSummary[]>
  readCreativeProject?(name: string): Promise<CreativeProjectInput>
  saveCreativeProject?(input: CreativeProjectInput): Promise<CreativeProjectReport>
  deleteCreativeProject?(name: string): Promise<boolean>
}

/** Props for the creative workspace. */
export type CreativePageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<CreativeFace>

const TEMPLATE_TITLE_KEY: Record<TemplateId, `creative.template.${TemplateId}`> = {
  character: 'creative.template.character',
  scene: 'creative.template.scene',
  conflict: 'creative.template.conflict',
  opening: 'creative.template.opening',
  twist: 'creative.template.twist',
}

interface CreativeExportSummary {
  readonly kind: 'skill' | 'template'
  readonly name: string
  readonly directory: string
  readonly bytes: number
}

/**
 * Render the creative workspace.
 * @param props - runtime, locale, and material operations.
 * @returns the creative page.
 */
export function CreativePage(props: CreativePageProps) {
  const {
    t, listMaterials, createMaterial, updateMaterial, deleteMaterial, createSkillDraft, createRestrictedTemplate,
    listCreativeProjects, readCreativeProject, saveCreativeProject, deleteCreativeProject,
  } = props
  const inherited = props.useSessions?.(mainSessionModelSelection)
  const [projectView, setProjectView] = useState(Boolean(props.studio))
  const [notes, setNotes] = useState<Material[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [body, setBody] = useState('')
  const [saved, setSaved] = useState({ title: '', body: '' })
  const [premise, setPremise] = useState<Premise>(() => randomPremise())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [exportSummary, setExportSummary] = useState<CreativeExportSummary | null>(null)

  const labels = useMemo<Record<StructureField, string>>(() => ({
    character: t('creative.field.character'),
    place: t('creative.field.place'),
    conflict: t('creative.field.conflict'),
    hook: t('creative.field.hook'),
  }), [t])
  const structure = useMemo(() => extractStructure(body, labels), [body, labels])
  const report = useMemo(() => creativeDraftReport(title, body), [title, body])
  const bodyMaxLabel = CREATIVE_BODY_MAX_CHARS.toLocaleString('en-US')

  const draftOf = (id: string): CreativeNoteDraft | undefined => {
    if (typeof localStorage === 'undefined') return undefined
    return loadCreativeNoteDrafts(localStorage)[id]
  }
  const rememberDraft = (id: string, draft: CreativeNoteDraft): void => {
    if (typeof localStorage === 'undefined') return
    saveCreativeNoteDraft(localStorage, id, draft)
  }
  const forgetDraft = (id: string): void => {
    if (typeof localStorage === 'undefined') return
    saveCreativeNoteDraft(localStorage, id, null)
  }

  const load = async (selectId?: string): Promise<void> => {
    const materials = await listMaterials()
    const creativeNotes = materials
      .filter(isCreativeNote)
      .sort((left, right) => Number(right.pinned === true) - Number(left.pinned === true))
    setNotes(creativeNotes)
    const target = selectId === undefined
      ? creativeNotes[0]?.id ?? null
      : creativeNotes.find(note => note.id === selectId)?.id ?? null
    setSelectedId(target)
    const note = creativeNotes.find(item => item.id === target) ?? null
    const draft = target === null ? undefined : draftOf(target)
    setTitle(draft?.title ?? note?.title ?? '')
    setBody(draft?.body ?? note?.body ?? '')
    setSaved({ title: note?.title ?? '', body: note?.body ?? '' })
    setNotice(null)
    setExportSummary(null)
  }

  const openNote = (note: Material): void => {
    const draft = draftOf(note.id)
    setSelectedId(note.id)
    setTitle(draft?.title ?? note.title)
    setBody(draft?.body ?? note.body)
    setSaved({ title: note.title, body: note.body })
    setNotice(null)
    setExportSummary(null)
  }

  useEffect(() => {
    let live = true
    void listMaterials().then(
      (materials) => {
        if (!live) return
        const creativeNotes = materials
          .filter(isCreativeNote)
          .sort((left, right) => Number(right.pinned === true) - Number(left.pinned === true))
        setNotes(creativeNotes)
        const first = creativeNotes[0]
        const draft = first === undefined ? undefined : draftOf(first.id)
        setSelectedId(first?.id ?? null)
        setTitle(draft?.title ?? first?.title ?? '')
        setBody(draft?.body ?? first?.body ?? '')
        setSaved({ title: first?.title ?? '', body: first?.body ?? '' })
      },
      (caught: unknown) => { if (live) setError(caught instanceof Error ? caught.message : String(caught)) },
    )
    return () => { live = false }
  }, [listMaterials])

  const run = async (action: () => Promise<void>): Promise<void> => {
    setBusy(true)
    setError(null)
    setNotice(null)
    setExportSummary(null)
    try {
      await action()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(false)
    }
  }

  const useTemplate = (id: TemplateId): void => {
    void run(async () => {
      const scaffold = [
        `${labels.character}：`,
        `${labels.place}：`,
        `${labels.conflict}：`,
        `${labels.hook}：`,
      ].join('\n')
      const note = await createMaterial({ title: t(TEMPLATE_TITLE_KEY[id]), body: scaffold, kind: 'note', bookId: CREATIVE_SPACE })
      await load(note.id)
    })
  }

  const savePremise = (): void => {
    void run(async () => {
      const text = [
        `${t('creative.premise.genre')}：${premise.genre}`,
        `${t('creative.premise.place')}：${premise.place}`,
        `${t('creative.premise.hero')}：${premise.hero}`,
        `${t('creative.premise.conflict')}：${premise.conflict}`,
        `${t('creative.premise.twist')}：${premise.twist}`,
      ].join('\n')
      const note = await createMaterial({ title: t('creative.premiseTitle'), body: text, kind: 'note', bookId: CREATIVE_SPACE })
      await load(note.id)
      setNotice(t('creative.saved'))
    })
  }

  const newNote = (): void => {
    void run(async () => {
      const note = await createMaterial({ title: t('creative.untitled'), body: '', kind: 'note', bookId: CREATIVE_SPACE })
      await load(note.id)
    })
  }

  const saveNote = (): void => {
    if (selectedId === null) return
    void run(async () => {
      await updateMaterial(selectedId, { title: title.trim() === '' ? t('creative.untitled') : title, body })
      forgetDraft(selectedId)
      await load(selectedId)
      setNotice(t('creative.saved'))
    })
  }

  const exportSkill = (): void => {
    if (selectedId === null) return
    void run(async () => {
      const nextTitle = title.trim() === '' ? t('creative.untitled') : title
      await updateMaterial(selectedId, { title: nextTitle, body })
      const draft = await createSkillDraft(selectedId)
      forgetDraft(selectedId)
      await load(selectedId)
      setNotice(`${t('creative.exportSkillDone')} ${draft.directory}`)
      setExportSummary({ kind: 'skill', name: draft.name, directory: draft.directory, bytes: draft.bytes })
    })
  }

  const exportRestricted = (): void => {
    if (selectedId === null) return
    void run(async () => {
      const nextTitle = title.trim() === '' ? t('creative.untitled') : title
      await updateMaterial(selectedId, { title: nextTitle, body })
      const template = await createRestrictedTemplate(selectedId)
      forgetDraft(selectedId)
      await load(selectedId)
      setNotice(`${t('creative.exportTemplateDone')} ${template.directory}`)
      setExportSummary({ kind: 'template', name: template.name, directory: template.directory, bytes: template.bytes })
    })
  }

  const togglePin = (note: Material): void => {
    void run(async () => {
      await updateMaterial(note.id, { pinned: note.pinned !== true })
      await load(note.id)
    })
  }

  const removeNote = (note: Material): void => {
    void run(async () => {
      await deleteMaterial(note.id)
      forgetDraft(note.id)
      await load()
    })
  }

  const saveStructure = (): void => {
    if (structureToBody(structure, labels) === '') return
    void run(async () => {
      await createMaterial({
        title: `${title.trim() === '' ? t('creative.untitled') : title.trim()} · ${t('creative.structure')}`,
        body: structureToBody(structure, labels),
        kind: 'canon',
      })
      setNotice(t('creative.saved'))
    })
  }

  const dirty = title !== saved.title || body !== saved.body
  const projectPanelReady = listCreativeProjects !== undefined && readCreativeProject !== undefined
    && saveCreativeProject !== undefined && deleteCreativeProject !== undefined

  useEffect(() => addLeaveGuard(async () => {
    const scope = 'panel' as const
    if (busy) return { ok: false, revision: 0, coverage: scope }
    if (!dirty) return { ok: true, revision: 0, coverage: scope }
    if (typeof localStorage !== 'undefined' && selectedId !== null) {
      saveCreativeNoteDraft(localStorage, selectedId, { title, body })
      const stored = loadCreativeNoteDrafts(localStorage)[selectedId]
      if (stored?.title === title && stored.body === body) {
        return { ok: true, revision: 0, coverage: scope }
      }
    }
    setError(t('workspace.switchDraftNotSaved'))
    return { ok: false, revision: 0, coverage: scope }
  }), [busy, dirty, selectedId, title, body, t])

  return (
    <div className={css.page} data-project={projectPanelReady && projectView} data-studio={Boolean(props.studio)}>
      <header className={css.pageHeader}>
        <h1 className={css.pageTitle}>{t('workbench.creative.title')}</h1>
        {props.studio && projectPanelReady && <>
          <button type="button" className={projectView ? css.primary : css.secondary} onClick={() => setProjectView(true)}>{t('studio.project')}</button>
          <button type="button" className={projectView ? css.secondary : css.primary} onClick={() => setProjectView(false)}>{t('creative.notes')}</button>
          <button type="button" className={css.secondary} onClick={props.openAgent}>{t('studio.more')}</button>
        </>}
      </header>
      <div className={css.layout}>
        <aside className={css.rail}>
          <section className={css.card}>
            <h2 className={css.cardTitle}>{t('creative.templates')}</h2>
            <div className={css.templateList}>
              {TEMPLATE_IDS.map(id => (
                <button key={id} type="button" className={css.templateButton} disabled={busy} onClick={() => { useTemplate(id) }}>
                  {t(TEMPLATE_TITLE_KEY[id])}
                </button>
              ))}
            </div>
          </section>
          <section className={css.card}>
            <h2 className={css.cardTitle}>{t('creative.random')}</h2>
            <dl className={css.premise}>
              <dt>{t('creative.premise.genre')}</dt><dd>{premise.genre}</dd>
              <dt>{t('creative.premise.place')}</dt><dd>{premise.place}</dd>
              <dt>{t('creative.premise.hero')}</dt><dd>{premise.hero}</dd>
              <dt>{t('creative.premise.conflict')}</dt><dd>{premise.conflict}</dd>
              <dt>{t('creative.premise.twist')}</dt><dd>{premise.twist}</dd>
            </dl>
            <div className={css.row}>
              <button type="button" className={css.secondary} disabled={busy} onClick={() => { setPremise(randomPremise()) }}>
                {t('creative.randomize')}
              </button>
              <button type="button" className={css.primary} disabled={busy} onClick={savePremise}>
                {t('creative.saveNote')}
              </button>
            </div>
          </section>
        </aside>

        <section className={css.notesPane}>
          <header className={css.paneHeader}>
            <h2 className={css.cardTitle}>{t('creative.notes')}</h2>
            <button type="button" className={css.secondary} disabled={busy} onClick={newNote}>{t('creative.newNote')}</button>
          </header>
          {notes.length === 0
            ? <p className={css.muted}>{t('creative.emptyNotes')}</p>
            : (
              <ul className={css.noteList}>
                {notes.map(note => (
                  <li key={note.id} className={note.id === selectedId ? css.noteRowActive : css.noteRow}>
                    <button type="button" className={css.noteOpen} onClick={() => { openNote(note) }}>
                      {note.pinned === true && <span className={css.pin} aria-hidden="true"><MaguaIcon name="pin" size={14} /></span>}
                      <span>{note.title}</span>
                    </button>
                    <button type="button" className={css.miniButton} onClick={() => { togglePin(note) }}>
                      {note.pinned === true ? t('creative.unpin') : t('creative.pin')}
                    </button>
                    <button type="button" className={css.miniButton} onClick={() => { removeNote(note) }}>{t('creative.delete')}</button>
                  </li>
                ))}
              </ul>
            )}
        </section>

        <section className={css.editorPane}>
          <div className={css.noteEditor}>
          <header className={css.paneHeader}>
            <input
              className={css.titleInput}
              value={title}
              placeholder={t('creative.titlePlaceholder')}
              aria-label={t('creative.titlePlaceholder')}
              onChange={(event) => {
                const next = event.target.value
                setTitle(next)
                setNotice(null)
                setExportSummary(null)
                if (selectedId !== null) rememberDraft(selectedId, { title: next, body })
              }}
            />
            <button type="button" className={css.primary} disabled={!dirty || busy || selectedId === null} onClick={saveNote}>
              {t('creative.save')}
            </button>
          </header>
          <textarea
            className={css.bodyArea}
            value={body}
            placeholder={t('creative.bodyPlaceholder')}
            onChange={(event) => {
              const next = event.target.value
              setBody(next)
              setNotice(null)
              setExportSummary(null)
              if (selectedId !== null) rememberDraft(selectedId, { title, body: next })
            }}
          />
          <section className={css.structureCard}>
            <header className={css.structureHeader}>
              <h3 className={css.cardTitle}>{t('creative.structure')}</h3>
              <button type="button" className={css.secondary} disabled={!report.ok || busy || selectedId === null} onClick={exportSkill}>
                {t('creative.exportSkill')}
              </button>
              <button type="button" className={css.secondary} disabled={!report.ok || busy || selectedId === null} onClick={exportRestricted}>
                {t('creative.exportTemplate')}
              </button>
              <button type="button" className={css.secondary} disabled={busy} onClick={saveStructure}>
                {t('creative.saveAsMaterial')}
              </button>
            </header>
            <section className={css.report} aria-label={t('creative.report.title')}>
              <header className={css.reportHeader}>
                <h3 className={css.cardTitle}>{t('creative.report.title')}</h3>
                <span className={report.ok ? css.reportStateOk : css.reportStateError}>
                  {t(report.ok ? 'creative.report.passed' : 'creative.report.failed')}
                </span>
                <span className={css.muted}>{t('creative.report.bodyCount', { count: report.bodyChars.toLocaleString('en-US'), max: bodyMaxLabel })}</span>
              </header>
              {report.ok
                ? <p className={css.reportDetail}>{t('creative.report.passedDetail')}</p>
                : (
                  <ul className={css.reportIssues}>
                    {report.issues.map(issue => (
                      <li key={issue}>
                        {issue === 'body-empty'
                          ? t('creative.report.bodyEmpty')
                          : t('creative.report.bodyTooLong', { max: bodyMaxLabel })}
                      </li>
                    ))}
                  </ul>
                )}
              {report.titleWillFallback && <p className={css.reportHint}>{t('creative.report.titleFallback', { untitled: t('creative.untitled') })}</p>}
            </section>
            {structureToBody(structure, labels) === ''
              ? <p className={css.muted}>{t('creative.structureEmpty')}</p>
              : (
                <dl className={css.structureList}>
                  {(['character', 'place', 'conflict', 'hook'] as const).map(field => (
                    structure[field].trim() === ''
                      ? null
                      : <div key={field} className={css.structureRow}>
                        <dt>{labels[field]}</dt>
                        <dd>{structure[field]}</dd>
                      </div>
                  ))}
                </dl>
              )}
          </section>
          {notice !== null && <p className={css.notice}>{notice}</p>}
          {exportSummary !== null && (
            <section className={css.report} aria-label={t('creative.exportSummary.title')}>
              <h3 className={css.cardTitle}>{t('creative.exportSummary.title')}</h3>
              <p>
                {t('creative.exportSummary.meta', {
                  kind: t(exportSummary.kind === 'skill' ? 'creative.exportSummary.skill' : 'creative.exportSummary.template'),
                  name: exportSummary.name,
                  bytes: String(exportSummary.bytes),
                })}
              </p>
              <p className={css.muted}>{exportSummary.directory}</p>
            </section>
          )}
          </div>
          {projectPanelReady && (
            <CreativeProjectPanel
              t={t}
              studio={props.studio}
              inherited={inherited}
              useWorkspaces={props.useWorkspaces}
              noteTitle={title}
              noteBody={body}
              listProjects={listCreativeProjects}
              readProject={readCreativeProject}
              saveProject={saveCreativeProject}
              deleteProject={deleteCreativeProject}
            />
          )}
          {error !== null && <p className={css.error}>{error}</p>}
        </section>
      </div>
    </div>
  )
}
