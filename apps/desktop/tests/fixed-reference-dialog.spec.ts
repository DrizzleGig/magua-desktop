import type { MessageBoxOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import { showFixedReferencesDialog } from '../src/fixed-reference-dialog.ts'
import { resolveDesktopLocale } from '../src/locale.ts'
import type {
  CrossModeReferencePreview, ListedCrossModeReference,
} from '../src/workspace-cross-mode-reference.ts'

const messages = resolveDesktopLocale('zh').messages

function listed(id: string): ListedCrossModeReference {
  return {
    referenceId: id,
    status: 'active',
    reference: {
      version: 1,
      referenceId: id,
      copyId: `copy-${id}`,
      viewerWorkspaceId: 'ws-novel',
      sourceWorkspaceId: 'ws-fanfic',
      sourceFile: `${id}.txt`,
      relativePath: 'imports/cross-mode/source.txt',
      bytes: 5,
      sha256: 'a'.repeat(64),
      copiedAt: '2026-12-18T00:00:00.000Z',
      referencedAt: '2026-12-18T00:00:00.000Z',
    },
  }
}

function preview(id: string, overrides: Partial<CrossModeReferencePreview> = {}): CrossModeReferencePreview {
  return {
    status: 'active',
    reference: listed(id).reference,
    text: '快照正文',
    truncated: false,
    limit: 8000,
    ...overrides,
  }
}

function harness(responses: number[], references: ListedCrossModeReference[], revoked = true) {
  const shown: MessageBoxOptions[] = []
  const queue = [...responses]
  const revoke = vi.fn(async () => revoked)
  const read = vi.fn(async (id: string) => preview(id))
  const deps = {
    messages,
    list: vi.fn(async () => references),
    read,
    revoke,
    show: vi.fn(async (options: MessageBoxOptions) => {
      shown.push(options)
      return { response: queue.shift() ?? 2 }
    }),
  }
  return { deps, shown, revoke, read }
}

describe('fixed-reference dialog', () => {
  it('reports the empty state without offering a revoke', async () => {
    const { deps, shown, revoke, read } = harness([], [])
    await showFixedReferencesDialog(deps)
    expect(shown).toHaveLength(1)
    expect(shown[0]?.message).toBe(messages.fixedReferencesEmpty)
    expect(revoke).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it('lists references and stops when the author cancels', async () => {
    const { deps, shown, revoke, read } = harness([2], [listed('ref-a')])
    await showFixedReferencesDialog(deps)
    expect(shown).toHaveLength(1)
    expect(shown[0]?.buttons).toEqual([
      messages.fixedReferencesView, messages.fixedReferencesRevoke, messages.cancel,
    ])
    expect(shown[0]?.detail).toContain('ref-a')
    expect(shown[0]?.detail).toContain('active')
    expect(revoke).not.toHaveBeenCalled()
    expect(read).not.toHaveBeenCalled()
  })

  it('revokes the explicitly picked reference and confirms it', async () => {
    const { deps, shown, revoke } = harness([1, 1], [listed('ref-a'), listed('ref-b')])
    await showFixedReferencesDialog(deps)
    expect(revoke).toHaveBeenCalledWith('ref-b')
    expect(shown).toHaveLength(3)
    expect(shown[2]?.message).toContain('ref-b')
    expect(shown[2]?.message).toContain('已撤销固定引用')
  })

  it('cancels the picker without revoking and reports a failed revoke', async () => {
    const cancelled = harness([1, 2], [listed('ref-a'), listed('ref-b')])
    await showFixedReferencesDialog(cancelled.deps)
    expect(cancelled.revoke).not.toHaveBeenCalled()

    const failed = harness([1, 0], [listed('ref-a')], false)
    await showFixedReferencesDialog(failed.deps)
    expect(failed.revoke).toHaveBeenCalledWith('ref-a')
    expect(failed.shown.at(-1)?.type).toBe('error')
    expect(failed.shown.at(-1)?.message).toContain('ref-a')
  })

  it('previews the picked reference and shows its snapshot text without revoking', async () => {
    const { deps, shown, revoke, read } = harness([0, 1], [listed('ref-a'), listed('ref-b')])
    await showFixedReferencesDialog(deps)
    expect(read).toHaveBeenCalledWith('ref-b')
    expect(revoke).not.toHaveBeenCalled()
    expect(shown).toHaveLength(3)
    expect(shown[2]?.type).toBe('info')
    expect(shown[2]?.message).toContain('ref-b')
    expect(shown[2]?.message).toContain('active')
    expect(shown[2]?.detail).toBe('快照正文')
  })

  it('marks a truncated preview and reports non-active resolutions', async () => {
    const truncated = harness([0, 0], [listed('ref-a')])
    truncated.read.mockResolvedValueOnce(preview('ref-a', { text: '前四', truncated: true }))
    await showFixedReferencesDialog(truncated.deps)
    expect(truncated.revoke).not.toHaveBeenCalled()
    expect(truncated.shown.at(-1)?.detail).toBe(`前四\n\n${messages.fixedReferencePreviewTruncated}`)

    const mismatch = harness([0, 0], [listed('ref-a')])
    mismatch.read.mockResolvedValueOnce(preview('ref-a', {
      status: 'integrity-mismatch', text: null, truncated: false,
    }))
    await showFixedReferencesDialog(mismatch.deps)
    expect(mismatch.revoke).not.toHaveBeenCalled()
    expect(mismatch.shown.at(-1)?.type).toBe('error')
    expect(mismatch.shown.at(-1)?.message).toContain('integrity-mismatch')
    expect(mismatch.shown.at(-1)?.detail).toBeUndefined()
  })

  it('pages through more than six candidate references', async () => {
    const references = Array.from({ length: 7 }, (_value, index) => listed(`ref-${index + 1}`))
    const { deps, shown, read, revoke } = harness([0, 6, 0, 0], references)
    await showFixedReferencesDialog(deps)
    expect(shown[1]?.buttons).toEqual([
      ...references.slice(0, 6).map(entry => `${entry.referenceId}.txt`),
      messages.fixedReferencesMore,
      messages.cancel,
    ])
    expect(shown[2]?.buttons?.[0]).toBe('ref-7.txt')
    expect(read).toHaveBeenCalledWith('ref-7')
    expect(revoke).not.toHaveBeenCalled()
    expect(shown.at(-1)?.message).toContain('ref-7.txt')
  })
})
