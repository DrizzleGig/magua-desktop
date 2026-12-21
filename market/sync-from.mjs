#!/usr/bin/env node
/**
 * Copy a reviewed catalog from the private magua-market index into this
 * repository's build snapshot, validating it before the old file is replaced.
 *
 * Default is a dry run. Pass --write to replace the build and runtime catalog copies.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const { values } = parseArgs({
  options: {
    from: { type: 'string' },
    write: { type: 'boolean' },
    help: { type: 'boolean' },
  },
  allowPositionals: false,
})

if (values.help) {
  console.log('Usage: node market/sync-from.mjs --from <reviewed-plugins.json> [--write]')
  process.exit(0)
}

if (typeof values.from !== 'string' || values.from.trim() === '') {
  console.error('sync-from: --from <reviewed-plugins.json> is required')
  process.exit(1)
}

const source = isAbsolute(values.from) ? values.from : resolve(process.cwd(), values.from)
const here = dirname(fileURLToPath(import.meta.url))
const catalog = join(here, 'plugins.json')

let document
try {
  document = JSON.parse(readFileSync(source, 'utf8'))
} catch (error) {
  console.error(`sync-from: cannot read ${source}: ${error instanceof Error ? error.message : String(error)}`)
  process.exit(1)
}

const entries = Array.isArray(document) ? document : document?.plugins
if (!Array.isArray(entries)) {
  console.error('sync-from: the reviewed catalog must contain a plugins array')
  process.exit(1)
}
if (!values.write) {
  console.log(`sync-from: dry run, ${entries.length} plugin entries from ${source}`)
  console.error('pass --write to replace market/plugins.json')
  process.exit(0)
}

const targets = [
  catalog,
  join(here, '..', 'packages', 'magua', 'market', 'plugins.json'),
  join(here, '..', 'packages', 'magua', 'market', 'src', 'plugins.json'),
]
const originals = new Map(targets.map(target => [target, readFileSync(target, 'utf8')]))
const body = `${JSON.stringify(document, null, 2)}\n`
for (const target of targets) writeFileSync(target, body, 'utf8')
try {
  execFileSync(process.execPath, [join(here, 'validate.mjs')], { stdio: 'inherit' })
} catch (error) {
  for (const [target, original] of originals) writeFileSync(target, original, 'utf8')
  console.error(`sync-from: validation failed; restored catalog copies (${error instanceof Error ? error.message : String(error)})`)
  process.exit(1)
}
console.log(`sync-from: replaced market and package catalogs with ${entries.length} reviewed entries`)
