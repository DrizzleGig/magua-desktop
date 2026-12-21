import { describe, expect, it } from 'vitest'
import {
  creativeProjectDigest, isCreativeProjectReportCurrent, validateCreativeProject,
  type CreativeProjectInput, type CreativeProjectRunner,
} from '../src/creative-project.ts'

const verifiedRunner: CreativeProjectRunner = { available: true, verified: true, capabilities: ['execute'] }

function baseProject(): CreativeProjectInput {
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

describe('creative project declaration validation', () => {
  it('validates a well-formed project in validation-only mode and binds its report digest to every input', () => {
    const project = baseProject()
    const report = validateCreativeProject(project)
    expect(report).toMatchObject({ ok: true, issues: [], mode: 'validation-only' })
    expect(report.digest).toMatch(/^sha256:[0-9a-f]{64}$/u)
    expect(isCreativeProjectReportCurrent(report, project)).toBe(true)

    const changedFile = { ...project, files: { ...project.files, 'prompt.md': '步骤二。\n' } }
    expect(creativeProjectDigest(changedFile)).not.toBe(report.digest)
    expect(isCreativeProjectReportCurrent(report, changedFile)).toBe(false)

    const changedSample = { ...project, samples: { ...project.samples, 'samples/input.md': '另一个样例。\n' } }
    expect(creativeProjectDigest(changedSample)).not.toBe(report.digest)

    const changedPermission = {
      ...project,
      manifest: { ...project.manifest, permissions: { ...project.manifest.permissions, network: 'enabled' as const } },
    }
    expect(creativeProjectDigest(changedPermission)).not.toBe(report.digest)
    expect(isCreativeProjectReportCurrent(report, changedPermission)).toBe(false)
  })

  it('locates missing, unlisted, empty, and unsafe project files and samples', () => {
    const project = baseProject()
    const missingFile = validateCreativeProject({
      ...project,
      files: { 'SKILL.md': project.files['SKILL.md'] ?? '' },
    })
    expect(missingFile.ok).toBe(false)
    expect(missingFile.mode).toBe('blocked')
    expect(missingFile.issues).toContainEqual(expect.objectContaining({ code: 'file-missing', path: 'prompt.md' }))

    const unlistedFile = validateCreativeProject({
      ...project,
      files: { ...project.files, 'extra.md': '未登记内容' },
    })
    expect(unlistedFile.issues).toContainEqual(expect.objectContaining({ code: 'file-unlisted', path: 'extra.md' }))

    const missingSample = validateCreativeProject({ ...project, samples: {} })
    expect(missingSample.issues).toContainEqual(expect.objectContaining({
      code: 'sample-file-missing', path: 'samples/input.md',
    }))

    const unsafePath = validateCreativeProject({
      ...project,
      manifest: { ...project.manifest, files: ['SKILL.md', '../outside.md'] },
    })
    expect(unsafePath.issues).toContainEqual(expect.objectContaining({ code: 'file-path', path: '../outside.md' }))

    const noSamplesDeclared = validateCreativeProject({
      ...project,
      manifest: { ...project.manifest, samples: [] },
    })
    expect(noSamplesDeclared.issues).toContainEqual(expect.objectContaining({ code: 'sample-missing', path: 'samples' }))
  })

  it('blocks an execution request without a verified runner and only validates without one', () => {
    const project = baseProject()
    const executable = {
      ...project,
      manifest: { ...project.manifest, permissions: { ...project.manifest.permissions, execution: 'enabled' as const } },
    }
    const withoutRunner = validateCreativeProject(executable)
    expect(withoutRunner.ok).toBe(false)
    expect(withoutRunner.mode).toBe('blocked')
    expect(withoutRunner.issues).toContainEqual(expect.objectContaining({
      code: 'runner-unavailable', path: 'permissions.execution',
    }))

    const unverified = validateCreativeProject(executable, {
      available: true, verified: false, capabilities: ['execute'],
    })
    expect(unverified.issues).toContainEqual(expect.objectContaining({ code: 'runner-unverified' }))

    const runnable = validateCreativeProject(executable, verifiedRunner)
    expect(runnable).toMatchObject({ ok: true, issues: [], mode: 'runnable' })

    const disabledWithRunner = validateCreativeProject(project, verifiedRunner)
    expect(disabledWithRunner).toMatchObject({ ok: true, issues: [], mode: 'validation-only' })

    const network = validateCreativeProject({
      ...project,
      manifest: { ...project.manifest, permissions: { execution: 'disabled', network: 'enabled' } },
    }, verifiedRunner)
    expect(network.ok).toBe(false)
    expect(network.issues).toContainEqual(expect.objectContaining({
      code: 'network-unsupported', path: 'permissions.network',
    }))
  })

  it('applies the 200,000-byte limit to each sample as well as to project files', () => {
    const project = baseProject()
    const exact = validateCreativeProject({
      ...project,
      samples: { 'samples/input.md': 'a'.repeat(200_000) },
    })
    expect(exact).toMatchObject({ ok: true, issues: [] })

    const multibyteOver = validateCreativeProject({
      ...project,
      samples: { 'samples/input.md': '样'.repeat(66_667) },
    })
    expect(multibyteOver.ok).toBe(false)
    expect(multibyteOver.issues).toContainEqual(expect.objectContaining({
      code: 'sample-too-large', path: 'samples/input.md',
    }))
  })
})
