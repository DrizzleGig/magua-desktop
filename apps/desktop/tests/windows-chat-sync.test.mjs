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
