/**
 * Host-side workspace identity gate.
 *
 * Desktop writes an identity record into each workspace profile and passes the
 * same workspace id, mode, and preset on the Host command line. The Host checks
 * both before loading any profile plugin, so a renderer, a stale profile, or a
 * hand-edited manifest cannot make it serve a workspace under the wrong mode.
 * For modes without the `pluginCode` capability (creative), the Host repeats
 * the third-party plugin scan instead of trusting Desktop's guard. The profile
 * patch and the home-level user patch are limited to the exact entries Desktop
 * generates for a managed creative workspace plus locale, built-in theme and text provider preferences.
 * Every other entry, patch key, config key, value type, and `!!js` sentinel is
 * refused.
 *
 * The allowlist covers the files loaded at Host start; it cannot stop another
 * process of the same user from editing these files between the check and the
 * Loader reading them, or from replacing files in the installed runtime.
 * @module magua-desktop-host/workspace-identity
 */

import { isCreativeProviderPatch } from '@magua/workspace-core/creative-provider'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadOptionalPatches } from '@deepseek-ai/dsh-app-boot'
import {
  assertWorkspaceHostRuntimeIdentity,
  parseWorkspaceHostIdentity,
  WORKSPACE_HOST_IDENTITY_FILE,
} from '@magua/workspace-core'

/** Identity fields Desktop passes on the Host command line. */
export interface WorkspaceHostLaunchIdentity {
  /** Registry workspace id. */
  readonly workspaceId: string
  /** Product mode owning the workspace. */
  readonly modeId: string
  /** Agent preset fixed by that mode. */
  readonly presetId: string
}

const CORE_BUNDLES = new Set([
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  '@deepseek-ai/dsh-desktop-host',
  '@deepseek-ai/dsh-magua-market',
])

interface ProfilePackage {
  readonly dependencies?: Record<string, string>
  readonly dsh?: { readonly profile?: { readonly bundles?: readonly string[] } }
}

interface AllowedPatch {
  readonly name?: string
  readonly configKeys: readonly string[]
  readonly stringKeys: readonly string[]
  readonly stringArrayKeys: readonly string[]
}

/** Exact id-targeted patch entries a managed creative workspace may contain. */
const ALLOWED_PATCHES: ReadonlyMap<string, AllowedPatch> = new Map([
  ['workspace-controller', {
    configKeys: ['documentsDirectory'],
    stringKeys: ['documentsDirectory'],
    stringArrayKeys: [],
  }],
  ['fs-sandbox', {
    configKeys: ['forbiddenReadRoots'],
    stringKeys: [],
    stringArrayKeys: ['forbiddenReadRoots'],
  }],
  ['sandbox', {
    configKeys: ['windowsAclFenceSid'],
    stringKeys: ['windowsAclFenceSid'],
    stringArrayKeys: [],
  }],
  ['novel-host', {
    configKeys: ['libraryRoot', 'backupRoot', 'tasksRoot', 'workspacePreset'],
    stringKeys: ['libraryRoot', 'backupRoot', 'tasksRoot', 'workspacePreset'],
    stringArrayKeys: [],
  }],
  ['locale', {
    name: '@deepseek-ai/dsh-client-locale',
    configKeys: ['preference'],
    stringKeys: ['preference'],
    stringArrayKeys: [],
  }],
])

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (!isRecord(value) || Array.isArray(value)) return false
  const prototype: unknown = Object.getPrototypeOf(value)
  return prototype === Object.prototype || prototype === null
}

function insertedName(entry: unknown): string {
  if (!isRecord(entry)) return 'unnamed'
  return typeof entry.id === 'string' ? entry.id : typeof entry.name === 'string' ? entry.name : 'unnamed'
}

/**
 * Record every parsed patch value that the Loader would evaluate as a `!!js`
 * expression. `parseEntryYaml` turns both `!!js` scalars and literal
 * `{ __jsExpr: string }` mappings into this sentinel, and Loader interpolation
 * evaluates it at any depth.
 */
function collectExpressionRisks(
  value: unknown,
  path: string,
  risks: string[],
  seen: Set<object>,
): void {
  if (!isRecord(value) || seen.has(value)) return
  seen.add(value)
  if (typeof Reflect.get(value, '__jsExpr') === 'string') {
    risks.push(`expression:${path}`)
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => { collectExpressionRisks(item, `${path}[${String(index)}]`, risks, seen) })
    return
  }
  for (const [key, item] of Object.entries(value)) collectExpressionRisks(item, `${path}.${key}`, risks, seen)
}

function validateAllowedPatch(patch: Record<string, unknown>, path: string, risks: string[]): void {
  const id = patch.id
  // Synchronizing the desktop theme writes this exact core preference after first activation.
  // Reject any additional keys, unknown palette, substituted package or home-level override.
  if (id === 'ui-theme' && path.startsWith('patch[') && patch.name === '@deepseek-ai/dsh-client-ui-theme'
    && Object.keys(patch).length === 3 && isPlainObject(patch.config) && Object.keys(patch.config).length === 1
    && (patch.config.preference === 'light' || patch.config.preference === 'dark' || patch.config.preference === 'system')) return
  if (path.startsWith('patch[') && isCreativeProviderPatch(patch)) return
  const allowed = typeof id === 'string' ? ALLOWED_PATCHES.get(id) : undefined
  if (allowed === undefined) {
    risks.push(`override:${typeof id === 'string' ? `${path}.id=${id}` : `${path}.id`}`)
    return
  }
  const allowedPatchKeys = allowed.name === undefined ? new Set(['id', 'config']) : new Set(['id', 'config', 'name'])
  for (const key of Object.keys(patch)) {
    if (!allowedPatchKeys.has(key)) risks.push(`override:${path}.${key}`)
  }
  if (allowed.name !== undefined && Object.hasOwn(patch, 'name') && patch.name !== allowed.name) {
    risks.push(`override:${path}.name`)
  }
  const config = patch.config
  if (!isPlainObject(config)) {
    risks.push(`override:${path}.config`)
    return
  }
  const allowedConfigKeys = new Set(allowed.configKeys)
  for (const key of Object.keys(config)) {
    if (!allowedConfigKeys.has(key)) risks.push(`override:${path}.config.${key}`)
  }
  for (const key of allowed.stringKeys) {
    if (!Object.hasOwn(config, key) || typeof config[key] !== 'string') {
      risks.push(`override:${path}.config.${key}`)
    }
  }
  for (const key of allowed.stringArrayKeys) {
    const value = config[key]
    if (!Object.hasOwn(config, key) || !Array.isArray(value)) {
      risks.push(`override:${path}.config.${key}`)
      continue
    }
    value.forEach((item, index) => {
      if (typeof item !== 'string') risks.push(`override:${path}.config.${key}[${String(index)}]`)
    })
  }
}

function collectPatchRisks(
  patches: readonly unknown[],
  origin: 'patch' | 'homePatch',
  risks: string[],
  seen: Set<object>,
): void {
  for (const [index, patch] of patches.entries()) {
    const path = `${origin}[${String(index)}]`
    collectExpressionRisks(patch, path, risks, seen)
    if (!isPlainObject(patch)) {
      risks.push(`override:${path}`)
      continue
    }
    if (Object.hasOwn(patch, 'insert')) {
      if (Array.isArray(patch.insert) && patch.insert.length > 0) {
        for (const entry of patch.insert) risks.push(`insert:${insertedName(entry)}`)
      } else {
        risks.push('insert:unnamed')
      }
      continue
    }
    if (patch.group) {
      risks.push(`group:${typeof patch.id === 'string' ? patch.id : 'unnamed'}`)
      continue
    }
    validateAllowedPatch(patch, path, risks)
  }
}

/**
 * List plugin code or non-allowlisted patch data the profile would load. Kept
 * independent from Desktop's guard so the Host enforces the capability even if
 * Desktop's check regresses.
 *
 * The home-level `$DSH_HOME/cordis.patch.yml` is located two directories above
 * the profile and, when present, checked with the same rules.
 * @param profileDir - profile with package.json and optional cordis.patch.yml.
 * @returns `kind:name` rows; absent patch files contribute none, while an unreadable or malformed one throws.
 */
export function findProfilePluginRisks(profileDir: string): string[] {
  const risks: string[] = []
  const packageJson = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')) as ProfilePackage
  for (const name of Object.keys(packageJson.dependencies ?? {})) risks.push(`dependency:${name}`)
  for (const name of packageJson.dsh?.profile?.bundles ?? []) {
    if (!CORE_BUNDLES.has(name)) risks.push(`bundle:${name}`)
  }
  const seen = new Set<object>()
  const profilePatches = loadOptionalPatches('magua-desktop', join(profileDir, 'cordis.patch.yml')) ?? []
  collectPatchRisks(profilePatches, 'patch', risks, seen)
  const homePatches = loadOptionalPatches('magua-desktop', join(profileDir, '..', '..', 'cordis.patch.yml')) ?? []
  collectPatchRisks(homePatches, 'homePatch', risks, seen)
  return risks
}

/**
 * Assert the profile identity matches the launch identity and the profile stays
 * within its declared capabilities.
 * @param profileDir - profile directory the Host is about to load.
 * @param launch - `--workspace-*` arguments supplied by Desktop.
 * @throws Error when the identity is missing, malformed, mismatched, or the
 * profile loads plugin code without the `pluginCode` capability.
 */
export function assertWorkspaceProfileIdentity(profileDir: string, launch: WorkspaceHostLaunchIdentity): void {
  let decoded: unknown
  try {
    decoded = JSON.parse(readFileSync(join(profileDir, WORKSPACE_HOST_IDENTITY_FILE), 'utf8'))
  } catch (error) {
    throw new Error(
      `workspace Host identity is missing or unreadable in ${profileDir}: `
      + (error instanceof Error ? error.message : String(error)),
    )
  }
  const identity = parseWorkspaceHostIdentity(decoded)
  assertWorkspaceHostRuntimeIdentity(identity, launch)
  if (!identity.capabilities.pluginCode) {
    const risks = findProfilePluginRisks(profileDir)
    if (risks.length > 0) {
      throw new Error(
        `workspace ${identity.workspaceId} (${identity.modeId}) does not allow plugin code: ${risks.join(', ')}`,
      )
    }
  }
  assertNovelHostPreset(profileDir, identity.presetId)
}

/**
 * Refuse a novel-host entry whose fixed workspace preset disagrees with the
 * verified Host identity. Both profile and home-level patches are checked
 * because either can override the effective novel-host config. A missing
 * entry or preset fails as well, so a managed workspace cannot silently fall
 * back to the legacy unrestricted-preset behavior.
 */
function assertNovelHostPreset(profileDir: string, presetId: string): void {
  const patches = [
    ...(loadOptionalPatches('magua-desktop', join(profileDir, 'cordis.patch.yml')) ?? []),
    ...(loadOptionalPatches('magua-desktop', join(profileDir, '..', '..', 'cordis.patch.yml')) ?? []),
  ]
  let found = false
  for (const patch of patches) {
    if (!isPlainObject(patch) || patch.id !== 'novel-host') continue
    found = true
    const config = patch.config
    if (!isPlainObject(config) || config.workspacePreset !== presetId) {
      throw new Error(
        `workspace novel-host preset does not match the workspace identity preset (${presetId})`,
      )
    }
  }
  if (!found) {
    throw new Error(
      `workspace novel-host preset does not match the workspace identity preset (${presetId})`,
    )
  }
}
