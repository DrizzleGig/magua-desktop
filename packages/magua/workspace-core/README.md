---
description: "Workspace identity, writable-root ownership, migration ledger entries and the cross-mode access policy used by Magua R23."
kind: "package-library"
---

# @magua/workspace-core

## Summary

This package holds the pure R23 workspace rules shared by the desktop controller, the Host plugins and the migration tool: the four fixed mode ids and their default presets, manifest validation, writable-root overlap detection, idempotent migration ledger keys, preset-based legacy ownership suggestions, the fixed global-preference allowlist and the default-hidden cross-mode access policy. Its filesystem rehearsal copies a migration plan, verifies digests, refuses overwrite, and leaves sources unchanged.

It has no Electron, React or Cordis dependency. `realpath` and directory existence checks for root binding stay with the caller; the migration rehearsal only reads and copies the explicit files in its plan.

## Use this package

```ts
import {
  findRootConflicts,
  parseWorkspaceSet,
  authorizeCrossMode,
  inferModeFromPreset,
} from '@magua/workspace-core'

const manifests = parseWorkspaceSet(rawManifests, 'win32')
const conflicts = findRootConflicts(entries, 'win32')
const suggested = inferModeFromPreset('fanfic')
const decision = authorizeCrossMode({
  viewerWorkspaceId: 'ws-novel',
  sourceWorkspaceId: 'ws-fanfic',
  operation: 'preview',
  explicit: true,
})
```

### Modes and manifests

`MODE_IDS` fixes the four product modes. `MODE_PRESETS` maps each mode to its default agent preset. `parseWorkspaceManifest` validates one version-1 manifest; `parseWorkspaceSet` also rejects duplicate workspace ids and any pair of writable roots that are equal or contain each other. The check is lexical: `canonicalRoot` resolves `.` and `..`, collapses trailing separators and lowercases on Windows, but it does not resolve symlinks or junctions.

### Migration ledger

`MigrationEntry` records one source-to-target copy. String fields are validated as non-empty but preserved verbatim, so a filename with leading or trailing whitespace keeps the same identity in its key and persisted record. `migrationKey` is the idempotency identity; `dedupeMigrationEntries` preserves the first attempt and returns later duplicates. `summarizeMigration` counts planned, copied, verified, activated and failed entries. `inferModeFromPreset` marks `long-form` as medium confidence because it is also the historical default. `MigrationLedger` reads the current file on every call and serializes writes to one ledger path across all in-process instances. `recordMany` validates the whole batch, merges it under that path lock, gives every record one timestamp, and commits the result with one atomic file replacement.

### Filesystem rehearsal

`runMigrationRehearsal` checks that each source and target stays inside its supplied root, the source is a regular file, and the source digest matches. A missing target is copied and verified; an identical target is accepted without writing; a different target is failed rather than overwritten. Sources are never deleted or rewritten, and a second run reports zero copied bytes. `dryRun` returns `planned` entries without touching targets.

### Registry and runtime

`WorkspaceRegistry` stores `workspace-registry.json` plus one `workspaces/<id>/workspace.json` per mode, validates every manifest through `parseWorkspaceSet`, and writes atomically. `create` writes a `preparing` manifest; the caller binds roots and starts the host. `setActive` persists the active id.

`WorkspaceRuntimeManager` owns one injected host per workspace. Concurrent starts are deduplicated, a failure in one workspace does not change another, `activate` commits only after the target is ready, and stopping the active workspace clears the active pointer. The manager is transport-neutral; Desktop supplies the real host factory.

### Cross-mode access

`authorizeCrossMode` is the default-hidden policy: a workspace never lists another workspace; a preview needs an explicit reader; copy and fixed reference need explicit plus confirmation; a cross-workspace write is always denied. The caller still owns the actual snapshot, digest and copy transaction.

### Global preferences

The browser-safe `@magua/workspace-core/preferences` subpath fixes the global allowlist, each key's value domain, schema-1 document parsing and the pure revision-checked update plan. Font size accepts canonical decimals from 8 to 72 and line height from 1 to 4, preserving legal legacy choices outside the named presets. Accent, scene-background, interface-density and built-in light/dark/system theme preferences accept only the same fixed IDs as their appearance controls. A successful changed plan increments revision once and returns a receipt; stale revisions, unknown keys and invalid values return a structured rejection with the latest snapshot. Unknown persisted fields invalidate the whole document. Desktop owns atomic persistence and IPC; this package performs no I/O, copying, migration or synchronization.

## Known Limitations and Deferred Work

- Symlink and junction resolution is a caller responsibility; the rehearsal rejects a symbolic-link source and requires a regular target file.
- The rehearsal copies one explicit file per entry; it does not delete source data or roll back copied targets. Ledger serialization covers callers in one Node.js process; it does not coordinate separate processes.
- The registry does not create business roots or start hosts; Desktop binds roots and supplies the runtime factory. It also does not delete or garbage-collect unreferenced manifests.
- The runtime manager does not implement window connections, cookies, `activationId` or stale-response rejection; those belong to the Desktop controller.
- The manifest does not yet define extension activation, schedule targets or session ownership records; those arrive with R23b.
- The cross-mode policy decides permission only; it does not create snapshots, copy plans or source references.
- Global preference parsing does not migrate legacy per-workspace localStorage values or synchronize live consumers; Desktop persistence and renderer adoption remain separate.
