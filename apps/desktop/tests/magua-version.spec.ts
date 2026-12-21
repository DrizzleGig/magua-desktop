/** Offline identity and metadata checks. Files below are plain text fixtures. */
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { load } from 'js-yaml'
import { desktopArtifactStem, desktopUpdateMetadataFilename } from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'
import { maguaIdentity, assertMaguaRuntime, maguaUpgrade } from '../src/release.ts'
import { DESKTOP_HOST_PROTOCOL_VERSION } from '../src/host-protocol.ts'
import { manualDownload, releaseInputs } from '../scripts/magua-release.ts'
import { resolveDesktopBuildVersion } from '../scripts/desktop-build-version.mjs'
import { localMaguaPreviewEnvironment, validateDesktopPackageEnvironment } from '../scripts/desktop-package-environment.mjs'
import { createDesktopUploadPlan } from '../scripts/desktop-upload-plan.ts'

const product = 'magua.windows.preview'
const target = { platform: 'win32', arch: 'x64' } as const
const version = '0.1.0-alpha.1'
const engine = '0.2.3-alpha.3'
const manifest = { maguaProduct: product, version, maguaRuntimeVersion: engine }
const identity = maguaIdentity(manifest)
const descriptor = (runtime: string) => ({ ...target, schemaVersion: 1,
  release: { schemaVersion: 1, version: runtime, nodeVersion: '24.22.3', pnpmVersion: '11.28.5',
    hostProtocolVersion: DESKTOP_HOST_PROTOCOL_VERSION } })

it('checks real CLI and Host manifests and separates both version axes', () => {
  const actual = releaseInputs(resolve(import.meta.dirname, '..'))
  expect(actual.product).toBe(actual.version.includes('-') ? product : 'magua.windows.desktop')
  for (const [v, r] of [[version, engine], ['0.1.0-alpha.2', engine], [version, '0.3.0']] as const) {
    const selected = maguaIdentity({ ...manifest, version: v, maguaRuntimeVersion: r })
    expect(resolveDesktopBuildVersion({}, selected.version)).toBe(v)
    assertMaguaRuntime(selected, descriptor(r), target)
  }
  expect(() => maguaIdentity({ ...manifest, version: 'invalid' })).toThrow()
  expect(() => maguaIdentity({ ...manifest, maguaRuntimeVersion: undefined })).toThrow()
  const valid = descriptor(engine)
  for (const d of [descriptor(version), { ...valid, arch: 'arm64' },
    { ...valid, release: { ...valid.release, hostProtocolVersion: -1 } }]) {
    expect(() => assertMaguaRuntime(identity, d, target)).toThrow()
  }
})

it('rejects missing, stale, cross-product, cross-channel and incompatible platform candidates', () => {
  const feed = { version: '0.1.0-alpha.2', maguaProduct: product, maguaChannel: 'nightly',
    maguaPlatform: target.platform, maguaArch: target.arch }
  const allowed = (info: unknown) => maguaUpgrade(identity, info, 'nightly', target.platform, target.arch)
  expect(allowed(feed)).toBe(true)
  for (const change of [{ version }, { version: '0.1.0-alpha.0' }, { version: engine, maguaProduct: 'dsh' },
    { maguaChannel: 'stable' }, { maguaPlatform: 'darwin' }, { maguaArch: 'arm64' }]) {
    expect(allowed({ ...feed, ...change })).toBe(false)
  }
  expect(allowed(undefined)).toBe(false)
  expect(allowed({ version: engine })).toBe(false)
})

it('preflights the product record, metadata, artifact and engine offline', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'magua-preflight-'))
  try {
    const appRoot = join(repo, 'apps/desktop')
    const artifactsRoot = join(repo, 'samples')
    const put = (dir: string, file: string, data: unknown) => {
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, file), JSON.stringify(data))
    }
    put(repo, 'package.json', { version: engine })
    put(appRoot, 'package.json', manifest)
    put(join(repo, 'apps/cli'), 'package.json', { name: '@deepseek-ai/dsh', version: engine })
    const host = join(repo, 'apps/desktop-host')
    put(host, 'package.json', { name: '@deepseek-ai/dsh-desktop-host', version })
    expect(() => releaseInputs(appRoot)).toThrow(/Desktop Host/)
    put(host, 'package.json', { name: '@deepseek-ai/dsh-desktop-host', version: engine })
    expect(releaseInputs(appRoot)).toEqual(identity)
    const releaseId = '0123456789abcdef0123456789abcdef'
    const origin = 'https://desktop-updates.example.com'
    const environment = { DSH_DESKTOP_UPDATE_CHANNEL: 'nightly', DSH_DESKTOP_AUTO_UPDATE_ENV: 'test',
      DOWNLOAD_TEST_ORIGIN: origin, DOWNLOAD_TEST_RELEASE_ID: releaseId, DOWNLOAD_TEST_COS_BUCKET: 'test-download-bucket-1250000000' }
    const record = { product, productVersion: version, runtimeVersion: engine, schemaVersion: 1, channel: 'nightly',
      target: 'win-x64', version, environment: 'test', publicUrl: origin + '/dsh-desk/' + releaseId + '/feeds/win-x64/' }
    put(artifactsRoot, 'win-x64-release.json', record)
    const filename = desktopArtifactStem(version, 'win-x64') + '.exe'
    expect(filename).toBe('magua-' + version + '-win-x64.exe')
    const sample = 'no executable, plain test data'
    writeFileSync(join(artifactsRoot, filename), sample)
    writeFileSync(join(artifactsRoot, filename + '.blockmap'), 'test only')
    put(artifactsRoot, desktopUpdateMetadataFilename(version, 'win32', 'nightly'), { version, files: [{
      url: filename, size: sample.length, sha512: createHash('sha512').update(sample).digest('base64') }] })
    const plan = () => createDesktopUploadPlan('win-x64', { environment, repositoryRoot: repo, appRoot, artifactsRoot })
    const metadata = (await plan()).artifacts.find(x => x.channelMetadata)
    expect(load(String(metadata?.contents))).toMatchObject({ version, maguaProduct: product, maguaRuntimeVersion: engine })
    const manual = await manualDownload(artifactsRoot, identity, false)
    expect(manual).toMatchObject({ autoUpdate: false, filename, runtimeVersion: engine, size: sample.length,
      sha256: createHash('sha256').update(sample).digest('hex') })
    await expect(manualDownload(artifactsRoot, identity, true)).rejects.toThrow(/unsigned/)
    put(artifactsRoot, 'win-x64-release.json', { ...record, ...manual })
    await expect(plan()).rejects.toThrow(/manual releases/)
    put(artifactsRoot, 'win-x64-release.json', { ...record, runtimeVersion: version })
    await expect(plan()).rejects.toThrow(/inconsistent/)
  } finally {
    rmSync(repo, { recursive: true, force: true })
  }
})

it('selects a manual Windows preview without signing or legacy publisher settings', () => {
  const env = localMaguaPreviewEnvironment({ DSH_DESKTOP_APP_ID: 'old.app', DSH_DESKTOP_UPDATE_CHANNEL: 'stable',
    DSH_DESKTOP_MANDATORY_UPDATE_CONFIG: 'old', DOWNLOAD_TEST_ORIGIN: 'old', DSH_DESKTOP_WINDOWS_TOKEN_PIN: 'sample',
    DSH_DESKTOP_AUTO_UPDATE_ENV: 'production', GH_TOKEN: 'test' })
  expect(env).toEqual({ DSH_DESKTOP_APP_ID: product, DSH_DESKTOP_UNSIGNED: '1' })
  validateDesktopPackageEnvironment(env, target, { unsigned: true })
})

it('keeps the stable Windows build separate from preview data and feeds', () => {
  const stable = { ...manifest, maguaProduct: 'magua.windows.desktop', version: '1.0.0' }
  const selected = maguaIdentity(stable)
  expect(() => maguaIdentity({ ...stable, version })).toThrow()
  expect(() => localMaguaPreviewEnvironment({}, 'unrelated.id')).toThrow()
  const env = localMaguaPreviewEnvironment({ GH_TOKEN: 'test' }, selected.product)
  expect(env).toEqual({ DSH_DESKTOP_APP_ID: selected.product, DSH_DESKTOP_UNSIGNED: '1' })
  validateDesktopPackageEnvironment(env, target, { unsigned: true })
  const info = { maguaProduct: product, maguaChannel: 'stable', maguaPlatform: 'win32', maguaArch: 'x64', version: '1.0.1' }
  expect(maguaUpgrade(selected, info, 'stable', 'win32', 'x64')).toBe(false)
  expect(maguaUpgrade(selected, { ...info, maguaProduct: selected.product }, 'stable', 'win32', 'x64')).toBe(true)
})
