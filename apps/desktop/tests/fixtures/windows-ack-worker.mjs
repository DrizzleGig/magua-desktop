/** Child of windows-ack-recovery.test.mjs. Receives only synthetic account data over IPC. */
import assert from 'node:assert/strict'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { NovelLibrary } from '../../../../packages/magua/novel-core/src/store.ts'
import { syncBooks } from '../../../../packages/magua/ui/src/client/desk/book-sync.ts'
import { desktopSession, windowsTicket } from '../../resources/companion/account/session.mjs'

const safe = {
  isEncryptionAvailable: () => true,
  encryptString: text => windowsTicket('Protect', Buffer.from(text)),
  decryptString: blob => windowsTicket('Unprotect', blob).toString('utf8'),
}
const indexKey = 'magua.author.sync.v1'
const read = path => JSON.parse(readFileSync(path, 'utf8'))

async function run({ dir, url, password, phase, point, size }) {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/account\/v1$/)
  const ticket = join(dir, 'active.json')
  const state = join(dir, 'storage.json')
  const data = existsSync(state) ? read(state) : {}
  const getRev = () => JSON.parse(data[indexKey] ?? '{}').online?.rev ?? 0
  const trace = []
  const timings = {}
  async function measure(label, task) {
    const start = performance.now()
    const result = await task()
    timings[label] = Math.round(performance.now() - start)
    return result
  }
  const stop = where => {
    process.send({ stop: where, rev: getRev() })
    return new Promise(() => {})
  }
  const request = globalThis.fetch
  globalThis.fetch = async (target, options) => {
    assert.equal(target, url)
    const body = JSON.parse(options.body)
    if (body.action !== 'sync') return request(target, options)
    const step = { write: !!body.data, base: body.base }
    trace.push(step)
    if (phase === 'interrupt' && point === 'beforeSend' && step.write) return stop(point)
    const response = await request(target, options)
    step.status = response.status
    return response
  }
  if (phase === 'seed') {
    const guest = await desktopSession(dir, undefined, safe, url)
    assert.ok((await guest('login', { name: 'testwriter', password })).restart)
  }
  const uid = read(ticket).uid
  const owner = await measure('sessionMs', () => desktopSession(dir, uid, safe, url))
  assert.ok(owner)
  if (phase === 'locked') {
    const before = readFileSync(ticket)
    assert.equal(await desktopSession(dir, uid, { isEncryptionAvailable: () => false }, url), null)
    assert.ok(readFileSync(ticket).equals(before))
    return { lockedPreserved: true }
  }
  const lib = await measure('openMs', () => NovelLibrary.open(join(dir, uid, 'novel')))
  const books = {
    listBooks: () => lib.listBooks(), createBook: title => lib.createBook({ title }),
    listChapters: id => lib.listChapters(id), readChapter: (id, ch) => lib.settleChapter(id, ch),
    createChapter: (id, title, syncReceipt) => lib.createChapter(id, { title, syncReceipt }),
    renameChapter: (id, ch, title) => lib.renameChapter(id, ch, title),
    writeChapter: (id, ch, content, baseRevision) => lib.writeChapter(id, ch, { content, baseRevision, source: 'author' }),
  }
  const beforeIndex = new Error('interrupt before index persistence')
  const store = {
    getItem: key => data[key] ?? null,
    setItem(key, value) {
      if (phase === 'interrupt' && point === 'beforeIndex' && key === indexKey && JSON.parse(value).online?.rev === 2) {
        assert.equal(JSON.parse(read(state)[indexKey]).online.rev, 1)
        throw beforeIndex
      }
      data[key] = value
      writeFileSync(state, JSON.stringify(data), { flush: true })
    },
  }
  const sync = () => syncBooks({
    books, store, canApply: () => true,
    rename: (book, title) => lib.renameBook(book, title),
    exchange: body => owner('sync', body),
  }).catch(error => {
    if (error === beforeIndex) return stop(point)
    throw error
  })
  if (phase === 'seed') {
    const book = (await books.createBook('渡口')).id
    const first = await books.createChapter(book, '起航')
    const second = await books.createChapter(book, '靠岸')
    await books.writeChapter(book, first.id, '风'.repeat(size) + '旧码头', first.revision)
    await books.writeChapter(book, second.id, '灯'.repeat(size) + '远山', second.revision)
    store.setItem('magua.selectedBook', book)
    store.setItem('magua.author.chapter.' + book, second.id)
    assert.equal(await sync(), 'synced')
    assert.equal(getRev(), 1)
    return { trace, rev: getRev() }
  }
  const book = (await books.listBooks())[0].id
  const list = await measure('listMs', () => books.listChapters(book))
  assert.equal(list.length, 2)
  const chapter = await measure('readMs', () => books.readChapter(book, list[1].id))
  const append = suffix => measure('saveMs', () => books.writeChapter(book, chapter.id, chapter.content + suffix, chapter.revision))
  if (phase === 'interrupt') {
    await append('渡船')
    await sync()
    throw Error('expected forced interruption')
  }
  if (phase === 'offline') {
    assert.ok(chapter.content.endsWith('远山渡船'))
    assert.equal(getRev(), 1)
    await append('回信')
    await assert.rejects(sync(), /fetch failed|offline|网络|连接/)
    assert.equal(getRev(), 1)
    const hits = await measure('searchMs', () => lib.searchBook(book, '渡船回信'))
    assert.equal(hits.total, 1)
    assert.equal(hits.hits[0].offset, size + 2)
    const first = await measure('switchMs', () => books.readChapter(book, list[0].id))
    assert.ok(first.content.endsWith('旧码头'))
    return { timings, rev: getRev(), trace }
  }
  if (phase === 'revoked') {
    assert.ok(chapter.content.endsWith('渡船回信'))
    await assert.rejects(sync(), { code: 'ACCOUNT_REAUTH_REQUIRED' })
    assert.ok((await owner('state')).reauthRequired)
    const before = readFileSync(ticket)
    await assert.rejects(owner('login', { name: 'testwriter', password: password + 'x' }), /密码不正确/)
    assert.ok(readFileSync(ticket).equals(before))
    await assert.rejects(owner('login', { name: 'someone', password }), /账号不符/)
    assert.ok((await owner('login', { name: 'testwriter', password })).restart)
    assert.ok(read(ticket).uid === uid)
    return { trace, wrongPasswordKeptTicket: true }
  }
  if (phase === 'conflict') await append('本机分歧')
  const states = []
  for (let i = 0; i < 4; i++) {
    const status = await sync()
    states.push(status)
    if (status !== 'retry' && status !== 'conflict') break
  }
  assert.equal((await books.listChapters(book)).length, phase === 'conflict' ? 3 : 2)
  assert.equal(JSON.parse(read(state)[indexKey]).online.rev, getRev())
  return { states, rev: getRev(), trace, timings }
}

if (!process.send) throw Error('Run through windows-ack-recovery.test.mjs')
process.on('disconnect', () => process.exit(2))
process.once('message', async config => {
  const result = await run(config)
  process.send({ result }, () => process.exit(0))
})
