/** Materials overview: library totals and per-book chapter counts. */
import { useEffect, useState } from 'react'
import type { Book, ChapterMeta, Material, MaterialKind } from '@magua/novel-core/types'
import type { ModelSelection, NovelStatus } from '@magua/api-novel/types'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { zh } from './locales.ts'
import { analyzeStyle, type StyleProfile } from './styleProfile.ts'
import { mainSessionModelSelection } from './sessionModel.ts'
import css from './MaterialsPage.module.css'

const TABS = [
  { id: 'note', label: 'materials.tab.note' },
  { id: 'voice', label: 'materials.tab.voice' },
  { id: 'memory', label: 'materials.tab.memory' },
  { id: 'canon', label: 'materials.tab.canon' },
] as const satisfies ReadonlyArray<{ id: MaterialKind; label: keyof typeof zh }>

/** Library reads the materials page needs. */
export interface MaterialsFace {
  /** @returns whether a library is open. */
  loadStatus(): Promise<NovelStatus>
  /** @returns every book. */
  listBooks(): Promise<Book[]>
  /** @param bookId - book id. */
  listChapters(bookId: string): Promise<ChapterMeta[]>
  /** @returns material notes newest first. */
  listMaterials(): Promise<Material[]>
  /** @param input - material title, body, and category. */
  createMaterial(input: { title: string; body?: string; kind?: MaterialKind }): Promise<Material>
  /** @param id - material id. @param input - pin/archive changes. */
  updateMaterial(id: string, input: { pinned?: boolean; archived?: boolean }): Promise<Material>
  /** @param id - material id. */
  deleteMaterial(id: string): Promise<boolean>
  /** @param input - profile kind and sample. @param modelSelection - explicit model route for this request. @returns the extracted profile. */
  analyzeMaterial(input: { kind: 'voice' | 'canon' | 'memory'; sample: string }, modelSelection?: ModelSelection): Promise<string>
}

/** Full props for the materials page. */
export type MaterialsPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<MaterialsFace>

/**
 * Render library totals and per-book rows.
 * @param props - runtime, locale, and library reads.
 * @returns the materials page.
 */
export function MaterialsPage(props: MaterialsPageProps) {
  const { t, loadStatus, listBooks, listChapters, listMaterials, createMaterial, updateMaterial, deleteMaterial, analyzeMaterial } = props
  const modelSelection = props.useSessions(mainSessionModelSelection)
  const [ready, setReady] = useState<boolean | null>(null)
  const [books, setBooks] = useState<Book[]>([])
  const [chapters, setChapters] = useState<Record<string, number>>({})
  const [materials, setMaterials] = useState<Material[]>([])
  const [activeKind, setActiveKind] = useState<MaterialKind>('note')
  const [materialTitle, setMaterialTitle] = useState('')
  const [materialBody, setMaterialBody] = useState('')
  const [materialBusy, setMaterialBusy] = useState(false)
  const [voiceSample, setVoiceSample] = useState('')
  const [voiceProfile, setVoiceProfile] = useState<StyleProfile | null>(null)
  const [voiceAiProfile, setVoiceAiProfile] = useState<string | null>(null)
  const [voiceBusy, setVoiceBusy] = useState(false)
  const [voiceAiBusy, setVoiceAiBusy] = useState(false)
  const [extractSample, setExtractSample] = useState('')
  const [extractResult, setExtractResult] = useState<string | null>(null)
  const [extractKind, setExtractKind] = useState<'canon' | 'memory' | null>(null)
  const [extractBusy, setExtractBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let live = true
    void (async () => {
      try {
        const status = await loadStatus()
        if (!live) return
        setReady(status.ready)
        if (!status.ready) return
        const list = await listBooks()
        const counts = await Promise.all(list.map(async book => [book.id, (await listChapters(book.id)).length] as const))
        const notes = await listMaterials()
        if (!live) return
        setBooks(list)
        setChapters(Object.fromEntries(counts))
        setMaterials(notes)
      } catch (caught) {
        if (live) setError(caught instanceof Error ? caught.message : String(caught))
      }
    })()
    return () => { live = false }
  }, [loadStatus, listBooks, listChapters, listMaterials])

  const addMaterial = async (): Promise<void> => {
    if (materialTitle.trim() === '') return
    setMaterialBusy(true)
    setError(null)
    try {
      await createMaterial({ title: materialTitle.trim(), body: materialBody, kind: activeKind })
      setMaterials(await listMaterials())
      setMaterialTitle('')
      setMaterialBody('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setMaterialBusy(false)
    }
  }

  const removeMaterial = async (id: string): Promise<void> => {
    setError(null)
    try {
      await deleteMaterial(id)
      setMaterials(await listMaterials())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const togglePinned = async (material: Material): Promise<void> => {
    setError(null)
    try {
      await updateMaterial(material.id, { pinned: material.pinned !== true })
      setMaterials(await listMaterials())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const toggleArchived = async (material: Material): Promise<void> => {
    setError(null)
    try {
      await updateMaterial(material.id, { archived: material.archived !== true })
      setMaterials(await listMaterials())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    }
  }

  const learnVoice = async (): Promise<void> => {
    const profile = analyzeStyle(voiceSample)
    if (profile.chars === 0) {
      setError(t('materials.voiceEmpty'))
      return
    }
    setVoiceBusy(true)
    setError(null)
    setVoiceProfile(profile)
    try {
      await createMaterial({ title: t('materials.voiceSampleTitle'), body: profile.summary, kind: 'voice' })
      setMaterials(await listMaterials())
      setVoiceSample('')
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setVoiceBusy(false)
    }
  }

  const analyzeVoice = async (): Promise<void> => {
    if (voiceSample.trim() === '') {
      setError(t('materials.voiceEmpty'))
      return
    }
    setVoiceAiBusy(true)
    setError(null)
    try {
      const profile = await analyzeMaterial({ kind: 'voice', sample: voiceSample }, modelSelection)
      setVoiceAiProfile(profile)
      await createMaterial({ title: t('materials.aiVoiceTitle'), body: profile, kind: 'voice' })
      setMaterials(await listMaterials())
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setVoiceAiBusy(false)
    }
  }

  const extractMaterial = async (): Promise<void> => {
    if (extractSample.trim() === '') {
      setError(t('materials.aiEmpty'))
      return
    }
    const kind = activeKind === 'canon' ? 'canon' : 'memory'
    const sample = extractSample
    setExtractBusy(true)
    setError(null)
    try {
      const profile = await analyzeMaterial({ kind, sample }, modelSelection)
      setExtractResult(profile)
      setExtractKind(kind)
      await createMaterial({
        title: kind === 'canon' ? t('materials.aiCanonTitle') : t('materials.aiMemoryTitle'),
        body: profile,
        kind,
      })
      setMaterials(await listMaterials())
      setExtractSample(current => current === sample ? '' : current)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setExtractBusy(false)
    }
  }

  const totalChapters = Object.values(chapters).reduce((sum, value) => sum + value, 0)
  const totalWords = books.reduce((sum, book) => sum + book.wordCount, 0)
  const visibleMaterials = materials
    .filter(material => (material.kind ?? 'note') === activeKind)
    .sort((left, right) => Number(right.pinned === true) - Number(left.pinned === true)
      || right.updatedAt.localeCompare(left.updatedAt))

  return (
    <div className={css.page}>
      <h1 className={css.title}>{t('materials.title')}</h1>
      <p className={css.subtitle}>{t('materials.subtitle')}</p>
      <nav className={css.tabs}>
        {TABS.map(tab => (
          <button
            key={tab.id}
            type="button"
            className={activeKind === tab.id ? css.tabActive : css.tab}
            aria-current={activeKind === tab.id ? 'page' : undefined}
            onClick={() => { setActiveKind(tab.id) }}
          >
            {t(tab.label)}
          </button>
        ))}
      </nav>
      {error !== null && <p className={css.error}>{error}</p>}
      {ready === false && <p className={css.note}>{t('libraryNotReady')}</p>}
      {ready === true && (
        <>
          {activeKind === 'note' && (
            <>
              <dl className={css.stats}>
                <div><dt>{t('materials.books')}</dt><dd>{books.length}</dd></div>
                <div><dt>{t('materials.chapters')}</dt><dd>{totalChapters}</dd></div>
                <div><dt>{t('materials.words')}</dt><dd>{totalWords}</dd></div>
              </dl>
              {books.length === 0
                ? <p className={css.note}>{t('materials.empty')}</p>
                : (
                  <ul className={css.books}>
                    {books.map(book => (
                      <li key={book.id} className={css.book}>
                        <span className={css.bookTitle}>{book.title}</span>
                        <span className={css.meta}>{chapters[book.id] ?? 0} {t('materials.chapters')}</span>
                        <span className={css.meta}>{book.wordCount} {t('materials.words')}</span>
                      </li>
                    ))}
                  </ul>
                )}
            </>
          )}
          {activeKind === 'voice' && (
            <>
              <p className={css.note}>{t('materials.voiceIntro')}</p>
              <section className={css.voicePanel}>
                <h2 className={css.notesTitle}>{t('materials.voiceLearn')}</h2>
                <textarea
                  className={css.textarea}
                  value={voiceSample}
                  placeholder={t('materials.voiceSamplePlaceholder')}
                  onChange={(event) => { setVoiceSample(event.target.value) }}
                />
                <div className={css.voiceActions}>
                  <button type="button" className={css.save} disabled={voiceBusy || voiceAiBusy} onClick={() => { void learnVoice() }}>
                    {voiceBusy ? t('materials.voiceLearning') : t('materials.voiceLearnAction')}
                  </button>
                  <button type="button" className={css.secondaryButton} disabled={voiceBusy || voiceAiBusy} onClick={() => { void analyzeVoice() }}>
                    {voiceAiBusy ? t('materials.aiAnalyzing') : t('materials.aiVoiceAction')}
                  </button>
                </div>
                {voiceProfile !== null && <pre className={css.voicePreview}>{voiceProfile.summary}</pre>}
                {voiceAiProfile !== null && <pre className={css.voicePreview}>{voiceAiProfile}</pre>}
              </section>
            </>
          )}
          {activeKind === 'memory' && (
            <>
              <p className={css.note}>{t('materials.memoryIntro')}</p>
              <section className={css.voicePanel}>
                <h2 className={css.notesTitle}>{t('materials.aiMemoryTitle')}</h2>
                <textarea
                  className={css.textarea}
                  value={extractSample}
                  placeholder={t('materials.aiSamplePlaceholder')}
                  onChange={(event) => { setExtractSample(event.target.value) }}
                />
                <button type="button" className={css.save} disabled={extractBusy} onClick={() => { void extractMaterial() }}>
                  {extractBusy ? t('materials.aiAnalyzing') : t('materials.aiExtractAction')}
                </button>
                {extractResult !== null && extractKind === 'memory' && <pre className={css.voicePreview}>{extractResult}</pre>}
              </section>
            </>
          )}
          {activeKind === 'canon' && (
            <>
              <p className={css.note}>{t('materials.canonIntro')}</p>
              <section className={css.voicePanel}>
                <h2 className={css.notesTitle}>{t('materials.aiCanonTitle')}</h2>
                <textarea
                  className={css.textarea}
                  value={extractSample}
                  placeholder={t('materials.aiSamplePlaceholder')}
                  onChange={(event) => { setExtractSample(event.target.value) }}
                />
                <button type="button" className={css.save} disabled={extractBusy} onClick={() => { void extractMaterial() }}>
                  {extractBusy ? t('materials.aiAnalyzing') : t('materials.aiExtractAction')}
                </button>
                {extractResult !== null && extractKind === 'canon' && <pre className={css.voicePreview}>{extractResult}</pre>}
              </section>
            </>
          )}
          <section className={css.notes}>
            <h2 className={css.notesTitle}>{t(TABS.find(tab => tab.id === activeKind)?.label ?? 'materials.tab.note')}</h2>
            <div className={css.noteForm}>
              <input
                className={css.input}
                value={materialTitle}
                placeholder={t('materials.materialTitle')}
                onChange={(event) => { setMaterialTitle(event.target.value) }}
              />
              <textarea
                className={css.textarea}
                value={materialBody}
                placeholder={t('materials.materialBody')}
                onChange={(event) => { setMaterialBody(event.target.value) }}
              />
              <button
                type="button"
                className={css.save}
                disabled={materialBusy || materialTitle.trim() === ''}
                onClick={() => { void addMaterial() }}
              >
                {materialBusy ? t('materials.adding') : t('materials.addMaterial')}
              </button>
            </div>
            {visibleMaterials.length === 0
              ? <p className={css.note}>{t('materials.emptyKind')}</p>
              : (
                <ul className={css.notesList}>
                  {visibleMaterials.map(material => (
                    <li key={material.id} className={css.noteCard} data-archived={material.archived === true}>
                      <div className={css.noteHead}>
                        <span className={css.noteTitle}>{material.title}</span>
                        {material.pinned === true && <span className={css.badge}>{t('materials.pinned')}</span>}
                        {material.archived === true && <span className={css.badge}>{t('materials.archived')}</span>}
                        <div className={css.noteActions}>
                          <button type="button" className={css.noteAction} onClick={() => { void togglePinned(material) }}>
                            {material.pinned === true ? t('materials.unpin') : t('materials.pin')}
                          </button>
                          <button type="button" className={css.noteAction} onClick={() => { void toggleArchived(material) }}>
                            {material.archived === true ? t('materials.unarchive') : t('materials.archive')}
                          </button>
                          <button type="button" className={css.delete} onClick={() => { void removeMaterial(material.id) }}>
                            {t('materials.deleteMaterial')}
                          </button>
                        </div>
                      </div>
                      {material.body !== '' && <p className={css.noteBody}>{material.body}</p>}
                    </li>
                  ))}
                </ul>
              )}
          </section>
        </>
      )}
      <p className={css.note}>{t('materials.note')}</p>
    </div>
  )
}
