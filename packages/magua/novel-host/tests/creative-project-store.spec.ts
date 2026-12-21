import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  CreativeProjectStore, CreativeProjectValidationError, type CreativeProjectInput,
} from '../src/creative-project.ts'

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

function project(): CreativeProjectInput {
  return {
    manifest: {
      schemaVersion: 1,
      kind: 'skill',
      name: 'magua-creative-test',
      description: '测试创造工程',
      version: '0.1.0',
      files: ['SKILL.md', 'prompt.md'],
      samples: ['samples/input.md'],
      permissions: { execution: 'disabled', network: 'disabled' },
    },
    files: {
      'SKILL.md': '---\nname: magua-creative-test\ndescription: 测试\n---\n\n正文\n',
      'prompt.md': '步骤一。\n',
    },
    samples: { 'samples/input.md': '样例内容。\n' },
  }
}

async function makeStore(): Promise<{ root: string; store: CreativeProjectStore }> {
  const root = await mkdtemp(join(tmpdir(), 'magua-creative-project-store-'))
  roots.push(root)
  return { root, store: new CreativeProjectStore(root) }
}

describe('CreativeProjectStore', () => {
  it('saves a validated project and lists and reads it from a reopened store', async () => {
    const { root, store } = await makeStore()
    const input = project()
    const report = await store.save(input)
    expect(report.ok).toBe(true)

    const reopened = new CreativeProjectStore(root)
    const summaries = await reopened.list()
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({
      name: 'magua-creative-test', kind: 'skill', version: '0.1.0', ok: true, issueCount: 0, digest: report.digest,
    })
    expect(Number.isNaN(Date.parse(summaries[0]!.updatedAt))).toBe(false)
    expect(await reopened.read('magua-creative-test')).toEqual(input)
  })

  it('rejects an invalid project with located issues and leaves the previous saved project untouched', async () => {
    const { root, store } = await makeStore()
    const input = project()
    await store.save(input)
    const before = await readFile(join(root, 'magua-creative-test.json'), 'utf8')

    const invalid: CreativeProjectInput = {
      ...input,
      files: { 'SKILL.md': input.files['SKILL.md'] ?? '' },
    }
    const failure = await store.save(invalid).catch((error: unknown) => error)
    expect(failure).toBeInstanceOf(CreativeProjectValidationError)
    const report = (failure as CreativeProjectValidationError).report
    expect(report.ok).toBe(false)
    expect(report.issues).toContainEqual(expect.objectContaining({ code: 'file-missing', path: 'prompt.md' }))
    expect(await readFile(join(root, 'magua-creative-test.json'), 'utf8')).toBe(before)
    expect(await store.read('magua-creative-test')).toEqual(input)
  })

  it('rejects a saved digest mismatch, dangling names, and reports remove results', async () => {
    const { root, store } = await makeStore()
    await store.save(project())
    const file = join(root, 'magua-creative-test.json')
    const stored = JSON.parse(await readFile(file, 'utf8')) as { files: Record<string, string> }
    stored.files['prompt.md'] = '被外部改动的步骤。\n'
    await writeFile(file, JSON.stringify(stored), 'utf8')
    await expect(store.read('magua-creative-test')).rejects.toThrow('摘要不一致')
    await expect(store.read('../escape')).rejects.toThrow('无效')
    const summaries = await store.list()
    expect(summaries).toHaveLength(1)
    expect(summaries[0]).toMatchObject({
      name: 'magua-creative-test', ok: false, issueCount: 1,
    })

    expect(await store.remove('magua-creative-test')).toBe(true)
    expect(await store.remove('magua-creative-test')).toBe(false)
    expect(await store.list()).toEqual([])
    await expect(store.read('magua-creative-test')).rejects.toThrow('不存在')
  })
})
