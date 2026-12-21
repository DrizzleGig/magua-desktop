/** Ten direct settings destinations, legacy section resolution, and localized search. */
import type { MaguaIconName } from '../design/icon-names.ts'
import type { zh } from '../locales.ts'
import type { PreferenceScope } from './PreferenceScope.ts'
import type { SettingsGroupId, SettingsSectionId } from './settings-groups.ts'

/** Direct destination ids shown by the settings navigation. */
export type SettingsDestinationId =
  | 'appearance'
  | 'general'
  | 'connections'
  | 'notifications'
  | 'about'
  | 'preferences'
  | 'tiers'
  | 'memory'
  | 'extensions'
  | 'data'

/** Locale key used by destination titles, notes, aliases, and keywords. */
export type SettingsDestinationText = keyof typeof zh

/** One destination definition shared by navigation, search, and scope markers. */
export interface SettingsDestination {
  readonly id: SettingsDestinationId
  /** Whether the page owns global basics or values of the current workspace. */
  readonly scope: PreferenceScope
  /** Legacy five-group parent kept for compatibility with the previous navigation. */
  readonly group: SettingsGroupId
  readonly icon: MaguaIconName
  readonly label: SettingsDestinationText
  readonly note: SettingsDestinationText
  /** Pipe-separated localized alternative names used by search. */
  readonly aliases: SettingsDestinationText
  /** Pipe-separated localized feature keywords used by search. */
  readonly keywords: SettingsDestinationText
  /** Locale keys of visible controls owned by this destination, in page order. */
  readonly controls: readonly SettingsDestinationText[]
  /** Existing section components this destination reuses; empty until its feature work lands. */
  readonly legacySections: readonly SettingsSectionId[]
}

/** The ten direct destinations in navigation order. */
export const SETTINGS_DESTINATIONS = [
  {
    id: 'appearance',
    scope: 'global',
    group: 'create',
    icon: 'swatch',
    label: 'settings.destination.appearance',
    note: 'settings.destination.appearanceNote',
    aliases: 'settings.destination.appearanceAliases',
    keywords: 'settings.destination.appearanceKeywords',
    controls: [
      'settings.theme', 'settings.accent', 'settings.background', 'settings.density',
      'settings.fontFamily', 'settings.fontSize', 'settings.lineHeight', 'settings.typographyPreview',
    ],
    legacySections: ['appearance'],
  },
  {
    id: 'general',
    scope: 'global',
    group: 'create',
    icon: 'tune',
    label: 'settings.destination.general',
    note: 'settings.destination.generalNote',
    aliases: 'settings.destination.generalAliases',
    keywords: 'settings.destination.generalKeywords',
    controls: ['settings.language'],
    legacySections: [],
  },
  {
    id: 'connections',
    scope: 'global',
    group: 'models',
    icon: 'connect',
    label: 'settings.destination.connections',
    note: 'settings.destination.connectionsNote',
    aliases: 'settings.destination.connectionsAliases',
    keywords: 'settings.destination.connectionsKeywords',
    controls: [
      'settings.apiKey', 'settings.customProvider', 'settings.providerName', 'settings.providerRoute',
      'settings.providerBaseUrl', 'settings.providerModel', 'settings.providerKey', 'settings.testProvider',
    ],
    legacySections: ['models'],
  },
  {
    id: 'notifications',
    scope: 'global',
    group: 'system',
    icon: 'bell',
    label: 'settings.destination.notifications',
    note: 'settings.destination.notificationsNote',
    aliases: 'settings.destination.notificationsAliases',
    keywords: 'settings.destination.notificationsKeywords',
    controls: [
      'settings.tasks', 'settings.activeTasks', 'settings.nextTask', 'settings.openTasks',
      'settings.shortcutPalette', 'settings.commandShortcuts', 'settings.shortcutReset',
    ],
    legacySections: ['notifications', 'shortcuts'],
  },
  {
    id: 'about',
    scope: 'global',
    group: 'system',
    icon: 'book',
    label: 'settings.destination.about',
    note: 'settings.destination.aboutNote',
    aliases: 'settings.destination.aboutAliases',
    keywords: 'settings.destination.aboutKeywords',
    controls: ['settings.version', 'settings.kernel', 'settings.runtime', 'settings.tab.advanced'],
    legacySections: ['advanced'],
  },
  {
    id: 'preferences',
    scope: 'workspace',
    group: 'create',
    icon: 'pen',
    label: 'settings.destination.preferences',
    note: 'settings.destination.preferencesNote',
    aliases: 'settings.destination.preferencesAliases',
    keywords: 'settings.destination.preferencesKeywords',
    controls: ['settings.autosave'],
    legacySections: ['writing'],
  },
  {
    id: 'tiers',
    scope: 'workspace',
    group: 'models',
    icon: 'sliders',
    label: 'settings.destination.tiers',
    note: 'settings.destination.tiersNote',
    aliases: 'settings.destination.tiersAliases',
    keywords: 'settings.destination.tiersKeywords',
    controls: [
      'settings.tiers.defaultTier', 'settings.tiers.effort', 'settings.tiers.model',
      'settings.tiers.provider', 'settings.writingBudget',
    ],
    legacySections: [],
  },
  {
    id: 'memory',
    scope: 'workspace',
    group: 'storage',
    icon: 'layers',
    label: 'settings.destination.memory',
    note: 'settings.destination.memoryNote',
    aliases: 'settings.destination.memoryAliases',
    keywords: 'settings.destination.memoryKeywords',
    controls: [
      'settings.memory.state', 'materials.tab.memory', 'materials.tab.canon',
      'roleplay.confirmedMemory', 'roleplay.relationshipMemory',
      'settings.telemetry', 'settings.writePolicy', 'settings.dataRoot',
    ],
    legacySections: ['privacy'],
  },
  {
    id: 'extensions',
    scope: 'workspace',
    group: 'extensions',
    icon: 'box',
    label: 'settings.destination.extensions',
    note: 'settings.destination.extensionsNote',
    aliases: 'settings.destination.extensionsAliases',
    keywords: 'settings.destination.extensionsKeywords',
    controls: [
      'settings.advancedTools', 'settings.localSkills', 'settings.skillCatalog',
      'settings.demandBoard', 'settings.skillReports',
    ],
    legacySections: ['extensions'],
  },
  {
    id: 'data',
    scope: 'workspace',
    group: 'storage',
    icon: 'data',
    label: 'settings.destination.data',
    note: 'settings.destination.dataNote',
    aliases: 'settings.destination.dataAliases',
    keywords: 'settings.destination.dataKeywords',
    controls: [
      'settings.books', 'settings.words', 'settings.backups', 'settings.createBackup', 'settings.openLibrary',
      'settings.trashKeep', 'settings.trashMaxAge', 'settings.backupKeep',
    ],
    legacySections: ['storage', 'retention'],
  },
] as const satisfies readonly SettingsDestination[]

/** Destination selected when settings opens without a legacy section. */
export const DEFAULT_SETTINGS_DESTINATION: SettingsDestinationId = 'preferences'

/** Destination that receives each legacy section id. */
export const LEGACY_SECTION_DESTINATION = {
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
} as const satisfies Record<SettingsSectionId, SettingsDestinationId>

/**
 * Check whether a raw id is one of the ten destinations.
 * @param value - candidate id from storage, a link, or a command.
 * @returns true when the value is a destination id.
 */
export function isSettingsDestinationId(value: string): value is SettingsDestinationId {
  return SETTINGS_DESTINATIONS.some(destination => destination.id === value)
}

/**
 * Resolve a destination id to its definition.
 * @param id - destination id.
 * @returns the destination definition; unknown ids fall back to the default destination.
 */
export function settingsDestinationById(id: SettingsDestinationId): SettingsDestination {
  return SETTINGS_DESTINATIONS.find(destination => destination.id === id)
    ?? SETTINGS_DESTINATIONS.find(destination => destination.id === DEFAULT_SETTINGS_DESTINATION)
    ?? SETTINGS_DESTINATIONS[0]
}

/**
 * Map a legacy settings section id to its direct destination.
 * @param section - legacy section id.
 * @returns the destination that owns the section's existing controls.
 */
export function destinationForLegacySection(section: SettingsSectionId): SettingsDestinationId {
  return LEGACY_SECTION_DESTINATION[section]
}

/**
 * Resolve either a direct destination id or a legacy section id.
 * Legacy ids route through {@link LEGACY_SECTION_DESTINATION}; unknown ids are rejected.
 * @param value - destination id or legacy section id read from an old entry.
 * @returns the matching destination id, or undefined for an unknown id.
 */
export function resolveSettingsDestination(value: string): SettingsDestinationId | undefined {
  if (isSettingsDestinationId(value)) return value
  return Object.hasOwn(LEGACY_SECTION_DESTINATION, value)
    ? LEGACY_SECTION_DESTINATION[value as SettingsSectionId]
    : undefined
}

/**
 * Resolve the legacy five-group parent of a destination.
 * @param destination - direct destination id.
 * @returns the group id used by the previous five-group navigation.
 */
export function settingsGroupForDestination(destination: SettingsDestinationId): SettingsGroupId {
  return settingsDestinationById(destination).group
}

function normalizeSearchText(value: string): string {
  return value.normalize('NFKC').toLowerCase()
}

function searchParts(value: string): string[] {
  return normalizeSearchText(value)
    .split('|')
    .map(part => part.trim())
    .filter(part => part !== '')
}

/**
 * Build the searchable haystack of one destination in the active locale.
 * The title, localized aliases, keywords, visible control labels, and stable id are included.
 * @param destination - destination definition.
 * @param t - locale lookup for the active language.
 * @returns normalized searchable text.
 */
export function settingsDestinationSearchText(
  destination: SettingsDestination,
  t: (key: SettingsDestinationText) => string,
): string {
  return [
    t(destination.label),
    ...searchParts(t(destination.aliases)),
    ...searchParts(t(destination.keywords)),
    ...destination.controls.map(control => t(control)),
    destination.id,
  ].map(normalizeSearchText).join('\n')
}

/**
 * Filter destinations by the active locale's titles, aliases, keywords, and visible control labels.
 * Every whitespace-separated query term must appear; equal matches keep navigation order.
 * @param query - user-entered search text; blank text returns every destination.
 * @param t - locale lookup for the active language.
 * @returns matching destinations in navigation order.
 */
export function searchSettingsDestinations(
  query: string,
  t: (key: SettingsDestinationText) => string,
): readonly SettingsDestination[] {
  const terms = normalizeSearchText(query.trim()).split(/\s+/).filter(term => term !== '')
  if (terms.length === 0) return SETTINGS_DESTINATIONS
  return SETTINGS_DESTINATIONS.filter((destination) => {
    const text = settingsDestinationSearchText(destination, t)
    return terms.every(term => text.includes(term))
  })
}

/**
 * List the visible controls that explain a destination's search match.
 * @param destination - matched destination whose controls are examined.
 * @param query - user-entered search text; a term matches a control when it appears in that control's label.
 * @param t - locale lookup for the active language.
 * @returns localized matching control labels in page order; blank queries return none.
 */
export function settingsDestinationMatchingControls(
  destination: SettingsDestination,
  query: string,
  t: (key: SettingsDestinationText) => string,
): readonly string[] {
  const terms = normalizeSearchText(query.trim()).split(/\s+/).filter(term => term !== '')
  if (terms.length === 0) return []
  return destination.controls
    .map(control => t(control))
    .filter(label => {
      const normalized = normalizeSearchText(label)
      return terms.some(term => normalized.includes(term))
    })
}
