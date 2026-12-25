/** Mac preview account transitions live in the main process, before a Host can open a library. */
import { lstatSync, readFileSync, unlinkSync } from 'node:fs'
import type { MessageBoxOptions } from 'electron'
import { macAccountId } from './mac-workspace-command.ts'

export type MacOpenIssue = 'locked' | 'keychain' | 'expired' | 'invalid' | 'storage'
type Decision = (options: MessageBoxOptions) => Promise<{ response: number }>
type Profile<T> = { kind: 'opened', session: T } | { kind: 'relaunch' } | { kind: 'quit' }

const notice: Record<MacOpenIssue, string> = {
  locked: '钥匙串暂时不可用。请解锁 Mac 登录钥匙串，再点重试。',
  keychain: '未能读取钥匙串中的登录信息。请检查钥匙串权限，再点重试。',
  expired: '本机登录已过期。请联网后重新登录原账号。',
  invalid: '无法核对本机登录信息。请先重试，仍无法打开时可重新登录原账号。',
  storage: '暂时无法读写本机登录信息。请检查资料目录的访问权限，再点重试。',
}

// A failed read, link or replaced file is never permission to clear a different selector.
function selector(file: string): Buffer | undefined {
  try {
    const info = lstatSync(file)
    if (info.isFile() && info.nlink === 1 && info.size <= 65536) return readFileSync(file)
  } catch (error) {
    // A missing or inaccessible selector cannot be explicitly disconnected.
    return undefined
  }
  return undefined
}

/** Retry a locked keychain in place. A different partition always requires a new process. */
export async function openMacProfile<T>(options: {
  file: string
  uid: string | undefined
  unreadable: boolean
  open: (report: (issue: MacOpenIssue) => void) => Promise<T | null>
  show: Decision
}): Promise<Profile<T>> {
  const { file, uid, unreadable, open, show } = options
  for (;;) {
    const before = selector(file)
    const problem: { issue: MacOpenIssue } = { issue: before ? 'invalid' : 'storage' }
    let readable = false
    try {
      const selected = macAccountId(file)
      if (unreadable || selected !== uid) return { kind: 'relaunch' }
      readable = true
    } catch (error) {
      // No Host may be launched with an unverified profile.
      readable = false
    }
    if (readable) {
      const session = await open(issue => { problem.issue = issue })
      if (session !== null) return { kind: 'opened', session }
    }
    const { issue } = problem
    const disconnect = before && issue !== 'storage' && issue !== 'locked'
    const buttons = ['重试', '退出麻瓜']
    if (disconnect) buttons.push('重新登录…')
    const { response } = await show({
      type: 'warning', buttons, defaultId: 0, cancelId: 1, noLink: true,
      message: '暂时无法打开账号资料',
      detail: notice[issue] + '重试或退出都会保留登录信息、书稿、聊天和草稿。',
    })
    if (response === 0) continue
    if (response !== 2 || !disconnect || !before) return { kind: 'quit' }
    const confirm = await show({
      type: 'warning', buttons: ['取消', '返回游客书库'], defaultId: 0, cancelId: 0, noLink: true,
      message: '移除本机登录信息并返回游客书库？',
      detail: '原书库和聊天会保留。重新打开后，请在首页登录原账号，继续原来的书稿和对话。',
    })
    if (confirm.response !== 1) continue
    if (!selector(file)?.equals(before)) continue
    try {
      unlinkSync(file)
    } catch (error) {
      await show({ type: 'error', buttons: ['退出麻瓜'], message: '未能移除登录信息',
        detail: '请检查资料目录的访问权限后重新打开麻瓜。' })
      return { kind: 'quit' }
    }
    return { kind: 'relaunch' }
  }
}

/** Keep a cancelled quit or a failed save on the old identity, with the editor usable. */
export class MacAccountTransition {
  private running = false

  get pending(): boolean { return this.running }

  async run(actions: {
    confirm: () => Promise<boolean>
    freeze: () => Promise<boolean>
    current: () => boolean
    change: () => Promise<unknown>
    resume: () => Promise<void>
    restart: () => void
  }): Promise<unknown> {
    if (this.running) return { error: '正在切换账号，请稍候' }
    this.running = true
    let frozen = false
    let committed = false
    try {
      if (!await actions.confirm()) return { error: '已取消，仍在使用原来的书库' }
      if (!actions.current()) return { error: '工作区已改变，请重试' }
      frozen = await actions.freeze()
      if (!frozen || !actions.current()) return { error: '请确认当前内容已保存，再重试' }
      const result = await actions.change()
      if (result && typeof result === 'object' && 'restart' in result && result.restart === true) {
        committed = true
        actions.restart()
      }
      return result
    } finally {
      if (!committed) {
        try {
          if (frozen) await actions.resume()
        } finally {
          this.running = false
        }
      }
    }
  }
}

/** A separate WebContentsView owns the chat composer. Drain it before detaching the workspace. */
export async function switchFromMacChat(options: {
  guard: ((freeze: boolean) => Promise<boolean>) | undefined
  active: () => boolean
  switchWorkspace: () => Promise<boolean>
}): Promise<boolean> {
  const guard = options.guard
  if (!guard) return false
  try {
    if (!await guard(true) || !options.active()) return false
    return await options.switchWorkspace()
  } finally {
    if (options.active()) await guard(false)
  }
}
