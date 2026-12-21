import { describe, expect, it } from 'vitest'
import { filterPaletteCommands, paletteShortcutIndex } from '../src/client/commandPalette.ts'

const commands = [
  { id: 'save', label: '保存本章', keywords: ['save', 'baocun', 'bc'] },
  { id: 'export', label: '导出本章', keywords: ['markdown', 'daochu', 'dc'] },
  { id: 'jump', label: '跳章', keywords: ['position', 'tiaozhuan', 'tz'] },
]

describe('filterPaletteCommands', () => {
  it('returns every command for a blank query', () => {
    expect(filterPaletteCommands(commands, '  ')).toEqual(commands)
  })

  it('matches labels case-insensitively', () => {
    expect(filterPaletteCommands(commands, '保存').map(command => command.id)).toEqual(['save'])
  })

  it('matches keywords and returns no result for unknown text', () => {
    expect(filterPaletteCommands(commands, 'MARKDOWN').map(command => command.id)).toEqual(['export'])
    expect(filterPaletteCommands(commands, '不存在的命令')).toEqual([])
  })

  it('matches pinyin initials and full pinyin keywords', () => {
    expect(filterPaletteCommands(commands, 'bc').map(command => command.id)).toEqual(['save'])
    expect(filterPaletteCommands(commands, 'baocun').map(command => command.id)).toEqual(['save'])
    expect(filterPaletteCommands(commands, 'TZ').map(command => command.id)).toEqual(['jump'])
  })
})

describe('paletteShortcutIndex', () => {
  it('maps Alt+1..9 to visible command indexes', () => {
    expect(paletteShortcutIndex({ altKey: true, key: '1' }, 3)).toBe(0)
    expect(paletteShortcutIndex({ altKey: true, key: '3' }, 3)).toBe(2)
  })

  it('rejects missing Alt, non-digits, and out-of-range indexes', () => {
    expect(paletteShortcutIndex({ altKey: false, key: '1' }, 3)).toBeNull()
    expect(paletteShortcutIndex({ altKey: true, key: '0' }, 3)).toBeNull()
    expect(paletteShortcutIndex({ altKey: true, key: 'x' }, 3)).toBeNull()
    expect(paletteShortcutIndex({ altKey: true, key: '4' }, 3)).toBeNull()
  })
})
