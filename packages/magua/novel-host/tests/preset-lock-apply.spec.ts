/** Plugin-level regression for the workspace preset lock and preset-switch reapplication. */
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { apply } from '../src/index.ts'
import { NOVEL_TOOL_NAMES } from '../src/scope.ts'

type Rule = { allow?: readonly string[]; deny?: readonly string[] }

interface ProbeAgent {
  id: string
  session: { id: string }
  ctx: {
    tools: {
      restrict(rule: Rule): () => void
      guard(fn: (execution: { name: string }) => string | undefined): () => void
    }
    systemPrompt: { section(section: { name: string; order: number; text: string }): () => void }
  }
  restrictions: Rule[]
  guards: Array<(execution: { name: string }) => string | undefined>
  prompts: Array<{ name: string; order: number; text: string }>
  disposedRestrictions: number
  disposedGuards: number
  disposedPrompts: number
}

function probeAgent(id: string): ProbeAgent {
  const agent: ProbeAgent = {
    id,
    session: { id },
    restrictions: [],
    guards: [],
    prompts: [],
    disposedRestrictions: 0,
    disposedGuards: 0,
    disposedPrompts: 0,
    ctx: {
      tools: {
        restrict(rule) {
          agent.restrictions.push(rule)
          return () => { agent.disposedRestrictions += 1 }
        },
        guard(fn) {
          agent.guards.push(fn)
          return () => { agent.disposedGuards += 1 }
        },
      },
      systemPrompt: {
        section(section) {
          agent.prompts.push(section)
          return () => { agent.disposedPrompts += 1 }
        },
      },
    },
  }
  return agent
}

function harness() {
  const agents = new Map<string, ProbeAgent>()
  const presets = new Map<string, string | null>()
  const listeners = new Map<string, Array<(...args: unknown[]) => void>>()
  const registered: unknown[] = []
  const state = new Map<string, unknown>()
  const ctx = {
    provide(name: string, value: unknown) { state.set(name, value) },
    get(name: string) { return name === 'agentPresets' ? { presetForSession: (session: { id: string }) => presets.get(session.id) ?? null } : state.get(name) },
    effect(factory: () => (() => void)) { return factory() },
    on(name: string, listener: (...args: unknown[]) => void) {
      listeners.set(name, [...(listeners.get(name) ?? []), listener])
      return () => {
        listeners.set(name, (listeners.get(name) ?? []).filter(item => item !== listener))
      }
    },
    agents: {
      list: () => [...agents.values()],
      get: (id: string) => agents.get(id),
    },
    tools: {
      register(tool: unknown) {
        registered.push(tool)
        return () => {}
      },
    },
  }
  const fire = (name: string, ...args: unknown[]) => {
    for (const listener of listeners.get(name) ?? []) listener(...args)
  }
  const add = (id: string, preset: string | null): ProbeAgent => {
    const agent = probeAgent(id)
    agents.set(id, agent)
    presets.set(id, preset)
    return agent
  }
  const select = (id: string, preset: string) => {
    presets.set(id, preset)
    fire('session/event', { id }, { type: 'agent-preset/selected', data: { agentPreset: preset } })
  }
  return { ctx, fire, add, select, registered }
}

const roots: string[] = []
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

async function start(harnessValue: ReturnType<typeof harness>, workspacePreset?: string) {
  const root = mkdtempSync(join(tmpdir(), 'magua-novel-preset-lock-'))
  roots.push(root)
  await apply(harnessValue.ctx as never, { libraryRoot: root, ...(workspacePreset === undefined ? {} : { workspacePreset }) })
}

describe('novel-host workspace preset lock', () => {
  it('gives the fixed writing preset its prompt and blocks a preset-switched agent from every tool', async () => {
    const h = harness()
    await start(h, 'fanfic')
    const agent = h.add('a1', 'fanfic')
    h.fire('agent/created', { agent })
    expect(agent.prompts).toHaveLength(1)
    expect(agent.restrictions).toHaveLength(0)
    expect(agent.guards).toHaveLength(0)

    h.select('a1', 'standard')
    expect(agent.disposedPrompts).toBe(1)
    expect(agent.restrictions).toEqual([{ allow: [] }])
    expect(agent.guards).toHaveLength(1)
    expect(agent.guards[0]?.({ name: 'bash' })).toContain('不属于本工作区')

    h.select('a1', 'fanfic')
    expect(agent.restrictions).toHaveLength(1)
    expect(agent.disposedRestrictions).toBe(1)
    expect(agent.disposedGuards).toBe(1)
    expect(agent.prompts).toHaveLength(2)
  })

  it('keeps novel tools hidden inside the creative preset and blocks another preset entirely', async () => {
    const h = harness()
    await start(h, 'creative')
    const creative = h.add('c1', 'creative')
    h.fire('agent/created', { agent: creative })
    expect(creative.prompts).toHaveLength(0)
    expect(creative.restrictions).toEqual([{ deny: NOVEL_TOOL_NAMES }])
    expect(creative.guards[0]?.({ name: 'novel_book_list' })).toContain('不能使用小说工具')
    expect(creative.guards[0]?.({ name: 'some_other_tool' })).toBeUndefined()

    const standard = h.add('c2', 'standard')
    h.fire('agent/created', { agent: standard })
    expect(standard.restrictions).toEqual([{ allow: [] }])
    expect(standard.guards[0]?.({ name: 'some_other_tool' })).toContain('不属于本工作区')
  })

  it('keeps the legacy policy when the workspace does not declare a preset', async () => {
    const h = harness()
    await start(h)
    const standard = h.add('s1', 'standard')
    h.fire('agent/created', { agent: standard })
    expect(standard.prompts).toHaveLength(1)
    expect(standard.guards).toHaveLength(0)

    h.select('s1', 'creative')
    expect(standard.restrictions).toEqual([{ deny: NOVEL_TOOL_NAMES }])
    expect(standard.guards[0]?.({ name: 'novel_book_list' })).toContain('不能使用小说工具')
  })

  it('blocks a session that records no preset in a managed workspace', async () => {
    const h = harness()
    await start(h, 'fanfic')
    const legacy = h.add('l1', null)
    h.fire('agent/created', { agent: legacy })
    expect(legacy.prompts).toHaveLength(0)
    expect(legacy.restrictions).toEqual([{ allow: [] }])
    expect(legacy.guards[0]?.({ name: 'novel_chapter_read' })).toContain('不属于本工作区')
  })
})
