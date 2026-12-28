/** Exercise only disposable flat Desktop test files. */
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { prepareWindowsStartupFixture } from '../scripts/windows-startup-fixture.mjs'

function createSample() {
  const dir = mkdtempSync(join(tmpdir(), 'win-boot-check-'))
  const source = join(dir, 'flat')
  const disk = join(dir, 'archive')
  const paths = []
  function put(key, body) {
    const file = join(source, key)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, body)
    paths.push(key)
  }
  put('package.json', JSON.stringify({ name: '@deepseek-ai/dsh-desktop-runtime', private: true }))
  put('node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js', 'export const text="桥边的灯光"\n')
  put('node_modules/example/library.node', Buffer.from([0, 123, 255]))
  put('pnpm-workspace.yaml', 'packages: ["."]\n')
  return { source, disk, paths }
}

test('an archive contains the complete last file and keeps native code separate', async () => {
  const { source, disk, paths } = createSample()
  const result = await prepareWindowsStartupFixture(source, paths, disk)
  assert.equal(result.files, 4)
  assert.deepEqual(readFileSync(join(disk, 'app.asar.unpacked/dsh/node_modules/example/library.node')),
    readFileSync(join(source, 'node_modules/example/library.node')))
  const again = await prepareWindowsStartupFixture(source, paths.reverse(), disk + '-2')
  assert.deepEqual(again, result)
  await assert.rejects(prepareWindowsStartupFixture(source, paths, disk), /separate/)
})

test('nested output, unknown files, path collisions and directory links are rejected', async () => {
  const { source, disk, paths } = createSample()
  await assert.rejects(prepareWindowsStartupFixture(source, paths, join(source, 'out')), /separate/)
  for (const entry of ['notes.txt', 'node_modules/../notes.txt', 'node_modules/test:notes', 'node_modules/../package.json']) {
    await assert.rejects(prepareWindowsStartupFixture(source, [...paths, entry], disk), /Invalid/)
  }
  await assert.rejects(prepareWindowsStartupFixture(source, [...paths, 'PACKAGE.JSON'], disk), /duplicate/)
  const other = createSample()
  symlinkSync(other.source, join(source, 'node_modules/mounted'), 'junction')
  await assert.rejects(prepareWindowsStartupFixture(source, [...paths, 'node_modules/mounted/package.json'], disk), /materialized/)
})
