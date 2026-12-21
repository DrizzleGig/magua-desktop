/** Fan-fiction workspace composition with the shared editor and fan-fiction cards. */
import type { ReactNode } from 'react'
import { WritingWorkspace } from '../../writing/WritingWorkspace.tsx'

/** Props for the fan-fiction workspace. */
export interface FanficWorkspaceProps {
  readonly left: ReactNode
  readonly children: ReactNode
}

/**
 * Compose the fan-fiction workspace around the shared editor.
 * @param props - left-pane content and the editor/assistant column.
 * @returns the fan-fiction workbench.
 */
export function FanficWorkspace(props: FanficWorkspaceProps) {
  return <WritingWorkspace mode="fanfic" left={props.left}>{props.children}</WritingWorkspace>
}
