import { fileURLToPath } from 'node:url'
import { loadExtra } from '../packages/magua/market/src/upstream/catalogs.js'

const file = fileURLToPath(new URL('./plugins.json', import.meta.url))
const result = await loadExtra({ id: 'magua', kind: 'user', label: 'Magua', file, headers: {} }, { fresh: true })
const empty = result.info.status === 'empty' || result.registry.plugins.length === 0
if (result.info.status !== 'ok' && !empty) {
  console.error(JSON.stringify(result.info, null, 2))
  process.exit(1)
}
const names = result.registry.plugins.map(plugin => plugin.name)
const expected = empty ? 0 : names.length
if (result.info.count !== expected || names.length !== expected) {
  console.error(`expected ${String(expected)} plugins, got ${String(result.info.count)}`)
  process.exit(1)
}
console.log(empty ? 'Magua catalog loads: empty index (0 plugins)' : `Magua catalog loads: ${names.join(', ')}`)
