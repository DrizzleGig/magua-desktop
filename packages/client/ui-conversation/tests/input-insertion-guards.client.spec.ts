// @vitest-environment jsdom
/** Exercise the real editor, including an empty first undo and IME ownership. */
import { Context } from '@deepseek-ai/cordis'
import { UNDO_COMMAND } from 'lexical'
import { expect, it, vi } from 'vitest'
import type { DraftAttachmentId } from '../src/client/contract/input.ts'
import { SessionInputShell } from '../src/client/input/facade.ts'
import { registerComposerKeymap } from '../src/client/input/editor/keymap.ts'

function makeInput() {
  const sink = vi.fn()
  const input = new SessionInputShell({ actx: new Context(), defaultSink: sink, commandAttachments: {
    serialize: async () => [], release: () => {}, unsupportedNotice: () => '',
  } })
  return { input, sink }
}

it.each([false, true])('undoes just the prompt with prior content = %s', async occupied => {
  const { input, sink } = makeInput()
  try {
    if (occupied) {
      input.setDraft('handwritten @ref')
      input.insertReference({ source: 'file', ref: 'note.txt', label: 'note.txt', clipboardText: '@[note.txt](note.txt)' },
        { start: 12, end: 16, draftRev: input.snapshot.draftRev })
      input.actions.addAttachments(['attachment-1' as DraftAttachmentId])
    }
    const { draft, attachmentIds, occurrences } = input.snapshot
    expect(occurrences).toHaveLength(occupied ? 1 : 0)
    expect(attachmentIds).toEqual(occupied ? ['attachment-1'] : [])
    expect(input.actions.insertText('prompt', input.actions.captureInsertion())).toBe(true)
    expect(input.snapshot).toMatchObject({ draft: draft + 'prompt', attachmentIds, occurrences })
    input.editor.dispatchCommand(UNDO_COMMAND, undefined)
    await vi.waitFor(() => { expect(input.snapshot).toMatchObject({ draft, attachmentIds, occurrences }) })
    expect(sink).not.toHaveBeenCalled()
  } finally { input.dispose() }
})

it('refuses insertion during composition without replacing the draft', () => {
  const { input, sink } = makeInput()
  input.setDraft('composing')
  const root = document.createElement('div')
  root.contentEditable = 'true'
  document.body.appendChild(root)
  input.editor.setRootElement(root)
  const stop = registerComposerKeymap(input.editor, {
    arbitrate: () => 'pass', canSubmit: () => false, dismissPopup: vi.fn(), intakeFiles: vi.fn(),
    pasteText: vi.fn(), recallHistory: () => false, space: () => false, submit: sink,
  })
  try {
    root.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(root.hasAttribute('data-composer-composing')).toBe(true)
    expect(input.actions.insertText('late', input.actions.captureInsertion())).toBe(false)
    expect(input.snapshot.draft).toBe('composing')
    expect(sink).not.toHaveBeenCalled()
  } finally {
    stop()
    input.editor.setRootElement(null)
    root.remove()
    input.dispose()
  }
})
