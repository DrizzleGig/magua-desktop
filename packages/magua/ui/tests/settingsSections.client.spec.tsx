// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { SettingsGroup } from '../src/client/settings/settings-groups.ts'
import { SettingsNav } from '../src/client/settings/SettingsNav.tsx'
import { WritingSection } from '../src/client/settings/sections/WritingSection.tsx'
import { RetentionSection } from '../src/client/settings/sections/RetentionSection.tsx'
import { AppearanceSection } from '../src/client/settings/sections/AppearanceSection.tsx'
import { GeneralSection } from '../src/client/settings/sections/GeneralSection.tsx'
import { ExtensionsSection } from '../src/client/settings/sections/ExtensionsSection.tsx'
import { StorageSection } from '../src/client/settings/sections/StorageSection.tsx'
import { NotificationsSection } from '../src/client/settings/sections/NotificationsSection.tsx'
import { ShortcutsSection } from '../src/client/settings/sections/ShortcutsSection.tsx'
import { PrivacySection } from '../src/client/settings/sections/PrivacySection.tsx'
import { AdvancedSection } from '../src/client/settings/sections/AdvancedSection.tsx'
import { ModelsSection } from '../src/client/settings/sections/ModelsSection.tsx'

const groups: SettingsGroup[] = [
  { id: 'create', label: 'settings.group.create', note: 'settings.group.createNote', sections: ['writing'] },
  { id: 'models', label: 'settings.group.models', note: 'settings.group.modelsNote', sections: ['models'] },
]

afterEach(() => { cleanup() })

describe('settings five-group components', () => {
  it('selects a group from the navigation', () => {
    const onSelect = vi.fn()
    render(<SettingsNav groups={groups} activeGroup="create" t={key => key} onSelect={onSelect} />)
    expect(screen.getByText('settings.group.create')).toBeTruthy()
    fireEvent.click(screen.getByText('settings.group.models'))
    expect(onSelect).toHaveBeenCalledWith(groups[1])
  })

  it('edits autosave, retention, appearance, and opens the market', () => {
    const onAutosaveChange = vi.fn()
    const onTrashKeepChange = vi.fn()
    const onLocaleChange = vi.fn()
    const onOpenMarket = vi.fn()
    render(
      <>
        <WritingSection autosave t={key => key} onAutosaveChange={onAutosaveChange} />
        <RetentionSection
          trashKeep={10}
          trashMaxAge={0}
          backupKeep={0}
          t={key => key}
          onTrashKeepChange={onTrashKeepChange}
          onTrashMaxAgeChange={() => {}}
          onBackupKeepChange={() => {}}
        />
        <GeneralSection activeLocale="zh-CN" t={key => key} onLocaleChange={onLocaleChange} />
        <AppearanceSection
          fontSize="16"
          lineHeight="1.8"
          t={key => key}
          themePreference="system"
          onThemePreferenceChange={() => {}}
          onFontSizeChange={() => {}}
          onLineHeightChange={() => {}}
        />
        <ExtensionsSection
          advancedTools
          skills={[]}
          skillTrash={[]}
          skillPath=""
          skillBusy={false}
          skillError={null}
          skillNotice={null}
          catalogUrl=""
          catalog={null}
          skillReconciliation={[]}
          skillReports={[]}
          reportReason=""
          reportBusy={false}
          budgetStatus={null}
          budgetDraft=""
          budgetBusy={false}
          catalogBusy={false}
          catalogError={null}
          demands={[]}
          demandFilter="all"
          demandBusy={false}
          demandError={null}
          demandTitleDraft=""
          demandBodyDraft=""
          demandCategoryDraft="feature"
          t={key => key}
          onAdvancedToolsChange={() => {}}
          onOpenMarket={onOpenMarket}
          onSkillPathChange={() => {}}
          onInstallSkill={() => {}}
          onToggleSkill={() => {}}
          onRemoveSkill={() => {}}
          onRestoreSkill={() => {}}
          onCatalogUrlChange={() => {}}
          onLoadCatalog={() => {}}
          onReportReasonChange={() => {}}
          onReportSkill={() => {}}
          onResolveReport={() => {}}
          onBudgetDraftChange={() => {}}
          onSaveBudget={() => {}}
          onDemandFilterChange={() => {}}
          onVoteDemand={() => {}}
          onClaimDemand={() => {}}
          onDemandTitleChange={() => {}}
          onDemandBodyChange={() => {}}
          onDemandCategoryChange={() => {}}
          onCreateDemand={() => {}}
          onSetDemandStatus={() => {}}
        />
      </>,
    )

    fireEvent.click(screen.getAllByRole('checkbox')[0]!)
    expect(onAutosaveChange).toHaveBeenCalledWith(false)

    const selects = screen.getAllByRole('combobox')
    fireEvent.change(selects[0]!, { target: { value: '20' } })
    expect(onTrashKeepChange).toHaveBeenCalledWith(20)

    const language = screen.getByRole('combobox', { name: 'settings.language' })
    fireEvent.change(language, { target: { value: 'en' } })
    expect(onLocaleChange).toHaveBeenCalledWith('en')

    fireEvent.click(screen.getByText('nav.market'))
    expect(onOpenMarket).toHaveBeenCalled()
  })

  it('renders storage, task failure, shortcuts, privacy, and version facts', () => {
    const onCreateBackup = vi.fn()
    const onRecordPalette = vi.fn()
    render(
      <>
        <StorageSection
          status={{ ready: true, root: '/library' }}
          statusError={null}
          storageError={null}
          backupNotice={null}
          backupBusy={false}
          books={[]}
          backups={[]}
          t={key => key}
          onCreateBackup={onCreateBackup}
          onOpenLibrary={() => {}}
        />
        <NotificationsSection
          total={0}
          active={0}
          next={undefined}
          taskError="boom"
          t={key => key}
          onOpenTasks={() => {}}
        />
        <ShortcutsSection
          paletteShortcut="Ctrl+P"
          commandShortcuts={{}}
          recordingShortcut={false}
          recordingCommand={null}
          shortcutError={null}
          t={key => key}
          onRecordPalette={onRecordPalette}
          onRecordCommand={() => {}}
          onClearCommand={() => {}}
          onResetPalette={() => {}}
        />
        <PrivacySection status={null} t={key => key} />
        <AdvancedSection t={key => key} />
      </>,
    )

    fireEvent.click(screen.getByText('settings.createBackup'))
    expect(onCreateBackup).toHaveBeenCalled()
    expect(screen.getByText('boom')).toBeTruthy()
    expect(screen.getByText('Ctrl+P')).toBeTruthy()
    expect(screen.getByText('settings.writePolicy')).toBeTruthy()
    expect(screen.getAllByText('0.2.3-alpha.3').length).toBeGreaterThan(0)

    fireEvent.click(screen.getAllByText('settings.shortcutRecord')[0]!)
    expect(onRecordPalette).toHaveBeenCalled()
  })

  it('lists local skills and invokes skill actions', () => {
    const onToggleSkill = vi.fn()
    const onRemoveSkill = vi.fn()
    const onInstallSkill = vi.fn()
    const onRestoreSkill = vi.fn()
    render(
      <ExtensionsSection
        advancedTools={false}
        skills={[{
          name: 'chapter-voice', description: '保持叙述口吻', enabled: true,
          path: '/tmp/chapter-voice', updatedAt: '2026-01-01T00:00:00.000Z',
        }]}
        skillTrash={[{ id: 'old~chapter-voice', name: 'chapter-voice', removedAt: 'old' }]}
        skillPath="/tmp/source"
        skillBusy={false}
        skillError={null}
        skillNotice={null}
        catalogUrl=""
        catalog={null}
        skillReconciliation={[]}
        skillReports={[]}
        reportReason=""
        reportBusy={false}
        budgetStatus={null}
        budgetDraft=""
        budgetBusy={false}
        catalogBusy={false}
        catalogError={null}
        demands={[]}
        demandFilter="all"
        demandBusy={false}
        demandError={null}
        demandTitleDraft=""
        demandBodyDraft=""
        demandCategoryDraft="feature"
        t={key => key}
        onAdvancedToolsChange={() => {}}
        onOpenMarket={() => {}}
        onSkillPathChange={() => {}}
        onInstallSkill={onInstallSkill}
        onToggleSkill={onToggleSkill}
        onRemoveSkill={onRemoveSkill}
        onRestoreSkill={onRestoreSkill}
        onCatalogUrlChange={() => {}}
        onLoadCatalog={() => {}}
        onReportReasonChange={() => {}}
        onReportSkill={() => {}}
        onResolveReport={() => {}}
        onBudgetDraftChange={() => {}}
        onSaveBudget={() => {}}
        onDemandFilterChange={() => {}}
        onVoteDemand={() => {}}
        onClaimDemand={() => {}}
        onDemandTitleChange={() => {}}
        onDemandBodyChange={() => {}}
        onDemandCategoryChange={() => {}}
        onCreateDemand={() => {}}
        onSetDemandStatus={() => {}}
      />,
    )
    expect(screen.getAllByText('chapter-voice').length).toBeGreaterThan(0)
    fireEvent.click(screen.getByText('settings.skillDisable'))
    expect(onToggleSkill).toHaveBeenCalledWith('chapter-voice', false)
    fireEvent.click(screen.getByText('settings.skillRemove'))
    expect(onRemoveSkill).toHaveBeenCalledWith('chapter-voice')
    fireEvent.click(screen.getByText('settings.skillRestore'))
    expect(onRestoreSkill).toHaveBeenCalledWith('old~chapter-voice')
    fireEvent.click(screen.getByText('settings.skillInstall'))
    expect(onInstallSkill).toHaveBeenCalled()
  })

  it('renders credential status and provider actions', () => {
    const onAddProvider = vi.fn()
    const onKeyDraftChange = vi.fn()
    render(
      <ModelsSection
        t={key => key}
        credential={{
          info: { configured: true, writable: true, masked: 'sk-***' },
          draft: '',
          busy: null,
          error: null,
        }}
        providers={[{ route: 'local', displayName: 'LM Studio', models: ['qwen'] }]}
        providerListError={null}
        form={{
          open: false,
          input: { route: '', displayName: '', baseURL: '', model: '', apiKey: '' },
          editing: null,
          busy: false,
          error: null,
          saved: false,
          testing: false,
          discovery: null,
          deleting: null,
        }}
        onKeyDraftChange={onKeyDraftChange}
        onSaveKey={() => {}}
        onClearKey={() => {}}
        onAddProvider={onAddProvider}
        onEditProvider={() => {}}
        onDeleteProvider={() => {}}
        onProviderInputChange={() => {}}
        onTestProvider={() => {}}
        onSaveProvider={() => {}}
        onCancelProvider={() => {}}
      />,
    )
    expect(screen.getByText('settings.keyConfigured')).toBeTruthy()
    expect(screen.getByText('LM Studio')).toBeTruthy()
    const input = screen.getByPlaceholderText('settings.apiKeyPlaceholder')
    fireEvent.change(input, { target: { value: 'sk-new' } })
    expect(onKeyDraftChange).toHaveBeenCalledWith('sk-new')
    fireEvent.click(screen.getByText('settings.addProvider'))
    expect(onAddProvider).toHaveBeenCalled()
  })

  it('disables language changes while saving and reports a rejected preference without showing success', async () => {
    let finish!: (saved: boolean) => void
    const onLocaleChange = vi.fn(() => new Promise<boolean>((resolve) => { finish = resolve }))
    render(<GeneralSection activeLocale="zh-CN" t={key => key} onLocaleChange={onLocaleChange} />)
    const select = screen.getByRole('combobox', { name: 'settings.language' }) as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'en' } })
    expect(onLocaleChange).toHaveBeenCalledWith('en')
    expect(select.disabled).toBe(true)
    await act(async () => { finish(false) })
    expect(screen.getByRole('alert').textContent).toBe('settings.languageSaveFailed')
    expect(select.disabled).toBe(false)
    expect(select.value).toBe('zh-CN')
  })

  it('re-enables the language control after a saved preference', async () => {
    const onLocaleChange = vi.fn(async () => true)
    render(<GeneralSection activeLocale="zh-CN" t={key => key} onLocaleChange={onLocaleChange} />)
    const select = screen.getByRole('combobox', { name: 'settings.language' }) as HTMLSelectElement
    fireEvent.change(select, { target: { value: 'ja' } })
    await waitFor(() => { expect(select.disabled).toBe(false) })
    expect(onLocaleChange).toHaveBeenCalledWith('ja')
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
