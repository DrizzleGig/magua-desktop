import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const marketDir = fileURLToPath(new URL('.', import.meta.url))
const submit = join(marketDir, 'submit.mjs')
const catalog = join(marketDir, 'plugins.json')
const base = ['--name', '测试插件', '--description', '用于验证收录 CLI 的测试条目，不会写入真实目录。', '--version', '0.1.0',
  '--author', 'Tester', '--license', 'MIT', '--repo', 'https://github.com/example/magua-submit-test',
  '--tarball', 'https://example.com/magua-submit-test.tgz', '--category', '工具', '--permission', 'files:read']

function hash() {
  return createHash('sha256').update(readFileSync(catalog)).digest('hex')
}

/** Copy the submit CLI, validator, and one catalog into a throwaway market directory. */
function marketCopy(document) {
  const directory = mkdtempSync(join(tmpdir(), 'magua-market-submit-'))
  for (const name of ['submit.mjs', 'validate.mjs']) copyFileSync(join(marketDir, name), join(directory, name))
  writeFileSync(join(directory, 'plugins.json'), `${JSON.stringify(document, null, 2)}\n`, 'utf8')
  return directory
}

test('dry run prints a pending entry and leaves the catalog unchanged', () => {
  const before = hash()
  const output = execFileSync(process.execPath, [submit, '--id', 'magua-submit-dry-test', ...base], { encoding: 'utf8' })
  const entry = JSON.parse(output)
  assert.equal(entry.id, 'magua-submit-dry-test')
  assert.equal(entry.review.status, 'pending')
  assert.deepEqual(entry.permissions, ['files:read'])
  assert.deepEqual(entry.category, ['工具'])
  assert.equal(hash(), before)
})

test('rejects an id that is not Magua-owned', () => {
  assert.throws(
    () => execFileSync(process.execPath, [submit, '--id', 'dsh-novel-persona', ...base], { encoding: 'utf8', stdio: 'pipe' }),
    /--id must match magua-<kebab-case>/u,
  )
})

test('rejects a duplicate id', () => {
  const directory = marketCopy({ name: 'test', updated: '2026-12-10', plugins: [{ id: 'magua-submit-dup-test', name: 'existing' }] })
  try {
    assert.throws(
      () => execFileSync(process.execPath, [join(directory, 'submit.mjs'), '--id', 'magua-submit-dup-test', ...base], { encoding: 'utf8', stdio: 'pipe' }),
      /duplicate id: magua-submit-dup-test/u,
    )
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})

test('--write appends the reviewed entry and validates the catalog', () => {
  const directory = marketCopy({ name: 'test', updated: '2026-12-10', plugins: [] })
  try {
    const before = JSON.parse(readFileSync(join(directory, 'plugins.json'), 'utf8')).plugins.length
    execFileSync(process.execPath, [join(directory, 'submit.mjs'), '--id', 'magua-submit-write-test', ...base, '--write'], {
      encoding: 'utf8',
    })
    const document = JSON.parse(readFileSync(join(directory, 'plugins.json'), 'utf8'))
    assert.equal(document.plugins.length, before + 1)
    assert.equal(document.plugins.at(-1).id, 'magua-submit-write-test')
    assert.equal(document.plugins.at(-1).review.status, 'pending')
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
