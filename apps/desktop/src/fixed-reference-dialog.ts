/** Native dialog flow for listing, previewing, and revoking fixed cross-workspace references. */
import type { MessageBoxOptions, MessageBoxReturnValue } from 'electron'
import { formatDesktopMessage, type DesktopMessages } from './locale.ts'
import type { CrossModeReferencePreview, ListedCrossModeReference } from './workspace-cross-mode-reference.ts'

/** Collaborators used by the fixed-reference dialog flow. */
export interface FixedReferenceDialogDeps {
  /** Current desktop locale messages. */
  readonly messages: DesktopMessages
  /** List fixed references of the active workspace. */
  list(): Promise<ListedCrossModeReference[]>
  /** Read a bounded text preview of one fixed reference snapshot. */
  read(referenceId: string): Promise<CrossModeReferencePreview>
  /** Revoke one fixed reference record (the snapshot is kept). */
  revoke(referenceId: string): Promise<boolean>
  /** Show one message box with the current dialog window as owner. */
  show(options: MessageBoxOptions): Promise<Pick<MessageBoxReturnValue, 'response'>>
}

/**
 * Show the fixed references of the active workspace and let the author preview
 * or revoke one record after picking it explicitly. Revoking keeps the copied
 * snapshot; previewing reads only the verified snapshot of a fixed reference.
 * @param deps - locale messages, reference operations, and message-box presenter.
 * @returns resolves when the flow finished or was cancelled.
 */
export async function showFixedReferencesDialog(deps: FixedReferenceDialogDeps): Promise<void> {
  const { messages } = deps
  const references = await deps.list()
  if (references.length === 0) {
    await deps.show({
      type: 'info',
      title: messages.fixedReferences,
      message: messages.fixedReferencesEmpty,
      buttons: [messages.updateAcknowledge],
    })
    return
  }
  const describe = (entry: ListedCrossModeReference, index: number): string =>
    `${String(index + 1)}. ${entry.reference?.sourceFile ?? entry.referenceId} · ${entry.status} · ${entry.referenceId}`
  const listed = references.slice(0, 12).map(describe).join('\n')
    + (references.length > 12 ? '\n…' : '')
  const choice = await deps.show({
    type: 'info',
    title: messages.fixedReferences,
    message: `${messages.fixedReferences} · ${String(references.length)}`,
    detail: `${listed}\n\n${messages.fixedReferencesPick}`,
    buttons: [messages.fixedReferencesView, messages.fixedReferencesRevoke, messages.cancel],
    defaultId: 2,
    cancelId: 2,
    noLink: true,
  })
  if (choice.response !== 0 && choice.response !== 1) return
  let selected: ListedCrossModeReference | undefined
  for (let page = 0; ; page += 1) {
    const candidates = references.slice(page * 6, page * 6 + 6)
    const hasMore = (page + 1) * 6 < references.length
    const cancelIndex = candidates.length + (hasMore ? 1 : 0)
    const picked = await deps.show({
      type: 'question',
      title: messages.fixedReferences,
      message: messages.fixedReferencesPick,
      detail: candidates.map((entry, index) => describe(entry, page * 6 + index)).join('\n'),
      buttons: [
        ...candidates.map(entry => entry.reference?.sourceFile ?? entry.referenceId),
        ...(hasMore ? [messages.fixedReferencesMore] : []),
        messages.cancel,
      ],
      defaultId: cancelIndex,
      cancelId: cancelIndex,
      noLink: true,
    })
    if (hasMore && picked.response === candidates.length) continue
    selected = candidates[picked.response]
    break
  }
  if (selected === undefined) return
  if (choice.response === 0) {
    const preview = await deps.read(selected.referenceId)
    const detail = preview.text === null
      ? undefined
      : preview.truncated ? `${preview.text}\n\n${messages.fixedReferencePreviewTruncated}` : preview.text
    await deps.show({
      type: preview.status === 'active' ? 'info' : 'error',
      title: messages.fixedReferences,
      message: `${preview.reference?.sourceFile ?? selected.referenceId} · ${preview.status}`,
      ...(detail === undefined ? {} : { detail }),
      buttons: [messages.updateAcknowledge],
      noLink: true,
    })
    return
  }
  const revoked = await deps.revoke(selected.referenceId)
  await deps.show(revoked
    ? {
      type: 'info',
      title: messages.fixedReferences,
      message: formatDesktopMessage(messages.fixedReferenceRevoked, { reference: selected.referenceId }),
      buttons: [messages.updateAcknowledge],
    }
    : {
      type: 'error',
      title: messages.fixedReferences,
      message: formatDesktopMessage(messages.fixedReferenceRevokeFailed, { error: selected.referenceId }),
      buttons: [messages.updateAcknowledge],
    })
}
