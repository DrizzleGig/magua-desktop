/**
 * Fail-closed gate for the creative workspace's Host process.
 *
 * The ACL fence covers shell commands, not the Host main process or arbitrary
 * plugin code running inside it. Creative mode stays usable without such code
 * (built-in UI plus declarative skills), so a creative profile that carries a
 * third-party dependency, bundle, or patch-inserted plugin is refused instead
 * of running that code unfenced. The profile patch and the home-level user
 * patch are limited to the exact entries Desktop generates for a managed
 * creative workspace plus locale, built-in theme and text provider preferences. Every other entry,
 * patch key, config key, value type, and `!!js` sentinel is refused. Other
 * modes keep their installed plugins.
 *
 * The allowlist covers the files loaded at Host start; it cannot stop another
 * process of the same user from editing these files between the check and the
 * Loader reading them, or from replacing files in the installed runtime.
 * @module magua-desktop/workspace-plugin-guard
 */

import { isCreativeProviderPatch } from '@magua/workspace-core/creative-provider'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadOptionalPatches } from '@deepseek-ai/dsh-app-boot'
import type { ModeId } from '@magua/workspace-core'

/** One reason a creative profile cannot start its Host. */
export interface CreativePluginRisk {
  /** How the risk was introduced. */
  readonly kind: 'dependency' | 'bundle' | 'insert' | 'group' | 'expression' | 'override'
  /** Declared package or entry id, or the patch path of a refused value. */
  readonly name: string
}

const CORE_BUNDLES = new Set([
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  // rc.4 adds its packaged host to every managed Desktop profile.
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
  risks: CreativePluginRisk[],
  seen: Set<object>,
): void {
  if (!isRecord(value) || seen.has(value)) return
  seen.add(value)
  if (typeof Reflect.get(value, '__jsExpr') === 'string') {
    risks.push({ kind: 'expression', name: path })
    return
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => { collectExpressionRisks(item, `${path}[${String(index)}]`, risks, seen) })
    return
  }
  for (const [key, item] of Object.entries(value)) collectExpressionRisks(item, `${path}.${key}`, risks, seen)
}

function validateAllowedPatch(patch: Record<string, unknown>, path: string, risks: CreativePluginRisk[]): void {
  const id = patch.id
  // Synchronizing the desktop theme writes this exact core preference after first activation.
  // Reject any additional keys, unknown palette, substituted package or home-level override.
  if (id === 'ui-theme' && path.startsWith('patch[') && patch.name === '@deepseek-ai/dsh-client-ui-theme'
    && Object.keys(patch).length === 3 && isPlainObject(patch.config) && Object.keys(patch.config).length === 1
    && (patch.config.preference === 'light' || patch.config.preference === 'dark' || patch.config.preference === 'system')) return
  if (path.startsWith('patch[') && isCreativeProviderPatch(patch)) return
  const allowed = typeof id === 'string' ? ALLOWED_PATCHES.get(id) : undefined
  if (allowed === undefined) {
    risks.push({ kind: 'override', name: typeof id === 'string' ? `${path}.id=${id}` : `${path}.id` })
    return
  }
  const allowedPatchKeys = allowed.name === undefined ? new Set(['id', 'config']) : new Set(['id', 'config', 'name'])
  for (const key of Object.keys(patch)) {
    if (!allowedPatchKeys.has(key)) risks.push({ kind: 'override', name: `${path}.${key}` })
  }
  if (allowed.name !== undefined && Object.hasOwn(patch, 'name') && patch.name !== allowed.name) {
    risks.push({ kind: 'override', name: `${path}.name` })
  }
  const config = patch.config
  if (!isPlainObject(config)) {
    risks.push({ kind: 'override', name: `${path}.config` })
    return
  }
  const allowedConfigKeys = new Set(allowed.configKeys)
  for (const key of Object.keys(config)) {
    if (!allowedConfigKeys.has(key)) risks.push({ kind: 'override', name: `${path}.config.${key}` })
  }
  for (const key of allowed.stringKeys) {
    if (!Object.hasOwn(config, key) || typeof config[key] !== 'string') {
      risks.push({ kind: 'override', name: `${path}.config.${key}` })
    }
  }
  for (const key of allowed.stringArrayKeys) {
    const value = config[key]
    if (!Object.hasOwn(config, key) || !Array.isArray(value)) {
      risks.push({ kind: 'override', name: `${path}.config.${key}` })
      continue
    }
    value.forEach((item, index) => {
      if (typeof item !== 'string') risks.push({ kind: 'override', name: `${path}.config.${key}[${String(index)}]` })
    })
  }
}

function collectPatchRisks(
  patches: readonly unknown[],
  origin: 'patch' | 'homePatch',
  risks: CreativePluginRisk[],
  seen: Set<object>,
): void {
  for (const [index, patch] of patches.entries()) {
    const path = `${origin}[${String(index)}]`
    collectExpressionRisks(patch, path, risks, seen)
    if (!isPlainObject(patch)) {
      risks.push({ kind: 'override', name: path })
      continue
    }
    if (Object.hasOwn(patch, 'insert')) {
      if (Array.isArray(patch.insert) && patch.insert.length > 0) {
        for (const entry of patch.insert) risks.push({ kind: 'insert', name: insertedName(entry) })
      } else {
        risks.push({ kind: 'insert', name: 'unnamed' })
      }
      continue
    }
    if (patch.group) {
      risks.push({ kind: 'group', name: typeof patch.id === 'string' ? patch.id : 'unnamed' })
      continue
    }
    validateAllowedPatch(patch, path, risks)
  }
}

/**
 * List plugin code or non-allowlisted patch data a creative profile would load.
 *
 * The home-level `$DSH_HOME/cordis.patch.yml` is located two directories above
 * the profile and, when present, checked with the same rules.
 * @param profileDir - DSH profile directory holding package.json and cordis.patch.yml.
 * @returns risk rows; absent patch files contribute none, while an unreadable or malformed one throws.
 */
export function findCreativePluginRisks(profileDir: string): CreativePluginRisk[] {
  const risks: CreativePluginRisk[] = []
  const packageJson = JSON.parse(readFileSync(join(profileDir, 'package.json'), 'utf8')) as ProfilePackage
  for (const name of Object.keys(packageJson.dependencies ?? {})) risks.push({ kind: 'dependency', name })
  for (const name of packageJson.dsh?.profile?.bundles ?? []) {
    if (!CORE_BUNDLES.has(name)) risks.push({ kind: 'bundle', name })
  }
  const seen = new Set<object>()
  const profilePatches = loadOptionalPatches('magua-desktop', join(profileDir, 'cordis.patch.yml')) ?? []
  collectPatchRisks(profilePatches, 'patch', risks, seen)
  const homePatches = loadOptionalPatches('magua-desktop', join(profileDir, '..', '..', 'cordis.patch.yml')) ?? []
  collectPatchRisks(homePatches, 'homePatch', risks, seen)
  return risks
}

/**
 * Refuse to start a creative workspace that would load third-party plugin code.
 * @param modeId - workspace product mode.
 * @param profileDir - target DSH profile directory.
 * @throws Error naming every offending plugin when creative mode is unsafe.
 */
export function assertCreativeWorkspacePluginsDisabled(modeId: ModeId, profileDir: string): void {
  if (modeId !== 'creative') return
  const risks = findCreativePluginRisks(profileDir)
  if (risks.length === 0) return
  const summary = risks.map(risk => `${risk.kind}:${risk.name}`).join(', ')
  throw new Error(`创造模式暂不加载任意插件代码，请先在“设置 → 插件”移除：${summary}`)
}
