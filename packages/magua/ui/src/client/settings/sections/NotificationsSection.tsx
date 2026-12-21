/** Settings › scheduled-task summary and task-center entry. */
import type { zh } from '../../locales.ts'
import css from '../../SettingsPage.module.css'

/** Props for the notifications section. */
export interface NotificationsSectionProps {
  readonly total: number
  readonly active: number
  readonly next: string | undefined
  readonly taskError: string | null
  readonly t: (key: keyof typeof zh) => string
  onOpenTasks(): void
}

/**
 * Render task counts, next run, and the task-center action.
 * @param props - task summary, error, locale, and action.
 * @returns the notifications facts.
 */
export function NotificationsSection(props: NotificationsSectionProps) {
  const { total, active, next, taskError, t, onOpenTasks } = props
  return (
    <>
      <dl className={css.facts}>
        <dt>{t('settings.tasks')}</dt><dd>{taskError !== null ? '—' : total}</dd>
        <dt>{t('settings.activeTasks')}</dt><dd>{taskError !== null ? '—' : active}</dd>
      </dl>
      {taskError !== null && <p className={css.errorText}>{taskError}</p>}
      {next !== undefined && (
        <p className={css.note}>{t('settings.nextTask')}：{new Date(next).toLocaleString()}</p>
      )}
      <p className={css.note}>{t('settings.notificationsNote')}</p>
      <div className={css.storageActions}>
        <button type="button" className={css.button} onClick={onOpenTasks}>
          {t('settings.openTasks')}
        </button>
      </div>
    </>
  )
}
