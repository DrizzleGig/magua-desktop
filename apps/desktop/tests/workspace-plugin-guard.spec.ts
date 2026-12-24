import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { findProfilePluginRisks } from '../../desktop-host/src/workspace-identity.ts'
import { assertCreativeWorkspacePluginsDisabled, findCreativePluginRisks } from '../src/workspace-plugin-guard.ts'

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

function profile(packageJson: unknown, patch = ''): string {
  const dir = mkdtempSync(join(tmpdir(), 'magua-plugin-guard-'))
  roots.push(dir)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(packageJson))
  if (patch !== '') writeFileSync(join(dir, 'cordis.patch.yml'), patch)
  return dir
}

function homeProfile(packageJson: unknown, homePatch: string, profilePatch = ''): string {
  const home = mkdtempSync(join(tmpdir(), 'magua-plugin-guard-home-'))
  roots.push(home)
  const dir = join(home, 'profiles', 'desktop')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'package.json'), JSON.stringify(packageJson))
  if (profilePatch !== '') writeFileSync(join(dir, 'cordis.patch.yml'), profilePatch)
  writeFileSync(join(home, 'cordis.patch.yml'), homePatch)
  return dir
}

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

describe('creative workspace plugin guard', () => {
  it('accepts only the exact local privacy opt-outs written by Desktop in a creative profile', () => {
    const patch = ['plugin-package-inventory-deepseek', 'session-log-deepseek']
      .map(id => '- id: ' + id + '\n  config: { enabled: false }\n').join('')
    const dir = profile(CLEAN_PACKAGE, CLEAN_PATCH + patch)
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(findProfilePluginRisks(dir)).toEqual([])
    for (const d of [homeProfile(CLEAN_PACKAGE, patch), profile(CLEAN_PACKAGE, patch.replace('false', 'true')),
      profile(CLEAN_PACKAGE, patch.replace('false', '"false"')), profile(CLEAN_PACKAGE, patch.replace('false', 'false, run: true')),
      profile(CLEAN_PACKAGE, patch + '  name: foreign\n'), profile(CLEAN_PACKAGE, patch.replace('session-log-deepseek', 'foreign'))]) {
      expect(findCreativePluginRisks(d).length).toBeGreaterThan(0)
      expect(findProfilePluginRisks(d).length).toBeGreaterThan(0)
    }
  })

  it('accepts a built-in connection after restart but rejects unrelated code or a borrowed credential reference', () => {
    const patch = '- id: llm-pi-ai\n  name: "@deepseek-ai/dsh-llm-pi-ai"\n  config:\n    providers:\n      trial:\n'
      + '        apiKeyEnv: TRIAL_API_KEY\n        api: openai-completions\n        baseURL: http://127.0.0.1:9999/v1\n'
      + '        models: [{ id: model, name: model, contextWindow: 128000 }]\n'
    const dir = profile(CLEAN_PACKAGE, CLEAN_PATCH + patch)
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(findProfilePluginRisks(dir)).toEqual([])
    for (const d of [homeProfile(CLEAN_PACKAGE, patch), profile(CLEAN_PACKAGE, patch + '        headers: {}\n'),
      profile(CLEAN_PACKAGE, patch.replace('TRIAL_API_KEY', 'OTHER_API_KEY')),
      profile(CLEAN_PACKAGE, patch.replace('http:', 'file:')),
      profile(CLEAN_PACKAGE, patch.replace('model, name', '{ __jsExpr: 42 }, name')),
      profile(CLEAN_PACKAGE, patch.replace('dsh-llm-pi-ai', 'other'))]) {
      expect(findCreativePluginRisks(d).length).toBeGreaterThan(0)
      expect(findProfilePluginRisks(d).length).toBeGreaterThan(0)
    }
  })

  it('reopens a synchronized theme in both gates, without allowing additional theme config', () => {
    const patch = '- id: ui-theme\n  name: "@deepseek-ai/dsh-client-ui-theme"\n  config:\n    preference: '
    for (const value of ['light', 'dark', 'system']) {
      const dir = profile(CLEAN_PACKAGE, CLEAN_PATCH + patch + value)
      expect(findCreativePluginRisks(dir)).toEqual([])
      expect(findProfilePluginRisks(dir)).toEqual([])
    }
    for (const dir of [profile(CLEAN_PACKAGE, patch + 'arbitrary'),
      profile(CLEAN_PACKAGE, patch + 'light\n    other: true'),
      profile(CLEAN_PACKAGE, patch.replace('dsh-client-ui-theme', 'other') + 'light'),
      homeProfile(CLEAN_PACKAGE, patch + 'dark')]) {
      expect(findCreativePluginRisks(dir).length).toBeGreaterThan(0)
      expect(findProfilePluginRisks(dir).length).toBeGreaterThan(0)
    }
  })

  it('recognizes the rc.4 desktop host while rejecting external replacements', () => {
    const host = '@deepseek-ai/dsh-desktop-host'
    const dir = profile({ dependencies: {}, dsh: { profile: { bundles: [host] } } })
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(findProfilePluginRisks(dir)).toEqual([])
    const replacement = profile({ dependencies: { [host]: 'file:other' }, dsh: { profile: { bundles: [host] } } })
    expect(findCreativePluginRisks(replacement)).toContainEqual({ kind: 'dependency', name: host })
    expect(findProfilePluginRisks(replacement)).toContain(`dependency:${host}`)
  })

  it('accepts a core-only creative profile', () => {
    const dir = profile({ dependencies: {}, dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', '@deepseek-ai/dsh-web-app'] } } })
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).not.toThrow()
  })

  it('names third-party dependencies, bundles, and patch inserts', () => {
    const dir = profile({
      dependencies: { 'magua-widget': '1.0.0' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'magua-extra'] } },
    }, '- id: magua-extra\n  insert:\n    - id: magua-extra\n      name: magua-extra\n')
    expect(findCreativePluginRisks(dir)).toEqual([
      { kind: 'dependency', name: 'magua-widget' },
      { kind: 'bundle', name: 'magua-extra' },
      { kind: 'insert', name: 'magua-extra' },
    ])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(
      '创造模式暂不加载任意插件代码，请先在“设置 → 插件”移除：dependency:magua-widget, bundle:magua-extra, insert:magua-extra',
    )
  })

  it('leaves non-creative modes alone', () => {
    const dir = profile({ dependencies: { 'magua-widget': '1.0.0' } })
    expect(() => { assertCreativeWorkspacePluginsDisabled('novel', dir) }).not.toThrow()
  })

  it('accepts the Desktop-generated managed creative profile', () => {
    const dir = profile(CLEAN_PACKAGE, CLEAN_PATCH)
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).not.toThrow()
  })

  it('accepts an allowlisted Home-level locale preference', () => {
    const dir = homeProfile(CLEAN_PACKAGE, '- id: locale\n  config:\n    preference: en\n')
    expect(findCreativePluginRisks(dir)).toEqual([])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).not.toThrow()
  })

  it('rejects a !!js value in an allowed config field without evaluating it', () => {
    const dir = profile({}, [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: !!js "globalThis.__maguaGuardProbe = true"',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(dir)).toEqual([
      { kind: 'expression', name: 'patch[0].config.libraryRoot' },
      { kind: 'override', name: 'patch[0].config.libraryRoot' },
    ])
    expect(Reflect.get(globalThis, '__maguaGuardProbe')).toBeUndefined()
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(
      /创造模式暂不加载任意插件代码.*expression:patch\[0\]\.config\.libraryRoot/,
    )
  })

  it('rejects a !!js disabled override without evaluating it', () => {
    const dir = profile({}, [
      '- id: locale',
      '  name: "@deepseek-ai/dsh-client-locale"',
      '  disabled: !!js "globalThis.__maguaDisabledProbe = true"',
      '  config:',
      '    preference: zh-CN',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(dir)).toEqual([
      { kind: 'expression', name: 'patch[0].disabled' },
      { kind: 'override', name: 'patch[0].disabled' },
    ])
    expect(Reflect.get(globalThis, '__maguaDisabledProbe')).toBeUndefined()
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(
      /expression:patch\[0\]\.disabled, override:patch\[0\]\.disabled/,
    )
  })

  it('rejects direct and nested __jsExpr sentinel objects in patch data', () => {
    const dir = profile({}, [
      '- id: workspace-controller',
      '  config:',
      '    __jsExpr: "40 + 2"',
      '- id: locale',
      '  config:',
      '    nested:',
      '      - inner:',
      '          - __jsExpr: "40 + 2"',
      '',
    ].join('\n'))
    const risks = findCreativePluginRisks(dir)
    expect(risks).toEqual(expect.arrayContaining([
      { kind: 'expression', name: 'patch[0].config' },
      { kind: 'override', name: 'patch[0].config.__jsExpr' },
      { kind: 'expression', name: 'patch[1].config.nested[0].inner[0]' },
      { kind: 'override', name: 'patch[1].config.nested' },
    ]))
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(
      /expression:patch\[0\]\.config.*override:patch\[0\]\.config.__jsExpr.*expression:patch\[1\]\.config\.nested\[0\]\.inner\[0\]/,
    )
  })

  it('rejects an id-targeted group override that mounts inline entries without insert', () => {
    const dir = profile({}, [
      '- id: preset-creative',
      '  group: true',
      '  config:',
      '    - id: injected',
      '      name: ./injected.mjs',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(dir)).toEqual([{ kind: 'group', name: 'preset-creative' }])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(/group:preset-creative/)
  })

  it('rejects preset, mcp-manager, and unknown id overrides', () => {
    const cases: Array<[string, string]> = [
      ['preset-creative', '  config:\n    plugins:\n      - id: injected\n        name: ./injected.mjs\n'],
      ['mcp-manager', '  config:\n    servers: {}\n'],
      ['unlisted-id', '  config:\n    value: true\n'],
    ]
    for (const [id, body] of cases) {
      const dir = profile({}, `- id: ${id}\n${body}`)
      expect(findCreativePluginRisks(dir)).toEqual([{ kind: 'override', name: `patch[0].id=${id}` }])
      expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(`override:patch[0].id=${id}`)
    }
  })

  it('rejects extra config keys and non-string config values', () => {
    const extra = profile({}, [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '    extra: true',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(extra)).toEqual([{ kind: 'override', name: 'patch[0].config.extra' }])

    const badList = profile({}, [
      '- id: fs-sandbox',
      '  config:',
      '    forbiddenReadRoots:',
      '      - C:/workspaces/ws-novel',
      '      - 7',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(badList)).toEqual([{ kind: 'override', name: 'patch[0].config.forbiddenReadRoots[1]' }])

    const notObject = profile({}, '- id: sandbox\n  config: [windowsAclFenceSid]\n')
    expect(findCreativePluginRisks(notObject)).toEqual([{ kind: 'override', name: 'patch[0].config' }])

    const missing = profile({}, '- id: sandbox\n  config: {}\n')
    expect(findCreativePluginRisks(missing)).toEqual([{ kind: 'override', name: 'patch[0].config.windowsAclFenceSid' }])

    const missingPreset = profile({}, [
      '- id: novel-host',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(missingPreset)).toEqual([
      { kind: 'override', name: 'patch[0].config.workspacePreset' },
    ])
  })

  it('rejects name overrides on allowlisted ids and wrong locale names', () => {
    const locale = profile({}, [
      '- id: locale',
      '  name: "@example/locale"',
      '  config:',
      '    preference: zh-CN',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(locale)).toEqual([{ kind: 'override', name: 'patch[0].name' }])

    const novelHost = profile({}, [
      '- id: novel-host',
      '  name: "@magua/novel-host"',
      '  config:',
      '    libraryRoot: C:/library',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(novelHost)).toEqual([{ kind: 'override', name: 'patch[0].name' }])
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
      const dir = profile({}, [
        '- id: locale',
        '  name: "@deepseek-ai/dsh-client-locale"',
        ...lines,
        '  config:',
        '    preference: zh-CN',
        '',
      ].join('\n'))
      const expected = key === 'insert' ? 'insert:unnamed' : `override:patch[0].${key}`
      expect(findCreativePluginRisks(dir).map(risk => `${risk.kind}:${risk.name}`)).toEqual([expected])
      expect(() => { assertCreativeWorkspacePluginsDisabled('creative', dir) }).toThrow(expected)
    }
  })

  it('rejects non-allowlisted Home-level user patches', () => {
    const override = homeProfile(CLEAN_PACKAGE, [
      '- id: preset-creative',
      '  config:',
      '    plugins:',
      '      - id: injected',
      '        name: ./injected.mjs',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(override)).toEqual([{ kind: 'override', name: 'homePatch[0].id=preset-creative' }])
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', override) }).toThrow(
      'override:homePatch[0].id=preset-creative',
    )

    const expression = homeProfile(CLEAN_PACKAGE, [
      '- id: sandbox',
      '  config:',
      '    windowsAclFenceSid: !!js "globalThis.__maguaHomeProbe = true"',
      '',
    ].join('\n'))
    expect(findCreativePluginRisks(expression)).toEqual([
      { kind: 'expression', name: 'homePatch[0].config.windowsAclFenceSid' },
      { kind: 'override', name: 'homePatch[0].config.windowsAclFenceSid' },
    ])
    expect(Reflect.get(globalThis, '__maguaHomeProbe')).toBeUndefined()
    expect(() => { assertCreativeWorkspacePluginsDisabled('creative', expression) }).toThrow(
      /expression:homePatch\[0\]\.config\.windowsAclFenceSid/,
    )
  })

  it('reports the same risks as the Host guard for profile and Home patches', () => {
    const dir = homeProfile({
      dependencies: { 'magua-widget': '1.0.0' },
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'magua-extra'] } },
    }, [
      '- id: mcp-manager',
      '  config:',
      '    servers: {}',
      '',
    ].join('\n'), [
      '- id: locale',
      '  config:',
      '    nested:',
      '      - __jsExpr: "40 + 2"',
      '- insert:',
      '    - id: magua-extra',
      '      name: magua-extra',
      '- id: preset-creative',
      '  group: true',
      '  config: []',
      '- id: novel-host',
      '  config:',
      '    libraryRoot: !!js "40 + 2"',
      '    backupRoot: C:/backups',
      '    tasksRoot: C:/tasks',
      '    workspacePreset: creative',
      '',
    ].join('\n'))
    const desktop = findCreativePluginRisks(dir).map(risk => `${risk.kind}:${risk.name}`)
    expect(desktop).toEqual(expect.arrayContaining([
      'dependency:magua-widget',
      'bundle:magua-extra',
      'expression:patch[0].config.nested[0]',
      'override:patch[0].config.nested',
      'override:patch[0].config.preference',
      'insert:magua-extra',
      'group:preset-creative',
      'expression:patch[3].config.libraryRoot',
      'override:patch[3].config.libraryRoot',
      'override:homePatch[0].id=mcp-manager',
    ]))
    expect(findProfilePluginRisks(dir)).toEqual(desktop)
  })
})
