import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { load } from 'js-yaml'

interface PresetRow {
  readonly id: string
  readonly name: string
  readonly config: {
    readonly id: string
    readonly plugins: ReadonlyArray<{ readonly id: string }>
  }
}

interface PresetPatch {
  readonly insert?: readonly PresetRow[]
}

const patchText = readFileSync(new URL('../presets/magua.patch.yml', import.meta.url), 'utf8')
const documents = load(patchText) as ReadonlyArray<PresetPatch>
const presets = documents.flatMap(document => document.insert ?? []).filter(row => row.id.startsWith('preset-'))

describe('Magua agent presets', () => {
  it('registers all four product presets with their expected ids', () => {
    expect(presets.map(row => row.config.id)).toEqual(['long-form', 'fanfic', 'character-chat', 'creative'])
  })

  it('gives creative its own persona and a minimal tool whitelist', () => {
    const creative = presets.find(row => row.config.id === 'creative')
    expect(creative).toBeDefined()
    expect(creative?.config.plugins.map(plugin => plugin.id)).toEqual([
      'persona',
      'time-context',
      'skill-filesystem',
      'tool-skill',
      'tool-ask-user',
      'tool-todo',
      'tool-present',
      'compaction',
    ])
    expect(creative?.config.plugins.every(plugin => plugin.id !== 'tool-fs')).toBe(true)
    expect(creative?.config.plugins.every(plugin => plugin.id !== 'tool-web')).toBe(true)
  })
})
