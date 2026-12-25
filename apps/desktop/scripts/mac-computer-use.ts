/** Assemble the release-named helper into an isolated runtime. Signed builds
 * consume the previously staged notarized app and never replace its signature. */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'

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
 * Each job owns a fresh Release build directory. SwiftPM still evaluates its
 * dependency graph when the real package asks for the helper a second time.
 * @param arch - Electron target architecture of this native job.
 * @param env - The hosted runner environment.
 * @returns A job-specific subdirectory. Never used for release signing.
 */
export function macSwiftJobPath(arch: string, env: NodeJS.ProcessEnv = process.env): string {
  const { RUNNER_TEMP: temp, GITHUB_SHA: commit, GITHUB_RUN_ID: run, GITHUB_RUN_ATTEMPT: attempt } = env
  if (env.GITHUB_ACTIONS !== 'true' || env.GITHUB_REPOSITORY !== 'DrizzleGig/magua-desktop' ||
      !temp || !isAbsolute(temp) || !commit || !/^[0-9a-f]{40}$/u.test(commit) ||
      !run || !/^[0-9]+$/u.test(run) || !attempt || !/^[0-9]+$/u.test(attempt) ||
      (arch !== 'arm64' && arch !== 'x64') || env.ARCH !== arch ||
      env.GITHUB_JOB !== (arch === 'arm64' ? 'apple-silicon' : 'intel')) {
    throw new Error('Magua: invalid Swift preflight scope')
  }
  return join(realpathSync.native(temp), `magua-swift-${run}-${attempt}-${arch}-${commit}`)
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
    const incremental = process.env.MAGUA_MAC_RECHECK_SWIFT === '1'
    const swift = incremental ? macSwiftJobPath(arch) : join(scratch, 'mac-computer-use')
    if (incremental && (process.arch !== arch || !existsSync(join(swift, 'release', 'dsh-cua-native')))) {
      throw new Error('Magua: missing same-job Swift preflight')
    }
    execFileSync('/usr/bin/xcrun', ['python3', script, '--arch', cpu, '--scratch-path', swift,
      '--output-directory', output], { stdio: 'inherit', timeout: 900_000 })
    if (incremental) writeFileSync(join(swift, 'magua-rechecked'), arch, { flag: 'wx' })
  }
  const app = macHelperBundle(output)
  execFileSync('/usr/bin/codesign', ['--verify', '--strict', '--deep', app])
  for (const path of ['MacOS/dsh-cua-native', 'Helpers/dsh-app-cast-helper']) {
    // Xcode 26 consumes every argument after -verify_arch as an architecture.
    execFileSync('/usr/bin/lipo', [join(app, 'Contents', path), '-verify_arch', cpu])
  }
}
