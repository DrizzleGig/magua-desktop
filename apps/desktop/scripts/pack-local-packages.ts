/** Stage local-branded DSH packages for unsigned Desktop builds without a publication record. */

import { globSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import {
  readClientBuildRecord,
  repositoryClientBuildEnvironment,
  resolveClientBuildEnvironment,
} from '../../../scripts/client-build-environment.ts'
import { releaseFamily } from '../../../scripts/release/families.ts'
import { packFamilyMembers, parsePackConcurrency } from '../../../scripts/release/pack.ts'
import { runConcurrent } from '../../../scripts/release/process.ts'
import { pnpmInvocation } from '../../../scripts/pnpm-invocation.ts'

/**
 * Pack Magua's private workspace packages beside the public family; the local
 * Desktop profile resolves them as runtime dependencies of the web-app bundle.
 * @param root - repository root.
 * @param destination - package staging directory.
 * @returns Packed package count.
 */
async function packMaguaPackages(root: string, destination: string): Promise<number> {
  const manifests = globSync('packages/magua/*/package.json', { cwd: root }).sort()
  const members = manifests.flatMap((manifestPath) => {
    const manifest = JSON.parse(readFileSync(resolve(root, manifestPath), 'utf8')) as {
      name?: string
      private?: boolean
    }
    if (manifest.private !== true || manifest.name === undefined || !manifest.name.startsWith('@magua/')) return []
    return [{ name: manifest.name, directory: manifestPath.slice(0, -'/package.json'.length) }]
  })
  for (const member of members) {
    const invocation = pnpmInvocation(['--dir', member.directory, 'pack', '--pack-destination', destination])
    await runConcurrent(invocation.command, invocation.args, { cwd: root })
  }
  return members.length
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { out: { type: 'string' }, concurrency: { type: 'string' } },
    allowPositionals: false,
  })
  if (values.out === undefined) throw new Error('desktop local pack: --out must name the package staging directory')
  const concurrency = parsePackConcurrency(values.concurrency)
  const root = process.cwd()
  const environment = resolveClientBuildEnvironment(repositoryClientBuildEnvironment(root), 'local')
  readClientBuildRecord(root, environment)
  const destination = resolve(root, values.out)
  const packed = await packFamilyMembers(root, releaseFamily('dsh'), destination, concurrency)
  const magua = await packMaguaPackages(root, destination)
  console.log(`desktop local pack: ${String(packed.length)} tarball(s), ${String(magua)} Magua tarball(s) in ${destination}`)
}

await main()
