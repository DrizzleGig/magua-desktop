/** Keep the workspace Host and its subprocesses out of sibling data and renderer storage. */
import { lstatSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const policy = [
  '(version 1)',
  '(allow default)',
  // Leave parent metadata visible for Node path resolution. Deny file data,
  // directory listings and mutations even for a sibling created after launch.
  '(deny file-read-data file-write*',
  '  (require-all (subpath (param "MAGUA_REGISTRY"))',
  '               (require-not (subpath (param "MAGUA_OWN")))))',
].join('\n')

/** Return sandbox-exec arguments for the process that owns this profile. */
export function macWorkspaceCommand(registry: string, workspaceId: string, executable: string, args: readonly string[]) {
  if (!workspaceId || workspaceId === '.' || workspaceId === '..' || basename(workspaceId) !== workspaceId) {
    throw new Error('Magua: invalid Mac workspace id')
  }
  const root = realpathSync.native(registry)
  const parent = join(root, 'workspaces')
  const own = join(parent, workspaceId)
  for (const directory of [parent, own]) {
    if (!lstatSync(directory).isDirectory() || realpathSync.native(directory) !== directory) {
      throw new Error('Magua: invalid Mac workspace directory')
    }
  }
  if (dirname(own) !== parent) throw new Error('Magua: unexpected Mac workspace path')
  // Paths are parameters, never interpolated into the sandbox expression.
  return {
    executable: '/usr/bin/sandbox-exec',
    args: ['-D', 'MAGUA_REGISTRY=' + root, '-D', 'MAGUA_OWN=' + own, '-p', policy, executable, ...args],
  }
}
