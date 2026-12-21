/** Per-mode navigation and panel visibility for the four Magua workspaces. */
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type { MaguaIconName } from '../design/icon-names.ts'
import type { zh } from '../locales.ts'
import type { MaguaWorkspaceMode } from '../onboarding/state.ts'

/** One navigation row shown inside a workspace. */
export interface ModeNavItem {
  readonly id: MainPanelId
  readonly label: keyof typeof zh
  readonly icon: MaguaIconName
}

/** Everything the shell needs to render one mode. */
export interface ModeDefinition {
  readonly id: MaguaWorkspaceMode
  readonly defaultPanel: MainPanelId
  /** Explicit workbench panel; distinct from the first-open default for novel modes. */
  readonly workbenchPanel: MainPanelId
  readonly navItems: readonly ModeNavItem[]
  /** Mode-owned panels; global panels are allowed in every mode. */
  readonly allowedPanels: readonly MainPanelId[]
}

const panel = (id: string): MainPanelId => id as MainPanelId

/** Panel ids shared by the product shell. */
export const PANEL = {
  author: panel('magua-author'),
  conversation: panel('conversation'),
  library: panel('magua-library'),
  home: panel('magua-home'),
  materials: panel('magua-materials'),
  characters: panel('magua-characters'),
  groups: panel('magua-groups'),
  roleplay: panel('magua-roleplay'),
  creative: panel('magua-creative'),
  tasks: panel('magua-tasks'),
  settings: panel('magua-settings'),
  market: panel('dsh-market'),
  onboarding: panel('magua-onboarding'),
} as const

/** Panels that every mode can open, kept out of mode-owned navigation. */
export const GLOBAL_PANELS: readonly MainPanelId[] = [PANEL.settings, PANEL.market]

/** Navigation rows shared by every mode, rendered after the mode rows. */
export const GLOBAL_NAV: readonly ModeNavItem[] = [
  { id: PANEL.settings, label: 'nav.settings', icon: 'settings' },
  { id: PANEL.market, label: 'nav.market', icon: 'tile' },
]

const NOVEL_NAV: readonly ModeNavItem[] = [
  { id: PANEL.conversation, label: 'nav.conversation', icon: 'chat' },
  { id: PANEL.library, label: 'nav.library', icon: 'lib' },
  { id: PANEL.home, label: 'nav.workbench', icon: 'edit' },
  { id: PANEL.materials, label: 'nav.materials', icon: 'files' },
  { id: PANEL.characters, label: 'nav.characters', icon: 'person' },
  { id: PANEL.tasks, label: 'nav.tasks', icon: 'task' },
]

const FANFIC_NAV: readonly ModeNavItem[] = [
  { id: PANEL.conversation, label: 'nav.conversation', icon: 'chat' },
  { id: PANEL.library, label: 'nav.library', icon: 'lib' },
  { id: PANEL.home, label: 'nav.fanficWorkbench', icon: 'edit' },
  { id: PANEL.materials, label: 'nav.materials', icon: 'files' },
  { id: PANEL.characters, label: 'nav.characters', icon: 'person' },
  { id: PANEL.tasks, label: 'nav.tasks', icon: 'task' },
]

const ROLEPLAY_NAV: readonly ModeNavItem[] = [
  { id: PANEL.conversation, label: 'nav.conversation', icon: 'chat' },
  { id: PANEL.roleplay, label: 'nav.roleplay', icon: 'role' },
  { id: PANEL.characters, label: 'nav.characters', icon: 'person' },
  { id: PANEL.groups, label: 'nav.groups', icon: 'people' },
]

const CREATIVE_NAV: readonly ModeNavItem[] = [
  { id: PANEL.conversation, label: 'nav.conversation', icon: 'chat' },
  { id: PANEL.creative, label: 'nav.creative', icon: 'box' },
  { id: PANEL.materials, label: 'nav.materials', icon: 'files' },
]

const MODE_DEFINITIONS: Record<MaguaWorkspaceMode, ModeDefinition> = {
  novel: {
    id: 'novel',
    defaultPanel: PANEL.conversation,
    workbenchPanel: PANEL.home,
    navItems: NOVEL_NAV,
    allowedPanels: NOVEL_NAV.map(item => item.id),
  },
  fanfic: {
    id: 'fanfic',
    defaultPanel: PANEL.conversation,
    workbenchPanel: PANEL.home,
    navItems: FANFIC_NAV,
    allowedPanels: FANFIC_NAV.map(item => item.id),
  },
  roleplay: {
    id: 'roleplay',
    defaultPanel: PANEL.roleplay,
    workbenchPanel: PANEL.roleplay,
    navItems: ROLEPLAY_NAV,
    allowedPanels: ROLEPLAY_NAV.map(item => item.id),
  },
  creative: {
    id: 'creative',
    defaultPanel: PANEL.creative,
    workbenchPanel: PANEL.creative,
    navItems: CREATIVE_NAV,
    allowedPanels: CREATIVE_NAV.map(item => item.id),
  },
}

/** @param mode - workspace mode. @returns its definition. */
export function modeDefinition(mode: MaguaWorkspaceMode): ModeDefinition {
  return MODE_DEFINITIONS[mode]
}

/** @param mode - workspace mode. @returns the mode's navigation rows. */
export function navItemsForMode(mode: MaguaWorkspaceMode): readonly ModeNavItem[] {
  return MODE_DEFINITIONS[mode].navItems
}

/** @param mode - workspace mode. @returns its default panel. */
export function defaultPanelForMode(mode: MaguaWorkspaceMode): MainPanelId {
  return MODE_DEFINITIONS[mode].defaultPanel
}

/**
 * @param mode - workspace mode.
 * @returns the explicit workbench panel for that mode.
 */
export function workbenchPanelForMode(mode: MaguaWorkspaceMode): MainPanelId {
  return MODE_DEFINITIONS[mode].workbenchPanel
}

/** @param panelId - main panel id. @returns whether every mode may open it without a mode switch. */
export function isGlobalPanel(panelId: MainPanelId): boolean {
  return GLOBAL_PANELS.includes(panelId)
}

/**
 * @param mode - workspace mode.
 * @param panelId - main panel id.
 * @returns whether the mode may open the panel; onboarding and global panels are allowed everywhere.
 */
export function isPanelAllowed(mode: MaguaWorkspaceMode, panelId: MainPanelId): boolean {
  if (panelId === PANEL.onboarding || isGlobalPanel(panelId)) return true
  return MODE_DEFINITIONS[mode].allowedPanels.includes(panelId)
}

/**
 * @param panelId - main panel id.
 * @returns the modes that own the panel, in launcher order; empty for global or unknown panels.
 */
export function modesForPanel(panelId: MainPanelId): readonly MaguaWorkspaceMode[] {
  return (Object.keys(MODE_DEFINITIONS) as MaguaWorkspaceMode[])
    .filter(mode => MODE_DEFINITIONS[mode].allowedPanels.includes(panelId))
}
