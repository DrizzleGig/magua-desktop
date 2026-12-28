#!/usr/bin/env node
import { createRequire } from 'node:module'
import { parseArgs } from 'node:util'
import { resolve } from 'node:path'
import { detect, download, installers } from './installer.mjs'

const { version } = createRequire(import.meta.url)('./package.json')
const help = [
  '麻瓜 Magua Preview ' + version,
  'magua-desktop [--platform ' + Object.keys(installers).join('|') + '] [--output DIR]',
  'magua-desktop --list | --version | --help',
  '默认下载到当前目录，校验 SHA-256，不会自动安装或覆盖已有文件。',
  'magua-desktop --preview  在本机浏览器试写，无需下载安装包。',
  'Android 20038 · iPhone 20019（未签名 IPA，需个人签名）。公开账号同步尚未开放。',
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
  const key = values.platform === 'ios' ? 'iphone' : values.platform ?? detect(process.platform, process.arch)
  if (!Object.hasOwn(installers, key)) throw new Error('请指定可用平台。\n' + help)
  const asset = installers[key]
  console.log('麻瓜测试版 · 下载并校验', asset.url)
  const path = await download(asset, resolve(values.output ?? '.'))
  console.log('SHA-256 校验通过', asset.sha256, '\n', path)
  console.log('请先导出并试读备份。如遇签名冲突或系统拦截，请停止安装并保留原应用。')
  if (key === 'iphone') {
    console.log('iPhone 20019 · 未签名 IPA。请先在电脑上个人签名。教程见')
    console.log('https://github.com/DrizzleGig/magua-desktop/blob/main/README.zh.md#iphone-20019')
  } else if (key === 'android') {
    console.log('Android 20038 使用公开测试签名。跨应用操作需要单独开启操作引导并确认任务。')
  } else {
    console.log(key === 'windows-x64' ? 'Windows 测试包未签名。' : 'Mac 测试包未使用 Developer ID 签名，也未公证。')
  }
}

main().catch(error => {
  console.error(error.code === 'EADDRINUSE' && process.argv.includes('--preview')
    ? '本机试写端口已占用。请先检查已启动的试写窗口，不要向未知页面输入资料。'
    : error.message)
  process.exitCode = 1
})
