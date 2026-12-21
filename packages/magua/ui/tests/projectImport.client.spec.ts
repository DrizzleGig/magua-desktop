import { expect, it } from 'vitest'
import { importProject, projectCopy } from '../src/client/desk/projectImport.ts'
const sample = {
  manifest: { name: 'original', version: '1.0.0', description: 'check', kind: 'skill', schemaVersion: 1,
    permissions: { network: 'disabled', execution: 'disabled' }, files: ['SKILL.md', 'refs/demo.md'], samples: ['samples/one.md'] },
  files: { 'SKILL.md': '---\nname: original\ndescription: demo\n---\n{{file:refs/demo.md}}', 'refs/demo.md': 'demo' },
  samples: { 'samples/one.md': 'test' },
}
it('opens only a content copy with a new skill identity and no receipts', () => {
  const project = importProject(JSON.stringify({ ...sample, passed: true, receipt: 'fake', origin: 'fake' }))
  expect(project).toEqual(sample)
  const copy = projectCopy(project, 'original-copy')
  expect(copy.files['SKILL.md']).toContain('name: original-copy\n')
  expect(project).toEqual(sample)
  expect(() => projectCopy(project, 'original')).toThrow()
})
it('rejects network, unlisted content, unsafe names, empty samples and oversized inputs', () => {
  for (const bad of [
    { manifest: { ...sample.manifest, permissions: { execution: 'disabled', network: 'enabled' } } },
    { files: { ...sample.files, hidden: 'x' } },
    { samples: {} },
    { manifest: { ...sample.manifest, files: ['SKILL.md', '../escape.js'] },
      files: { 'SKILL.md': 'abc', '../escape.js': 'abc' } },
    { files: { ...sample.files, 'SKILL.md': 'x'.repeat(200001) } },
  ]) expect(() => importProject(JSON.stringify({ ...sample, ...bad }))).toThrow()
})
