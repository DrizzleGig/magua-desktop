/** Long-form novel workspace composition. */
import type { ReactNode } from 'react'
import { WritingWorkspace } from '../../writing/WritingWorkspace.tsx'

/** Props for the long-form workspace. */
export interface NovelWorkspaceProps {
  readonly left: ReactNode
  readonly children: ReactNode
}

/**
 * Compose the long-form workspace around the shared editor.
 * @param props - left-pane content and the editor/assistant column.
 * @returns the long-form workbench.
 */
export function NovelWorkspace(props: NovelWorkspaceProps) {
  return <WritingWorkspace mode="novel" left={props.left}>{props.children}</WritingWorkspace>
}
