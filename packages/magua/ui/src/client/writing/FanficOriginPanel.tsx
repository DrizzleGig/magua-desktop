/** Canon-origin summary and read-only TXT source snapshot shown beside the fan-fiction book list. */
import type { CanonEntry, CanonKind, OriginSnapshot } from '@magua/novel-core/types'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'

/** Maximum code points rendered into the DOM for the collapsed read-only source text. */
export const ORIGIN_TEXT_RENDER_LIMIT = 20_000

/** Load state of the selected book's origin snapshot. */
export type OriginSnapshotStatus = 'loading' | 'ready' | 'error'

/** Props for the fan-fiction origin pane. */
export interface FanficOriginPanelProps {
  readonly canonEntries: readonly CanonEntry[]
  /** Read-only original-source snapshot of the selected book; null when none was captured. */
  readonly originSnapshot?: OriginSnapshot | null
  /** Load state of the snapshot request; defaults to ready. */
  readonly originSnapshotStatus?: OriginSnapshotStatus
  readonly t: (key: keyof typeof zh) => string
  canonKindLabel(kind: CanonKind): string
}

/**
 * Bound the read-only source text to a fixed number of Unicode code points so a large imported
 * TXT cannot create an unbounded DOM text node. Surrogate pairs are never split.
 * @param text - validated snapshot text.
 * @returns the rendered prefix and whether more text remains in the stored snapshot.
 */
export function previewOriginText(text: string): { readonly shown: string; readonly truncated: boolean } {
  if (text.length <= ORIGIN_TEXT_RENDER_LIMIT) return { shown: text, truncated: false }
  if (text.length <= ORIGIN_TEXT_RENDER_LIMIT * 2) {
    const points = [...text]
    if (points.length <= ORIGIN_TEXT_RENDER_LIMIT) return { shown: text, truncated: false }
    return { shown: points.slice(0, ORIGIN_TEXT_RENDER_LIMIT).join(''), truncated: true }
  }
  const prefix = [...text.slice(0, ORIGIN_TEXT_RENDER_LIMIT * 2)]
  return { shown: prefix.slice(0, ORIGIN_TEXT_RENDER_LIMIT).join(''), truncated: true }
}

/**
 * Render the fan-fiction canon origin list and the selected book's read-only original-source snapshot.
 * The snapshot is display-only: it is never part of the canon list, never editable, and never sent
 * back to the library.
 * @param props - canon entries, optional origin snapshot and load state, and localized labels.
 * @returns the origin pane.
 */
export function FanficOriginPanel(props: FanficOriginPanelProps) {
  const { canonEntries, originSnapshot = null, originSnapshotStatus = 'ready', t, canonKindLabel } = props
  const preview = originSnapshot === null ? null : previewOriginText(originSnapshot.text)
  return (
    <section className={`${css.pane} ${css.fanficOriginPane}`}>
      <div className={css.paneHeader}>
        <h2 className={css.sectionTitle}>{t('fanfic.origin')}</h2>
        <span className={css.meta}>{canonEntries.length} {t('fanfic.originEntries')}</span>
      </div>
      <div className={`${css.paneBody} ${css.fanficOriginBody}`}>
        <div className={css.fanficSourceBlock}>
          <h3 className={css.fanficSourceTitle}>{t('fanfic.sourceTitle')}</h3>
          <p className={css.fanficSourceReadonly}>{t('fanfic.sourceReadonly')}</p>
          {originSnapshotStatus === 'loading' && (
            <p className={css.muted}>{t('fanfic.sourceStatusLoading')}</p>
          )}
          {originSnapshotStatus === 'error' && (
            <>
              <p className={css.fanficSourceStatus}>{t('fanfic.sourceStatusError')}</p>
              <p className={css.fanficSourceError} role="alert">{t('fanfic.sourceError')}</p>
            </>
          )}
          {originSnapshotStatus === 'ready' && originSnapshot === null && (
            <p className={css.muted}>{t('fanfic.sourceMissing')}</p>
          )}
          {originSnapshotStatus === 'ready' && originSnapshot !== null && preview !== null && (
            <>
              <dl className={css.fanficSourceMeta}>
                <div className={css.fanficSourceMetaRow}>
                  <dt>{t('fanfic.sourceName')}</dt>
                  <dd>{originSnapshot.sourceName}</dd>
                </div>
                <div className={css.fanficSourceMetaRow}>
                  <dt>{t('fanfic.sourceHash')}</dt>
                  <dd><code className={css.fanficSourceHash}>{originSnapshot.sourceHash}</code></dd>
                </div>
                <div className={css.fanficSourceMetaRow}>
                  <dt>{t('fanfic.sourceCapturedAt')}</dt>
                  <dd>{originSnapshot.capturedAt}</dd>
                </div>
                <div className={css.fanficSourceMetaRow}>
                  <dt>{t('fanfic.sourceChars')}</dt>
                  <dd>{originSnapshot.chars}</dd>
                </div>
                <div className={css.fanficSourceMetaRow}>
                  <dt>{t('fanfic.sourceReadStatus')}</dt>
                  <dd>{t('fanfic.sourceStatusReady')}</dd>
                </div>
              </dl>
              <details className={css.fanficSourceDetails}>
                <summary>{t('fanfic.sourceShowText')}</summary>
                <pre className={css.fanficSourceText}>{preview.shown}</pre>
                {preview.truncated && <p className={css.meta}>{t('fanfic.sourceTruncated')}</p>}
              </details>
            </>
          )}
        </div>
        {canonEntries.length === 0
          ? <p className={css.muted}>{t('fanfic.noCanon')}</p>
          : canonEntries.map(item => (
            <p key={item.id} className={css.fanficOriginRow}>
              <span className={css.fanficOriginKind}>{canonKindLabel(item.kind)}</span>
              <span className={css.fanficOriginName}>{item.name}</span>
              <span className={css.meta}>{item.detail}</span>
            </p>
          ))}
      </div>
    </section>
  )
}
