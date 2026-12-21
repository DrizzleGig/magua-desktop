/** Identifies one of the four Magua product workspaces. */
export type ModeId = 'novel' | 'fanfic' | 'roleplay' | 'creative'

/** Lifecycle state of one workspace manifest. */
export type WorkspaceStatus = 'preparing' | 'ready' | 'migrating' | 'blocked' | 'disabled'

/** Writable business roots owned by one workspace. */
export interface WorkspaceDataRoots {
  /** Novel or fanfic library root. */
  readonly library: string
  /** Writing or creative task records. */
  readonly tasks: string
  /** Workspace backup and snapshot root. */
  readonly backups: string
}

/** Runtime configuration resolved by the desktop workspace controller. */
export interface WorkspaceRuntime {
  /** Opaque reference to the workspace-owned Harness home. */
  readonly homeRef: string
  /** Profile directory name under that home. */
  readonly profile: string
  /** Default agent preset for new sessions in this workspace. */
  readonly defaultPreset: string
  /** Default DSH workspace record, when the workspace controller has created one. */
  readonly defaultDshWorkspaceId?: string
}

/** Versioned ownership manifest for one product workspace. */
export interface WorkspaceManifest {
  /** Manifest schema version. */
  readonly schemaVersion: 1
  /** Stable product workspace id. */
  readonly workspaceId: string
  /** Local profile id. */
  readonly profileId: string
  /** Product mode that owns this workspace. */
  readonly modeId: ModeId
  /** Author-facing display name. */
  readonly displayName: string
  /** Generation of the storage layout; changes only through migration or rebind. */
  readonly storageGeneration: number
  /** Runtime configuration. */
  readonly runtime: WorkspaceRuntime
  /** Writable business roots. */
  readonly dataRoots: WorkspaceDataRoots
  /** Current lifecycle state. */
  readonly status: WorkspaceStatus
  /** ISO-8601 creation instant. */
  readonly createdAt: string
}

/** One writable root, labelled by its workspace and purpose. */
export interface RootEntry {
  /** Product workspace that owns the root. */
  readonly workspaceId: string
  /** Root purpose such as `library` or `tasks`. */
  readonly kind: string
  /** Absolute root path as written in the manifest. */
  readonly path: string
}

/** Relation between two canonical roots. */
export type RootRelation = 'same' | 'contains' | 'contained' | 'disjoint'

/** Two roots that cannot both be writable because they overlap. */
export interface RootConflict {
  /** First conflicting root. */
  readonly left: RootEntry
  /** Second conflicting root. */
  readonly right: RootEntry
  /** Overlap relation. */
  readonly relation: Exclude<RootRelation, 'disjoint'>
}

/** Lifecycle state of one migration ledger entry. */
export type MigrationStatus = 'planned' | 'copied' | 'verified' | 'activated' | 'failed'

/** One idempotent migration record for a copied object. */
export interface MigrationEntry {
  /** Migration batch id. */
  readonly migrationId: string
  /** Source object family such as `session` or `book`. */
  readonly sourceType: string
  /** Source object id. */
  readonly sourceId: string
  /** Source content digest. */
  readonly sourceDigest: string
  /** Destination workspace id. */
  readonly targetWorkspaceId: string
  /** Destination object id once created. */
  readonly targetId?: string
  /** Current migration state. */
  readonly status: MigrationStatus
  /** Failure detail for a failed entry. */
  readonly error?: string
}

/** Counts by migration status. */
export interface MigrationSummary {
  /** Total entries. */
  readonly total: number
  /** Count per status. */
  readonly byStatus: Readonly<Record<MigrationStatus, number>>
  /** Entries whose content is verified or activated. */
  readonly committed: number
  /** Failed entries. */
  readonly failed: number
}

/** Cross-mode operations an author can request explicitly. */
export type CrossModeOperation = 'list' | 'preview' | 'copy' | 'reference' | 'write'

/** One explicit cross-mode access request. */
export interface CrossModeRequest {
  /** Workspace issuing the request. */
  readonly viewerWorkspaceId: string
  /** Workspace that owns the object. */
  readonly sourceWorkspaceId: string
  /** Requested operation. */
  readonly operation: CrossModeOperation
  /** Whether the author opened the explicit reader for this object. */
  readonly explicit: boolean
  /** Whether the author confirmed a copy or fixed reference. */
  readonly confirmed?: boolean
}

/** Reason a cross-mode request was denied. */
export type CrossModeDenialCode =
  | 'CROSS_MODE_LIST_DENIED'
  | 'CROSS_MODE_EXPLICIT_REQUIRED'
  | 'CROSS_MODE_CONFIRM_REQUIRED'
  | 'CROSS_MODE_WRITE_DENIED'

/** Result of one cross-mode policy decision. */
export type CrossModeDecision =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly code: CrossModeDenialCode; readonly reason: string }
