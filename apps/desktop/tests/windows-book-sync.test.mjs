/** Run with node --import tsx/esm --test apps/desktop/tests/windows-book-sync.test.mjs. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { NovelLibrary } from '../../../packages/magua/novel-core/src/store.ts'
import { syncBooks } from '../../../packages/magua/ui/src/client/desk/book-sync.ts'
import { service } from '../../companion/account/server.mjs'
import { login } from '../resources/companion/account/client.mjs'

const id = () => randomUUID().replaceAll('-', '')
const blank = () => ({ mode: 'novel', records: [] })

async function setup(t,pages=false) {
  const directory = await mkdtemp(join(tmpdir(), 'magua-win-books-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const server = service(':memory:', { signup: true,pages }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const url = 'http://127.0.0.1:' + server.address().port + '/account/v1'
  const password = randomUUID()
  const pc = await login(url, 'writer', password, true)
  const peer = await login(url, 'writer', password)
  const storage = new Map()
  const store = {
    getItem: key => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
  }
  const reopen = async () => {
    const lib = await NovelLibrary.open(directory)
    const books = {
      listBooks: () => lib.listBooks(),
      createBook: title => lib.createBook({ title }),
      listChapters: book => lib.listChapters(book),
      readChapter: (book, chapter) => lib.settleChapter(book, chapter),
      createChapter: (book, title, syncReceipt) => lib.createChapter(book, { title, syncReceipt }),
      renameChapter: (book, chapter, title) => lib.renameChapter(book, chapter, title),
      writeChapter: (book, chapter, content, baseRevision) =>
        lib.writeChapter(book, chapter, { content, baseRevision, source: 'author' }),
    }
    const sync = (options = {}) => syncBooks({
      pages,large:pages,books, store, exchange: data => pc.sync(data, id),
      rename: (book, title) => lib.renameBook(book, title), canApply: () => true, ...options,
    })
    return { books, sync, lib }
  }
  const { books, sync } = await reopen()
  const book = (await books.createBook('桥边的灯')).id
  const first = await books.createChapter(book, '第一章')
  await books.writeChapter(book, first.id, '林溪点灯。', first.revision)
  const second = await books.createChapter(book, '第二章')
  const last = await books.writeChapter(book, second.id, '船靠岸了。', second.revision)
  store.setItem('magua.selectedBook', book)
  store.setItem('magua.author.chapter.' + book, last.id)
  store.setItem('magua.author.position.' + last.id, '4')
  assert.equal(await sync(), 'synced')
  const pull = async (db = blank()) => (await peer.sync(db, id))?.next ?? db
  const phone = await pull()
  assert.equal(phone.records[0].units.length, 2)
  assert.equal(phone.resume.cursor, 4)
  return { books, book, last, sync, phone, pull, reopen, storage }
}

test('offline changes on both devices survive a deferred receipt and a fresh library open', async t => {
  const { books, book, last, sync, phone, pull, reopen, storage } = await setup(t)
  await books.writeChapter(book, last.id, '电脑留下的信。', last.revision)
  const saved = new Map(storage)
  await assert.rejects(sync({ exchange: async () => { throw Error('offline') } }), /offline/)
  assert.deepEqual(storage, saved)
  const remote = phone.records[0].units[1]
  remote.text = '手机写的回信。'
  remote.revision++
  await pull(phone)
  assert.equal(await sync({ canApply: () => false }), 'waiting')
  assert.equal((await books.listChapters(book)).length, 2)
  assert.equal((await books.readChapter(book, last.id)).content, '电脑留下的信。')
  assert.equal(await sync(), 'conflict')
  const opened = await reopen()
  assert.equal(await opened.sync(), 'synced')
  const texts = (await pull()).records[0].units.map(u => u.text)
  assert.deepEqual(texts, ['林溪点灯。', '电脑留下的信。', '手机写的回信。'])
  assert.equal((await opened.books.listChapters(book)).length, 3)
  assert.doesNotMatch(JSON.stringify([...storage]), /电脑留下|手机写的/)
})

test('interrupted download resumes the new chapter without publishing a blank extra copy', async t => {
  const { books, book, sync, phone, pull, reopen } = await setup(t)
  phone.records[0].units.push({ id: id(), name: '第三章', text: '蓝伞还在桥边。', revision: 1, notes: '留灯', history: [] })
  await pull(phone)
  await assert.rejects(sync({ books: {
    ...books, writeChapter: async () => { throw Error('interrupted') },
  } }), /interrupted/)
  const opened = await reopen()
  await opened.sync()
  await opened.sync()
  const chapters = await opened.books.listChapters(book)
  const peer = (await pull()).records[0].units
  assert.deepEqual(peer.map(u => u.text), ['林溪点灯。', '船靠岸了。', '蓝伞还在桥边。'])
  assert.equal(peer[2].notes, '留灯')
  assert.equal(chapters.length, 3)
  assert.equal((await opened.books.readChapter(book, chapters[2].id)).content, peer[2].text)
})

test('losing the creation reply reuses only the marked chapter, even beside an author’s same-title blank', async t => {
  const { books, book, sync, phone, pull, reopen, storage } = await setup(t)
  phone.records[0].units.push({ id: id(), name: '第三章', text: '蓝伞还在。', revision: 1, notes: '', history: [] })
  await pull(phone)
  let received
  await assert.rejects(sync({ books: {
    ...books, async createChapter(...args) {
      received = await books.createChapter(...args)
      throw Error('lost creation reply')
    },
  } }), /lost creation reply/)
  assert.ok(received.syncReceipt)
  assert.notEqual(received.id, received.syncReceipt)
  const own = await books.createChapter(book, received.title)
  assert.equal(own.syncReceipt, undefined)
  const opened = await reopen()
  await opened.sync()
  await opened.sync()
  assert.equal((await opened.books.readChapter(book, received.id)).content, '蓝伞还在。')
  assert.equal((await opened.books.readChapter(book, own.id)).content, '')
  assert.equal((await opened.books.listChapters(book)).length, 4)
  const remote = (await pull()).records[0].units
  assert.equal(remote.length, 4)
  assert.equal(remote.filter(unit => unit.text === '').length, 1)
  assert.equal(remote.filter(unit => unit.text === '蓝伞还在。').length, 1)
  assert.equal(JSON.stringify(remote).includes(received.syncReceipt), false)
  assert.equal(JSON.stringify([...storage]).includes(received.syncReceipt), false)
})

test('an invalid local receipt cannot create a chapter or select its id', async t => {
  const { books, book } = await setup(t)
  await assert.rejects(books.createChapter(book, '第三章', '../local'), { code: 'INVALID_INPUT' })
  assert.equal((await books.listChapters(book)).length, 2)
})

test('a lost reply after writing a conflict does not create a third version on reopen', async t => {
  const { books, book, last, sync, phone, pull, reopen } = await setup(t)
  await books.writeChapter(book, last.id, '电脑稿', last.revision)
  const remote = phone.records[0].units[1]
  remote.text = '另一个结尾'
  remote.revision++
  await pull(phone)
  await assert.rejects(sync({ books: {
    ...books, async writeChapter(...args) {
      await books.writeChapter(...args)
      throw Error('lost reply')
    },
  } }), /lost reply/)
  const opened = await reopen()
  assert.equal(await opened.sync(), 'conflict')
  assert.equal(await opened.sync(), 'synced')
  assert.deepEqual((await pull()).records[0].units.map(u => u.text), ['林溪点灯。', '电脑稿', '另一个结尾'])
  assert.equal((await opened.books.listChapters(book)).length, 3)
})

test('a writer can take over a pending chapter without losing either text', async t => {
  const { books, book, sync, phone, pull, reopen } = await setup(t)
  phone.records[0].units.push({ id: id(), name: '第三章', text: '手机稿', revision: 1, notes: '', history: [] })
  await pull(phone)
  await assert.rejects(sync({ books: {
    ...books, writeChapter: async () => { throw Error('interrupted') },
  } }), /interrupted/)
  const pending = (await books.listChapters(book))[2]
  await books.writeChapter(book, pending.id, '作者写的新稿', pending.revision)
  const opened = await reopen()
  assert.equal(await opened.sync(), 'conflict')
  assert.equal(await opened.sync(), 'synced')
  assert.deepEqual((await pull()).records[0].units.map(u => u.text), ['林溪点灯。', '船靠岸了。', '作者写的新稿', '手机稿'])
})

test('a million Chinese characters round-trip, then an oversized edit stays on disk', async t => {
  const { books, book, sync, pull, reopen } = await setup(t)
  const body = '桥边的灯。'.repeat(20000)
  for (let i = 0; i < 10; i++) {
    const created = await books.createChapter(book, '长章' + i)
    await books.writeChapter(book, created.id, body, created.revision)
  }
  const start = performance.now()
  assert.equal(await sync(), 'synced')
  const received = (await pull()).records[0].units.slice(2)
  assert.equal(received.length, 10)
  assert.ok(received.every(u => u.text === body))
  t.diagnostic('1,000,000 characters upload and independent read in ' + Math.round(performance.now() - start) + ' ms')
  const big = await books.createChapter(book, '超限稿')
  const extra = body.repeat(18)
  await books.writeChapter(book, big.id, extra, big.revision)
  await assert.rejects(sync({ exchange: async () => assert.fail('oversized request') }), /limit/)
  const opened = await reopen()
  assert.equal((await opened.books.readChapter(book, big.id)).content.length, extra.length)
  assert.equal((await pull()).records[0].units.length, 12)
})

test('an edit made while the received chapter is being checked wins the revision guard', async t => {
  const { books, book, last, phone, pull, sync, reopen } = await setup(t)
  const remote = phone.records[0].units[1]
  remote.text = '手机新结尾'
  remote.revision++
  await pull(phone)
  let reads = 0
  await assert.rejects(sync({ books: {
    ...books, async readChapter(...args) {
      if (args[1] === last.id && ++reads === 2) await books.writeChapter(book, last.id, '电脑刚保存的字', last.revision)
      return books.readChapter(...args)
    },
  } }), /changed/)
  const opened = await reopen()
  assert.equal((await opened.books.readChapter(book, last.id)).content, '电脑刚保存的字')
  assert.equal(await opened.sync(), 'conflict')
  assert.equal(await opened.sync(), 'synced')
  assert.deepEqual((await pull()).records[0].units.map(u => u.text), ['林溪点灯。', '电脑刚保存的字', '手机新结尾'])
})

test('the 8 MiB bound counts the projected UTF-8 book, including names but excluding the local index', async () => {
  const book = id()
  const chapter = id()
  const unit = { id: chapter, name: '灯', text: '', revision: 1, notes: '' }
  const wire = { mode: 'novel', resume: null, books: [{ id: book, title: '桥', current: chapter, units: [unit] }] }
  const left = 8 * 1024 * 1024 - Buffer.byteLength(JSON.stringify(wire))
  unit.text = '桥'.repeat(Math.floor(left / 3)) + 'x'.repeat(left % 3)
  const online = { rev: 1, hashes: { [chapter]: 'a'.repeat(44) } }
  const stored = JSON.stringify({ version: 1, online, titles: {}, units: {} })
  let sends = 0
  const input = {
    books: {
      listBooks: async () => [{ id: book, title: '桥' }, { id: id(), sourceHash: 'source' }, { id: id(), archived: true }],
      listChapters: async key => {
        assert.equal(key, book)
        return [{ id: chapter, revision: 1 }]
      },
      readChapter: async () => ({ id: chapter, bookId: book, title: '灯', revision: 1, content: unit.text }),
    },
    store: { getItem: key => key === 'magua.author.sync.v1' ? stored : null },
    exchange: async () => { sends++; return null },
    canApply: () => true,
  }
  assert.equal(await syncBooks(input), 'synced')
  unit.text += '灯'
  await assert.rejects(syncBooks(input), /limit/)
  assert.equal(sends, 1)
})

test('a cold desktop reads only changed chapters and rechecks a concurrent remote edit',async t=>{
  const {books,book,phone,last,pull,reopen,storage}=await setup(t,true)
  const ids=[]
  for(let i=0;i<48;i++)ids.push((await books.createChapter(book,'补章'+i)).id)
  let pc=await reopen()
  const reads=[]
  const run=()=>pc.sync({books:{...pc.books,async readChapter(...args){
    reads.push(args[1])
    return pc.books.readChapter(...args)
  }}})
  assert.equal(await run(),'synced')
  const size=ids.length+2
  const baseline=reads.length
  assert.ok(baseline>=48)
  const other=await pull(phone)
  pc=await reopen()
  reads.length=0
  assert.equal(await run(),'synced')
  assert.equal(reads.length,0)
  const edit=ids[16]
  await pc.books.writeChapter(book,edit,'新的一行。',1)
  pc=await reopen()
  assert.equal(await run(),'synced')
  assert.deepEqual(reads,[edit])
  const remote=await pull(other)
  assert.equal(remote.records[0].units[18].text,'新的一行。')
  const incoming=remote.records[0].units[5]
  incoming.text='另一台设备的文字'
  incoming.revision++
  await pull(remote)
  reads.length=0
  assert.equal(await run(),'updated')
  assert.ok(reads.length>0&&reads.every(chapter=>chapter===ids[3]))
  assert.equal((await pc.books.readChapter(book,ids[3])).content,incoming.text)
  assert.equal((await pc.books.readChapter(book,last.id)).content,'船靠岸了。')
  assert.doesNotMatch(JSON.stringify([...storage]),/新的一行|船靠岸|另一台设备的文字/)
  t.diagnostic(JSON.stringify({size,initialReads:baseline,unchanged:0,localEdit:1,remoteUnique:new Set(reads).size}))
})

for(const pages of [false,true])test('resume wins over a later catalog entry even after cold reopen, pages='+pages,async t=>{
  const {phone,book,last,pull,reopen,storage,books}=await setup(t,pages)
  const [first]=await books.listChapters(book)
  const remote=phone.records[0],u=remote.units[0]
  assert.notEqual(remote.current,u.id)
  phone.resume={book:remote.id,unit:u.id,revision:u.revision,cursor:2}
  await pull(phone)
  const pc=await reopen()
  const reads=[]
  assert.equal(await pc.sync({books:{...pc.books,async readChapter(...args){
    reads.push(args[1])
    return pc.books.readChapter(...args)
  }}}),'updated')
  assert.equal(storage.get('magua.author.chapter.'+book),first.id)
  assert.equal(storage.get('magua.author.position.'+first.id),'2')
  assert.equal(storage.get('magua.author.position.'+last.id),'4')
  if(pages)assert.deepEqual(reads,[])
  await (await reopen()).sync()
  const again=await pull()
  assert.deepEqual(again.resume,phone.resume)
})

test('a caret move during download wins over the older reply',async t=>{
  const {sync,phone,pull,storage,last}=await setup(t,true)
  phone.resume.cursor=2
  await pull(phone)
  const key='magua.author.position.'+last.id
  await sync({canApply:()=>{storage.set(key,'3');return true}})
  assert.equal(storage.get(key),'3')
})

test('automatic handoff of an intentional caret move survives a failed request without resending prose',async t=>{
  const { WindowsBookWatch }=await import('../../../packages/magua/ui/src/client/desk/windows-book-sync.ts')
  const {book,books,storage,sync,pull,reopen}=await setup(t,true)
  const [first]=await books.listChapters(book)
  const watch=new WindowsBookWatch()
  let probes=0,reads=0
  const options={windows:{watch,allowProbe:true,probe:async rev=>{probes++;return rev}}}
  await sync(options)
  storage.set('magua.author.chapter.'+book,first.id)
  storage.set('magua.author.position.'+first.id,'2')
  const key='magua.author.handoff.v1'
  const mark=JSON.stringify([book,first.id,'2'])
  storage.set(key,mark)
  await assert.rejects(sync({...options,exchange:async()=>{throw Error('offline')}}),/offline/)
  assert.equal(storage.get(key),mark)
  const pc=await reopen()
  assert.equal(await pc.sync({...options,books:{...pc.books,async readChapter(...args){
    reads++;return pc.books.readChapter(...args)
  }}}),'synced')
  const remote=await pull()
  assert.equal(remote.resume.unit,remote.records[0].units[0].id)
  assert.equal(remote.resume.cursor,2)
  assert.equal(storage.get(key),'')
  assert.equal(probes,0)
  assert.equal(reads,0)
  await pc.sync(options)
  assert.equal(probes,1)
})

test('continuous writing keeps the new position when the previous exchange is still in flight',async t=>{
  const {book,last,storage,sync,pull,reopen,books}=await setup(t,true)
  const key='magua.author.handoff.v1'
  const move=pos=>{
    storage.set('magua.author.position.'+last.id,String(pos))
    storage.set(key,JSON.stringify([book,last.id,String(pos)]))
  }
  move(1)
  let sent=0
  const status=await sync({books:{...books,async listChapters(...args){
    const result=await books.listChapters(...args)
    move(2)
    return result
  }},exchange:async()=>{sent++;return null}})
  assert.equal(status,'retry')
  assert.equal(sent,0)
  assert.equal(await sync({exchange:async()=>{move(3);return null}}),'retry')
  const after=await reopen()
  assert.equal(await after.sync(),'synced')
  assert.equal((await pull()).resume.cursor,3)
  assert.equal(storage.get(key),'')
})

test('paged prose survives desktop offline writing, phone edits, a second cold start and a concurrent same-chapter edit', async t=>{
  const {book,last,books,sync,reopen,pull,storage}=await setup(t,true)
  const original='沿着江边的灯🌙\r\n'.repeat(120000)
  const desktop=original.slice(0,131071)+'渡口'+original.slice(131071)
  const before=await books.writeChapter(book,last.id,original,last.revision)
  const current=await books.writeChapter(book,last.id,desktop,before.revision)
  await assert.rejects(sync({exchange:async()=>{throw Error('offline')}}),/offline/)
  const pc=await reopen()
  assert.ok((await pc.books.readChapter(book,last.id)).content===desktop)
  assert.equal(await pc.sync(),'synced')
  const remote=await pull()
  const target=remote.records[0].units[1]
  assert.ok(target.text===desktop)
  const mobile=desktop.slice(0,90001)+'手机续写'+desktop.slice(90001)
  target.text=mobile
  target.revision++
  remote.resume={book:remote.records[0].id,unit:target.id,revision:target.revision,cursor:90005}
  const phone=await pull(remote)
  assert.equal(await pc.sync(),'updated')
  const resumed=await reopen()
  const local=await resumed.books.readChapter(book,last.id)
  assert.ok(local.content===mobile)
  assert.equal(local.revision,current.revision+1)
  assert.equal(storage.get('magua.author.position.'+last.id),'90005')
  await resumed.books.writeChapter(book,last.id,mobile+'本机结尾',local.revision)
  const parallel=phone.records[0].units[1]
  parallel.text=mobile+'手机结尾'
  parallel.revision++
  await pull(phone)
  assert.equal(await resumed.sync(),'conflict')
  const final=await reopen()
  assert.equal(await final.sync(),'synced')
  const result=(await pull()).records[0].units
  assert.equal(result.length,3)
  assert.equal(result.filter(row=>row.text===mobile+'本机结尾').length,1)
  assert.equal(result.filter(row=>row.text===mobile+'手机结尾').length,1)
  assert.doesNotMatch(JSON.stringify([...storage]),/渡口|手机续写|沿着江边/)
})

test('a probe started on reconnect cannot acknowledge an edit committed during the wait',async t=>{
  const { WindowsBookWatch }=await import('../../../packages/magua/ui/src/client/desk/windows-book-sync.ts')
  const {book,books,last,sync,pull,reopen}=await setup(t,true)
  const watch=new WindowsBookWatch()
  let count=0
  const options={windows:{watch,allowProbe:true,probe:async rev=>{
    count++
    await books.writeChapter(book,last.id,'归航时写下的字。',last.revision)
    watch.invalidate()
    return rev
  }}}
  await sync(options)
  assert.equal(await sync(options),'retry')
  assert.equal(count,1)
  const pc=await reopen()
  assert.equal(await pc.sync(options),'synced')
  assert.deepEqual((await pull()).records[0].units.map(row=>row.text),['林溪点灯。','归航时写下的字。'])
  assert.equal(count,1)
})

test('a paused session cannot acknowledge a late upload or a no-change reply before restart',async t=>{
  const {storage,book,last,sync,reopen,pull}=await setup(t,true)
  const key='magua.author.handoff.v1'
  storage.set('magua.author.position.'+last.id,'2')
  storage.set(key,JSON.stringify([book,last.id,'2']))
  const saved=new Map(storage)
  for(const empty of [true,false]){
    let active=true
    const status=await sync({sessionActive:()=>active,exchange:async data=>{
      active=false
      return empty?null:{updated:false,conflict:false,next:{...data,online:{...data.online,rev:987}}}
    }})
    assert.equal(status,'waiting')
    assert.deepEqual(storage,saved)
  }
  const resumed=await reopen()
  assert.equal(await resumed.sync(),'synced')
  assert.equal(storage.get(key),'')
  assert.equal((await pull()).resume.cursor,2)
})
