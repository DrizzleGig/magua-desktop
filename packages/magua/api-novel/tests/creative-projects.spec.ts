import { Context } from '@deepseek-ai/cordis'
import { describe, expect, it } from 'vitest'
import { NovelController } from '../src/index.ts'
import type { CreativeProjectInput } from '../src/types.ts'

describe('NovelController creative projects', () => {
  it('returns a located validation report without saving when the declaration is invalid', async () => {
    const controller = new NovelController(new Context())
    const input: CreativeProjectInput = {
      manifest: {
        schemaVersion: 1,
        kind: 'skill',
        name: 'magua-creative-test',
        description: '测试创造工程',
        version: '0.1.0',
        files: ['SKILL.md', 'prompt.md'],
        samples: [],
        permissions: { execution: 'disabled', network: 'disabled' },
      },
      files: { 'SKILL.md': '正文' },
      samples: {},
    }
    const report = await controller.saveCreativeProject(input)
    expect(report.ok).toBe(false)
    expect(report.mode).toBe('blocked')
    expect(report.digest).toMatch(/^sha256:[0-9a-f]{64}$/u)
    expect(report.issues).toContainEqual(expect.objectContaining({ code: 'file-missing', path: 'prompt.md' }))
    expect(report.issues).toContainEqual(expect.objectContaining({ code: 'sample-missing', path: 'samples' }))
  })
})
