/** Fail when a user-facing Magua surface regains upstream product branding. */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const UPSTREAM = 'packages/magua/market/src/upstream'
const INSTALLER = 'apps/desktop/installer'
const FILES = [
  'apps/desktop/src/locale.ts',
  'packages/magua/ui/src/client/locales.ts',
  'packages/bundle/web-app/src/index.ts',
  'packages/magua/market/vendor/client/client.js',
  ...readdirSync(join(ROOT, UPSTREAM)).filter(name => name.endsWith('.js')).map(name => join(UPSTREAM, name)),
  ...readdirSync(join(ROOT, INSTALLER, 'locales')).filter(name => name.endsWith('.json')).map(name => join(INSTALLER, 'locales', name)),
  ...readdirSync(join(ROOT, INSTALLER)).filter(name => name.endsWith('.h')).map(name => join(INSTALLER, name)),
]
const FORBIDDEN = /DeepSeek Harness|\bDSH\b/g
const WIDGET_HOST = 'packages/magua/widget/src/host.js'
const WIDGET_CLIENT = 'packages/magua/widget/assets/magua-widget.js'
const WIDGET_PACKAGE = 'packages/magua/widget/package.json'

/** One line that still carries upstream branding. */
export interface MaguaBrandResidue {
  readonly file: string
  readonly line: number
  readonly text: string
}

/** One place where the widget presents an identity Magua does not own. */
export interface MaguaWidgetIdentityGap {
  readonly file: string
  readonly line: number
  readonly text: string
  readonly why: string
}

/**
 * Scan the curated user-facing files for upstream product names.
 * @param root - repository root, overridable by tests.
 * @returns every matching line, empty when the gate passes.
 */
export function findMaguaBrandResidue(root = ROOT): MaguaBrandResidue[] {
  const residues: MaguaBrandResidue[] = []
  for (const file of FILES) {
    const lines = readFileSync(join(root, file), 'utf8').split(/\r?\n/u)
    for (const [index, text] of lines.entries()) {
      if (FORBIDDEN.test(text)) residues.push({ file, line: index + 1, text: text.trim() })
      FORBIDDEN.lastIndex = 0
    }
  }
  return residues
}

/**
 * Sources Magua does not own: the widget's update check must never ask a registry for a package
 * name Magua has not published, because a squatter could answer with its own version.
 */
const FOREIGN_UPDATE = new RegExp(
  '(?:registry\\.npmjs\\.org|registry\\.npmmirror\\.com|cdn\\.jsdelivr\\.net/npm|unpkg\\.com)/magua-widget'
  + '|npm view magua-widget',
  'u',
)

/**
 * Check the widget fork's user-visible identity: every reported version literal equals the package
 * version, and the update check never queries an npm package name Magua does not publish.
 * @param root - repository root, overridable by tests.
 * @returns every gap, empty when the gate passes.
 */
export function findMaguaWidgetIdentityGaps(root = ROOT): MaguaWidgetIdentityGap[] {
  const gaps: MaguaWidgetIdentityGap[] = []
  const version = String(JSON.parse(readFileSync(join(root, WIDGET_PACKAGE), 'utf8')).version)
  for (const file of [WIDGET_HOST, WIDGET_CLIENT]) {
    for (const [index, text] of readFileSync(join(root, file), 'utf8').split(/\r?\n/u).entries()) {
      for (const match of text.matchAll(/version: '([\d.]+)'/gu)) {
        if (match[1] !== version) gaps.push({ file, line: index + 1, text: text.trim(), why: `stale version literal ${match[1]} != ${version}` })
      }
      if (FOREIGN_UPDATE.test(text)) gaps.push({ file, line: index + 1, text: text.trim(), why: 'update check queries an npm name Magua does not publish' })
    }
  }
  return gaps
}

if (import.meta.main) {
  const residues = findMaguaBrandResidue()
  const gaps = findMaguaWidgetIdentityGaps()
  for (const residue of residues) console.error(`${residue.file}:${residue.line}: ${residue.text}`)
  for (const gap of gaps) console.error(`${gap.file}:${gap.line}: ${gap.text} (${gap.why})`)
  if (residues.length > 0 || gaps.length > 0) {
    console.error(`magua brand: ${residues.length} residue line(s), ${gaps.length} widget identity gap(s)`)
    process.exit(1)
  }
  console.log('magua brand: no user-facing DeepSeek Harness/DSH residue, no foreign widget update source')
}
