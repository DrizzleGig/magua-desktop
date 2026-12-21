/** Magua task center: list, run, pause, resume, and delete Host schedules. */
import { useEffect, useState } from 'react'
import type { InjectFace, PropsLocale, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots/client'
import css from './TasksPage.module.css'

/** One task as the page presents it. */
export interface TaskEntry {
  readonly id: string
  readonly title: string
  readonly prompt: string
  readonly status: 'active' | 'paused' | 'ended'
  readonly scheduledAt: string
  readonly executionActive?: true
}

/** Host schedule operations the page needs. */
export interface TasksFace {
  /** @returns every retained task. */
  list(): Promise<TaskEntry[]>
  /** @param id - task id. */
  run(id: string): Promise<unknown>
  /** @param id - task id. @param action - lifecycle change. */
  edit(id: string, action: 'pause' | 'resume' | 'delete'): Promise<unknown>
  /** @param title - task name. @param prompt - instruction. @param time - local HH:mm. */
  create(title: string, prompt: string, time: string): Promise<unknown>
}

/** Full props for the task center. */
export type TasksPageProps =
  PropsRuntime<'main'>
  & PropsLocale<'magua.home'>
  & InjectFace<TasksFace>

type Filter = 'active' | 'paused' | 'ended' | 'all'

/**
 * Render the task center.
 * @param props - runtime, locale, and schedule operations.
 * @returns the task page.
 */
export function TasksPage(props: TasksPageProps) {
  const { t, list, run, edit, create } = props
  const [tasks, setTasks] = useState<TaskEntry[]>([])
  const [title, setTitle] = useState('')
  const [prompt, setPrompt] = useState('')
  const [time, setTime] = useState('09:00')
  const [filter, setFilter] = useState<Filter>('all')
  const [busy, setBusy] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loaded, setLoaded] = useState(false)

  const load = async (): Promise<void> => {
    try {
      setTasks(await list())
      setError(null)
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setLoaded(true)
    }
  }

  useEffect(() => { void load() }, [])

  const act = async (id: string, operation: () => Promise<unknown>): Promise<void> => {
    setBusy(id)
    setError(null)
    try {
      await operation()
      await load()
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught))
    } finally {
      setBusy(null)
    }
  }

  const shown = filter === 'all' ? tasks : tasks.filter(task => task.status === filter)

  return (
    <div className={css.page}>
      <h1 className={css.title}>{t('tasks.title')}</h1>
      <p className={css.subtitle}>{t('tasks.subtitle')}</p>
      <section className={css.createCard}>
        <h2 className={css.createTitle}>{t('tasks.new')}</h2>
        <div className={css.createGrid}>
          <input
            className={css.input}
            value={title}
            placeholder={t('tasks.titlePlaceholder')}
            onChange={(event) => { setTitle(event.target.value) }}
          />
          <input
            className={css.input}
            type="time"
            value={time}
            aria-label={t('tasks.time')}
            onChange={(event) => { setTime(event.target.value) }}
          />
        </div>
        <textarea
          className={css.textarea}
          value={prompt}
          placeholder={t('tasks.promptPlaceholder')}
          onChange={(event) => { setPrompt(event.target.value) }}
        />
        <button
          type="button"
          className={css.createButton}
          disabled={busy !== null || title.trim() === '' || prompt.trim() === '' || time === ''}
          onClick={() => { void act('create', async () => { await create(title.trim(), prompt.trim(), time); setTitle(''); setPrompt('') }) }}
        >
          {busy === 'create' ? t('tasks.creating') : t('tasks.create')}
        </button>
      </section>

      <div className={css.filters}>
        {(['active', 'paused', 'ended', 'all'] as const).map(id => (
          <button
            key={id}
            type="button"
            className={filter === id ? css.filterActive : css.filter}
            onClick={() => { setFilter(id) }}
          >
            {t(`tasks.${id}`)}
          </button>
        ))}
      </div>
      {error !== null && <p className={css.error}>{t('tasks.error')}: {error}</p>}
      {!loaded && <p className={css.note}>{t('tasks.loading')}</p>}
      {loaded && shown.length === 0 && <p className={css.note}>{t('tasks.empty')}</p>}
      <ul className={css.list}>
        {shown.map(task => (
          <li key={task.id} className={css.task}>
            <div className={css.head}>
              <span className={css.taskTitle}>{task.title}</span>
              <span className={css.status} data-status={task.status}>{t(`tasks.${task.status}`)}</span>
            </div>
            <p className={css.prompt}>{task.prompt}</p>
            <div className={css.foot}>
              <span className={css.meta}>{t('tasks.next')}: {new Date(task.scheduledAt).toLocaleString()}</span>
              <span className={css.actions}>
                <button
                  type="button"
                  className={css.action}
                  disabled={busy === task.id || task.status === 'ended'}
                  onClick={() => { void act(task.id, () => run(task.id)) }}
                >
                  {t('tasks.run')}
                </button>
                {task.status === 'active'
                  ? (
                    <button type="button" className={css.action} disabled={busy === task.id} onClick={() => { void act(task.id, () => edit(task.id, 'pause')) }}>
                      {t('tasks.pause')}
                    </button>
                  )
                  : task.status === 'paused'
                    ? (
                      <button type="button" className={css.action} disabled={busy === task.id} onClick={() => { void act(task.id, () => edit(task.id, 'resume')) }}>
                        {t('tasks.resume')}
                      </button>
                    )
                    : null}
                <button type="button" className={css.danger} disabled={busy === task.id} onClick={() => { void act(task.id, () => edit(task.id, 'delete')) }}>
                  {t('tasks.delete')}
                </button>
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
