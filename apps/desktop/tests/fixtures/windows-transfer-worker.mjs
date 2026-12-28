/** Isolated Windows account process. Only the synthetic account uses this directory. */
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { desktopSession, windowsTicket } from '../../resources/companion/account/session.mjs'

const safe = {
  isEncryptionAvailable: () => true,
  encryptString: text => windowsTicket('Protect', Buffer.from(text)),
  decryptString: data => windowsTicket('Unprotect', data).toString('utf8'),
}

process.once('message', async ({ dir, url, phase, password, stop }) => {
  assert.match(url, /^http:\/\/127\.0\.0\.1:\d+\/account\/v1$/)
  const sent = []
  const have = []
  const request = globalThis.fetch
  globalThis.fetch = async (target, options) => {
    assert.equal(target, url)
    const body = JSON.parse(options.body)
    if (body.action !== 'novelStage') return request(target, options)
    if (body.slot !== undefined) sent.push(body.slot)
    const response = await request(target, options)
    if (response.ok && body.slot === undefined) have.push((await response.clone().json()).slots)
    const cut = stop === 'last' ? body.count - 1 : 3
    if (phase === 'interrupt' && body.slot === cut && response.ok) {
      // The service completed this write. Never return its reply to the sync client.
      process.channel.ref()
      process.send({ interrupted: true, sent, count: body.count })
      return new Promise(() => {})
    }
    return response
  }
  const name = 'windowstest'
  const session = uid => desktopSession(dir, uid, safe, url)
  if (phase === 'interrupt') {
    const guest = await session()
    assert.ok((await guest('login', { name, password })).restart)
  }
  const uid = JSON.parse(readFileSync(join(dir, 'active.json'), 'utf8')).uid
  const owner = await session(uid)
  assert.ok((await owner('state')).novelLarge)
  const sync = () => owner('sync', JSON.parse(readFileSync(join(dir, 'shelf.json'), 'utf8')))
  if (phase === 'renew') {
    await assert.rejects(sync(), { code: 'ACCOUNT_REAUTH_REQUIRED' })
    await assert.rejects(owner('login', { name, password: password + 'x' }))
    assert.ok((await owner('login', { name, password })).restart)
    process.send({ renewed: true, sent })
    return
  }
  const result = await sync()
  process.send({ revision: result.next.online.rev, sent, have })
})
