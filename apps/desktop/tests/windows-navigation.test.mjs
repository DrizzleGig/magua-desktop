/** Windows renderer and desktop account client against one local service. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NovelLibrary } from '../../../packages/magua/novel-core/src/store.ts'
import { syncBooks } from '../../../packages/magua/ui/src/client/desk/book-sync.ts'
import { WindowsBookWatch } from '../../../packages/magua/ui/src/client/desk/windows-book-sync.ts'
import { service } from '../../companion/account/server.mjs'
import { login } from '../resources/companion/account/client.mjs'
import { onlyNavigation } from '../resources/companion/account/windows-books.mjs'

const id = () => randomUUID().replaceAll('-', '')
const blank = () => ({ mode: 'novel', records: [] })
const onWindows = { skip: process.platform !== 'win32' }

async function setup(t, size = 40) {
  const directory = await mkdtemp(join(tmpdir(), 'magua-browse-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const requests = []
  const server = service(':memory:', { signup: true })
  server.prependListener('request', req => {
    const chunks = []
    req.on('data', b => chunks.push(b))
    req.on('end', () => {
      const bytes = Buffer.concat(chunks)
      const request = JSON.parse(bytes)
      if (request.action === 'sync') requests.push({
        write: !!request.data, size: bytes.length, base: request.base, keys: Object.keys(request).sort(),
      })
    })
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/account/v1'
  const password = randomUUID()
  const pc = await login(url, 'writer', password, true)
  const peer = await login(url, 'writer', password)
  const pull = async () => (await peer.sync(blank(), id)).next
  const lib = await NovelLibrary.open(directory)
  const book = (await lib.createBook({ title: '渡口' })).id
  const draft = async (name, letter) => {
    const chapter = await lib.createChapter(book, { title: name })
    return lib.writeChapter(book, chapter.id, { content: letter.repeat(size), baseRevision: chapter.revision, source: 'author' })
  }
  const first = await draft('北岸', '桥')
  const last = await draft('南岸', '灯')
  const storage = new Map([['magua.selectedBook', book]])
  const move = (chapter, cursor) => {
    storage.set('magua.author.chapter.' + book, chapter.id)
    storage.set('magua.author.position.' + chapter.id, String(cursor))
  }
  move(first, 1)
  const store = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) }
  const counts = { reads: 0, full: 0, probes: 0 }
  const books = {
    listBooks: () => lib.listBooks(), listChapters: b => lib.listChapters(b),
    readChapter: (b, c) => { counts.reads++; return lib.settleChapter(b, c) },
    createChapter: (b, title, syncReceipt) => lib.createChapter(b, { title, syncReceipt }),
    renameChapter: (b, c, title) => lib.renameChapter(b, c, title),
    writeChapter: (b, c, content, baseRevision) => lib.writeChapter(b, c, { content, baseRevision, source: 'author' }),
  }
  const watch = new WindowsBookWatch()
  const probe = async revision => {
    counts.probes++
    return (await pc.sync({ mode: 'novel', windowsCheck: revision }, id)).checkedRevision
  }
  const journal = { load: () => journal.value, save: v => { journal.value = v } }
  const sync = ({ manual = false, home = true, saved = false, exchange } = {}) => syncBooks({
    books, store, rename: (b, title) => lib.renameBook(b, title), canApply: () => home,
    windows: manual ? undefined : { watch, probe, allowProbe: !saved },
    exchange: async payload => {
      counts.full++
      if (manual) watch.invalidate()
      const result = await pc.sync(payload, id, journal)
      if (exchange) await exchange()
      return result
    },
  })
  assert.equal(await sync(), 'synced')
  requests.length = 0
  return { move, sync, pull, book, books, last, first, watch, storage, requests, counts, peer, pc, journal }
}

test('one million characters: browsing, polling and cold checks never upload; explicit sync does', onWindows, async t => {
  const s = await setup(t, 550000)
  const before = s.storage.get('magua.author.sync.v1')
  const checkpoint = s.journal.value
  const reads = s.counts.reads
  for (let i = 0; i < 6; i++) {
    s.move(i % 2 ? s.last : s.first, i + 2)
    assert.equal(await s.sync({ home: false }), 'synced')
  }
  assert.equal(s.counts.reads, reads)
  assert.equal(s.counts.probes, 6)
  s.watch.invalidate()
  assert.equal(await s.sync(), 'synced')
  assert.equal(s.storage.get('magua.author.sync.v1'), before)
  assert.equal(s.journal.value, checkpoint)
  assert.equal(s.requests.length, 7)
  for (const request of s.requests) {
    assert.deepEqual(request.keys, ['action', 'base', 'mode', 'token'])
    assert.equal(request.write, false)
    assert.equal(request.base, 1)
  }
  assert.equal((await s.pull()).resume.cursor, 1)
  s.requests.length = 0
  await s.sync({ manual: true })
  assert.equal(s.requests.filter(r => r.write).length, 1)
  const remote = await s.pull()
  assert.equal(remote.online.rev, 2)
  assert.equal(remote.resume.cursor, 7)
  assert.equal(remote.resume.unit, remote.records[0].units[1].id)
  assert.equal(remote.records[0].current, remote.resume.unit)
  assert.ok(remote.records[0].units[1].text === s.last.content)
  t.diagnostic(JSON.stringify({ passiveRequests: 7, uploadedWhileBrowsing: 0, extraChapterReadsOnSixWarmChecks: 0,
    manualBytes: s.requests.find(r => r.write).size }))
})

test('same length edits, title changes and a new chapter still upload with the latest caret', onWindows, async t => {
  const s = await setup(t)
  s.move(s.last, 19)
  const other = '桥'.repeat(40)
  await s.books.writeChapter(s.book, s.last.id, other, s.last.revision)
  await s.sync({ saved: true })
  let remote = await s.pull()
  assert.equal(remote.records[0].units[1].text, other)
  assert.equal(remote.resume.cursor, 19)
  await s.books.renameChapter(s.book, s.first.id, '渡口北岸')
  await s.sync()
  remote = await s.pull()
  assert.equal(remote.records[0].units[0].name, '渡口北岸')
  const fresh = await s.books.createChapter(s.book, '新章')
  s.move(fresh, 0)
  await s.sync()
  remote = await s.pull()
  assert.equal(remote.records[0].units.length, 3)
  assert.equal(remote.records[0].units[2].name, '新章')
  assert.equal(remote.online.rev, 4)
})

test('warm background checks notice remote changes, defer them until home and catch expired login', onWindows, async t => {
  const s = await setup(t)
  const remote = await s.pull()
  const book = remote.records[0]
  book.units[0].text = '另一端更新'
  book.units[0].revision++
  remote.resume = { ...remote.resume, revision: book.units[0].revision, cursor: 2 }
  await s.peer.sync(remote, id)
  s.move(s.last, 3)
  s.requests.length = 0
  assert.equal(await s.sync({ home: false }), 'waiting')
  assert.equal((await s.books.readChapter(s.book, s.first.id)).content, s.first.content)
  assert.equal(await s.sync(), 'updated')
  assert.equal((await s.books.readChapter(s.book, s.first.id)).content, '另一端更新')
  assert.equal(s.storage.get('magua.author.chapter.' + s.book), s.first.id)
  assert.equal(s.storage.get('magua.author.position.' + s.first.id), '2')
  assert.ok(s.requests.every(r => !r.write))
  await s.sync()
  await s.peer.revokeOthers()
  await assert.rejects(s.sync(), { code: 'ACCOUNT_REAUTH_REQUIRED' })
  assert.ok(s.requests.every(r => !r.write))
})

test('a lost acknowledgement cannot turn the next save into a navigation check', onWindows, async t => {
  const s = await setup(t)
  const next = await s.books.writeChapter(s.book, s.first.id, '保留原文', s.first.revision)
  await assert.rejects(s.sync({ saved: true, exchange: () => { throw Error('lost reply') } }), /lost reply/)
  await s.books.writeChapter(s.book, next.id, '保留原文并续写', next.revision)
  s.move(next, 3)
  s.requests.length = 0
  assert.equal(await s.sync(), 'retry')
  assert.equal(await s.sync(), 'synced')
  assert.deepEqual(s.requests.map(r => [r.write, r.base]), [[false, 1], [true, 2]])
  const remote = await s.pull()
  assert.equal(remote.records[0].units.length, 2)
  assert.equal(remote.records[0].units[0].text, '保留原文并续写')
})

test('concurrent edits during a chapter switch keep both drafts', onWindows, async t => {
  const s = await setup(t)
  const other = await s.pull()
  other.records[0].units[1].text = '手机稿'
  other.records[0].units[1].revision++
  await s.peer.sync(other, id)
  s.move(s.last, 2)
  await s.books.writeChapter(s.book, s.last.id, '桌面稿', s.last.revision)
  assert.equal(await s.sync({ saved: true }), 'conflict')
  await s.sync()
  const drafts = (await s.pull()).records[0].units.map(u => u.text)
  assert.equal(drafts.length, 3)
  assert.ok(drafts.includes('手机稿') && drafts.includes('桌面稿'))
})

test('automatic size checks count JSON escaping, reject oversize before sending and keep local changes', onWindows, async t => {
  const s = await setup(t)
  const edited = '\u0001'.repeat(1_400_000)
  await s.books.writeChapter(s.book, s.last.id, edited, s.last.revision)
  await assert.rejects(s.sync({ saved: true }), /limit/)
  assert.equal(s.requests.length, 0)
  assert.ok((await s.books.readChapter(s.book, s.last.id)).content === edited)
  assert.equal((await s.pull()).online.rev, 1)
})

test('the navigation shortcut requires a complete baseline and unchanged notes and titles', onWindows, async t => {
  const s = await setup(t)
  const db = await s.pull()
  const book = db.records[0]
  book.current = book.units[1].id
  assert.ok(await onlyNavigation(db))
  book.units[0].notes = '新批注'
  assert.equal(await onlyNavigation(db), undefined)
  book.units[0].notes = ''
  book.title += '第二卷'
  assert.equal(await onlyNavigation(db), undefined)
  book.title = '渡口'
  delete db.online.hashes[book.id + ':title']
  assert.equal(await onlyNavigation(db), undefined)
  await assert.rejects(s.pc.sync({ mode: 'novel', windowsCheck: -1 }, id), /invalid-revision/)
})
