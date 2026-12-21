/** Settings overlay hash links; values use the same direct and legacy destination resolver as navigation. */
import { resolveSettingsDestination, type SettingsDestinationId } from './destinations.ts'

const SETTINGS_DEEP_LINK_KEY = 'magua-settings'

/**
 * Read a settings destination from a location hash such as `#magua-settings=appearance`.
 * Legacy section ids are mapped to their owning destination; unknown values are ignored.
 * @param hash - the browser location hash, with or without its leading `#`.
 * @returns the recognized destination, or undefined when the hash is not a valid settings link.
 */
export function settingsDeepLinkDestination(hash: string): SettingsDestinationId | undefined {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash
  if (raw === '' || !raw.includes('=')) return undefined
  const value = new URLSearchParams(raw).get(SETTINGS_DEEP_LINK_KEY)
  return value === null ? undefined : resolveSettingsDestination(value)
}

/**
 * Build the canonical settings overlay hash for one direct destination.
 * @param destination - destination to open.
 * @returns a hash that round-trips through {@link settingsDeepLinkDestination}.
 */
export function settingsDeepLinkHash(destination: SettingsDestinationId): string {
  return `#${SETTINGS_DEEP_LINK_KEY}=${encodeURIComponent(destination)}`
}
