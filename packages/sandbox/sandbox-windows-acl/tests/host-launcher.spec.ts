/**
 * Restricted-token Host launcher tests.
 *
 * The REAL launcher entry runs through tsx (the same argv shape the Desktop
 * workspace runtime builds) and re-creates a probe under a read-fenced
 * restricted token. The probe inherits the launcher's stdio and Node IPC
 * channel at fd 3, so these tests pin the whole B3-1 chain: restricted token,
 * kernel-denied sibling reads/writes, working `process.send`, Job-based
 * reclamation, exit-code mirroring, and the protected IPC pipe.
 */

import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { applyWorkspaceFence, workspaceFenceSid } from '../src/index.ts'
import { allocPtrSlot, allocUint32, decodePtr, decodePtrAt, decodeUint32, isNullPtr, win32Sync } from '../src/ffi.ts'
import * as abi from '../src/win32-abi.ts'

const isWin32 = process.platform === 'win32'
const launcherEntry = fileURLToPath(new URL('../src/host-launcher.ts', import.meta.url))
const LAUNCHER_FAILURE_EXIT = 127

const PROBE = `
import { readFileSync, writeFileSync } from 'node:fs'
const [ownRead, siblingRead, ownWrite, siblingWrite, exitCode, stay] = process.argv.slice(2)
const lines = []
const attempt = (label, action) => { try { action(); lines.push(label + ': OK') } catch { lines.push(label + ': DENIED') } }
attempt('OWN-READ', () => { const text = readFileSync(ownRead, 'utf8').trim(); if (text !== 'WS-A-SECRET') throw new Error('unexpected') })
attempt('CROSS-READ', () => { readFileSync(siblingRead, 'utf8') })
attempt('OWN-WRITE', () => { writeFileSync(ownWrite, 'written') })
attempt('CROSS-WRITE', () => { writeFileSync(siblingWrite, 'written') })
process.stdout.write(lines.join('\\n') + '\\n')
process.send?.({ type: 'probe', pid: process.pid })
process.on('message', (message) => {
  process.stdout.write('IPC-REPLY: ' + JSON.stringify(message) + '\\n')
  if (stay === '1') { setInterval(() => {}, 1000); return }
  process.disconnect()
  process.exit(Number(exitCode))
})
setTimeout(() => { process.stdout.write('PROBE-TIMEOUT\\n'); process.exit(99) }, 15000).unref()
`

interface LauncherRun {
  readonly status: number | null
  readonly signal: NodeJS.Signals | null
  readonly stdout: string
  readonly stderr: string
  readonly hostPid: number | undefined
}

function hasRestrictingSid(pid: number, sid: string): boolean {
  const api = win32Sync()
  const processHandle = api.openProcess(abi.PROCESS_QUERY_INFORMATION, 0, pid)
  if (isNullPtr(processHandle)) return false
  try {
    const tokenSlot = allocPtrSlot()
    if (api.openProcessToken(processHandle, abi.TOKEN_QUERY, tokenSlot) === 0) return false
    const token = decodePtr(tokenSlot)
    if (token === null) return false
    try {
      const neededSlot = allocUint32()
      api.getTokenInformation(token, abi.TokenRestrictedSids, null, 0, neededSlot)
      const needed = decodeUint32(neededSlot)
      if (needed < abi.TOKEN_GROUPS_OFFSET) return false
      const groups = Buffer.alloc(needed)
      if (api.getTokenInformation(token, abi.TokenRestrictedSids, groups, needed, neededSlot) === 0) return false
      const sidSlot = allocPtrSlot()
      if (api.convertStringSidToSidW(sid, sidSlot) === 0) return false
      const expected = decodePtr(sidSlot)
      if (expected === null) return false
      try {
        const count = groups.readUInt32LE(0)
        for (let index = 0; index < count; index++) {
          const candidate = decodePtrAt(groups, abi.TOKEN_GROUPS_OFFSET + index * abi.SID_AND_ATTRIBUTES_SIZE)
          if (candidate !== null && api.equalSid(candidate, expected) !== 0) return true
        }
        return false
      } finally {
        api.localFree(expected)
      }
    } finally {
      api.closeHandle(token)
    }
  } finally {
    api.closeHandle(processHandle)
  }
}

function runLauncher(
  args: readonly string[],
  onMessage?: (message: Record<string, unknown>, child: ReturnType<typeof spawn>) => void,
): Promise<LauncherRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--import', 'tsx/esm', launcherEntry, ...args], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    })
    let stdout = ''
    let stderr = ''
    let hostPid: number | undefined
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', (chunk: string) => { stdout += chunk })
    child.stderr?.on('data', (chunk: string) => { stderr += chunk })
    child.on('message', (message: unknown) => {
      if (typeof message === 'object' && message !== null) {
        const record = message as Record<string, unknown>
        if (record.type === 'probe') hostPid = record.pid as number
        onMessage?.(record, child)
      }
    })
    child.on('error', reject)
    child.on('close', (status, signal) => {
      resolve({ status, signal, stdout, stderr, hostPid })
    })
  })
}

describe.skipIf(!isWin32)('restricted-token Host launcher', () => {
  let scratchRoot!: string
  let wsA!: string
  let wsB!: string
  let fenceA!: string
  let fenceB!: string
  let probePath!: string
  let ownSecret!: string
  let siblingSecret!: string

  beforeAll(() => {
    scratchRoot = mkdtempSync(join(tmpdir(), 'dsh-host-launch-'))
    wsA = join(scratchRoot, 'ws-a')
    wsB = join(scratchRoot, 'ws-b')
    for (const dir of [wsA, wsB]) mkdirSync(dir, { recursive: true })
    ownSecret = join(wsA, 'secret.txt')
    siblingSecret = join(wsB, 'secret.txt')
    writeFileSync(ownSecret, 'WS-A-SECRET')
    writeFileSync(siblingSecret, 'WS-B-SECRET')
    fenceA = workspaceFenceSid(wsA)
    fenceB = workspaceFenceSid(wsB)
    expect(applyWorkspaceFence(wsA, [fenceB])).toBe(1)
    expect(applyWorkspaceFence(wsB, [fenceA])).toBe(1)
    probePath = join(scratchRoot, 'probe.mjs')
    writeFileSync(probePath, PROBE)
  })

  afterAll(() => {
    rmSync(scratchRoot, { recursive: true, force: true })
  })

  const probeArgs = (exitCode: number, stay = false): string[] => [
    '--fence-sid', fenceA, '--deny-fence-sid', fenceB,
    '--', process.execPath, probePath,
    ownSecret,
    siblingSecret,
    join(wsA, `probe-own-${String(exitCode)}-${stay ? 'stay' : 'once'}.txt`),
    join(wsB, `probe-cross-${String(exitCode)}-${stay ? 'stay' : 'once'}.txt`),
    String(exitCode),
    stay ? '1' : '0',
  ]

  it('runs the Host under the fence with working IPC and denies sibling access', async () => {
    const run = await runLauncher(probeArgs(0), (message, child) => {
      if (message.type !== 'probe') return
      expect(hasRestrictingSid(message.pid as number, fenceA), 'fence SID is in the Host token restricting list').toBe(true)
      child.send({ type: 'release', ok: true })
    })
    expect(run.stderr).toBe('')
    expect(run.status, run.stderr).toBe(0)
    expect(run.stdout).toContain('OWN-READ: OK')
    expect(run.stdout).toContain('CROSS-READ: DENIED')
    expect(run.stdout).toContain('OWN-WRITE: OK')
    expect(run.stdout).toContain('CROSS-WRITE: DENIED')
    expect(run.stdout).toContain('IPC-REPLY: {"type":"release","ok":true}')
    expect(existsSync(join(wsA, 'probe-own-0-once.txt'))).toBe(true)
    expect(existsSync(join(wsB, 'probe-cross-0-once.txt'))).toBe(false)
  }, 60_000)

  it('mirrors the Host exit code', async () => {
    const run = await runLauncher(probeArgs(42), (message, child) => {
      if (message.type === 'probe') child.send({ type: 'release', ok: true })
    })
    expect(run.status).toBe(42)
  }, 60_000)

  it('terminates the Host when the launcher dies (kill-on-close Job)', async () => {
    const child = spawn(process.execPath, ['--import', 'tsx/esm', launcherEntry, ...probeArgs(0, true)], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
    })
    const hostPid = await new Promise<number>((resolve, reject) => {
      child.on('message', (message: unknown) => {
        if (typeof message !== 'object' || message === null || (message as { type?: unknown }).type !== 'probe') return
        resolve((message as { pid: number }).pid)
        child.send({ type: 'release', ok: true })
      })
      child.on('error', reject)
      setTimeout(() => { reject(new Error('probe did not announce itself')) }, 20_000).unref()
    })
    child.kill('SIGKILL')
    await new Promise<void>((resolve) => { child.on('close', () => { resolve() }) })
    let alive = true
    for (let attempt = 0; attempt < 40 && alive; attempt++) {
      try { process.kill(hostPid, 0) } catch { alive = false }
      if (alive) await new Promise<void>((resolve) => { setTimeout(resolve, 100) })
    }
    expect(alive, `Host ${String(hostPid)} must die with the launcher`).toBe(false)
  }, 60_000)

  const failureCases: Array<[string, string[]]> = [
    ['missing fence SID', ['--', process.execPath, '-e', '0']],
    ['missing command', ['--fence-sid', 'S-1-4-1-2-2']],
    ['unknown option', ['--fence-sid', 'S-1-4-1-2-2', '--bogus', 'x', '--', process.execPath, '-e', '0']],
    ['declared twice', ['--fence-sid', 'S-1-4-1-2-2', '--fence-sid', 'S-1-4-1-2-2', '--', process.execPath, '-e', '0']],
    ['deny names the launcher workspace', ['--fence-sid', 'S-1-4-1-2-2', '--deny-fence-sid', 'S-1-4-1-2-2', '--', process.execPath, '-e', '0']],
  ]
  it.each(failureCases)('fails closed with the launcher signature: %s', (label, args) => {
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', launcherEntry, ...args], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(result.status, `${label}: ${result.stderr}`).toBe(LAUNCHER_FAILURE_EXIT)
    expect(result.stderr).toContain('magua-host-launch: ')
  }, 60_000)

  it('rejects an unparsable fence SID before spawning', () => {
    const result = spawnSync(process.execPath, ['--import', 'tsx/esm', launcherEntry,
      '--fence-sid', 'not-a-sid', '--', process.execPath, '-e', '0'], {
      cwd: fileURLToPath(new URL('..', import.meta.url)),
      encoding: 'utf8',
      timeout: 60_000,
    })
    expect(result.status).toBe(LAUNCHER_FAILURE_EXIT)
    expect(result.stderr).toContain('magua-host-launch: ')
  }, 60_000)
})

describe('host launcher argv', () => {
  it('parses own and foreign fence SIDs plus the target argv', async () => {
    const { parseHostLauncherArgs } = await import('../src/host-launcher.ts')
    const parsed = parseHostLauncherArgs([
      '--fence-sid', 'S-1-4-1-2-2',
      '--deny-fence-sid', 'S-1-4-3-4-2',
      '--deny-fence-sid', 'S-1-4-5-6-2',
      '--', 'node.exe', 'entry.js', '--flag',
    ])
    expect(parsed).toMatchObject({
      fenceSid: 'S-1-4-1-2-2',
      deniedFenceSids: ['S-1-4-3-4-2', 'S-1-4-5-6-2'],
      command: 'node.exe',
      args: ['entry.js', '--flag'],
    })
  })
})
