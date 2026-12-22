import { createHash, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { link, lstat, mkdir, open, unlink } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { createRequire } from 'node:module'

export const installers = createRequire(import.meta.url)('./installers.json')

export function detect(platform, arch) {
  if (platform === 'win32' && arch === 'x64') return 'windows-x64'
  if (platform === 'darwin' && ['arm64', 'x64'].includes(arch)) return 'mac-' + arch
  if (platform === 'android') return 'android'
}

async function verify(path, asset) {
  const hash = createHash('sha256')
  const stats = await lstat(path)
  if (!stats.isFile() || stats.size !== asset.bytes) throw new Error('文件类型或大小不符，请另选目录。')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  if (hash.digest('hex') !== asset.sha256) throw new Error('SHA-256 不符，请勿安装。')
}

// A concurrent download can win the race. Never replace its file.
export async function download(asset, directory, request = fetch) {
  const path = join(directory, basename(new URL(asset.url).pathname))
  await mkdir(directory, { recursive: true })
  const existing = await lstat(path).catch(error => {
    if (error.code !== 'ENOENT') throw error
  })
  if (existing) {
    await verify(path, asset)
    return path
  }
  const temp = join(directory, '.magua-' + randomUUID() + '.part')
  const handle = await open(temp, 'wx')
  try {
    const response = await request(asset.url, { signal: AbortSignal.timeout(1800000) })
    if (response.status !== 200 || !response.body || !response.url.startsWith('https://')) {
      await response.body?.cancel()
      throw new Error('GitHub 下载失败，HTTP ' + response.status)
    }
    async function* limited() {
      let size = 0
      for await (const chunk of response.body) {
        size += chunk.length
        if (size > asset.bytes) throw new Error('文件超过预期大小')
        yield chunk
      }
    }
    await pipeline(limited(), handle.createWriteStream())
    await verify(temp, asset)
    await link(temp, path)
    return path
  } finally {
    await handle.close()
    await unlink(temp)
  }
}
