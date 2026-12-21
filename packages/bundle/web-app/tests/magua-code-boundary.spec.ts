import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { loadOverlayPatches } from '@deepseek-ai/dsh-app-boot'

interface PatchRow {
  readonly id?: string
  readonly insert?: readonly PatchRow[]
  readonly disabled?: boolean
}

function rows(value: readonly PatchRow[]): PatchRow[] {
  return value.flatMap(row => [row, ...(Array.isArray(row.insert) ? rows(row.insert) : [])])
}

describe('Magua model code-execution boundary', () => {
  it('keeps host shell and plugin-install tools disabled in the shipped patch', () => {
    const patch = loadOverlayPatches('web-app', fileURLToPath(new URL('../cordis.patch.yml', import.meta.url)))
    const byId = new Map(rows(patch as readonly PatchRow[]).filter(row => row.id !== undefined).map(row => [row.id, row]))
    for (const id of ['tool-plugin-manager', 'tool-bash', 'tool-pwsh', 'tool-jobs']) {
      expect(byId.get(id)?.disabled, id).toBe(true)
    }
    // The terminal tool is user-owned UI, not a model tool.
    expect(byId.has('tool-terminal')).toBe(false)
  })
})
