import { describe, expect, it } from 'vitest'
import {
  GLOBAL_NAV, GLOBAL_PANELS, PANEL, defaultPanelForMode, isPanelAllowed,
  modeDefinition, modesForPanel, navItemsForMode, workbenchPanelForMode,
} from '../src/client/workspace/mode-registry.ts'
import { WORKSPACE_MODES, type MaguaWorkspaceMode } from '../src/client/onboarding/state.ts'

describe('workspace mode registry', () => {
  it('gives every mode a legal default panel and unique navigation targets', () => {
    for (const mode of WORKSPACE_MODES) {
      const definition = modeDefinition(mode)
      expect(definition.allowedPanels).toContain(definition.defaultPanel)
      expect(new Set(definition.navItems.map(item => item.id)).size).toBe(definition.navItems.length)
      expect(definition.navItems.every(item => isPanelAllowed(mode, item.id))).toBe(true)
      expect(navItemsForMode(mode)).toBe(definition.navItems)
      expect(defaultPanelForMode(mode)).toBe(definition.defaultPanel)
    }
  })

  it('opens novel modes in conversation and reaches their writing workbench explicitly', () => {
    expect(defaultPanelForMode('novel')).toBe(PANEL.conversation)
    expect(defaultPanelForMode('fanfic')).toBe(PANEL.conversation)
    expect(workbenchPanelForMode('novel')).toBe(PANEL.home)
    expect(workbenchPanelForMode('fanfic')).toBe(PANEL.home)
    expect(workbenchPanelForMode('roleplay')).toBe(PANEL.roleplay)
    expect(workbenchPanelForMode('creative')).toBe(PANEL.creative)
  })

  it('hides writing panels from role-play and creative modes', () => {
    const roleplay = 'roleplay' as MaguaWorkspaceMode
    expect(isPanelAllowed(roleplay, PANEL.library)).toBe(false)
    expect(isPanelAllowed(roleplay, PANEL.home)).toBe(false)
    expect(isPanelAllowed(roleplay, PANEL.materials)).toBe(false)
    expect(isPanelAllowed(roleplay, PANEL.groups)).toBe(true)

    const creative = 'creative' as MaguaWorkspaceMode
    expect(isPanelAllowed(creative, PANEL.library)).toBe(false)
    expect(isPanelAllowed(creative, PANEL.home)).toBe(false)
    expect(isPanelAllowed(creative, PANEL.characters)).toBe(false)
    expect(isPanelAllowed(creative, PANEL.tasks)).toBe(false)
    expect(isPanelAllowed(creative, PANEL.materials)).toBe(true)
  })

  it('keeps settings and the market global, and onboarding open in every mode', () => {
    expect(GLOBAL_PANELS).toEqual([PANEL.settings, PANEL.market])
    expect(GLOBAL_NAV.map(item => item.id)).toEqual([PANEL.settings, PANEL.market])
    for (const mode of WORKSPACE_MODES) {
      expect(isPanelAllowed(mode, PANEL.settings)).toBe(true)
      expect(isPanelAllowed(mode, PANEL.market)).toBe(true)
      expect(isPanelAllowed(mode, PANEL.onboarding)).toBe(true)
    }
  })

  it('names every mode that owns a shared panel', () => {
    expect(modesForPanel(PANEL.home)).toEqual(['novel', 'fanfic'])
    expect(modesForPanel(PANEL.library)).toEqual(['novel', 'fanfic'])
    expect(modesForPanel(PANEL.materials)).toEqual(['novel', 'fanfic', 'creative'])
    expect(modesForPanel(PANEL.characters)).toEqual(['novel', 'fanfic', 'roleplay'])
    expect(modesForPanel(PANEL.roleplay)).toEqual(['roleplay'])
    expect(modesForPanel(PANEL.creative)).toEqual(['creative'])
    expect(modesForPanel(PANEL.tasks)).toEqual(['novel', 'fanfic'])
    expect(modesForPanel(PANEL.groups)).toEqual(['roleplay'])
    expect(modesForPanel(PANEL.settings)).toEqual([])
  })
})
