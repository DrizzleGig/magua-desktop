// @vitest-environment jsdom
/** The settings memory view shows real workspace stores and their read states. */
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { Material, MaterialKind } from '@magua/novel-core/types'
import { MemorySection, type MemorySectionProps } from '../src/client/settings/sections/MemorySection.tsx'
import { zh } from '../src/client/locales.ts'

const t: MemorySectionProps['t'] = (key, params) => {
  let value: string = zh[key]
  for (const [name, replacement] of Object.entries(params ?? {})) value = value.replace(`{${name}}`, replacement)
  return value
}

function material(id: string, title: string, kind: MaterialKind, body = '正文'): Material {
  return {
    id, title, body, kind, bookId: null,
    createdAt: '2026-12-18T00:00:00.000Z', updatedAt: '2026-12-18T00:00:00.000Z',
  }
}

afterEach(() => { cleanup(); localStorage.clear() })

describe('MemorySection', () => {
  it('lists only real memory and canon materials, never ordinary notes', () => {
    render(<MemorySection t={t} mode="novel" loading={false} error={null} materials={[
      material('m1', '人物底色', 'memory'),
      material('m2', '渡口设定', 'canon'),
      material('m3', '临时素材', 'note'),
    ]} />)
    expect(screen.getByRole('region', { name: zh['settings.memory.state'] })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '记忆 · 1' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: 'canon · 1' })).toBeTruthy()
    expect(screen.getByText('人物底色')).toBeTruthy()
    expect(screen.getByText('渡口设定')).toBeTruthy()
    expect(screen.queryByText('临时素材')).toBeNull()
  })

  it('shows the role-play confirmed memories and relationship notes from this workspace storage', () => {
    localStorage.setItem('magua.characters', JSON.stringify([{
      id: 'sample-cheng-qi', name: '程七', remark: '', color: '#8a6b4f', background: '#f6f3ec',
      persona: '', blocked: false, createdAt: '2026-12-18T00:00:00.000Z',
    }]))
    localStorage.setItem('magua.roleplay.characterMessages', JSON.stringify([{
      id: 'm1', characterId: 'sample-cheng-qi', role: 'character', text: '记得一双鞋。', pinned: true,
      createdAt: '2026-12-18T00:00:00.000Z',
    }, {
      id: 'm2', characterId: 'sample-cheng-qi', role: 'character', text: '未确认对白。',
      createdAt: '2026-12-18T00:00:00.000Z',
    }]))
    localStorage.setItem('magua.roleplay.relationshipNotes', JSON.stringify({
      'sample-cheng-qi': { main: { text: '旧识：三年前同渡一船。', updatedAt: '2026-12-18T00:00:00.000Z' } },
    }))
    render(<MemorySection t={t} mode="roleplay" loading={false} error={null} materials={[]} />)
    expect(screen.getByRole('heading', { name: '已确认记忆 · 1' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '关系记忆 · 1' })).toBeTruthy()
    expect(screen.getAllByText('程七')).toHaveLength(2)
    expect(screen.getByText('记得一双鞋。')).toBeTruthy()
    expect(screen.getByText('旧识：三年前同渡一船。')).toBeTruthy()
    expect(screen.queryByText('未确认对白。')).toBeNull()
  })

  it('distinguishes loading, read failure, and an honestly empty workspace', () => {
    const first = render(<MemorySection t={t} mode="novel" loading error={null} materials={[]} />)
    expect(screen.getByRole('status').textContent).toBe(zh['settings.memory.loading'])
    first.unmount()
    const second = render(<MemorySection t={t} mode="novel" loading={false} error="offline" materials={[]} />)
    expect(screen.getByRole('alert').textContent).toBe('读取资料记忆失败：offline')
    expect(screen.queryByText(zh['settings.memory.empty'])).toBeNull()
    second.unmount()
    render(<MemorySection t={t} mode="novel" loading={false} error={null} materials={[]} />)
    expect(screen.getByText(zh['settings.memory.empty'])).toBeTruthy()
  })
})
