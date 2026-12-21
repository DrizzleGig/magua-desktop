import assert from 'node:assert/strict'
import test from 'node:test'
import { planMerge } from './merge-pr.mjs'

const options = { base: 'main', allowedFiles: ['plugins.json'], skipChecks: false }

function pr(overrides = {}) {
  return {
    number: 12, title: 'Add magua-example', state: 'OPEN', isDraft: false, mergeable: 'MERGEABLE',
    baseRefName: 'main', headRefName: 'feat/magua-example', files: [{ path: 'plugins.json' }],
    ...overrides,
  }
}

const green = [{ name: 'validate', state: 'SUCCESS' }]

test('accepts a reviewed catalog-only PR with passing checks', () => {
  assert.deepEqual(planMerge(pr(), options, green), [])
})

test('refuses a PR that touches anything but the catalog', () => {
  const problems = planMerge(pr({ files: [{ path: 'plugins.json' }, { path: 'validate.mjs' }] }), options, green)
  assert.equal(problems.length, 1)
  assert.match(problems[0], /changes validate\.mjs/u)
})

test('refuses a closed, draft, unmergeable, or non-main PR', () => {
  assert.match(planMerge(pr({ state: 'CLOSED' }), options, green)[0], /not OPEN/u)
  assert.match(planMerge(pr({ isDraft: true }), options, green)[0], /draft/u)
  assert.match(planMerge(pr({ mergeable: 'CONFLICTING' }), options, green)[0], /not mergeable/u)
  assert.match(planMerge(pr({ baseRefName: 'release' }), options, green)[0], /targets release/u)
})

test('refuses failing, missing, or empty checks unless they are skipped', () => {
  assert.match(planMerge(pr(), options, [{ name: 'validate', state: 'FAILURE' }])[0], /validate is FAILURE/u)
  assert.match(planMerge(pr(), options, [])[0], /has no checks/u)
  assert.deepEqual(planMerge(pr(), { ...options, skipChecks: true }, undefined), [])
  assert.deepEqual(planMerge(pr(), options, [{ name: 'validate', state: 'SKIPPED' }]), [])
})
