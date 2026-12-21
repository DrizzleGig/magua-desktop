// @vitest-environment jsdom
/** A late material extraction must not erase text typed while it was running. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { MaterialsPage, type MaterialsPageProps } from '../src/client/MaterialsPage.tsx'
import { zh } from '../src/client/locales.ts'

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function props(
  analyzeMaterial: MaterialsPageProps['analyzeMaterial'],
  useSessions?: MaterialsPageProps['useSessions'],
): MaterialsPageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as MaterialsPageProps['t'],
    loadStatus: async () => ({ ready: true, root: 'D:/books' }),
    listBooks: async () => [],
    listChapters: async () => [],
    listMaterials: async () => [],
    createMaterial: async input => ({
      id: 'm1', title: input.title, body: input.body ?? '', kind: input.kind ?? 'note',
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }),
    updateMaterial: async (id, input) => ({
      id, title: 'm1', body: '', bookId: null, kind: 'note',
      ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
      ...(input.archived === undefined ? {} : { archived: input.archived }),
      createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z',
    }),
    deleteMaterial: async () => true,
    analyzeMaterial,
    useSessions: useSessions ?? (() => undefined),
  } as MaterialsPageProps
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('material extraction', () => {
  it('keeps a sample typed while extraction was pending', async () => {
    const extraction = deferred<string>()
    render(<MaterialsPage {...props(() => extraction.promise)} />)
    fireEvent.click(await screen.findByText(zh['materials.tab.memory']))
    const sample = screen.getByPlaceholderText(zh['materials.aiSamplePlaceholder'])
    fireEvent.change(sample, { target: { value: '旧样章' } })
    fireEvent.click(screen.getByRole('button', { name: zh['materials.aiExtractAction'] }))
    fireEvent.change(sample, { target: { value: '新样章' } })

    extraction.resolve('提取结果')
    await waitFor(() => { expect((sample as HTMLTextAreaElement).value).toBe('新样章') })
  })

  it('passes the current session model selection to analyzeMaterial', async () => {
    const selection = { provider: 'openrouter', model: 'model-explicit', reasoningEffort: 'high' }
    const analyzeMaterial = vi.fn(async () => '提取结果')
    const useSessions = (() => selection) as MaterialsPageProps['useSessions']
    render(<MaterialsPage {...props(analyzeMaterial, useSessions)} />)
    fireEvent.click(await screen.findByText(zh['materials.tab.memory']))
    fireEvent.change(screen.getByPlaceholderText(zh['materials.aiSamplePlaceholder']), { target: { value: '样章' } })
    fireEvent.click(screen.getByRole('button', { name: zh['materials.aiExtractAction'] }))

    await waitFor(() => {
      expect(analyzeMaterial).toHaveBeenCalledWith({ kind: 'memory', sample: '样章' }, selection)
    })
  })
})
