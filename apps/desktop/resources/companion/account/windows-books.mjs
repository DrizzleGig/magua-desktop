// Desktop-only scheduling. No extra fields go to the account service.
import {digest, fingerprints, project} from './projection.mjs'

/** A clean library needs only the existing authenticated revision check. */
export async function checkNovelRevision(revision, token, post) {
  if (!Number.isSafeInteger(revision) || revision < 1) throw Error('invalid-revision')
  const reply = await post({action:'sync', token, mode:'novel', base:revision})
  if (!Number.isSafeInteger(reply?.rev) || reply.rev < revision ||
      (reply.rev !== revision && typeof reply.data !== 'string')) throw Error('invalid-response')
  return {checkedRevision:reply.rev}
}

/**
 * For automatic reads, ignore local navigation only after matching every
 * non-navigation field. A manual sync always uses the current local position.
 * The original receipt and the upload journal must survive a read unchanged.
 */
export async function onlyNavigation(db) {
  const previous = db.online?.hashes
  if (!previous || !db.online.rev || !db.records.length) return
  const shelf = project(db)
  const ignored = new Set(['resume'])
  let moved = previous.resume !== (shelf.resume ? await digest(shelf.resume) : undefined)
  for (const book of shelf.books) {
    const current = book.id + ':current'
    // The aggregate includes the title. Older clients may not have saved
    // separate field hashes, in which case the normal merge must run.
    if (!previous[book.id + ':title'] || !previous[current]) return
    ignored.add(current)
    ignored.add(book.id)
    if (!moved && previous[current] !== await digest(book.current)) moved = true
  }
  if (!moved) return
  const local = await fingerprints(shelf,db.reuse)
  for (const key of new Set([...Object.keys(previous), ...Object.keys(local)])) {
    if (!ignored.has(key) && previous[key] !== local[key]) return
  }
  // A position-only change can stay local until the next explicit sync.
  return local
}
