// @vitest-environment jsdom
/** Rollback feedback and actions for replacement local Skill installs in settings. */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  LocalSkillBackupEntry, LocalSkillManifest, LocalSkillSummary, LocalSkillTrashEntry,
} from '@magua/api-novel/types'
import { SettingsContent, type SettingsContentProps, type SettingsFace } from '../src/client/SettingsPage.tsx'
import {
  ExtensionsSection, type ExtensionsSectionProps, type PendingSkillRollback,
} from '../src/client/settings/sections/ExtensionsSection.tsx'
import { zh } from '../src/client/locales.ts'

function unused(): never {
  throw new Error('unused settings face stub')
}

function makeSkill(name: string, overrides: Partial<LocalSkillSummary> = {}): LocalSkillSummary {
  return {
    name,
    description: 'Skill description',
    enabled: true,
    path: `/skills/${name}`,
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  }
}

const replacementSkill = makeSkill('voice', { description: 'new version', version: '2.0.0' })
const previousSkill = makeSkill('voice', { description: 'previous version', version: '1.0.0' })
const trashEntry: LocalSkillTrashEntry = {
  id: 'trash-1',
  name: 'voice',
  removedAt: '2026-12-16T00:00:00.000Z',
}

function makeFace(overrides: Partial<SettingsFace> = {}): SettingsFace {
  return {
    currentLocale: () => 'zh-CN',
    switchLocale: () => {},
    loadStatus: async () => ({ ready: false }),
    listBooks: async () => [],
    listBackups: async () => [],
    createBackup: async () => unused(),
    openLibraryPage: () => {},
    listTasks: async () => [],
    openTasksPage: () => {},
    openMarketPage: () => {},
    closeRightbar: () => {},
    loadCredential: async () => ({ configured: false, writable: true }),
    saveCredential: async () => {},
    clearCredential: async () => {},
    saveCustomProvider: async () => {},
    discoverProviderModels: async () => [],
    listCustomProviders: async () => [],
    removeCustomProvider: async () => {},
    listLocalSkills: async () => [],
    installLocalSkill: async () => unused(),
    setLocalSkillEnabled: async () => unused(),
    removeLocalSkill: async () => unused(),
    listLocalSkillTrash: async () => [],
    restoreLocalSkill: async () => unused(),
    rollbackLocalSkill: async () => unused(),
    loadSkillCatalog: async () => unused(),
    reconcileSkillCatalog: async () => [],
    reportSkillIssue: async () => unused(),
    listSkillReports: async () => [],
    resolveSkillReport: async () => unused(),
    getWritingBudget: async () => 0,
    setWritingBudget: async () => 0,
    writingBudgetStatus: async () => ({ limit: 0, used: 0, remaining: 0 }),
    listDemandPosts: async () => [],
    createDemandPost: async () => unused(),
    setDemandPostStatus: async () => unused(),
    voteDemandPost: async () => unused(),
    unvoteDemandPost: async () => unused(),
    claimDemandPost: async () => unused(),
    releaseDemandClaim: async () => unused(),
    currentThemePreference: () => 'system',
    setThemePreference: () => {},
    ...overrides,
  }
}

function makeExtensionsProps(overrides: Partial<ExtensionsSectionProps> = {}): ExtensionsSectionProps {
  return {
    advancedTools: false,
    skills: [replacementSkill],
    skillTrash: [],
    skillPath: '',
    skillBusy: false,
    skillError: null,
    skillNotice: null,
    catalogUrl: '',
    catalog: null,
    skillReconciliation: [],
    skillReports: [],
    reportReason: '',
    reportBusy: false,
    budgetStatus: null,
    budgetDraft: '',
    budgetBusy: false,
    catalogBusy: false,
    catalogError: null,
    demands: [],
    demandFilter: 'all',
    demandBusy: false,
    demandError: null,
    demandTitleDraft: '',
    demandBodyDraft: '',
    demandCategoryDraft: 'feature',
    t: key => zh[key],
    onAdvancedToolsChange: () => {},
    onOpenMarket: () => {},
    onSkillPathChange: () => {},
    onInstallSkill: () => {},
    onToggleSkill: () => {},
    onRemoveSkill: () => {},
    onRestoreSkill: () => {},
    onCatalogUrlChange: () => {},
    onLoadCatalog: () => {},
    onReportReasonChange: () => {},
    onReportSkill: () => {},
    onResolveReport: () => {},
    onBudgetDraftChange: () => {},
    onSaveBudget: () => {},
    onDemandFilterChange: () => {},
    onVoteDemand: () => {},
    onClaimDemand: () => {},
    onDemandTitleChange: () => {},
    onDemandBodyChange: () => {},
    onDemandCategoryChange: () => {},
    onCreateDemand: () => {},
    onSetDemandStatus: () => {},
    ...overrides,
  }
}

function renderSettings(face: SettingsFace) {
  const props: SettingsContentProps = {
    ...face,
    destination: 'extensions',
    t: ((key: keyof typeof zh) => zh[key]) as SettingsContentProps['t'],
  }
  return render(<SettingsContent {...props} />)
}

function submitInstall(source: string): void {
  fireEvent.change(screen.getByLabelText(zh['settings.skillInstallPlaceholder']), { target: { value: source } })
  fireEvent.click(screen.getByRole('button', { name: zh['settings.skillInstall'] }))
}

async function findEnabledRollbackButton(): Promise<HTMLButtonElement> {
  await waitFor(() => {
    const button = screen.getByRole('button', { name: zh['settings.skillRollback'] }) as HTMLButtonElement
    expect(button.disabled).toBe(false)
  })
  return screen.getByRole('button', { name: zh['settings.skillRollback'] }) as HTMLButtonElement
}

afterEach(() => { cleanup() })

describe('ExtensionsSection rollback control', () => {
  it('renders a button-type rollback action only while pending, sends its backup id, and disables while busy', () => {
    const onRollbackSkill = vi.fn()
    const pending: PendingSkillRollback = { id: 'backup-1', name: 'voice' }
    const { rerender } = render(
      <ExtensionsSection {...makeExtensionsProps({ pendingSkillRollback: pending, onRollbackSkill })} />,
    )
    const button = screen.getByRole('button', { name: zh['settings.skillRollback'] })
    expect(button.getAttribute('type')).toBe('button')
    expect(screen.getByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeTruthy()
    fireEvent.click(button)
    expect(onRollbackSkill).toHaveBeenCalledTimes(1)
    expect(onRollbackSkill).toHaveBeenCalledWith('backup-1')

    rerender(
      <ExtensionsSection
        {...makeExtensionsProps({
          pendingSkillRollback: pending, skillBusy: true, skillRollbackBusy: true, onRollbackSkill,
        })}
      />,
    )
    const busy = screen.getByRole('button', { name: zh['settings.skillRollingBack'] }) as HTMLButtonElement
    expect(busy.disabled).toBe(true)
    fireEvent.click(busy)
    expect(onRollbackSkill).toHaveBeenCalledTimes(1)

    rerender(<ExtensionsSection {...makeExtensionsProps({ pendingSkillRollback: null, onRollbackSkill })} />)
    expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
  })
})

describe('settings rollback after local Skill installation', () => {
  it('offers rollback for a backup id, prevents duplicate clicks, and clears after success refreshes the list', async () => {
    let listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill, backupId: 'backup-1' }))
    let settleRollback: ((value: LocalSkillSummary) => void) | undefined
    const rollbackLocalSkill = vi.fn((_id: string) => new Promise<LocalSkillSummary>((resolve) => {
      settleRollback = resolve
    }))
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, rollbackLocalSkill }))
    submitInstall('/skills/voice-next')

    const button = await findEnabledRollbackButton()
    expect(installLocalSkill).toHaveBeenCalledWith('/skills/voice-next')
    expect(screen.getByText(`${zh['settings.skillInstalled']}：voice`)).toBeTruthy()
    expect(screen.getByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeTruthy()
    const refreshesBeforeRollback = listLocalSkills.mock.calls.length
    fireEvent.click(button)
    const rollingBack = screen.getByRole('button', { name: zh['settings.skillRollingBack'] }) as HTMLButtonElement
    expect(rollingBack.disabled).toBe(true)
    fireEvent.click(rollingBack)
    expect(rollbackLocalSkill).toHaveBeenCalledTimes(1)
    expect(rollbackLocalSkill).toHaveBeenCalledWith('backup-1')

    listed = [previousSkill]
    await act(async () => { settleRollback?.(previousSkill) })
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: zh['settings.skillRollingBack'] })).toBeNull()
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
      expect(screen.getByText(`${zh['settings.skillRolledBack']}：voice`)).toBeTruthy()
      expect(screen.getByText('voice · v1.0.0')).toBeTruthy()
    })
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
    expect(listLocalSkills.mock.calls.length).toBeGreaterThan(refreshesBeforeRollback)
  })

  it('keeps the pending rollback after failure and retries the same backup id', async () => {
    let listed = [replacementSkill]
    let attempts = 0
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill, backupId: 'backup-1' }))
    const rollbackLocalSkill = vi.fn(async (_id: string): Promise<LocalSkillSummary> => {
      attempts += 1
      if (attempts === 1) throw new Error('回滚失败')
      listed = [previousSkill]
      return previousSkill
    })
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, rollbackLocalSkill }))
    submitInstall('/skills/voice-next')

    fireEvent.click(await findEnabledRollbackButton())
    expect(await screen.findByText('回滚失败')).toBeTruthy()
    expect(screen.queryByText(`${zh['settings.skillRolledBack']}：voice`)).toBeNull()
    expect(screen.getByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeTruthy()
    fireEvent.click(await findEnabledRollbackButton())

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
      expect(screen.getByText(`${zh['settings.skillRolledBack']}：voice`)).toBeTruthy()
    })
    expect(rollbackLocalSkill).toHaveBeenCalledTimes(2)
    expect(rollbackLocalSkill).toHaveBeenNthCalledWith(1, 'backup-1')
    expect(rollbackLocalSkill).toHaveBeenNthCalledWith(2, 'backup-1')
  })

  it('does not offer rollback when an install has no backup id', async () => {
    const listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill }))
    renderSettings(makeFace({ listLocalSkills, installLocalSkill }))
    submitInstall('/skills/voice')

    await waitFor(() => {
      expect(installLocalSkill).toHaveBeenCalledWith('/skills/voice')
      expect(screen.getByText(`${zh['settings.skillInstalled']}：voice`)).toBeTruthy()
      const toggleButton = screen.getByRole('button', { name: zh['settings.skillDisable'] }) as HTMLButtonElement
      expect(toggleButton.disabled).toBe(false)
      expect(listLocalSkills.mock.calls.length).toBeGreaterThanOrEqual(2)
    })
    expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
  })

  it('clears the pending rollback after a later install without a backup id', async () => {
    const listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn()
      .mockResolvedValueOnce({ skill: replacementSkill, backupId: 'backup-1' })
      .mockResolvedValueOnce({ skill: makeSkill('fresh', { version: '1.0.0' }) })
    const rollbackLocalSkill = vi.fn(async () => previousSkill)
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, rollbackLocalSkill }))
    submitInstall('/skills/voice-next')
    await findEnabledRollbackButton()

    submitInstall('/skills/fresh')
    await waitFor(() => {
      expect(installLocalSkill).toHaveBeenCalledTimes(2)
      expect(screen.getByText(`${zh['settings.skillInstalled']}：fresh`)).toBeTruthy()
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
    })
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
    expect(rollbackLocalSkill).not.toHaveBeenCalled()
  })

  it('targets the newest backup id when another replacement install follows', async () => {
    const listed = [replacementSkill]
    const newestSkill = makeSkill('voice', { description: 'newest version', version: '3.0.0' })
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn()
      .mockResolvedValueOnce({ skill: replacementSkill, backupId: 'backup-2' })
      .mockResolvedValueOnce({ skill: newestSkill, backupId: 'backup-3' })
    const rollbackLocalSkill = vi.fn(async () => replacementSkill)
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, rollbackLocalSkill }))
    submitInstall('/skills/voice-v2')
    await findEnabledRollbackButton()

    submitInstall('/skills/voice-v3')
    await waitFor(() => { expect(installLocalSkill).toHaveBeenCalledTimes(2) })
    fireEvent.click(await findEnabledRollbackButton())

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
      expect(screen.getByText(`${zh['settings.skillRolledBack']}：voice`)).toBeTruthy()
    })
    expect(rollbackLocalSkill).toHaveBeenCalledTimes(1)
    expect(rollbackLocalSkill).toHaveBeenCalledWith('backup-3')
  })

  it('clears the pending rollback after a successful skill toggle', async () => {
    const listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill, backupId: 'backup-1' }))
    const setLocalSkillEnabled = vi.fn(async () => ({ ...replacementSkill, enabled: false }))
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, setLocalSkillEnabled }))
    submitInstall('/skills/voice-next')
    await findEnabledRollbackButton()

    fireEvent.click(screen.getByRole('button', { name: zh['settings.skillDisable'] }))
    await waitFor(() => {
      expect(setLocalSkillEnabled).toHaveBeenCalledWith('voice', false)
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
    })
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
  })

  it('clears the pending rollback after a successful skill removal', async () => {
    const listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill, backupId: 'backup-1' }))
    const removeLocalSkill = vi.fn(async () => trashEntry)
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, removeLocalSkill }))
    submitInstall('/skills/voice-next')
    await findEnabledRollbackButton()

    fireEvent.click(screen.getByRole('button', { name: zh['settings.skillRemove'] }))
    await waitFor(() => {
      expect(removeLocalSkill).toHaveBeenCalledWith('voice')
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
    })
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
  })

  it('clears the pending rollback after a successful trash restore', async () => {
    const listed = [replacementSkill]
    const listLocalSkills = vi.fn(async () => listed)
    const listLocalSkillTrash = vi.fn(async () => [trashEntry])
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill, backupId: 'backup-1' }))
    const restoreLocalSkill = vi.fn(async () => previousSkill)
    renderSettings(makeFace({ listLocalSkills, listLocalSkillTrash, installLocalSkill, restoreLocalSkill }))
    submitInstall('/skills/voice-next')
    await findEnabledRollbackButton()

    fireEvent.click(screen.getByText(zh['settings.skillRestore']))
    await waitFor(() => {
      expect(restoreLocalSkill).toHaveBeenCalledWith('trash-1')
      expect(screen.queryByRole('button', { name: zh['settings.skillRollback'] })).toBeNull()
    })
    expect(screen.queryByText(`${zh['settings.skillRollbackAvailable']}：voice`)).toBeNull()
  })

  it('lists persisted rollback backups after reopening settings and rolls one back by id', async () => {
    const backup: LocalSkillBackupEntry = {
      id: '2026-12-17T00-00-00-000Z~voice~disabled',
      name: 'voice',
      previousEnabled: false,
      createdAt: '2026-12-17T00:00:00.000Z',
    }
    const listLocalSkillBackups = vi.fn(async () => [backup])
    const rollbackLocalSkill = vi.fn(async () => previousSkill)
    renderSettings(makeFace({ listLocalSkillBackups, rollbackLocalSkill }))
    expect(await screen.findByText(zh['settings.skillBackups'])).toBeTruthy()
    expect(screen.getByText(`voice · ${zh['settings.skillDisable']}`)).toBeTruthy()
    fireEvent.click(await findEnabledRollbackButton())
    await waitFor(() => { expect(rollbackLocalSkill).toHaveBeenCalledWith(backup.id) })
  })

  it('previews a candidate local skill before installing', async () => {
    const listLocalSkills = vi.fn(async () => [replacementSkill])
    const installLocalSkill = vi.fn(async () => ({ skill: replacementSkill }))
    const inspectLocalSkill = vi.fn(async (source: string) => source === '/skills/voice'
      ? {
        name: 'voice',
        description: 'current version',
        version: '2.0.0',
        files: [{ path: 'SKILL.md', bytes: 100, sha256: 'old' }, { path: 'old.md', bytes: 10, sha256: 'old-extra' }],
        totalBytes: 110,
      }
      : {
        name: 'voice',
        description: 'next version',
        version: '3.0.0',
        files: [
          { path: 'SKILL.md', bytes: 120, sha256: 'new' },
          { path: 'reference.md', bytes: 80, sha256: 'ref' },
        ],
        totalBytes: 200,
      })
    renderSettings(makeFace({ listLocalSkills, installLocalSkill, inspectLocalSkill }))
    fireEvent.change(screen.getByLabelText(zh['settings.skillInstallPlaceholder']), {
      target: { value: '/skills/voice-next' },
    })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.skillPreview'] }))
    await waitFor(() => { expect(inspectLocalSkill).toHaveBeenCalledWith('/skills/voice-next') })
    expect(await screen.findByText(/voice.*v3\.0\.0/u)).toBeTruthy()
    expect(screen.getByText('next version')).toBeTruthy()
    expect(screen.getByText('当前版本 → 预览版本：2.0.0 → 3.0.0')).toBeTruthy()
    expect(screen.getByText('文件：2 个 · 200 字节')).toBeTruthy()
    expect(await screen.findByText('文件差异：新增 1 · 删除 1 · 修改 1')).toBeTruthy()
    expect(screen.getByText('+ reference.md')).toBeTruthy()
    expect(screen.getByText('- old.md')).toBeTruthy()
    expect(screen.getByText('~ SKILL.md')).toBeTruthy()
    expect(inspectLocalSkill).toHaveBeenCalledWith('/skills/voice')
    expect(screen.getByText(zh['settings.skillPreviewReplaces'])).toBeTruthy()
    expect(screen.getByText(zh['settings.skillPreviewDeclarative'])).toBeTruthy()
    expect(installLocalSkill).not.toHaveBeenCalled()
  })

  it('ignores a preview that resolves after the skill path changed', async () => {
    let resolveOld!: (preview: LocalSkillManifest) => void
    const oldInspect = new Promise<LocalSkillManifest>((resolve) => { resolveOld = resolve })
    const inspectLocalSkill = vi.fn((source: string): Promise<LocalSkillManifest> => (
      source === '/skills/old'
        ? oldInspect
        : Promise.resolve({ name: 'new-skill', description: 'new version', version: '2.0.0' })
    ))
    renderSettings(makeFace({
      listLocalSkills: async () => [],
      inspectLocalSkill,
      installLocalSkill: async () => unused(),
    }))
    const input = screen.getByLabelText(zh['settings.skillInstallPlaceholder'])
    fireEvent.change(input, { target: { value: '/skills/old' } })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.skillPreview'] }))
    await waitFor(() => { expect(inspectLocalSkill).toHaveBeenCalledWith('/skills/old') })
    fireEvent.change(input, { target: { value: '/skills/new' } })
    await act(async () => {
      resolveOld({ name: 'old-skill', description: 'old version', version: '1.0.0' })
      await oldInspect
    })
    expect(screen.queryByText(/old-skill/u)).toBeNull()
    await waitFor(() => {
      expect((screen.getByRole('button', { name: zh['settings.skillPreview'] }) as HTMLButtonElement).disabled).toBe(false)
    })
    fireEvent.click(screen.getByRole('button', { name: zh['settings.skillPreview'] }))
    await waitFor(() => { expect(inspectLocalSkill).toHaveBeenCalledWith('/skills/new') })
    expect(await screen.findByText(/new-skill.*v2\.0\.0/u)).toBeTruthy()
    expect(screen.queryByText(/old-skill/u)).toBeNull()
  })
})
