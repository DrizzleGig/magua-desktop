/** Windows build tests use an unsealed disposable dependency copy only. */
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { pathToFileURL } from 'node:url'
import { bundleWindowsStartup } from '../scripts/windows-startup-bundles.mjs'

function fixture(version = '10.0.1') {
  const dir = mkdtempSync(join(tmpdir(), 'magua-win-startup-'))
  const pkg = join(dir, 'node_modules', 'execa')
  mkdirSync(pkg, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: '@deepseek-ai/dsh-desktop-runtime', private: true }))
  writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'execa', version, type: 'module' }))
  const entry = join(pkg, 'index.js')
  const leaf = join(pkg, 'convert.js')
  writeFileSync(leaf, '/*! Fixture license */\nexport function convert(value) { return "第" + value + "章" }\n')
  return { dir, pkg, entry, leaf }
}

test('Windows staging combines static dependencies without changing the public module or a deep file', async () => {
  const { dir, entry, leaf } = fixture()
  writeFileSync(entry, 'export { convert } from "./convert.js"\n')
  const original = readFileSync(leaf)
  const result = await bundleWindowsStartup(dir)
  assert.deepEqual(result, [{ name: 'execa', entry: 'index.js', inputs: 2 }])
  const content = readFileSync(entry, 'utf8')
  assert.match(content, /Fixture license/)
  assert.doesNotMatch(content, /from ["']\.\/convert\.js/)
  assert.equal((await import(pathToFileURL(entry).href)).convert(5), '第5章')
  assert.deepEqual(readFileSync(leaf), original)
  assert.deepEqual(await bundleWindowsStartup(dir), [])
})

test('unreviewed versions, lazy modules and file-relative code remain unchanged', async () => {
  for (const [version, body] of [
    ['11.0.0', 'export { convert } from "./convert.js"'],
    ['10.0.1', 'export const later = () => import("./convert.js")'],
    ['10.0.1', 'export { convert } from "./convert.js"; export const here = import.meta.url'],
  ]) {
    const { dir, entry } = fixture(version)
    writeFileSync(entry, body)
    assert.deepEqual(await bundleWindowsStartup(dir), [])
    assert.equal(readFileSync(entry, 'utf8'), body)
  }
})

test('a sealed runtime, an unrelated tree and a package junction are never written', async () => {
  const original = fixture()
  const body = 'export { convert } from "./convert.js"'
  writeFileSync(original.entry, body)
  writeFileSync(join(original.dir, 'desktop-runtime.json'), '{}')
  await assert.rejects(bundleWindowsStartup(original.dir), /unsealed/)
  await assert.rejects(bundleWindowsStartup(original.pkg), /unsealed/)
  const { dir } = fixture()
  const links = join(dir, 'node_modules', '@mixmark-io', 'domino')
  mkdirSync(links, { recursive: true })
  symlinkSync(original.pkg, join(links, 'lib'), 'junction')
  writeFileSync(join(links, 'package.json'), JSON.stringify({ name: '@mixmark-io/domino', version: '2.2.0' }))
  await assert.rejects(bundleWindowsStartup(dir), /copied Windows dependency/)
  assert.equal(readFileSync(original.entry, 'utf8'), body)
  assert.equal(existsSync(join(original.pkg, '.magua-startup.tmp')), false)
})

test('Zod locales still use the core instance loaded by the workspace', async () => {
  const { dir } = fixture()
  const zod = join(dir, 'node_modules', 'zod')
  const locale = join(zod, 'v4', 'locales')
  const core = join(zod, 'v4', 'core', 'key.js')
  mkdirSync(locale, { recursive: true })
  mkdirSync(join(zod, 'v4', 'core'))
  writeFileSync(join(zod, 'package.json'), JSON.stringify({ name: 'zod', version: '4.6.6', type: 'module' }))
  writeFileSync(join(locale, 'index.js'), 'export { lang } from "./zh.js"')
  writeFileSync(join(locale, 'zh.js'), 'import { key } from "../core/key.js"; export function lang(){ return key }')
  writeFileSync(core, 'export const key = Symbol("core")')
  assert.deepEqual(await bundleWindowsStartup(dir), [{ name: 'zod', entry: 'v4/locales/index.js', inputs: 2 }])
  const { lang } = await import(pathToFileURL(join(locale, 'index.js')).href)
  assert.equal(lang(), (await import(pathToFileURL(core).href)).key)
})

test('a pre-existing staging file cannot be overwritten and a failed build preserves the input', async () => {
  const { dir, pkg, entry } = fixture()
  const body = 'export { convert } from "./convert.js"'
  const temp = join(pkg, '.magua-startup.tmp')
  writeFileSync(temp, 'earlier attempt')
  writeFileSync(entry, body)
  await assert.rejects(bundleWindowsStartup(dir), { code: 'EEXIST' })
  assert.equal(readFileSync(temp, 'utf8'), 'earlier attempt')
  assert.equal(readFileSync(entry, 'utf8'), body)
})
