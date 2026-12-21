#!/usr/bin/env node
/**
 * Add one pending plugin entry to market/plugins.json.
 *
 * Default is a dry run: the entry is printed and nothing is written. Pass
 * --write to append it and run market/validate.mjs; a failed validation
 * restores the previous catalog.
 */
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const PERMISSIONS = new Set(['files:read', 'files:write', 'network', 'shell', 'computer', 'browser', 'model'])
const DEFAULT_MAGUA = '>=0.1.0 <1.0.0'
/** Market ids are Magua-owned: every entry is published for Magua and named `magua-<kebab-case>`. */
const MAGUA_ID = /^magua-[a-z0-9]+(?:-[a-z0-9]+)*$/u
const MARKET_DIR = dirname(fileURLToPath(import.meta.url))
const CATALOG_PATH = join(MARKET_DIR, 'plugins.json')

const { values } = parseArgs({
  options: {
    id: { type: 'string' },
    name: { type: 'string' },
    description: { type: 'string' },
    version: { type: 'string' },
    author: { type: 'string' },
    license: { type: 'string' },
    repo: { type: 'string' },
    npm: { type: 'string' },
    tarball: { type: 'string' },
    category: { type: 'string', multiple: true },
    permission: { type: 'string', multiple: true },
    magua: { type: 'string' },
    icon: { type: 'string' },
    screenshot: { type: 'string', multiple: true },
    write: { type: 'boolean' },
    help: { type: 'boolean' },
  },
  allowPositionals: false,
})

if (values.help) {
  console.log(`Usage: node market/submit.mjs --id magua-<kebab-case> --name <name> --repo <https-url> [options]

Required: --id, --name, --description, --repo, --author, --license, --category
The id must match magua-<kebab-case>; DSH plugin names are not accepted.
Provide --npm and/or --tarball; --version is read from npm when omitted.
Options:
  --permission <p>   repeatable; files:read|files:write|network|shell|computer|browser|model
  --magua <range>    default ${DEFAULT_MAGUA}
  --icon <url>       optional
  --screenshot <url> repeatable
  --write            append and validate; default dry run`)
  process.exit(0)
}

function fail(message) {
  console.error(`submit: ${message}`)
  process.exit(1)
}

function requireValue(name, value) {
  if (typeof value !== 'string' || value.trim() === '') fail(`--${name} is required`)
  return value.trim()
}

function normalizeRepo(value) {
  return value.replace(/^git\+/u, '').replace(/\.git$/u, '').replace(/^git:\/\//u, 'https://')
}

function splitValues(list) {
  return list.flatMap(value => value.split(',').map(item => item.trim()).filter(Boolean))
}

async function npmLatest(name) {
  const encoded = name.startsWith('@') ? name.replace('/', '%2F') : name
  const response = await fetch(`https://registry.npmjs.org/${encoded}/latest`, {
    headers: { accept: 'application/json' }, signal: AbortSignal.timeout(15000),
  })
  if (!response.ok) throw new Error(`npm registry returned ${response.status}`)
  return response.json()
}

const id = requireValue('id', values.id)
if (!MAGUA_ID.test(id)) fail(`--id must match magua-<kebab-case>, got ${id}`)
const name = requireValue('name', values.name)
let description = values.description?.trim()
let version = values.version?.trim()
let author = values.author?.trim()
let license = values.license?.trim()
let repo = values.repo?.trim()
let npm = values.npm?.trim()
let tarball = values.tarball?.trim()
let icon = values.icon?.trim() ?? ''
const screenshots = values.screenshot ?? []

if (npm !== undefined && npm !== '') {
  try {
    const meta = await npmLatest(npm)
    description ??= typeof meta.description === 'string' ? meta.description : undefined
    version ??= typeof meta.version === 'string' ? meta.version : undefined
    author ??= typeof meta.author === 'object' && meta.author !== null ? meta.author.name : meta.author
    license ??= typeof meta.license === 'string' ? meta.license : undefined
    const repository = typeof meta.repository === 'object' && meta.repository !== null ? meta.repository.url : meta.repository
    repo ??= typeof repository === 'string' ? normalizeRepo(repository) : undefined
  } catch (error) {
    console.error(`submit: npm metadata unavailable (${error instanceof Error ? error.message : String(error)}); using explicit values`)
  }
}

description = requireValue('description', description)
version = requireValue('version', version)
author = requireValue('author', author)
license = requireValue('license', license)
repo = requireValue('repo', repo)
if (!/^https:\/\//u.test(repo)) fail('--repo must be an HTTPS URL')
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u.test(version)) fail('--version must be semver')
if ((npm === undefined || npm === '') && (tarball === undefined || tarball === '')) fail('provide --npm and/or --tarball')
if (tarball !== undefined && tarball !== '' && !/^https:\/\//u.test(tarball)) fail('--tarball must be an HTTPS URL')

const categories = splitValues(values.category ?? [])
if (categories.length === 0) fail('at least one --category is required')
const permissions = [...new Set(splitValues(values.permission ?? []))]
for (const permission of permissions) {
  if (!PERMISSIONS.has(permission)) fail(`unknown permission: ${permission}`)
}
const magua = values.magua?.trim() ?? DEFAULT_MAGUA

const document = JSON.parse(readFileSync(CATALOG_PATH, 'utf8'))
const entries = Array.isArray(document) ? document : document.plugins
if (!Array.isArray(entries)) fail('plugins.json must contain a plugins array')
if (entries.some(entry => entry?.id === id)) fail(`duplicate id: ${id}`)

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai' }).format(new Date())
const entry = {
  id, name, description, version, author, repo, url: repo,
  ...(npm !== undefined && npm !== '' ? { npm } : {}),
  ...(tarball !== undefined && tarball !== '' ? { tarball } : {}),
  permissions,
  magua,
  license,
  icon,
  screenshots,
  review: { status: 'pending', reviewer: '', date: today },
  category: categories,
}

if (values.write !== true) {
  console.log(JSON.stringify(entry, null, 2))
  console.error('submit: dry run; pass --write to append and validate')
  process.exit(0)
}

const next = Array.isArray(document) ? [...entries, entry] : { ...document, plugins: [...entries, entry] }
if (!Array.isArray(next) && typeof next.updated === 'string') next.updated = today
const original = readFileSync(CATALOG_PATH, 'utf8')
writeFileSync(CATALOG_PATH, `${JSON.stringify(next, null, 2)}\n`, 'utf8')
try {
  execFileSync(process.execPath, [join(MARKET_DIR, 'validate.mjs')], { stdio: 'inherit' })
} catch (error) {
  writeFileSync(CATALOG_PATH, original, 'utf8')
  fail(`catalog validation failed; restored plugins.json (${error instanceof Error ? error.message : String(error)})`)
}
console.log(`submit: added ${id}@${version} as pending; run the review checklist before approving`)
