/** Compare the desktop account client with the shared client over a private loopback service. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { service } from '../../companion/account/server.mjs'
import { login as signIn } from '../../companion/account/client.mjs'
import { login } from '../resources/companion/account/client.mjs'
import { empty, newRoom, prompt, today, snapshot } from '../resources/companion/friends/library.mjs'
import { conversation } from '../resources/companion/friend-record.mjs'

const id = () => randomUUID().replaceAll('-', '')
const blank = () => ({ mode: 'roleplay', records: [], friends: empty() })

test('a full desktop thread reopens with its profile, private correction and group isolation after reconnect', async t => {
  const server = service(':memory:', { signup: true }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const endpoint = 'http://127.0.0.1:' + server.address().port + '/account/v1'
  const password = randomUUID()
  const desktop = await login(endpoint, 'writer', password, true)
  const peer = await signIn(endpoint, 'writer', password)
  const other = await login(endpoint, 'visitor', randomUUID(), true)
  const local = blank()
  const friends = local.friends
  const lin = id(), zhou = id(), group = id()
  for (const [key, name] of [[lin, '林溪'], [zhou, '阿舟']]) {
    friends.people[key] = { name, book: '桥边的灯', chapter: 1, max: 2, sourceId: '1'.repeat(64), rate: 1, day: today() }
    friends.rooms[key] = newRoom(name, [key])
  }
  friends.rooms[group] = newRoom('渡口', [lin, zhou])
  friends.nickname = '小舟'
  friends.drafts[lin] = '未发草稿'
  friends.rooms[lin].memo = '蓝伞在桥边'
  const messages = Array.from({ length: 2000 }, (_, i) => [i % 2 ? lin : 'self', '合成消息' + i, id()])
  friends.rooms[lin].messages = messages
  const saved = (await desktop.sync(local, id)).next
  const phone = (await peer.sync(blank(), id)).next
  assert.deepEqual(phone.friends.rooms[lin].messages, messages)
  assert.equal(phone.friends.nickname, '小舟')
  assert.equal(phone.friends.drafts[lin], undefined)
  assert.equal(phone.friends.rooms[lin].memo, '蓝伞在桥边')
  phone.friends.nickname = '小舟回来了'
  phone.friends.rooms[lin].memo = '蓝伞在渡口'
  await peer.sync(phone, id)
  await desktop.logout()
  const connected = await login(endpoint, 'writer', password)
  const reopened = (await connected.sync(saved, id)).next.friends
  assert.equal(reopened.nickname, '小舟回来了')
  assert.equal(reopened.drafts[lin], '未发草稿')
  assert.deepEqual(reopened.rooms[lin].messages, messages)
  assert.match(prompt(reopened, lin, lin, []), /蓝伞在渡口/)
  assert.doesNotMatch(prompt(reopened, group, lin, []), /蓝伞|未发草稿/)
  assert.doesNotMatch(prompt(reopened, zhou, zhou, []), /蓝伞|未发草稿/)
  const oversized = { ...snapshot(reopened, lin), messages: [...messages, ['self', '第 2001 条', id()]] }
  assert.throws(() => conversation(oversized), /过长/)
  assert.equal(reopened.rooms[lin].messages.length, 2000)
  const visitor = await other.sync(blank(), id)
  assert.deepEqual(Object.keys(visitor?.next.friends.rooms ?? {}), [])
  await connected.revokeOthers()
  await assert.rejects(peer.sync(phone, id), /登录已过期/)
})

for (const platform of ['win32', 'darwin']) test(platform+' keeps the original vault on lock, expiry and a failed same-owner re-login', async t => {
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { desktopSession } = await import('../resources/companion/account/session.mjs')
  const server = service(':memory:', { signup: true }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:'+server.address().port+'/account/v1'
  const root = mkdtempSync(join(tmpdir(), 'magua-reconnect-'))
  const file = join(root, 'active.json')
  const secrets = new Map()
  let unlocked = true
  const safe = {
    isEncryptionAvailable: () => unlocked,
    async isAsyncEncryptionAvailable() { return unlocked },
    encryptString(text) { const key = randomUUID(); secrets.set(key, text); return Buffer.from(key) },
    decryptString(buffer) { return secrets.get(buffer.toString()) },
    async encryptStringAsync(text) { return this.encryptString(text) },
    async decryptStringAsync(buffer) { return { result: this.decryptString(buffer), shouldReEncrypt: false } },
  }
  const open = uid => desktopSession(root, uid, safe, url, platform)
  const pass = { name: 'ferry', password: randomUUID() }
  await (await open())('register', pass)
  const initial = readFileSync(file, 'utf8')
  const uid = JSON.parse(initial).uid
  unlocked = false
  assert.equal(await open(uid), null)
  assert.equal(readFileSync(file, 'utf8'), initial)
  unlocked = true
  const pc = await open(uid)
  const peer = await signIn(url, pass.name, pass.password, false, { cache: null })
  const original = blank()
  original.friends.nickname = '渡口'
  const saved = (await pc('sync', original)).next
  await peer.revokeOthers()
  saved.friends.nickname = '等船的旅人'
  await assert.rejects(pc('sync', saved), { code: 'ACCOUNT_REAUTH_REQUIRED' })
  assert.deepEqual(await pc('state'), { name: pass.name, reauthRequired: true })
  await assert.rejects(pc('login', { ...pass, name: 'visitor' }), /账号不符/)
  await assert.rejects(pc('login', { ...pass, password: randomUUID() }), /密码/)
  assert.equal(readFileSync(file, 'utf8'), initial)
  assert.deepEqual(await pc('login', pass), { restart: true })
  await assert.rejects(pc('sync', saved), /切换/)
  const active = readFileSync(file, 'utf8')
  assert.notEqual(active, initial)
  assert.equal(JSON.parse(active).uid, uid)
  const resumed = await open(uid)
  assert.deepEqual(await resumed('state'), { name: pass.name })
  await resumed('sync', saved)
  assert.equal((await peer.sync(blank(), id)).next.friends.nickname, '等船的旅人')
  const later = Date.now()+8*86400000
  t.mock.method(Date, 'now', () => later)
  assert.equal(await open(uid), null)
  assert.equal(readFileSync(file, 'utf8'), active)
})

test('desktop keeps an encrypted per-vault proof through a lost response, relaunch and reauthentication', async t => {
  const { mkdtempSync, readFileSync } = await import('node:fs')
  const { join } = await import('node:path')
  const { tmpdir } = await import('node:os')
  const { desktopSession } = await import('../resources/companion/account/session.mjs')
  const server = service(':memory:', { signup: true }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:'+server.address().port+'/account/v1'
  const root = mkdtempSync(join(tmpdir(),'magua-desktop-proof-'))
  const secrets = new Map()
  const safe = {
    isEncryptionAvailable: () => true,
    encryptString(text) { const key = randomUUID(); secrets.set(key, text); return Buffer.from(key) },
    decryptString(bytes) { return secrets.get(bytes.toString()) },
  }
  const credentials = { name: 'lostreceipt', password: randomUUID() }
  await (await desktopSession(root, undefined, safe, url, 'win32'))('register', credentials)
  const uid = JSON.parse(readFileSync(join(root, 'active.json'), 'utf8')).uid
  const reopen = () => desktopSession(root, uid, safe, url, 'win32')
  const first = await reopen()
  const peer = await signIn(url, credentials.name, credentials.password, false, { cache: null })
  const book = blank()
  const who = id()
  book.friends.people[who] = { name: '桥边', book: '渡口', chapter: 1, max: 3, rate: 1, day: today(), sourceId: '2'.repeat(64) }
  book.friends.rooms[who] = newRoom('桥边', [who])
  const saved = (await first('sync', book)).next
  saved.friends.rooms[who].memo = '在廊桥相见'
  const transport = globalThis.fetch
  let lose = true
  t.mock.method(globalThis,'fetch', async (...args) => {
    const reply = await transport(...args)
    if (lose) { lose = false; await reply.json(); throw Error('connection lost') }
    return reply
  })
  await assert.rejects(first('sync', saved), /connection lost/)
  const file = join(root,uid,'pending-roleplay-v1.sealed')
  const proof = readFileSync(file,'utf8')
  assert.ok(proof.length<2048 && !proof.includes('廊桥') && !proof.includes(credentials.password))
  await peer.revokeOthers()
  const reopened = await reopen()
  saved.friends.rooms[who].memo = '在桥下相见'
  await assert.rejects(reopened('sync', saved), { code: 'ACCOUNT_REAUTH_REQUIRED' })
  assert.equal(readFileSync(file,'utf8'),proof)
  await reopened('login',credentials)
  const current = await reopen()
  const recovered = await current('sync', saved)
  assert.equal(recovered.conflict, false)
  assert.equal(recovered.retry, true)
  await current('sync', recovered.next)
  const onPhone = (await peer.sync(blank(), id)).next.friends.rooms
  assert.deepEqual(Object.keys(onPhone), [who])
  assert.equal(onPhone[who].memo, '在桥下相见')
})
