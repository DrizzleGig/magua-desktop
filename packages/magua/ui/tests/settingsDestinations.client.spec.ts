import { describe, expect, it } from 'vitest'
import { en, ja, ko, zh, zhTW } from '../src/client/locales.ts'
import type { SettingsSectionId } from '../src/client/settings/settings-groups.ts'
import {
  DEFAULT_SETTINGS_DESTINATION,
  LEGACY_SECTION_DESTINATION,
  SETTINGS_DESTINATIONS,
  destinationForLegacySection,
  resolveSettingsDestination,
  searchSettingsDestinations,
  settingsDestinationById,
  settingsDestinationMatchingControls,
  settingsGroupForDestination,
  type SettingsDestinationId,
} from '../src/client/settings/destinations.ts'

const DICTIONARIES: ReadonlyArray<readonly [string, Record<keyof typeof zh, string>]> = [
  ['zh', zh], ['en', en], ['zh-TW', zhTW], ['ja', ja], ['ko', ko],
]

const tZh = (key: keyof typeof zh): string => zh[key]
const tEn = (key: keyof typeof zh): string => en[key]
const tOf = (dictionary: Record<keyof typeof zh, string>) => (key: keyof typeof zh): string => dictionary[key]

function ids(query: string, t: (key: keyof typeof zh) => string): readonly SettingsDestinationId[] {
  return searchSettingsDestinations(query, t).map(destination => destination.id)
}

describe('ten direct settings destinations', () => {
  it('defines the ten ids in navigation order with their real scope', () => {
    expect(SETTINGS_DESTINATIONS.map(destination => destination.id)).toEqual([
      'appearance', 'general', 'connections', 'notifications', 'about',
      'preferences', 'tiers', 'memory', 'extensions', 'data',
    ])
    expect(SETTINGS_DESTINATIONS.filter(destination => destination.scope === 'global').map(destination => destination.id))
      .toEqual(['appearance', 'general', 'connections', 'notifications', 'about'])
    expect(SETTINGS_DESTINATIONS.filter(destination => destination.scope === 'workspace').map(destination => destination.id))
      .toEqual(['preferences', 'tiers', 'memory', 'extensions', 'data'])
    expect(DEFAULT_SETTINGS_DESTINATION).toBe('preferences')
  })

  it('localizes every title, note, alias, and keyword in all five languages', () => {
    for (const [locale, dictionary] of DICTIONARIES) {
      for (const destination of SETTINGS_DESTINATIONS) {
        for (const key of [destination.label, destination.note, destination.aliases, destination.keywords, ...destination.controls] as const) {
          expect(dictionary[key], `${locale} ${destination.id} ${key}`).toBeTypeOf('string')
          expect(dictionary[key].trim().length, `${locale} ${destination.id} ${key}`).toBeGreaterThan(0)
        }
      }
    }
  })

  it('maps every legacy section into a destination and keeps every section reachable', () => {
    expect(LEGACY_SECTION_DESTINATION).toEqual({
      models: 'connections',
      writing: 'preferences',
      privacy: 'memory',
      storage: 'data',
      retention: 'data',
      appearance: 'appearance',
      shortcuts: 'notifications',
      notifications: 'notifications',
      advanced: 'about',
      extensions: 'extensions',
    })
    const legacyIds: readonly SettingsSectionId[] = [
      'models', 'writing', 'privacy', 'storage', 'retention',
      'appearance', 'shortcuts', 'notifications', 'advanced', 'extensions',
    ]
    const reachable = new Set(SETTINGS_DESTINATIONS.flatMap(destination => destination.legacySections))
    for (const legacy of legacyIds) {
      expect(destinationForLegacySection(legacy)).toBe(LEGACY_SECTION_DESTINATION[legacy])
      expect(reachable.has(legacy), legacy).toBe(true)
    }
    const byId = new Map(SETTINGS_DESTINATIONS.map(destination => [destination.id, destination]))
    for (const [legacy, destinationId] of Object.entries(LEGACY_SECTION_DESTINATION)) {
      expect(byId.get(destinationId)?.legacySections).toContain(legacy)
    }
  })

  it('resolves direct ids and legacy ids while rejecting unknown ids', () => {
    expect(resolveSettingsDestination('tiers')).toBe('tiers')
    expect(resolveSettingsDestination('models')).toBe('connections')
    expect(resolveSettingsDestination('writing')).toBe('preferences')
    expect(resolveSettingsDestination('privacy')).toBe('memory')
    expect(resolveSettingsDestination('storage')).toBe('data')
    expect(resolveSettingsDestination('retention')).toBe('data')
    expect(resolveSettingsDestination('shortcuts')).toBe('notifications')
    expect(resolveSettingsDestination('advanced')).toBe('about')
    expect(resolveSettingsDestination('')).toBeUndefined()
    expect(resolveSettingsDestination('no-such-section')).toBeUndefined()
    expect(settingsDestinationById('connections').legacySections).toEqual(['models'])
  })

  it('stays compatible with the legacy five-group parents', () => {
    expect(settingsGroupForDestination('appearance')).toBe('create')
    expect(settingsGroupForDestination('general')).toBe('create')
    expect(settingsGroupForDestination('connections')).toBe('models')
    expect(settingsGroupForDestination('tiers')).toBe('models')
    expect(settingsGroupForDestination('notifications')).toBe('system')
    expect(settingsGroupForDestination('about')).toBe('system')
    expect(settingsGroupForDestination('memory')).toBe('storage')
    expect(settingsGroupForDestination('data')).toBe('storage')
    expect(settingsGroupForDestination('extensions')).toBe('extensions')
    expect(settingsGroupForDestination('preferences')).toBe('create')
  })
})

describe('localized destination search', () => {
  it('returns every destination in navigation order for a blank query', () => {
    expect(ids('', tZh)).toEqual(SETTINGS_DESTINATIONS.map(destination => destination.id))
    expect(ids('   ', tEn)).toEqual(SETTINGS_DESTINATIONS.map(destination => destination.id))
  })

  it('matches the current language title', () => {
    expect(ids('服务连接', tZh)).toEqual(['connections'])
    expect(ids('通知与快捷键', tZh)).toEqual(['notifications'])
    expect(ids('Writing preferences', tEn)).toEqual(['preferences'])
  })

  it('matches functional aliases beyond the title', () => {
    expect(ids('键盘', tZh)).toEqual(['notifications'])
    expect(ids('Theme', tEn)).toEqual(['appearance'])
    expect(ids('API', tZh)).toEqual(['connections'])
    expect(ids('备份', tZh)).toEqual(['data'])
  })

  it('matches feature keywords beyond titles and aliases', () => {
    expect(ids('强调色', tZh)).toEqual(['appearance'])
    expect(ids('模型发现', tZh)).toEqual(['connections'])
    expect(ids('字数预算', tZh)).toEqual(['tiers'])
    expect(ids('迁移预演', tZh)).toEqual(['data'])
    expect(ids('retention', tEn)).toEqual(['data'])
  })

  it('finds the appearance destination by its scene background and density controls', () => {
    expect(ids('云海', tZh)).toEqual(['appearance'])
    expect(ids('紧凑', tZh)).toEqual(['appearance'])
    expect(ids('Cloud sea', tEn)).toEqual(['appearance'])
    expect(ids('場景背景', tOf(zhTW))).toEqual(['appearance'])
    expect(ids('シーン背景', tOf(ja))).toEqual(['appearance'])
    expect(ids('조밀', tOf(ko))).toEqual(['appearance'])
  })

  it('requires every whitespace-separated term and normalizes width and case', () => {
    expect(ids('API KEY', tEn)).toEqual(['connections'])
    expect(ids('ＡＰＩ　key', tEn)).toEqual(['connections'])
    expect(ids('API appearance', tEn)).toEqual([])
  })

  it('searches only the active language dictionary', () => {
    expect(ids('外观', tEn)).toEqual([])
    expect(ids('Theme', tZh)).toEqual([])
    // Stable English ids stay searchable from every locale.
    expect(ids('appearance', tZh)).toEqual(['appearance'])
    expect(ids('外観', tOf(ja))).toEqual(['appearance'])
    expect(ids('외관', tOf(ko))).toEqual(['appearance'])
    expect(ids('外觀', tOf(zhTW))).toEqual(['appearance'])
  })

  it('returns an empty result for a query with no matching destination', () => {
    expect(ids('zzz-no-such-setting', tZh)).toEqual([])
    expect(ids('不存在的设置项', tZh)).toEqual([])
  })

  it('matches the visible control labels owned by each destination', () => {
    expect(ids('界面语言', tZh)).toEqual(['general'])
    expect(ids('正文字体', tZh)).toEqual(['appearance'])
    expect(ids('正文字号', tZh)).toEqual(['appearance'])
    expect(ids('正文行距', tZh)).toEqual(['appearance'])
    expect(ids('命令快捷键', tZh)).toEqual(['notifications'])
    expect(ids('写作预算', tZh)).toEqual(['tiers'])
    expect(ids('回收站保留条数', tZh)).toEqual(['data'])
    expect(ids('Base URL', tEn)).toEqual(['connections'])
  })

  it('lists the matching visible control labels in page order and clears them for blank queries', () => {
    const appearance = settingsDestinationById('appearance')
    expect(settingsDestinationMatchingControls(appearance, '正文字体', tZh)).toEqual(['正文字体'])
    expect(settingsDestinationMatchingControls(appearance, '正文字号 行距', tZh)).toEqual(['正文字号', '正文行距'])
    expect(settingsDestinationMatchingControls(appearance, '外观', tZh)).toEqual([])
    expect(settingsDestinationMatchingControls(appearance, '   ', tZh)).toEqual([])
    expect(settingsDestinationMatchingControls(appearance, '正文字体', tEn)).toEqual([])
  })
})
