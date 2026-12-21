#!/usr/bin/env node
/**
 * Compare every catalog entry's `version` with the npm registry's latest release.
 *
 * Default is a report: rows print and the exit code stays 0 even when a version
 * is behind. `--check` exits 1 when any entry is outdated or cannot be fetched,
 * which is the mode a scheduled workflow runs. `--write` updates the catalog and
 * revalidates it; a failed validation restores the previous file.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const DEFAULT_REGISTRY = 'https://registry.npmjs.org'
const MARKET_DIR = dirname(fileURLToPath(import.meta.url))
const CATALOG_PATH = join(MARKET_DIR, 'plugins.json')

/**
 * Resolve the latest published version of one npm package.
 * @param name - package name, scoped or plain.
 * @param registry - registry base URL without a trailing slash.
 * @param timeoutMs - abort deadline for the request.
 * @returns the latest version string.
 */
async function npmLatest(name, registry, timeoutMs) {
  const encoded = name.startsWith('@') ? name.replace('/', '%2F') : name
  const response = await fetch(`${registry}/${encoded}/latest`, {
    headers: { accept: 'application/json' },
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error(`registry returned ${response.status}`)
  const body = await response.json()
  if (typeof body?.version !== 'string' || body.version === '') throw new Error('registry response has no version')
  return body.version
}

const { values } = parseArgs({
  options: {
    check: { type: 'boolean' },
    write: { type: 'boolean' },
    json: { type: 'boolean' },
    registry: { type: 'string' },
    timeout: { type: 'string' },
    help: { type: 'boolean' },
  },
  allowPositionals: false,
})

if (values.help) {
  console.log(`Usage: node market/check-versions.mjs [--check] [--write] [--json] [--registry <url>] [--timeout <ms>]

Reports every entry whose catalog version differs from the npm registry's latest.
  --check     exit 1 when an entry is outdated or its registry lookup fails
  --write     set each outdated entry's version to the latest release and revalidate
  --json      print the rows as JSON
  --registry  registry base URL (default ${DEFAULT_REGISTRY})`)
  process.exit(0)
}
if (values.check === true && values.write === true) {
  console.error('check-versions: --check and --write are mutually exclusive')
  process.exit(2)
}
const registry = (values.registry ?? DEFAULT_REGISTRY).replace(/\/+$/u, '')
if (!/^https?:\/\//u.test(registry)) {
  console.error('check-versions: --registry must be an HTTP(S) URL')
  process.exit(2)
}
const timeoutMs = Number(values.timeout ?? '15000')
if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 120000) {
  console.error('check-versions: --timeout must be an integer from 1 to 120000')
  process.exit(2)
}

const document = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'))
const entries = Array.isArray(document) ? document : document.plugins
if (!Array.isArray(entries)) {
  console.error('check-versions: plugins.json must contain a plugins array')
  process.exit(1)
}

const rows = []
for (const entry of entries) {
  if (typeof entry?.npm !== 'string' || entry.npm.trim() === '') continue
  try {
    const latest = await npmLatest(entry.npm, registry, timeoutMs)
    rows.push({ id: entry.id, npm: entry.npm, catalog: entry.version, latest, ok: latest === entry.version })
  } catch (error) {
    rows.push({ id: entry.id, npm: entry.npm, catalog: entry.version, latest: null, ok: false, error: String(error?.message ?? error) })
  }
}

if (values.json === true) {
  console.log(JSON.stringify(rows, null, 2))
} else if (rows.length === 0) {
  console.log('check-versions: catalog has no npm entries')
} else {
  for (const row of rows) {
    const state = row.latest === null ? `lookup failed (${row.error})` : row.ok ? 'current' : `${row.catalog} -> ${row.latest}`
    console.log(`${row.id} (${row.npm}): ${state}`)
  }
  const outdated = rows.filter(row => !row.ok)
  console.log(`\n${rows.length} npm entr${rows.length === 1 ? 'y' : 'ies'}: ${outdated.length} not current`)
}

const outdated = rows.filter(row => !row.ok)
if (values.write === true && outdated.length > 0) {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
  for (const row of outdated) {
    if (row.latest === null) continue
    const entry = entries.find(candidate => candidate?.id === row.id)
    if (entry) entry.version = row.latest
  }
  if (!Array.isArray(document)) document.updated = today
  const original = readFileSync(CATALOG_PATH, 'utf8')
  writeFileSync(CATALOG_PATH, `${JSON.stringify(document, null, 2)}\n`, 'utf8')
  try {
    execFileSync(process.execPath, [join(MARKET_DIR, 'validate.mjs')], { stdio: 'inherit' })
  } catch {
    writeFileSync(CATALOG_PATH, original, 'utf8')
    console.error('check-versions: validation failed; restored plugins.json')
    process.exit(1)
  }
  console.log(`check-versions: updated ${outdated.filter(row => row.latest !== null).length} entr${outdated.length === 1 ? 'y' : 'ies'}`)
}

if (values.check === true && outdated.length > 0) {
  console.error(`check-versions: ${outdated.length} entr${outdated.length === 1 ? 'y is' : 'ies are'} not current`)
  process.exit(1)
}
