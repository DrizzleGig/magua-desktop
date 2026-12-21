import { describe, expect, it } from 'vitest'
import {
  LEGACY_SECTION_DESTINATION,
  SETTINGS_DESTINATIONS,
  type SettingsDestinationId,
} from '../src/client/settings/destinations.ts'
import { settingsDeepLinkDestination, settingsDeepLinkHash } from '../src/client/settings/settings-link.ts'

describe('settings hash deep links', () => {
  it('round-trips every direct destination through its canonical hash', () => {
    for (const destination of SETTINGS_DESTINATIONS) {
      expect(settingsDeepLinkDestination(settingsDeepLinkHash(destination.id))).toBe(destination.id)
    }
  })

  it('maps legacy section ids to their owning destination', () => {
    for (const [section, destination] of Object.entries(LEGACY_SECTION_DESTINATION)) {
      expect(settingsDeepLinkDestination(`#magua-settings=${section}`), section).toBe(destination)
    }
    expect(settingsDeepLinkDestination('#other=1&magua-settings=shortcuts')).toBe('notifications')
  })

  it('ignores unrelated, empty, malformed, or unknown links', () => {
    for (const hash of ['', '#', '#appearance', '#other=appearance', '#magua-settings=', '#magua-settings=unknown', '#magua-settings=appearance%2Fbad']) {
      expect(settingsDeepLinkDestination(hash), hash).toBeUndefined()
    }
    expect(settingsDeepLinkHash('tiers' as SettingsDestinationId)).toBe('#magua-settings=tiers')
  })
})
