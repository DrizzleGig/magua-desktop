/** Windows build helper for sealed, built-in web modules. Never inspect a user's profile. */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, readFileSync, realpathSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib'

const limit = 32 * 1024 * 1024
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const allowed = name => typeof name === 'string' && /^(?:@deepseek-ai\/dsh-[a-z0-9-]+|@magua\/ui)$/.test(name)
const entryPoint = value => value === './lib/client.js' || value === './lib/client.browser.js'

function readStagedFile(file, remaining) {
  const info = lstatSync(file)
  if (!info.isFile() || info.nlink !== 1 || realpathSync(file) !== file || info.size > remaining) {
    throw new Error('Expected a local, materialized Windows client file within the archive budget')
  }
  const bytes = readFileSync(file)
  if (bytes.length !== info.size) throw new Error('Windows client changed during staging')
  return bytes
}

/**
 * Build an optional archive in memory before runtime inventory. Only a caller-provided
 * list of built-in client modules may be included. Keep original modules for fallback.
 * @param {string} runtime - Fresh Windows staging directory.
 * @param {Iterable<string>} names - Built-in clients in the boot graph.
 * @returns The compressed payload and its descriptor to bind to the runtime inventory.
 */
export function buildWindowsClientArchive(runtime, names) {
  const root = resolve(runtime)
  const manifest = folder => JSON.parse(readStagedFile(join(folder, 'package.json'), 1024 * 1024).toString('utf8'))
  const meta = manifest(root)
  if (meta.name !== '@deepseek-ai/dsh-desktop-runtime' || meta.private !== true ||
      typeof meta.version !== 'string' || !meta.version || existsSync(join(root, 'desktop-runtime.json'))) {
    throw new Error('Expected an unsealed desktop runtime')
  }
  const ids = Array.from(names).sort()
  if (!ids.length || !ids.every(allowed) || new Set(ids).size !== ids.length) throw new Error('Invalid built-in client list')
  const entries = []
  const parts = []
  let length = 0
  for (const name of ids) {
    const dir = join(root, 'node_modules', name)
    const pkg = manifest(dir)
    const target = pkg.exports?.['./client']
    const entry = typeof target === 'string' ? target : target?.default
    if (pkg.name !== name || typeof pkg.version !== 'string' || !pkg.version ||
        pkg.dsh?.client?.platform !== 'web' || !entryPoint(entry)) {
      throw new Error('Unexpected Windows client declaration for ' + name)
    }
    const buffer = readStagedFile(join(dir, entry), limit - length)
    if (!buffer.length) throw new Error('Empty Windows client script')
    entries.push({ name, version: pkg.version, entry, size: buffer.length })
    parts.push(buffer)
    length += buffer.length
  }
  const bytes = brotliCompressSync(Buffer.concat(parts, length), {
    params: { [constants.BROTLI_PARAM_QUALITY]: 4 },
  })
  return { bytes, descriptor: { schema: 1, runtimeVersion: meta.version, sha256: digest(bytes), length, entries } }
}

/**
 * Decode only against an independently verified descriptor for this release.
 * A missing or invalid archive must leave the ordinary module reader in control.
 * @param {Buffer} bytes - Compressed archive bytes.
 * @param {object} descriptor - Trusted metadata from the same sealed runtime.
 * @param {string} version - Expected embedded runtime version.
 * @returns A lookup for exact client declarations, or undefined for the original file path.
 */
export function openWindowsClientArchive(bytes, descriptor, version) {
  if (descriptor?.schema !== 1 || !version || descriptor.runtimeVersion !== version ||
      !Buffer.isBuffer(bytes) || bytes.length > limit || !Number.isSafeInteger(descriptor.length) ||
      descriptor.length <= 0 || descriptor.length > limit || !Array.isArray(descriptor.entries) ||
      digest(bytes) !== descriptor.sha256) return
  let body
  try {
    body = brotliDecompressSync(bytes, { maxOutputLength: descriptor.length })
  } catch {
    return
  }
  if (body.length !== descriptor.length) return
  const files = new Map()
  let offset = 0
  for (const row of descriptor.entries) {
    if (!allowed(row?.name) || files.has(row.name) || !entryPoint(row.entry) ||
        typeof row.version !== 'string' || !row.version || !Number.isSafeInteger(row.size) ||
        row.size <= 0 || row.size > body.length - offset) return
    files.set(row.name, { ...row, buffer: body.subarray(offset, offset + row.size) })
    offset += row.size
  }
  if (offset !== body.length) return
  return (name, packageVersion, entry) => {
    const file = files.get(name)
    if (file && file.version === packageVersion && file.entry === entry) return file.buffer
  }
}
