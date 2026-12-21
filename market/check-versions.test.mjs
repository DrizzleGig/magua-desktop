import assert from 'node:assert/strict'
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const marketDir = fileURLToPath(new URL('.', import.meta.url))

function entry(id, version) {
  return {
    id, name: `条目 ${id}`, description: '用于验证版本检查脚本的测试条目。', version,
    author: 'Tester', repo: `https://github.com/example/${id}`, url: `https://github.com/example/${id}`,
    npm: id, permissions: ['files:read'], magua: '>=0.1.0 <1.0.0', license: 'MIT',
    icon: '', screenshots: [], review: { status: 'pending', reviewer: '', date: '2026-12-10' }, category: ['工具'],
  }
}

/** Serve one registry response per package name and return its base URL. */
async function registry(versions) {
  const server = createServer((request, response) => {
    const name = (request.url ?? '').split('/')[1]
    if (versions[name] === undefined) {
      response.writeHead(404, { 'content-type': 'application/json' }).end('{"error":"not found"}')
      return
    }
    response.writeHead(200, { 'content-type': 'application/json' })
      .end(JSON.stringify({ name, version: versions[name] }))
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return { url: `http://127.0.0.1:${port}`, close: () => new Promise(resolve => server.close(resolve)) }
}

/** Copy the script, validator, and one catalog into a throwaway market directory. */
function marketCopy(document) {
  const directory = mkdtempSync(join(tmpdir(), 'magua-market-versions-'))
  for (const name of ['check-versions.mjs', 'validate.mjs']) copyFileSync(join(marketDir, name), join(directory, name))
  writeFileSync(join(directory, 'plugins.json'), `${JSON.stringify(document, null, 2)}\n`, 'utf8')
  return directory
}

/** Run the script without blocking the test process, which serves the registry. */
function run(directory, args) {
  return new Promise(resolve => {
    const child = spawn(process.execPath, [join(directory, 'check-versions.mjs'), ...args], { stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8').on('data', chunk => { stdout += chunk })
    child.stderr.setEncoding('utf8').on('data', chunk => { stderr += chunk })
    child.on('close', status => resolve({ status, stdout, stderr }))
  })
}

test('reports the catalog in the repository without failing on an empty index', () => {
  const result = spawnSync(process.execPath, [join(marketDir, 'check-versions.mjs')], { encoding: 'utf8' })
  assert.equal(result.status, 0, result.stderr)
  assert.match(result.stdout, /catalog has no npm entries/u)
})

test('reports, fails on, and writes the latest npm versions', async () => {
  const server = await registry({ 'magua-check-current': '1.2.3', 'magua-check-stale': '2.0.0' })
  const directory = marketCopy({
    name: 'test', updated: '2026-12-10',
    plugins: [
      entry('magua-check-current', '1.2.3'),
      entry('magua-check-stale', '1.0.0'),
      { ...entry('magua-check-tarball', '0.1.0'), npm: undefined, tarball: 'https://example.com/x.tgz' },
    ],
  })
  try {
    const report = await run(directory, ['--registry', server.url, '--json'])
    assert.equal(report.status, 0, report.stderr)
    const rows = JSON.parse(report.stdout)
    assert.equal(rows.length, 2)
    assert.equal(rows.find(row => row.id === 'magua-check-stale').ok, false)
    assert.equal(rows.find(row => row.id === 'magua-check-current').ok, true)

    const check = await run(directory, ['--registry', server.url, '--check'])
    assert.equal(check.status, 1)
    assert.match(check.stderr, /1 entry is not current/u)

    const write = await run(directory, ['--registry', server.url, '--write'])
    assert.equal(write.status, 0, write.stderr)
    const document = JSON.parse(readFileSync(join(directory, 'plugins.json'), 'utf8'))
    assert.equal(document.plugins.find(item => item.id === 'magua-check-stale').version, '2.0.0')
    assert.equal(document.plugins.find(item => item.id === 'magua-check-current').version, '1.2.3')

    const after = await run(directory, ['--registry', server.url, '--check'])
    assert.equal(after.status, 0, after.stderr)
  } finally {
    rmSync(directory, { recursive: true, force: true })
    await server.close()
  }
})

test('rejects --check with --write', async () => {
  const directory = marketCopy({ name: 'test', updated: '2026-12-10', plugins: [] })
  try {
    const result = await run(directory, ['--check', '--write'])
    assert.equal(result.status, 2)
    assert.match(result.stderr, /mutually exclusive/u)
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
})
