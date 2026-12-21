import koffi from 'koffi'
import { describe, expect, it, vi } from 'vitest'
import {
  Win32Error,
  drainPipe,
  inheritedStdioDescriptors,
  spawnInheritedJobProcess,
  spawnPipedProcess,
} from '../src/index.ts'
import { CREATE_SUSPENDED, EXTENDED_STARTUPINFO_PRESENT, PROC_THREAD_ATTRIBUTE_HANDLE_LIST } from '../src/abi.ts'
import { processInformationType, startupInfoExType, startupInfoType } from '../src/ffi.ts'
import type { NativePtr, Win32ProcessBindings } from '../src/index.ts'
import { handleListStubs, handleListValues } from './handle-list-stubs.ts'

const PVOID = koffi.pointer('void')

function inheritedApi(overrides: Partial<Win32ProcessBindings> = {}): {
  api: Win32ProcessBindings
  events: string[]
  createProcessAsUserW: ReturnType<typeof vi.fn>
  assignProcessToJobObject: ReturnType<typeof vi.fn>
  resumeThread: ReturnType<typeof vi.fn>
  startup: () => { cb: number; lpAttributeList: NativePtr } | undefined
} {
  const events: string[] = []
  let startupSnapshot: { cb: number; lpAttributeList: NativePtr } | undefined
  const createProcessAsUserWImpl: Win32ProcessBindings['createProcessAsUserW'] =
    overrides.createProcessAsUserW
    ?? ((_token, _app, _line, _pa, _ta, _inherit, _flags, _env, _cwd, _startup, info) => {
      startupSnapshot = koffi.decode(_startup, startupInfoExType()) as { cb: number; lpAttributeList: NativePtr }
      expect(koffi.decode(_startup, startupInfoType())).toMatchObject({ dwFlags: 0x101, wShowWindow: 0 })
      events.push('create')
      koffi.encode(info, processInformationType(), {
        hProcess: 60n,
        hThread: 61n,
        dwProcessId: 1234,
        dwThreadId: 5678,
      })
      return 1
    })
  const createProcessAsUserW = vi.fn(createProcessAsUserWImpl)
  const assignProcessToJobObject = vi.fn(() => {
    events.push('assign')
    return 1
  })
  const resumeThread = vi.fn(() => {
    events.push('resume')
    return 1
  })
  const api = {
    createJobObjectW: vi.fn(() => 50n),
    setInformationJobObject: vi.fn(() => 1),
    getStdHandle: vi.fn((selector: number) => BigInt(100 - selector)),
    setHandleInformation: vi.fn((_handle: NativePtr, _mask: number, flags: number) => {
      events.push(flags === 0 ? 'restore' : 'inherit')
      return 1
    }),
    assignProcessToJobObject,
    resumeThread,
    terminateProcess: vi.fn(() => 1),
    closeHandle: vi.fn((handle: NativePtr) => { events.push(`close:${handle}`); return 1 }),
    getLastError: vi.fn(() => 5),
    formatMessageW: vi.fn(() => 0),
    ...handleListStubs(),
    ...overrides,
    createProcessAsUserW,
  } as unknown as Win32ProcessBindings
  return {
    api,
    events,
    createProcessAsUserW,
    assignProcessToJobObject,
    resumeThread,
    startup: () => startupSnapshot,
  }
}

describe('spawnInheritedJobProcess', () => {
  const token = 70n as NativePtr

  it('inherits the control carrier into a restricted child before resume', () => {
    const descriptorHandle = vi.fn(() => 107n as NativePtr)
    const { api, events } = inheritedApi({ uvGetOsfhandle: descriptorHandle, getFileType: vi.fn(() => 3) })
    const child = spawnInheritedJobProcess(api, { command: 'node.exe', args: [], cwd: 'C:\\work', token, controlFileDescriptor: 7 })
    expect(child.pid).toBe(1234)
    expect(descriptorHandle).toHaveBeenCalledExactlyOnceWith(7)
    expect(events.filter(event => event === 'inherit')).toHaveLength(4)
    const update = vi.mocked(api.updateProcThreadAttribute)
    expect(update).toHaveBeenCalledWith(
      expect.anything(), 0, PROC_THREAD_ATTRIBUTE_HANDLE_LIST, expect.any(Buffer), 32, null, null,
    )
    expect(handleListValues(update.mock.calls[0]?.[3] as Buffer)).toEqual([110n, 111n, 112n, 107n])
    expect(events.indexOf('assign')).toBeLessThan(events.indexOf('resume'))
  })

  it('forwards an explicit handle set with an extra IPC descriptor', () => {
    const getFileType = vi.fn(() => 3)
    const { api, events, startup } = inheritedApi({ getFileType })
    const child = spawnInheritedJobProcess(api, {
      command: 'node.exe',
      args: ['entry.js'],
      cwd: 'C:\\work',
      token,
      stdio: {
        stdin: 120n as NativePtr,
        stdout: 121n as NativePtr,
        stderr: 122n as NativePtr,
        extras: [{ fileDescriptor: 3, handle: 123n as NativePtr }],
      },
    })
    expect(child.pid).toBe(1234)
    expect(api.getStdHandle).not.toHaveBeenCalled()
    expect(events.filter(event => event === 'inherit')).toHaveLength(4)
    expect(getFileType).toHaveBeenCalledWith(123n)
    const update = vi.mocked(api.updateProcThreadAttribute)
    expect(handleListValues(update.mock.calls[0]?.[3] as Buffer)).toEqual([120n, 121n, 122n, 123n])
    expect(startup()?.cb).toBe(112)
    expect(startup()?.lpAttributeList).toBe(update.mock.calls[0]?.[0])
    expect(api.deleteProcThreadAttributeList).toHaveBeenCalledWith(startup()?.lpAttributeList)
  })

  it('deduplicates repeated handles in the inheritance allow-list', () => {
    const { api } = inheritedApi({ getFileType: vi.fn(() => 3) })
    expect(spawnInheritedJobProcess(api, {
      command: 'node.exe',
      args: [],
      cwd: 'C:\\work',
      token,
      stdio: {
        stdin: 120n as NativePtr,
        stdout: 120n as NativePtr,
        stderr: 122n as NativePtr,
      },
    }).pid).toBe(1234)
    const update = vi.mocked(api.updateProcThreadAttribute)
    expect(update.mock.calls[0]?.[4]).toBe(16)
    expect(handleListValues(update.mock.calls[0]?.[3] as Buffer)).toEqual([120n, 122n])
  })

  it('rejects explicit stdio together with the legacy control descriptor', () => {
    const { api } = inheritedApi({ getFileType: vi.fn(() => 3) })
    expect(() => spawnInheritedJobProcess(api, {
      command: 'node.exe',
      args: [],
      cwd: 'C:\\work',
      token,
      controlFileDescriptor: 7,
      stdio: { stdin: 120n as NativePtr, stdout: 121n as NativePtr, stderr: 122n as NativePtr },
    })).toThrow('both own the descriptor table')
  })

  it('creates suspended, assigns the Job, then resumes the restricted child', () => {
    const {
      api,
      events,
      createProcessAsUserW,
      assignProcessToJobObject,
      resumeThread,
    } = inheritedApi()
    const child = spawnInheritedJobProcess(api, {
      command: 'cmd.exe',
      args: ['/c', 'exit', '0'],
      cwd: 'C:\\work',
      token,
    })
    expect(child).toEqual({ pid: 1234, process: 60n, job: 50n })
    expect(events.indexOf('create')).toBeLessThan(events.indexOf('assign'))
    expect(events.indexOf('assign')).toBeLessThan(events.indexOf('resume'))
    expect(assignProcessToJobObject).toHaveBeenCalledWith(50n, 60n)
    expect(resumeThread).toHaveBeenCalledWith(61n)
    expect(createProcessAsUserW).toHaveBeenCalledWith(
      token,
      null,
      'cmd.exe /c exit 0',
      null,
      null,
      1,
      CREATE_SUSPENDED | EXTENDED_STARTUPINFO_PRESENT,
      null,
      'C:\\work',
      expect.anything(),
      expect.anything(),
    )
  })

  it('restores already-enabled stdio and closes the Job when inheritance setup fails', () => {
    let calls = 0
    const closeHandle = vi.fn((_handle: NativePtr) => 1)
    const setHandleInformation = vi.fn((_handle: NativePtr, _mask: number, flags: number) => {
      if (flags === 0) return 1
      calls += 1
      return calls === 2 ? 0 : 1
    })
    const { api } = inheritedApi({ closeHandle, setHandleInformation })
    expect(() => spawnInheritedJobProcess(api, {
      command: 'cmd.exe',
      args: [],
      cwd: 'C:\\work',
      token,
    })).toThrow(Win32Error)
    expect(setHandleInformation).toHaveBeenCalledWith(expect.anything(), 1, 0)
    expect(closeHandle).toHaveBeenCalledWith(50n)
  })

  it('captures a GetStdHandle error before Job cleanup changes last-error', () => {
    let lastError = 123
    const { api } = inheritedApi({
      getStdHandle: vi.fn(() => 0n as NativePtr),
      getLastError: vi.fn(() => lastError),
      closeHandle: vi.fn(() => { lastError = 999; return 1 }),
    })
    let caught: unknown
    try {
      spawnInheritedJobProcess(api, { command: 'cmd.exe', args: [], cwd: 'C:\\work', token })
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ api: 'GetStdHandle', win32Code: 123 })
  })

  it('captures a CreateProcess error before inheritance restoration changes last-error', () => {
    let lastError = 87
    const { api } = inheritedApi({
      createProcessAsUserW: vi.fn(() => 0),
      getLastError: vi.fn(() => lastError),
      setHandleInformation: vi.fn((_handle, _mask, flags) => {
        if (flags === 0) lastError = 999
        return 1
      }),
      closeHandle: vi.fn(() => { lastError = 998; return 1 }),
    })
    let caught: unknown
    try {
      spawnInheritedJobProcess(api, { command: 'cmd.exe', args: [], cwd: 'C:\\work', token })
    } catch (error) {
      caught = error
    }
    expect(caught).toMatchObject({ api: 'CreateProcessAsUserW', win32Code: 87 })
  })

  it('terminates the suspended process and closes the Job when CreateProcessAsUserW returns a null thread handle', () => {
    const closeHandle = vi.fn((_handle: NativePtr) => 1)
    const terminateProcess = vi.fn(() => 1)
    const { api } = inheritedApi({
      closeHandle,
      terminateProcess,
      createProcessAsUserW: vi.fn((_token, _app, _line, _pa, _ta, _inherit, _flags, _env, _cwd, _startup, info) => {
        koffi.encode(info, processInformationType(), {
          hProcess: 60n,
          hThread: 0n,
          dwProcessId: 1234,
          dwThreadId: 0,
        })
        return 1
      }),
    })
    expect(() => spawnInheritedJobProcess(api, {
      command: 'cmd.exe',
      args: [],
      cwd: 'C:\\work',
      token,
    })).toThrow('null process/thread handles')
    expect(terminateProcess).toHaveBeenCalledWith(60n, 1)
    expect(closeHandle).toHaveBeenCalledWith(50n)
    expect(closeHandle).toHaveBeenCalledWith(60n)
  })

})

describe('wait and pipe cleanup', () => {
  const token = 70n as NativePtr

  it('waits when a pipe is temporarily empty before observing EOF', async () => {
    const closeHandle = vi.fn(() => 1)
    let peeks = 0
    const api = {
      peekNamedPipe: vi.fn((_handle, _buffer, _size, _read, available) => {
        peeks += 1
        if (peeks === 1) {
          koffi.encode(available, 'uint32', 0)
          return 1
        }
        return 0
      }),
      getLastError: vi.fn(() => 109),
      closeHandle,
    } as unknown as Win32ProcessBindings
    await expect(drainPipe(api, 80n as NativePtr)).resolves.toEqual(Buffer.alloc(0))
    expect(closeHandle).toHaveBeenCalledWith(80n)
  })

  it('terminates a piped child when CreateProcess returns a null thread handle', () => {
    let nextPipe = 10n
    const terminateProcess = vi.fn(() => 1)
    const closeHandle = vi.fn(() => 1)
    const api = {
      createPipe: vi.fn((readSlot, writeSlot) => {
        koffi.encode(readSlot, PVOID, nextPipe++)
        koffi.encode(writeSlot, PVOID, nextPipe++)
        return 1
      }),
      setHandleInformation: vi.fn(() => 1),
      ...handleListStubs(),
      createProcessAsUserW: vi.fn((_token, _app, _line, _pa, _ta, _inherit, _flags, _env, _cwd, _startup, info) => {
        koffi.encode(info, processInformationType(), {
          hProcess: 60n,
          hThread: 0n,
          dwProcessId: 1234,
          dwThreadId: 0,
        })
        return 1
      }),
      terminateProcess,
      closeHandle,
    } as unknown as Win32ProcessBindings
    expect(() => spawnPipedProcess(api, {
      command: 'cmd.exe',
      args: [],
      cwd: 'C:\\work',
      token,
    })).toThrow('null process/thread handles')
    expect(terminateProcess).toHaveBeenCalledWith(60n, 1)
    const update = vi.mocked(api.updateProcThreadAttribute)
    expect(handleListValues(update.mock.calls[0]?.[3] as Buffer)).toEqual([10n, 13n, 15n])
    expect(update.mock.calls[0]?.[4]).toBe(24)
  })
})

describe('inheritedStdioDescriptors', () => {
  const api = { getFileType: vi.fn(() => 3) } as unknown as Pick<Win32ProcessBindings, 'getFileType'>

  it('maps the standard streams and an extra IPC descriptor into the CRT table', () => {
    const table = inheritedStdioDescriptors(api, {
      stdin: 100n as NativePtr,
      stdout: 101n as NativePtr,
      stderr: 102n as NativePtr,
      extras: [{ fileDescriptor: 3, handle: 103n as NativePtr }],
    })
    expect(table.readUInt32LE(0)).toBe(4)
    const handleOffset = 4 + 4
    expect(table[4]).toBe(0x09) // mock reports every handle as a pipe: FOPEN | FPIPE
    expect(table[4 + 3]).toBe(0x09) // FOPEN | FPIPE
    for (const [descriptor, handle] of [[0, 100n], [1, 101n], [2, 102n], [3, 103n]] as const) {
      expect(table.readBigUInt64LE(handleOffset + descriptor * 8)).toBe(handle)
    }
  })

  it('rejects duplicate descriptors and non-pipe extras before CreateProcess', () => {
    expect(() => inheritedStdioDescriptors(api, {
      stdin: 100n as NativePtr,
      stdout: 101n as NativePtr,
      stderr: 102n as NativePtr,
      extras: [
        { fileDescriptor: 3, handle: 103n as NativePtr },
        { fileDescriptor: 3, handle: 104n as NativePtr },
      ],
    })).toThrow('declared twice')
    expect(() => inheritedStdioDescriptors(api, {
      stdin: 100n as NativePtr,
      stdout: 101n as NativePtr,
      stderr: 102n as NativePtr,
      extras: [{ fileDescriptor: 2, handle: 103n as NativePtr }],
    })).toThrow('outside 3-2047')
    const charApi = { getFileType: vi.fn(() => 2) } as unknown as Pick<Win32ProcessBindings, 'getFileType'>
    expect(() => inheritedStdioDescriptors(charApi, {
      stdin: 100n as NativePtr,
      stdout: 101n as NativePtr,
      stderr: 102n as NativePtr,
      extras: [{ fileDescriptor: 3, handle: 103n as NativePtr }],
    })).toThrow('not a Windows pipe')
  })
})
