import { describe, expect, it } from 'vitest'
import type { CreativeProjectInput } from '@magua/api-novel/types'
import { toolSnapshot, workshopMessage } from '@magua/workspace-core/tool-transfer'
import { artifact, fingerprint, skillPlan, stamp, testCases, verifyOffer } from '../src/client/desk/toolRuntime.ts'

const project: CreativeProjectInput = {
  manifest: {
    schemaVersion: 1, name: 'text-check', kind: 'restricted-template', description: 'Check lines',
    version: '0.1.0', files: ['index.js', 'lib/lines.js', 'tests.json', 'SKILL.md'], samples: ['samples/a.md'],
    permissions: { execution: 'disabled', network: 'disabled' },
  },
  files: {
    'index.js': "export {run} from './lib/lines.js'",
    'lib/lines.js': 'export function run(){return []}',
    'tests.json': '{"samples/a.md":0}',
    'SKILL.md': 'Local project notes',
  },
  samples: { 'samples/a.md': 'Read only in Create' },
}

describe('creative project trials', () => {
  it('sends the runtime alone and invalidates the test receipt when just a sample changes', async () => {
    const t = artifact(project)
    expect(Object.keys(t.files)).toEqual(['index.js', 'lib/lines.js'])
    expect(testCases(project, t)[0]?.hits).toBe(0)
    expect(await stamp(project)).not.toBe(await stamp({...project, samples: {'samples/a.md': 'Changed'}}))
    expect(() => testCases({...project, files: {...project.files, 'tests.json': '{"missing":1}'}}, t)).toThrow()
  })

  it('rejects altered contents, paths outside the declared tree, samples and executable Skill files', async () => {
    const tool = artifact(project)
    const digest = await fingerprint(tool)
    await expect(verifyOffer({type:'offer', digest, tool: {...tool, version:'0.2.0'}})).rejects.toThrow()
    for (const path of ['../util.js','samples/a.md','tests.json','D:/a.js','http://example.org/a.js']) {
      expect(() => toolSnapshot({...tool, files: {...tool.files, [path]:'x'}})).toThrow()
    }
    expect(() => toolSnapshot({...tool,kind:'skill',files:{...tool.files,'SKILL.md':'a'}})).toThrow()
  })

  it('requires explicit routes and discards unrecognized fields before a handoff', () => {
    const post = {type:'request',id:'post-1',kind:'plugin',title:'check',body:'a'}
    expect(workshopMessage('novel','creative',post)).toBeNull()
    expect(workshopMessage('novel','fanfic',{...post,confirmed:true})).toBeNull()
    expect(workshopMessage('novel','creative',{...post,confirmed:true,hidden:'private'})).toEqual(post)
    expect(workshopMessage('creative','novel',{...post,confirmed:true})).toBeNull()
  })

  it('expands nested resources with a depth budget and rejects missing and circular references', () => {
    const files = {'SKILL.md':'---\nname: text-check\ndescription: ok\n---\n{{file:prompt.md}}',
      'prompt.md':'Apply {{file:refs/a.md}}','refs/a.md':'this format'}
    const tool=toolSnapshot({...artifact(project),kind:'skill',files})
    expect(skillPlan(tool).instructions).toContain('Apply this format')
    for (const text of ['{{file:prompt.md}}','{{file:missing.md}}','a'.repeat(2000)]) {
      expect(() => skillPlan({...tool, files:{...files,'refs/a.md':text}})).toThrow()
    }
  })
})
