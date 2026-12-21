/** Chat shell: show the book and chapter a conversation is working on. */
import { useEffect, useState } from 'react'
import type { PropsLocale, PropsRuntime, InjectFace } from '@deepseek-ai/dsh-client-ui-slots/client'
import type { ChatContext } from './MaguaChat.tsx'
import css from './MaguaSessionBadge.module.css'

/** Context reads and navigation the badge needs. */
export interface MaguaSessionBadgeFace {
  /** @returns the book and chapter currently selected in the workbench. */
  loadContext(): Promise<ChatContext | null>
  /** Open the workbench at the selected book. */
  openWorkbench(): void
}

/** Full props of the session header badge. */
export type MaguaSessionBadgeProps =
  PropsRuntime<'conversation.session.header.utilities'>
  & PropsLocale<'magua.home'>
  & InjectFace<MaguaSessionBadgeFace>

/** Presentational badge, separated so tests can render it without slot machinery. */
export interface SessionBadgeProps {
  readonly book: string
  readonly chapter?: string | undefined
  readonly onOpen: () => void
}

/**
 * Render one book/chapter pill.
 * @param props - book title, optional chapter title, and click action.
 * @returns the pill.
 */
export function SessionBadge({ book, chapter, onOpen }: SessionBadgeProps) {
  return (
    <button type="button" className={css.badge} title={book} onClick={onOpen}>
      <span className={css.book}>{book}</span>
      {chapter !== undefined && <span className={css.chapter}>· {chapter}</span>}
    </button>
  )
}

/**
 * Load the workbench context and render it in the session header.
 * @param props - runtime, locale, and context actions.
 * @returns the badge, or null when no book is selected.
 */
export function MaguaSessionBadge(props: MaguaSessionBadgeProps) {
  const [context, setContext] = useState<ChatContext | null>(null)
  useEffect(() => {
    let live = true
    void props.loadContext().then(
      (value) => { if (live) setContext(value) },
      () => { if (live) setContext(null) },
    )
    return () => { live = false }
  }, [props.loadContext])
  if (context === null) return null
  return <SessionBadge book={context.book} chapter={context.chapter} onOpen={props.openWorkbench} />
}
