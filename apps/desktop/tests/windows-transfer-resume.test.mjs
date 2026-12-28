/** Verify the Windows disk cache across actual process loss and ticket renewal. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { service } from '../../companion/account/server.mjs'
import { login } from '../../companion/account/client.mjs'

const worker = new URL('./fixtures/windows-transfer-worker.mjs', import.meta.url)
const id = () => randomUUID().replaceAll('-', '')
const range = length => Array.from({ length }, (_, i) => i)

async function run(input) {
  const child = fork(worker, [], { windowsHide: true, execArgv: [] })
  let result
  const exit = once(child, 'exit', { signal: AbortSignal.timeout(120000) })
  try {
    child.once('message', message => {
      result = message
      if (message.interrupted) child.kill('SIGKILL')
    })
    child.send(input)
    const [code, signal] = await exit
    if (input.phase === 'interrupt') {
      assert.ok(result?.interrupted && (signal || code !== 0))
    } else {
      assert.equal(code, 0)
      assert.ok(result)
    }
    return result
  } finally {
    if (child.exitCode === null && child.signalCode === null) {
      const closed = once(child, 'close')
      child.kill('SIGKILL')
      await closed
    }
  }
}

for (const stop of ['fourth', 'last']) {
  test('Windows resumes after dropping the ' + stop + ' upload receipt and renewing the ticket',
    { skip: process.platform !== 'win32' }, async t => {
      const dir = await mkdtemp(join(tmpdir(), 'magua-win-transfer-'))
      const db = join(dir, 'vault.sqlite')
      const password = randomUUID()
      const server = service(db, { signup: true, large: true }).listen(0, '127.0.0.1')
      t.after(async () => {
        await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
        if (t.passed) await rm(dir, { recursive: true, force: true })
      })
      await once(server, 'listening')
      const url = 'http://127.0.0.1:' + server.address().port + '/account/v1'
      const peer = await login(url, 'windowstest', password, true, { cache: null })
      const book = id(), current = id()
      const long = '雨'.repeat(3_200_000) + '小舟'
      const last = '最新续写'
      const unit = (key, name, text) => ({ id: key, name, text, revision: 1, notes: '', history: [] })
      const shelf = {
        mode: 'novel',
        records: [{ id: book, title: '归来', current, units: [unit(id(), '起', long), unit(current, '承', last)] }],
      }
      await writeFile(join(dir, 'shelf.json'), JSON.stringify(shelf), { flag: 'wx' })
      const start = phase => run({ dir, password, phase, url, stop })
      const { sent, count } = await start('interrupt')
      assert.ok(count > 4)
      assert.deepEqual(sent, range(stop === 'last' ? count : 4))
      const spool = new DatabaseSync(db + '.incoming', { readOnly: true })
      try {
        assert.deepEqual(spool.prepare('SELECT slot FROM incoming ORDER BY slot').all().map(r => r.slot), sent)
      } finally { spool.close() }
      const pull = () => peer.sync({ mode: 'novel', records: [] }, id)
      assert.equal(await pull(), null)
      const account = join(dir, peer.uid)
      const cache = join(account, 'novel-transfer-v1-up.sealed')
      const sealed = await readFile(cache)
      assert.ok(!sealed.includes('小舟') && !sealed.includes(last) && !sealed.includes(password))
      await peer.revokeOthers()
      assert.deepEqual(await start('renew'), { renewed: true, sent: [] })
      assert.ok(sealed.equals(await readFile(cache)))
      const resumed = await start('resume')
      assert.deepEqual(resumed.have, [sent])
      assert.deepEqual(resumed.sent, range(count).slice(sent.length))
      assert.equal(resumed.revision, 1)
      assert.ok(!(await readdir(account)).some(file => file.startsWith('novel-transfer-')))
      const { next } = await pull()
      assert.equal(next.records.length, 1)
      const units = next.records[0].units
      assert.equal(units.length, 2)
      assert.ok(units[0].text === long && units[1].text === last)
      t.diagnostic(JSON.stringify({ count, sent, resumed: resumed.sent, revision: resumed.revision }))
    })
}
