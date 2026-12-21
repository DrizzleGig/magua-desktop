/** Chat cards for the novel read tools: author-facing summaries instead of raw tool JSON. */
import type { ToolCallViewProps } from '@deepseek-ai/dsh-client-ui-tool/client'
import type { PropsLocale } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { RevisionSource } from '@magua/novel-core/types'
import type { zh } from './locales.ts'
import { chapterPreview, summarizeNovelTool, type NovelToolTextBlock } from './novel-tool-cards.ts'
import css from './NovelToolRow.module.css'

const MAX_ROWS = 5

const SOURCE_KEY = {
  author: 'tool.source.author',
  agent: 'tool.source.agent',
  import: 'tool.source.import',
  undo: 'tool.source.undo',
  redo: 'tool.source.redo',
} as const satisfies Record<RevisionSource, keyof typeof zh>

/** Narrow props of the presentation component, so tests can render it without slot machinery. */
export interface NovelToolCardProps {
  readonly toolName: string
  readonly phase: 'preparing' | 'start' | 'result'
  readonly content?: readonly NovelToolTextBlock[] | undefined
  readonly isError?: boolean | undefined
  readonly t: (key: keyof typeof zh) => string
}

/** Full props of the novel tool card. */
export type NovelToolRowProps = ToolCallViewProps & PropsLocale<'magua.home'>

function titleOf(toolName: string, t: NovelToolCardProps['t']): string {
  switch (toolName) {
    case 'novel_book_list': return t('tool.bookList')
    case 'novel_chapter_list': return t('tool.chapterList')
    case 'novel_chapter_read': return t('tool.chapterRead')
    case 'novel_revision_list': return t('tool.revisionList')
    case 'novel_import_legacy': return t('tool.importLegacy')
    default: return t('tool.unavailable')
  }
}

/**
 * Render one novel tool result as a compact creation-action card.
 * @param props - tool name, phase data, translation, and error state.
 * @returns the card.
 */
export function NovelToolCard({ toolName, phase, content, isError, t }: NovelToolCardProps) {
  const title = titleOf(toolName, t)
  if (phase !== 'result') {
    return (
      <div className={css.card} data-tool={toolName} data-state="pending">
        <span className={css.title}>{title}</span>
        <span className={css.meta}>{t('loading')}</span>
      </div>
    )
  }
  const data = isError === true || content === undefined ? null : summarizeNovelTool(toolName, content)
  if (data === null) {
    return (
      <div className={css.card} data-tool={toolName} data-state="empty">
        <span className={css.title}>{title}</span>
        <span className={css.meta}>{t('tool.unavailable')}</span>
      </div>
    )
  }
  return (
    <div className={css.card} data-tool={toolName} data-state="ready">
      <div className={css.header}>
        <span className={css.title}>{title}</span>
        {data.kind === 'books' && <span className={css.meta}>{data.books.length} {t('tool.books')}</span>}
        {data.kind === 'chapters' && <span className={css.meta}>{data.chapters.length} {t('tool.chapters')}</span>}
        {data.kind === 'revisions' && <span className={css.meta}>{data.revisions.length} {t('tool.revisions')}</span>}
        {data.kind === 'chapter' && <span className={css.meta}>r{data.chapter.revision}</span>}
      </div>
      {data.kind === 'books' && (data.books.length === 0
        ? <p className={css.empty}>{t('tool.bookListEmpty')}</p>
        : <ul className={css.list}>
          {data.books.slice(0, MAX_ROWS).map(book => (
            <li key={book.id} className={css.item}>
              <span className={css.itemTitle}>{book.title}</span>
              <span className={css.itemMeta}>
                {book.chapterCount} {t('tool.chapters')} · {book.wordCount.toLocaleString()} {t('tool.words')}
              </span>
            </li>
          ))}
        </ul>)}
      {data.kind === 'chapters' && (data.chapters.length === 0
        ? <p className={css.empty}>{t('tool.chapterListEmpty')}</p>
        : <ul className={css.list}>
          {data.chapters.slice(0, MAX_ROWS).map(chapter => (
            <li key={chapter.id} className={css.item}>
              <span className={css.itemTitle}>{chapter.title}</span>
              <span className={css.itemMeta}>
                r{chapter.revision} · {chapter.wordCount.toLocaleString()} {t('tool.words')}
              </span>
            </li>
          ))}
        </ul>)}
      {data.kind === 'chapter' && (
        <>
          <div className={css.item}>
            <span className={css.itemTitle}>{data.chapter.title}</span>
            <span className={css.itemMeta}>{data.chapter.wordCount.toLocaleString()} {t('tool.words')}</span>
          </div>
          <p className={css.preview}>{chapterPreview(data.chapter.content)}</p>
        </>
      )}
      {data.kind === 'revisions' && (data.revisions.length === 0
        ? <p className={css.empty}>{t('tool.revisionListEmpty')}</p>
        : <ul className={css.list}>
          {data.revisions.slice(0, MAX_ROWS).map(revision => (
            <li key={`${revision.revision}-${revision.contentHash}`} className={css.item}>
              <span className={css.itemTitle}>r{revision.revision} · {t(SOURCE_KEY[revision.source])}</span>
              <span className={css.itemMeta}>{new Date(revision.at).toLocaleString()}</span>
            </li>
          ))}
        </ul>)}
      {data.kind === 'import' && (
        <p className={css.meta}>
          {data.result.books} {t('tool.books')} · {data.result.chapters} {t('tool.chapters')}
          {data.result.skipped > 0 ? ` · ${data.result.skipped} ${t('tool.skipped')}` : ''}
        </p>
      )}
      {data.kind === 'books' && data.books.length > MAX_ROWS && <p className={css.empty}>{t('tool.more')}</p>}
      {data.kind === 'chapters' && data.chapters.length > MAX_ROWS && <p className={css.empty}>{t('tool.more')}</p>}
      {data.kind === 'revisions' && data.revisions.length > MAX_ROWS && <p className={css.empty}>{t('tool.more')}</p>}
    </div>
  )
}

/**
 * Adapt a settled tool call to the novel card.
 * @param props - tool call phase, blocks, locale, and tool name.
 * @returns the card.
 */
export function NovelToolRow(props: NovelToolRowProps) {
  const content = props.phase === 'result'
    ? props.block.content.map((block): NovelToolTextBlock => (block.type === 'text'
      ? { type: block.type, text: block.text }
      : { type: block.type }))
    : undefined
  return (
    <NovelToolCard
      toolName={props.toolName}
      phase={props.phase}
      content={content}
      isError={props.phase === 'result' ? props.block.isError : false}
      t={props.t}
    />
  )
}
