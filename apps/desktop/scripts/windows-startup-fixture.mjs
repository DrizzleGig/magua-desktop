/** Reproduce Windows runtime reads with an isolated Electron test fixture, without an installer. */
import { createHash } from 'node:crypto'
import { existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, statSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { Readable } from 'node:stream'
import { setTimeout as delay } from 'node:timers/promises'

// Use the archive writer already used by our desktop builder.
const tools = createRequire(import.meta.url)
const asar = createRequire(tools.resolve('app-builder-lib'))('@electron/asar')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const prefix = 'node_modules/@deepseek-ai/dsh-desktop-host/lib/index.js'

/** Return a plain file from the materialized test copy, never a live package or junction. */
function input(root, name) {
  if (typeof name !== 'string' || !/^(?:package\.json|pnpm-workspace\.yaml|desktop-runtime\.json|node_modules\/.+)$/.test(name) ||
      /[:\\\x00-\x1f]/.test(name) || name.split('/').some(part => !part || /[ .]$/.test(part))) {
    throw new Error('Invalid runtime fixture path')
  }
  const file = resolve(root, name)
  if (!file.startsWith(root + sep) || realpathSync(file) !== file) throw new Error('Expected a materialized file inside the fixture')
  const stat = lstatSync(file)
  if (!stat.isFile() || stat.nlink !== 1) throw new Error('Runtime fixture contains a linked or non-file input')
  return { file, stat }
}

/**
 * Build only the enumerated files in a new scratch directory. The caller supplies an
 * already materialized test snapshot. No author settings, live profiles or install paths.
 * @param {string} source - Flat, isolated Desktop runtime fixture.
 * @param {Iterable<string>} paths - Explicit runtime-relative paths using forward slashes.
 * @param {string} destination - New directory under an existing scratch parent.
 * @returns Sizes and byte fingerprints for the timing report.
 */
export async function prepareWindowsStartupFixture(source, paths, destination) {
  const root = resolve(source)
  const target = resolve(destination)
  if (realpathSync(root) !== root || realpathSync(dirname(target)) !== dirname(target) ||
      existsSync(target) || target === root || target.startsWith(root + sep)) {
    throw new Error('Expected a new, separate startup fixture directory')
  }
  const names = [...paths].sort()
  if (!names.includes('package.json') || !names.includes(prefix) ||
      new Set(names.map(name => name.toLowerCase())).size !== names.length) {
    throw new Error('Incomplete or duplicate fixture paths')
  }
  const meta = JSON.parse(readFileSync(input(root, 'package.json').file, 'utf8'))
  if (meta.name !== '@deepseek-ai/dsh-desktop-runtime' || meta.private !== true) throw new Error('Expected a desktop runtime')
  const items = names.map(name => ({ name, ...input(root, name) }))
  // The archive writer requests each file multiple times. Keep a bounded snapshot
  // for small QA runtimes. Larger inputs continue to stream one file at a time.
  const buffered = items.reduce((size, item) => size + item.stat.size, 0) <= 96 * 1024 * 1024
  const contents = new Map()
  if (buffered) {
    const queue = items.values()
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (const { file } of queue) contents.set(file, await readFile(file))
    }))
  }
  const bytes = file => contents.get(file) ?? readFileSync(file)
  const streams = []
  const checks = []
  const dirs = new Set()
  const snapshot = createHash('sha256')
  let packedBytes = 0
  let total = 0
  function directory(path) {
    if (path === '.' || dirs.has(path)) return
    directory(dirname(path))
    dirs.add(path)
    streams.push({ type: 'directory', path, unpacked: false })
  }
  for (const { name, file, stat } of items) {
    const path = join('dsh', relative(root, file))
    const unpacked = /\.(?:node|exe|dll)$/i.test(path)
    const hash = digest(bytes(file))
    checks.push({ path, hash })
    snapshot.update(JSON.stringify([name, hash]))
    directory(dirname(path))
    if (!unpacked) packedBytes += stat.size
    total += stat.size
    streams.push({ type: 'file', path, stat, unpacked, streamGenerator: () => Readable.from([bytes(file)]) })
  }
  mkdirSync(target)
  const archive = join(target, 'app.asar')
  await asar.createPackageFromStreams(archive, streams)
  try {
    // The writer may resolve while the last filesystem write is still pending.
    const expected = 8 + asar.getRawHeader(archive).headerSize + packedBytes
    for (let n = 0; n < 100 && statSync(archive).size < expected; n++) await delay(20)
    if (statSync(archive).size !== expected) throw new Error('Incomplete startup fixture archive')
    for (const { path, hash } of checks) {
      if (digest(asar.extractFile(archive, path)) !== hash) throw new Error('Startup fixture byte mismatch for ' + path)
    }
    return { files: names.length, total, snapshot: snapshot.digest('hex'), archive: digest(readFileSync(archive)) }
  } finally {
    asar.uncache(archive)
  }
}
