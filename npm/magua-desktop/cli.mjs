#!/usr/bin/env node
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { detect, download, installers } from './installer.mjs'

const { version } = createRequire(import.meta.url)('./package.json')
const help = [
  '麻瓜 Magua Preview ' + version,
  'magua-desktop [--platform windows-x64|mac-arm64|mac-x64|android] [--output DIR]',
  'magua-desktop --list | --version | --help',
  '默认下载到当前目录，校验 SHA-256，不会自动安装或覆盖已有文件。',
  'magua-desktop --preview  在本机浏览器试写，无需下载安装包。',
  '公开账号同步尚未开放。Windows alpha.6，Mac alpha.5，Android alpha.7。',
].join('\n')

async function main() {
  const { values } = parseArgs({ options: {
    platform: { type: 'string' }, output: { type: 'string', short: 'o' },
    preview: { type: 'boolean' }, list: { type: 'boolean' }, version: { type: 'boolean', short: 'v' },
    help: { type: 'boolean', short: 'h' },
  } })
  if (values.help) return console.log(help)
  if (values.version) return console.log(version)
  if (values.list) {
    for (const [key, item] of Object.entries(installers)) {
      console.log(key, item.url, item.bytes, item.sha256)
    }
    return
  }
  if (values.preview) {
    if (values.platform || values.output) throw new Error('本机试写请单独使用 --preview。')
    const { servePreview } = await import('./preview.mjs')
    const { url } = await servePreview()
    console.log('请在本机浏览器打开', url)
    console.log('请使用虚构片段。数据仅在这个浏览器中，清理站点数据前请导出。模型调用可能收费。按 Ctrl+C 停止。')
    return
  }
  const key = values.platform ?? detect(process.platform, process.arch)
  if (!Object.hasOwn(installers, key)) throw new Error('请指定可用平台。\n' + help)
  const asset = installers[key]
  console.log('麻瓜测试版 · 下载并校验', asset.url)
  const path = await download(asset, resolve(values.output ?? '.'))
  console.log('SHA-256 校验通过', asset.sha256, '\n', path)
  console.log('请先备份。Windows 未签名，Mac 未公证，安卓使用测试签名。若系统拦截请停止安装。')
}

main().catch(error => {
  console.error(error.code === 'EADDRINUSE' && process.argv.includes('--preview')
    ? '本机试写端口已占用。请先检查已启动的试写窗口，不要向未知页面输入资料。'
    : error.message)
  process.exitCode = 1
})
