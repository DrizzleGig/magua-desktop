/** Windows CRT startup descriptors for a Node payload with inherited extra handles. */

import type { NativePtr, Win32ProcessBindings } from './ffi.ts'

/** One additional handle mapped into the child's CRT descriptor table. */
export interface InheritedFileDescriptor {
  /** CRT descriptor the child sees (0-2 are the standard streams). */
  fileDescriptor: number
  /** Handle the child inherits at that descriptor. */
  handle: NativePtr
}

/** Standard handles plus every extra inherited descriptor. */
export interface InheritedStdio {
  stdin: NativePtr
  stdout: NativePtr
  stderr: NativePtr
  /** Additional descriptors above the three standard streams. */
  extras?: readonly InheritedFileDescriptor[]
}

/** Native stdio handles plus the single additional descriptor selected by the launcher. */
export interface InheritedControlStdio {
  stdin: NativePtr
  stdout: NativePtr
  stderr: NativePtr
  control: { fileDescriptor: 7; handle: NativePtr }
}

const HANDLE_BYTES = 8
const INVALID_HANDLE = 0xffff_ffff_ffff_ffffn
const FIRST_EXTRA_DESCRIPTOR = 3
const MAX_CRT_DESCRIPTOR = 2047
const FOPEN = 0x01
const FPIPE = 0x08
const FDEV = 0x40
const FILE_TYPE_CHAR = 2
const FILE_TYPE_PIPE = 3

/**
 * Encode the CRT's descriptor table before the child runtime allocates descriptors.
 * Supported Windows targets use 64-bit handles. Empty slots remain closed, and the
 * backing Buffer must remain alive until CreateProcess returns.
 *
 * The payload reads extra descriptors by number (a Node IPC channel is
 * `NODE_CHANNEL_FD=3`), so every extra must be a pipe and every descriptor
 * distinct; a misnumbered table would silently hand the payload another
 * object's handle.
 * @param api - native file-type inspection for inherited handles.
 * @param stdio - standard handles and every extra descriptor.
 * @returns descriptor count, flag bytes, and handle values for STARTUPINFO's reserved CRT fields.
 */
export function inheritedStdioDescriptors(
  api: Pick<Win32ProcessBindings, 'getFileType'>,
  stdio: InheritedStdio,
): Buffer {
  const extras = stdio.extras ?? []
  const seen = new Set<number>()
  let highest = 2
  for (const extra of extras) {
    if (!Number.isInteger(extra.fileDescriptor)
      || extra.fileDescriptor < FIRST_EXTRA_DESCRIPTOR
      || extra.fileDescriptor > MAX_CRT_DESCRIPTOR) {
      throw new Error(`inherited descriptor ${String(extra.fileDescriptor)} is outside ${String(FIRST_EXTRA_DESCRIPTOR)}-${String(MAX_CRT_DESCRIPTOR)}`)
    }
    if (seen.has(extra.fileDescriptor)) {
      throw new Error(`inherited descriptor ${String(extra.fileDescriptor)} is declared twice`)
    }
    seen.add(extra.fileDescriptor)
    if (extra.fileDescriptor > highest) highest = extra.fileDescriptor
  }
  const count = highest + 1
  const handleOffset = 4 + count
  const bytes = Buffer.alloc(handleOffset + count * HANDLE_BYTES)
  bytes.writeUInt32LE(count, 0)
  for (let index = 0; index < count; index++) {
    bytes.writeBigUInt64LE(INVALID_HANDLE, handleOffset + index * HANDLE_BYTES)
  }
  const entries: ReadonlyArray<readonly [number, NativePtr, boolean]> = [
    [0, stdio.stdin, false],
    [1, stdio.stdout, false],
    [2, stdio.stderr, false],
    ...extras.map(extra => [extra.fileDescriptor, extra.handle, true] as const),
  ]
  for (const [descriptor, handle, isExtra] of entries) {
    const kind = api.getFileType(handle)
    if (isExtra && kind !== FILE_TYPE_PIPE) {
      throw new Error(`inherited descriptor ${String(descriptor)} is not a Windows pipe`)
    }
    bytes[4 + descriptor] = FOPEN | (kind === FILE_TYPE_PIPE ? FPIPE : kind === FILE_TYPE_CHAR ? FDEV : 0)
    bytes.writeBigUInt64LE(handle, handleOffset + descriptor * HANDLE_BYTES)
  }
  return bytes
}

/**
 * Encode the legacy single-control-descriptor table at descriptor 7.
 * @param api - native file-type inspection for inherited handles.
 * @param stdio - standard handles and the provider-owned fd-7 control pipe.
 * @returns descriptor count, flag bytes, and handle values for STARTUPINFO's reserved CRT fields.
 */
export function inheritedControlStdio(api: Pick<Win32ProcessBindings, 'getFileType'>, stdio: InheritedControlStdio): Buffer {
  return inheritedStdioDescriptors(api, {
    stdin: stdio.stdin,
    stdout: stdio.stdout,
    stderr: stdio.stderr,
    extras: [{ fileDescriptor: stdio.control.fileDescriptor, handle: stdio.control.handle }],
  })
}
