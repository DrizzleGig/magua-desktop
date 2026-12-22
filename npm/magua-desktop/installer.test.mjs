import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { detect, download, installers } from './installer.mjs'

const asset = {
  url: 'https://example.org/sample.apk', bytes: 3,
  sha256: createHash('sha256').update('abc').digest('hex'),
}
const reply = (body, status = 200) => async () => ({
  status, url: asset.url, body: new Response(body).body,
})
async function folder(t) {
  const dir = await mkdtemp(join(tmpdir(), 'magua-test-'))
  t.after(() => rm(dir, { recursive: true }))
  return dir
}

test('select only supported builds', () => {
  assert.equal(detect('darwin', 'arm64'), 'mac-arm64')
  assert.equal(detect('darwin', 'x64'), 'mac-x64')
  assert.equal(detect('win32', 'x64'), 'windows-x64')
  assert.equal(detect('android', 'arm64'), 'android')
  assert.equal(detect('linux', 'x64'), undefined)
  for (const item of Object.values(installers)) {
    assert.ok(item.url.startsWith('https://github.com/DrizzleGig/magua-desktop/releases/download/'))
    assert.match(item.sha256, /^[0-9a-f]{64}$/)
    assert.ok(Number.isSafeInteger(item.bytes) && item.bytes > 0)
  }
})

test('verify new file and reuse it offline', async t => {
  const dir = await folder(t)
  const path = await download(asset, dir, reply('abc'))
  assert.equal(await readFile(path, 'utf8'), 'abc')
  assert.equal(await download(asset, dir, assert.fail), path)
  assert.deepEqual(await readdir(dir), ['sample.apk'])
})

for (const [reason, bytes, code] of [
  ['digest', 'def', 200], ['short', 'a', 200], ['large', 'abcd', 200], ['http', 'abc', 404],
]) {
  test('reject ' + reason + ' and clean partial files', async t => {
    const dir = await folder(t)
    await assert.rejects(download(asset, dir, reply(bytes, code)))
    assert.deepEqual(await readdir(dir), [])
  })
}

test('never replace a different file even during a race', async t => {
  const dir = await folder(t)
  const path = join(dir, 'sample.apk')
  await assert.rejects(download(asset, dir, async () => {
    await writeFile(path, 'old')
    return reply('abc')()
  }), { code: 'EEXIST' })
  await assert.rejects(download(asset, dir, assert.fail), /SHA-256/)
  assert.equal(await readFile(path, 'utf8'), 'old')
  assert.deepEqual(await readdir(dir), ['sample.apk'])
})
