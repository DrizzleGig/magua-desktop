import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const validator = fileURLToPath(new URL('./validate.mjs', import.meta.url))

const base = {
  id: 'magua-validate-test',
  name: '校验测试条目',
  description: '用于验证市场目录 validator 的测试条目。',
  version: '0.1.0',
  author: 'Tester',
  repo: 'https://github.com/example/magua-validate-test',
  url: 'https://github.com/example/magua-validate-test',
  npm: 'magua-validate-test',
  permissions: ['files:read'],
  category: ['工具'],
  license: 'MIT',
  magua: '>=0.1.0 <1.0.0',
  review: { status: 'pending', reviewer: '', date: '2026-12-10' },
}

/** Validate one synthetic entry in a throwaway directory holding a copy of the validator. */
function run(entry) {
  const directory = mkdtempSync(join(tmpdir(), 'magua-market-validate-'))
  try {
    copyFileSync(validator, join(directory, 'validate.mjs'))
    writeFileSync(join(directory, 'plugins.json'), JSON.stringify({ plugins: [entry] }))
    return spawnSync(process.execPath, [join(directory, 'validate.mjs')], { encoding: 'utf8' })
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

test('keeps accepting the catalog in the repository', () => {
  const result = spawnSync(process.execPath, [validator], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /Magua market index OK: 0 entries/u)
})

test('accepts a pending entry without artwork', () => {
  const result = run(base)
  assert.equal(result.status, 0, result.stderr)
})

test('rejects an entry missing the url the market card reads', () => {
  const { url: _url, ...withoutUrl } = base
  const missing = run(withoutUrl)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /url must be HTTPS/u)
  const insecure = run({ ...base, url: 'http://example.com/magua' })
  assert.equal(insecure.status, 1)
  assert.match(insecure.stderr, /url must be HTTPS/u)
})

test('requires icon and screenshots before approval', () => {
  const approved = { ...base, review: { status: 'approved', reviewer: 'reviewer', date: '2026-12-10' } }
  const missing = run(approved)
  assert.equal(missing.status, 1)
  assert.match(missing.stderr, /approved entry needs icon/u)
  assert.match(missing.stderr, /approved entry needs screenshots/u)
  const complete = run({
    ...approved,
    icon: 'https://example.com/icon.svg',
    screenshots: ['https://example.com/shot.png'],
  })
  assert.equal(complete.status, 0, complete.stderr)
})

test('rejects an id that is not Magua-owned', () => {
  const foreign = run({ ...base, id: 'dsh-novel-persona' })
  assert.equal(foreign.status, 1)
  assert.match(foreign.stderr, /id must be magua-<kebab-case>/u)
  const camel = run({ ...base, id: 'magua-Nov', })
  assert.equal(camel.status, 1)
  assert.match(camel.stderr, /id must be magua-<kebab-case>/u)
})

test('rejects non-HTTPS artwork on any entry', () => {
  const result = run({ ...base, icon: 'http://example.com/icon.svg', screenshots: ['http://example.com/shot.png'] })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /icon must be HTTPS/u)
  assert.match(result.stderr, /screenshots must be HTTPS/u)
})
