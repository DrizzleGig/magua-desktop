import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { SkillReportStore } from '../src/skill-reports.ts'

let dir: string
let file: string

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'magua-reports-'))
  file = join(dir, 'reports.json')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('SkillReportStore', () => {
  it('records, persists, filters, and resolves reports', async () => {
    const store = new SkillReportStore(file)
    const report = await store.report({
      name: 'chapter-voice', version: '1.0.0', reason: '目录里的说明与实际不符', sourceHost: 'skills.example.test',
    })
    expect(report.status).toBe('open')
    expect((await store.list({ status: 'open' }))).toHaveLength(1)
    expect((await new SkillReportStore(file).list())[0]?.reason).toContain('说明')

    const resolved = await store.resolve(report.id)
    expect(resolved.status).toBe('resolved')
    expect(resolved.resolvedAt).toBeDefined()
    expect(await store.list({ status: 'open' })).toHaveLength(0)
    expect((await store.list({ status: 'resolved' }))).toHaveLength(1)
  })

  it('rejects invalid fields and survives a corrupt file', async () => {
    await writeFile(file, '{bad', 'utf8')
    const store = new SkillReportStore(file)
    await expect(store.report({ name: 'Bad Name', reason: 'x' })).rejects.toThrow(/kebab-case/u)
    await expect(store.report({ name: 'valid', reason: '' })).rejects.toThrow(/问题说明/u)
    await expect(store.report({ name: 'valid', version: 'x', reason: 'x' })).rejects.toThrow(/semver/u)
    expect(await store.list()).toEqual([])
  })
})
