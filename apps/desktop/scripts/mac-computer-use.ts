/** Assemble the release-named helper into an isolated runtime. Signed builds
 * consume the previously staged notarized app and never replace its signature. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Resolve an architecture-specific helper receipt without accepting arbitrary paths.
 * @param directory - Provider's native/bin/darwin-<arch> directory.
 * @returns The selected helper bundle.
 */
export function macHelperBundle(directory: string): string {
  const record: unknown = JSON.parse(readFileSync(join(directory, 'current.json'), 'utf8'))
  if (!record || typeof record !== 'object' || !('bundle' in record) ||
    typeof record.bundle !== 'string' || !/^[0-9a-f]{64}$/u.test(record.bundle)) {
    throw new Error('Magua: invalid Mac computer-use build receipt')
  }
  return join(directory, record.bundle, 'DSH Computer Use.app')
}

/**
 * Build from this checkout for ad-hoc previews and verify both native executables.
 * @param runtime - Isolated DSH runtime after dependency materialization.
 * @param scratch - Private build directory for Swift and the screen capture helper.
 * @param arch - Selected Electron architecture.
 * @param unsigned - True only for an ad-hoc preview.
 */
export function prepareMacComputerUse(runtime: string, scratch: string, arch: string, unsigned: boolean): void {
  if (process.platform !== 'darwin' || (arch !== 'arm64' && arch !== 'x64')) throw new Error('Magua: expected a Mac target')
  const cpu = arch === 'arm64' ? 'arm64' : 'x86_64'
  const provider = join(runtime, 'node_modules/@deepseek-ai/dsh-cua-macos')
  const output = join(provider, 'native/bin', 'darwin-' + arch)
  if (!existsSync(join(provider, 'package.json'))) throw new Error('Magua: Mac computer-use provider missing')
  if (unsigned) {
    const script = join(import.meta.dirname, '../../../packages/computer-use/cua-macos/native/build_app.py')
    execFileSync('/usr/bin/xcrun', ['python3', script, '--arch', cpu, '--scratch-path', join(scratch, 'mac-computer-use'),
      '--output-directory', output], { stdio: 'inherit', timeout: 900_000 })
  }
  const app = macHelperBundle(output)
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app])
  for (const path of ['MacOS/dsh-cua-native', 'Helpers/dsh-app-cast-helper']) {
    // Xcode 26 consumes every argument after -verify_arch as an architecture.
    execFileSync('/usr/bin/lipo', [join(app, 'Contents', path), '-verify_arch', cpu])
  }
}
