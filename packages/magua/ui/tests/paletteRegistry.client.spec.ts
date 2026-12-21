import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  pluginPaletteCommands, registerPluginPaletteCommand, subscribePluginPaletteCommands,
} from '../src/client/paletteRegistry.ts'

const disposers: Array<() => void> = []

afterEach(() => {
  for (const dispose of disposers.splice(0)) dispose()
})

describe('plugin palette registry', () => {
  it('registers, lists and removes commands', () => {
    const first = registerPluginPaletteCommand({ id: 'first', label: () => '第一个', run: () => {} })
    disposers.push(first)
    const second = registerPluginPaletteCommand({ id: 'second', label: () => '第二个', run: () => {} })
    disposers.push(second)

    expect(pluginPaletteCommands().map(command => command.id)).toEqual(['first', 'second'])

    first()
    expect(pluginPaletteCommands().map(command => command.id)).toEqual(['second'])
  })

  it('notifies subscribers and stops after unsubscribe', () => {
    const listener = vi.fn()
    const unsubscribe = subscribePluginPaletteCommands(listener)
    disposers.push(unsubscribe)
    const dispose = registerPluginPaletteCommand({ id: 'notify', label: () => '通知', run: () => {} })
    disposers.push(dispose)
    expect(listener).toHaveBeenCalledTimes(1)

    unsubscribe()
    dispose()
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('replaces a command re-registered under the same id', () => {
    const first = vi.fn()
    const second = vi.fn()
    disposers.push(registerPluginPaletteCommand({ id: 'dup', label: () => '第一版', run: first }))
    disposers.push(registerPluginPaletteCommand({ id: 'dup', label: () => '第二版', run: second }))

    const command = pluginPaletteCommands().find(item => item.id === 'dup')
    expect(command?.label()).toBe('第二版')
    command?.run()
    expect(second).toHaveBeenCalledTimes(1)
    expect(first).not.toHaveBeenCalled()
  })

  it('rejects blank ids without calling the label', () => {
    const label = vi.fn(() => '标签')
    expect(() => registerPluginPaletteCommand({ id: ' ', label, run: () => {} }))
      .toThrow(/non-empty/u)
    expect(label).not.toHaveBeenCalled()
  })
})
