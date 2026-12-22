# 麻瓜 Magua Preview

[官网下载安装](https://maguanovel.com/#download) · [iPhone 网页试写](https://maguanovel.com/try/) · [GitHub](https://github.com/DrizzleGig/magua-desktop)

麻瓜是开源小说创作助手。可在本机写长篇、与角色私聊或建群。本次提供 Windows x64 和 Android 2.0.0-alpha.6、M 系列与 Intel Mac 2.0.0-alpha.5。公开账号同步尚未开放。请先备份，用虚构内容测试。AI 回复需配置模型，可能计费。

## 通过 npm 获取安装包

需要 Node.js 20 或更新版本。只想使用麻瓜，可以直接从官网下载安装，无需 Node.js。

```sh
npx magua-desktop@latest --list
npx magua-desktop@latest
npx magua-desktop@latest --platform android --output ./downloads
```

默认按当前 Node.js 平台选择安装包。可指定 `windows-x64`、`mac-arm64`、`mac-x64` 或 `android`。在 Rosetta 中下载 M 系列安装包时，请指定 `--platform mac-arm64`。全局安装可运行 `npm install -g magua-desktop@latest`，再使用 `magua-desktop --help`。

这个包是下载工具。运行下载命令时才从 GitHub Releases 获取应用，按本包内的清单校验文件长度和 SHA-256，默认保存到当前目录。请使用支持硬链接的本机目录。已有同名文件只校验，不覆盖。请自行打开校验通过的安装包。Windows 未签名，Mac 未公证，安卓使用测试签名。校验不能证明发布者身份。遇到系统拦截请保留防护并停止安装。

## English

Use the commands above to download the matching Magua Preview installer from GitHub Releases. The CLI verifies its size and SHA-256, leaves existing files intact and never runs the installer. Use a local directory that supports hard links. Windows builds are unsigned, macOS builds are not notarized and Android uses a test signature. Back up your work and use sample text. Public account sync is unavailable.
