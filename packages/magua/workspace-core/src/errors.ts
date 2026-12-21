/** Coded failures for workspace ownership and migration validation. */
import type { RootConflict } from './types.ts'

/** Stable error codes emitted by this package. */
export type WorkspaceErrorCode =
  | 'WORKSPACE_MANIFEST_INVALID'
  | 'WORKSPACE_ROOT_INVALID'
  | 'WORKSPACE_ROOT_CONFLICT'
  | 'WORKSPACE_ID_DUPLICATE'
  | 'WORKSPACE_ACTIVATION_STALE'
  | 'MIGRATION_ENTRY_INVALID'
  | 'MIGRATION_PATH_INVALID'
  | 'MIGRATION_KEY_DUPLICATE'

/** One validation or ownership failure. */
export class WorkspaceError extends Error {
  /**
   * @param code - stable failure code.
   * @param message - actionable detail naming the field or root.
   */
  constructor(readonly code: WorkspaceErrorCode, message: string) {
    super(message)
    this.name = 'WorkspaceError'
  }
}

/** Raised when two writable roots are the same or contain each other. */
export class WorkspaceRootConflictError extends WorkspaceError {
  /**
   * @param conflicts - every overlapping pair found in the checked set.
   */
  constructor(readonly conflicts: readonly RootConflict[]) {
    super('WORKSPACE_ROOT_CONFLICT', conflicts.length === 1
      ? `workspace roots overlap: ${conflicts[0]?.left.path ?? ''} and ${conflicts[0]?.right.path ?? ''}`
      : `workspace roots overlap in ${String(conflicts.length)} pairs`)
    this.name = 'WorkspaceRootConflictError'
  }
}

/** Raised when a start completes after a newer activation superseded it. */
export class WorkspaceActivationStaleError extends WorkspaceError {
  /**
   * @param workspaceId - superseded activation target.
   */
  constructor(readonly workspaceId: string) {
    super('WORKSPACE_ACTIVATION_STALE', `workspace activation superseded: ${workspaceId}`)
    this.name = 'WorkspaceActivationStaleError'
  }
}
