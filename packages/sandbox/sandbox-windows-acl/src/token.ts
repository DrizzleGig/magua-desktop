/**
 * Restricted-token construction: open the current process token, extract its
 * logon SID, build the well-known SIDs, and call CreateRestrictedToken with
 * the POC's restricting-SID allowlist. Every API call is checked; any failure
 * throws with the API name and the exact Win32 code — the original POC ignored
 * all of these and silently ran children with the FULL, unrestricted token.
 * @module @deepseek-ai/dsh-sandbox-windows-acl/token
 */

import { allocBytes, allocPtrSlot, allocUint32, decodePtr, decodePtrAt, decodeUint32, encodeUint32, isNullPtr, ptrAddress, throwLastError, throwWin32 } from './ffi.ts'
import type { NativePtr, Win32Bindings } from './ffi.ts'
import { buildExplicitAccess } from './acl.ts'
import * as abi from './win32-abi.ts'

/**
 * Open the current process's access token with the rights
 * CreateRestrictedToken requires (the POC's OpenProcessToken call; the token
 * handle is obtained through a real OpenProcess handle because the
 * GetCurrentProcess() pseudo-handle is not addressable through koffi).
 * @param api - the binding table.
 * @returns the opened token handle.
 */
export function openCurrentProcessToken(api: Win32Bindings): NativePtr {
  const processHandle = api.openProcess(abi.PROCESS_QUERY_INFORMATION, 0, process.pid)
  if (isNullPtr(processHandle)) throwLastError(api, 'OpenProcess', `pid ${process.pid}`)

  const tokenSlot = allocPtrSlot()
  const opened = api.openProcessToken(
    processHandle,
    abi.TOKEN_QUERY | abi.TOKEN_DUPLICATE | abi.TOKEN_ADJUST_DEFAULT | abi.TOKEN_ASSIGN_PRIMARY,
    tokenSlot,
  )
  if (opened === 0) {
    const win32Code = api.getLastError()
    api.closeHandle(processHandle) // best-effort on the error path
    throwWin32(api, 'OpenProcessToken', win32Code, `pid ${process.pid}`)
  }
  if (api.closeHandle(processHandle) === 0) throwLastError(api, 'CloseHandle', 'OpenProcess process handle')
  const token = decodePtr(tokenSlot)
  if (token === null) throwWin32(api, 'OpenProcessToken', api.getLastError(), 'null token handle')
  return token
}

/**
 * Find and copy the token's logon session SID (S-1-5-5-x-y, attribute
 * SE_GROUP_LOGON_ID). The restricted token needs it for WinSta0/desktop and
 * other per-logon objects; the POC extracts it the same way.
 * @param api - the binding table.
 * @param token - the token whose groups are scanned.
 * @returns a copied logon SID (thrown when the token carries none).
 */
export function findLogonSid(api: Win32Bindings, token: NativePtr): NativePtr {
  const neededSlot = allocUint32()
  api.getTokenInformation(token, abi.TokenGroups, null, 0, neededSlot) // expected to fail with ERROR_INSUFFICIENT_BUFFER
  const needed = decodeUint32(neededSlot)
  if (needed === 0) throwLastError(api, 'GetTokenInformation', 'TokenGroups size query')
  if (needed < abi.TOKEN_GROUPS_OFFSET) throwWin32(api, 'GetTokenInformation', api.getLastError(), `implausible TokenGroups size ${needed}`)

  const groups = Buffer.alloc(needed)
  if (api.getTokenInformation(token, abi.TokenGroups, groups, groups.length, neededSlot) === 0) {
    throwLastError(api, 'GetTokenInformation', 'TokenGroups')
  }
  const groupCount = groups.readUInt32LE(0)
  for (let index = 0; index < groupCount; index++) {
    const sidPtr = decodePtrAt(groups, abi.TOKEN_GROUPS_OFFSET + index * abi.SID_AND_ATTRIBUTES_SIZE)
    const attributes = groups.readUInt32LE(abi.TOKEN_GROUPS_OFFSET + index * abi.SID_AND_ATTRIBUTES_SIZE + 8)
    // >>> 0: JS bitwise & is signed 32-bit; SE_GROUP_LOGON_ID has bit 31 set.
    const isLogonId = ((attributes & abi.SE_GROUP_LOGON_ID) >>> 0) === (abi.SE_GROUP_LOGON_ID >>> 0)
    if (sidPtr === null || !isLogonId) continue
    const sidLength = api.getLengthSid(sidPtr)
    if (sidLength === 0) throwLastError(api, 'GetLengthSid', `logon SID group ${index}`)
    const copy = allocBytes(sidLength)
    if (api.copySid(sidLength, copy, sidPtr) === 0) throwLastError(api, 'CopySid', `logon SID group ${index}`)
    return copy
  }
  throw new Error(`CreateRestrictedToken prerequisite failed: no logon SID found among ${groupCount} token groups`)
}

/**
 * Create one well-known SID (68-byte buffer) and assert its validity.
 * @param api - the binding table.
 * @param type - the WELL_KNOWN_SID_TYPE to create.
 * @returns the created SID pointer.
 */
export function makeWellKnownSid(api: Win32Bindings, type: number): NativePtr {
  const sid = allocBytes(abi.SECURITY_MAX_SID_SIZE)
  const sizeSlot = allocUint32()
  encodeUint32(sizeSlot, abi.SECURITY_MAX_SID_SIZE)
  if (api.createWellKnownSid(type, null, sid, sizeSlot) === 0) {
    throwLastError(api, 'CreateWellKnownSid', `type ${type}`)
  }
  if (api.isValidSid(sid) === 0) throwLastError(api, 'IsValidSid', `CreateWellKnownSid type ${type}`)
  return sid
}

/**
 * Merge one full-access allow ACE for `sidPtr` into the token's DEFAULT DACL
 * — the DACL every NEW object the token holder creates (without an explicit
 * security descriptor) takes. The restricted token inherits the user's
 * default DACL verbatim, which names no restricting SID: a new anonymous pipe
 * (child stdio) therefore fails the write pass-2 check at creation
 * (ERROR_ACCESS_DENIED; Node surfaces it as spawn EPERM), breaking every
 * piped-stdio grandchild spawn. The merged ACE names a RESTRICTING SID (the
 * write SID under workspace-write, Everyone under read-only), so each new
 * object's own DACL passes pass-2 while object creation itself stays gated by
 * the parent container's DACL (files outside the granted trees remain
 * uncreatable). Fails closed: any Win32 failure throws before the spawn.
 * @param api - the binding table.
 * @param token - the restricted token to adjust (requires TOKEN_ADJUST_DEFAULT).
 * @param sidPtr - the restricting SID whose full-access ACE joins the default DACL.
 */
export function setTokenDefaultDaclGrant(api: Win32Bindings, token: NativePtr, sidPtr: NativePtr): void {
  const neededSlot = allocUint32()
  api.getTokenInformation(token, abi.TokenDefaultDacl, null, 0, neededSlot) // expected to fail with ERROR_INSUFFICIENT_BUFFER
  const needed = decodeUint32(neededSlot)
  if (needed === 0) throwLastError(api, 'GetTokenInformation', 'TokenDefaultDacl size query')
  const buffer = Buffer.alloc(needed)
  if (api.getTokenInformation(token, abi.TokenDefaultDacl, buffer, buffer.length, neededSlot) === 0) {
    throwLastError(api, 'GetTokenInformation', 'TokenDefaultDacl')
  }
  const currentDacl = decodePtrAt(buffer, 0)
  if (currentDacl === null) {
    throw new Error('setTokenDefaultDaclGrant: the token carries no default DACL to extend')
  }
  const newDaclSlot = allocPtrSlot()
  const result = api.setEntriesInAclW(
    1,
    buildExplicitAccess(sidPtr, abi.GRANT_ACCESS, abi.FILE_ALL_ACCESS),
    currentDacl,
    newDaclSlot,
  )
  if (result !== abi.ERROR_SUCCESS) throwWin32(api, 'SetEntriesInAclW', result, 'default DACL merge')
  const newDacl = decodePtr(newDaclSlot)
  if (newDacl === null) throwWin32(api, 'SetEntriesInAclW', result, 'null merged default DACL')
  // TOKEN_DEFAULT_DACL { PACL DefaultDacl; } — the struct is exactly the
  // pointer; SetTokenInformation copies the ACL before returning.
  const info = Buffer.alloc(8)
  info.writeBigUInt64LE(newDacl, 0)
  if (api.setTokenInformation(token, abi.TokenDefaultDacl, info, info.length) === 0) {
    const win32Code = api.getLastError()
    api.localFree(newDacl)
    throwWin32(api, 'SetTokenInformation', win32Code, 'TokenDefaultDacl')
  }
  api.localFree(newDacl)
}

/**
 * Lower the restricted token's integrity level to Low (S-1-16-4096), the level
 * the mandatory labels `grantWrite` applies are matched against; a token left
 * at Medium would ignore them. Requires TOKEN_ADJUST_DEFAULT on the token;
 * fails closed before any child is spawned.
 * @param api - the binding table.
 * @param token - the restricted token to lower.
 * @param lowLabelSidPtr - the Low integrity SID (S-1-16-4096).
 */
export function restrictTokenIntegrity(api: Win32Bindings, token: NativePtr, lowLabelSidPtr: NativePtr): void {
  const sidLength = api.getLengthSid(lowLabelSidPtr)
  if (sidLength === 0) throwLastError(api, 'GetLengthSid', 'Low integrity label SID')
  const info = Buffer.alloc(abi.TOKEN_MANDATORY_LABEL_SIZE + sidLength)
  info.writeBigUInt64LE(ptrAddress(lowLabelSidPtr), 0) // Label.Sid
  info.writeUInt32LE(abi.SE_GROUP_INTEGRITY, 8) // Label.Attributes
  if (api.setTokenInformation(token, abi.TokenIntegrityLevel, info, info.length) === 0) {
    throwLastError(api, 'SetTokenInformation', 'TokenIntegrityLevel (Low)')
  }
}

/** Pack `SID_AND_ATTRIBUTES[count]` (16-byte stride; Attributes stay 0). */
function buildRestrictingSids(sids: readonly NativePtr[]): Buffer {
  const buffer = Buffer.alloc(abi.SID_AND_ATTRIBUTES_SIZE * sids.length)
  sids.forEach((sid, index) => {
    buffer.writeBigUInt64LE(ptrAddress(sid), abi.SID_AND_ATTRIBUTES_SIZE * index)
  })
  return buffer
}

/**
 * Copy the token's user SID. A read-fenced token carries it in the
 * restricting list so user-profile and other per-user reads keep working;
 * the fence SID, not the user SID, is what the other workspace roots deny.
 * @param api - the binding table.
 * @param token - the token whose user SID is copied.
 * @returns a copied SID (LocalAlloc'd).
 */
export function currentUserSid(api: Win32Bindings, token: NativePtr): NativePtr {
  const neededSlot = allocUint32()
  api.getTokenInformation(token, abi.TokenUser, null, 0, neededSlot) // expected to fail with ERROR_INSUFFICIENT_BUFFER
  const needed = decodeUint32(neededSlot)
  if (needed === 0) throwLastError(api, 'GetTokenInformation', 'TokenUser size query')
  if (needed < abi.SID_AND_ATTRIBUTES_SIZE) {
    throwWin32(api, 'GetTokenInformation', api.getLastError(), `implausible TokenUser size ${needed}`)
  }
  const info = Buffer.alloc(needed)
  if (api.getTokenInformation(token, abi.TokenUser, info, info.length, neededSlot) === 0) {
    throwLastError(api, 'GetTokenInformation', 'TokenUser')
  }
  const sidPtr = decodePtrAt(info, 0)
  if (sidPtr === null) throwWin32(api, 'GetTokenInformation', api.getLastError(), 'null TokenUser SID')
  const sidLength = api.getLengthSid(sidPtr)
  if (sidLength === 0) throwLastError(api, 'GetLengthSid', 'TokenUser SID')
  const copy = allocBytes(sidLength)
  if (api.copySid(sidLength, copy, sidPtr) === 0) throwLastError(api, 'CopySid', 'TokenUser SID')
  return copy
}

/** The well-known SID packed into every restricted token's restricting list. */
export interface RestrictingSidSet {
  world: NativePtr
  /** BUILTIN\Users, required by a read-fenced token for host-wide reads. */
  users?: NativePtr
  /** The caller's user SID, required by a read-fenced token for per-user reads. */
  user?: NativePtr
}

/**
 * Create the write-restricted token with the mode-selected restricting list
 * (verified on Win11 26200, see the POC-worktree restrict-variant harness):
 *  - read-only:       [logon SID, EVERYONE]
 *  - workspace-write: [logon SID, EVERYONE, workspace SID, optional temp SID]
 *
 * A read-fenced token (`fenceSid` supplied) instead omits WRITE_RESTRICTED and
 * carries [logon SID, EVERYONE, BUILTIN\Users, user SID, …capability SIDs,
 * fence SID]. Reads then pass only where both the normal and restricting
 * lists allow, so user-profile and system reads keep working through the user
 * and Users SIDs, while another workspace's deny-all fence ACE blocks its
 * fence SID. WRITE_RESTRICTED is unnecessary in this mode because the Low
 * integrity label and the capability grants already bound writes, and the
 * fence deny covers cross-workspace writes. The fence SID has no allow ACE,
 * so its presence only subtracts access.
 *
 * The logon SID + EVERYONE keep-alive group is shared by every mode: early
 * DLL init dies with 0xC0000142 and CNG (`\Device\CNG` write trustee — pwsh
 * crashes 0xE0434352) fails without them. The write SIDs join ONLY
 * workspace-write — read-only carries no write SID, so a standing grant ACE
 * from an earlier workspace-write period (a `/permission` mode downgrade, or
 * a crash-resumed session) stays INERT under read-only: the restricting-list
 * check grants only what the list carries, keeping that workspace grant inert
 * under read-only while the unrevoked ACE keeps the re-upgrade free (the
 * grant's exact-ACE skip — no re-propagation). Authenticated Users is absent
 * from EVERY list: the WMI namespace security check fails (0x80041003), so
 * CIM is unavailable in every confined mode, and the C:\-root tree-creation
 * escape (standing `AU:(AD)` + `AU:(OI)(CI)(IO)(M)` ACEs) stays closed.
 * INTERACTIVE/LOCAL are absent too — the host's Public tree grants write to
 * INTERACTIVE, so removing it closes that escape. FAILS CLOSED: any failure
 * throws — never spawn unrestricted.
 * @param api - the binding table.
 * @param currentToken - the process token to restrict.
 * @param logonSid - the copied logon session SID.
 * @param writeSids - the distinct write SIDs forming the workspace and
 * optional temp allowlists (workspace-write only; empty under read-only).
 * @param known - the well-known SIDs entering the restricting list.
 * @param mode - selects the restricting list (workspace-write adds the capability SIDs).
 * @param fenceSid - the workspace's fence SID; supplying it selects
 * the read-fenced token shape (no WRITE_RESTRICTED, user and Users SIDs added).
 * @returns the restricted token handle.
 */
export function createRestrictedToken(
  api: Win32Bindings,
  currentToken: NativePtr,
  logonSid: NativePtr,
  writeSids: readonly NativePtr[],
  known: RestrictingSidSet,
  mode: 'read-only' | 'workspace-write',
  fenceSid?: NativePtr,
): NativePtr {
  if (mode === 'workspace-write' && writeSids.length === 0) {
    throw new Error('createRestrictedToken: workspace-write restricting list requires at least one write SID')
  }
  let restrictingSids: Buffer
  let flags = abi.DISABLE_MAX_PRIVILEGE | abi.WRITE_RESTRICTED
  if (fenceSid !== undefined) {
    if (known.users === undefined || known.user === undefined) {
      throw new Error('createRestrictedToken: read-fenced mode requires the Users and user SIDs')
    }
    flags = abi.DISABLE_MAX_PRIVILEGE
    restrictingSids = buildRestrictingSids([logonSid, known.world, known.users, known.user, ...writeSids, fenceSid])
  } else {
    restrictingSids = buildRestrictingSids(mode === 'read-only'
      ? [logonSid, known.world]
      : [logonSid, known.world, ...writeSids])
  }
  const tokenSlot = allocPtrSlot()
  const created = api.createRestrictedToken(
    currentToken,
    flags,
    0, null, // no SIDs disabled
    0, null, // no privileges deleted
    restrictingSids.length / abi.SID_AND_ATTRIBUTES_SIZE,
    restrictingSids,
    tokenSlot,
  )
  if (created === 0) throwLastError(api, 'CreateRestrictedToken', `restricting SIDs: ${restrictingSids.length / abi.SID_AND_ATTRIBUTES_SIZE}`)
  const token = decodePtr(tokenSlot)
  if (token === null) throwWin32(api, 'CreateRestrictedToken', api.getLastError(), 'null token handle')
  return token
}

/** A read-fenced restricted token plus the current user SID the IPC pipe DACL needs. */
export interface ReadFencedToken {
  /** Restricted primary token for CreateProcessAsUserW. */
  readonly token: NativePtr
  /** Current user SID (LocalAlloc'd); the caller frees it. */
  readonly userSid: NativePtr
}

/**
 * Create the Host's read-fenced token from the launcher's own process token:
 * the restricting list carries the logon SID, Everyone, Builtin\Users, the user
 * SID, and the workspace's fence SID, and WRITE_RESTRICTED is NOT set — the
 * Host must write its own profile, library, and tasks root under ordinary ACLs
 * while the siblings' deny-all fence ACEs subtract cross-workspace access.
 *
 * Unlike {@link createRestrictedToken}'s sandbox callers this does not lower the
 * integrity level or rewrite the default DACL: the Host is not a Low-integrity
 * shell and must keep creating ordinary MEDIUM objects in its own tree.
 * @param api - the binding table.
 * @param fenceSid - the workspace's fence SID (caller-owned).
 * @returns the restricted token and the user SID; both are caller-owned.
 */
export function createReadFencedToken(api: Win32Bindings, fenceSid: NativePtr): ReadFencedToken {
  const currentToken = openCurrentProcessToken(api)
  const allocations: NativePtr[] = []
  let userSid: NativePtr | undefined
  let token: NativePtr | undefined
  try {
    const worldSid = makeWellKnownSid(api, abi.WinWorldSid)
    allocations.push(worldSid)
    const usersSid = makeWellKnownSid(api, abi.WinBuiltinUsersSid)
    allocations.push(usersSid)
    userSid = currentUserSid(api, currentToken)
    allocations.push(userSid)
    const logonSid = findLogonSid(api, currentToken)
    allocations.push(logonSid)
    token = createRestrictedToken(
      api,
      currentToken,
      logonSid,
      [],
      { world: worldSid, users: usersSid, user: userSid },
      'read-only',
      fenceSid,
    )
  } catch (error) {
    const cleanup: unknown[] = []
    if (token !== undefined && api.closeHandle(token) === 0) {
      cleanup.push(new Error(`createReadFencedToken: CloseHandle(token) failed (Win32 ${String(api.getLastError())})`))
    }
    for (const sid of allocations) {
      const freed = api.localFree(sid)
      if (!isNullPtr(freed)) {
        cleanup.push(new Error(`createReadFencedToken: LocalFree(SID) failed (Win32 ${String(api.getLastError())})`))
      }
    }
    if (api.closeHandle(currentToken) === 0) {
      cleanup.push(new Error(`createReadFencedToken: CloseHandle(process token) failed (Win32 ${String(api.getLastError())})`))
    }
    if (cleanup.length > 0) throw new AggregateError([error, ...cleanup], 'createReadFencedToken failed with cleanup failures')
    throw error
  }
  // Success: the new token holds copies of every restricting SID, so only the
  // caller-owned token and user SID survive this function.
  /* v8 ignore next -- createRestrictedToken either throws above or leaves both assigned. */
  if (token === undefined || userSid === undefined) throw new Error('createReadFencedToken: token creation returned no token')
  const cleanup: unknown[] = []
  if (api.closeHandle(currentToken) === 0) {
    cleanup.push(new Error(`createReadFencedToken: CloseHandle(process token) failed (Win32 ${String(api.getLastError())})`))
  }
  for (const sid of allocations) {
    if (sid === userSid) continue
    const freed = api.localFree(sid)
    if (!isNullPtr(freed)) {
      cleanup.push(new Error(`createReadFencedToken: LocalFree(SID) failed (Win32 ${String(api.getLastError())})`))
    }
  }
  if (cleanup.length > 0) {
    api.closeHandle(token)
    const freedUser = api.localFree(userSid)
    void freedUser
    throw new AggregateError(cleanup, 'createReadFencedToken succeeded but cleanup failed')
  }
  return { token, userSid }
}

/**
 * Report whether a token's restricting list carries the given SID.
 *
 * Diagnostics and tests use this to show the exact fence a Host token holds;
 * it never participates in an access decision. The kernel applies the fence
 * through the sibling roots' deny ACEs, not through this query.
 * @param api - the binding table.
 * @param token - the token to inspect (needs TOKEN_QUERY).
 * @param sid - the `S-1-…` SID to look for.
 * @returns true when an equal SID is in the restricting list.
 */
export function tokenHasRestrictingSid(api: Win32Bindings, token: NativePtr, sid: string): boolean {
  const neededSlot = allocUint32()
  api.getTokenInformation(token, abi.TokenRestrictedSids, null, 0, neededSlot) // expected ERROR_INSUFFICIENT_BUFFER
  const needed = decodeUint32(neededSlot)
  if (needed === 0) throwLastError(api, 'GetTokenInformation', 'TokenRestrictedSids size query')
  if (needed < abi.TOKEN_GROUPS_OFFSET) {
    throwWin32(api, 'GetTokenInformation', api.getLastError(), `implausible TokenRestrictedSids size ${needed}`)
  }
  const groups = Buffer.alloc(needed)
  if (api.getTokenInformation(token, abi.TokenRestrictedSids, groups, groups.length, neededSlot) === 0) {
    throwLastError(api, 'GetTokenInformation', 'TokenRestrictedSids')
  }
  const sidSlot = allocPtrSlot()
  if (api.convertStringSidToSidW(sid, sidSlot) === 0) throwLastError(api, 'ConvertStringSidToSidW', sid)
  const expected = decodePtr(sidSlot)
  if (expected === null) throwWin32(api, 'ConvertStringSidToSidW', api.getLastError(), `null SID for ${sid}`)
  try {
    const count = groups.readUInt32LE(0)
    for (let index = 0; index < count; index++) {
      const sidPtr = decodePtrAt(groups, abi.TOKEN_GROUPS_OFFSET + index * abi.SID_AND_ATTRIBUTES_SIZE)
      if (sidPtr !== null && api.equalSid(sidPtr, expected) !== 0) return true
    }
    return false
  } finally {
    api.localFree(expected)
  }
}
