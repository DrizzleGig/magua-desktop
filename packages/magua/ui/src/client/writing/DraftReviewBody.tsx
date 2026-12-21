/** A source revision must never pick an unrelated local snapshot with the same number. */
import type { ComponentProps } from 'react'
import { DraftComparison } from './DraftComparison.tsx'
import css from '../HomePage.module.css'

/**
 * Render the same revision scope in chat and in the editor.
 * @param props - persisted review and layout.
 * @returns the prose comparison and the read-only reason for an unmapped backup.
 */
export function DraftReviewBody(props: ComponentProps<typeof DraftComparison>) {
  if (props.draft.revisionScope !== 'source') return <DraftComparison {...props} />
  return <>
    <p className={css.warning}>{props.t('draftFromBackup')}</p>
    <DraftComparison {...props} originals={undefined} />
  </>
}
