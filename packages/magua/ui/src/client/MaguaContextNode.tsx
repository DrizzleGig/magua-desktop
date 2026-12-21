/** Chat shell: hide model context-injection rows from the author's transcript. */
import type { ChatNodeViewProps } from '@deepseek-ai/dsh-client-ui-chat/client'

/**
 * Render nothing for one context-injection node.
 * Context injections carry model-side runtime/skill/time facts; the novel
 * transcript keeps them out of the author's reading surface.
 * @param _props - chat node props; the row renders no content.
 * @returns null.
 */
export function MaguaContextNode(_props: ChatNodeViewProps<'context'>): null {
  return null
}
