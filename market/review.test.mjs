import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import test from 'node:test'

const review = fileURLToPath(new URL('./review.mjs', import.meta.url))

test('prints review entries as JSON and filters by revoked status', () => {
  const output = execFileSync(process.execPath, [review, '--status', 'revoked', '--json'], { encoding: 'utf8' })
  assert.deepEqual(JSON.parse(output), [])
})

test('rejects an unknown review status', () => {
  const result = spawnSync(process.execPath, [review, '--status', 'unknown'], { encoding: 'utf8' })
  assert.equal(result.status, 1)
  assert.match(result.stderr, /unknown review status/u)
})
