/** Windows-only test child. Exercise the real sealed account journal on loopback. */
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { desktopSession, windowsTicket } from '../../resources/companion/account/session.mjs'

const safe = {
  isEncryptionAvailable: () => true,
  encryptString: value => windowsTicket('Protect', Buffer.from(value)),
  decryptString: bytes => windowsTicket('Unprotect', bytes).toString('utf8'),
}

process.once('message', async ({ phase, dir, url, password }) => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/account\/v1$/)
  const name = 'windeltatest'
  const connect = uid => desktopSession(dir, uid, safe, url)
  const fetchOriginal = globalThis.fetch
  const calls = []
  globalThis.fetch = async (target, options) => {
    assert.equal(target, url)
    const body = JSON.parse(options.body)
    const result = await fetchOriginal(target, options)
    if (body.mode !== 'novel') return result
    const reply = await result.clone().json()
    const commit = !!body.data
    const put = body.action === 'novelPut'
    calls.push({
      action: body.action, status: result.status, base: body.base, commit,
      puts: put ? body.parts.length : 0, known: reply.keys?.length, revision: reply.rev,
    })
    if (result.ok && ((phase === 'stage' && put) || (phase === 'commit' && commit))) {
      // The server completed this step. Kill the process before the caller sees a reply.
      process.channel.ref()
      process.send({ interrupted: true, calls })
      return new Promise(() => {})
    }
    return result
  }
  if (phase === 'stage') {
    const guest = await connect()
    assert.ok((await guest('login', { name, password })).restart)
  }
  const read = async file => JSON.parse(await readFile(join(dir, file), 'utf8'))
  const session = await connect((await read('active.json')).uid)
  assert.ok((await session('state')).novelPages)
  const sync = async () => session('sync', await read('edit.json'))
  if (phase === 'renew') {
    await assert.rejects(sync(), { code: 'ACCOUNT_REAUTH_REQUIRED' })
    await assert.rejects(session('login', { name, password: password + 'x' }))
    assert.ok((await session('login', { name, password })).restart)
    process.send({ renewed: true, calls })
    return
  }
  const result = await sync()
  assert.equal(phase, 'recover')
  process.send({ calls, revision: result.next.online.rev, count: result.next.records[0].units.length })
})
