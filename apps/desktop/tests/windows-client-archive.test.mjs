/** Build and decode synthetic Windows resources only. */
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { linkSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { buildWindowsClientArchive, openWindowsClientArchive } from '../scripts/windows-client-archive.mjs'

const one = '@deepseek-ai/dsh-example'
const two = '@magua/ui'
const regular = './lib/client.js'
const browser = './lib/client.browser.js'

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'magua-ui-build-'))
  writeFileSync(join(root, 'package.json'), JSON.stringify({
    name: '@deepseek-ai/dsh-desktop-runtime', private: true, version: '1',
  }))
  function add(name, entry, bytes, platform = 'web') {
    const folder = join(root, 'node_modules', name)
    mkdirSync(join(folder, 'lib'), { recursive: true })
    writeFileSync(join(folder, 'package.json'), JSON.stringify({
      name, version: '2', exports: { './client': { default: entry } }, dsh: { client: { platform } },
    }))
    if (entry === regular || entry === browser) writeFileSync(join(folder, entry), bytes)
  }
  add(one, browser, Buffer.from([0, 32, 255, 10]))
  add(two, regular, 'export const text = "旧船票"\r\n')
  return { root, add }
}

test('both entry names round trip without re-encoding bytes or changing source files', () => {
  const { root } = fixture()
  const file = join(root, 'node_modules', two, regular)
  const before = readFileSync(file)
  const archive = buildWindowsClientArchive(root, [two, one])
  assert.deepEqual(archive, buildWindowsClientArchive(root, [one, two]))
  const get = openWindowsClientArchive(archive.bytes, archive.descriptor, '1')
  assert.deepEqual(get(one, '2', browser), Buffer.from([0, 32, 255, 10]))
  assert.deepEqual(get(two, '2', regular), before)
  assert.deepEqual(readFileSync(file), before)
  assert.equal(get(one, '2', regular), undefined)
  assert.equal(get(two, '3', regular), undefined)
  assert.equal(get('another', '2', regular), undefined)
})

test('a stale, corrupt, truncated or malformed payload falls back before returning script bytes', () => {
  const { root } = fixture()
  const { bytes, descriptor } = buildWindowsClientArchive(root, [one, two])
  assert.equal(openWindowsClientArchive(bytes, descriptor, '3'), undefined)
  const corrupt = Buffer.from(bytes)
  corrupt[1] ^= 1
  assert.equal(openWindowsClientArchive(corrupt, descriptor, '1'), undefined)
  const cut = bytes.subarray(0, 2)
  const truncated = { ...descriptor, sha256: createHash('sha256').update(cut).digest('hex') }
  assert.equal(openWindowsClientArchive(cut, truncated, '1'), undefined)
  for (const delta of [
    { schema: 2 }, { length: 1 }, { length: 2 ** 31 },
    { entries: [] }, { entries: [descriptor.entries[0], descriptor.entries[0]] },
    { entries: [null] }, { entries: [{ ...descriptor.entries[0], size: -1 }] },
  ]) assert.equal(openWindowsClientArchive(bytes, { ...descriptor, ...delta }, '1'), undefined)
})

test('only declared built-in browser scripts from a new staging tree are accepted', () => {
  const { root, add } = fixture()
  for (const ids of [[one, one], ['@magua/widget'], ['../other'], ['@user/book'], []]) {
    assert.throws(() => buildWindowsClientArchive(root, ids), /client list/)
  }
  add(one, '../private.txt', 'unused')
  assert.throws(() => buildWindowsClientArchive(root, [one]), /declaration/)
  add(one, browser, 'native', 'native')
  assert.throws(() => buildWindowsClientArchive(root, [one]), /declaration/)
  writeFileSync(join(root, 'desktop-runtime.json'), '{}')
  assert.throws(() => buildWindowsClientArchive(root, [two]), /unsealed/)
})

test('links cannot pull client bytes from another tree', () => {
  const { root } = fixture()
  const other = fixture()
  const src = join(other.root, 'node_modules', one)
  symlinkSync(src, join(root, 'node_modules', '@deepseek-ai', 'dsh-linked'), 'junction')
  assert.throws(() => buildWindowsClientArchive(root, ['@deepseek-ai/dsh-linked']), /materialized/)
  linkSync(join(root, 'node_modules', two, regular), join(root, 'link'))
  assert.throws(() => buildWindowsClientArchive(root, [two]), /materialized/)
})
