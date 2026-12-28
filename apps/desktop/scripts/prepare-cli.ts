/** Package terminal launch scripts that reuse the installed Electron runtime. */

import { chmodSync, copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * Copy the platform launcher into the application's public command directory.
 * @param destination - Physical runtime/cli directory prepared for the application.
 * @param platform - Target Desktop operating system.
 */
export function prepareDesktopCli(destination: string, platform: 'darwin' | 'win32' | 'linux'): void {
  const bin = join(destination, 'bin')
  const source = join(import.meta.dirname, '..', 'cli')
  mkdirSync(bin, { recursive: true })
  if (platform === 'win32') {
    // Match the package being built. Never search PATH or pick another installed edition.
    const { maguaProduct } = JSON.parse(readFileSync(join(source, '..', 'package.json'), 'utf8')) as { maguaProduct?: string }
    if (maguaProduct !== 'magua.windows.desktop' && maguaProduct !== 'magua.windows.preview') {
      throw new Error('Magua: unknown Windows CLI identity')
    }
    const executable = maguaProduct === 'magua.windows.desktop' ? 'Magua Desktop.exe' : 'Magua Preview.exe'
    for (const name of ['magua.cmd', 'dsh.cmd']) {
      const template = readFileSync(join(source, name), 'utf8')
      if (!template.includes('\\Magua.exe"')) throw new Error('Magua: Windows CLI template has changed')
      writeFileSync(join(bin, name), template.replace('\\Magua.exe"', '\\' + executable + '"'))
    }
    return
  }
  const command = join(bin, 'dsh')
  copyFileSync(join(source, 'dsh'), command)
  chmodSync(command, 0o755)
}
