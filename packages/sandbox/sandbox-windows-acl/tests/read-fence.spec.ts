/**
 * Cross-workspace read-fence tests: two real workspace roots deny each other's
 * fence SID, and a read-fenced AclSandbox confirms the kernel rule —
 * the workspace's own tree and the host-wide system tree stay readable, while
 * the sibling workspace is denied to `cmd` and writes stay on the session's
 * granted directory.
 *
 * The fence is the R23 P0 mechanism: it is an OS ACL deny, not a path-string
 * filter. The caller (the Desktop bootstrap) applies it; the Host token carries
 * only its own workspace's fence SID.
 */

import { existsSync, linkSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { AclSandbox, applyWorkspaceFence, workspaceFenceSid, workspaceWriteSid } from '../src/index.ts'

const isWin32 = process.platform === 'win32'

describe.skipIf(!isWin32)('workspace read fence (real ACL)', () => {
  let scratchRoot!: string
  let wsA!: string
  let wsB!: string
  let cwdA!: string
  let cwdB!: string
  let wsC!: string
  let fenceA!: string
  let fenceB!: string

  beforeAll(() => {
    scratchRoot = mkdtempSync(join(tmpdir(), 'dsh-read-fence-'))
    wsA = join(scratchRoot, 'ws-a')
    wsB = join(scratchRoot, 'ws-b')
    cwdA = join(wsA, 'default-workspace')
    cwdB = join(wsB, 'default-workspace')
    for (const dir of [wsA, wsB, cwdA, cwdB]) mkdirSync(dir, { recursive: true })
    writeFileSync(join(wsA, 'secret.txt'), 'WS-A-SECRET')
    writeFileSync(join(wsB, 'secret.txt'), 'WS-B-SECRET')
    wsC = join(scratchRoot, 'ws-c')
    mkdirSync(wsC)
    fenceA = workspaceFenceSid(wsA)
    fenceB = workspaceFenceSid(wsB)
    applyWorkspaceFence(wsA, [fenceB])
    applyWorkspaceFence(wsB, [fenceA])
  })

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true })
  })

  it('adds one inheritable deny-all ACE per foreign fence SID and is idempotent', () => {
    expect(applyWorkspaceFence(wsC, [fenceA])).toBe(1)
    expect(applyWorkspaceFence(wsC, [fenceA])).toBe(0)
    expect(applyWorkspaceFence(wsA, [fenceB])).toBe(0)
    expect(applyWorkspaceFence(wsB, [fenceA])).toBe(0)
    expect(applyWorkspaceFence(wsA, [])).toBe(0)
  })

  it('confines reads and writes: own tree/system readable, sibling denied, writes only under the granted cwd', async () => {
    const sandboxA = new AclSandbox({
      writableDirs: [cwdA],
      tempDir: null,
      writeSid: workspaceWriteSid(cwdA),
      fenceSid: fenceA,
      mode: 'workspace-write',
    })
    const sandboxB = new AclSandbox({
      writableDirs: [],
      tempDir: null,
      fenceSid: fenceB,
      mode: 'read-only',
    })
    await sandboxA.init()
    await sandboxB.init()
    try {
      const cmd = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
      const ownA = await sandboxA.spawn({ command: cmd, args: ['/c', 'type', join(wsA, 'secret.txt')], cwd: cwdA }).wait()
      expect(ownA.exitCode, ownA.stderr.toString()).toBe(0)
      expect(ownA.stdout.toString()).toContain('WS-A-SECRET')

      const crossA = await sandboxA.spawn({ command: cmd, args: ['/c', 'type', join(wsB, 'secret.txt')], cwd: cwdA }).wait()
      expect(crossA.exitCode).not.toBe(0)
      expect(`${crossA.stdout.toString()}${crossA.stderr.toString()}`.toLowerCase()).toContain('access is denied')

      const ownB = await sandboxB.spawn({ command: cmd, args: ['/c', 'type', join(wsB, 'secret.txt')], cwd: cwdB }).wait()
      expect(ownB.exitCode, ownB.stderr.toString()).toBe(0)
      expect(ownB.stdout.toString()).toContain('WS-B-SECRET')

      const crossB = await sandboxB.spawn({ command: cmd, args: ['/c', 'type', join(wsA, 'secret.txt')], cwd: cwdB }).wait()
      expect(crossB.exitCode).not.toBe(0)

      const system = await sandboxA.spawn({ command: cmd, args: ['/c', 'type', join(process.env.SystemRoot ?? 'C:\\Windows', 'win.ini')], cwd: cwdA }).wait()
      expect(system.exitCode, system.stderr.toString()).toBe(0)

      const writeCwd = await sandboxA.spawn({
        command: cmd,
        args: ['/c', 'echo', 'A-WRITE', '>', join(cwdA, 'write.txt')],
        cwd: cwdA,
      }).wait()
      expect(writeCwd.exitCode, writeCwd.stderr.toString()).toBe(0)
      expect(existsSync(join(cwdA, 'write.txt'))).toBe(true)

      const writeRoot = await sandboxA.spawn({
        command: cmd,
        args: ['/c', 'echo', 'A-WRITE', '>', join(wsA, 'root-write.txt')],
        cwd: cwdA,
      }).wait()
      expect(writeRoot.exitCode).not.toBe(0)
      expect(existsSync(join(wsA, 'root-write.txt'))).toBe(false)

      const writeB = await sandboxA.spawn({
        command: cmd,
        args: ['/c', 'echo', 'A-WRITE', '>', join(wsB, 'write.txt')],
        cwd: cwdA,
      }).wait()
      expect(writeB.exitCode).not.toBe(0)
      expect(existsSync(join(wsB, 'write.txt'))).toBe(false)
    } finally {
      sandboxA.dispose()
      sandboxB.dispose()
    }
  }, 30_000)

  it('denies sibling reads through junctions, hard links, and relative traversal', async () => {
    const junction = join(wsA, 'junction-to-b')
    const hardLink = join(wsA, 'hardlink-to-b.txt')
    symlinkSync(wsB, junction, 'junction')
    linkSync(join(wsB, 'secret.txt'), hardLink)

    const sandbox = new AclSandbox({
      writableDirs: [cwdA],
      tempDir: null,
      writeSid: workspaceWriteSid(cwdA),
      fenceSid: fenceA,
      mode: 'workspace-write',
    })
    await sandbox.init()
    try {
      const cmd = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'cmd.exe')
      const attempts = [
        join(junction, 'secret.txt'),
        hardLink,
        join(cwdA, '..', '..', 'ws-b', 'secret.txt'),
      ]
      for (const path of attempts) {
        const result = await sandbox.spawn({ command: cmd, args: ['/c', 'type', path], cwd: cwdA }).wait()
        expect(result.exitCode, `${path}: ${result.stderr.toString()}`).not.toBe(0)
        expect(`${result.stdout.toString()}${result.stderr.toString()}`).not.toContain('WS-B-SECRET')
      }
    } finally {
      sandbox.dispose()
    }
  }, 30_000)
})
