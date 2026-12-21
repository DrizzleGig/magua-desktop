import { describe, expect, it } from 'vitest'
import { NOVEL_TOOL_NAMES, isNovelWritingPreset, novelPresetScope } from '../src/scope.ts'

describe('novel preset scope', () => {
  it('keeps writing and legacy sessions in the novel tool scope', () => {
    expect(isNovelWritingPreset('long-form')).toBe(true)
    expect(isNovelWritingPreset('fanfic')).toBe(true)
    expect(isNovelWritingPreset(null)).toBe(true)
    expect(isNovelWritingPreset(undefined)).toBe(true)
    expect(isNovelWritingPreset('standard')).toBe(true)
  })

  it('excludes character-chat and creative sessions', () => {
    expect(isNovelWritingPreset('character-chat')).toBe(false)
    expect(isNovelWritingPreset('creative')).toBe(false)
  })

  it('lists every registered novel tool for restriction and direct-call denial', () => {
    expect(NOVEL_TOOL_NAMES).toEqual([
      'novel_book_list',
      'novel_chapter_list',
      'novel_chapter_read',
      'novel_draft_propose',
      'novel_revision_list',
      'novel_import_legacy',
      'novel_subagent_review',
    ])
  })

  it('blocks every preset except the preset fixed by a managed workspace', () => {
    expect(novelPresetScope('fanfic', 'fanfic')).toBe('writing')
    expect(novelPresetScope('long-form', 'long-form')).toBe('writing')
    expect(novelPresetScope('creative', 'creative')).toBe('restricted')
    expect(novelPresetScope('character-chat', 'character-chat')).toBe('restricted')
    expect(novelPresetScope('standard', 'fanfic')).toBe('blocked')
    expect(novelPresetScope('long-form', 'fanfic')).toBe('blocked')
    expect(novelPresetScope('creative', 'fanfic')).toBe('blocked')
    expect(novelPresetScope(null, 'fanfic')).toBe('blocked')
    expect(novelPresetScope(undefined, 'long-form')).toBe('blocked')
  })

  it('keeps the legacy policy when no workspace preset is declared', () => {
    expect(novelPresetScope('long-form', '')).toBe('writing')
    expect(novelPresetScope('standard', '  ')).toBe('writing')
    expect(novelPresetScope(null, '')).toBe('writing')
    expect(novelPresetScope('creative', '')).toBe('restricted')
    expect(novelPresetScope('character-chat', '')).toBe('restricted')
  })
})
