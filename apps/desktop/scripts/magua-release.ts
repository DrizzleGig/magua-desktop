import { createHash } from 'node:crypto'
import { createReadStream, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { desktopArtifactFilename } from '@deepseek-ai/dsh-desktop-publisher/desktop-auto-update-environment.mjs'
import { maguaIdentity, type MaguaIdentity } from '../src/release.ts'

/** Validate all selected engine inputs against the desktop's pin before building. */
export function releaseInputs(appRoot: string, root = resolve(appRoot, '../..')) {
  const read = (dir: string) => JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as { version?: unknown; name?: unknown }
  const product = maguaIdentity(read(appRoot))
  const cli = read(join(root, 'apps/cli'))
  const host = read(join(root, 'apps/desktop-host'))
  if (cli.name !== '@deepseek-ai/dsh' || host.name !== '@deepseek-ai/dsh-desktop-host' ||
    [read(root), cli, host].some(x => x.version !== product.runtime)) {
    throw Error('Magua: root, CLI and Desktop Host must match the selected DSH ' + product.runtime)
  }
  return product
}

/** Identify a completed Windows download for manual distribution. Does not write or publish. */
export async function manualDownload(root: string, product: MaguaIdentity, unsigned: boolean) {
  const filename = desktopArtifactFilename(product.version, 'win-x64', 'exe', unsigned ? '-unsigned' : '')
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of createReadStream(join(root, filename))) {
    const bytes = chunk as Buffer
    size += bytes.length
    hash.update(bytes)
  }
  if (!size) throw Error('Magua: empty Windows artifact')
  return {
    distribution: 'manual', autoUpdate: false, product: product.product, productVersion: product.version,
    runtimeVersion: product.runtime, unsigned, filename, size, sha256: hash.digest('hex'),
  }
}
