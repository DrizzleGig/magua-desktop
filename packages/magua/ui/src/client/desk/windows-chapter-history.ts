import { countWords } from '@magua/novel-core'
import { editChapterView, type ChapterView } from './windows-chapter-view.ts'

// Include one neighbour on either side. An edit can join or split a surrogate pair.
// The immutable source and the edit are the same ones used for undo.
function afterEdit(text: string, at: number, removed: string, inserted: string, words?: number) {
  if (words === undefined) return
  const left = text.charAt(at - 1)
  const right = text.charAt(at + removed.length)
  return words - countWords(left + removed + right) + countWords(left + inserted + right)
}

interface Edit {
  at: number
  removed: string
  inserted: string
  typedAt?: number
}

// A substring can keep the entire old manuscript alive in V8. Materialize only
// changed code units, preserving unpaired surrogates and original CRLFs.
function own(part: string): string {
  return part.length < 12 ? part : JSON.parse(JSON.stringify(part)) as string
}

const cost = (edit: Edit) => edit.removed.length + edit.inserted.length

/** Owned by one mounted Windows chapter. A different source invalidates both
 * stacks, even if the replacement happens to contain the same nearby words. */
export class WindowsChapterHistory {
  private words: number | undefined

  wordCount(text: string) {
    return text === this.current ? this.words : undefined
  }

  private current: string | undefined
  private readonly past: Edit[] = []
  private readonly future: Edit[] = []
  private units = 0

  clear() {
    this.words = undefined
    this.current = undefined
    this.past.length = 0
    this.future.length = 0
    this.units = 0
  }

  observe(text: string) {
    if (this.current !== undefined && this.current !== text) this.clear()
  }

  /** Treat each completed composition or replacement as a single edit.
   * typedAt is supplied only for ordinary contiguous keyboard inserts. */
  edit(text: string, view: ChapterView, shown: string, value: string, caret: number, typedAt?: number, words?: number) {
    this.observe(text)
    if (shown === value) return text
    const next = editChapterView(text, view, shown, value)
    const limit = Math.min(shown.length, value.length)
    // Do not slide a repeated character past the actual caret.
    // The post-edit caret sits AFTER the inserted text. At least the net
    // increase must be behind it, even if the next character is identical.
    const growth = Math.max(0, value.length - shown.length)
    const end = Number.isSafeInteger(caret) && caret >= growth ? Math.min(caret - growth, limit) : limit
    let left = 0, right = 0
    while (left < end && shown[left] === value[left]) left++
    while (right < limit - left && shown[shown.length - 1 - right] === value[value.length - 1 - right]) right++
    const change: Edit = {
      at: view.start + left,
      removed: own(shown.slice(left, shown.length - right)),
      inserted: own(value.slice(left, value.length - right)),
    }
    this.words = afterEdit(text, change.at, change.removed, change.inserted, words)
    if (typedAt !== undefined && !change.removed && change.inserted.length <= 2) change.typedAt = typedAt

    for (const edit of this.future) this.units -= cost(edit)
    this.future.length = 0
    const prev = this.past.at(-1)
    if (prev?.typedAt !== undefined && change.typedAt !== undefined &&
        change.typedAt >= prev.typedAt && change.typedAt - prev.typedAt < 750 &&
        prev.at + prev.inserted.length === change.at && prev.inserted.length < 128) {
      prev.inserted += change.inserted
      prev.typedAt = change.typedAt
    } else {
      this.past.push(change)
    }
    this.units += cost(change)
    // A large paste must still be undoable. Keep that edit alone if necessary.
    while (this.past.length > 1 && (this.past.length > 100 || this.units > 524288)) {
      const first = this.past.shift()
      if (first) this.units -= cost(first)
    }
    this.current = next
    return next
  }

  step(text: string, redo: boolean) {
    this.observe(text)
    const source = redo ? this.future : this.past
    const dest = redo ? this.past : this.future
    const edit = source.at(-1)
    if (!edit) return
    const before = redo ? edit.removed : edit.inserted
    const after = redo ? edit.inserted : edit.removed
    if (text.slice(edit.at, edit.at + before.length) !== before) {
      this.clear()
      return
    }
    const next = text.slice(0, edit.at) + after + text.slice(edit.at + before.length)
    this.words = afterEdit(text, edit.at, before, after, this.words)
    source.pop()
    dest.push(edit)
    this.current = next
    return { text: next, caret: edit.at + after.length }
  }
}
