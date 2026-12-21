/** The runtime descriptor stores the engine release. Magua has a separate product identity. */

import { gt, prerelease, valid } from 'semver'
import { DESKTOP_HOST_PROTOCOL_VERSION } from './host-protocol.ts'

/** Release facts embedded in the bundled runtime descriptor. */
export interface DesktopRelease {
  readonly schemaVersion: 1
  /** Exact version used by both Desktop Host and `@deepseek-ai/dsh`. */
  readonly version: string
  readonly hostProtocolVersion: typeof DESKTOP_HOST_PROTOCOL_VERSION
  readonly nodeVersion: string
  readonly pnpmVersion: string
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

/** Validate release data read from an installed or packaged filesystem resource. */
export function parseDesktopRelease(value: unknown): DesktopRelease {
  if (!isRecord(value) || value.schemaVersion !== 1 || typeof value.version !== 'string'
    || valid(value.version) === null || value.hostProtocolVersion !== DESKTOP_HOST_PROTOCOL_VERSION
    || typeof value.nodeVersion !== 'string' || valid(value.nodeVersion) === null
    || typeof value.pnpmVersion !== 'string' || valid(value.pnpmVersion) === null) {
    throw new Error('dsh desktop: invalid desktop release metadata')
  }
  return {
    schemaVersion: 1,
    version: value.version,
    hostProtocolVersion: DESKTOP_HOST_PROTOCOL_VERSION,
    nodeVersion: value.nodeVersion,
    pnpmVersion: value.pnpmVersion,
  }
}

/** Product lineage, distinct from the engine, legacy installers and each other. */
export const MAGUA_PRODUCT = 'magua.windows.preview'
export const MAGUA_STABLE_PRODUCT = 'magua.windows.desktop'
export const MAGUA_MAC_PREVIEW = 'com.maguanovel.desktop.preview'
export interface MaguaIdentity {
  readonly product: typeof MAGUA_PRODUCT | typeof MAGUA_STABLE_PRODUCT | typeof MAGUA_MAC_PREVIEW
  readonly version: string
  readonly runtime: string
}

/** Require an explicit engine pin even when the product happens to have the same version. */
export function maguaIdentity(manifest: unknown): MaguaIdentity {
  if (!isRecord(manifest) || (manifest.maguaProduct !== MAGUA_PRODUCT && manifest.maguaProduct !== MAGUA_STABLE_PRODUCT
    && manifest.maguaProduct !== MAGUA_MAC_PREVIEW)
    || typeof manifest.version !== 'string' || valid(manifest.version) !== manifest.version
    || (manifest.maguaProduct === MAGUA_STABLE_PRODUCT && prerelease(manifest.version) !== null)
    || typeof manifest.maguaRuntimeVersion !== 'string' || valid(manifest.maguaRuntimeVersion) !== manifest.maguaRuntimeVersion) {
    throw new Error('Magua: invalid desktop identity or missing runtime pin')
  }
  return { product: manifest.maguaProduct, version: manifest.version, runtime: manifest.maguaRuntimeVersion }
}

/** Validate the independent engine version, protocol, architecture and platform before Host startup. */
export function assertMaguaRuntime(identity: MaguaIdentity, descriptor: {
  schemaVersion: number; release: unknown; platform: string; arch: string
}, target: {platform: string; arch: string} = process): void {
  const engine = parseDesktopRelease(descriptor.release)
  if (descriptor.schemaVersion !== 1 || engine.version !== identity.runtime ||
      descriptor.platform !== target.platform || descriptor.arch !== target.arch) {
    throw new Error('Magua: expected DSH ' + identity.runtime + ' on ' + target.platform + '-' + target.arch)
  }
}

/** A larger version on a historical DSH channel does not establish a Magua update. */
export function maguaUpgrade(identity: MaguaIdentity, info: unknown, channel: string,
  platform: string, arch: string): boolean {
  if (!isRecord(info) || info.maguaProduct !== identity.product || info.maguaChannel !== channel
    || info.maguaPlatform !== platform || info.maguaArch !== arch || typeof info.version !== 'string'
    || valid(info.version) !== info.version || !gt(info.version, identity.version)) return false
  return prerelease(identity.version) !== null || prerelease(info.version) === null
}
