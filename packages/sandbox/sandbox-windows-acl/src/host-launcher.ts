/**
 * Restricted-token launcher for the Magua Desktop Host.
 *
 * Desktop spawns this entry with Node's ordinary IPC channel and piped
 * stdout/stderr. The launcher turns the inherited fd-3 IPC handle into a
 * protected pipe, creates a read-fenced restricted token carrying the
 * workspace's fence SID, and re-creates the Host under that token in
 * a kill-on-close Job, inheriting the standard streams and the same IPC
 * descriptor. The Host therefore runs with the fence SID in its restricting
 * list while Node's `process.send` keeps working unchanged.
 *
 * The launcher stays alive for the Host's whole lifetime because it owns the
 * Job handle: terminating the launcher closes the Job, which terminates the
 * Host. It mirrors the Host's exit code and never spawns the Host with the
 * caller's unrestricted token — every failure prints the
 * `magua-host-launch:` signature and exits 127.
 *
 * Stable argv contract:
 *   [node, host-launcher.js, '--fence-sid', <own fence SID>,
 *    '--deny-fence-sid', <foreign fence SID>..., '--', <command>, <args>...]
 *
 * The IPC channel is always the fourth stdio entry (`spawn(..., stdio:
 * ['ignore', 'pipe', 'pipe', 'ipc'])`), so its CRT descriptor is 3. The
 * launcher duplicates that handle, applies the pipe DACL, disconnects its own
 * Node channel (so the two processes never read the same pipe), and gives the
 * duplicate to the Host at descriptor 3 with `NODE_CHANNEL_FD=3`.
 * @module @deepseek-ai/dsh-sandbox-windows-acl/host-launcher
 */

import { closeHandleChecked } from '@deepseek-ai/dsh-win32-process'

import { buildExplicitAccess } from './acl.ts'
import { allocPtrSlot, decodePtr, decodeUint8At, decodeUint32At, isInvalidHandle, isNullPtr, sameSidAt, throwLastError, throwWin32, win32 } from './ffi.ts'
import type { NativePtr, Win32Bindings } from './ffi.ts'
import { spawnSandboxedInherited, waitForExit } from './spawn.ts'
import { createReadFencedToken, tokenHasRestrictingSid } from './token.ts'
import * as abi from './win32-abi.ts'

const LAUNCHER_SIGNATURE = 'magua-host-launch'
const LAUNCHER_FAILURE_EXIT = 127
/** The descriptor Node's IPC channel occupies for a four-entry stdio array. */
const IPC_FILE_DESCRIPTOR = 3
const FILE_TYPE_PIPE = 3
const NUL_DEVICE = 'NUL'

class LauncherFailure extends Error {}

/** Print the launcher-failure signature line and unwind. */
function fail(detail: string): never {
  process.stderr.write(`${LAUNCHER_SIGNATURE}: ${detail}\n`)
  throw new LauncherFailure(detail)
}

/** Parsed launcher argv. */
export interface HostLauncherOptions {
  /** The launching workspace's own fence SID. */
  readonly fenceSid: string
  /** Every other workspace's fence SID; the IPC pipe DACL denies them. */
  readonly deniedFenceSids: readonly string[]
  /** Host executable (Electron in Node mode). */
  readonly command: string
  /** Host argv. */
  readonly args: readonly string[]
  /** Host working directory. */
  readonly cwd: string
}

/**
 * Parse the launcher's argv contract.
 * @param raw - argv after the script path.
 * @returns the parsed launch configuration.
 * @throws when an option is missing, duplicated, or unknown.
 */
export function parseHostLauncherArgs(raw: readonly string[]): HostLauncherOptions {
  let fenceSid: string | undefined
  const deniedFenceSids: string[] = []
  let index = 0
  for (; index < raw.length; index++) {
    const token = raw[index]
    if (token === '--') { index++; break }
    const value = raw[index + 1]
    if (value === undefined) fail(`missing value after ${token}`)
    index++
    switch (token) {
      case '--fence-sid':
        if (fenceSid !== undefined) fail('--fence-sid is declared twice')
        fenceSid = value
        break
      case '--deny-fence-sid':
        deniedFenceSids.push(value)
        break
      default:
        fail(`unknown argument: ${token}`)
    }
  }
  if (fenceSid === undefined) fail('missing --fence-sid')
  if (deniedFenceSids.includes(fenceSid)) fail('--deny-fence-sid must not name the launcher workspace')
  const command = raw[index]
  if (command === undefined) fail('missing command after --')
  return { fenceSid, deniedFenceSids, command, args: raw.slice(index + 1), cwd: process.cwd() }
}

/**
 * Parse one SDDL SID string into a LocalAlloc'd native SID.
 * @param api - binding table.
 * @param sid - `S-1-…` string.
 * @returns the native SID, freed by the caller.
 */
function parseSid(api: Win32Bindings, sid: string): NativePtr {
  const slot = allocPtrSlot()
  if (api.convertStringSidToSidW(sid, slot) === 0) throwLastError(api, 'ConvertStringSidToSidW', sid)
  const parsed = decodePtr(slot)
  if (parsed === null) throwWin32(api, 'ConvertStringSidToSidW', api.getLastError(), `null SID for ${sid}`)
  return parsed
}

/** Free a native SID, recording a cleanup failure without masking the original error. */
function freeSid(api: Win32Bindings, sid: NativePtr | undefined, label: string, failures: unknown[]): void {
  if (sid === undefined) return
  try {
    if (!isNullPtr(api.localFree(sid))) throwLastError(api, 'LocalFree', label)
  } catch (error) {
    failures.push(error)
  }
}

/**
 * Replace the IPC pipe's DACL with a protected one and verify the result:
 * the current user keeps full access, and every FOREIGN workspace's fence SID
 * is denied.
 *
 * A restricted token's deny ACEs match its restricting SIDs as well as its
 * normal SIDs, while allow ACEs match only normal SIDs — so the foreign Hosts
 * that carry their own fence SID in the restricting list are exactly the
 * processes this DACL turns away, and the launching Host (own fence only) is
 * not denied. The ACL must be protected: an inherited ACE could otherwise
 * re-admit a caller the explicit DACL does not name.
 *
 * Fails closed: a pipe whose DACL does not read back as the intended
 * allow/deny set is not handed to a Host.
 * @param api - binding table.
 * @param handle - the inherited IPC channel handle whose pipe DACL is replaced.
 * @param userSid - the current user SID allowed full access.
 * @param deniedFenceSids - parsed foreign fence SIDs.
 */
export function protectWorkspaceIpcPipe(
  api: Win32Bindings,
  handle: NativePtr,
  userSid: NativePtr,
  deniedFenceSids: readonly NativePtr[],
): void {
  const entries = [
    buildExplicitAccess(userSid, abi.GRANT_ACCESS, abi.FILE_ALL_ACCESS, 0),
    ...deniedFenceSids.map(sid => buildExplicitAccess(sid, abi.DENY_ACCESS, abi.FILE_ALL_ACCESS, 0)),
  ]
  const packed = Buffer.concat(entries)
  const aclSlot = allocPtrSlot()
  try {
    const result = api.setEntriesInAclW(entries.length, packed, null, aclSlot)
    if (result !== abi.ERROR_SUCCESS) throwWin32(api, 'SetEntriesInAclW', result, 'IPC pipe DACL')
    const acl = decodePtr(aclSlot)
    if (acl === null) throwWin32(api, 'SetEntriesInAclW', result, 'null IPC pipe DACL')
    const applied = api.setSecurityInfo(
      handle,
      abi.SE_KERNEL_OBJECT,
      abi.DACL_SECURITY_INFORMATION + abi.PROTECTED_DACL_SECURITY_INFORMATION,
      null, null, acl, null,
    )
    if (applied !== abi.ERROR_SUCCESS) throwWin32(api, 'SetSecurityInfo', applied, 'IPC pipe DACL')
  } finally {
    const allocated = decodePtr(aclSlot)
    // The DACL was applied or the call already failed; a LocalFree failure is
    // a diagnostic, not a reason to keep the promise after the Host started.
    if (allocated !== null && !isNullPtr(api.localFree(allocated))) {
      process.stderr.write(`${LAUNCHER_SIGNATURE}: LocalFree failed for the IPC pipe DACL\n`)
    }
  }
  readBackWorkspaceIpcPipe(api, handle, userSid, deniedFenceSids)
}

/**
 * Read the pipe DACL back and assert it carries exactly the intended ACEs in
 * order: allow current user FULL, then one deny FULL per foreign fence SID.
 * @param api - binding table.
 * @param handle - the IPC channel handle.
 * @param userSid - the current user SID allowed full access.
 * @param deniedFenceSids - parsed foreign fence SIDs.
 */
function readBackWorkspaceIpcPipe(
  api: Win32Bindings,
  handle: NativePtr,
  userSid: NativePtr,
  deniedFenceSids: readonly NativePtr[],
): void {
  const aclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const result = api.getSecurityInfo(
    handle, abi.SE_KERNEL_OBJECT, abi.DACL_SECURITY_INFORMATION,
    null, null, aclSlot, null, descriptorSlot,
  )
  if (result !== abi.ERROR_SUCCESS) throwWin32(api, 'GetSecurityInfo', result, 'IPC pipe DACL read-back')
  const acl = decodePtr(aclSlot)
  const descriptor = decodePtr(descriptorSlot)
  if (acl === null || descriptor === null) throw new Error('IPC pipe DACL read-back returned a null ACL')
  try {
    const information = Buffer.alloc(abi.ACL_SIZE_INFORMATION_SIZE)
    if (api.getAclInformation(acl, information, information.length, abi.AclSizeInformation) === 0) {
      throwLastError(api, 'GetAclInformation', 'IPC pipe DACL')
    }
    const count = information.readUInt32LE(0)
    if (count !== 1 + deniedFenceSids.length) {
      throw new Error(`IPC pipe DACL read-back has ${String(count)} ACE(s), expected ${String(1 + deniedFenceSids.length)}`)
    }
    // SetEntriesInAclW reorders entries into canonical form (deny ACEs first,
    // and the array is applied in reverse), so verify the set, not positions.
    const seen = new Array<boolean>(count).fill(false)
    const claim = (expectedType: number, expectedSid: NativePtr, label: string): void => {
      for (let index = 0; index < count; index++) {
        if (seen[index] === true) continue
        const aceSlot = allocPtrSlot()
        if (api.getAce(acl, index, aceSlot) === 0) throwLastError(api, 'GetAce', `IPC pipe ACE ${String(index)}`)
        const ace = decodePtr(aceSlot)
        if (ace === null) throw new Error(`IPC pipe ACE ${String(index)} read-back returned null`)
        if (decodeUint8At(ace, 0) !== expectedType || decodeUint32At(ace, 4) !== abi.FILE_ALL_ACCESS) continue
        if (!sameSidAt(ace, abi.ACE_SID_OFFSET, expectedSid, 0)) continue
        seen[index] = true
        return
      }
      throw new Error(`IPC pipe DACL read-back has no ${label} ACE`)
    }
    claim(abi.ACCESS_ALLOWED_ACE_TYPE, userSid, 'current-user allow')
    for (const [index, deniedSid] of deniedFenceSids.entries()) {
      claim(abi.ACCESS_DENIED_ACE_TYPE, deniedSid, `foreign-fence deny ${String(index)}`)
    }
    if (seen.some(claimed => !claimed)) {
      throw new Error('IPC pipe DACL read-back carries an unexpected ACE')
    }
  } finally {
    if (!isNullPtr(api.localFree(descriptor))) {
      process.stderr.write(`${LAUNCHER_SIGNATURE}: LocalFree failed for the IPC pipe security descriptor\n`)
    }
  }
}

/** Duplicate the inherited IPC channel handle into an inheritable handle. */
function duplicateIpcHandle(api: Win32Bindings): NativePtr {
  const source = api.uvGetOsfhandle(IPC_FILE_DESCRIPTOR)
  if (isNullPtr(source)) fail(`fd ${String(IPC_FILE_DESCRIPTOR)} carries no inherited IPC handle`)
  if (api.getFileType(source) !== FILE_TYPE_PIPE) fail(`fd ${String(IPC_FILE_DESCRIPTOR)} is not a Windows pipe`)
  const processHandle = api.openProcess(abi.PROCESS_QUERY_INFORMATION | abi.PROCESS_DUP_HANDLE, 0, process.pid)
  if (isNullPtr(processHandle)) throwLastError(api, 'OpenProcess', `pid ${process.pid}`)
  const slot = allocPtrSlot()
  try {
    if (api.duplicateHandle(processHandle, source, processHandle, slot, 0, 1, abi.DUPLICATE_SAME_ACCESS) === 0) {
      throwLastError(api, 'DuplicateHandle', 'IPC channel')
    }
    const duplicate = decodePtr(slot)
    if (duplicate === null) throwWin32(api, 'DuplicateHandle', api.getLastError(), 'null IPC channel duplicate')
    return duplicate
  } finally {
    closeHandleChecked(api, processHandle, 'launcher process handle')
  }
}

/** Resolve one of the launcher's own CRT descriptors to its inherited handle. */
function descriptorHandle(api: Win32Bindings, fileDescriptor: number, label: string): NativePtr {
  const handle = api.uvGetOsfhandle(fileDescriptor)
  if (isNullPtr(handle)) fail(`fd ${String(fileDescriptor)} (${label}) has no inherited handle`)
  return handle
}

/** Open the NUL device as the Host's stdin, since the launcher itself ignores stdin. */
function openNullInput(api: Win32Bindings): NativePtr {
  const handle = api.createFileW(
    NUL_DEVICE,
    abi.GENERIC_READ + abi.GENERIC_WRITE,
    abi.FILE_SHARE_READ | abi.FILE_SHARE_WRITE,
    null,
    abi.OPEN_EXISTING,
    0,
    null,
  )
  if (isInvalidHandle(handle)) throwLastError(api, 'CreateFileW', NUL_DEVICE)
  return handle
}

/**
 * Run one Host under a read-fenced restricted token and mirror its exit code.
 *
 * Synchronous after the binding table resolves: the launcher's only job is to
 * own the Job and token for the Host's lifetime, and a blocked thread keeps the
 * launcher from racing the Host for messages on the pipe it handed away.
 * @param options - parsed launcher argv.
 * @returns the Host's exit code.
 */
export async function launchFencedHost(options: HostLauncherOptions): Promise<number> {
  const api = await win32()
  const denied: NativePtr[] = []
  let fence: NativePtr | undefined
  let userSid: NativePtr | undefined
  let token: NativePtr | undefined
  let stdin: NativePtr | undefined
  let ipc: NativePtr | undefined
  try {
    // The fence SIDs must be valid before any handle is dispatched to the Host.
    fence = parseSid(api, options.fenceSid)
    for (const sid of options.deniedFenceSids) denied.push(parseSid(api, sid))
    const fenced = createReadFencedToken(api, fence)
    token = fenced.token
    userSid = fenced.userSid
    // Lifecycle guard: never hand the Host a token whose restricting list lost
    // the workspace fence (a silent regression would leave the Host unfenced).
    if (!tokenHasRestrictingSid(api, token, options.fenceSid)) {
      fail(`restricted token is missing the workspace fence SID ${options.fenceSid}`)
    }
    ipc = duplicateIpcHandle(api)
    protectWorkspaceIpcPipe(api, ipc, userSid, denied)
    // From here the Host is the only reader of the IPC pipe. Disconnecting
    // closes the launcher's own channel; the duplicate keeps the pipe connected
    // for the Desktop and the Host.
    if (process.connected) process.disconnect()
    process.env.NODE_CHANNEL_FD = String(IPC_FILE_DESCRIPTOR)
    stdin = openNullInput(api)
    const child = spawnSandboxedInherited(api, token, {
      command: options.command,
      args: options.args,
      cwd: options.cwd,
      stdio: {
        stdin,
        stdout: descriptorHandle(api, 1, 'stdout'),
        stderr: descriptorHandle(api, 2, 'stderr'),
        extras: [{ fileDescriptor: IPC_FILE_DESCRIPTOR, handle: ipc }],
      },
    })
    // The Host inherited its own copy; release ours so only the Host and the
    // Desktop reference the pipe.
    closeHandleChecked(api, ipc, 'launcher IPC duplicate')
    ipc = undefined
    const exitCode = waitForExit(api, child.process)
    closeHandleChecked(api, child.job, 'kill-on-close job')
    return exitCode
  } finally {
    const failures: unknown[] = []
    if (token !== undefined) {
      try { closeHandleChecked(api, token, 'restricted host token') } catch (error) { failures.push(error) }
    }
    freeSid(api, userSid, 'current user SID', failures)
    freeSid(api, fence, 'launcher fence SID', failures)
    for (const sid of denied) freeSid(api, sid, 'denied fence SID', failures)
    if (stdin !== undefined) {
      try { closeHandleChecked(api, stdin, 'NUL stdin handle') } catch (error) { failures.push(error) }
    }
    if (ipc !== undefined) {
      try { closeHandleChecked(api, ipc, 'launcher IPC duplicate') } catch (error) { failures.push(error) }
    }
    if (failures.length > 0) {
      throw new AggregateError(failures, `${LAUNCHER_SIGNATURE}: ${String(failures.length)} cleanup failure(s)`)
    }
  }
}

const launcherEntry = process.argv[1] ?? ''
if (launcherEntry.endsWith('host-launcher.js') || launcherEntry.endsWith('host-launcher.ts')) {
  try {
    const options = parseHostLauncherArgs(process.argv.slice(2))
    launchFencedHost(options).then(
      (exitCode) => { process.exitCode = exitCode },
      (error: unknown) => {
        if (!(error instanceof LauncherFailure)) {
          process.stderr.write(`${LAUNCHER_SIGNATURE}: ${error instanceof Error ? error.message : String(error)}\n`)
        }
        process.exitCode = LAUNCHER_FAILURE_EXIT
      },
    )
  } catch (error) {
    // Argument failures print their own signature line before throwing.
    if (!(error instanceof LauncherFailure)) {
      process.stderr.write(`${LAUNCHER_SIGNATURE}: ${error instanceof Error ? error.message : String(error)}\n`)
    }
    process.exitCode = LAUNCHER_FAILURE_EXIT
  }
}
