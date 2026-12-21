/** Containment test for the tray's explicit cross-workspace read. */
import { isAbsolute, relative, resolve, sep } from 'node:path'

/**
 * @param root - absolute workspace library root.
 * @param path - absolute candidate path.
 * @param platform - platform whose case and separator rules apply.
 * @returns whether `path` is a regular descendant of `root`, not the root itself.
 */
export function pathInsideRoot(root: string, path: string, platform: NodeJS.Platform = process.platform): boolean {
  const rel = relative(resolve(root), resolve(path))
  const normalized = platform === 'win32' ? rel.toLowerCase() : rel
  if (normalized === '' || normalized === '..' || normalized.startsWith(`..${sep}`) || isAbsolute(normalized)) return false
  return true
}
