/**
 * Workspace identity a Desktop Host must satisfy before it boots a profile.
 *
 * Desktop writes this record into the workspace profile; the Host receives the
 * same identity on its command line and refuses to start when either the file
 * or the arguments disagree with the fixed mode/preset mapping. The record also
 * states the capabilities the profile may use, so the Host can enforce them
 * itself instead of trusting the renderer or the manifest.
 * @module magua-workspace-core/host-identity
 */

import { isModeId, presetForMode } from './modes.ts'
import type { ModeId } from './types.ts'

/** File name inside a workspace profile that carries the Host identity. */
export const WORKSPACE_HOST_IDENTITY_FILE = 'magua-workspace-host.json'

/** Capabilities a workspace Host may use. */
export interface WorkspaceHostCapabilities {
  /** Load third-party plugin code declared by the profile. */
  readonly pluginCode: boolean
  /** Open the workspace's own novel library. */
  readonly novelLibrary: boolean
}

/** Identity written by Desktop for one workspace Host. */
export interface WorkspaceHostIdentity {
  /** Record version; bumped only for incompatible layout changes. */
  readonly schema: 1
  /** Workspace id from the registry. */
  readonly workspaceId: string
  /** Product mode that owns this workspace. */
  readonly modeId: ModeId
  /** Agent preset fixed for that mode. */
  readonly presetId: string
  /** Capabilities the Host may rely on. */
  readonly capabilities: WorkspaceHostCapabilities
}

const SAFE_WORKSPACE_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/

/**
 * @param modeId - product mode.
 * @returns the capabilities every workspace of that mode receives.
 */
export function capabilitiesForMode(modeId: ModeId): WorkspaceHostCapabilities {
  return {
    pluginCode: modeId !== 'creative',
    novelLibrary: modeId !== 'creative',
  }
}

/**
 * @param workspaceId - registry id.
 * @param modeId - product mode.
 * @returns the exact identity Desktop writes and the Host expects.
 */
export function workspaceHostIdentity(workspaceId: string, modeId: ModeId): WorkspaceHostIdentity {
  if (!SAFE_WORKSPACE_ID.test(workspaceId)) throw new Error(`invalid workspace id for Host identity: ${workspaceId}`)
  if (!isModeId(modeId)) throw new Error(`invalid mode for Host identity: ${String(modeId)}`)
  return {
    schema: 1,
    workspaceId,
    modeId,
    presetId: presetForMode(modeId),
    capabilities: capabilitiesForMode(modeId),
  }
}

/**
 * Validate a decoded identity record. This is a file/wire boundary, so every
 * field is checked rather than trusted from the static type.
 * @param value - decoded JSON value.
 * @returns the validated identity.
 * @throws Error naming the malformed field.
 */
export function parseWorkspaceHostIdentity(value: unknown): WorkspaceHostIdentity {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('workspace Host identity must be an object')
  }
  const record = value as Record<string, unknown>
  if (record.schema !== 1) throw new Error('workspace Host identity schema must be 1')
  if (typeof record.workspaceId !== 'string' || !SAFE_WORKSPACE_ID.test(record.workspaceId)) {
    throw new Error('workspace Host identity has an invalid workspaceId')
  }
  if (!isModeId(record.modeId)) throw new Error('workspace Host identity has an invalid modeId')
  if (typeof record.presetId !== 'string' || record.presetId.trim() === '') {
    throw new Error('workspace Host identity has an invalid presetId')
  }
  const capabilities = record.capabilities
  if (typeof capabilities !== 'object' || capabilities === null) {
    throw new Error('workspace Host identity has invalid capabilities')
  }
  const capabilityRecord = capabilities as Record<string, unknown>
  if (typeof capabilityRecord.pluginCode !== 'boolean' || typeof capabilityRecord.novelLibrary !== 'boolean') {
    throw new Error('workspace Host identity capabilities must be booleans')
  }
  return {
    schema: 1,
    workspaceId: record.workspaceId,
    modeId: record.modeId,
    presetId: record.presetId,
    capabilities: {
      pluginCode: capabilityRecord.pluginCode,
      novelLibrary: capabilityRecord.novelLibrary,
    },
  }
}

/**
 * Compare the identity file with the Host's launch arguments and the fixed
 * mapping. A mismatched preset, capability set, workspace, or mode is a hard
 * failure: the profile does not belong to the workspace this Host was asked to
 * serve.
 * @param identity - validated identity from the profile file.
 * @param runtime - `--workspace-*` launch arguments.
 * @throws Error naming the mismatch.
 */
export function assertWorkspaceHostRuntimeIdentity(
  identity: WorkspaceHostIdentity,
  runtime: { readonly workspaceId: string; readonly modeId: string; readonly presetId: string },
): void {
  if (runtime.workspaceId !== identity.workspaceId) {
    throw new Error(`workspace Host identity mismatch: profile is ${identity.workspaceId}, launch asked for ${runtime.workspaceId}`)
  }
  if (!isModeId(runtime.modeId)) throw new Error(`workspace Host launch has an invalid modeId: ${runtime.modeId}`)
  if (runtime.modeId !== identity.modeId) {
    throw new Error(`workspace Host identity mismatch: profile mode ${identity.modeId}, launch asked for ${runtime.modeId}`)
  }
  const expected = workspaceHostIdentity(identity.workspaceId, identity.modeId)
  if (identity.presetId !== expected.presetId) {
    throw new Error(`workspace Host identity preset ${identity.presetId} does not match mode ${identity.modeId}`)
  }
  if (runtime.presetId !== expected.presetId) {
    throw new Error(`workspace Host launch preset ${runtime.presetId} does not match mode ${identity.modeId}`)
  }
  if (identity.capabilities.pluginCode !== expected.capabilities.pluginCode
    || identity.capabilities.novelLibrary !== expected.capabilities.novelLibrary) {
    throw new Error(`workspace Host identity capabilities do not match mode ${identity.modeId}`)
  }
}
