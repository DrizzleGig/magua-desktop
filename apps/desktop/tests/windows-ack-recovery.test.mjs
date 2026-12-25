/** Windows-only, isolated disk library, device credentials and two local clients. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { service } from '../../companion/account/server.mjs'
import { login } from '../../companion/account/client.mjs'

const id = () => randomUUID().replaceAll('-', '')
const blank = () => ({ mode: 'novel', records: [] })
const worker = new URL('./fixtures/windows-ack-worker.mjs', import.meta.url)

for (const point of ['beforeSend', 'afterCommit', 'beforeIndex']) {
  test('Windows preserves offline work and probes before retrying at ' + point, { skip: process.platform !== 'win32' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'magua-ack-'))
    const path = join(dir, 'vault.sqlite')
    const size = point === 'afterCommit' ? 550000 : 64
    const password = randomUUID()
    let server, port = 0, onCommit
    const databaseRev = () => {
      const db = new DatabaseSync(path, { readOnly: true })
      try { return db.prepare("SELECT rev FROM vaults WHERE mode='novel'").get()?.rev }
      finally { db.close() }
    }
    const connect = async () => {
      server = service(path, { signup: true })
      server.prependListener('request', (_req, res) => {
        const end = res.end
        res.end = function (value, ...rest) {
          if (onCommit && res.statusCode === 200 && JSON.parse(value).rev === 2) {
            const stop = onCommit
            onCommit = undefined
            stop()
            res.destroy()
            return this
          }
          return end.call(this, value, ...rest)
        }
      })
      server.listen(port, '127.0.0.1')
      await once(server, 'listening')
      port = server.address().port
    }
    const close = async () => {
      if (!server?.listening) return
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
    }
    t.after(async () => { await close(); await rm(dir, { recursive: true, force: true }) })
    await connect()
    const url = 'http://127.0.0.1:' + port + '/account/v1'
    const peer = await login(url, 'testwriter', password, true)
    const pull = async () => (await peer.sync(blank(), id)).next
    const run = phase => new Promise((resolve, reject) => {
      const child = fork(worker, [], { execArgv: ['--import', 'tsx/esm'], windowsHide: true })
      const timer = setTimeout(() => { child.kill('SIGKILL'); reject(Error('timeout ' + phase)) }, 120000)
      let result, interrupted
      function stop(where) {
        if (where !== point || phase !== 'interrupt') return
        const rev = databaseRev()
        if (child.kill('SIGKILL')) interrupted = { where, rev }
      }
      if (phase === 'interrupt' && point === 'afterCommit') onCommit = () => stop(point)
      child.once('error', reject)
      child.on('message', message => {
        if (message.stop) stop(message.stop)
        else result = message.result
      })
      child.once('exit', (code, signal) => {
        clearTimeout(timer)
        onCommit = undefined
        if (interrupted && (signal || code !== 0)) resolve(interrupted)
        else if (result && code === 0) resolve(result)
        else reject(Error(phase + ' exited unexpectedly ' + (signal ?? code)))
      })
      child.send({ dir, url, phase, password, point, size })
    })
    await run('seed')
    const committed = point !== 'beforeSend'
    const rev = committed ? 2 : 1
    assert.deepEqual(await run('interrupt'), { where: point, rev })
    const saved = await pull()
    assert.equal(saved.online.rev, rev)
    assert.equal(saved.records[0].units[1].text.endsWith('渡船'), committed)
    await close()
    const offline = await run('offline')
    assert.equal(offline.trace.length, 1)
    assert.equal(offline.trace[0].write, false)
    await connect()
    await peer.revokeOthers()
    if (point === 'afterCommit') assert.ok((await run('locked')).lockedPreserved)
    const refused = await run('revoked')
    assert.deepEqual(refused.trace, [{ base: 1, status: 401, write: false }])
    const resumed = await run('resume')
    assert.equal(resumed.trace[0].write, false)
    assert.equal(resumed.trace[0].status, 200)
    assert.equal(resumed.trace[0].base, 1)
    assert.deepEqual(resumed.trace.filter(r => r.write).map(r => r.base), [rev])
    assert.equal(resumed.rev, rev + 1)
    const other = await pull()
    assert.equal(other.online.rev, rev + 1)
    const [first, second] = other.records[0].units
    assert.equal(other.records[0].units.length, 2)
    assert.ok(first.text === '风'.repeat(size) + '旧码头')
    assert.ok(second.text === '灯'.repeat(size) + '远山渡船回信')
    assert.equal(second.revision, 4)
    t.diagnostic(JSON.stringify({ point, chars: first.text.length + second.text.length, committedRev: rev,
      offline: offline.timings, rejected: refused.trace, reconnect: resumed.trace, readRev: other.online.rev,
      lastChapterRevision: second.revision, chapters: 2, bothTextsMatch: true }))
    if (point === 'afterCommit') {
      second.text += '远端分歧'
      second.revision++
      await peer.sync(other, id)
      const conflict = await run('conflict')
      assert.ok(conflict.states.includes('conflict'))
      const both = (await pull()).records[0].units
      assert.equal(both.length, 3)
      assert.ok(both[1].text.endsWith('本机分歧'))
      assert.ok(both[2].text.endsWith('远端分歧'))
      t.diagnostic('Verified a genuine fork on both clients')
    }
  })
}
