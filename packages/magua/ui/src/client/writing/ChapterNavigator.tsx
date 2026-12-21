/** Chapter search, jump controls, body-search results, and the virtual chapter list. */
import type { CompositionEvent, KeyboardEvent, RefObject } from 'react'
import type { ChapterMeta } from '@magua/novel-core/types'
import type { BookSearchHit, BookSearchResult } from '@magua/api-novel/types'
import type { ChapterLayout } from '../chapterWindow.ts'
import { CHAPTER_VOLUME_HEIGHT } from '../chapterWindow.ts'
import type { SearchHitGroup } from '../groupSearchHits.ts'
import type { zh } from '../locales.ts'
import css from '../HomePage.module.css'

/** Props for the chapter navigator. */
export interface ChapterNavigatorProps {
  readonly t: (key: keyof typeof zh) => string
  readonly selectedBookId: string | null
  readonly chapters: readonly ChapterMeta[]
  readonly visibleChapters: readonly ChapterMeta[]
  readonly currentPosition: { readonly index: number; readonly total: number }
  readonly selectedChapterId: string | null
  readonly chapterQuery: string
  readonly chapterVolume: string
  readonly chapterVolumes: readonly string[]
  readonly jumpPosition: string
  readonly jumpNote: string | null
  readonly bodyResults: BookSearchResult | null
  readonly bodyGroups: readonly SearchHitGroup[]
  readonly bodySearching: boolean
  readonly bodyMoreBusy: boolean
  readonly bodyExportAllBusy: boolean
  readonly chapterSearchRef: RefObject<HTMLInputElement | null>
  readonly jumpInputRef: RefObject<HTMLInputElement | null>
  readonly chapterViewportRef: RefObject<HTMLDivElement | null>
  readonly chapterCanvasRef: RefObject<HTMLDivElement | null>
  readonly chapterLayout: ChapterLayout
  readonly renderedChapters: readonly { readonly item: ChapterMeta; readonly index: number }[]
  onChapterQueryChange(value: string): void
  onChapterVolumeChange(value: string): void
  onSearchBody(): void
  onJumpPositionChange(value: string): void
  onJumpChapter(): void
  onExportBodyResults(): void
  onExportBodyResultsMarkdown(): void
  onExportAllBodyResultsMarkdown(): void
  onOpenSearchHit(hit: BookSearchHit): void
  onLoadMoreBody(): void
  onSelectChapter(chapter: ChapterMeta): void
  onViewportKeyDown(event: KeyboardEvent<HTMLDivElement>): void
  onCompositionStart(): void
  onCompositionEnd(event: CompositionEvent<HTMLDivElement>): void
  onViewportScroll(scrollTop: number): void
}

/**
 * Render the chapter pane without owning selection, search, or virtualization state.
 * @param props - filter values, layout window, and author actions.
 * @returns the chapter tools and virtual list.
 */
export function ChapterNavigator(props: ChapterNavigatorProps) {
  const {
    t, selectedBookId, chapters, visibleChapters, currentPosition, selectedChapterId, chapterQuery,
    chapterVolume, chapterVolumes, jumpPosition, jumpNote, bodyResults, bodyGroups, bodySearching,
    bodyMoreBusy, bodyExportAllBusy, chapterSearchRef, jumpInputRef, chapterViewportRef,
    chapterCanvasRef, chapterLayout, renderedChapters, onChapterQueryChange, onChapterVolumeChange,
    onSearchBody, onJumpPositionChange, onJumpChapter, onExportBodyResults,
    onExportBodyResultsMarkdown, onExportAllBodyResultsMarkdown, onOpenSearchHit, onLoadMoreBody,
    onSelectChapter, onViewportKeyDown, onCompositionStart, onCompositionEnd, onViewportScroll,
  } = props
  return (
    <>
      <div className={css.chapterTools}>
        <div className={css.chapterFilter}>
          <input
            className={css.input}
            ref={chapterSearchRef}
            value={chapterQuery}
            placeholder={t('chapterSearchPlaceholder')}
            aria-label={t('chapterSearchPlaceholder')}
            onChange={(event) => { onChapterQueryChange(event.target.value) }}
          />
          <select
            className={css.input}
            value={chapterVolume}
            aria-label={t('volumeFilter')}
            onChange={(event) => { onChapterVolumeChange(event.target.value) }}
          >
            <option value="">{t('allVolumes')}</option>
            {chapterVolumes.map(volume => (
              <option key={volume} value={volume}>{volume}</option>
            ))}
          </select>
          <button
            type="button"
            className={css.buttonSecondary}
            disabled={bodySearching || selectedBookId === null}
            onClick={onSearchBody}
          >
            {bodySearching ? t('bodySearching') : t('bodySearch')}
          </button>
          <span className={css.meta}>{visibleChapters.length} / {chapters.length}</span>
        </div>
        <div className={css.chapterJump}>
          <span className={css.meta}>{t('jumpChapter')}</span>
          <input
            className={css.input}
            ref={jumpInputRef}
            value={jumpPosition}
            placeholder={t('jumpChapterPlaceholder')}
            aria-label={t('jumpChapterPlaceholder')}
            type="text"
            inputMode="numeric"
            onChange={(event) => { onJumpPositionChange(event.target.value) }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') onJumpChapter()
            }}
          />
          <button
            type="button"
            className={css.buttonSecondary}
            disabled={chapters.length === 0 || jumpPosition.trim() === ''}
            onClick={onJumpChapter}
          >
            {t('jump')}
          </button>
          <span className={css.meta}>
            {currentPosition.index >= 0
              ? `${String(currentPosition.index + 1)} / ${String(currentPosition.total)}`
              : `${String(chapters.length)}`}
          </span>
        </div>
        {jumpNote !== null && (
          <p className={css.muted}>{jumpNote}</p>
        )}
        {bodyResults !== null && (
          <div className={css.bodyResults}>
            <div className={css.bodyResultsHead}>
              <p className={css.muted}>
                {String(bodyResults.total)} {t('bodySearchHitUnit')}
              </p>
              <div className={css.bodyResultsActions}>
                <button
                  type="button"
                  className={css.buttonSecondary}
                  onClick={onExportBodyResults}
                >
                  {t('bodySearchExport')}
                </button>
                <button
                  type="button"
                  className={css.buttonSecondary}
                  onClick={onExportBodyResultsMarkdown}
                >
                  {t('bodySearchExportMarkdown')}
                </button>
                <button
                  type="button"
                  className={css.buttonSecondary}
                  disabled={bodyExportAllBusy}
                  onClick={onExportAllBodyResultsMarkdown}
                >
                  {bodyExportAllBusy ? t('bodySearchExportAllBusy') : t('bodySearchExportAllMarkdown')}
                </button>
              </div>
            </div>
            {bodyGroups.length === 0
              ? <p className={css.muted}>{t('bodySearchNoHits')}</p>
              : (
                <ul className={css.bodyResultList}>
                  {bodyGroups.map(group => (
                    <li key={group.chapterId}>
                      <details className={css.bodyGroup}>
                        <summary className={css.bodyGroupSummary}>
                          <span className={css.bodyResultTitle}>{group.chapterTitle}</span>
                          <span className={css.bodyGroupCount}>
                            {String(group.hits.length)} {t('bodySearchHitUnit')}
                          </span>
                          <button
                            type="button"
                            className={css.bodyGroupOpen}
                            onClick={(event) => {
                              event.preventDefault()
                              event.stopPropagation()
                              const first = group.hits[0]
                              if (first !== undefined) onOpenSearchHit(first)
                            }}
                          >
                            {t('bodySearchOpenFirst')}
                          </button>
                        </summary>
                        <div className={css.bodyGroupHits}>
                          {group.hits.map(hit => (
                            <button
                              key={`${hit.chapterId}-${String(hit.offset)}`}
                              type="button"
                              className={css.bodyResult}
                              onClick={() => { onOpenSearchHit(hit) }}
                            >
                              <span className={css.bodyResultSnippet}>{hit.snippet}</span>
                            </button>
                          ))}
                        </div>
                      </details>
                    </li>
                  ))}
                </ul>
              )}
            {bodyResults.truncated && (
              <button
                type="button"
                className={css.buttonSecondary}
                disabled={bodyMoreBusy}
                onClick={onLoadMoreBody}
              >
                {bodyMoreBusy ? t('bodySearchLoadingMore') : t('bodySearchMore')}
              </button>
            )}
          </div>
        )}
      </div>
      {visibleChapters.length === 0
        ? <p className={css.muted}>{t('chapterNoMatches')}</p>
        : (
          <div
            ref={chapterViewportRef}
            className={css.chapterViewport}
            tabIndex={0}
            role="listbox"
            aria-label={`${t('chapters')} ${String(visibleChapters.length)}`}
            aria-activedescendant={selectedChapterId !== null
            && renderedChapters.some(({ item }) => item.id === selectedChapterId)
              ? `chapter-option-${selectedChapterId}`
              : undefined}
            onCompositionStart={onCompositionStart}
            onCompositionEnd={onCompositionEnd}
            onKeyDown={onViewportKeyDown}
            onScroll={(event) => { onViewportScroll(event.currentTarget.scrollTop) }}
          >
            <div ref={chapterCanvasRef} className={css.chapterCanvas} style={{ height: chapterLayout.totalHeight }}>
              {renderedChapters.map(({ item, index }) => {
                const volume = item.volume
                const previousVolume = visibleChapters[index - 1]?.volume
                const withLabel = volume !== undefined && volume !== '' && volume !== previousVolume
                const rowHeight = chapterLayout.heights[index] ?? 0
                return (
                  <div
                    key={item.id}
                    className={css.chapterSlot}
                    style={{
                      top: chapterLayout.offsets[index] ?? 0,
                      height: rowHeight,
                    }}
                  >
                    {withLabel && (
                      <div className={css.volumeLabel}>{volume}</div>
                    )}
                    <button
                      type="button"
                      id={`chapter-option-${item.id}`}
                      role="option"
                      aria-selected={item.id === selectedChapterId}
                      aria-setsize={visibleChapters.length}
                      aria-posinset={index + 1}
                      tabIndex={-1}
                      className={item.id === selectedChapterId ? css.listItemActive : css.listItem}
                      style={{ height: Math.max(0, rowHeight - (withLabel ? CHAPTER_VOLUME_HEIGHT : 0)) }}
                      onClick={() => { onSelectChapter(item) }}
                    >
                      <span>{item.title}</span>
                      <span className={css.meta}>{item.wordCount} {t('wordCount')} · r{item.revision}</span>
                    </button>
                  </div>
                )
              })}
            </div>
          </div>
        )}
    </>
  )
}
