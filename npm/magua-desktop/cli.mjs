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
  'iPhone 网页试写 https://maguanovel.com/try/',
].join('\n')

async function main() {
  const { values } = parseArgs({ options: {
    platform: { type: 'string' }, output: { type: 'string', short: 'o' },
    list: { type: 'boolean' }, version: { type: 'boolean', short: 'v' },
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
  const key = values.platform ?? detect(process.platform, process.arch)
  if (!Object.hasOwn(installers, key)) throw new Error('请指定可用平台。\n' + help)
  const asset = installers[key]
  console.log('麻瓜测试版 · 下载并校验', asset.url)
  const path = await download(asset, resolve(values.output ?? '.'))
  console.log('SHA-256 校验通过', asset.sha256, '\n', path)
  console.log('请先备份。Windows 未签名，Mac 未公证，安卓使用测试签名。若系统拦截请停止安装。')
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
