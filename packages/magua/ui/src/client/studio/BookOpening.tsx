/** Resume the current work without handing its text to a model. */
import { useRef, useState } from 'react'
import { MaguaIcon } from '../design/MaguaIcon.tsx'
import type { zh } from '../locales.ts'
import css from './BookOpening.module.css'

interface OpeningProps {
  readonly t: (id: keyof typeof zh) => string
  readonly book: string
  readonly title: string
  readonly content: string
  readonly previous: { title: string; read(): Promise<string> } | undefined
  resume(): void
}

/**
 * Show the live manuscript ending and a local, read-only recap.
 * @param props - selected chapter and optional predecessor in this book.
 * @returns A work cover and the author's two ways back into the text.
 */
export function BookOpening({ t, title, book, content, previous, resume }: OpeningProps) {
  const dialog = useRef<HTMLDialogElement>(null)
  const epoch = useRef(0)
  const [excerpt, setExcerpt] = useState('')
  const show = async () => {
    const id = ++epoch.current
    setExcerpt(t('loading'))
    dialog.current?.showModal()
    try {
      const text = previous ? await previous.read() : content
      if (id === epoch.current) setExcerpt(text.trim().slice(-900) || t('desk.blank'))
    } catch (error) {
      if (id === epoch.current) setExcerpt(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <section className={css.opening} aria-label={t('desk.resume')}>
      <div className={css.copy}>
        <small>{t('desk.resume')}　·　{t('onboarding.launch.mode.novel')}</small>
        <h2 title={book}>{book}</h2>
        <h3>{title}</h3>
        <p>{content.trim().split(/\n+/).slice(-2).map(s => s.slice(-36)).join('\n') || t('emptyChapter')}</p>
        <div className={css.buttons}>
          <button type="button" onClick={resume}><MaguaIcon name="pen" />{t('studio.continue')}<MaguaIcon name="arrow" /></button>
          <button type="button" onClick={() => { void show() }}><MaguaIcon name="time" />{t(previous ? 'desk.recap' : 'desk.reread')}</button>
        </div>
      </div>
      <dialog ref={dialog} className={css.recap} onClose={() => { epoch.current++ }}>
        <button type="button" onClick={() => dialog.current?.close()} aria-label={t('close')}><MaguaIcon name="x" /></button>
        <small>{t(previous ? 'desk.end' : 'desk.current')}</small>
        <h3>{previous?.title ?? title}</h3>
        <article>{excerpt}</article>
      </dialog>
    </section>
  )
}
