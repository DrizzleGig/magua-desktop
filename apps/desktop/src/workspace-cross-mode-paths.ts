/** Real containment checks for cross-mode copy and fixed-reference files. */
import { lstat, mkdir, realpath } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'
import type { Stats } from 'node:fs'

/** Result of walking a library-relative path without following links. */
export type ContainedPath =
  | { readonly state: 'found'; readonly path: string; readonly stats: Stats }
  | { readonly state: 'missing' }
  | { readonly state: 'invalid' }

function invalidRelative(relativePath: string): boolean {
  if (relativePath === '' || isAbsolute(relativePath)) return true
  const normalized = relativePath.replaceAll('\\', '/')
  if (normalized.startsWith('/')) return true
  return normalized.split('/').some(part => part === '' || part === '.' || part === '..')
}

/**
 * Walk a library-relative path from the real library root, refusing any
 * symbolic link, junction, or non-directory intermediate component.
 * @param root - library root.
 * @param relativePath - forward or backslash separated relative path.
 * @returns the found entry's absolute path and lstat, or missing/invalid.
 */
export async function resolveContainedPath(root: string, relativePath: string): Promise<ContainedPath> {
  if (invalidRelative(relativePath)) return { state: 'invalid' }
  let rootReal: string
  try {
    rootReal = await realpath(root)
  } catch {
    return { state: 'invalid' }
  }
  let current = rootReal
  const parts = relativePath.replaceAll('\\', '/').split('/')
  for (let index = 0; index < parts.length; index += 1) {
    current = join(current, parts[index]!)
    let stats: Stats
    try {
      stats = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { state: 'missing' }
      return { state: 'invalid' }
    }
    if (stats.isSymbolicLink()) return { state: 'invalid' }
    if (index < parts.length - 1 && !stats.isDirectory()) return { state: 'invalid' }
    if (index === parts.length - 1) return { state: 'found', path: current, stats }
  }
  return { state: 'invalid' }
}

/**
 * Ensure every segment below the library root is a real directory (never a
 * symbolic link/junction), creating missing ones. Returns the real directory.
 * @param root - library root; created recursively when absent.
 * @param segments - relative directory names to ensure in order.
 * @returns the absolute real directory path.
 */
export async function ensureContainedDirectory(root: string, segments: readonly string[]): Promise<string> {
  await mkdir(root, { recursive: true })
  let current = await realpath(root)
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..'
      || segment.includes('/') || segment.includes('\\')) {
      throw Object.assign(new Error('invalid cross-mode directory segment'), { code: 'CROSS_MODE_PATH_INVALID' })
    }
    current = join(current, segment)
    let stats: Stats
    try {
      stats = await lstat(current)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
      await mkdir(current)
      stats = await lstat(current)
    }
    if (stats.isSymbolicLink() || !stats.isDirectory()) {
      throw Object.assign(new Error('cross-mode directory must not be a symbolic link or junction'), {
        code: 'CROSS_MODE_PATH_INVALID',
      })
    }
  }
  return current
}
