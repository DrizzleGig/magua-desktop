import koffi from 'koffi'
import { vi } from 'vitest'
import type { NativePtr, Win32ProcessBindings } from '../src/index.ts'

/** Successful proc-thread attribute-list bindings for process creation mocks. */
export function handleListStubs(): Pick<
  Win32ProcessBindings,
  'initializeProcThreadAttributeList' | 'updateProcThreadAttribute' | 'deleteProcThreadAttributeList'
> {
  return {
    initializeProcThreadAttributeList: vi.fn((
      list: NativePtr | null,
      _count: number,
      _flags: number,
      sizeSlot: NativePtr,
    ) => {
      if (list === null) {
        koffi.encode(sizeSlot, 'size_t', 32)
        return 0
      }
      return 1
    }),
    updateProcThreadAttribute: vi.fn(() => 1),
    deleteProcThreadAttributeList: vi.fn(),
  }
}

/** Decode the little-endian HANDLE values a mock received from UpdateProcThreadAttribute. */
export function handleListValues(value: Buffer | NativePtr): bigint[] {
  if (!Buffer.isBuffer(value)) throw new Error('test expected a Buffer handle list')
  const handles: bigint[] = []
  for (let offset = 0; offset < value.length; offset += 8) handles.push(value.readBigUInt64LE(offset))
  return handles
}
