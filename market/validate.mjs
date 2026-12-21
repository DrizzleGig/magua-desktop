import { readFileSync } from 'node:fs'

const PERMISSIONS = new Set(['files:read', 'files:write', 'network', 'shell', 'computer', 'browser', 'model'])
const STATUSES = new Set(['pending', 'approved', 'rejected', 'revoked'])
const document = JSON.parse(readFileSync(new URL('./plugins.json', import.meta.url), 'utf8'))
const entries = Array.isArray(document) ? document : document.plugins
if (!Array.isArray(entries)) {
  console.error('plugins.json must be a catalog document with a plugins array')
  process.exit(1)
}
const errors = []
const ids = new Set()
const semver = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/u
const range = /^(?:>=|<|>|<=|\^|~|=)?\s*\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\s+.*)?$/u
/** Market ids are Magua-owned: every entry is published for Magua and named `magua-<kebab-case>`. */
const idFormat = /^magua-[a-z0-9]+(?:-[a-z0-9]+)*$/u
for (const [index, entry] of entries.entries()) {
  const at = `entry ${index} (${entry?.id ?? 'no id'})`
  if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) { errors.push(`${at}: not an object`); continue }
  if (typeof entry.id !== 'string' || entry.id.length === 0) errors.push(`${at}: id required`)
  else if (!idFormat.test(entry.id)) errors.push(`${at}: id must be magua-<kebab-case>`)
  else if (ids.has(entry.id)) errors.push(`${at}: duplicate id`)
  else ids.add(entry.id)
  if (typeof entry.name !== 'string' || entry.name.length === 0) errors.push(`${at}: name required`)
  if (typeof entry.description !== 'string' || entry.description.length < 8) errors.push(`${at}: description too short`)
  if (typeof entry.version !== 'string' || !semver.test(entry.version)) errors.push(`${at}: version must be semver`)
  if (typeof entry.author !== 'string' || entry.author.length === 0) errors.push(`${at}: author required`)
  if (typeof entry.license !== 'string' || entry.license.length === 0) errors.push(`${at}: license required`)
  if (typeof entry.magua !== 'string' || !range.test(entry.magua)) errors.push(`${at}: magua range invalid`)
  if (typeof entry.repo !== 'string' || !/^https:\/\//u.test(entry.repo)) errors.push(`${at}: repo must be HTTPS`)
  if (typeof entry.npm !== 'string' && typeof entry.tarball !== 'string') errors.push(`${at}: npm or tarball required`)
  if (typeof entry.tarball === 'string' && entry.tarball.trim() === '') errors.push(`${at}: empty tarball must be omitted`)
  // The market card and detail pane read `url`; `repo` alone renders an entry the client hides.
  if (typeof entry.url !== 'string' || !/^https:\/\//u.test(entry.url)) errors.push(`${at}: url must be HTTPS`)
  if (entry.icon !== undefined && typeof entry.icon !== 'string') errors.push(`${at}: icon must be a string`)
  if (typeof entry.icon === 'string' && entry.icon.trim() !== '' && !/^https:\/\//u.test(entry.icon)) {
    errors.push(`${at}: icon must be HTTPS`)
  }
  if (entry.screenshots !== undefined) {
    if (!Array.isArray(entry.screenshots)) errors.push(`${at}: screenshots must be an array`)
    else for (const shot of entry.screenshots) if (typeof shot !== 'string' || !/^https:\/\//u.test(shot)) errors.push(`${at}: screenshots must be HTTPS`)
  }
  const categories = Array.isArray(entry.category) ? entry.category : Array.isArray(entry.categories) ? entry.categories : []
  if (categories.length === 0) errors.push(`${at}: category required`)
  if (!Array.isArray(entry.permissions)) errors.push(`${at}: permissions must be an array`)
  else for (const permission of entry.permissions) if (!PERMISSIONS.has(permission)) errors.push(`${at}: unknown permission ${permission}`)
  if (typeof entry.review !== 'object' || entry.review === null || !STATUSES.has(entry.review.status)) errors.push(`${at}: review.status invalid`)
  if (entry.review?.status === 'approved' && (typeof entry.review.reviewer !== 'string' || entry.review.reviewer.length === 0)) {
    errors.push(`${at}: approved entry needs reviewer`)
  }
  // Approval requires the artwork the details pane shows; empty placeholders cannot be approved.
  if (entry.review?.status === 'approved' && (typeof entry.icon !== 'string' || entry.icon.trim() === '')) {
    errors.push(`${at}: approved entry needs icon`)
  }
  if (entry.review?.status === 'approved' && (!Array.isArray(entry.screenshots) || entry.screenshots.length === 0)) {
    errors.push(`${at}: approved entry needs screenshots`)
  }
}
if (errors.length > 0) {
  console.error(errors.join('\n'))
  process.exit(1)
}
console.log(`Magua market index OK: ${entries.length} entries`)
