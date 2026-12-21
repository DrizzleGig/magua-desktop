/**
 * Startup fence verification tests (real Windows ACL + AccessCheck).
 *
 * These pin the B4 gap the root-ACL check missed: an inheritance-blocked
 * (protected) child whose explicit DACL still grants the current user is
 * readable by a sibling workspace's Host, because that Host runs as the same
 * user and only the inherited deny ACE stops it. The audit must prove that
 * with the kernel's own AccessCheck and name the object.
 *
 * It also pins the fence-SID semantics: an allow ACE naming a foreign fence SID
 * does NOT grant access to a token that carries that SID only in its
 * restricting list, so the fence cannot be widened by adding an allow.
 */

import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'

import {
  WorkspaceFenceVerificationError,
  applyWorkspaceFence,
  checkAclMutationAccess,
  checkReadAccess,
  verifyWorkspaceDeniedForAll,
  verifyWorkspaceFence,
  workspaceFenceSid,
} from '../src/index.ts'
import { buildExplicitAccess } from '../src/acl.ts'
import { allocPtrSlot, decodePtr, isNullPtr, parseSidString, win32Sync } from '../src/ffi.ts'
import { createReadFencedToken, currentUserSid, openCurrentProcessToken } from '../src/token.ts'
import * as abi from '../src/win32-abi.ts'

const isWin32 = process.platform === 'win32'
const roots: string[] = []

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

interface Pair {
  readonly scratch: string
  readonly wsA: string
  readonly wsB: string
  readonly fenceA: string
  readonly fenceB: string
}

function makePair(): Pair {
  const scratch = mkdtempSync(join(tmpdir(), 'dsh-fence-verify-'))
  roots.push(scratch)
  const wsA = join(scratch, 'ws-a')
  const wsB = join(scratch, 'ws-b')
  for (const dir of [wsA, wsB]) mkdirSync(dir, { recursive: true })
  writeFileSync(join(wsA, 'secret.txt'), 'WS-A-SECRET')
  writeFileSync(join(wsB, 'secret.txt'), 'WS-B-SECRET')
  const fenceA = workspaceFenceSid(wsA)
  const fenceB = workspaceFenceSid(wsB)
  expect(applyWorkspaceFence(wsA, [fenceB], fenceA)).toBe(2)
  expect(applyWorkspaceFence(wsB, [fenceA], fenceB)).toBe(2)
  return { scratch, wsA, wsB, fenceA, fenceB }
}

/** Replace one object's DACL with `entries`, optionally block inheritance. */
function setExplicitAcl(path: string, entries: readonly Buffer[], protect: boolean): void {
  const api = win32Sync()
  const aclSlot = allocPtrSlot()
  const result = api.setEntriesInAclW(entries.length, Buffer.concat(entries), null, aclSlot)
  if (result !== abi.ERROR_SUCCESS) throw new Error(`SetEntriesInAclW failed: ${String(result)}`)
  const acl = decodePtr(aclSlot)
  if (acl === null) throw new Error('SetEntriesInAclW returned no ACL')
  try {
    const information = abi.DACL_SECURITY_INFORMATION
      + (protect ? abi.PROTECTED_DACL_SECURITY_INFORMATION : 0)
    const applied = api.setNamedSecurityInfoW(path, abi.SE_FILE_OBJECT, information, null, null, acl, null)
    if (applied !== abi.ERROR_SUCCESS) throw new Error(`SetNamedSecurityInfoW failed: ${String(applied)}`)
  } finally {
    api.localFree(acl)
  }
}

function userSidPtr() {
  const api = win32Sync()
  const token = openCurrentProcessToken(api)
  try {
    return currentUserSid(api, token)
  } finally {
    api.closeHandle(token)
  }
}

describe.skipIf(!isWin32)('workspace fence startup verification', () => {
  it('passes on a correctly fenced pair and reports the audited objects', () => {
    const pair = makePair()
    const report = verifyWorkspaceFence(pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000 })
    expect(report.violations).toEqual([])
    expect(report.repairedObjects).toBe(0)
    expect(report.coverage).toBe('complete')
    expect(report.auditedObjects).toBeGreaterThanOrEqual(2)
    expect(report.checkedObjects).toBeGreaterThanOrEqual(1)
  })

  it('marks coverage incomplete when a reparse point is skipped', () => {
    const pair = makePair()
    const link = join(pair.wsA, 'linked-sibling')
    symlinkSync(pair.wsB, link, 'junction')
    try {
      const report = verifyWorkspaceFence(pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000 })
      expect(report.violations).toEqual([])
      expect(report.skippedObjects).toBeGreaterThanOrEqual(1)
      expect(report.coverage).toBe('incomplete')
    } finally {
      rmSync(link, { force: true })
    }
  })

  it('catches an inheritance-blocked child whose explicit DACL still grants the user', () => {
    const pair = makePair()
    const protectedDirectory = join(pair.wsA, 'protected')
    mkdirSync(protectedDirectory)
    const userSid = userSidPtr()
    try {
      // Protected (inheritance blocked) but user-readable, and inheritable so
      // the child created below is readable and the test can clean it up.
      setExplicitAcl(protectedDirectory, [
        buildExplicitAccess(userSid, abi.GRANT_ACCESS, abi.FILE_ALL_ACCESS, abi.SUB_CONTAINERS_AND_OBJECTS_INHERIT),
      ], true)
    } finally {
      expect(isNullPtr(win32Sync().localFree(userSid))).toBe(true)
    }
    writeFileSync(join(protectedDirectory, 'secret.txt'), 'PROTECTED-SECRET')
    let caught: unknown
    try {
      verifyWorkspaceFence(pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000 })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceFenceVerificationError)
    const report = (caught as WorkspaceFenceVerificationError).report
    expect(report.violations).toContainEqual({
      path: 'protected',
      reason: 'readable-by-foreign-fence',
      fenceSid: pair.fenceB,
    })

    const repaired = verifyWorkspaceFence(
      pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000, repair: true },
    )
    expect(repaired.violations).toEqual([])
    expect(repaired.repairedObjects).toBeGreaterThanOrEqual(1)
  })

  it('repairs an object whose explicit allow names a foreign fence SID, then re-verifies', () => {
    const pair = makePair()
    const foreignAllow = join(pair.wsA, 'fence-allow')
    mkdirSync(foreignAllow)
    writeFileSync(join(foreignAllow, 'secret.txt'), 'EXPLICIT-ALLOW')
    const fenceBPtr = parseSidString(win32Sync(), pair.fenceB)
    try {
      // An explicit allow for the foreign fence SID is an escape: explicit
      // ACEs sort before the inherited deny and satisfy the restricted pass.
      setExplicitAcl(foreignAllow, [buildExplicitAccess(fenceBPtr, abi.GRANT_ACCESS, abi.FILE_ALL_ACCESS, 0)], false)
    } finally {
      expect(isNullPtr(win32Sync().localFree(fenceBPtr))).toBe(true)
    }
    let caught: unknown
    try {
      verifyWorkspaceFence(pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000 })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceFenceVerificationError)
    expect((caught as WorkspaceFenceVerificationError).report.violations).toContainEqual({
      path: 'fence-allow',
      reason: 'readable-by-foreign-fence',
      fenceSid: pair.fenceB,
    })

    const repaired = verifyWorkspaceFence(
      pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000, repair: true },
    )
    expect(repaired.violations).toEqual([])
    expect(repaired.repairedObjects).toBeGreaterThanOrEqual(1)
    // The object stays readable to its owner after the deny repair.
    const ownerProbe = verifyWorkspaceFence(pair.wsA, pair.fenceA, [pair.fenceB], { maxObjects: 200, deadlineMs: 2000 })
    expect(ownerProbe.violations).toEqual([])
  })

  it('fails when the root is missing a foreign deny ACE', () => {
    const pair = makePair()
    const unprotected = join(pair.scratch, 'ws-c')
    mkdirSync(unprotected)
    const fenceC = workspaceFenceSid(unprotected)
    applyWorkspaceFence(unprotected, [])
    let caught: unknown
    try {
      verifyWorkspaceFence(unprotected, fenceC, [pair.fenceB], { maxObjects: 50, deadlineMs: 1000 })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceFenceVerificationError)
    const report = (caught as WorkspaceFenceVerificationError).report
    expect(report.violations.some(violation =>
      violation.reason === 'root-deny-missing' && violation.fenceSid === pair.fenceB)).toBe(true)
  })

  it('denies the workspace token ACL mutation while the user keeps read access', () => {
    const pair = makePair()
    const api = win32Sync()
    const ownSid = parseSidString(api, pair.fenceA)
    const token = createReadFencedToken(api, ownSid).token
    try {
      expect(checkReadAccess(api, pair.wsA, token)).toBe('allow')
      expect(checkAclMutationAccess(api, pair.wsA, token)).toBe('deny')
    } finally {
      api.closeHandle(token)
      expect(isNullPtr(api.localFree(ownSid))).toBe(true)
    }
  })

  it('fails when a legacy fence lacks the own ACL-mutation deny, then repairs it', () => {
    const pair = makePair()
    const legacy = join(pair.scratch, 'ws-legacy')
    mkdirSync(legacy)
    const fenceLegacy = workspaceFenceSid(legacy)
    applyWorkspaceFence(legacy, [pair.fenceB])
    let caught: unknown
    try {
      verifyWorkspaceFence(legacy, fenceLegacy, [pair.fenceB], { maxObjects: 50, deadlineMs: 1000 })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceFenceVerificationError)
    expect((caught as WorkspaceFenceVerificationError).report.violations)
      .toContainEqual({ path: '.', reason: 'root-acl-mutation-allowed' })
    const repaired = verifyWorkspaceFence(
      legacy, fenceLegacy, [pair.fenceB], { maxObjects: 50, deadlineMs: 1000, repair: true },
    )
    expect(repaired.violations).toEqual([])
    expect(repaired.repairedObjects).toBeGreaterThanOrEqual(1)
  })

  it('denies a shared renderer-storage root to every workspace token, and repairs a leak', () => {
    const pair = makePair()
    const shared = join(pair.scratch, 'renderer-storage')
    mkdirSync(shared)
    writeFileSync(join(shared, 'Partitions'), 'placeholder')
    expect(applyWorkspaceFence(shared, [pair.fenceA, pair.fenceB])).toBe(2)
    const report = verifyWorkspaceDeniedForAll(
      shared, [pair.fenceA, pair.fenceB], { maxObjects: 100, deadlineMs: 1000 },
    )
    expect(report.violations).toEqual([])
    expect(report.auditedObjects).toBeGreaterThanOrEqual(2)

    const leak = join(shared, 'leak')
    mkdirSync(leak)
    const userSid = userSidPtr()
    try {
      setExplicitAcl(leak, [
        buildExplicitAccess(userSid, abi.GRANT_ACCESS, abi.FILE_ALL_ACCESS, abi.SUB_CONTAINERS_AND_OBJECTS_INHERIT),
      ], true)
    } finally {
      expect(isNullPtr(win32Sync().localFree(userSid))).toBe(true)
    }
    let caught: unknown
    try {
      verifyWorkspaceDeniedForAll(shared, [pair.fenceA, pair.fenceB], { maxObjects: 100, deadlineMs: 1000 })
    } catch (error) {
      caught = error
    }
    expect(caught).toBeInstanceOf(WorkspaceFenceVerificationError)
    expect((caught as WorkspaceFenceVerificationError).report.violations)
      .toContainEqual({ path: 'leak', reason: 'readable-by-foreign-fence', fenceSid: pair.fenceA })
    const repaired = verifyWorkspaceDeniedForAll(
      shared, [pair.fenceA, pair.fenceB], { maxObjects: 100, deadlineMs: 1000, repair: true },
    )
    expect(repaired.violations).toEqual([])
    expect(repaired.repairedObjects).toBeGreaterThanOrEqual(1)
  })

  it('rejects an invalid audit budget before touching the tree', () => {
    expect(() => verifyWorkspaceFence('C:\\nonexistent', 'S-1-4-1-2-2', [], { maxObjects: 0 }))
      .toThrow('maxObjects')
  })
})
