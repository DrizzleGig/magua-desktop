/** The renderer never sends a book, chapter, caret or text across this channel. */
export const WINDOWS_WRITING_POSITION = 'magua:windows-writing-position'

/** Schedule a local storage flush after the existing editor has recorded a save.
 * Selection-only changes are coalesced. No keyboard input or selection text is read. */
export function watchWritingPosition(view: Window, notify: () => Promise<unknown>): () => void {
  let last: string | undefined
  let composing = false
  let timer: number | undefined
  let stopped = false
  let request = 0
  const cancel = () => {
    if (timer !== undefined) view.clearTimeout(timer)
    timer = undefined
  }
  const checkpoint = () => {
    cancel()
    if (stopped || composing) return
    try {
      const storage = view.localStorage
      const book = storage.getItem('magua.selectedBook')
      const chapter = book && storage.getItem('magua.author.chapter.' + book)
      if (!book || !chapter) return
      const cursor = storage.getItem('magua.author.position.' + chapter)
      const key = JSON.stringify([book, chapter, cursor])
      if (key === last) return
      last = key
      const id = ++request
      const retryLater = () => {
        if (request === id) last = undefined
      }
      void notify().then(ok => {
        if (ok === true || stopped || request !== id) return
        retryLater()
        if (ok === 'busy' && timer === undefined) afterMove()
      }, retryLater)
    } catch {
      // Disabled storage or a closing frame must not interrupt the editor.
      last = undefined
    }
  }
  const afterMove = () => {
    cancel()
    if (!composing && !stopped) timer = view.setTimeout(checkpoint, 350)
  }
  const start = () => {
    composing = true
    cancel()
  }
  const end = () => {
    composing = false
    afterMove()
  }
  const saved = () => {
    // The editor's revision changed even if a replacement kept the same caret.
    last = undefined
    checkpoint()
  }
  const listeners: Array<[string, () => void]> = [
    ['magua:chapter-saved', saved], ['pointerup', afterMove], ['keyup', afterMove],
    ['compositionstart', start], ['compositionend', end], ['blur', checkpoint],
  ]
  for (const [name, handler] of listeners) view.addEventListener(name, handler, true)
  return () => {
    stopped = true
    cancel()
    for (const [name, handler] of listeners) view.removeEventListener(name, handler, true)
  }
}

type WritingSession = { flushStorageData(): void }

/** Call only after checking the current main frame. Scope and throttle by session.
 * A true return means Chromium accepted the request. It is not a disk receipt. */
export function createWritingCheckpoint(now: () => number = () => performance.now()) {
  const recent = new WeakMap<WritingSession, number>()
  return (mode: string | undefined, session: WritingSession): boolean | 'busy' => {
    if (mode !== 'novel') return false
    const time = now()
    const previous = recent.get(session)
    if (previous !== undefined && time - previous < 200) return 'busy'
    try {
      session.flushStorageData()
      recent.set(session, time)
      return true
    } catch {
      return false
    }
  }
}
