// @vitest-environment jsdom
/** Creative project panel: manifest/file/sample editing with validation report. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  CreativeProjectInput, CreativeProjectReport, CreativeProjectSummary,
} from '@magua/api-novel/types'
import { CreativeProjectPanel, type CreativeProjectPanelProps } from '../src/client/CreativeProjectPanel.tsx'
import { zh } from '../src/client/locales.ts'

const translate: CreativeProjectPanelProps['t'] = (key, params) => {
  const template = zh[key] ?? key
  return template.replace(/\{(\w+)\}/gu, (_match: string, name: string) => String(params?.[name] ?? ''))
}

const summary: CreativeProjectSummary = {
  name: 'magua-creative-night',
  kind: 'skill',
  version: '0.1.0',
  description: '雨夜便签工程',
  updatedAt: '2026-12-17T00:00:00.000Z',
  digest: `sha256:${'a'.repeat(64)}`,
  ok: true,
  issueCount: 0,
}

const input: CreativeProjectInput = {
  manifest: {
    schemaVersion: 1,
    kind: 'skill',
    name: 'magua-creative-night',
    description: '雨夜便签工程',
    version: '0.1.0',
    files: ['SKILL.md', 'prompt.md'],
    samples: ['samples/input.md'],
    permissions: { execution: 'disabled', network: 'disabled' },
  },
  files: { 'SKILL.md': '# 雨夜便签\n\n正文。\n', 'prompt.md': '步骤。\n' },
  samples: { 'samples/input.md': '样例。\n' },
}

const passed: CreativeProjectReport = {
  ok: true, digest: `sha256:${'b'.repeat(64)}`, issues: [], mode: 'validation-only',
}

function makeProps(overrides: Partial<CreativeProjectPanelProps> = {}): CreativeProjectPanelProps {
  return {
    t: translate,
    noteTitle: '雨夜便签',
    noteBody: '旧书店里还亮着一盏灯。',
    listProjects: vi.fn(async () => []),
    readProject: vi.fn(async () => input),
    saveProject: vi.fn(async () => passed),
    deleteProject: vi.fn(async () => true),
    ...overrides,
  }
}

afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('CreativeProjectPanel', () => {
  it('fills project fields from the current note and submits a declaration with files and sample', async () => {
    const props = makeProps()
    render(<CreativeProjectPanel {...props} />)
    expect(screen.getByText(zh['creative.projects.noRunner'])).toBeTruthy()
    expect(await screen.findByText(zh['creative.projects.empty'])).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.fromNote'] }))

    expect((screen.getByLabelText(zh['creative.projects.description']) as HTMLInputElement).value).toBe('雨夜便签')
    expect((screen.getByLabelText(zh['creative.projects.skillFile']) as HTMLTextAreaElement).value)
      .toContain('旧书店里还亮着一盏灯。')
    fireEvent.click(screen.getByRole('button', { name: 'samples/input.md' }))
    expect((screen.getByLabelText(zh['creative.projects.sample']) as HTMLTextAreaElement).value)
      .toBe('旧书店里还亮着一盏灯。')
    fireEvent.change(screen.getByLabelText(zh['creative.projects.name']), { target: { value: 'magua-creative-night' } })
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))

    await waitFor(() => { expect(props.saveProject).toHaveBeenCalledTimes(1) })
    expect(props.saveProject).toHaveBeenCalledWith(expect.objectContaining({
      manifest: expect.objectContaining({
        schemaVersion: 1, kind: 'skill', name: 'magua-creative-night', description: '雨夜便签', version: '0.1.0',
        files: ['SKILL.md', 'prompt.md'], samples: ['samples/input.md'],
        permissions: { execution: 'disabled', network: 'disabled' },
      }),
      files: expect.objectContaining({
        'SKILL.md': '# 雨夜便签\n\n旧书店里还亮着一盏灯。\n',
        'prompt.md': '按笔记完成创造：雨夜便签\n',
      }),
      samples: { 'samples/input.md': '旧书店里还亮着一盏灯。' },
    }))
    expect(await screen.findByText(zh['creative.projects.reportOk'])).toBeTruthy()
    expect(screen.getByText(zh['creative.projects.modeValidation'])).toBeTruthy()
    expect(screen.getByText(/sha256:/u)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'SKILL.md' }))
    fireEvent.change(screen.getByLabelText(zh['creative.projects.skillFile']), {
      target: { value: '# 雨夜便签\n\n改动后的正文。\n' },
    })
    expect(screen.queryByText(zh['creative.projects.reportOk'])).toBeNull()
  })

  it('loads a stored project into the form and displays located validation issues when saving fails', async () => {
    const failed: CreativeProjectReport = {
      ok: false,
      digest: `sha256:${'c'.repeat(64)}`,
      issues: [{ code: 'file-missing', path: 'prompt.md', message: '清单列出的文件没有内容' }],
      mode: 'blocked',
    }
    const props = makeProps({
      listProjects: vi.fn(async () => [summary]),
      saveProject: vi.fn(async () => failed),
    })
    render(<CreativeProjectPanel {...props} />)
    const open = await screen.findByRole('button', { name: 'magua-creative-night' })
    fireEvent.click(open)
    await waitFor(() => {
      expect((screen.getByLabelText(zh['creative.projects.description']) as HTMLInputElement).value).toBe('雨夜便签工程')
    })
    expect(props.readProject).toHaveBeenCalledWith('magua-creative-night')
    expect(screen.queryByLabelText(zh['creative.projects.promptFile'])).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))
    expect(await screen.findByText(zh['creative.projects.reportFailed'])).toBeTruthy()
    expect(screen.getByText(zh['creative.projects.modeBlocked'])).toBeTruthy()
    expect(screen.getByText(/file-missing · prompt\.md/u)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /file-missing · prompt\.md/u }))
    expect((screen.getByLabelText(zh['creative.projects.promptFile']) as HTMLTextAreaElement).value).toBe('步骤。\n')
  })

  it('adds extra files and samples by path and submits their content with the project', async () => {
    const props = makeProps()
    render(<CreativeProjectPanel {...props} />)
    await screen.findByText(zh['creative.projects.empty'])
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.fromNote'] }))
    fireEvent.change(screen.getByLabelText(zh['creative.projects.name']), { target: { value: 'magua-creative-night' } })

    fireEvent.change(screen.getByLabelText(zh['creative.projects.filePath']), { target: { value: 'notes/extra.md' } })
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.addFile'] }))
    const extraFile = await screen.findByLabelText(`${zh['creative.projects.extraFiles']} · notes/extra.md`) as HTMLTextAreaElement
    fireEvent.change(extraFile, { target: { value: '额外说明' } })

    fireEvent.change(screen.getByLabelText(zh['creative.projects.samplePath']), { target: { value: 'samples/extra.md' } })
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.addSample'] }))
    const extraSample = await screen.findByLabelText(`${zh['creative.projects.extraSamples']} · samples/extra.md`) as HTMLTextAreaElement
    fireEvent.change(extraSample, { target: { value: '额外样例' } })

    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))
    await waitFor(() => { expect(props.saveProject).toHaveBeenCalledTimes(1) })
    const submitted = (props.saveProject as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as CreativeProjectInput
    expect(submitted.manifest.files).toEqual(['SKILL.md', 'prompt.md', 'notes/extra.md'])
    expect(submitted.files['notes/extra.md']).toBe('额外说明')
    expect(submitted.manifest.samples).toEqual(['samples/input.md', 'samples/extra.md'])
    expect(submitted.samples['samples/extra.md']).toBe('额外样例')
  })

  it('requires confirmation before deleting a stored project', async () => {
    const props = makeProps({ listProjects: vi.fn(async () => [summary]) })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false)
    render(<CreativeProjectPanel {...props} />)
    const deleteButton = await screen.findByRole('button', { name: zh['creative.delete'] })
    fireEvent.click(deleteButton)
    expect(confirm).toHaveBeenCalledWith('确定删除创造工程“magua-creative-night”吗？此操作不可撤销。')
    expect(props.deleteProject).not.toHaveBeenCalled()
    confirm.mockReturnValue(true)
    fireEvent.click(deleteButton)
    await waitFor(() => { expect(props.deleteProject).toHaveBeenCalledWith('magua-creative-night') })
  })

  it('submits requested permissions and invalidates the report when a permission changes', async () => {
    const props = makeProps()
    render(<CreativeProjectPanel {...props} />)
    await screen.findByText(zh['creative.projects.empty'])
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.fromNote'] }))
    fireEvent.change(screen.getByLabelText(zh['creative.projects.name']), { target: { value: 'magua-creative-night' } })
    const execution = screen.getByLabelText(zh['creative.projects.permissionExecution']) as HTMLInputElement
    const network = screen.getByLabelText(zh['creative.projects.permissionNetwork']) as HTMLInputElement
    expect(execution.checked).toBe(false)
    expect(network.checked).toBe(false)
    fireEvent.click(execution)
    fireEvent.click(network)
    expect(execution.checked).toBe(true)
    expect(network.checked).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))
    await waitFor(() => { expect(props.saveProject).toHaveBeenCalledTimes(1) })
    const submitted = (props.saveProject as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as CreativeProjectInput
    expect(submitted.manifest.permissions).toEqual({ execution: 'enabled', network: 'enabled' })
    expect(await screen.findByText(zh['creative.projects.reportOk'])).toBeTruthy()
    fireEvent.click(execution)
    expect(screen.queryByText(zh['creative.projects.reportOk'])).toBeNull()
  })

  it('restores requested permissions from a stored project', async () => {
    const stored: CreativeProjectInput = {
      ...input,
      manifest: {
        ...input.manifest,
        permissions: { execution: 'enabled', network: 'disabled' },
      },
    }
    const props = makeProps({
      listProjects: vi.fn(async () => [summary]),
      readProject: vi.fn(async () => stored),
    })
    render(<CreativeProjectPanel {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'magua-creative-night' }))
    await waitFor(() => {
      expect((screen.getByLabelText(zh['creative.projects.description']) as HTMLInputElement).value).toBe('雨夜便签工程')
    })
    expect((screen.getByLabelText(zh['creative.projects.permissionExecution']) as HTMLInputElement).checked).toBe(true)
    expect((screen.getByLabelText(zh['creative.projects.permissionNetwork']) as HTMLInputElement).checked).toBe(false)
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))
    await waitFor(() => { expect(props.saveProject).toHaveBeenCalledTimes(1) })
    const submitted = (props.saveProject as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as CreativeProjectInput
    expect(submitted.manifest.permissions).toEqual({ execution: 'enabled', network: 'disabled' })
  })

  it('shows a folder tree of the current project files and samples', async () => {
    const props = makeProps()
    render(<CreativeProjectPanel {...props} />)
    await screen.findByText(zh['creative.projects.empty'])
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.fromNote'] }))
    expect(screen.getByText(zh['creative.projects.fileTree'])).toBeTruthy()
    expect(screen.getByText('SKILL.md')).toBeTruthy()
    expect(screen.getByText('prompt.md')).toBeTruthy()
    expect(screen.getByText('samples/')).toBeTruthy()
    expect(screen.getByText('input.md')).toBeTruthy()
    const promptFile = screen.getByRole('button', { name: 'prompt.md' })
    expect(promptFile.getAttribute('aria-pressed')).toBe('false')
    fireEvent.click(promptFile)
    expect(promptFile.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByLabelText(zh['creative.projects.promptFile'])).toBeTruthy()
    fireEvent.change(screen.getByLabelText(zh['creative.projects.filePath']), { target: { value: 'notes/extra.md' } })
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.addFile'] }))
    expect(await screen.findByText('notes/')).toBeTruthy()
    expect(screen.getByText('extra.md')).toBeTruthy()
  })
})
