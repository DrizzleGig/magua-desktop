/** Settings › notifications summarizes the Host schedule store. */
import { describe, expect, it } from 'vitest'
import { settingsGroupForTab, summarizeTasks } from '../src/client/SettingsPage.tsx'
import type { TaskEntry } from '../src/client/TasksPage.tsx'

function task(title: string, status: TaskEntry['status'], scheduledAt: string): TaskEntry {
  return { id: title, title, prompt: title, status, scheduledAt }
}

describe('summarizeTasks', () => {
  it('counts active tasks and finds the earliest active run', () => {
    const summary = summarizeTasks([
      task('晨间提醒', 'active', '2026-12-04T09:00:00.000Z'),
      task('周报', 'paused', '2026-12-05T09:00:00.000Z'),
      task('续写', 'active', '2026-12-04T08:00:00.000Z'),
    ])
    expect(summary.total).toBe(3)
    expect(summary.active).toBe(2)
    expect(summary.next).toBe('2026-12-04T08:00:00.000Z')
  })

  it('leaves next undefined without active tasks', () => {
    expect(summarizeTasks([])).toEqual({ total: 0, active: 0 })
    expect(summarizeTasks([task('周报', 'ended', '2026-12-05T09:00:00.000Z')]))
      .toEqual({ total: 1, active: 0 })
  })
})

describe('settingsGroupForTab', () => {
  it('maps the legacy sections into five groups', () => {
    expect(settingsGroupForTab('writing')).toBe('create')
    expect(settingsGroupForTab('appearance')).toBe('create')
    expect(settingsGroupForTab('shortcuts')).toBe('create')
    expect(settingsGroupForTab('models')).toBe('models')
    expect(settingsGroupForTab('storage')).toBe('storage')
    expect(settingsGroupForTab('retention')).toBe('storage')
    expect(settingsGroupForTab('privacy')).toBe('storage')
    expect(settingsGroupForTab('extensions')).toBe('extensions')
    expect(settingsGroupForTab('advanced')).toBe('system')
    expect(settingsGroupForTab('notifications')).toBe('system')
  })
})
