import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { workspaceHostIdentity, WORKSPACE_HOST_IDENTITY_FILE } from '@magua/workspace-core'
import { assertWorkspaceProfileIdentity, findProfilePluginRisks } from '../src/workspace-identity.ts'

const roots: string[] = []

const CLEAN_PACKAGE = {
  dependencies: {},
  dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app', '@deepseek-ai/dsh-magua-market'] } },
}

const CLEAN_PATCH = [
  '# Magua: workspace default directory',
  '- id: workspace-controller',
  '  config:',
  '    documentsDirectory: C:/Novel-gate/workspaces/ws-creative',
  '# Magua: cross-workspace read fence',
  '- id: fs-sandbox',
  '  config:',
  '    forbiddenReadRoots:',
  '      - C:/Novel-gate/workspaces/ws-novel',
  '      - C:/Novel-gate/workspaces/ws-fanfic',
  '# Magua: Windows workspace read fence',
  '- id: sandbox',
  '  config:',
  '    windowsAclFenceSid: "S-1-4-1-2-3"',
  '# Magua: workspace novel library',
  '- id: novel-host',
  '  config:',
  '    libraryRoot: C:/Novel-gate/workspaces/ws-creative/library',
  '    backupRoot: C:/Novel-gate/workspaces/ws-creative/backups',
  '    tasksRoot: C:/Novel-gate/workspaces/ws-creative/tasks',
  '    workspacePreset: creative',
  '- id: locale',
  '  name: "@deepseek-ai/dsh-client-locale"',
  '  config:',
  '    preference: zh-CN',
  '',
].join('\n')

function profile(dependencies: Record<string, string> = {}, bundles: string[] = []): string {
  const root = mkdtempSync(join(tmpdir(), 'magua-host-identity-'))
  roots.push(root)
  writeFileSync(join(root, 'package.json'), JSON.stringify({ dependencies, dsh: { profile: { bundles } } }))
  return root
}

function cleanProfile(): string {
  const root = profile()
  writeFileSync(join(root, 'package.json'), JSON.stringify(CLEAN_PACKAGE))
  writeFileSync(join(root, 'cordis.patch.yml'), CLEAN_PATCH)
  return root
}

function homeProfile(homePatch: string, profilePatch = ''): string {
  const home = mkdtempSync(join(tmpdir(), 'magua-host-identity-home-'))
  roots.push(home)
  const root = join(home, 'profiles', 'desktop')
  mkdirSync(root, { recursive: true })
  writeFileSync(join(root, 'package.json'), JSON.stringify(CLEAN_PACKAGE))
  if (profilePatch !== '') writeFileSync(join(root, 'cordis.patch.yml'), profilePatch)
  writeFileSync(join(home, 'cordis.patch.yml'), homePatch)
  return root
}

function identify(root: string, workspaceId: string, modeId: 'novel' | 'fanfic' | 'roleplay' | 'creative'): void {
  writeFileSync(join(root, WORKSPACE_HOST_IDENTITY_FILE), JSON.stringify(workspaceHostIdentity(workspaceId, modeId)))
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true })
})

describe('workspace Host identity gate', () => {
  it('accepts a matching profile for a mode that may load plugin code', () => {
    const root = profile({ '@example/plugin': '1.0.0' }, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: long-form',
      '',
    ].join('\n'))
    identify(root, 'ws-novel', 'novel')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-novel', modeId: 'novel', presetId: 'long-form',
    })).not.toThrow()
    expect(findProfilePluginRisks(root)).toEqual(['dependency:@example/plugin'])
  })

  it('fails when the profile identity file is missing', () => {
    const root = profile()
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-novel', modeId: 'novel', presetId: 'long-form',
    })).toThrow(/identity is missing/)
  })

  it('fails when the launch identity disagrees with the profile', () => {
    const root = profile()
    identify(root, 'ws-novel', 'novel')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-fanfic', modeId: 'novel', presetId: 'long-form',
    })).toThrow(/profile is ws-novel/)
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-novel', modeId: 'fanfic', presetId: 'fanfic',
    })).toThrow(/profile mode novel/)
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-novel', modeId: 'novel', presetId: 'fanfic',
    })).toThrow(/launch preset/)
  })

  it('rejects plugin code in a creative profile even when the mode identity matches', () => {
    const root = profile({ '@example/plugin': '1.0.0' }, ['@deepseek-ai/dsh-base'])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/does not allow plugin code: dependency:@example\/plugin/)
  })

  it('accepts a clean creative profile with only core bundles', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).not.toThrow()
  })

  it('counts non-core bundles and patch inserts as plugin code', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base', '@example/bundle'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- insert:',
      '    - id: example-inserted-plugin',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(root)).toEqual(['bundle:@example/bundle', 'insert:example-inserted-plugin'])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/bundle:@example\/bundle, insert:example-inserted-plugin/)
  })

  it('ignores a missing patch file', () => {
    const root = profile()
    mkdirSync(join(root, 'unused'))
    expect(findProfilePluginRisks(root)).toEqual([])
  })

  it('accepts the Desktop-generated managed creative profile', () => {
    const root = cleanProfile()
    expect(findProfilePluginRisks(root)).toEqual([])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).not.toThrow()
  })

  it('accepts an allowlisted Home-level locale preference', () => {
    const root = homeProfile('- id: locale\n  config:\n    preference: en\n', CLEAN_PATCH)
    expect(findProfilePluginRisks(root)).toEqual([])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).not.toThrow()
  })

  it('rejects a novel-host workspacePreset that disagrees with the verified identity', () => {
    const root = profile()
    writeFileSync(join(root, 'package.json'), JSON.stringify(CLEAN_PACKAGE))
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: fanfic',
      '',
    ].join('\n'))
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/novel-host preset does not match the workspace identity preset/)
  })

  it('rejects a novel-host entry with no workspacePreset once a preset identity is verified', () => {
    const root = profile()
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '',
    ].join('\n'))
    identify(root, 'ws-novel', 'novel')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-novel', modeId: 'novel', presetId: 'long-form',
    })).toThrow(/novel-host preset does not match the workspace identity preset/)
  })

  it('checks the Home-level novel-host preset override as well', () => {
    const root = homeProfile([
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: fanfic',
      '',
    ].join('\n'))
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/novel-host preset does not match the workspace identity preset/)
  })

  it('rejects a !!js value in an allowed config field', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: !!js "40 + 2"',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(root)).toEqual([
      'expression:patch[0].config.libraryRoot',
      'override:patch[0].config.libraryRoot',
    ])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(
      'does not allow plugin code: expression:patch[0].config.libraryRoot, override:patch[0].config.libraryRoot',
    )
  })

  it('rejects a !!js disabled override', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: locale',
      '  name: "@deepseek-ai/dsh-client-locale"',
      '  disabled: !!js "process.platform === \'linux\'"',
      '  config:',
      '    preference: zh-CN',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(root)).toEqual(['expression:patch[0].disabled', 'override:patch[0].disabled'])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/expression:patch\[0\]\.disabled, override:patch\[0\]\.disabled/)
  })

  it('rejects direct and nested __jsExpr sentinel objects in patch data', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: workspace-controller',
      '  config:',
      '    __jsExpr: "40 + 2"',
      '- id: locale',
      '  config:',
      '    nested:',
      '      - inner:',
      '          - { __jsExpr: "40 + 2" }',
      '',
    ].join('\n'))
    const risks = findProfilePluginRisks(root)
    expect(risks).toEqual(expect.arrayContaining([
      'expression:patch[0].config',
      'override:patch[0].config.__jsExpr',
      'expression:patch[1].config.nested[0].inner[0]',
      'override:patch[1].config.nested',
    ]))
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/expression:patch\[0\]\.config.*override:patch\[0\]\.config\.__jsExpr.*expression:patch\[1\]\.config\.nested\[0\]\.inner\[0\]/)
  })

  it('rejects an id-targeted group override that mounts inline entries without insert', () => {
    const root = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(root, 'cordis.patch.yml'), [
      '- id: preset-creative',
      '  group: true',
      '  config:',
      '    - id: injected',
      '      name: ./injected.mjs',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(root)).toEqual(['group:preset-creative'])
    identify(root, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(root, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/does not allow plugin code: group:preset-creative/)
  })

  it('rejects preset, mcp-manager, and unknown id overrides', () => {
    const cases: Array<[string, string]> = [
      ['preset-creative', '  config:\n    plugins:\n      - id: injected\n        name: ./injected.mjs\n'],
      ['mcp-manager', '  config:\n    servers: {}\n'],
      ['unlisted-id', '  config:\n    value: true\n'],
    ]
    for (const [id, body] of cases) {
      const root = profile({}, ['@deepseek-ai/dsh-base'])
      writeFileSync(join(root, 'cordis.patch.yml'), `- id: ${id}\n${body}`)
      expect(findProfilePluginRisks(root)).toEqual([`override:patch[0].id=${id}`])
      identify(root, 'ws-creative', 'creative')
      expect(() => assertWorkspaceProfileIdentity(root, {
        workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
      })).toThrow(`override:patch[0].id=${id}`)
    }
  })

  it('rejects extra config keys and non-string config values', () => {
    const extra = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(extra, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '    extra: true',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(extra)).toEqual(['override:patch[0].config.extra'])

    const badList = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(badList, 'cordis.patch.yml'), [
      '- id: fs-sandbox',
      '  config:',
      '    forbiddenReadRoots:',
      '      - C:/workspaces/ws-novel',
      '      - 7',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(badList)).toEqual(['override:patch[0].config.forbiddenReadRoots[1]'])

    const notObject = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(notObject, 'cordis.patch.yml'), '- id: sandbox\n  config: [windowsAclFenceSid]\n')
    expect(findProfilePluginRisks(notObject)).toEqual(['override:patch[0].config'])

    const missing = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(missing, 'cordis.patch.yml'), '- id: sandbox\n  config: {}\n')
    expect(findProfilePluginRisks(missing)).toEqual(['override:patch[0].config.windowsAclFenceSid'])
  })

  it('rejects name overrides on allowlisted ids and wrong locale names', () => {
    const locale = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(locale, 'cordis.patch.yml'), [
      '- id: locale',
      '  name: "@example/locale"',
      '  config:',
      '    preference: zh-CN',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(locale)).toEqual(['override:patch[0].name'])

    const novelHost = profile({}, ['@deepseek-ai/dsh-base'])
    writeFileSync(join(novelHost, 'cordis.patch.yml'), [
      '- id: novel-host',
      '  name: "@magua/novel-host"',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(novelHost)).toEqual(['override:patch[0].name'])
  })

  it('rejects every non-allowlisted patch key', () => {
    const cases: Array<[string, string[]]> = [
      ['inject', ['  inject:', '    - settings']],
      ['intercept', ['  intercept: {}']],
      ['isolate', ['  isolate: {}']],
      ['disabled', ['  disabled: false']],
      ['group', ['  group: false']],
      ['insert', ['  insert: []']],
      ['extra', ['  extra: true']],
    ]
    for (const [key, lines] of cases) {
      const root = profile({}, ['@deepseek-ai/dsh-base'])
      writeFileSync(join(root, 'cordis.patch.yml'), [
        '- id: locale',
        '  name: "@deepseek-ai/dsh-client-locale"',
        ...lines,
        '  config:',
        '    preference: zh-CN',
        '',
      ].join('\n'))
      const expected = key === 'insert' ? 'insert:unnamed' : `override:patch[0].${key}`
      expect(findProfilePluginRisks(root)).toEqual([expected])
      identify(root, 'ws-creative', 'creative')
      expect(() => assertWorkspaceProfileIdentity(root, {
        workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
      })).toThrow(expected)
    }
  })

  it('rejects non-allowlisted Home-level user patches', () => {
    const override = homeProfile([
      '- id: preset-creative',
      '  config:',
      '    plugins:',
      '      - id: injected',
      '        name: ./injected.mjs',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(override)).toEqual(['override:homePatch[0].id=preset-creative'])
    identify(override, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(override, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/override:homePatch\[0\]\.id=preset-creative/)

    const expression = homeProfile([
      '- id: sandbox',
      '  config:',
      '    windowsAclFenceSid: !!js "40 + 2"',
      '',
    ].join('\n'))
    expect(findProfilePluginRisks(expression)).toEqual([
      'expression:homePatch[0].config.windowsAclFenceSid',
      'override:homePatch[0].config.windowsAclFenceSid',
    ])
    identify(expression, 'ws-creative', 'creative')
    expect(() => assertWorkspaceProfileIdentity(expression, {
      workspaceId: 'ws-creative', modeId: 'creative', presetId: 'creative',
    })).toThrow(/expression:homePatch\[0\]\.config\.windowsAclFenceSid/)
  })
})
