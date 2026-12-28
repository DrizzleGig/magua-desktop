/** Collapse private, always-loaded JS dependencies only in a fresh Windows staging tree. */
import { existsSync, lstatSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'

// Audited entry points only. Leave transports, process-wide module resolution,
// dynamically imported providers and every plugin entry at their original paths.
const targets = [
  ['execa', '10.0.1', 'index.js', 'esm'],
  ['diff', '9.0.0', 'libesm/index.js', 'esm'],
  ['@mixmark-io/domino', '2.2.0', 'lib/index.js', 'cjs'],
  ['@opentelemetry/api', '1.9.1', 'build/src/index.js', 'cjs'],
  ['@opentelemetry/core', '2.11.0', 'build/src/index.js', 'cjs'],
  ['@opentelemetry/sdk-logs', '0.222.0', 'build/src/index.js', 'cjs'],
  ['@opentelemetry/sdk-metrics', '2.11.0', 'build/src/index.js', 'cjs'],
  ['@opentelemetry/otlp-transformer', '0.222.0', 'build/src/index.js', 'cjs'],
  ['zod', '4.6.6', 'v4/locales/index.js', 'esm'],
]

const manifest = path => JSON.parse(readFileSync(join(path, 'package.json'), 'utf8'))

/**
 * Run after copying dependencies and before inventory, smoke tests or signing.
 * Keep original deep imports, maps and licenses in place. Never rewrite the source
 * package store, an installed runtime or a link back to the development tree.
 * @param {string} runtime New materialized desktop runtime directory.
 * @returns {Promise<Array<{name: string, entry: string, inputs: number}>>} Entries actually bundled.
 */
export async function bundleWindowsStartup(runtime) {
  const root = realpathSync(resolve(runtime))
  const meta = manifest(root)
  if (meta.name !== '@deepseek-ai/dsh-desktop-runtime' || meta.private !== true ||
      existsSync(join(root, 'desktop-runtime.json'))) throw new Error('Expected an unsealed desktop build tree')

  // Reuse Magua's build tool only during packaging. Never load a tool from a staged dependency.
  const tools = createRequire(new URL('../../../packages/magua/ui/package.json', import.meta.url))
  const { build, version } = tools('esbuild')
  if (version !== '0.28.2') return []
  const changed = []
  for (const [name, pinned, entry, format] of targets) {
    const folder = join(root, 'node_modules', name)
    const target = join(folder, entry)
    if (!existsSync(target) || !existsSync(join(folder, 'package.json'))) continue
    if (realpathSync(target) !== target || !lstatSync(target).isFile() || lstatSync(target).nlink !== 1) {
      throw new Error('Expected a copied Windows dependency: ' + name)
    }
    const pkg = manifest(folder)
    if (pkg.name !== name || pkg.version !== pinned) continue
    const result = await build({
      absWorkingDir: folder, entryPoints: [entry], write: false, metafile: true,
      bundle: true, packages: 'external', platform: 'node', target: 'node24', format,
      legalComments: 'inline', logLevel: 'silent',
      // Locale modules share Zod core with the application. Keep its singleton imports.
      external: name === 'zod' ? ['../core/*', './v4/core/*'] : [],
    })
    const inputs = Object.entries(result.metafile.inputs)
    const text = result.outputFiles[0]?.text
    if (!text || result.warnings.length || result.outputFiles.length !== 1 || inputs.length < 2 ||
        /\b(?:__filename|__dirname)\b|import\.meta\b/u.test(text) ||
        inputs.some(([file, info]) => file.startsWith('../') || file.includes('node_modules/') ||
          (name === 'zod' && !file.startsWith('v4/locales/')) ||
          info.imports.some(item => item.kind === 'dynamic-import'))) continue

    const temporary = join(dirname(target), '.magua-startup.tmp')
    writeFileSync(temporary, text, { flag: 'wx' })
    renameSync(temporary, target)
    changed.push({ name, entry, inputs: inputs.length })
  }
  return changed
}
