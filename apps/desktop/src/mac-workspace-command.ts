/** Keep the workspace Host and its subprocesses out of sibling data and renderer storage. */
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

/**
 * Select a partition before Chromium starts. Only an absent file or the empty
 * object written by logout represents a guest. Fail closed on truncated tickets.
 * @param file Account selector in the Mac preview's private profile.
 * @returns The selected account id, or undefined for a guest.
 */
export function macAccountId(file: string): string | undefined {
  let info
  try {
    info = lstatSync(file)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw error
  }
  if (!info.isFile() || info.size > 65536 || info.nlink !== 1) throw new Error('Invalid Mac desktop profile')
  const record: unknown = JSON.parse(readFileSync(file,'utf8'))
  if (!record || typeof record !== 'object' || Array.isArray(record)) throw new Error('Invalid Mac desktop profile')
  if (Object.keys(record).length === 0) return undefined
  if (!('uid' in record) || typeof record.uid !== 'string' ||
    !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(record.uid) ||
    !('sealed' in record) || typeof record.sealed !== 'string' || !record.sealed ||
    ('protection' in record && record.protection !== 'mac-keychain-v1')) throw new Error('Invalid Mac desktop profile')
  return record.uid
}

const policy = [
  '(version 1)',
  '(allow default)',
  // Leave parent metadata visible for Node path resolution. Deny file data,
  // directory listings and mutations even for a sibling created after launch.
  '(deny file-read-data file-write*',
  '  (require-all (require-any (subpath (param "MAGUA_REGISTRY"))',
  '                            (subpath (param "MAGUA_GUEST"))',
  '                            (subpath (param "MAGUA_ACCOUNTS")))',
  '               (require-not (subpath (param "MAGUA_OWN")))))',
].join('\n')

/** Return sandbox-exec arguments for the process that owns this profile. */
export function macWorkspaceCommand(registry: string, workspaceId: string, executable: string, args: readonly string[],
  appData?: string) {
  if (!workspaceId || workspaceId === '.' || workspaceId === '..' || basename(workspaceId) !== workspaceId) {
    throw new Error('Magua: invalid Mac workspace id')
  }
  const root = realpathSync.native(registry)
  const base = appData ? realpathSync.native(appData) : undefined
  const guest = base ? join(base, 'Magua Mac 2 Preview', 'registry') : root
  const accounts = base ? join(base, 'Magua Mac 2 Preview Accounts') : root
  if (base && root !== guest && (dirname(dirname(root)) !== accounts || basename(root) !== 'registry')) {
    throw new Error('Magua: unexpected Mac account directory')
  }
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
    args: ['-D', 'MAGUA_REGISTRY=' + root, '-D', 'MAGUA_GUEST=' + guest,
      '-D', 'MAGUA_ACCOUNTS=' + accounts, '-D', 'MAGUA_OWN=' + own, '-p', policy, executable, ...args],
  }
}
