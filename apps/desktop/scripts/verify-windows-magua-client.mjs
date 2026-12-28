/** Run on an unpacked Windows test build before starting Electron.
 * node apps/desktop/scripts/verify-windows-magua-client.mjs <app.asar> <desktop-lib>
 * Inspects compiled files without executing them or touching application profiles.
 */
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createRequire, isBuiltin } from 'node:module'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import ts from 'typescript'

const require = createRequire(import.meta.url)
const asar = createRequire(require.resolve('app-builder-lib'))('@electron/asar')
const digest = bytes => createHash('sha256').update(bytes).digest('hex')
const channel = 'magua:windows-writing-position'

export function checkRenderer(source) {
  const file = ts.createSourceFile('client.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS)
  if (file.parseDiagnostics.length) throw new Error('Cannot parse @magua/ui client.js')
  const dependencies = new Set()
  function visit(node) {
    let specifier
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier
    if (ts.isCallExpression(node) &&
      (node.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      specifier = node.arguments[0]
    }
    if (specifier && ts.isStringLiteralLike(specifier)) dependencies.add(specifier.text)
    ts.forEachChild(node, visit)
  }
  visit(file)
  const bad = [...dependencies].filter(name => isBuiltin(name) || name.startsWith('node:') || name === 'electron')
  if (bad.length) throw new Error('Host dependencies in @magua/ui client.js: ' + bad.join(', '))
  if (!dependencies.has('react')) throw new Error('Expected the desktop React client in @magua/ui')
  return [...dependencies].sort()
}

export function inspectWindowsClient(archive, lib) {
  const path = join('dsh', 'node_modules', '@magua', 'ui', 'lib', 'client.js')
  const client = asar.extractFile(resolve(archive), path)
  const imports = checkRenderer(client.toString('utf8'))
  const hashes = { client: digest(client) }
  for (const name of ['main.js', 'preload-app.cjs']) {
    const data = lib === '--packaged' ? asar.extractFile(resolve(archive), join('lib', name)) : readFileSync(join(lib, name))
    if (!data.includes(channel)) throw new Error('Missing Windows writing position channel in ' + name)
    hashes[name] = digest(data)
  }
  return { imports, hashes }
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const [, , archive, lib] = process.argv
  if (!archive || !lib) throw new Error('Expected the runtime app.asar path and desktop lib directory')
  console.log(JSON.stringify(inspectWindowsClient(archive, lib)))
}
