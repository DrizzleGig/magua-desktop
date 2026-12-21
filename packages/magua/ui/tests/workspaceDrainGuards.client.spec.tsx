// @vitest-environment jsdom
/** Workspace drain guards for role-play, creative notes, and the creative project form. */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Material } from '@magua/novel-core/types'
import { RoleplayStage, type RoleplayStageProps } from '../src/client/RoleplayStage.tsx'
import {
  loadRelationshipNotes, newCharacter, newCharacterMessage, saveCharacters, saveMessages,
} from '../src/client/characters.ts'
import { CreativePage, type CreativePageProps } from '../src/client/CreativePage.tsx'
import { CreativeProjectPanel, type CreativeProjectPanelProps } from '../src/client/CreativeProjectPanel.tsx'
import { CREATIVE_SPACE } from '../src/client/creative.ts'
import { zh } from '../src/client/locales.ts'
import { setLeaveGuard, runVersionedLeaveGuard } from '../src/client/workspace/leave-guard.ts'

const translate: CreativePageProps['t'] = (key, params) => {
  const template = zh[key as keyof typeof zh] ?? key
  return template.replace(/\{(\w+)\}/gu, (_match: string, name: string) => String(params?.[name] ?? ''))
}

function clearGuards(): void {
  setLeaveGuard(async () => true)()
}

function deferred<T>() {
  let resolve: (value: T) => void = () => {}
  const promise = new Promise<T>((done) => { resolve = done })
  return { promise, resolve }
}

function roleplayProps(reply: RoleplayStageProps['replyAsCharacter']): RoleplayStageProps {
  return {
    t: ((key: keyof typeof zh) => zh[key]) as RoleplayStageProps['t'],
    replyAsCharacter: reply,
    renameFocus: async () => undefined,
    focusTermUsage: async () => ({ books: 0, chapters: 0 }),
    useSessions: () => undefined,
  } as RoleplayStageProps
}

function seedRoleplay(): void {
  saveCharacters(localStorage, [{ ...newCharacter({
    name: '甲', remark: '', color: '#8c6b4f', background: '#f6f3ec', persona: '',
  }), id: 'a' }])
}

function creativeNote(): Material {
  return {
    id: 'note-1',
    title: '雨夜便签',
    body: '旧书店里还亮着一盏灯。',
    kind: 'note',
    bookId: CREATIVE_SPACE,
    createdAt: '2026-12-16T00:00:00.000Z',
    updatedAt: '2026-12-16T00:00:00.000Z',
  }
}

function creativeProps(): CreativePageProps {
  const note = creativeNote()
  return {
    t: translate,
    listMaterials: vi.fn(async () => [note]),
    createMaterial: vi.fn(async () => note),
    updateMaterial: vi.fn(async (_id, input) => ({ ...note, ...input })),
    deleteMaterial: vi.fn(async () => true),
    createSkillDraft: vi.fn(async () => ({ name: 'draft', description: '', directory: 'D:/drafts/skill', bytes: 1 })),
    createRestrictedTemplate: vi.fn(async () => ({ name: 'draft', directory: 'D:/drafts/template', bytes: 1 })),
  } as CreativePageProps
}

function projectProps(): CreativeProjectPanelProps {
  return {
    t: translate,
    noteTitle: '雨夜便签',
    noteBody: '旧书店里还亮着一盏灯。',
    listProjects: vi.fn(async () => []),
    readProject: vi.fn(async () => ({
      manifest: {
        schemaVersion: 1 as const,
        kind: 'skill' as const,
        name: 'magua-night',
        description: '雨夜',
        version: '0.1.0',
        files: ['SKILL.md', 'prompt.md'],
        samples: ['samples/input.md'],
        permissions: { execution: 'disabled' as const, network: 'disabled' as const },
      },
      files: { 'SKILL.md': '# 雨夜\n', 'prompt.md': '步骤\n' },
      samples: { 'samples/input.md': '样例\n' },
    })),
    saveProject: vi.fn(async () => ({
      ok: true, digest: 'sha256:x', issues: [], mode: 'validation-only' as const,
    })),
    deleteProject: vi.fn(async () => true),
  }
}

beforeEach(() => { localStorage.clear() })
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  clearGuards()
})

describe('role-play workspace drain guard', () => {
  it('passes a clean stage and a composer draft already persisted to localStorage', async () => {
    seedRoleplay()
    render(<RoleplayStage {...roleplayProps(async () => '回复')} />)
    const composer = await screen.findByPlaceholderText(zh['roleplay.inputPlaceholder'])
    await waitFor(async () => {
      await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    })
    fireEvent.change(composer, { target: { value: '已写入 localStorage 的草稿' } })
    await waitFor(async () => {
      await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    })
  })

  it('flushes a dirty relationship note into the current workspace before a switch', async () => {
    seedRoleplay()
    render(<RoleplayStage {...roleplayProps(async () => '回复')} />)
    const area = await screen.findByLabelText(zh['roleplay.relationshipMemory'])
    fireEvent.change(area, { target: { value: '未保存的关系备注' } })
    const confirm = vi.spyOn(window, 'confirm')
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    expect(confirm).not.toHaveBeenCalled()
    expect(loadRelationshipNotes(localStorage)['a']?.main?.text).toBe('未保存的关系备注')
  })

  it('flushes a pending message edit before a switch', async () => {
    seedRoleplay()
    saveMessages(localStorage, [newCharacterMessage('a', '旧回复', 'main')])
    render(<RoleplayStage {...roleplayProps(async () => '新回复')} />)
    const edit = await screen.findByRole('button', { name: zh['roleplay.edit'] })
    fireEvent.click(edit)
    const area = await screen.findByLabelText(zh['roleplay.edit'])
    fireEvent.change(area, { target: { value: '改过的回复' } })
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    const messages = JSON.parse(localStorage.getItem('magua.roleplay.characterMessages') ?? '[]')
    expect(JSON.stringify(messages)).toContain('改过的回复')
  })

  it('blocks the switch and reports when a role-play draft cannot be stored', async () => {
    seedRoleplay()
    render(<RoleplayStage {...roleplayProps(async () => '回复')} />)
    const area = await screen.findByLabelText(zh['roleplay.relationshipMemory'])
    fireEvent.change(area, { target: { value: '写不进去的关系备注' } })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    setItem.mockRestore()
    expect(await screen.findByText(zh['workspace.switchDraftNotSaved'])).toBeTruthy()
  })

  it('cancels a switch while a reply is still pending', async () => {
    seedRoleplay()
    const pending = deferred<string>()
    render(<RoleplayStage {...roleplayProps(async () => await pending.promise)} />)
    const composer = await screen.findByPlaceholderText(zh['roleplay.inputPlaceholder'])
    fireEvent.change(composer, { target: { value: '你好' } })
    fireEvent.click(screen.getByRole('button', { name: zh['roleplay.send'] }))
    await screen.findByText(zh['roleplay.sending'])
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    pending.resolve('好的')
    await waitFor(() => { expect(screen.queryByText(zh['roleplay.sending'])).toBeNull() })
  })
})

describe('creative workspace drain guards', () => {
  it('passes with a persisted creative-note draft and passes after save', async () => {
    render(<CreativePage {...creativeProps()} />)
    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    fireEvent.change(title, { target: { value: '未保存的新标题' } })
    const confirm = vi.spyOn(window, 'confirm')
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    expect(confirm).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: zh['creative.save'] }))
    await waitFor(() => { expect(screen.queryByText(zh['creative.saved'])).not.toBeNull() })
    await waitFor(async () => {
      await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    })
  })

  it('blocks a changed creative note when its local draft cannot be stored', async () => {
    render(<CreativePage {...creativeProps()} />)
    const title = await screen.findByLabelText(zh['creative.titlePlaceholder']) as HTMLInputElement
    await waitFor(() => { expect(title.value).toBe('雨夜便签') })
    const setItem = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota exceeded')
    })
    fireEvent.change(title, { target: { value: '写不进去的便签标题' } })
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    setItem.mockRestore()
    expect(await screen.findByText(zh['workspace.switchDraftNotSaved'])).toBeTruthy()
  })

  it('blocks a switch while the creative project form has unsaved edits and resets on new', async () => {
    render(<CreativeProjectPanel {...projectProps()} />)
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    const nameInput = screen.getByLabelText(zh['creative.projects.name'])
    fireEvent.change(nameInput, { target: { value: '未保存的工程' } })
    const confirm = vi.spyOn(window, 'confirm')
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: false, revision: 0, coverage: 'panel' })
    expect(confirm).not.toHaveBeenCalled()
    expect(await screen.findByText(zh['creative.projects.saveBeforeSwitch'])).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.new'] }))
    await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
  })

  it('passes after a successful project save and is clean after loading a project', async () => {
    const props = projectProps()
    ;(props.listProjects as ReturnType<typeof vi.fn>).mockResolvedValue([{
      name: 'magua-night',
      kind: 'skill',
      version: '0.1.0',
      description: '雨夜',
      updatedAt: '2026-12-17T00:00:00.000Z',
      digest: `sha256:${'a'.repeat(64)}`,
      ok: true,
      issueCount: 0,
    }])
    render(<CreativeProjectPanel {...props} />)
    fireEvent.click(await screen.findByRole('button', { name: 'magua-night' }))
    await waitFor(() => {
      expect((screen.getByLabelText(zh['creative.projects.name']) as HTMLInputElement).value).toBe('magua-night')
    })
    await waitFor(async () => {
      await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    })
    vi.spyOn(window, 'confirm').mockReturnValue(false)
    fireEvent.change(screen.getByLabelText(zh['creative.projects.description']), { target: { value: '已改描述' } })
    await expect(runVersionedLeaveGuard()).resolves.toMatchObject({ ok: false })
    fireEvent.click(screen.getByRole('button', { name: zh['creative.projects.validate'] }))
    await waitFor(() => { expect(props.saveProject).toHaveBeenCalled() })
    await waitFor(async () => {
      await expect(runVersionedLeaveGuard()).resolves.toEqual({ ok: true, revision: 0, coverage: 'panel' })
    })
  })
})
