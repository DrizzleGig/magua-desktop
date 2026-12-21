/** Magua workspace identity, root ownership, migration and cross-mode policy. */
export { authorizeCrossMode } from './cross-mode.ts'
export { WorkspaceActivationStaleError, WorkspaceError, WorkspaceRootConflictError } from './errors.ts'
export type { WorkspaceErrorCode } from './errors.ts'
export { runMigrationRehearsal } from './migration-files.ts'
export type { MigrationFileEntry, MigrationRehearsalReport, MigrationRehearsalResult } from './migration-files.ts'
export { DIRECTORY_MIGRATION_LIMITS, planDirectoryMigration } from './migration-plan.ts'
export type { DirectoryMigrationLimits, DirectoryMigrationPlan, DirectoryMigrationSkip } from './migration-plan.ts'
export { MigrationLedger } from './ledger.ts'
export type { MigrationLedgerEntry } from './ledger.ts'
export {
  parseMigrationEntry,
  dedupeMigrationEntries,
  isCommittedStatus,
  isMigrationStatus,
  isTerminalStatus,
  MIGRATION_STATUSES,
  migrationKey,
  summarizeMigration,
} from './migration.ts'
export { WorkspaceRegistry } from './registry.ts'
export type { WorkspaceRegistryOptions } from './registry.ts'
export { WorkspaceRuntimeManager } from './runtime.ts'
export type {
  WorkspaceRuntimeFactory,
  WorkspaceRuntimeHost,
  WorkspaceRuntimeSnapshot,
  WorkspaceRuntimeStatus,
} from './runtime.ts'
export {
  parseWorkspaceManifest,
  parseWorkspaceSet,
  workspaceRootEntries,
} from './manifest.ts'
export {
  assertWorkspaceHostRuntimeIdentity,
  capabilitiesForMode,
  parseWorkspaceHostIdentity,
  WORKSPACE_HOST_IDENTITY_FILE,
  workspaceHostIdentity,
} from './host-identity.ts'
export type { WorkspaceHostCapabilities, WorkspaceHostIdentity } from './host-identity.ts'
export {
  inferModeFromPreset,
  isModeId,
  MODE_IDS,
  MODE_PRESETS,
  modeForPreset,
  presetForMode,
} from './modes.ts'
export type { PresetConfidence, PresetInference } from './modes.ts'
export { suggestBookOwnership, suggestSessionOwnership } from './ownership.ts'
export type { LegacyBookEvidence, LegacySessionEvidence, OwnershipSuggestion } from './ownership.ts'
export {
  assertNoRootConflicts,
  canonicalRoot,
  findRootConflicts,
  pathSyntax,
  rootContains,
  rootRelation,
} from './roots.ts'
export type { PathSyntax } from './roots.ts'
export type {
  CrossModeDecision,
  CrossModeDenialCode,
  CrossModeOperation,
  CrossModeRequest,
  MigrationEntry,
  MigrationStatus,
  MigrationSummary,
  ModeId,
  RootConflict,
  RootEntry,
  RootRelation,
  WorkspaceDataRoots,
  WorkspaceManifest,
  WorkspaceRuntime,
  WorkspaceStatus,
} from './types.ts'
