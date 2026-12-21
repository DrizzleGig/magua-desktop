#!/usr/bin/env node
/** Print the Magua market review dashboard from the private index catalog. */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const catalog = join(fileURLToPath(new URL('.', import.meta.url)), 'plugins.json')
const { values } = parseArgs({
  options: {
    status: { type: 'string' },
    json: { type: 'boolean' },
    help: { type: 'boolean' },
  },
})
if (values.help) {
  console.log('Usage: node market/review.mjs [--status pending|approved|rejected|revoked] [--json]')
  process.exit(0)
}
const STATUSES = new Set(['pending', 'approved', 'rejected', 'revoked'])
if (values.status !== undefined && !STATUSES.has(values.status)) {
  console.error(`unknown review status: ${values.status}`)
  process.exit(1)
}
const document = JSON.parse(readFileSync(catalog, 'utf8'))
const plugins = Array.isArray(document) ? document : document.plugins
const selected = values.status === undefined ? plugins : plugins.filter(plugin => plugin.review?.status === values.status)
if (values.json) {
  console.log(JSON.stringify(selected, null, 2))
  process.exit(0)
}
console.log('ID'.padEnd(24), 'STATUS'.padEnd(10), 'CATEGORY'.padEnd(12), 'VERSION'.padEnd(10), 'PERMISSIONS')
for (const plugin of selected) {
  const permissions = Array.isArray(plugin.permissions) && plugin.permissions.length > 0 ? plugin.permissions.join(',') : '-'
  console.log(
    String(plugin.id).padEnd(24),
    String(plugin.review?.status ?? 'pending').padEnd(10),
    String(plugin.categories?.[0] ?? '-').padEnd(12),
    String(plugin.version ?? '-').padEnd(10),
    permissions,
  )
}
if (values.status === undefined) {
  const counts = new Map([...STATUSES].map(status => [status, plugins.filter(plugin => (plugin.review?.status ?? 'pending') === status).length]))
  console.log(`\n${selected.length} entry(ies): ${[...counts].map(([status, count]) => `${status} ${count}`).join(' / ')}`)
} else {
  console.log(`\n${selected.length} entry(ies) with status ${values.status}`)
}
