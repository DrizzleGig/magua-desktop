/** Shared three-column writing workbench shell. */
import type { ReactNode } from 'react'
import css from '../HomePage.module.css'

/** Props for the shared writing workbench. */
export interface WritingWorkspaceProps {
  readonly mode: 'novel' | 'fanfic'
  readonly left: ReactNode
  readonly children: ReactNode
}

/**
 * Render the workbench frame around the mode's left pane and shared editor.
 * @param props - mode, left-pane content, and the editor/assistant column.
 * @returns the workbench frame.
 */
export function WritingWorkspace(props: WritingWorkspaceProps) {
  const { mode, left, children } = props
  return (
    <div className={css.workbench}>
      <aside className={css.leftPane} data-mode={mode}>{left}</aside>
      {children}
    </div>
  )
}
