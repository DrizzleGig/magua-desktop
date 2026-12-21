/** The curated Magua product surfaces stay free of upstream product branding. */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
import { findMaguaBrandResidue, findMaguaWidgetIdentityGaps } from './verify-magua-brand.ts'

it('has no user-facing DeepSeek Harness or DSH residue', () => {
  expect(findMaguaBrandResidue()).toEqual([])
})

it('reports no widget identity gap in the repository', () => {
  expect(findMaguaWidgetIdentityGaps()).toEqual([])
})

it('flags a stale reported version and a foreign update source', () => {
  const root = mkdtempSync(join(tmpdir(), 'magua-brand-'))
  try {
    mkdirSync(join(root, 'packages/magua/widget/src'), { recursive: true })
    mkdirSync(join(root, 'packages/magua/widget/assets'), { recursive: true })
    writeFileSync(join(root, 'packages/magua/widget/package.json'), JSON.stringify({ version: '0.1.0' }))
    writeFileSync(join(root, 'packages/magua/widget/src/host.js'), "return { ok: true, version: '0.4.2' }\n")
    writeFileSync(join(root, 'packages/magua/widget/assets/magua-widget.js'),
      "fetch('https://registry.npmjs.org/magua-widget/latest')\n")
    const gaps = findMaguaWidgetIdentityGaps(root)
    expect(gaps.map(gap => gap.file)).toEqual([
      'packages/magua/widget/src/host.js',
      'packages/magua/widget/assets/magua-widget.js',
    ])
    expect(gaps[0]?.why).toMatch(/stale version literal 0\.4\.2 != 0\.1\.0/u)
    expect(gaps[1]?.why).toMatch(/does not publish/u)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})
