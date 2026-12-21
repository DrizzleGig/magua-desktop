/** Five-group settings navigation and legacy section mapping. */
import type { zh } from '../locales.ts'

/** Legacy settings sections and the sections introduced by the five-group layout. */
export type SettingsSectionId =
  | 'models'
  | 'writing'
  | 'privacy'
  | 'storage'
  | 'appearance'
  | 'shortcuts'
  | 'notifications'
  | 'advanced'
  | 'extensions'
  | 'retention'

/** Five top-level settings groups. */
export type SettingsGroupId = 'create' | 'models' | 'storage' | 'extensions' | 'system'

/** One settings group and its ordered sections. */
export interface SettingsGroup {
  readonly id: SettingsGroupId
  readonly label: keyof typeof zh
  readonly note: keyof typeof zh
  readonly sections: readonly SettingsSectionId[]
}

/** One settings section inside a group. */
export interface SettingsSection {
  readonly id: SettingsSectionId
  readonly label: keyof typeof zh
  readonly note: keyof typeof zh
}

/** Sections shown in the secondary navigation and rendered by the page. */
export const SETTINGS_SECTIONS = [
  { id: 'models', label: 'settings.tab.models', note: 'settings.models.note' },
  { id: 'writing', label: 'settings.tab.writing', note: 'settings.writing.note' },
  { id: 'privacy', label: 'settings.tab.privacy', note: 'settings.privacy.note' },
  { id: 'storage', label: 'settings.tab.storage', note: 'settings.storage.note' },
  { id: 'retention', label: 'settings.tab.retention', note: 'settings.retention.note' },
  { id: 'appearance', label: 'settings.tab.appearance', note: 'settings.appearance.note' },
  { id: 'shortcuts', label: 'settings.tab.shortcuts', note: 'settings.shortcuts.note' },
  { id: 'notifications', label: 'settings.tab.notifications', note: 'settings.notifications.note' },
  { id: 'advanced', label: 'settings.tab.advanced', note: 'settings.advanced.note' },
  { id: 'extensions', label: 'settings.tab.extensions', note: 'settings.extensions.note' },
] as const satisfies readonly SettingsSection[]

/** The five settings groups and their section ownership. */
export const SETTINGS_GROUPS = [
  {
    id: 'create',
    label: 'settings.group.create',
    note: 'settings.group.createNote',
    sections: ['writing', 'appearance', 'shortcuts'],
  },
  { id: 'models', label: 'settings.group.models', note: 'settings.group.modelsNote', sections: ['models'] },
  {
    id: 'storage',
    label: 'settings.group.storage',
    note: 'settings.group.storageNote',
    sections: ['storage', 'retention', 'privacy'],
  },
  {
    id: 'extensions',
    label: 'settings.group.extensions',
    note: 'settings.group.extensionsNote',
    sections: ['extensions'],
  },
  {
    id: 'system',
    label: 'settings.group.system',
    note: 'settings.group.systemNote',
    sections: ['advanced', 'notifications'],
  },
] as const satisfies readonly SettingsGroup[]

/**
 * Resolve the five-group parent of a legacy section.
 * @param section - settings section id.
 * @returns the owning group id; unknown sections fall back to creation.
 */
export function settingsGroupForTab(section: SettingsSectionId): SettingsGroupId {
  const group = SETTINGS_GROUPS.find(candidate => candidate.sections.some(item => item === section))
  return group?.id ?? 'create'
}
