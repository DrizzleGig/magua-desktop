import { afterEach, describe, expect, it } from 'vitest'
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { CreativeSkillStore, CreativeTemplateStore, creativeSkillName, renderCreativeSkill, renderRestrictedTemplate } from '../src/creative-skill.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function root(): Promise<string> {
  const value = await mkdtemp(join(tmpdir(), 'magua-creative-skill-'))
  roots.push(value)
  return value
}

describe('creative skill drafts', () => {
  it('builds a kebab-case name and valid frontmatter', () => {
    expect(creativeSkillName('雨夜书店')).toMatch(/^magua-creative-[0-9a-f]{8}$/u)
    expect(creativeSkillName('Rainy Bookstore')).toBe('magua-creative-rainy-bookstore')
    const markdown = renderCreativeSkill({ title: '雨夜书店', body: '人物：阿晚\n地点：旧书店' })
    expect(markdown.startsWith('---\nname: magua-creative-')).toBe(true)
    expect(markdown).toContain('description: "人物：阿晚 地点：旧书店"')
    expect(markdown).toContain('version: 0.1.0')
    expect(markdown).toContain('# 雨夜书店')
  })

  it('rejects empty notes and writes a readable draft directory', async () => {
    expect(() => renderCreativeSkill({ title: '', body: 'x' })).toThrow()
    expect(() => renderCreativeSkill({ title: 'x', body: '  ' })).toThrow()
    const store = new CreativeSkillStore(await root())
    const draft = await store.write({ title: 'Rainy Bookstore', body: 'A stranger arrives.' })
    expect(draft.name).toBe('magua-creative-rainy-bookstore')
    expect(draft.bytes).toBeGreaterThan(0)
    const content = await readFile(join(draft.directory, 'SKILL.md'), 'utf8')
    expect(content).toContain('# Rainy Bookstore')
    expect(content).toContain('A stranger arrives.')
  })

  it('writes a declarative restricted template with no executable payload', async () => {
    const { json } = renderRestrictedTemplate({ title: 'Rainy Bookstore', body: 'A stranger arrives.' })
    const parsed = JSON.parse(json) as Record<string, unknown>
    expect(parsed).toMatchObject({
      kind: 'magua-restricted-creative-template',
      execution: 'disabled',
      sandbox: 'unverified',
      network: 'disabled',
      files: ['SKILL.md', 'template.json'],
    })
    const store = new CreativeTemplateStore(await root())
    const template = await store.write({ title: 'Rainy Bookstore', body: 'A stranger arrives.' })
    const entries = await readdir(template.directory)
    expect(entries.sort()).toEqual(['SKILL.md', 'template.json'])
    expect(entries.some(name => /\.(?:js|mjs|cjs|ts|exe)$/u.test(name))).toBe(false)
  })
})
