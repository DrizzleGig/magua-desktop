/** Check durable Windows checkpoints for piece-based sync and lost commit replies. */
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { service } from '../../companion/account/server.mjs'
import { login } from '../../companion/account/client.mjs'

const worker = new URL('./fixtures/windows-delta-worker.mjs', import.meta.url)
const id = () => randomUUID().replaceAll('-', '')
const writes = call => call.commit || call.puts > 0 || call.action === 'novelStage'

async function run(input) {
  const child = fork(worker, [], { windowsHide: true, execArgv: [] })
  const exit = once(child, 'exit', { signal: AbortSignal.timeout(120000) })
  let result
  try {
    child.once('message', value => {
      result = value
      if (result.interrupted) child.kill('SIGKILL')
    })
    child.send(input)
    const [code, signal] = await exit
    if (['stage', 'commit'].includes(input.phase)) {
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

test('Windows checks staged pieces and a lost commit after ticket renewal without resending prose',
  { skip: process.platform !== 'win32' }, async t => {
    const dir = await mkdtemp(join(tmpdir(), 'magua-win-delta-'))
    const password = randomUUID()
    const server = service(join(dir, 'vault.sqlite'), { signup: true, delta: true }).listen(0, '127.0.0.1')
    t.after(async () => {
      await new Promise(resolve => { server.close(resolve); server.closeAllConnections() })
      if (t.passed) await rm(dir, { recursive: true, force: true })
    })
    await once(server, 'listening')
    const url = 'http://127.0.0.1:' + server.address().port + '/account/v1'
    const peer = await login(url, 'windeltatest', password, true, { cache: null })
    const start = phase => run({ dir, password, phase, url })
    const pull = async () => (await peer.sync({ mode: 'novel', records: [] }, id)).next
    const current = id()
    const unit = (key, name, text) => ({ id: key, name, text, revision: 1, notes: '', history: [] })
    const text = '渡船'.repeat(210000) + '旧码头'
    const initial = { mode: 'novel', records: [{ id: id(), title: '远灯', current,
      units: [unit(current, '起', text), unit(id(), '承', '夜里')] }] }
    const saved = (await peer.sync(initial, id)).next
    const edited = saved.records[0].units[0]
    const expected = text.slice(0, 150000) + '轻舟回岸' + text.slice(150000)
    edited.text = expected
    edited.revision++
    await writeFile(join(dir, 'edit.json'), JSON.stringify(saved), { flag: 'wx' })
    const stage = await start('stage')
    const puts = stage.calls.at(-1).puts
    assert.ok(puts > 0 && puts <= 3)
    const pending = await pull()
    assert.equal(pending.online.rev, 1)
    assert.ok(pending.records[0].units[0].text === text)
    const file = join(dir, peer.uid, 'novel-transfer-v1-pages.sealed')
    const sealed = await readFile(file)
    assert.ok(!sealed.includes('轻舟回岸') && !sealed.includes(password))
    await peer.revokeOthers()
    const renew = await start('renew')
    assert.ok(renew.renewed && !renew.calls.some(writes))
    assert.ok(sealed.equals(await readFile(file)))
    const finish = await start('commit')
    const have = finish.calls.findIndex(call => call.action === 'novelHave')
    assert.ok(have >= 0 && finish.calls[have].known === puts)
    assert.ok(!finish.calls.slice(0, have).some(writes))
    assert.equal(finish.calls.filter(call => call.commit).length, 1)
    assert.equal(finish.calls.at(-1).revision, 2)
    const recovered = await start('recover')
    assert.ok(!recovered.calls.some(writes))
    assert.equal(recovered.revision, 2)
    assert.equal(recovered.count, 2)
    const fresh = await pull()
    assert.equal(fresh.online.rev, 2)
    const both = fresh.records[0].units
    assert.equal(both.length, 2)
    assert.ok(both[0].text === expected && both[1].text === '夜里')
    t.diagnostic(JSON.stringify({ puts, confirmed: finish.calls[have].known, revision: recovered.revision,
      afterLostCommit: recovered.calls.map(x => x.action) }))
  })
