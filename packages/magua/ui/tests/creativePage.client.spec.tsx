// @vitest-environment jsdom
/** Creative export preflight follows the current inputs and blocks invalid drafts. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Material } from '@magua/novel-core/types'
import { CreativePage, type CreativePageProps } from '../src/client/CreativePage.tsx'
import { CREATIVE_BODY_MAX_CHARS, CREATIVE_SPACE, loadCreativeNoteDrafts } from '../src/client/creative.ts'
import { zh } from '../src/client/locales.ts'

const translate: CreativePageProps['t'] = (key, params) => {
  const template = zh[key as keyof typeof zh] ?? key
  return template.replace(/\{(\w+)\}/gu, (_match: string, name: string) => String(params?.[name] ?? ''))
}

const t = translate

function creativeNote(overrides: Partial<Material> = {}): Material {
  return {
    id: 'note-1',
    title: '雨夜便签',
    body: '旧书店里还亮着一盏灯。',
    kind: 'note',
    bookId: CREATIVE_SPACE,
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
    ...overrides,
  }
}

function setup(initial: Material = creativeNote()) {
  let current = initial
  const listMaterials = vi.fn(async () => [current])
  const createMaterial: CreativePageProps['createMaterial'] = vi.fn(async (input) => {
    current = creativeNote({
      id: 'created-note',
      title: input.title,
      body: input.body ?? '',
      kind: input.kind ?? 'note',
      bookId: input.bookId ?? null,
    })
    return current
  })
  const updateMaterial: CreativePageProps['updateMaterial'] = vi.fn(async (_id, input) => {
    current = {
      ...current,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.body === undefined ? {} : { body: input.body }),
      ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
    }
    return current
  })
  const deleteMaterial: CreativePageProps['deleteMaterial'] = vi.fn(async () => true)
  const createSkillDraft: CreativePageProps['createSkillDraft'] = vi.fn(async () => ({
    name: 'magua-creative-night',
    description: '草稿',
    directory: 'D:/drafts/skill',
    bytes: 120,
  }))
  const createRestrictedTemplate: CreativePageProps['createRestrictedTemplate'] = vi.fn(async () => ({
    name: 'magua-creative-night',
    directory: 'D:/drafts/template',
    bytes: 90,
  }))
  const props = {
    t,
    listMaterials,
    createMaterial,
    updateMaterial,
    deleteMaterial,
    createSkillDraft,
    createRestrictedTemplate,
  } as CreativePageProps
  return { props, updateMaterial, createSkillDraft, createRestrictedTemplate }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => { cleanup() })

describe('CreativePage declaration report', () => {
  it('restores an unsaved creative draft after remount and clears it after saving', async () => {
    const { props, updateMaterial } = setup()
    const view = render(<CreativePage {...props} />)
    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    fireEvent.change(title, { target: { value: '未保存的新标题' } })
    const body = screen.getByPlaceholderText(zh['creative.bodyPlaceholder']) as HTMLTextAreaElement
    fireEvent.change(body, { target: { value: '未保存的新正文' } })
    expect(loadCreativeNoteDrafts(localStorage)['note-1']).toEqual({ title: '未保存的新标题', body: '未保存的新正文' })

    view.unmount()
    render(<CreativePage {...props} />)
    const restoredTitle = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(restoredTitle.value).toBe('未保存的新标题') })
    expect((screen.getByPlaceholderText(zh['creative.bodyPlaceholder']) as HTMLTextAreaElement).value).toBe('未保存的新正文')

    fireEvent.click(screen.getByRole('button', { name: zh['creative.save'] }))
    await waitFor(() => {
      expect(updateMaterial).toHaveBeenCalledWith('note-1', { title: '未保存的新标题', body: '未保存的新正文' })
    })
    await waitFor(() => { expect(loadCreativeNoteDrafts(localStorage)).toEqual({}) })
  })

  it('passes a valid note, reports empty and oversized bodies, and keeps save independent of export', async () => {
    const { props, updateMaterial, createSkillDraft, createRestrictedTemplate } = setup()
    render(<CreativePage {...props} />)

    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    const body = screen.getByPlaceholderText(zh['creative.bodyPlaceholder']) as HTMLTextAreaElement
    expect(body.value).toBe('旧书店里还亮着一盏灯。')
    const report = screen.getByRole('region', { name: zh['creative.report.title'] })
    const skillButton = screen.getByRole('button', { name: zh['creative.exportSkill'] }) as HTMLButtonElement
    const templateButton = screen.getByRole('button', { name: zh['creative.exportTemplate'] }) as HTMLButtonElement
    const saveButton = screen.getByRole('button', { name: zh['creative.save'] }) as HTMLButtonElement

    expect(within(report).getByText(zh['creative.report.passed'])).toBeTruthy()
    expect(report.textContent).toContain(zh['creative.report.passedDetail'])
    expect(report.textContent).toContain('正文 11 / 32,000 字符')
    expect(skillButton.disabled).toBe(false)
    expect(templateButton.disabled).toBe(false)

    fireEvent.change(body, { target: { value: '' } })
    expect(within(report).getByText(zh['creative.report.failed'])).toBeTruthy()
    expect(within(report).getByText(zh['creative.report.bodyEmpty'])).toBeTruthy()
    expect(within(report).queryByText(zh['creative.report.passedDetail'])).toBeNull()
    expect(skillButton.disabled).toBe(true)
    expect(templateButton.disabled).toBe(true)
    expect(saveButton.disabled).toBe(false)
    fireEvent.click(skillButton)
    fireEvent.click(templateButton)
    expect(createSkillDraft).not.toHaveBeenCalled()
    expect(createRestrictedTemplate).not.toHaveBeenCalled()

    fireEvent.click(saveButton)
    await screen.findByText(zh['creative.saved'])
    expect(updateMaterial).toHaveBeenCalledWith('note-1', { title: '雨夜便签', body: '' })
    expect(within(report).getByText(zh['creative.report.bodyEmpty'])).toBeTruthy()
    expect(skillButton.disabled).toBe(true)

    fireEvent.change(body, { target: { value: 'a'.repeat(CREATIVE_BODY_MAX_CHARS + 1) } })
    expect(within(report).getByText(zh['creative.report.bodyTooLong'].replace('{max}', '32,000'))).toBeTruthy()
    expect(within(report).queryByText(zh['creative.report.bodyEmpty'])).toBeNull()
    expect(report.textContent).toContain('正文 32,001 / 32,000 字符')
    expect(skillButton.disabled).toBe(true)
    expect(templateButton.disabled).toBe(true)

    fireEvent.change(body, { target: { value: 'a'.repeat(CREATIVE_BODY_MAX_CHARS) } })
    expect(within(report).getByText(zh['creative.report.passed'])).toBeTruthy()
    expect(report.textContent).toContain('正文 32,000 / 32,000 字符')
    expect(skillButton.disabled).toBe(false)
    expect(templateButton.disabled).toBe(false)
  })

  it('shows the non-blocking untitled fallback hint for a blank title', async () => {
    const { props } = setup()
    render(<CreativePage {...props} />)

    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    const report = screen.getByRole('region', { name: zh['creative.report.title'] })
    const skillButton = screen.getByRole('button', { name: zh['creative.exportSkill'] }) as HTMLButtonElement
    const templateButton = screen.getByRole('button', { name: zh['creative.exportTemplate'] }) as HTMLButtonElement
    const fallbackHint = zh['creative.report.titleFallback'].replace('{untitled}', zh['creative.untitled'])

    expect(report.textContent).not.toContain(fallbackHint)
    fireEvent.change(title, { target: { value: '   ' } })

    expect(within(report).getByText(zh['creative.report.passed'])).toBeTruthy()
    expect(report.textContent).toContain(fallbackHint)
    expect(skillButton.disabled).toBe(false)
    expect(templateButton.disabled).toBe(false)
  })

  it('clears an old saved or exported notice when title or body changes', async () => {
    const { props, updateMaterial, createSkillDraft } = setup()
    render(<CreativePage {...props} />)

    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    const body = screen.getByPlaceholderText(zh['creative.bodyPlaceholder']) as HTMLTextAreaElement
    const saveButton = screen.getByRole('button', { name: zh['creative.save'] }) as HTMLButtonElement
    const skillButton = screen.getByRole('button', { name: zh['creative.exportSkill'] }) as HTMLButtonElement

    fireEvent.change(body, { target: { value: '新的正文' } })
    fireEvent.click(saveButton)
    await screen.findByText(zh['creative.saved'])
    expect(updateMaterial).toHaveBeenCalledWith('note-1', { title: '雨夜便签', body: '新的正文' })

    fireEvent.change(title, { target: { value: '新标题' } })
    await waitFor(() => { expect(screen.queryByText(zh['creative.saved'])).toBeNull() })

    fireEvent.click(skillButton)
    await screen.findByText(`${zh['creative.exportSkillDone']} D:/drafts/skill`)
    expect(updateMaterial).toHaveBeenLastCalledWith('note-1', { title: '新标题', body: '新的正文' })
    expect(createSkillDraft).toHaveBeenCalledWith('note-1')

    fireEvent.change(body, { target: { value: '又改了正文' } })
    await waitFor(() => { expect(screen.queryByText(`${zh['creative.exportSkillDone']} D:/drafts/skill`)).toBeNull() })
  })

  it('shows an export summary and invalidates it when the text changes', async () => {
    const { props } = setup()
    render(<CreativePage {...props} />)

    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    const body = screen.getByPlaceholderText(zh['creative.bodyPlaceholder']) as HTMLTextAreaElement
    const skillButton = screen.getByRole('button', { name: zh['creative.exportSkill'] }) as HTMLButtonElement
    const templateButton = screen.getByRole('button', { name: zh['creative.exportTemplate'] }) as HTMLButtonElement

    fireEvent.click(skillButton)
    const summary = await screen.findByRole('region', { name: zh['creative.exportSummary.title'] })
    expect(summary.textContent).toContain('Skill 草稿 · magua-creative-night · 120 字节')
    expect(summary.textContent).toContain('D:/drafts/skill')

    fireEvent.change(body, { target: { value: '又改了正文' } })
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: zh['creative.exportSummary.title'] })).toBeNull()
    })

    fireEvent.click(templateButton)
    const templateSummary = await screen.findByRole('region', { name: zh['creative.exportSummary.title'] })
    expect(templateSummary.textContent).toContain('受限模板 · magua-creative-night · 90 字节')
    expect(templateSummary.textContent).toContain('D:/drafts/template')
  })
})
