import type { Chapter } from '@magua/novel-core/types'

type Receipt = { chapter: Omit<Chapter, 'content'>; size: number; blocks: string[]; receipt: 'utf16le-v1' }

// A subsequent edit can reuse digests already verified on the last receipt.
// Keep them private and scoped to that exact Chapter object and immutable string.
const verified = new WeakMap<Chapter, { text: string; blocks: string[] }>()

/** Reuse the exact submitted string only after checking the committed reply.
 * Old hosts return full prose. Rejection follows the existing settle/read path.
 */
export async function checkedChapter(
  response: Chapter | Receipt | Promise<Chapter | Receipt>,
  bookId: string, id: string, baseRevision: number, text: string, prepare = false,
): Promise<Chapter> {
  // Start only after dispatch. Keep one buffer in flight while the host
  // writes. A rejected RPC must not leave an unobserved digest rejection.
  const local = prepare ? fingerprints(text).catch(() => null) : undefined
  const reply = await response
  const failure = () => new Error('无法核对保存回执，请核实磁盘版本。')
  const saved = 'content' in reply ? reply : reply.chapter
  if (saved.bookId !== bookId || saved.id !== id || saved.revision !== baseRevision + 1) throw failure()
  if ('content' in reply) {
    if (reply.content !== text) throw failure()
    return text.length >= 1_000_000 ? { ...reply, content: text } : reply
  }
  if (reply.receipt !== 'utf16le-v1' || reply.size !== text.length || !Array.isArray(reply.blocks) ||
      reply.blocks.length !== Math.ceil(text.length / step) || !text.length) throw failure()
  const blocks = await (local ?? fingerprints(text))
  if (!blocks || blocks.some((digest, i) => digest !== reply.blocks[i])) throw failure()
  const chapter = { ...saved, content: text }
  verified.set(chapter, { text, blocks })
  return chapter
}

type DecisionReply = {
  draft: Omit<import('@magua/novel-core/types').Draft, 'content'>
  chapter?: Omit<Chapter, 'content'>
  size: number
  blocks: string[]
  receipt: 'utf16le-v1'
}

/** Only the already displayed complete candidate can be used to rebuild a decision reply. */
export async function confirmProposal(bookId: string, draftId: string, id: string, baseRevision: number,
  text: string, decision: 'apply' | 'discard',
  submit: (proof: { size: number; blocks: string[] }) => Promise<DecisionReply>) {
  const blocks = await fingerprints(text)
  const reply = await submit({ size: text.length, blocks: [...blocks] })
  const { draft, chapter } = reply
  if (reply.receipt !== 'utf16le-v1' || reply.size !== text.length || reply.blocks.length !== blocks.length ||
      blocks.some((hash, index) => hash !== reply.blocks[index]) || draft.id !== draftId ||
      draft.chapterId !== id || draft.bookId !== bookId || draft.baseRevision !== baseRevision) throw Error('Draft changed')
  if (decision === 'discard') {
    if (draft.status !== 'discarded' || chapter) throw Error('Discard not confirmed')
    return { draft: { ...draft, content: text } }
  }
  if (!chapter || chapter.bookId !== bookId || chapter.id !== id || chapter.revision !== baseRevision + 1 ||
      draft.status !== 'applied' || draft.appliedRevision !== chapter.revision) throw Error('Application not confirmed')
  const result = { ...chapter, content: text }
  verified.set(result, { text, blocks })
  return { draft: { ...draft, content: text }, chapter: result }
}

const step = 131072
async function fingerprints(text: string): Promise<string[]> {
  const blocks: string[] = []
  // One reusable buffer. TextEncoder would replace isolated surrogates.
  const bytes = new Uint8Array(Math.min(step, text.length) * 2)
  const view = new DataView(bytes.buffer)
  for (let at = 0; at < text.length; at += step) {
    const n = Math.min(step, text.length - at)
    for (let i = 0; i < n; i++) view.setUint16(i * 2, text.charCodeAt(at + i), true)
    const hash = await crypto.subtle.digest('SHA-256', bytes.subarray(0, n * 2))
    const hex = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('')
    blocks.push(hex)
  }
  return blocks
}

/** Encode one shifted edit or several separated in-place edits. The original
 * Chapter stays with the editor, never in an extra cross-library cache. */
export async function chapterDelta(base: Chapter, text: string) {
  const original = base.content
  if (Math.min(original.length, text.length) < 1_000_000 || !globalThis.crypto?.subtle) return
  const changes: { start: number; end: number; text: string }[] = []
  let budget = 65536
  let start = 0
  const min = Math.min(original.length, text.length)
  while (start < min && original.charCodeAt(start) === text.charCodeAt(start)) start++
  if (start === min && original.length === text.length) return
  let end = original.length
  let to = text.length
  while (end > start && to > start && original.charCodeAt(end - 1) === text.charCodeAt(to - 1)) { end--; to-- }
  if (to - start <= budget) {
    changes.push({ start, end, text: text.slice(start, to) })
  } else {
    // Seek a short common anchor after each change. This also covers two
    // edits far apart where the first insertion moves the second by a few units.
    let a = start
    let b = start
    while (a < end || b < to) {
      if (changes.length >= 64) return
      let x = end
      let y = to
      if (to - b > budget) {
        for (let offset = 32; offset <= 32768 && b + offset + 64 <= to; offset *= 2) {
          const anchor = text.slice(b + offset, b + offset + 64)
          // Prefer alignment from the verified suffix, then from the prefix.
          // The first match inside a repeated paragraph can be thousands of
          // units away from the intended position and exhaust the edit budget.
          const aligned = end - (to - b - offset)
          const near = [aligned, a + offset].find(at =>
            at >= a && at + 64 <= end && original.startsWith(anchor, at))
          if (near !== undefined) { x = near; y = b + offset; break }
          const lo = Math.max(a, a + offset - 4096)
          const pos = original.slice(lo, Math.min(end, a + offset + 4160)).indexOf(anchor)
          if (pos >= 0) { x = lo + pos; y = b + offset; break }
        }
      }
      budget -= y - b
      if (budget < 0) return
      changes.push({ start: a, end: x, text: text.slice(b, y) })
      a = x
      b = y
      while (a < end && b < to && original.charCodeAt(a) === text.charCodeAt(b)) { a++; b++ }
    }
  }
  const prior = verified.get(base)
  const blocks = prior?.text === original ? [...prior.blocks] : await fingerprints(original)
  return { baseRevision: base.revision, size: original.length, blocks, changes }
}

/** Check the selected proposal again before leaving the paged view. */
export async function matchesPreview(text: string, tag: string): Promise<boolean> {
  const bytes = new Uint8Array(text.length * 2)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < text.length; i++) view.setUint16(2 * i, text.charCodeAt(i), true)
  const hash = await crypto.subtle.digest('SHA-256', bytes)
  return Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, '0')).join('') === tag
}
