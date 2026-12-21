/**
 * Startup verification of the cross-workspace read fence.
 *
 * `applyWorkspaceFence` writes inheritable deny-all ACEs on a workspace root,
 * but inheritance alone proves nothing: an explicit ACE or a protected
 * (inheritance-blocked) child can still allow a sibling workspace's token to
 * read the tree. This module evaluates the real access check the kernel will
 * perform, using restricted tokens of the same shape the sibling Host carries:
 *
 *  - the workspace root must still carry the user's inheritable FullControl
 *    allow and one inheritable deny-all ACE per foreign fence SID;
 *  - the workspace's OWN fence token must read the root;
 *  - a token carrying EACH foreign fence SID must be denied FILE_GENERIC_READ
 *    on the root and on every walked child, evaluated through `AccessCheck`
 *    against the object's actual security descriptor (so explicit permissions,
 *    protected DACLs, and allow ACEs naming the fence SID are all measured, not
 *    assumed).
 *
 * The walk is bounded by object count and a wall-clock budget: this is a
 * startup audit, not a tree migration. Exhausting the budget returns
 * `coverage: 'bounded'` instead of failing a legitimate large workspace.
 * Any skipped object makes coverage `incomplete` so callers refuse to start a Host
 * while part of the tree is unverified; a proven violation always throws.
 * @module @deepseek-ai/dsh-sandbox-windows-acl/workspace-fence-verify
 */

// Use extended paths at the Win32 boundary for deep session files. Keep canonical paths for SID derivation.
import { readdirSync } from 'node:fs'
import { join, toNamespacedPath } from 'node:path'

import { grantFenceAclDeny, grantFenceDenies } from './acl.ts'
import {
  allocPtrSlot,
  decodePtr,
  decodeUint16At,
  decodeUint32At,
  decodeUint8At,
  isInvalidHandle,
  isNullPtr,
  parseSidString,
  sameSidAt,
  throwLastError,
  throwWin32,
  win32Sync,
} from './ffi.ts'
import type { NativePtr, Win32Bindings } from './ffi.ts'
import { createReadFencedToken } from './token.ts'
import * as abi from './win32-abi.ts'

/** What the walk proved about one object. */
export type FenceReadOutcome = 'allow' | 'deny' | 'unreadable'

/** One proven fence violation discovered at startup. */
export interface WorkspaceFenceViolation {
  /** Object path relative to the workspace root; `.` is the root itself. */
  readonly path: string
  /** Which invariant failed. */
  readonly reason:
    | 'root-user-allow-missing'
    | 'root-deny-missing'
    | 'root-acl-mutation-allowed'
    | 'own-fence-cannot-read'
    | 'own-fence-can-write-acl'
    | 'readable-by-foreign-fence'
  /** The foreign fence SID involved, when the violation names one. */
  readonly fenceSid?: string
}

/** Bounded startup-audit options. */
export interface WorkspaceFenceVerifyOptions {
  /** Maximum objects classified (default 20000). */
  readonly maxObjects?: number
  /** Wall-clock budget in milliseconds (default 2500). */
  readonly deadlineMs?: number
  /**
   * Add an explicit deny ACE for every foreign fence SID to an object that
   * proved readable, then re-check it. Explicit denies precede explicit allows,
   * so this closes the "explicit child allow overrides the inherited fence"
   * gap in place; repair failures still fail the audit.
   */
  readonly repair?: boolean
}

/** Result of one workspace's startup audit. */
export interface WorkspaceFenceVerificationReport {
  /** Root that was audited. */
  readonly workspaceRoot: string
  /** Objects whose DACL shape was classified. */
  readonly auditedObjects: number
  /** Objects whose real open ran (root plus every explicit/protected object). */
  readonly checkedObjects: number
  /** Objects that could not be evaluated (unreadable DACL or reparse point). */
  readonly skippedObjects: number
  /** Objects repaired with explicit deny ACEs and re-verified. */
  readonly repairedObjects: number
  /**
   * Whether the walk proved the whole tree: `bounded` stopped at the count/deadline
   * budget, and `incomplete` skipped at least one object (unreadable DACL, readdir
   * failure, or reparse point). Only `complete` may start a Host.
   */
  readonly coverage: 'complete' | 'bounded' | 'incomplete'
  /** Proven violations (empty when the audit passed). */
  readonly violations: readonly WorkspaceFenceViolation[]
}

/** Thrown when the audit proves at least one fence violation. */
export class WorkspaceFenceVerificationError extends Error {
  /** The complete audit report, including violations and coverage. */
  readonly report: WorkspaceFenceVerificationReport

  /**
   * @param report - the failed audit report.
   */
  constructor(report: WorkspaceFenceVerificationReport) {
    super(
      `workspace fence verification failed for ${report.workspaceRoot}: `
      + `${String(report.violations.length)} violation(s) after ${String(report.checkedObjects)} object(s)`,
    )
    this.name = 'WorkspaceFenceVerificationError'
    this.report = report
  }
}

/**
 * Evaluate one object's real access by impersonating a restricted token and
 * asking the kernel to open the object for `desiredAccess`. `AccessCheck`
 * requires an impersonation token and a specific descriptor format, while an
 * impersonated `CreateFileW` measures the same access decision the Host itself
 * will hit — including explicit ACEs, protected DACLs, deny precedence, and
 * sharing outcomes — with no descriptor conversion. The impersonation window is
 * one synchronous FFI block with no JavaScript yield, and `RevertToSelf` always
 * runs (a revert failure is reported, never swallowed).
 * @param api - binding table.
 * @param path - object to open.
 * @param token - restricted primary token carrying one fence SID.
 * @param desiredAccess - rights to request in the probe open.
 * @returns `allow` when the open succeeds, `deny` on ERROR_ACCESS_DENIED,
 * `unreadable` on a sharing/missing-object race that proves nothing either way.
 */
function probeOpen(
  api: Win32Bindings,
  path: string,
  token: NativePtr,
  desiredAccess: number,
): FenceReadOutcome {
  if (api.impersonateLoggedOnUser(token) === 0) throwLastError(api, 'ImpersonateLoggedOnUser', path)
  let outcome: FenceReadOutcome = 'unreadable'
  let failure: unknown
  try {
    const handle = api.createFileW(
      path.length >= 248 ? toNamespacedPath(path) : path,
      desiredAccess,
      abi.FILE_SHARE_READ | abi.FILE_SHARE_WRITE | abi.FILE_SHARE_DELETE,
      null,
      abi.OPEN_EXISTING,
      abi.FILE_FLAG_BACKUP_SEMANTICS,
      null,
    )
    const win32Code = api.getLastError()
    if (!isInvalidHandle(handle)) {
      outcome = 'allow'
      if (api.closeHandle(handle) === 0) outcome = 'unreadable'
    } else if (win32Code === abi.ERROR_ACCESS_DENIED) {
      outcome = 'deny'
    } else if (win32Code === abi.ERROR_SHARING_VIOLATION || win32Code === 2 || win32Code === 3) {
      outcome = 'unreadable'
    } else {
      throwWin32(api, 'CreateFileW', win32Code, path)
    }
  } catch (error) {
    failure = error
  } finally {
    if (api.revertToSelf() === 0) {
      const revertCode = api.getLastError()
      if (failure === undefined) {
        throwWin32(api, 'RevertToSelf', revertCode, path)
      }
      failure = new AggregateError(
        [failure, new Error(`RevertToSelf failed (Win32 ${String(revertCode)}) after ${path}`)],
        'fence access probe failed and impersonation revert failed',
      )
    }
  }
  if (failure !== undefined) throw failure
  return outcome
}

/**
 * Probe whether a restricted token can READ an object (FILE_READ_DATA and
 * attributes; directories use the list right covered by FILE_READ_DATA).
 * @param api - binding table.
 * @param path - object to open.
 * @param token - restricted primary token carrying one fence SID.
 * @returns the probe outcome.
 */
export function checkReadAccess(api: Win32Bindings, path: string, token: NativePtr): FenceReadOutcome {
  return probeOpen(api, path, token, abi.FILE_READ_DATA_AND_ATTRIBUTES)
}

/**
 * Probe whether a restricted token can REWRITE the object's DACL/owner —
 * the right that would let a Host add an explicit allow and reopen the fence.
 * @param api - binding table.
 * @param path - object to open.
 * @param token - restricted primary token (the workspace's own fence).
 * @returns the probe outcome; `allow` is the violation.
 */
export function checkAclMutationAccess(api: Win32Bindings, path: string, token: NativePtr): FenceReadOutcome {
  return probeOpen(api, path, token, abi.ACL_MUTATION_MASK)
}

/** Whether an object's DACL can override the inherited fence. */
type DaclShape = 'inherited-only' | 'explicit' | 'unreadable'

/**
 * Classify an object's DACL without opening the object's data: an
 * inheritance-only DACL (every ACE marked INHERITED_ACE, not protected) cannot
 * override the root's inherited deny — inherited denies sort before inherited
 * allows — while any explicit ACE, a protected DACL, or a NULL DACL can.
 * @param api - binding table.
 * @param path - object to classify.
 * @returns the DACL shape, or `unreadable` when the caller cannot read it.
 */
function classifyDacl(api: Win32Bindings, path: string): DaclShape {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    path.length >= 248 ? toNamespacedPath(path) : path,
    abi.SE_FILE_OBJECT,
    abi.DACL_SECURITY_INFORMATION,
    ownerSlot,
    groupSlot,
    daclSlot,
    saclSlot,
    descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) {
    if (readResult === abi.ERROR_ACCESS_DENIED) return 'unreadable'
    throwWin32(api, 'GetNamedSecurityInfoW', readResult, path)
  }
  const descriptor = decodePtr(descriptorSlot)
  if (descriptor === null) throw new Error(`GetNamedSecurityInfoW returned no descriptor for ${path}`)
  try {
    const control = decodeUint16At(descriptor, 2)
    if ((control & abi.SE_DACL_PROTECTED) !== 0) return 'explicit'
    const acl = decodePtr(daclSlot)
    if (acl === null) return 'explicit' // NULL DACL grants everyone.
    const aclSize = decodeUint16At(acl, 2)
    const aceCount = decodeUint16At(acl, 4)
    if (aclSize < abi.ACL_HEADER_SIZE || aclSize > 1_048_576) return 'explicit'
    let offset = abi.ACL_HEADER_SIZE
    for (let index = 0; index < aceCount; index++) {
      const aceSize = decodeUint16At(acl, offset + 2)
      if (aceSize < 4 || offset + aceSize > aclSize) return 'explicit'
      if ((decodeUint8At(acl, offset + 1) & abi.INHERITED_ACE) === 0) return 'explicit'
      offset += aceSize
    }
    return 'inherited-only'
  } finally {
    if (!isNullPtr(api.localFree(descriptor))) throwLastError(api, 'LocalFree', `security descriptor for ${path}`)
  }
}

/** Structural result for the workspace root's own DACL. */
interface RootDaclCheck {
  readonly userAllow: boolean
  readonly denied: readonly boolean[]
  readonly aclMutationDeny: boolean
}

/**
 * Verify the root carries the exact inheritable allow/deny shape the fence
 * writer applies: user FullControl, one foreign deny per sibling, and the
 * own-fence ACL-mutation deny. This is a cheaper diagnostic companion to the
 * impersonated probe: it names the missing entry instead of only reporting an
 * outcome.
 * @param api - binding table.
 * @param root - workspace root.
 * @param userSid - current user SID.
 * @param deniedSids - parsed foreign fence SIDs.
 * @param ownSid - parsed own fence SID.
 * @returns which entries stand.
 */
function checkRootDacl(
  api: Win32Bindings,
  root: string,
  userSid: NativePtr,
  deniedSids: readonly NativePtr[],
  ownSid: NativePtr,
): RootDaclCheck {
  const ownerSlot = allocPtrSlot()
  const groupSlot = allocPtrSlot()
  const daclSlot = allocPtrSlot()
  const saclSlot = allocPtrSlot()
  const descriptorSlot = allocPtrSlot()
  const readResult = api.getNamedSecurityInfoW(
    root.length >= 248 ? toNamespacedPath(root) : root,
    abi.SE_FILE_OBJECT,
    abi.DACL_SECURITY_INFORMATION,
    ownerSlot,
    groupSlot,
    daclSlot,
    saclSlot,
    descriptorSlot,
  )
  if (readResult !== abi.ERROR_SUCCESS) throwWin32(api, 'GetNamedSecurityInfoW', readResult, root)
  const descriptor = decodePtr(descriptorSlot)
  if (descriptor === null) throw new Error(`GetNamedSecurityInfoW returned no descriptor for ${root}`)
  try {
    const acl = decodePtr(daclSlot)
    if (acl === null) return { userAllow: false, denied: deniedSids.map(() => false), aclMutationDeny: false }
    const aclSize = decodeUint16At(acl, 2)
    const aceCount = decodeUint16At(acl, 4)
    if (aclSize < abi.ACL_HEADER_SIZE || aclSize > 1_048_576) {
      return { userAllow: false, denied: deniedSids.map(() => false), aclMutationDeny: false }
    }
    let userAllow = false
    let aclMutationDeny = false
    const denied = deniedSids.map(() => false)
    let offset = abi.ACL_HEADER_SIZE
    for (let index = 0; index < aceCount; index++) {
      const aceSize = decodeUint16At(acl, offset + 2)
      if (aceSize < 8 || offset + aceSize > aclSize) break
      const aceType = decodeUint8At(acl, offset)
      const inheritance = decodeUint8At(acl, offset + 1)
      const mask = decodeUint32At(acl, offset + 4)
      if (aceType === abi.ACCESS_DENIED_ACE_TYPE
        && inheritance === abi.SUB_CONTAINERS_AND_OBJECTS_INHERIT
        && mask === abi.ACL_MUTATION_MASK
        && sameSidAt(acl, offset + abi.ACE_SID_OFFSET, ownSid, 0)) {
        aclMutationDeny = true
      }
      if (inheritance === abi.SUB_CONTAINERS_AND_OBJECTS_INHERIT && mask === abi.FILE_ALL_ACCESS) {
        if (aceType === abi.ACCESS_ALLOWED_ACE_TYPE && sameSidAt(acl, offset + abi.ACE_SID_OFFSET, userSid, 0)) {
          userAllow = true
        } else if (aceType === abi.ACCESS_DENIED_ACE_TYPE) {
          for (let fence = 0; fence < deniedSids.length; fence++) {
            const deniedSid = deniedSids[fence]
            if (deniedSid !== undefined && sameSidAt(acl, offset + abi.ACE_SID_OFFSET, deniedSid, 0)) denied[fence] = true
          }
        }
      }
      offset += aceSize
    }
    return { userAllow, denied, aclMutationDeny }
  } finally {
    if (!isNullPtr(api.localFree(descriptor))) throwLastError(api, 'LocalFree', `security descriptor for ${root}`)
  }
}

/** Free a SID, recording the failure instead of masking the audit result. */
function freeSid(api: Win32Bindings, sid: NativePtr | undefined, failures: unknown[]): void {
  if (sid === undefined) return
  if (!isNullPtr(api.localFree(sid))) failures.push(new Error(`LocalFree(SID) failed (Win32 ${String(api.getLastError())})`))
}

/**
 * Audit one workspace root against every foreign fence SID.
 *
 * Fail-closed on any native error or proven violation; a bounded walk reports
 * the covered count instead of pretending completeness. Call this after
 * {@link applyWorkspaceFence}, before any Host starts.
 * @param workspaceRoot - canonical workspace root.
 * @param ownFenceSid - the workspace's own fence SID (own token must still read).
 * @param deniedFenceSids - every other workspace's fence SID.
 * @param options - object/deadline budget.
 * @param api - binding table (tests inject).
 * @returns the audit report when no violation was proven.
 * @throws `WorkspaceFenceVerificationError` when a violation is proven.
 */
export function verifyWorkspaceFence(
  workspaceRoot: string,
  ownFenceSid: string,
  deniedFenceSids: readonly string[],
  options: WorkspaceFenceVerifyOptions = {},
  api: Win32Bindings = win32Sync(),
): WorkspaceFenceVerificationReport {
  const maxObjects = options.maxObjects ?? 20000
  const deadlineMs = options.deadlineMs ?? 2500
  if (!Number.isSafeInteger(maxObjects) || maxObjects < 1) throw new Error('verifyWorkspaceFence: maxObjects must be a positive integer')
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1) throw new Error('verifyWorkspaceFence: deadlineMs must be a positive integer')
  const ownSid = parseSidString(api, ownFenceSid)
  const deniedSids = deniedFenceSids.map(sid => parseSidString(api, sid))
  const tokens: NativePtr[] = []
  const violations: WorkspaceFenceViolation[] = []
  let ownToken: NativePtr | undefined
  let userSid: NativePtr | undefined
  let auditedObjects = 0
  let checkedObjects = 0
  let skippedObjects = 0
  let repairedObjects = 0
  let coverage: 'complete' | 'bounded' = 'complete'
  try {
    const own = createReadFencedToken(api, ownSid)
    ownToken = own.token
    userSid = own.userSid
    const foreign: Array<{ fenceSid: string; token: NativePtr }> = []
    for (const [index, fenceSid] of deniedFenceSids.entries()) {
      const deniedSid = deniedSids[index]
      if (deniedSid === undefined) continue
      const created = createReadFencedToken(api, deniedSid)
      tokens.push(created.token)
      if (!isNullPtr(api.localFree(created.userSid))) throwLastError(api, 'LocalFree', 'foreign probe user SID')
      foreign.push({ fenceSid, token: created.token })
    }

    const repair = options.repair === true

    const rootDacl = checkRootDacl(api, workspaceRoot, userSid, deniedSids, ownSid)
    if (!rootDacl.userAllow) violations.push({ path: '.', reason: 'root-user-allow-missing' })
    const missingRootDenies = deniedSids.filter((_, index) => rootDacl.denied[index] !== true)
    if (!repair) {
      for (let index = 0; index < deniedFenceSids.length; index++) {
        if (rootDacl.denied[index] !== true) {
          const fenceSid = deniedFenceSids[index]
          if (fenceSid !== undefined) violations.push({ path: '.', reason: 'root-deny-missing', fenceSid })
        }
      }
    } else if (missingRootDenies.length > 0) {
      grantFenceDenies(api, workspaceRoot, missingRootDenies, true)
      repairedObjects++
      const repairedRoot = checkRootDacl(api, workspaceRoot, userSid, deniedSids, ownSid)
      for (let index = 0; index < deniedFenceSids.length; index++) {
        if (repairedRoot.denied[index] !== true) {
          const fenceSid = deniedFenceSids[index]
          if (fenceSid !== undefined) violations.push({ path: '.', reason: 'root-deny-missing', fenceSid })
        }
      }
    }
    if (!rootDacl.aclMutationDeny) {
      if (!repair) {
        violations.push({ path: '.', reason: 'root-acl-mutation-allowed' })
      } else {
        grantFenceAclDeny(api, workspaceRoot, ownSid, true)
        repairedObjects++
        if (!checkRootDacl(api, workspaceRoot, userSid, deniedSids, ownSid).aclMutationDeny) {
          violations.push({ path: '.', reason: 'root-acl-mutation-allowed' })
        }
      }
    }
    if (checkReadAccess(api, workspaceRoot, ownToken) !== 'allow') {
      violations.push({ path: '.', reason: 'own-fence-cannot-read' })
    }

    const started = Date.now()
    const pending: Array<{ path: string; relative: string; directory: boolean }> = [
      { path: workspaceRoot, relative: '.', directory: true },
    ]
    while (pending.length > 0) {
      const current = pending.pop()
      if (current === undefined) break
      if (auditedObjects >= maxObjects || Date.now() - started > deadlineMs) {
        coverage = 'bounded'
        break
      }
      auditedObjects++
      // Only an object whose own DACL can override the inherited deny needs the
      // expensive impersonated open. An inheritance-only DACL cannot: inherited
      // deny ACEs sort before inherited allow ACEs in the one access check.
      const shape = classifyDacl(api, current.path)
      if (shape === 'unreadable') {
        skippedObjects++
        continue
      }
      if (shape === 'explicit') {
        checkedObjects++
        let readableProbe: { fenceSid: string } | undefined
        for (const probe of foreign) {
          if (checkReadAccess(api, current.path, probe.token) === 'allow') {
            readableProbe = probe
            break
          }
        }
        if (readableProbe !== undefined) {
          if (!repair) {
            violations.push({ path: current.relative, reason: 'readable-by-foreign-fence', fenceSid: readableProbe.fenceSid })
            break
          }
          // Explicit deny ACEs precede explicit allows, so an object-local deny
          // closes an explicit/protected override the inherited deny lost to.
          grantFenceDenies(api, current.path, deniedSids, current.directory)
          repairedObjects++
          const stillReadable = foreign.some(probe => checkReadAccess(api, current.path, probe.token) === 'allow')
          if (stillReadable) {
            violations.push({ path: current.relative, reason: 'readable-by-foreign-fence', fenceSid: readableProbe.fenceSid })
            break
          }
        }
        // The Host must not be able to rewrite this object's DACL/owner; that
        // would let a live Host add an explicit allow and reopen the fence.
        if (checkAclMutationAccess(api, current.path, ownToken) === 'allow') {
          if (!repair) {
            violations.push({ path: current.relative, reason: 'own-fence-can-write-acl' })
            break
          }
          grantFenceAclDeny(api, current.path, ownSid, current.directory)
          repairedObjects++
          if (checkAclMutationAccess(api, current.path, ownToken) === 'allow') {
            violations.push({ path: current.relative, reason: 'own-fence-can-write-acl' })
            break
          }
        }
      }
      if (!current.directory) continue
      let entries: Array<{ name: string; isDirectory(): boolean; isSymbolicLink(): boolean }>
      try {
        entries = readdirSync(current.path, { withFileTypes: true })
      } catch {
        skippedObjects++
        continue
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) {
          // Never follow reparse points: a junction would move the audit
          // outside the fenced root while the probe would still evaluate the
          // target.
          skippedObjects++
          continue
        }
        pending.push({
          path: join(current.path, entry.name),
          relative: current.relative === '.' ? entry.name : `${current.relative}/${entry.name}`,
          directory: entry.isDirectory(),
        })
      }
    }

    const report: WorkspaceFenceVerificationReport = {
      workspaceRoot,
      auditedObjects,
      checkedObjects,
      skippedObjects,
      repairedObjects,
      coverage: skippedObjects > 0 ? 'incomplete' : coverage,
      violations,
    }
    if (violations.length > 0) throw new WorkspaceFenceVerificationError(report)
    return report
  } finally {
    const failures: unknown[] = []
    if (ownToken !== undefined) {
      if (api.closeHandle(ownToken) === 0) failures.push(new Error('CloseHandle(own fence token) failed'))
    }
    for (const token of tokens) {
      if (api.closeHandle(token) === 0) failures.push(new Error('CloseHandle(foreign fence token) failed'))
    }
    freeSid(api, userSid, failures)
    freeSid(api, ownSid, failures)
    for (const sid of deniedSids) freeSid(api, sid, failures)
    if (failures.length > 0) throw new AggregateError(failures, `verifyWorkspaceFence(${workspaceRoot}) cleanup failed`)
  }
}

/**
 * Audit a shared (non-workspace) directory that EVERY workspace token must be
 * denied from reading — the stable renderer-storage root. Unlike a workspace
 * root, no token is the owner: each supplied fence SID must be denied on the
 * root and on every walked child, and a readable object is repaired with an
 * explicit deny for all supplied SIDs before re-checking.
 * @param root - shared directory (renderer partitions).
 * @param fenceSids - every workspace's fence SID.
 * @param options - object/deadline budget and repair flag.
 * @param api - binding table (tests inject).
 * @returns the audit report when no violation was proven.
 * @throws `WorkspaceFenceVerificationError` when a violation is proven.
 */
export function verifyWorkspaceDeniedForAll(
  root: string,
  fenceSids: readonly string[],
  options: WorkspaceFenceVerifyOptions = {},
  api: Win32Bindings = win32Sync(),
): WorkspaceFenceVerificationReport {
  const maxObjects = options.maxObjects ?? 20000
  const deadlineMs = options.deadlineMs ?? 2500
  if (!Number.isSafeInteger(maxObjects) || maxObjects < 1) throw new Error('verifyWorkspaceDeniedForAll: maxObjects must be a positive integer')
  if (!Number.isSafeInteger(deadlineMs) || deadlineMs < 1) throw new Error('verifyWorkspaceDeniedForAll: deadlineMs must be a positive integer')
  const repair = options.repair === true
  const deniedSids = fenceSids.map(sid => parseSidString(api, sid))
  const tokens: NativePtr[] = []
  const violations: WorkspaceFenceViolation[] = []
  let auditedObjects = 0
  let checkedObjects = 0
  let skippedObjects = 0
  let repairedObjects = 0
  let coverage: 'complete' | 'bounded' = 'complete'
  try {
    for (const deniedSid of deniedSids) {
      const created = createReadFencedToken(api, deniedSid)
      tokens.push(created.token)
      if (!isNullPtr(api.localFree(created.userSid))) throwLastError(api, 'LocalFree', 'shared probe user SID')
    }
    const started = Date.now()
    const pending: Array<{ path: string; relative: string; directory: boolean }> = [
      { path: root, relative: '.', directory: true },
    ]
    while (pending.length > 0) {
      const current = pending.pop()
      if (current === undefined) break
      if (auditedObjects >= maxObjects || Date.now() - started > deadlineMs) {
        coverage = 'bounded'
        break
      }
      auditedObjects++
      const shape = classifyDacl(api, current.path)
      if (shape === 'unreadable') {
        skippedObjects++
        continue
      }
      if (shape === 'explicit') {
        checkedObjects++
        let readable = false
        for (const [index, fenceSid] of fenceSids.entries()) {
          const token = tokens[index]
          if (token === undefined) continue
          if (checkReadAccess(api, current.path, token) === 'allow') {
            readable = true
            if (!repair) {
              violations.push({ path: current.relative, reason: 'readable-by-foreign-fence', fenceSid })
              break
            }
            grantFenceDenies(api, current.path, deniedSids, current.directory)
            repairedObjects++
            if (checkReadAccess(api, current.path, token) === 'allow') {
              violations.push({ path: current.relative, reason: 'readable-by-foreign-fence', fenceSid })
              break
            }
          }
        }
        if (violations.length > 0) break
        if (readable && !repair) break
      }
      if (!current.directory) continue
      let entries: Array<{ name: string; isDirectory(): boolean; isSymbolicLink(): boolean }>
      try {
        entries = readdirSync(current.path, { withFileTypes: true })
      } catch {
        skippedObjects++
        continue
      }
      for (const entry of entries) {
        if (entry.isSymbolicLink()) {
          skippedObjects++
          continue
        }
        pending.push({
          path: join(current.path, entry.name),
          relative: current.relative === '.' ? entry.name : `${current.relative}/${entry.name}`,
          directory: entry.isDirectory(),
        })
      }
    }
    const report: WorkspaceFenceVerificationReport = {
      workspaceRoot: root,
      auditedObjects,
      checkedObjects,
      skippedObjects,
      repairedObjects,
      coverage: skippedObjects > 0 ? 'incomplete' : coverage,
      violations,
    }
    if (violations.length > 0) throw new WorkspaceFenceVerificationError(report)
    return report
  } finally {
    const failures: unknown[] = []
    for (const token of tokens) {
      if (api.closeHandle(token) === 0) failures.push(new Error('CloseHandle(shared fence token) failed'))
    }
    for (const sid of deniedSids) freeSid(api, sid, failures)
    if (failures.length > 0) throw new AggregateError(failures, `verifyWorkspaceDeniedForAll(${root}) cleanup failed`)
  }
}
