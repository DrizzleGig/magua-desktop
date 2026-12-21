/** Settings › palette and per-command keyboard shortcuts. */
import { Fragment } from 'react'
import type { zh } from '../../locales.ts'
import type { CommandShortcuts } from '../../shortcuts.ts'
import css from '../../SettingsPage.module.css'

const COMMAND_SHORTCUT_ROWS = [
  { id: 'save', labelKey: 'save' },
  { id: 'export', labelKey: 'exportChapter' },
  { id: 'summary', labelKey: 'summarizeChapter' },
  { id: 'check', labelKey: 'localCheck' },
  { id: 'undo', labelKey: 'undoAgentChange' },
  { id: 'redo', labelKey: 'redoAgentChange' },
  { id: 'previous', labelKey: 'previousChapter' },
  { id: 'next', labelKey: 'nextChapter' },
  { id: 'jump', labelKey: 'jumpChapter' },
  { id: 'search', labelKey: 'bodySearch' },
  { id: 'editor', labelKey: 'focusEditor' },
] as const satisfies ReadonlyArray<{ id: string; labelKey: keyof typeof zh }>

/** Props for the shortcuts section. */
export interface ShortcutsSectionProps {
  readonly paletteShortcut: string
  readonly commandShortcuts: CommandShortcuts
  readonly recordingShortcut: boolean
  readonly recordingCommand: string | null
  readonly shortcutError: string | null
  readonly t: (key: keyof typeof zh) => string
  onRecordPalette(): void
  onRecordCommand(id: string): void
  onClearCommand(id: string): void
  onResetPalette(): void
}

/**
 * Render the palette shortcut and the per-command shortcut table.
 * @param props - current shortcuts, recording state, and actions.
 * @returns the shortcut controls.
 */
export function ShortcutsSection(props: ShortcutsSectionProps) {
  const {
    paletteShortcut, commandShortcuts, recordingShortcut, recordingCommand, shortcutError, t,
    onRecordPalette, onRecordCommand, onClearCommand, onResetPalette,
  } = props
  return (
    <>
      <dl className={css.facts}>
      <dt>{t('settings.shortcutEnterKey')}</dt><dd>{t('settings.shortcutSend')}</dd>
      <dt>{t('settings.shortcutShiftEnterKey')}</dt><dd>{t('settings.shortcutNewline')}</dd>
        <dt>{t('settings.shortcutPalette')}</dt>
        <dd className={css.shortcutValue}>
          <code>{paletteShortcut}</code>
          <button type="button" className={css.button} onClick={onRecordPalette}>
            {recordingShortcut ? t('settings.shortcutRecording') : t('settings.shortcutRecord')}
          </button>
        </dd>
      </dl>
      <p className={css.shortcutGroupTitle}>{t('settings.commandShortcuts')}</p>
      <dl className={css.facts}>
        {COMMAND_SHORTCUT_ROWS.map(row => (
          <Fragment key={row.id}>
        <dt>{t(row.labelKey)}</dt>
            <dd className={css.shortcutValue}>
              <code>{commandShortcuts[row.id] ?? '—'}</code>
              <button type="button" className={css.button} onClick={() => { onRecordCommand(row.id) }}>
                {recordingCommand === row.id ? t('settings.shortcutRecording') : t('settings.shortcutRecord')}
              </button>
              <button
                type="button"
                className={css.button}
                disabled={commandShortcuts[row.id] === undefined}
                onClick={() => { onClearCommand(row.id) }}
              >
                {t('settings.shortcutClear')}
              </button>
            </dd>
          </Fragment>
        ))}
      </dl>
      {shortcutError !== null && <p className={css.note}>{shortcutError}</p>}
      <div className={css.storageActions}>
        <button type="button" className={css.button} onClick={onResetPalette}>
          {t('settings.shortcutReset')}
        </button>
      </div>
      <p className={css.note}>{t('settings.shortcutsNote')}</p>
    </>
  )
}
